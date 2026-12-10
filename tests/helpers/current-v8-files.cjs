"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const runtime = path.join(root, "native/godottsx_runtime");
function read(name) {
  const folder = name.startsWith("v8_") ? "backends/v8" : "core";
  return fs.readFileSync(path.join(runtime, folder, name), "utf8").replace(/\r/g, "");
}
function load(...names) { return Object.fromEntries(names.map(name => [name,read(name)])); }
function ordered(text, parts) {
  let next = 0;
  for (const part of parts) {
    const start = text.indexOf(part, next);
    assert.ok(start >= 0, "Missing or out of order: " + part);
    next = start + part.length;
  }
}
module.exports = { root, read, load, ordered };
