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

const requireValue = (fields, name) => {
  const value = fields?.[name];
  if (typeof value !== "string" || !value.trim())
    throw new AddonError("service_unavailable");
  return value;
};

const readWebshareResponse = (response) => {
  const fields = response?.body?.response;
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    throw new AddonError("service_unavailable");
  if (fields.status !== "OK") {
    const code = fields.code;
    throw new AddonError(
      Object.hasOwn(webshareCodes, code)
        ? webshareCodes[code]
        : "service_unavailable",
    );
  }
  return fields;
};

module.exports = { requireValue, readWebshareResponse };
