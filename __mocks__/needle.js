const { EventEmitter } = require("node:events");

const needle = jest.fn();

// Reuse promise-based response fixtures with Needle's callback and event API.
needle.request = (method, url, data, options, callback) => {
  Promise.resolve()
    .then(() => needle(method, url, data, options))
    .then(
      (response) => callback(null, response),
      (error) => callback(error),
    );
  return new EventEmitter();
};

module.exports = needle;
