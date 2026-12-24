const { AddonError } = require("./errors");

// Match API error codes, including observed codes absent from the reference,
// never upstream message text.
// https://webshare.cz/apidoc/
const webshareCodes = {
  SALT_FATAL_1: "invalid_credentials",
  LOGIN_FATAL_1: "invalid_credentials",
  LOGIN_FATAL_2: "account_restricted",
  LOGIN_FATAL_3: "account_restricted",
  GET_USER_DATA_1: "auth_expired",
  FILE_INFO_FATAL_1: "file_missing",
  FILE_INFO_FATAL_2: "file_locked",
  FILE_INFO_FATAL_3: "file_private",
  FILE_LINK_FATAL_1: "file_missing",
  FILE_LINK_FATAL_3: "file_locked",
  FILE_LINK_FATAL_4: "file_unavailable",
  FILE_LINK_FATAL_5: "download_limit",
  FILE_LINK_FATAL_6: "file_private",
};

const findValue = (children, name) =>
  children.find((node) => node?.name === name)?.value;

const requireValue = (children, name) => {
  const value = findValue(children, name);
  if (typeof value !== "string" || !value.trim())
    throw new AddonError("service_unavailable");
  return value;
};

const readWebshareResponse = (response) => {
  const children = response?.body?.children;
  if (!Array.isArray(children)) throw new AddonError("service_unavailable");
  const status = findValue(children, "status");
  if (status !== "OK") {
    const code = findValue(children, "code");
    throw new AddonError(
      Object.hasOwn(webshareCodes, code)
        ? webshareCodes[code]
        : "service_unavailable",
    );
  }
  return children;
};

module.exports = { findValue, requireValue, readWebshareResponse };
