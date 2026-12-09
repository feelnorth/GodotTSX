"use strict";

const fs = require("node:fs");

// Git 的文本夹具以 LF 封存。仅归一化检出时的 CRLF，保留 JSON 内部转义与所有其他字节。
module.exports = function readSealedJsonText(file) {
  return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
};
