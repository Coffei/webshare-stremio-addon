const { getCopy, normalizeLanguage } = require("./setupCopy");
const { MIN_FILE_SIZE_GB, MAX_FILE_SIZE_GB } = require("../preferences");
const { html, attrs } = require("./html");
const documentShell = require("./documentShell");

function landingTemplate(
  manifest,
  error,
  configValues = {},
  language = "en",
  submitted = false,
) {
  const lang = normalizeLanguage(language);
  const text = getCopy(lang);
  const credentialsInvalid = Boolean(
    error && (!error.code || error.code === "invalid_credentials"),
  );
  const errorMessage = error
    ? typeof error === "string"
      ? error
      : text.failures?.[error.code] || error.message || text.credentials
    : "";
  const fields = (manifest.config || []).map((element) => {
    const key = element.key;
    const title = text[element.key] || element.title;
    const hasError = Boolean(
      error &&
      (Array.isArray(error.fields)
        ? error.fields.includes(element.key)
        : credentialsInvalid && ["login", "password"].includes(element.key)),
    );
    const help = text[`${element.key}Help`];
    const describedBy = [
      hasError ? "setup-error" : "",
      help ? `${element.key}-help` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const fieldAttributes = {
      "aria-invalid": hasError ? "true" : false,
      "aria-describedby": describedBy || false,
    };
    const value = configValues[element.key] ?? element.default ?? "";
    if (["text", "number", "password"].includes(element.type)) {
      const isLogin = element.key === "login";
      const isMaxFileSize = element.key === "maxFileSizeGb";
      const input = html`<input${attrs({
        type: element.type,
        id: key,
        name: key,
        value: element.type === "password" ? "" : value,
        autocomplete: isLogin
          ? "username"
          : element.type === "password"
            ? "current-password"
            : false,
        autocapitalize: isLogin ? "none" : false,
        spellcheck: isLogin ? "false" : false,
        required: element.required,
        min: isMaxFileSize ? MIN_FILE_SIZE_GB : false,
        max: isMaxFileSize ? MAX_FILE_SIZE_GB : false,
        step: isMaxFileSize ? "any" : false,
        inputmode: isMaxFileSize ? "decimal" : false,
        ...fieldAttributes,
      })}>`;
      const toggle =
        element.type === "password"
          ? html`<button${attrs({
              class: "password-toggle secondary",
              type: "button",
              "data-password-target": key,
              "data-show": text.showPassword,
              "data-hide": text.hidePassword,
              "aria-controls": key,
              "aria-pressed": "false",
              hidden: true,
            })}>${text.showPassword}</button>`
          : "";
      return html`<div class="form-element"><label for="${key}">${title}</label>${input}${toggle}${help ? html`<p class="field-help" id="${key}-help">${help}</p>` : ""}</div>`;
    }
    if (element.type === "select") {
      const selectedValue = String(
        value || element.options?.[0]?.value || element.options?.[0] || "",
      );
      const options = (element.options || []).map((option) => {
        const optionValue = typeof option === "object" ? option.value : option;
        const label =
          text.preferenceOptions?.[element.key]?.[optionValue] ||
          (typeof option === "object" ? option.label : option);
        return html`<option${attrs({
          value: optionValue,
          selected: String(optionValue) === selectedValue,
        })}>${label}</option>`;
      });
      const control = html`<select${attrs({
        id: key,
        name: key,
        required: element.required,
        ...fieldAttributes,
      })}>${options}</select>`;
      return html`<div class="form-element"><label for="${key}">${title}</label>${control}${help ? html`<p class="field-help" id="${key}-help">${help}</p>` : ""}</div>`;
    }
    if (element.type === "checkbox") {
      const checked = Object.prototype.hasOwnProperty.call(
        configValues,
        element.key,
      )
        ? Boolean(configValues[element.key])
        : !submitted &&
          (element.default === true || element.default === "checked");
      return html`<div class="form-element checkbox"><input${attrs({
        type: "checkbox",
        id: key,
        name: key,
        checked,
        required: element.required,
      })}><label for="${key}">${title}</label></div>`;
    }
    return "";
  });

  const body = html`<main id="addon">
    <nav class="language" aria-label="${text.language}"><a${attrs({
      href: "/configure?lang=en",
      lang: "en",
      "aria-current": lang === "en" ? "page" : false,
    })}>English</a><a${attrs({
      href: "/configure?lang=cs",
      lang: "cs",
      "aria-current": lang === "cs" ? "page" : false,
    })}>Čeština</a></nav>
    <header><img class="logo" src="/mystatic/logo.png" width="80" height="80" alt="${text.logo}"><div><h1>${manifest.name}</h1><p class="version">v${manifest.version || "0.0.0"}</p></div></header>
    <p>${text.intro}</p>
    <h2>${text.heading}</h2>
    <p class="notice">${text.premium} <a href="https://webshare.cz/">${text.account}</a></p>
    <ol>${text.steps.map((step) => html`<li>${step}</li>`)}</ol>
    ${
      error
        ? html`<div class="error" id="setup-error" role="alert" tabindex="-1">
            <p>${errorMessage}</p>
            <p>
              ${error.code === "INVALID_PREFERENCES" ? text.preferenceRetry : credentialsInvalid ? text.retry : text.retryService}
            </p>
          </div>`
        : ""
    }
    ${
      fields.length
        ? html`<form${attrs({
            id: "mainForm",
            action: "/configure",
            method: "POST",
            "data-checking": text.checking,
          })}>
            <input type="hidden" name="lang" value="${lang}" />
            ${fields}
            <div class="actions">
              <button${attrs({
                type: "submit",
                name: "install",
                value: "desktop",
              })}>${text.desktop}</button><button${attrs({
                class: "secondary",
                type: "submit",
                name: "install",
                value: "web",
              })}>${text.web}</button>
            </div>
            <p${attrs({
              id: "setup-status",
              class: "status",
              role: "status",
              "aria-live": "polite",
            })}></p>
          </form>`
        : ""
    }
    <section class="help" aria-labelledby="help-heading"><h2 id="help-heading">${text.help}</h2><p>${text.noStreams}</p><p>${text.update}</p><a href="https://github.com/Coffei/webshare-stremio-addon/issues">${text.report}</a></section>
    <p class="privacy">${text.privacy}</p>
    ${manifest.contactEmail ? html`<p class="contact"><a href="mailto:${manifest.contactEmail}">${manifest.contactEmail}</a></p>` : ""}
  </main>`;

  return String(
    documentShell({
      lang,
      title: html`${manifest.name} - Stremio Addon`,
      script: "configure.js",
      body,
    }),
  );
}

module.exports = landingTemplate;
