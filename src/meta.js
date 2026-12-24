let tmdbPrivateKey;
try {
  tmdbPrivateKey = require("../config/keys").tmdbApiKey;
} catch (e) {}

const { request } = require("./request");
const { AddonError } = require("./errors");
const { createTTLCache } = require("./cache");
const metadataCache = createTTLCache({
  name: "metadata",
  ttl: 5 * 60 * 1000,
  maxEntries: 500,
});

const getTmdbKey = async () => {
  const key = tmdbPrivateKey || (await require("freekeys")())?.tmdb_key;
  if (!key) throw new Error("TMDB metadata is temporarily unavailable.");
  return key;
};

const parseId = (type, id) => {
  if (type === "movie") return { id };
  if (type !== "series") return null;
  const [seriesId, series, episode, extra] = id.split(":");
  if (extra || !seriesId || !/^\d+$/.test(series) || !/^\d+$/.test(episode)) {
    return null;
  }
  return { id: seriesId, series, episode };
};

const findInCinemeta = async (type, parsedId) => {
  const resp = await request(
    "get",
    `https://v3-cinemeta.strem.io/meta/${type}/${parsedId.id}.json`,
  );
  const meta = resp.body?.meta;
  if (meta === null) return null;
  if (typeof meta?.name !== "string" || !meta.name.trim())
    throw new AddonError("service_unavailable");
  return {
    name: meta.name,
    originalName: null,
    type,
    ...(type === "series"
      ? { series: parsedId.series, episode: parsedId.episode, year: null }
      : { year: meta.releaseInfo }),
  };
};

const tmdbTitleKey = (type) => (type === "series" ? "name" : "title");

const tmdbEndpoint = (type, parsedId, byImdb, key) => {
  const resource = byImdb
    ? `find/${parsedId.id}`
    : `${type === "series" ? "tv" : "movie"}/${parsedId.id}`;
  const source = byImdb ? "&external_source=imdb_id" : "";
  return `https://api.themoviedb.org/3/${resource}?api_key=${encodeURIComponent(key)}${source}`;
};

const validateTmdbTitle = (result, titleKey) => {
  const title = result?.[titleKey];
  if (typeof title !== "string" || !title.trim()) {
    throw new Error("Invalid TMDB metadata response.");
  }
  return result;
};

const parseTmdbResult = (body, type, byImdb) => {
  const titleKey = tmdbTitleKey(type);
  if (!byImdb) return validateTmdbTitle(body, titleKey);
  const resultsKey = type === "series" ? "tv_results" : "movie_results";
  const results = body?.[resultsKey];
  if (!Array.isArray(results)) {
    throw new Error("Invalid TMDB metadata response.");
  }
  return results.length ? validateTmdbTitle(results[0], titleKey) : null;
};

const fetchTmdbTitle = async (endpoint, type, byImdb, language) => {
  const url = endpoint + (language ? `&language=${language}` : "");
  const resp = await request("get", url);
  return parseTmdbResult(resp.body, type, byImdb);
};

const buildTmdbShowInfo = (type, parsedId, primary, nameSk, nameEn) => {
  const titleKey = tmdbTitleKey(type);
  const isSeries = type === "series";
  return {
    name: primary[titleKey],
    nameSk: nameSk?.[titleKey],
    nameEn: nameEn?.[titleKey],
    originalName: primary[isSeries ? "original_name" : "original_title"],
    type,
    ...(isSeries
      ? { series: parsedId.series, episode: parsedId.episode, year: null }
      : { year: primary.release_date?.substring(0, 4) }),
  };
};

const findInTmdb = async (type, parsedId, byImdb) => {
  const key = await getTmdbKey();
  const endpoint = tmdbEndpoint(type, parsedId, byImdb, key);
  const fetchTitle = (language) =>
    fetchTmdbTitle(endpoint, type, byImdb, language);

  // An optional translation must not make a usable title unavailable.
  const translations = await Promise.allSettled([
    fetchTitle("cs"),
    fetchTitle("sk"),
  ]);
  const [cs, sk] = translations.map((result) =>
    result.status === "fulfilled" ? result.value : null,
  );
  const primary = cs || sk;
  if (!primary) {
    if (translations.some((result) => result.status === "fulfilled"))
      return null;
    throw translations[0].reason;
  }

  // Preserve the localized and original titles when the English lookup fails.
  const en =
    primary.original_language === "en"
      ? null
      : await fetchTitle().catch(() => null);

  return buildTmdbShowInfo(type, parsedId, primary, sk, en);
};

const loadShowInfo = async (type, id) => {
  const parsedId = parseId(type, id);
  if (!parsedId) return null;
  try {
    const result = await findInTmdb(type, parsedId, true);
    if (result) return result;
  } catch (e) {
    // Cinemeta remains available when keys, TMDB or a translation fail.
  }
  return findInCinemeta(type, parsedId);
};

const loadShowInfoInTmdb = async (type, id) => {
  const parsedId = parseId(type, id);
  return parsedId ? findInTmdb(type, parsedId, false) : null;
};

const findShowInfo = (type, id) =>
  metadataCache.get(JSON.stringify(["imdb", type, id]), () =>
    loadShowInfo(type, id),
  );
const findShowInfoInTmdb = (type, id) =>
  metadataCache.get(JSON.stringify(["tmdb", type, id]), () =>
    loadShowInfoInTmdb(type, id),
  );

module.exports = {
  findShowInfo,
  findShowInfoInTmdb,
  clearMetadataCache: metadataCache.clear,
};
