#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const apiReadme = fs.readFileSync(path.join(root, "docs/api/README.md"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.match(apiReadme, /^# JsBradge API 与迁移指南/m);
assert.match(apiReadme, /GodotPapiRuntime/);
assert.match(apiReadme, /GeneratedGodotApi/);
assert.match(apiReadme, /registerGeneratedGodotClasses/);
assert.match(apiReadme, /extension_api\.json/);
assert.match(apiReadme, /TypeScript strict/);
assert.match(apiReadme, /RPC 写法/);
assert.match(apiReadme, /Puerts-style 写法/);
assert.match(apiReadme, /sample-game\/commercial-mini-game\.mjs/);
assert.match(apiReadme, /npm run test:generator/);
assert.match(apiReadme, /npm run test:real-godot-api/);
assert.match(apiReadme, /npm run test:godot-api/);
assert.match(apiReadme, /npm run test:commercial-ts-authoring-acceptance/);
assert.doesNotMatch(apiReadme, /待补充|TBD|TODO|MVP/i);
assert.equal(
  packageJson.scripts["test:api-docs-commercial-migration"],
  "node tests/api-docs-commercial-migration-regression.cjs",
);

console.log("API docs commercial migration regression passed.");
