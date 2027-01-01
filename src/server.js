#!/usr/bin/env node

const app = require("./addon");

const port = process.env.PORT || 61613;
const server = app.listen(port, () => {
  console.log(`Server running at http://127.0.0.1:${port}/manifest.json`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
// serveHTTP(addonInterface, { port: process.env.PORT || 61613 })

// when you've deployed your addon, un-comment this line
// publishToCentral("https://my-addon.awesome/manifest.json")
// for more information on deploying, see: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/deploying/README.md
