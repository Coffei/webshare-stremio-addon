const { performance } = require("node:perf_hooks");
const { request } = require("./request");
const { AddonError } = require("./errors");
const { createTTLCache } = require("./cache");
const {
  readWebshareResponse,
  requireValue,
  valueOf,
} = require("./webshareResponse");
const md5 = require("nano-md5");
const sha1 = require("sha1");
const formencode = require("form-urlencoded");
const { filesize } = require("filesize");
const ptt = require("parse-torrent-title");
const stringSimilarity = require("string-similarity");
const { extractSeasonEpisode, extractLanguage } = require("./filenameParser");
const { buildStreamMetadata } = require("./streamMetadata");
const { url } = require("./env");
const { streamUrl } = require("./streamUrl");
const { fileAvailability, isPlayableFile } = require("./fileAvailability");
const {
  normalizePreferences,
  withinLimits,
  sameRelevanceGroup,
  comparePreferredLanguage,
} = require("./preferences");

const PLAYBACK_URL_TTL_MS = 10 * 60 * 1000;
const playbackUrlCache = createTTLCache({
  name: "playback-links",
  ttl: PLAYBACK_URL_TTL_MS,
  maxEntries: 500,
});

const headers = {
  "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
  accept: "text/xml; charset=UTF-8",
};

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
  if (info.type == "series") {
    return names.flatMap((name) => {
      const series = info.series.padStart(2, "0");
      const episode = info.episode.padStart(2, "0");
      return [`${name} S${series}E${episode}`, `${name} ${series}x${episode}`];
    });
  } else {
    // add queries with the release year appended, helps to find relevant files for movies with generic name like Mother (tt1216496) or Soul (tt2948372)
    names.push(...names.map((name) => name + " " + info.year));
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

const calculateMatchScores = (item, showInfo) => {
  //if there is parsed year of release for found stream, add it to comparison to have better sorting results
  const titleYear =
    showInfo.type === "movie" &&
    item.parsedTitle.year &&
    showInfo.year &&
    !ptt.parse(showInfo.originalName).year //if there is year in title, do not compare years e.g. Wonder Woman 1984 (2020)
      ? `${showInfo.year}`
      : "";
  const itemTitleYear =
    showInfo.type === "movie" &&
    item.parsedTitle.year &&
    showInfo.year &&
    !ptt.parse(showInfo.originalName).year //if there is year in title, do not compare years e.g. Wonder Woman 1984 (2020)
      ? `${item.parsedTitle.year}`
      : "";

  const cleanedItemTitle = cleanTitle(item.parsedTitle.title) + itemTitleYear;
  const cleanedItemName = cleanTitle(item.name);

  const title = showInfo.name && normalizeText(showInfo.name + titleYear);
  const titleSk = showInfo.nameSk && normalizeText(showInfo.nameSk + titleYear);
  const titleEn = showInfo.nameEn && normalizeText(showInfo.nameEn + titleYear);
  const titleOriginal =
    showInfo.originalName && normalizeText(showInfo.originalName + titleYear);

  const matchTitles = [
    title,
    titleOriginal,
    titleSk,
    titleEn,
    titleSk && titleOriginal && titleSk + "/" + titleOriginal,
    title && titleOriginal && title + "/" + titleOriginal,
    titleSk && titleEn && titleSk + "/" + titleEn,
    title && titleEn && title + "/" + titleEn,
    titleEn && titleOriginal && titleEn + "/" + titleOriginal,
    titleOriginal && titleEn && titleOriginal + "/" + titleEn,
  ].filter((q) => q);

  const titleMatch = stringSimilarity.findBestMatch(
    cleanedItemTitle,
    matchTitles,
  ).bestMatch.rating;

  const nameMatch = stringSimilarity.findBestMatch(cleanedItemName, matchTitles)
    .bestMatch.rating;

  return {
    titleYear,
    itemTitleYear,
    cleanedItemTitle,
    titleMatch,
    nameMatch,
    titles: [title, titleSk, titleEn, titleOriginal],
  };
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
    ...buildStreamMetadata(item, { strongMatch }),
    ident: item.ident,
    language: item.language,
    titleYear: matchScores.titleYear,
    itemTitleYear: matchScores.itemTitleYear,
    url: streamUrl(item.ident, token),
    match: matchScores.titleMatch,
    strongMatch,
    fulltextMatch,
    weakMatch,
    SeasonEpisode: item.SeasonEpisode,
    posVotes: item.posVotes,
    titles: matchScores.titles,
    parsedTitle: matchScores.cleanedItemTitle,
    protected: item.protected,
  };
};

