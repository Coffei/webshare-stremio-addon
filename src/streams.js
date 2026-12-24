const { performance } = require("node:perf_hooks");
const { buildStreamMetadata } = require("./streamMetadata");
const ptt = require("parse-torrent-title");
const stringSimilarity = require("string-similarity");
const { streamUrl } = require("./streamUrl");
const {
  normalizePreferences,
  withinLimits,
  sameRelevanceGroup,
  comparePreferredLanguage,
} = require("./preferences");
const { isPlayableFile } = require("./fileAvailability");
const { search: wsSearch } = require("./webshare");

const normalizeText = (text) =>
  text
    ?.trim()
    ?.toLowerCase()
    .normalize("NFD") // "pelíšky" → "pelisky\u0301"
    .replace(/[\u0300-\u036f]/g, ""); // "pelisky\u0301" → "pelisky"

const getQueries = (info) => {
  const names = Array.from(
    new Set(
      [info.name, info.nameSk, info.nameEn, info.originalName].filter((n) => n),
    ),
  );
  if (info.type === "series") {
    return names.flatMap((name) => {
      const series = info.series.padStart(2, "0");
      const episode = info.episode.padStart(2, "0");
      return [`${name} S${series}E${episode}`, `${name} ${series}x${episode}`];
    });
  } else {
    // add queries with the release year appended, helps to find relevant files for movies with generic name like Mother (tt1216496) or Soul (tt2948372)
    names.push(...names.map((name) => `${name} ${info.year}`));
    return names;
  }
};

const cleanTitle = (text) => {
  return normalizeText(
    text
      ?.replace(/subtitles/gi, "")
      ?.replace(/titulky/gi, "")
      ?.replace(/[^\p{L}\p{N}\s]/gu, " ") //remove special chars but keep accented letters like áíéř
      ?.replace(/[_]/g, " "),
  );
};

const shouldCompareYears = (item, showInfo) => {
  if (showInfo.type !== "movie") return false;
  if (!item.parsedTitle.year || !showInfo.year) return false;
  // Do not compare years when the title already contains one, e.g. Wonder Woman 1984 (2020).
  return !ptt.parse(showInfo.originalName).year;
};

const enhanceItem = (item, showInfo) => {
  // Adding the parsed release year to the comparison improves sorting results.
  const compareYears = shouldCompareYears(item, showInfo);
  const titleYear = compareYears ? `${showInfo.year}` : "";
  const itemTitleYear = compareYears ? `${item.parsedTitle.year}` : "";
  const cleanedItemTitle = cleanTitle(item.parsedTitle.title) + itemTitleYear;
  const titleWithYear = (title) => title && normalizeText(title + titleYear);

  return {
    ...item,
    titleYear,
    itemTitleYear,
    cleanedItemTitle,
    titles: {
      title: titleWithYear(showInfo.name),
      titleSk: titleWithYear(showInfo.nameSk),
      titleEn: titleWithYear(showInfo.nameEn),
      titleOriginal: titleWithYear(showInfo.originalName),
    },
  };
};

const combineTitles = (first, second) =>
  first && second ? `${first}/${second}` : null;

const calculateMatchScores = (item) => {
  const cleanedItemName = cleanTitle(item.name);
  const { title, titleSk, titleEn, titleOriginal } = item.titles;

  const matchTitles = [
    title,
    titleOriginal,
    titleSk,
    titleEn,
    combineTitles(titleSk, titleOriginal),
    combineTitles(title, titleOriginal),
    combineTitles(titleSk, titleEn),
    combineTitles(title, titleEn),
    combineTitles(titleEn, titleOriginal),
    combineTitles(titleOriginal, titleEn),
  ].filter(Boolean);

  const titleMatch = stringSimilarity.findBestMatch(
    item.cleanedItemTitle,
    matchTitles,
  ).bestMatch.rating;

  const nameMatch = stringSimilarity.findBestMatch(cleanedItemName, matchTitles)
    .bestMatch.rating;

  return { titleMatch, nameMatch };
};

const mapToStream = (item, matchScores, token) => {
  // This threshold has best results, it filters out the most irrelevant streams.
  const strongMatch = matchScores.titleMatch > 0.5;
  // Round to the precision of 1 decimal point, creating buckets for sorting purposes. We don't want
  // this artificial number to be the only factor in sorting, so we create buckets with items of
  // similar match quality.
  const fulltextMatch = Math.round(matchScores.nameMatch * 10) / 10;
  // This allows other lower quality results, useful for titles where parse-torrent-title parses the
  // title incorrectly.
  const weakMatch = matchScores.nameMatch > 0.3;

  return {
    ident: item.ident,
    titleYear: item.titleYear,
    itemTitleYear: item.itemTitleYear,
    ...buildStreamMetadata(item, { strongMatch }),
    language: item.language,
    url: streamUrl(item.ident, token),
    match: matchScores.titleMatch,
    strongMatch,
    fulltextMatch,
    weakMatch,
    SeasonEpisode: item.SeasonEpisode,
    posVotes: item.posVotes,
    titles: item.titles,
    parsedTitle: item.cleanedItemTitle,
    protected: item.protected,
  };
};

