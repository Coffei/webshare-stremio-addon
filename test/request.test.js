const { request, REQUEST_TIMEOUT_MS } = require("../src/request");

const fetch = jest.fn();
globalThis.fetch = fetch;

const response = (status, body = "", contentType = "") => ({
  status,
  headers: {
    get: (name) => (name === "content-type" ? contentType : null),
  },
  text: async () => body,
});

beforeEach(() => jest.resetAllMocks());
afterEach(() => jest.useRealTimers());

test("aborts a stalled upstream request at the overall deadline", async () => {
  jest.useFakeTimers();
  fetch.mockImplementation(() => new Promise(() => {}));
  const result = request("get", "https://upstream.example/");
  const rejection = expect(result).rejects.toMatchObject({ code: "ETIMEDOUT" });
  await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
  await rejection;
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
});

test.each([null, {}, { status: 503 }, { status: 302 }])(
  "rejects invalid upstream HTTP responses: %p",
  async (upstream) => {
    fetch.mockResolvedValue(upstream);
    await expect(
      request("get", "https://upstream.example/"),
    ).rejects.toMatchObject({ code: "UPSTREAM_ERROR" });
  },
);

test("cleans up the deadline after successful and failed requests", async () => {
  jest.useFakeTimers();
  fetch
    .mockResolvedValueOnce(response(200, "{}", "application/json"))
    .mockRejectedValueOnce(new Error("offline"));
  await expect(request("get", "https://upstream.example/")).resolves.toEqual({
    statusCode: 200,
    body: {},
  });
  expect(jest.getTimerCount()).toBe(0);
  await expect(request("get", "https://upstream.example/")).rejects.toThrow(
    "offline",
  );
  expect(jest.getTimerCount()).toBe(0);
});

test("parses JSON and XML responses and sends request options", async () => {
  fetch
    .mockResolvedValueOnce(
      response(
        200,
        JSON.stringify({ ok: true }),
        "application/json; charset=utf-8",
      ),
    )
    .mockResolvedValueOnce(
      response(
        200,
        "<response><status>OK</status><size>42</size><file><ident>abc</ident></file></response>",
        "text/xml; charset=utf-8",
      ),
    );
  await expect(
    request("get", "https://upstream.example/json"),
  ).resolves.toEqual({
    statusCode: 200,
    body: { ok: true },
  });
  await expect(
    request("post", "https://upstream.example/xml", "a=1", {
      headers: { "content-type": "application/x-www-form-urlencoded" },
    }),
  ).resolves.toEqual({
    statusCode: 200,
    body: {
      response: {
        status: "OK",
        size: "42",
        file: { ident: "abc" },
      },
    },
  });
  expect(fetch.mock.calls[1][1]).toMatchObject({
    method: "POST",
    body: "a=1",
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });
});

test("decodes numeric XML character references", async () => {
  fetch.mockResolvedValue(
    response(
      200,
      "<response><name>&#65;&#x42;&#233;&#x1F600;</name></response>",
      "text/xml",
    ),
  );
  await expect(request("get", "https://upstream.example/")).resolves.toEqual({
    statusCode: 200,
    body: { response: { name: "ABé😀" } },
  });
});

test("keeps malformed XML as raw text", async () => {
  fetch.mockResolvedValue(response(200, "not XML", "text/xml"));
  await expect(request("get", "https://upstream.example/")).resolves.toEqual({
    statusCode: 200,
    body: "not XML",
  });
});

test("preserves network error codes from fetch failures", async () => {
  const error = new Error("fetch failed");
  error.cause = Object.assign(new Error("reset"), { code: "ECONNRESET" });
  fetch.mockRejectedValue(error);
  await expect(
    request("get", "https://upstream.example/"),
  ).rejects.toMatchObject({ code: "ECONNRESET" });
});

test("maps fetch timeout causes to ETIMEDOUT", async () => {
  const error = new Error("fetch failed");
  error.cause = Object.assign(new Error("headers timed out"), {
    code: "UND_ERR_HEADERS_TIMEOUT",
  });
  fetch.mockRejectedValue(error);
  await expect(
    request("get", "https://upstream.example/"),
  ).rejects.toMatchObject({ code: "ETIMEDOUT" });
});
