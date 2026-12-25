const { createHash } = require("node:crypto");

const MD5 = () => createHash("md5");
const ITOA64 =
  "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const to64 = (data) => {
  let result = "";
  const groups = [
    [0, 6, 12],
    [1, 7, 13],
    [2, 8, 14],
    [3, 9, 15],
    [4, 10, 5],
  ];
  for (const [a, b, c] of groups) {
    let value = (data[a] << 16) | (data[b] << 8) | data[c];
    for (let i = 0; i < 4; i++) {
      result += ITOA64[value & 0x3f];
      value >>= 6;
    }
  }
  let value = data[11];
  for (let i = 0; i < 2; i++) {
    result += ITOA64[value & 0x3f];
    value >>= 6;
  }
  return result;
};

// MD5-crypt ($1$) compatible with crypt(3), matching webshare.cz's password hashing.
const md5Crypt = (plainPassword, salt) => {
  const magic = "$1$";
  // The algorithm counts bytes, which differ from characters outside ASCII.
  const password = Buffer.from(plainPassword, "utf8");
  const ctx = MD5().update(password).update(magic).update(salt);
  let digest = MD5().update(password).update(salt).update(password).digest();

  for (let i = 0; i < password.length; i++) {
    ctx.update(digest.subarray(i % 16, (i % 16) + 1));
  }
  for (let i = password.length; i; i >>= 1) {
    ctx.update((i & 1) === 1 ? "\x00" : password.subarray(0, 1));
  }
  digest = ctx.digest();

  for (let i = 0; i < 1000; i++) {
    const round = MD5();
    if ((i & 1) === 1) round.update(password);
    else round.update(digest);
    if (i % 3) round.update(salt);
    if (i % 7) round.update(password);
    if ((i & 1) === 1) round.update(digest);
    else round.update(password);
    digest = round.digest();
  }

  return `${magic}${salt}$${to64(digest)}`;
};

module.exports = { md5Crypt };