// Filter out items with low match score, exclude TV episodes when searching for movies, exclude
// protected files, and ensure series match the correct season/episode.
const shouldIncludeResult = (item, showInfo) => {
  if (item.protected) return false;
  if (!item.strongMatch && !item.weakMatch) return false;
  if (item.itemTitleYear != item.titleYear) return false;

  // Exclude TV episodes when searching for movies
  if (
    showInfo.type == "movie" &&
    item.SeasonEpisode &&
    !["episode", "part"].some((keyword) => {
      return (
        item.behaviorHints.filename.toLowerCase().includes(keyword) &&
        item.titles.some((title) => title?.includes(keyword))
      );
    })
  ) {
    return false;
  }

  // For series, keep only streams with correct season and episode
  if (
    showInfo.type == "series" &&
    (item.SeasonEpisode?.season != showInfo.series ||
      item.SeasonEpisode?.episode != showInfo.episode)
  ) {
    return false;
  }

  return true;
};

const compareStreams = (a, b) => {
  if (a.strongMatch && b.strongMatch) {
    // Compare strong matches by match, positive votes and size. Do not use `fulltextMatch` since we
    // know `match` should provide a better metric here. Using both `match` and `fulltextMatch`
    // leads ot the fact that other criteria are basically ignored.
    if (a.match != b.match) return b.match - a.match;
    if (a.posVotes != b.posVotes) return b.posVotes - a.posVotes;
    return b.behaviorHints.videoSize - a.behaviorHints.videoSize;
  } else if (!a.strongMatch && !b.strongMatch) {
    // Compare weak matches by match, fulltextMatch, positive votes and size. Note that `match`
    // below is the strong-threshold but still is the primary indicator of quality.
    if (a.match != b.match) return b.match - a.match;
    if (a.fulltextMatch != b.fulltextMatch)
      return b.fulltextMatch - a.fulltextMatch;
    if (a.posVotes != b.posVotes) return b.posVotes - a.posVotes;
    return b.behaviorHints.videoSize - a.behaviorHints.videoSize;
  } else {
    // One is strong and the other is not, compare by match since they definitely won't be the same.
    return b.match - a.match;
  }
};

const search = async (query, token) => {
  const data = formencode({
    what: query,
    category: "video",
    limit: 100,
    wst: token,
  });
  const resp = await request("post", "https://webshare.cz/api/search/", data, {
    headers,
  });
  const children = readWebshareResponse(resp);
  const files = children.filter((el) => el.name == "file");

  return files
    .filter((el) => isPlayableFile(fileAvailability(el.children)))
    .map((el) => {
      const ident = requireValue(el.children, "ident");
      const size = requireValue(el.children, "size");
      const posVotes = requireValue(el.children, "positive_votes");
      const negVotes = requireValue(el.children, "negative_votes");
      const name = requireValue(el.children, "name");
      const img = valueOf(el.children, "img");
      return {
        ident,
        name,
        posVotes,
        negVotes,
        img,
        size: parseInt(size, 10),
        language: extractLanguage(name),
        parsedTitle: ptt.parse(name),
        SeasonEpisode: extractSeasonEpisode(name),
        ...fileAvailability(el.children),
      };
    });
};

