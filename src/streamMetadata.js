const { filesize } = require("filesize");

const formatSize = (size) => {
  const numericSize = Number(size);
  return size != null &&
    size !== "" &&
    Number.isFinite(numericSize) &&
    numericSize >= 0
    ? filesize(numericSize)
    : "Size unknown";
};

const formatDescription = (
  { filename, name, language, posVotes, negVotes, size },
  extraLines = [],
) =>
  [
    filename || name,
    language ? `🌐 ${language}` : null,
    `👍 ${posVotes ?? 0} 👎 ${negVotes ?? 0}`,
    `💾 ${formatSize(size)}`,
    ...extraLines,
  ]
    .filter(Boolean)
    .join("\n");

// Filename metadata is useful for choosing a stream, but does not verify its
// audio tracks, picture quality, or availability.
const buildStreamMetadata = (item, { strongMatch } = {}) => {
  const filename = item.filename || item.name;
  const parsedTitle = item.parsedTitle || {};
  const name = [
    strongMatch === true ? "Webshare ✅" : "Webshare",
    parsedTitle.resolution,
  ]
    .filter(Boolean)
    .join(" · ");
  const matchLine =
    typeof strongMatch === "boolean"
      ? `${strongMatch ? "Likely" : "Possible"} title match (based on filename)`
      : null;

  return {
    name,
    description: formatDescription(item, [matchLine]),
    behaviorHints: {
      bingeGroup:
        "WebshareStremio|" +
        item.language +
        "|" +
        parsedTitle.resolution +
        "|" +
        parsedTitle.source,
      videoSize: item.size,
      filename,
    },
  };
};

module.exports = { buildStreamMetadata, formatDescription };
