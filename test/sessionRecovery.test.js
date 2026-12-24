const request = require("supertest");
const { request: httpRequest } = require("../src/request");
const { clearPlaybackUrlCache } = require("../src/webshare");
const { clearTokenCache, SESSION_CHECK_TTL_MS } = require("../src/auth");
const app = require("../src/addon");

jest.mock("../src/request");
jest.mock("../src/meta", () => ({
  findShowInfo: jest.fn(),
  findShowInfoInTmdb: jest.fn(),
}));

const xml = (fields) => ({
  statusCode: 200,
  body: {
    children: Object.entries(fields).map(([name, value]) => ({ name, value })),
  },
});
const denied = () =>
  xml({ status: "FATAL", code: "GET_USER_DATA_1", message: "Access denied." });
const config = encodeURIComponent(
  JSON.stringify({ login: "user", saltedPassword: "digest" }),
);
let log;
beforeEach(() => {
  jest.resetAllMocks();
  clearTokenCache();
  clearPlaybackUrlCache();
  log = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test("refreshes a cached token after real HTTP 200 XML rejects it, before searching", async () => {
  let now = 1000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  let loginCount = 0;
  let oldExpired = false;
  const searchedTokens = [];
  const checkedTokens = [];
  httpRequest.mockImplementation(async (method, endpoint, data) => {
    const params = new URLSearchParams(data);
    if (endpoint.endsWith("/login/"))
      return xml({ status: "OK", token: ++loginCount === 1 ? "old" : "new" });
    if (endpoint.endsWith("/user_data/")) {
      checkedTokens.push(params.get("wst"));
      return oldExpired && params.get("wst") === "old"
        ? denied()
        : xml({ status: "OK", id: "123" });
    }
    if (endpoint.endsWith("/search/")) {
      searchedTokens.push(params.get("wst"));
      return xml({ status: "OK", total: "0" });
    }
    throw new Error("Unexpected endpoint");
  });
  const catalog = `/${config}/catalog/movie/direct/search=example.json`;
  await request(app).get(catalog).expect(200);
  oldExpired = true;
  now += SESSION_CHECK_TTL_MS;
  const response = await request(app).get(catalog).expect(200);
  expect(response.body.metas).toEqual([]);
  expect(loginCount).toBe(2);
  expect(checkedTokens).toEqual(["old", "old", "new"]);
  expect(searchedTokens).toEqual(["old", "new"]);
});

test("rejected playback tokens show recovery without requesting an anonymous file link", async () => {
  httpRequest.mockResolvedValue(denied());
  const response = await request(app).get("/getUrl/file?token=old").expect(401);
  expect(response.body.code).toBe("auth_expired");
  expect(response.body.help).toContain("reason=auth_expired");
  expect(httpRequest).toHaveBeenCalledTimes(1);
  expect(httpRequest.mock.calls[0][1]).toBe(
    "https://webshare.cz/api/user_data/",
  );
  expect(JSON.stringify(log.mock.calls)).not.toContain("Access denied");
});

test("failed login after access denial preserves the credential error and stops retrying", async () => {
  let loginCount = 0;
  httpRequest.mockImplementation(async (method, endpoint) => {
    if (endpoint.endsWith("/login/"))
      return ++loginCount === 1
        ? xml({ status: "OK", token: "old" })
        : xml({
            status: "FATAL",
            code: "LOGIN_FATAL_1",
            message: "Invalid credentials.",
          });
    if (endpoint.endsWith("/user_data/")) return denied();
    throw new Error("Search must not run with a rejected session");
  });
  const response = await request(app)
    .get(`/${config}/catalog/movie/direct/search=example.json`)
    .expect(200);
  expect(response.body.metas[0].id).toBe(
    "coffei.webshare:help:invalid_credentials",
  );
  expect(loginCount).toBe(2);
  expect(
    httpRequest.mock.calls.some((call) => call[1].endsWith("/search/")),
  ).toBe(false);
});

test("a failed session service returns a service error without requesting a file link", async () => {
  httpRequest.mockResolvedValue({ statusCode: 503 });
  const response = await request(app)
    .get("/getUrl/file?token=valid")
    .expect(502);
  expect(response.body.code).toBe("service_unavailable");
  expect(httpRequest).toHaveBeenCalledTimes(1);
  expect(httpRequest.mock.calls[0][1]).toBe(
    "https://webshare.cz/api/user_data/",
  );
});

test("the actual file_link missing-file response produces a 404 without a null return", async () => {
  httpRequest.mockImplementation(async (method, endpoint) =>
    endpoint.endsWith("/user_data/")
      ? xml({ status: "OK", id: "123" })
      : xml({
          status: "FATAL",
          code: "FILE_LINK_FATAL_1",
          message: "File not found.",
        }),
  );
  const response = await request(app)
    .get("/getUrl/missing?token=valid")
    .expect(404);
  expect(response.body.code).toBe("file_missing");
  expect(response.headers.location).toBeUndefined();
});

test("valid playback tokens share validation and cached file links while redirects remain private", async () => {
  httpRequest.mockImplementation(async (method, endpoint) =>
    endpoint.endsWith("/user_data/")
      ? xml({ status: "OK", id: "123" })
      : xml({ status: "OK", link: "https://example.com/video" }),
  );
  for (let i = 0; i < 2; i++) {
    const response = await request(app)
      .get("/getUrl/file?token=valid")
      .expect(302);
    expect(response.headers["cache-control"]).toBe("private, no-store");
  }
  expect(
    httpRequest.mock.calls.filter((call) => call[1].endsWith("/user_data/")),
  ).toHaveLength(1);
  expect(
    httpRequest.mock.calls.filter((call) => call[1].endsWith("/file_link/")),
  ).toHaveLength(1);
});

test("a cached playback URL does not bypass a rejected session check", async () => {
  let now = 1000;
  let expired = false;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  httpRequest.mockImplementation(async (method, endpoint) => {
    if (endpoint.endsWith("/user_data/"))
      return expired ? denied() : xml({ status: "OK", id: "123" });
    return xml({ status: "OK", link: "https://example.com/video" });
  });
  await request(app).get("/getUrl/file?token=token").expect(302);
  expired = true;
  now += SESSION_CHECK_TTL_MS;
  const response = await request(app)
    .get("/getUrl/file?token=token")
    .expect(401);
  expect(response.body.code).toBe("auth_expired");
  expect(
    httpRequest.mock.calls.filter((call) => call[1].endsWith("/file_link/")),
  ).toHaveLength(1);
  expect(
    httpRequest.mock.calls.filter((call) => call[1].endsWith("/user_data/")),
  ).toHaveLength(2);
});
