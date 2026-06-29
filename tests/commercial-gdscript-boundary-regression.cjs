#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scanCommercialGdscriptBoundary } = require("../tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs");

const root = path.resolve(__dirname, "..");
const policyPath = path.join(root, "tools/commercial-gdscript-boundary/commercial-scenes.json");
assert.ok(fs.existsSync(policyPath), "commercial scene policy must exist");

const report = scanCommercialGdscriptBoundary({ rootDir: root, policyPath });
assert.equal(report.schemaVersion, 1);
assert.equal(report.failed, false, JSON.stringify(report.violations, null, 2));
assert.deepEqual(
  report.scenes.map(scene => scene.path).sort(),
  ["godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"],
  "commercial boundary must scan the single shared basketball source scene.",
);
assert.equal(
  fs.existsSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn")),
  false,
  "commercial boundary must not allow a Web-only basketball scene.",
);
for (const scene of report.scenes) {
  assert.ok(scene.path.endsWith(".tscn"));
  assert.equal(scene.releaseScene, true);
}

console.log("Commercial GDScript boundary regression passed.");
