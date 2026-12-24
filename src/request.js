const sax = require("sax");

const REQUEST_TIMEOUT_MS = 10000;
const TIMEOUT_CAUSE_CODES = new Set([
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

const timeoutError = () => {
  const error = new Error("The upstream service took too long to respond.");
  error.code = "ETIMEDOUT";
  return error;
};

const parseXml = (text) => {
  const stack = [];
  let root;
  const parser = sax.parser(true, { trim: true, lowercase: true });
  parser.onerror = (error) => {
    throw error;
  };
  parser.ontext = parser.oncdata = (value) => {
    const current = stack[stack.length - 1];
    if (current) current.value += value;
  };
  parser.onopentag = (node) => {
    const element = {
      name: node.name || "",
      value: "",
      attributes: node.attributes || {},
      children: [],
    };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(element);
    else root = element;
    stack.push(element);
  };
  parser.onclosetag = () => {
    stack.pop();
  };
  parser.write(text).close();
  return root;
};

const parseBody = async (response) => {
  const text = await response.text();
  if (!text) return text;
  const contentType =
    response.headers?.get("content-type")?.toLowerCase() || "";
  if (contentType.includes("json")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  if (contentType.includes("xml")) {
    try {
      return parseXml(text);
    } catch {
      return text;
    }
  }
  return text;
};

const request = async (method, url, data = null, options = {}) => {
  const { timeout = REQUEST_TIMEOUT_MS, ...fetchOptions } = options;
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(timeoutError());
      controller.abort();
    }, timeout);
  });

  const perform = async () => {
    try {
      const response = await fetch(url, {
        ...fetchOptions,
        method: method.toUpperCase(),
        ...(data == null ? {} : { body: data }),
        signal: controller.signal,
      });
      if (
        !Number.isInteger(response?.status) ||
        response.status < 200 ||
        response.status >= 300
      ) {
        // An unread body would keep its connection open until garbage collection.
        await response?.body?.cancel().catch(() => {});
        const error = new Error(
          "The upstream service returned an invalid response.",
        );
        error.code = "UPSTREAM_ERROR";
        error.statusCode = response?.status;
        throw error;
      }
      return { statusCode: response.status, body: await parseBody(response) };
    } catch (error) {
      if (error && typeof error === "object") {
        const causeCode = error.cause?.code;
        if (TIMEOUT_CAUSE_CODES.has(causeCode)) error.code = "ETIMEDOUT";
        else if (!error.code && causeCode) error.code = causeCode;
      }
      throw error;
    }
  };

  try {
    return await Promise.race([perform(), deadline]);
  } finally {
    clearTimeout(timer);
  }
};

module.exports = { request, REQUEST_TIMEOUT_MS };
