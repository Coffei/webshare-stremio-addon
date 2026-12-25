const { request: httpRequest } = require("../src/request");
const { searchStreams } = require("../src/streams");

jest.mock("../src/request");

const info = {
  name: "Example",
  originalName: "Example",
  type: "movie",
  year: "2024",
};
const file = {
  ident: "123",
  name: "Example.2024.1080p.mkv",
  size: "2000000000",
  positive_votes: "1",
  negative_votes: "0",
};
const response = (files = []) => ({
  statusCode: 200,
  body: {
    response: {
      status: "OK",
      ...(files.length === 0
        ? {}
        : { file: files.length === 1 ? files[0] : files }),
    },
  },
});

beforeEach(() => jest.resetAllMocks());

test("keeps playable results when another localized query fails", async () => {
  httpRequest
    .mockRejectedValueOnce(new Error("query failed"))
    .mockResolvedValueOnce(response([file]));
  await expect(searchStreams(info, "token")).resolves.toEqual([
    expect.objectContaining({ ident: "123" }),
  ]);
});

test("throws when every query fails", async () => {
  httpRequest.mockRejectedValue(new Error("service offline"));
  await expect(searchStreams(info, "token")).rejects.toThrow("service offline");
});

test("preserves a genuine no-results response", async () => {
  httpRequest.mockResolvedValue(response());
  await expect(searchStreams(info, "token")).resolves.toEqual([]);
});

test.each([
  { statusCode: 503, body: { response: {} } },
  { statusCode: 200, body: {} },
  {
    statusCode: 200,
    body: {
      response: { status: "FATAL", code: "UNKNOWN_ERROR" },
    },
  },
])(
  "does not report upstream failures as a successful empty search",
  async (result) => {
    httpRequest.mockResolvedValue(result);
    await expect(searchStreams(info, "token")).rejects.toThrow();
  },
);
