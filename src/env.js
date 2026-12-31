const normalizeBaseUrl = (value) => {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("BASE_URL must be an http or https URL.");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
};

const url = process.env.BASE_URL
  ? normalizeBaseUrl(process.env.BASE_URL)
  : "http://localhost:61613/";

const host = new URL(url).host;

module.exports = { host, url };
