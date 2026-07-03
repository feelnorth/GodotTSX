#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const apiReadme = fs.readFileSync(path.join(root, "docs/api/README.md"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.match(apiReadme, /^# JsBradge API 与迁移指南/m);
assert.match(apiReadme, /generated typed binding/);
assert.match(apiReadme, /GodotTypedApi/);
assert.match(apiReadme, /TypedGodotObject/);
assert.match(apiReadme, /native-typed-binding/);
assert.match(apiReadme, /web-wasm-typed-abi/);
assert.match(apiReadme, /full API registry/);
assert.match(apiReadme, /TypeScript strict/);
assert.match(apiReadme, /TS 脚本挂载开发/);
assert.match(apiReadme, /迁移规则/);
assert.match(apiReadme, /sample-game\/commercial-mini-game\.mjs/);
assert.match(apiReadme, /npm run test:godot-typed-api/);
assert.match(apiReadme, /npm run test:real-godot-api/);
assert.match(apiReadme, /npm run test:commercial-no-papi-hotpath/);
assert.match(apiReadme, /npm run test:commercial-ts-authoring-acceptance/);
assert.doesNotMatch(apiReadme, /GodotPapiRuntime|GeneratedGodotApi|registerGeneratedGodotClasses/);
assert.doesNotMatch(apiReadme, /业务层.*papi\.object\.call/);
assert.doesNotMatch(apiReadme, /待补全|TBD|TODO|MVP/i);
assert.equal(
  packageJson.scripts["test:api-docs-commercial-migration"],
  "node tests/api-docs-commercial-migration-regression.cjs",
);

console.log("API docs commercial migration regression passed.");
