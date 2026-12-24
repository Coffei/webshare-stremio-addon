const http = require("node:http");
const { request } = require("../src/request");
const { classifyError } = require("../src/errors");

const expectTimeout = async (result) => {
  await expect(
    result.catch((error) => ({ error, failure: classifyError(error) })),
  ).resolves.toMatchObject({
    error: { code: "ETIMEDOUT" },
    failure: { code: "timeout", status: 504 },
  });
};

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
  "classifies a real %s timeout as a gateway timeout",
  async (phase) => {
    await withServer(
      (req, res) => {
        if (phase === "read") {
          res.writeHead(200);
          res.write("unfinished response");
        }
      },
      (url) => expectTimeout(request("get", url, null, { timeout: 50 })),
    );
  },
);

test("parses a real XML response", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { "content-type": "text/xml; charset=utf-8" });
      res.end("<response><status>OK</status><ident>abc</ident></response>");
    },
    async (url) => {
      await expect(request("get", url)).resolves.toMatchObject({
        statusCode: 200,
        body: {
          name: "response",
          children: [
            { name: "status", value: "OK" },
            { name: "ident", value: "abc" },
          ],
        },
      });
    },
  );
});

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
        error: { code: "UND_ERR_SOCKET" },
        failure: { code: "service_unavailable", status: 502 },
      });
    },
  );
});

test("releases the connection of a rejected response with an unread body", async () => {
  let connectionClosed;
  await withServer(
    (req, res) => {
      connectionClosed = new Promise((resolve) =>
        req.socket.once("close", resolve),
      );
      res.writeHead(500);
      res.write("unfinished error page");
    },
    async (url) => {
      await expect(request("get", url)).rejects.toMatchObject({
        code: "UPSTREAM_ERROR",
        statusCode: 500,
      });
      await connectionClosed;
    },
  );
}, 2000);

test("preserves the error code when the connection drops while reading the body", async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { "content-length": "100" });
      res.write("partial", () => setTimeout(() => req.socket.destroy(), 50));
    },
    async (url) => {
      await expect(request("get", url)).rejects.toMatchObject({
        message: "terminated",
        code: "UND_ERR_SOCKET",
      });
    },
  );
});
