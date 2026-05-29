#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const sourcePath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "build-minigame",
  "2_Basketball",
  "minigame",
  "unity-sdk",
  "sdk.js",
);
const outputPath = path.join(root, "wechat-host", "godot-sdk", "wx-api-methods.js");

const source = fs.readFileSync(sourcePath, "utf8");
const methods = Array.from(
  new Set(Array.from(source.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1])),
).sort();

if (methods.length !== 303) {
  throw new Error(`Expected 303 Puerts WX methods, got ${methods.length}.`);
}

const output = [
  "(function (root) {",
  "  'use strict';",
  "",
  "  var METHODS = Object.freeze([",
  ...methods.map(method => `    ${JSON.stringify(method)},`),
  "  ]);",
  "",
  "  var exportsObject = { METHODS: METHODS };",
  "",
  "  if (typeof module !== 'undefined' && module.exports) {",
  "    module.exports = exportsObject;",
  "  }",
  "",
  "  root.__jsbradgeGodotWxApiMethodsModule = exportsObject;",
  "})(typeof globalThis !== 'undefined' ? globalThis : this);",
  "",
].join("\n");

fs.writeFileSync(outputPath, output, "utf8");
console.log(`Generated ${methods.length} Puerts WX API methods at ${path.relative(root, outputPath)}.`);
