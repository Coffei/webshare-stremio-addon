const { md5Crypt } = require("../src/md5Crypt");

// Expected values come from `openssl passwd -1 -salt <salt> <password>`.
test.each([
  ["heslo", "$1$abcdefgh$IkglM093H2./3mGx.COMR/"],
  ["heslíčko", "$1$abcdefgh$HiTuVgA2GeE9.UQv6vj0Z1"],
  ["česky", "$1$abcdefgh$hx22UYmFaTAB.dIn8b4Zx/"],
  [
    "Příliš žluťoučký kůň úpěl ďábelské ódy",
    "$1$abcdefgh$gYyIvJJ6tlns/uuTy1N441",
  ],
  ["€😀", "$1$abcdefgh$qFiFKPhe9gbFHw7UtUsbi1"],
])("hashes %s like crypt(3)", (password, expected) => {
  expect(md5Crypt(password, "abcdefgh")).toBe(expected);
});
