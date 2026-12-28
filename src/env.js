const host = process.argv.includes("--dev")
  ? "localhost:61613"
  : "ws-stremio.jotr.cz";

const url = process.argv.includes("--dev")
  ? "http://localhost:61613/"
  : "https://ws-stremio.jotr.cz/";

module.exports = { host, url };
