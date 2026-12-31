const loadEnv = () => {
  let env;
  jest.isolateModules(() => {
    env = require("../src/env");
  });
  return env;
};

describe("env.js", () => {
  const originalBaseUrl = process.env.BASE_URL;

  afterEach(() => {
    if (originalBaseUrl === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = originalBaseUrl;
  });

  it("defaults to the localhost URL", () => {
    delete process.env.BASE_URL;
    expect(loadEnv()).toEqual({
      host: "localhost:61613",
      url: "http://localhost:61613/",
    });
  });

  it("uses BASE_URL from the environment and normalizes the trailing slash", () => {
    process.env.BASE_URL = "https://example.com/addon";
    expect(loadEnv()).toEqual({
      host: "example.com",
      url: "https://example.com/addon/",
    });
  });

  it("rejects a non-http BASE_URL", () => {
    process.env.BASE_URL = "ftp://example.com/";
    expect(() => loadEnv()).toThrow("BASE_URL must be an http or https URL.");
  });
});
