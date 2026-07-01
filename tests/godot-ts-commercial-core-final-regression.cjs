#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");
const json = (file) => JSON.parse(read(file));

const packageJson = json("package.json");
assert.match(packageJson.scripts["generate:godot-ts-commercial-core-final-audit"] || "", /write-final-audit\.cjs/);
assert.match(packageJson.scripts["test:godot-ts-commercial-core-final"] || "", /godot-ts-commercial-core-final-regression\.cjs/);

const status = json(".generated/godot-ts-commercial-core/current-status.json");
assert.equal(status.closed, true);

const audit = read("docs/project/godot-ts-commercial-core-final-audit.md");
for (const token of [
  "TS new Godot class",
  "Native Object Store",
  "Generated Godot API",
  "Mini-game typed object model",
  "Basketball sample through generic API",
  "Starter authoring flow",
  "GodotJS performance evidence",
]) {
  assert.match(audit, new RegExp(token));
}
assert.match(audit, /性能声明必须来自真实同机样本/);
assert.doesNotMatch(audit, /finalFullPlatformCommercialClosed\s*=\s*true/);
assert.doesNotMatch(audit, /finalBlockers\s*=\s*\[\]/);

const manual = read("docs/project/godot-ts-commercial-core-manual-acceptance.md");
for (const target of ["编辑器", "Windows", "Android", "微信", "抖音"]) {
  assert.match(manual, new RegExp(target));
}
assert.match(manual, /npm\.cmd run test:godot-ts-commercial-core-final/);
assert.match(manual, /npm\.cmd run test:wechat-minigame-package/);
assert.match(manual, /npm\.cmd run test:douyin-minigame-package/);
assert.match(manual, /npm\.cmd run test:godot-windows-embedded-export/);
assert.match(manual, /npm\.cmd run test:godot-android-embedded-export/);

console.log("Godot TS commercial core final regression passed.");
