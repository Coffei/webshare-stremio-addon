const { getCopy, normalizeLanguage } = require("./setupCopy");
const { html, attrs } = require("./html");
const documentShell = require("./documentShell");

function installationTemplate(
  manifest,
  links,
  language,
  preferred = "desktop",
) {
  const lang = normalizeLanguage(language);
  const text = getCopy(lang);
  const actions = [
    { key: "desktop", url: links.desktopUrl, label: text.openDesktop },
    { key: "web", url: links.webUrl, label: text.openWeb },
  ].sort((a) => (a.key === preferred ? -1 : 1));

  const body = html`<main id="addon">
    <header><img class="logo" src="/mystatic/logo.png" width="80" height="80" alt="${text.logo}"><h1>${text.ready}</h1></header>
    <p>${text.readyDetail}</p>
    <div class="actions installation-actions">${actions.map(
      (action) =>
        html`<a${attrs({
          id: `open-${action.key}`,
          class: action.key === preferred ? "button" : "button secondary",
          href: action.url,
          rel: "noreferrer noopener",
        })}>${action.label}</a>`,
    )}</div>
    <p>${text.finishInstall}</p>
    <section aria-labelledby="manual-heading">
      <h2 id="manual-heading">${text.manualHeading}</h2>
      <p id="manual-instructions">${text.manualInstructions}</p>
      <label for="installation-link">${text.installationLink}</label>
      <textarea${attrs({
        id: "installation-link",
        rows: "4",
        readonly: true,
        spellcheck: "false",
        "aria-describedby": "manual-instructions link-privacy",
      })}>${links.httpManifestUrl}</textarea>
      <button${attrs({
        id: "copy-installation-link",
        type: "button",
        "data-copying": text.copying,
        "data-copied": text.copied,
        "data-manual": text.manualCopy,
        hidden: true,
      })}>${text.copyLink}</button>
      <p id="copy-status" class="status" role="status" aria-live="polite"></p>
    </section>
    <p class="privacy" id="link-privacy">${text.privacy}</p>
    <p><a href="/configure?lang=${lang}">${text.backToSetup}</a></p>
  </main>`;

  return String(
    documentShell({
      lang,
      title: html`${text.ready} - ${manifest.name}`,
      script: "installation.js",
      body,
    }),
  );
}

module.exports = installationTemplate;
