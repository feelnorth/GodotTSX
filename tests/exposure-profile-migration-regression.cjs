#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const profile = JSON.parse(fs.readFileSync(path.join(root, "tools/godot-full-api-registry/full-api.profile.json"), "utf8"));
const docs = [
  "docs/project/api-overview.md",
  "docs/project/godotjs-full-commercial-gap-audit.md",
].map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n");

assert.equal(profile.failClosed, true);
assert.ok(profile.fastPathProfile);
assert.ok(profile.packageTrimProfile);
assert.ok(profile.diagnosticProfile);
assert.ok(profile.platformProfile);
assert.doesNotMatch(docs, /新增 API.*exposure|exposure.*必经|exposure.*白名单/);
assert.match(docs, /Full API Registry/);
assert.match(docs, /fast path profile/);

console.log("Exposure profile migration regression passed.");
