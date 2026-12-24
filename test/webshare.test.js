const webshare = require("../src/webshare");
const { request: httpRequest } = require("../src/request");
const { saltPassword } = require("../src/webshare");

jest.mock("../src/request");

// Tests for stream-related functions have been moved to streams.test.js
// This file now only contains tests for the raw Webshare API webshare.js

test("search returns raw results from API", async () => {
  const mockResponse = {
    statusCode: 200,
    body: {
      children: [
        { name: "status", value: "OK" },
        {
          name: "file",
          children: [
            { name: "ident", value: "abc123" },
            { name: "name", value: "Test.Movie.2024.mkv" },
            { name: "size", value: "1000000" },
            { name: "positive_votes", value: "5" },
            { name: "negative_votes", value: "1" },
          ],
        },
      ],
    },
  };

  httpRequest.mockImplementation(() => mockResponse);

  const results = await webshare.search("test query", "token123");

  expect(results.length).toBe(1);
  expect(results[0].ident).toBe("abc123");
  expect(results[0].name).toBe("Test.Movie.2024.mkv");
  expect(results[0].size).toBe(1000000);
  expect(results[0].posVotes).toBe("5");
  expect(results[0].negVotes).toBe("1");
});

test.each(["ident", "name", "size", "positive_votes", "negative_votes"])(
  "search reports an incomplete file response when required %s is missing",
  async (missing) => {
    const fields = {
      ident: "file",
      name: "Example.2024.1080p.mkv",
      size: "1000000000",
      positive_votes: "5",
      negative_votes: "0",
    };
    delete fields[missing];
    httpRequest.mockResolvedValue({
      statusCode: 200,
      body: {
        children: [
          { name: "status", value: "OK" },
          {
            name: "file",
            children: Object.entries(fields).map(([name, value]) => ({
              name,
              value,
            })),
          },
        ],
      },
    });
    await expect(webshare.search("example", "token")).rejects.toMatchObject({
      code: "service_unavailable",
    });
  },
);

test("password is salted properly", async () => {
  const mockResponse = {
    statusCode: 200,
    body: {
      children: [
        { name: "status", value: "OK" },
        { name: "salt", value: "tEKKLoRT" },
      ],
    },
  };
  httpRequest.mockImplementation(() => mockResponse);
  const password = "testing";
  const salted = await saltPassword("test", password);
  expect(salted).toEqual("1ae7b498bbb0b1213b1c0b139519106ced268019");
});

test("long password can be salted", async () => {
  const mockResponse = {
    statusCode: 200,
    body: {
      children: [
        { name: "status", value: "OK" },
        { name: "salt", value: "123" },
      ],
    },
  };
  httpRequest.mockImplementation(() => mockResponse);
  const password =
    "1234567890123456789012345678901234567890123456789012345678901234567890";

  const salted = await saltPassword("test", password);
  expect(salted).toEqual("643b35f611c8f38f4cb42fe39551f49e4ec60521");
});

describe("playback link responses", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    webshare.clearPlaybackUrlCache();
  });

  const fileLinkResponse = (link) => ({
    statusCode: 200,
    body: {
      children: [
        { name: "status", value: "OK" },
        ...(link === undefined ? [] : [{ name: "link", value: link }]),
      ],
    },
  });

  test.each([undefined, null, "", "   ", 42, {}])(
    "requires a nonempty string in the file_link response: %p",
    async (link) => {
      httpRequest.mockResolvedValue(fileLinkResponse(link));

      await expect(webshare.getUrl("ident", "token")).rejects.toMatchObject({
        code: "service_unavailable",
      });
    },
  );

  test.each([
    "https://example.com/video.mp4?signature=abc%2F123&expires=456",
    "http://example.com/video.mp4",
    "not-a-url",
  ])("passes Webshare's nonempty link through unchanged: %s", async (link) => {
    httpRequest.mockResolvedValue(fileLinkResponse(link));

    await expect(webshare.getUrl("ident", "token")).resolves.toBe(link);
  });

  test("preserves the API error classification when no link can be issued", async () => {
    httpRequest.mockResolvedValue({
      statusCode: 200,
      body: {
        children: [
          { name: "status", value: "FATAL" },
          { name: "code", value: "FILE_LINK_FATAL_1" },
        ],
      },
    });

    await expect(webshare.getUrl("ident", "token")).rejects.toMatchObject({
      code: "file_missing",
    });
  });
});