const hasUsableMatch = (item) => item.strongMatch || item.weakMatch;

const hasCompatibleYear = (item) => {
  if (!item.itemTitleYear || !item.titleYear) return true;
  // Allow +/- 1 year tolerance for year comparison, as different databases (TMDB, CSFD, etc.)
  // may have different release years due to regional premiere differences
  const yearDiff = Math.abs(
    parseInt(item.itemTitleYear, 10) - parseInt(item.titleYear, 10),
  );
  // Treat unparseable years as compatible rather than dropping results.
  return Number.isNaN(yearDiff) || yearDiff <= 1;
};

const hasEpisodeMarkerInTitleAndFilename = (item) =>
  ["episode", "part"].some(
    (keyword) =>
      item.behaviorHints.filename.toLowerCase().includes(keyword) &&
      Object.values(item.titles).some((title) => title?.includes(keyword)),
  );

// Filter out items with low match score, exclude TV episodes when searching for movies, exclude
// protected files, and ensure series match the correct season/episode.
const shouldIncludeResult = (item, showInfo) => {
  if (!hasUsableMatch(item)) return false;
  if (!hasCompatibleYear(item)) return false;

  // Exclude TV episodes when searching for movies
  if (showInfo.type === "movie") {
    return !item.SeasonEpisode || hasEpisodeMarkerInTitleAndFilename(item);
  }

  // For series, keep only streams with correct season and episode
  if (showInfo.type === "series") {
    return (
      item.SeasonEpisode?.season === Number(showInfo.series) &&
      item.SeasonEpisode?.episode === Number(showInfo.episode)
    );
  }

  return true;
};

const compareStreams = (a, b) => {
  if (a.strongMatch && b.strongMatch) {
    // Compare strong matches by match, positive votes and size. Do not use `fulltextMatch` since we
    // know `match` should provide a better metric here. Using both `match` and `fulltextMatch`
    // leads ot the fact that other criteria are basically ignored.
    if (a.match !== b.match) return b.match - a.match;
    if (Number(a.posVotes) !== Number(b.posVotes))
      return Number(b.posVotes) - Number(a.posVotes);
    return b.behaviorHints.videoSize - a.behaviorHints.videoSize;
  } else if (!a.strongMatch && !b.strongMatch) {
    // Compare weak matches by match, fulltextMatch, positive votes and size. Note that `match`
    // below is the strong-threshold but still is the primary indicator of quality.
    if (a.match !== b.match) return b.match - a.match;
    if (a.fulltextMatch !== b.fulltextMatch)
      return b.fulltextMatch - a.fulltextMatch;
    if (Number(a.posVotes) !== Number(b.posVotes))
      return Number(b.posVotes) - Number(a.posVotes);
    return b.behaviorHints.videoSize - a.behaviorHints.videoSize;
  } else {
    // One is strong and the other is not, compare by match since they definitely won't be the same.
    return b.match - a.match;
  }
};

// Main orchestration function - searches for streams matching showInfo
const searchStreams = async (showInfo, token, inputPreferences) => {
  const preferences = normalizePreferences(inputPreferences);
  const queries = getQueries(showInfo);

  // Get all results from different queries
  const searchStartMs = performance.now();
  const searches = await Promise.allSettled(
    queries.map((query) => wsSearch(query, token)),
  );
  const successful = searches.filter((result) => result.status === "fulfilled");
  if (searches.length && !successful.length) throw searches[0].reason;
  let results = successful.map((result) => result.value);
  const searchDurationMs = Math.round(performance.now() - searchStartMs);
  console.log(`Executing all search queries: ${searchDurationMs}ms`);

  // Deduplicate results by ident
  results = Object.values(
    results.flat().reduce((acc, item) => {
      acc[item.ident] = item;
      return acc;
    }, {}),
  );

  return results
    .filter(isPlayableFile)
    .map((item) => {
      const enhanced = enhanceItem(item, showInfo);
      const matchScores = calculateMatchScores(enhanced);
      return {
        stream: mapToStream(enhanced, matchScores, token),
        withinLimits: withinLimits(item, preferences),
      };
    })
    .filter(({ stream }) => shouldIncludeResult(stream, showInfo))
    .sort((a, b) => {
      // Prefer size and resolution within the same relevance group, keeping
      // over-limit streams as fallbacks without promoting weaker title matches.
      if (sameRelevanceGroup(a.stream, b.stream)) {
        const quality = Number(b.withinLimits) - Number(a.withinLimits);
        if (quality) return quality;
      }
      return (
        comparePreferredLanguage(a.stream, b.stream, preferences) ||
        compareStreams(a.stream, b.stream)
      );
    })
    .slice(0, 100)
    .map(({ stream }) => stream);
};

module.exports = {
  searchStreams,
  // Export for testing
  compareStreams,
};
