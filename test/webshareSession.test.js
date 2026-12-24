const { request: httpRequest } = require("../src/request");
const webshare = require("../src/webshare");
jest.mock("../src/request");

const xml = (fields) => ({
  statusCode: 200,
  body: {
    children: Object.entries(fields).map(([name, value]) => ({ name, value })),
  },
});
const denied = () =>
  xml({ status: "FATAL", code: "GET_USER_DATA_1", message: "Access denied." });
beforeEach(() => jest.resetAllMocks());

test("checks user_data using the WST and accepts an authenticated account without premium", async () => {
  httpRequest.mockResolvedValue(
    xml({ status: "OK", id: "123", vip: "0", email: "private@example.com" }),
  );
  await expect(webshare.validateSession("token")).resolves.toBe(true);
  const [, endpoint, data] = httpRequest.mock.calls[0];
  expect(endpoint).toBe("https://webshare.cz/api/user_data/");
  expect(Object.fromEntries(new URLSearchParams(data))).toEqual({
    wst: "token",
    skip_vip_check: "0",
  });
});

test("maps the documented HTTP 200 access-denied XML to lost authentication", async () => {
  httpRequest.mockResolvedValue(denied());
  await expect(webshare.validateSession("old")).rejects.toMatchObject({
    code: "auth_expired",
  });
});

test.each([
  xml({ status: "OK" }),
  xml({ status: "FATAL", code: "UNKNOWN", message: "Access denied." }),
  { statusCode: 200, body: "invalid XML" },
  Object.assign(new Error("upstream failure"), {
    code: "UPSTREAM_ERROR",
    statusCode: 503,
  }),
])(
  "malformed and unavailable user_data responses do not imply expired authentication: %p",
  async (response) => {
    if (response instanceof Error) httpRequest.mockRejectedValue(response);
    else httpRequest.mockResolvedValue(response);
    await expect(webshare.validateSession("token")).rejects.toMatchObject({
      code:
        response.statusCode === 503 ? "UPSTREAM_ERROR" : "service_unavailable",
    });
  },
);
