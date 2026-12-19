const failures = {
  invalid_credentials: {
    title: "Check your Webshare login",
    message:
      "Login credentials are incorrect. Check your username or email and password, then install the addon again.",
    status: 401,
  },
  account_restricted: {
    title: "Check your Webshare account",
    message:
      "Webshare has restricted or disabled this account. Sign in at Webshare.cz or contact Webshare support before trying again.",
    status: 403,
  },
  auth_expired: {
    title: "Reconnect your Webshare account",
    message:
      "Your Webshare authentication has expired. Enter your current credentials and install the addon again.",
    status: 401,
  },
  timeout: {
    title: "Webshare took too long to respond",
    message:
      "A service took too long to respond. Try again shortly or choose another stream.",
    status: 504,
  },
  service_unavailable: {
    title: "Service temporarily unavailable",
    message:
      "A service is temporarily unavailable. Try again shortly or choose another stream. If sign-in keeps failing, check your account at Webshare.cz.",
    status: 502,
  },
  file_missing: {
    title: "File no longer available",
    message:
      "This file is no longer available. Return to Stremio and choose another stream.",
    status: 404,
  },
  file_locked: {
    title: "File needs a separate password",
    message:
      "This file needs a separate file password. Return to Stremio and choose another stream.",
    status: 403,
  },
  file_unavailable: {
    title: "File temporarily unavailable",
    message:
      "Webshare cannot serve this file right now. Try again later or choose another stream.",
    status: 503,
  },
  file_private: {
    title: "File is not public",
    message:
      "Webshare does not allow access to this file. Return to Stremio and choose another stream.",
    status: 403,
  },
  download_limit: {
    title: "Webshare download limit reached",
    message:
      "Too many downloads are running on your devices. Stop another download, then try again.",
    status: 429,
  },
};

const isFailureCode = (code) =>
  typeof code === "string" && Object.hasOwn(failures, code);

const getFailure = (code) => {
  const safeCode = isFailureCode(code) ? code : "service_unavailable";
  return { code: safeCode, ...failures[safeCode] };
};

class AddonError extends Error {
  constructor(code) {
    const failure = getFailure(code);
    super(failure.message);
    this.code = failure.code;
  }
}

const classifyError = (error) => {
  if (error instanceof AddonError) return getFailure(error.code);
  if (["ETIMEDOUT", "ESOCKETTIMEDOUT", "ABORT_ERR"].includes(error?.code))
    return getFailure("timeout");
  return getFailure("service_unavailable");
};

module.exports = {
  AddonError,
  classifyError,
  getFailure,
  isFailureCode,
};
