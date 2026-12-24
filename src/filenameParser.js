const uNAN = "[^\\p{L}\\p{N}]"; // Unicode non-alphanumeric

const languageMap = {
  CZECH: "CZ",
  CZ: "CZ",
  CZE: "CZ",
  CS: "CZ",
  CES: "CZ",
  ČEŠTINA: "CZ",
  ČESKY: "CZ",
  CESTINA: "CZ",
  CESKY: "CZ",
  EN: "EN",
  ENG: "EN",
  SLOVAK: "SK",
  SLOVENSKY: "SK",
  SK: "SK",
  SLO: "SK",
  SLK: "SK",
  SLOVENČINA: "SK",
  SLOVENCINA: "SK",
};

// Longer codes must be tried first so e.g. CZECH wins over CZ.
const langCodes = Object.keys(languageMap).sort((a, b) => b.length - a.length);
const subtitleKeywords = ["tit", "titulky", "subs", "sub"];
const audioKeywords = ["audio", "dabing", "dab", "dubbing", "dub"];

// Language patterns use non-alphanumeric boundaries to avoid matching inside words.
// Subtitle keywords with a language code, e.g. "titulky CZ", "CZ titulky" or "CZsub".
const subtitlePattern = new RegExp(
  `(?:^|${uNAN})(?:${subtitleKeywords.join("|")})${uNAN}*(${langCodes.join("|")})(?:${uNAN}|$)` + // subtitle keyword, separators, language code
    `|(?:^|${uNAN})(${langCodes.join("|")})${uNAN}*(?:${subtitleKeywords.join("|")})(?:${uNAN}|$)`, // language code, separators, subtitle keyword
  "giu",
);

// A language code isolated by non-alphanumeric boundaries, or followed by an audio keyword.
const generalPattern = new RegExp(
  `(?:^|${uNAN})(${langCodes.join("|")})(?=${uNAN}|$)` + // isolated language code
    `|(${langCodes.join("|")})(?:${audioKeywords.join("|")})`, // language code followed by an audio keyword
  "giu",
);

const findLanguages = (filename, pattern) =>
  [...filename.matchAll(pattern)]
    .flatMap((match) => match.slice(1))
    .map((code) => languageMap[code?.toUpperCase()])
    .filter(Boolean);

function extractLanguage(filename) {
  const subtitleLanguages = new Set(findLanguages(filename, subtitlePattern));
  const subtitleLabels = [...subtitleLanguages].map(
    (lang) => `${lang} titulky`,
  );
  const audioLanguages = findLanguages(filename, generalPattern).filter(
    (lang) => !subtitleLanguages.has(lang),
  );
  const languages = new Set([...subtitleLabels, ...audioLanguages]);

  return languages.size ? [...languages].sort().join("|") : null;
}

function extractSeasonEpisode(filename) {
  // Handle 01x01 (001) with any non-alphanumeric characters as separators
  const standardRegex = new RegExp(
    `(?:^|${uNAN})(?:(?:s|season\\s*)(\\d{1,2})${uNAN}*(?:e|ep|episode\\s*)(\\d{1,3})` + //e.g. S01E01
      `|(\\d{1,2})(?!${uNAN}x26[456])${uNAN}*(?:x|×)${uNAN}*(\\d{1,3}))(?:${uNAN}|$)`, //e.g. 01 x 01, ignores a codec that might look like a episode (e.g. `audio 5.1 x264`)
    "iu",
  );

  // Handle episode-only and part-based formats with unified regex
  // Matches: e01, ep 01, episode 01, #01, part 1, pt 1, part.1, pt.1, etc.
  const episodeOrPartRegex = new RegExp(
    `(?:^|${uNAN})(?:(?:e|ep|episode|#|part|pt)${uNAN}*(\\d{1,3}))(?:${uNAN}|$)`,
    "iu",
  );

  // Try each regex in order of specificity
  let match = filename.match(standardRegex);
  if (match) {
    if (match[1] && match[2]) {
      return {
        season: parseInt(match[1], 10),
        episode: parseInt(match[2], 10),
      };
    } else if (match[3] && match[4]) {
      return {
        season: parseInt(match[3], 10),
        episode: parseInt(match[4], 10),
      };
    }
  }

  match = filename.match(episodeOrPartRegex);
  if (match) {
    return { season: 1, episode: parseInt(match[1], 10) }; // Assume season 1 for episode-only or part-based
  }

  return null; // No match found
}

module.exports = { extractLanguage, extractSeasonEpisode };