const webshare = {
  saltPassword: async (user, password) => {
    const saltResp = await request(
      "post",
      "https://webshare.cz/api/salt/",
      formencode({ username_or_email: user }),
      { headers },
    );
    const salt = requireValue(readWebshareResponse(saltResp), "salt");
    return sha1(md5.crypt(password, salt));
  },
  login: async (user, saltedPassword) => {
    const data = formencode({
      username_or_email: user,
      password: saltedPassword,
      keep_logged_in: 1,
    });
    const resp = await request("post", "https://webshare.cz/api/login/", data, {
      headers,
    });
    return requireValue(readWebshareResponse(resp), "token");
  },

  directSearch: async (query, token) => search(query, token),

  validateSession: async (token) => {
    // The official web client clears authentication on GET_USER_DATA_1.
    // https://webshare.cz/includes.php (ws.User.load)
    const response = await request(
      "post",
      "https://webshare.cz/api/user_data/",
      formencode({ wst: token, skip_vip_check: 0 }),
      { headers },
    );
    requireValue(readWebshareResponse(response), "id");
    return true;
  },

  search,

  getById: async (id, token) => {
    const data = formencode({ ident: id, wst: token });
    const resp = await request(
      "post",
      "https://webshare.cz/api/file_info/",
      data,
      { headers },
    );
    const children = readWebshareResponse(resp);
    const availability = fileAvailability(children);
    if (!isPlayableFile(availability)) return null;

    const size = requireValue(children, "size");
    if (!Number.isFinite(Number(size)) || Number(size) < 0)
      throw new AddonError("service_unavailable");
    const posVotes = valueOf(children, "positive_votes") || "0";
    const negVotes = valueOf(children, "negative_votes") || "0";
    const filename = requireValue(children, "name");
    const desc = valueOf(children, "description") || "";
    const stripe = valueOf(children, "stripe");

    const lang = extractLanguage(filename);
    const parsedTitle = ptt.parse(filename);
    const { title, season, episode } = parsedTitle;
    const seasonEpisode =
      season != null && episode != null
        ? `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
        : "";
    const name = `${title || filename} ${seasonEpisode}`.trim();

    const description =
      filename +
      (lang ? `\n🌐 ${lang}` : "") +
      `\n👍 ${posVotes} 👎 ${negVotes}` +
      `\n💾 ${filesize(size)}` +
      `\n${desc}`;

    return {
      ident: id,
      name,
      filename,
      description,
      posVotes,
      negVotes,
      stripe,
      size: parseInt(size, 10),
      language: lang,
      parsedTitle,
      SeasonEpisode: extractSeasonEpisode(filename),
      ...availability,
    };
  },

  // improve movie query by adding year with movies
  // search localized names too
  // we could also combine multiple different queries to get better results
  search: async (showInfo, token, inputPreferences = {}) => {
    const preferences = normalizePreferences(inputPreferences);
    const queries = getQueries(showInfo);

    // Get all results from different queries
    const searchStartMs = performance.now();
    const searches = await Promise.allSettled(
      queries.map((query) => search(query, token)),
    );
    const successful = searches.filter(
      (result) => result.status === "fulfilled",
    );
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
        const matchScores = calculateMatchScores(item, showInfo);
        return {
          stream: mapToStream(item, matchScores, token),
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
  },

  getUrl: (ident, token) =>
    playbackUrlCache.get(JSON.stringify([ident, token]), async () => {
      const data = formencode({
        ident,
        download_type: "video_stream",
        force_https: 1,
        wst: token,
      });
      const resp = await request(
        "post",
        "https://webshare.cz/api/file_link/",
        data,
        { headers },
      );
      return requireValue(readWebshareResponse(resp), "link");
    }),
};
module.exports = {
  ...webshare,
  clearPlaybackUrlCache: playbackUrlCache.clear,
  PLAYBACK_URL_TTL_MS,
};
