const http = require("node:http");
const { request } = require("../src/request");
const { classifyError } = require("../src/errors");

jest.unmock("needle");

const expectTimeout = async (result) => {
  await expect(
    result.catch((error) => ({ error, failure: classifyError(error) })),
  ).resolves.toMatchObject({
    error: { code: "ETIMEDOUT" },
    failure: { code: "timeout", status: 504 },
  });
};

test("classifies a real Needle connection timeout as a gateway timeout", async () => {
  // Stall DNS without contacting an external service.
  const agent = new http.Agent({ lookup: () => {} });
  try {
    await expectTimeout(
      request("get", "http://delayed-dns.invalid/", null, {
        agent,
        open_timeout: 50,
      }),
    );
  } finally {
    agent.destroy();
  }
});

const withServer = async (handler, run) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
};

test.each(["response", "read"])(
  "classifies a real Needle %s timeout as a gateway timeout",
  async (phase) => {
    await withServer(
      (req, res) => {
        if (phase === "read") {
          res.writeHead(200);
          res.write("unfinished response");
        }
      },
      (url) =>
        expectTimeout(
          request("get", url, null, {
            [`${phase}_timeout`]: 50,
          }),
        ),
    );
  },
);

test("keeps a genuine connection reset distinct from a timeout", async () => {
  await withServer(
    (req) => req.socket.destroy(),
    async (url) => {
      await expect(
        request("get", url).catch((error) => ({
          error,
          failure: classifyError(error),
        })),
      ).resolves.toMatchObject({
        error: { code: "ECONNRESET" },
        failure: { code: "service_unavailable", status: 502 },
      });
    },
  );
});
