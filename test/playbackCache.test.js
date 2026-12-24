const { request: httpRequest } = require("../src/request");
const webshare = require("../src/webshare");
jest.mock("../src/request");

const xml = (fields) => ({
  statusCode: 200,
  body: {
    children: Object.entries(fields).map(([name, value]) => ({ name, value })),
  },
});
let now;
beforeEach(() => {
  jest.resetAllMocks();
  webshare.clearPlaybackUrlCache();
  now = 0;
  jest.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => jest.restoreAllMocks());

test("reuses the unchanged signed URL for ten minutes and refreshes at the boundary", async () => {
  const first = "https://example.com/video?signature=abc%2F123&expires=456";
  const next = "https://example.com/video?signature=new";
  httpRequest
    .mockResolvedValueOnce(xml({ status: "OK", link: first }))
    .mockResolvedValueOnce(xml({ status: "OK", link: next }));
  expect(webshare.PLAYBACK_URL_TTL_MS).toBe(600000);
  await expect(webshare.getUrl("file", "token")).resolves.toBe(first);
  now = 599999;
  await expect(webshare.getUrl("file", "token")).resolves.toBe(first);
  expect(httpRequest).toHaveBeenCalledTimes(1);
  now = 600000;
  await expect(webshare.getUrl("file", "token")).resolves.toBe(next);
  expect(httpRequest).toHaveBeenCalledTimes(2);
});

test("isolates cached URLs by both file and token", async () => {
  httpRequest
    .mockResolvedValueOnce(
      xml({ status: "OK", link: "https://example.com/alice/file" }),
    )
    .mockResolvedValueOnce(
      xml({ status: "OK", link: "https://example.com/bob/file" }),
    )
    .mockResolvedValueOnce(
      xml({ status: "OK", link: "https://example.com/alice/other" }),
    );
  await expect(webshare.getUrl("file", "alice-token")).resolves.toBe(
    "https://example.com/alice/file",
  );
  await expect(webshare.getUrl("file", "bob-token")).resolves.toBe(
    "https://example.com/bob/file",
  );
  await expect(webshare.getUrl("other", "alice-token")).resolves.toBe(
    "https://example.com/alice/other",
  );
  await expect(webshare.getUrl("file", "alice-token")).resolves.toBe(
    "https://example.com/alice/file",
  );
  expect(httpRequest).toHaveBeenCalledTimes(3);
  expect(
    httpRequest.mock.calls.map((call) =>
      Object.fromEntries(new URLSearchParams(call[2])),
    ),
  ).toEqual([
    expect.objectContaining({ ident: "file", wst: "alice-token" }),
    expect.objectContaining({ ident: "file", wst: "bob-token" }),
    expect.objectContaining({ ident: "other", wst: "alice-token" }),
  ]);
});

test("concurrent requests share one file_link lookup", async () => {
  let resolve;
  const pending = new Promise((yes) => {
    resolve = yes;
  });
  httpRequest.mockReturnValue(pending);
  const first = webshare.getUrl("file", "token");
  const second = webshare.getUrl("file", "token");
  resolve(xml({ status: "OK", link: "https://example.com/video" }));
  await expect(Promise.all([first, second])).resolves.toEqual([
    "https://example.com/video",
    "https://example.com/video",
  ]);
  expect(httpRequest).toHaveBeenCalledTimes(1);
});

test.each([
  xml({ status: "FATAL", code: "FILE_LINK_FATAL_1" }),
  xml({ status: "OK" }),
  xml({ status: "OK", link: "   " }),
  { statusCode: 503 },
])(
  "failed and incomplete file_link responses are not cached: %p",
  async (response) => {
    httpRequest
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(
        xml({ status: "OK", link: "https://example.com/retry" }),
      );
    await expect(webshare.getUrl("file", "token")).rejects.toBeInstanceOf(
      Error,
    );
    await expect(webshare.getUrl("file", "token")).resolves.toBe(
      "https://example.com/retry",
    );
    await expect(webshare.getUrl("file", "token")).resolves.toBe(
      "https://example.com/retry",
    );
    expect(httpRequest).toHaveBeenCalledTimes(2);
  },
);
