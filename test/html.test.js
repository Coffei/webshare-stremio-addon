const { escapeHtml, html, attrs } = require("../src/html/html");

describe("html tagged template", () => {
  test("escapes interpolated values by default", () => {
    const value = "<script>\"&'</script>";
    const output = String(html`<p>${value}</p>`);
    expect(output).toBe(`<p>${escapeHtml(value)}</p>`);
    expect(output).not.toContain("<script>");
  });

  test("renders nested fragments, arrays and skips falsy placeholders", () => {
    const item = (name) => html`<li>${name}</li>`;
    const output = String(
      html`<ul>${["a&b", "c<d"].map(item)}</ul>${false}${null}${undefined}`,
    );
    expect(output).toBe("<ul><li>a&amp;b</li><li>c&lt;d</li></ul>");
  });

  test("escapes text from the copy dictionary", () => {
    expect(String(html`<p>${"Webshare & friends"}</p>`)).toBe(
      "<p>Webshare &amp; friends</p>",
    );
  });
});

describe("attrs helper", () => {
  test("omits false, null and undefined attributes", () => {
    const output = String(
      attrs({
        id: "login",
        required: false,
        "aria-invalid": null,
        placeholder: undefined,
      }),
    );
    expect(output).toBe(' id="login"');
  });

  test("renders true as a boolean attribute and escapes values", () => {
    const output = String(
      attrs({
        checked: true,
        value: '"<x>',
        "data-role": "a&b",
      }),
    );
    expect(output).toBe(' checked value="&quot;&lt;x&gt;" data-role="a&amp;b"');
  });
});
