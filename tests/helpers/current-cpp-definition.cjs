"use strict";

const assert = require("node:assert/strict");

// File-scope definitions end at column zero. Counting braces across mutually
// exclusive preprocessor branches can accidentally consume the next function.
function definition(source, marker) {
  let at = source.indexOf(marker);
  while (at >= 0) {
    const brace = marker.indexOf("{");
    const open = brace < 0 ? source.indexOf("{", at + marker.length) : at + brace;
    const semicolon = source.indexOf(";", at);
    if (open >= 0 && (semicolon < 0 || open < semicolon)) {
      const end = /^\}/gm;
      end.lastIndex = open + 1;
      const match = end.exec(source);
      assert.ok(match, marker);
      return source.slice(at, match.index + 1);
    }
    at = source.indexOf(marker, at + marker.length);
  }
  assert.fail("Missing C++ definition: " + marker);
}

function functionByName(source, name) {
  assert.match(name, /^\w+$/);
  const match = new RegExp("^[^\\n]*\\b" + name + "\\([^;{}]*\\)\\s*\\{[^]*?^\\}", "mu").exec(source);
  assert.ok(match, name);
  return match[0];
}

module.exports = { definition, functionByName };
