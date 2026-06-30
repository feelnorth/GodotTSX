#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const docsToScan = [
  "docs/project/final-commercial-goal.md",
  "docs/project/current-architecture-commercial-audit-report.md",
  "docs/project/superpowers-open-plan-status.md",
  "docs/project/final-puerts-godotjs-commercial-audit-report.md",
];

for (const doc of docsToScan) {
  const text = read(doc);
  assert.doesNotMatch(text, /finalFullPlatformCommercialClosed\s*=\s*true/);
  assert.doesNotMatch(text, /finalBlockers\s*=\s*\[\]/);
  assert.doesNotMatch(text, new RegExp(["当前范围", "商业级", "闭合"].join(".*")));
  assert.doesNotMatch(text, new RegExp(["完整最终", "商业级", "全平台", "闭合"].join(".*")));
}

const architectureAudit = read("docs/project/current-architecture-commercial-audit-report.md");
assert.doesNotMatch(
  architectureAudit,
  /native\/jsbradge_runtime\/gameplay\/jsbradge_basketball_runtime_service|JsBradgeBasketballRuntimeService/
);

const runtimeSourceFiles = [
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "native/jsbradge_runtime/godot/register_types.cpp",
  "native/jsbradge_runtime/build/scons/runtime_sources.py",
];

for (const file of runtimeSourceFiles) {
  const text = read(file);
  assert.doesNotMatch(text, /JsBradgeBasketballRuntimeService|basketball_runtime_service/);
}

const platformFiles = [
  "wechat-host/godot-typed-abi-adapter.js",
  "douyin-host/godot-typed-abi-adapter.js",
  "mini-game-host/shared-sdk/godot-typed-abi.js",
];

for (const file of platformFiles) {
  const text = read(file);
  assert.doesNotMatch(text, /basketball_manager|shoot_ball|record_score|record_prescore/);
}

console.log("Godot TS Commercial Core status reset regression passed.");
