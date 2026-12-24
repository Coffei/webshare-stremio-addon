const path = require("node:path");
const { getSystemErrorMap } = require("node:util");
const { AddonError, classifyError } = require("./errors");

const knownCodes = new Set([
  ...Array.from(getSystemErrorMap().values(), ([code]) => code),
  "ENOTFOUND",
  "ESOCKETTIMEDOUT",
  "ABORT_ERR",
  "UND_ERR_SOCKET",
  "UPSTREAM_ERROR",
]);
const errorTypes = [
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError,
  URIError,
  EvalError,
  AggregateError,
  Error,
];
const projectRoot = path.resolve(__dirname, "..");

const stackLocations = (stack) => {
  if (typeof stack !== "string") return [];
  return stack
    .split("\n")
    .flatMap((line) => {
      // Keep stack diagnostics limited to source locations.
      const frame = line.match(
        /^\s+at (?:.* \()?(?:async )?((?:\/|[A-Za-z]:\\)[^()]+):(\d+):(\d+)\)?$/,
      );
      if (!frame) return [];
      const file = path.relative(projectRoot, frame[1]).replace(/\\/g, "/");
      if (!/^(src|node_modules)\/[\w@./-]+\.[cm]?js$/.test(file)) return [];
      return [`${file}:${frame[2]}:${frame[3]}`];
    })
    .slice(0, 8);
};

const logError = (context, error) => {
  const failure = classifyError(error);
  if (error instanceof AddonError) {
    console.error(context, failure.code);
    return failure;
  }

  const type = errorTypes.find((Type) => error instanceof Type);
  const diagnostics = { name: type ? type.name : "NonError" };
  if (type && typeof error.message === "string")
    diagnostics.message = error.message;
  if (knownCodes.has(error?.code)) diagnostics.code = error.code;
  if (
    Number.isInteger(error?.statusCode) &&
    error.statusCode >= 100 &&
    error.statusCode <= 599
  ) {
    diagnostics.statusCode = error.statusCode;
  }
  const stack = stackLocations(error?.stack);
  if (stack.length) diagnostics.stack = stack;
  console.error(context, failure.code, diagnostics);
  return failure;
};

module.exports = { logError };
