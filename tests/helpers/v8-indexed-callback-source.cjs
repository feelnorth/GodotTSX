"use strict";
// 只做 C++ 文本边界提取；不把文本门称为 C++ AST 或并发证明。
const assert = require("node:assert/strict");
function take(source, marker) {
  let at = -1, open = -1;
  do {
    at = source.indexOf(marker, at + 1); assert.ok(at >= 0, marker);
    open = source.indexOf("{", at);
  } while (source.indexOf(";", at) >= 0 && source.indexOf(";", at) < open);
  let depth = 0, quote = "", comment = "";
  for (let i = open; i < source.length; ++i) {
    const c = source[i], n = source[i + 1];
    if (comment === "line") { if (c === "\n") comment = ""; continue; }
    if (comment === "block") { if (c === "*" && n === "/") { comment = ""; ++i; } continue; }
    if (quote) { if (c === "\\") ++i; else if (c === quote) quote = ""; continue; }
    if (c === "/" && n === "/") { comment = "line"; ++i; continue; }
    if (c === "/" && n === "*") { comment = "block"; ++i; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === "{") ++depth;
    else if (c === "}" && --depth === 0) return source.slice(at, i + 1);
  }
  assert.fail("未闭合的定义：" + marker);
}
const normalize = source => source.replace(/\r/g, "").split("\n").filter(line => line.trim()).join("\n");
module.exports = { take, normalize };
