class SafeHtml {
  constructor(value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );

const render = (value) => {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof SafeHtml) return value.toString();
  if (Array.isArray(value)) return value.map(render).join("");
  return escapeHtml(value);
};

/** Build an HTML fragment, escaping every interpolation by default. */
const html = (strings, ...values) =>
  new SafeHtml(
    strings.reduce(
      (output, part, index) => output + part + render(values[index]),
      "",
    ),
  );

/** Build an attribute string, omitting false, null and undefined values. */
const attrs = (map) =>
  new SafeHtml(
    Object.entries(map)
      .filter(([, value]) => value !== false && value != null)
      .map(([name, value]) =>
        value === true ? ` ${name}` : ` ${name}="${escapeHtml(value)}"`,
      )
      .join(""),
  );

module.exports = { SafeHtml, escapeHtml, html, attrs };
