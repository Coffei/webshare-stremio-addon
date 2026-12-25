const isTrue = (value) => value === true || value === 1 || value === "1";
const isFalse = (value) => value === false || value === 0 || value === "0";

// The API's file_info flags are optional in search results. An omitted flag
// must not hide a potentially playable file. https://webshare.cz/apidoc/
const fileAvailability = (fields) => {
  const available = fields?.available;
  return {
    protected: isTrue(fields?.password),
    removed: isTrue(fields?.removed),
    available: available == null ? undefined : !isFalse(available),
  };
};

const isPlayableFile = (file) =>
  Boolean(file) &&
  !isTrue(file.protected) &&
  !isTrue(file.removed) &&
  !isFalse(file.available);

module.exports = { fileAvailability, isPlayableFile };
