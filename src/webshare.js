const { request } = require("./request");
const {
  AddonError,
  readWebshareResponse,
  requireValue,
  valueOf,
} = require("./errors");
const md5 = require("cryptmd5");
const sha1 = require("sha1");
const formencode = require("form-urlencoded");
const { filesize } = require("filesize");
const ptt = require("parse-torrent-title");
const { extractSeasonEpisode, extractLanguage } = require("./filenameParser");
const { fileAvailability, isPlayableFile } = require("./fileAvailability");

const webshareRequest = async (method, endpoint, data, options) => {
  try {
    return await request(method, endpoint, data, options);
  } catch (error) {
    if (error.statusCode === 401) {
      throw new AddonError(
        /\/(login|salt)\/$/.test(endpoint)
          ? "invalid_credentials"
          : "auth_expired",
      );
    }
    throw error;
  }
};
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
  const resp = await webshareRequest(
    "post",
    "https://webshare.cz/api/search/",
    data,
    {
      headers,
    },
  );
  const children = readWebshareResponse(resp);
  const files = children.filter((el) => el.name == "file");

  return files
    .filter((el) => isPlayableFile(fileAvailability(el.children)))
    .map((el) => {
      const ident = el.children.find((el) => el.name == "ident").value;
      const size = el.children.find((el) => el.name == "size").value;
      const posVotes = el.children.find(
        (el) => el.name == "positive_votes",
      ).value;
      const negVotes = el.children.find(
        (el) => el.name == "negative_votes",
      ).value;
      const name = el.children.find((el) => el.name == "name").value;
      const img = el.children.find((el) => el.name == "img")?.value;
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
    const saltResp = await webshareRequest(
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
    const resp = await webshareRequest(
      "post",
      "https://webshare.cz/api/login/",
      data,
      {
        headers,
      },
    );
    return requireValue(readWebshareResponse(resp), "token");
  },

  search,

  getById: async (id, token) => {
    const data = formencode({ ident: id, wst: token });
    const resp = await webshareRequest(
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
    const stripe = children.find((el) => el.name == "stripe")?.value;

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

  getUrl: async (ident, token) => {
    const data = formencode({
      ident,
      download_type: "video_stream",
      force_https: 1,
      wst: token,
    });
    const resp = await webshareRequest(
      "post",
      "https://webshare.cz/api/file_link/",
      data,
      { headers },
    );
    return requireValue(readWebshareResponse(resp), "link");
  },
};
module.exports = webshare;
