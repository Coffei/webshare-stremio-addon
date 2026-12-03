const { request } = require("./request");
const { AddonError } = require("./errors");
const { createTTLCache } = require("./cache");
const {
  readWebshareResponse,
  requireValue,
  valueOf,
} = require("./webshareResponse");
const md5 = require("cryptmd5");
const sha1 = require("sha1");
const formencode = require("form-urlencoded");
const { filesize } = require("filesize");
const ptt = require("parse-torrent-title");
const { extractSeasonEpisode, extractLanguage } = require("./filenameParser");
const { fileAvailability, isPlayableFile } = require("./fileAvailability");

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
    return sha1(md5.cryptMD5(password, salt));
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
