const path = require("node:path");
const { AddonError } = require("../src/errors");
const { logError } = require("../src/errorLogging");

let log;
beforeEach(() => {
  log = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => log.mockRestore());

test("logs unexpected error messages and diagnostics without dumping request details", () => {
  const message = "Cannot read properties of undefined (reading 'name')";
  const error = Object.assign(new TypeError(message), {
    name: "SECRET custom name",
    code: "ECONNRESET",
    statusCode: 503,
    request: { url: "https://SECRET:password@example.com/?token=hidden" },
    cause: new Error("SECRET cause"),
  });
  error.stack = [
    "SECRET error message",
    `    at SECRET (${path.resolve(__dirname, "../src/request.js")}:12:8)`,
    `    at ${path.resolve(__dirname, "../src/addon.js")}:155:2`,
    "    at fetch (https://SECRET.example/?token=hidden:1:2)",
    "    at /home/SECRET/other.js:10:4",
    "    at node:internal/process/task_queues:95:5",
  ].join("\n");
  error.circular = error;

  expect(logError("Stream request failed:", error).code).toBe(
    "service_unavailable",
  );
  expect(log).toHaveBeenCalledWith(
    "Stream request failed:",
    "service_unavailable",
    {
      name: "TypeError",
      message,
      code: "ECONNRESET",
      statusCode: 503,
      stack: ["src/request.js:12:8", "src/addon.js:155:2"],
    },
  );
  expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
  expect(JSON.stringify(log.mock.calls)).not.toContain("hidden");
});

test.each([
  "ETIMEDOUT",
  "ESOCKETTIMEDOUT",
  "ABORT_ERR",
  "ENOTFOUND",
  "UPSTREAM_ERROR",
])("preserves the recognized diagnostic code %s", (code) => {
  logError("Request failed:", Object.assign(new Error("SECRET"), { code }));
  expect(log).toHaveBeenCalledWith(
    "Request failed:",
    expect.any(String),
    expect.objectContaining({ name: "Error", code }),
  );
});

test("expected addon failures retain their short category-only logs", () => {
  const error = new AddonError("invalid_credentials");
  expect(logError("Configuration failed:", error).code).toBe(
    "invalid_credentials",
  );
  expect(log).toHaveBeenCalledWith(
    "Configuration failed:",
    "invalid_credentials",
  );
});

test.each([
  undefined,
  null,
  "SECRET",
  1,
  {
    name: "SECRET",
    message: "SECRET",
    code: "SECRET",
    statusCode: "SECRET",
    stack: ["SECRET"],
  },
])(
  "handles non-Error throws without exposing arbitrary content: %p",
  (error) => {
    expect(logError("Request failed:", error).code).toBe("service_unavailable");
    expect(log).toHaveBeenCalledWith("Request failed:", "service_unavailable", {
      name: "NonError",
    });
  },
);

test.each([99, 600, 502.5, "502", NaN, Infinity])(
  "omits an invalid HTTP status %p and unknown codes",
  (statusCode) => {
    const error = Object.assign(new Error("Upstream request failed"), {
      statusCode,
      code: "SECRET",
    });
    error.stack = "SECRET";
    logError("Request failed:", error);
    expect(log).toHaveBeenCalledWith("Request failed:", "service_unavailable", {
      name: "Error",
      message: "Upstream request failed",
    });
  },
);
