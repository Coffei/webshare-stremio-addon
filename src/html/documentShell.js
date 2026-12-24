const { html, attrs } = require("./html");

/** Wrap page content in the shared HTML document shell. */
function documentShell({ lang, title, script, body }) {
  return html`<!DOCTYPE html>
<html${attrs({ lang })}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${title}</title>
  <link rel="icon" href="/mystatic/logo.png" type="image/png">
  <link rel="stylesheet" href="/mystatic/configure.css">
  <script src="/mystatic/${script}" defer></script>
</head>
<body>
${body}
</body>
</html>`;
}

module.exports = documentShell;
