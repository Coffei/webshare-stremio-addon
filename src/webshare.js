const { createHash } = require("node:crypto");
const { request } = require("./request");
const { AddonError } = require("./errors");
const { createTTLCache } = require("./cache");
const {
  readWebshareResponse,
  requireValue,
  findValue,
} = require("./webshareResponse");
const { md5Crypt } = require("./md5Crypt");
const formencode = require("form-urlencoded");
const ptt = require("parse-torrent-title");
const { extractSeasonEpisode, extractLanguage } = require("./filenameParser");
const { fileAvailability, isPlayableFile } = require("./fileAvailability");
const { formatDescription } = require("./streamMetadata");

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

const postApi = async (path, params) => {
  const resp = await request(
    "post",
    `https://webshare.cz/api/${path}/`,
    formencode(params),
    { headers },
  );
  return readWebshareResponse(resp);
};

const parseFilenameMetadata = (filename) => ({
  language: extractLanguage(filename),
  parsedTitle: ptt.parse(filename),
  SeasonEpisode: extractSeasonEpisode(filename),
});

const parseSearchFile = (el) => {
  const ident = requireValue(el.children, "ident");
  const size = requireValue(el.children, "size");
  const posVotes = requireValue(el.children, "positive_votes");
  const negVotes = requireValue(el.children, "negative_votes");
  const name = requireValue(el.children, "name");
  return {
    ident,
    name,
    posVotes,
    negVotes,
    img: findValue(el.children, "img"),
    size: parseInt(size, 10),
    ...parseFilenameMetadata(name),
    ...fileAvailability(el.children),
  };
};

const readSize = (children) => {
  const rawSize = requireValue(children, "size");
  if (!Number.isFinite(Number(rawSize)) || Number(rawSize) < 0)
    throw new AddonError("service_unavailable");
  return parseInt(rawSize, 10);
};

const formatSeasonEpisode = (season, episode) =>
  season != null && episode != null
    ? `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
    : "";

const buildDisplayName = (filename, { title, season, episode }) =>
  `${title || filename} ${formatSeasonEpisode(season, episode)}`.trim();

const parseFileInfo = (children) => {
  const availability = fileAvailability(children);
  if (!isPlayableFile(availability)) return null;

  const filename = requireValue(children, "name");
  const file = {
    filename,
    ...parseFilenameMetadata(filename),
    posVotes: findValue(children, "positive_votes") || "0",
    negVotes: findValue(children, "negative_votes") || "0",
    size: readSize(children),
  };
  return {
    ...file,
    name: buildDisplayName(filename, file.parsedTitle),
    description: formatDescription(file, [findValue(children, "description")]),
    stripe: findValue(children, "stripe"),
    ...availability,
  };
};

const search = async (query, token) => {
  const children = await postApi("search", {
    what: query,
    category: "video",
    limit: 100,
    wst: token,
  });
  return children
    .filter((el) => el.name === "file")
    .filter((el) => isPlayableFile(fileAvailability(el.children)))
    .map(parseSearchFile);
};

const webshare = {
  saltPassword: async (user, password) => {
    const children = await postApi("salt", { username_or_email: user });
    const salt = requireValue(children, "salt");
    return createHash("sha1").update(md5Crypt(password, salt)).digest("hex");
  },
  login: async (user, saltedPassword) => {
    const children = await postApi("login", {
      username_or_email: user,
      password: saltedPassword,
      keep_logged_in: 1,
    });
    return requireValue(children, "token");
  },

  validateSession: async (token) => {
    // The official web client clears authentication on GET_USER_DATA_1.
    // https://webshare.cz/includes.php (ws.User.load)
    const children = await postApi("user_data", {
      wst: token,
      skip_vip_check: 0,
    });
    requireValue(children, "id");
    return true;
  },

  search,

  getById: async (id, token) => {
    const children = await postApi("file_info", { ident: id, wst: token });
    const info = parseFileInfo(children);
    if (!info) return null;
    return { ident: id, ...info };
  },

  getUrl: (ident, token) =>
    playbackUrlCache.get(JSON.stringify([ident, token]), async () => {
      const children = await postApi("file_link", {
        ident,
        download_type: "video_stream",
        force_https: 1,
        wst: token,
      });
      return requireValue(children, "link");
    }),
};
module.exports = {
  ...webshare,
  clearPlaybackUrlCache: playbackUrlCache.clear,
  PLAYBACK_URL_TTL_MS,
};
