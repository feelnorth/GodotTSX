#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const matrix = runtimeBackend.createNativeRuntimeCapabilityMatrix();

const expected = {
  editor: ["quickjs-ng", "nodejs"],
  windows: ["quickjs-ng", "v8"],
  android: ["quickjs-ng", "v8"],
  ios: ["quickjs-ng", "javascriptcore"],
  macos: ["quickjs-ng", "javascriptcore"],
};

for (const [platform, engines] of Object.entries(expected)) {
  assert.deepEqual(
    Object.values(matrix[platform]).map(entry => entry.engine),
    engines,
    `${platform} JS capability matrix engines must match the commercial native selector contract.`,
  );
}

assert.match(runtimeSource, /available_engines_for_runtime_platform/);
assert.match(runtimeSource, /if \(platform == "editor"\)[\s\S]*available_engines\.push_back\("nodejs"\)/);
assert.match(runtimeSource, /if \(platform == "windows" \|\| platform == "android"\)[\s\S]*available_engines\.push_back\("v8"\)/);
assert.match(runtimeSource, /if \(platform == "ios" \|\| platform == "macos"\)[\s\S]*available_engines\.push_back\("javascriptcore"\)/);

for (const [platform, capabilities] of Object.entries(matrix)) {
  for (const capability of Object.values(capabilities)) {
    assert.match(runtimeSource, new RegExp(escapeRegExp(capability.engine)), `${platform}:${capability.engine} must be visible in C++ selector source.`);
    assert.match(runtimeSource, new RegExp(escapeRegExp(capability.artifactKind)), `${platform}:${capability.engine} artifactKind must be visible in C++ selector source.`);
    assert.match(runtimeSource, new RegExp(escapeRegExp(capability.buildGate)), `${platform}:${capability.engine} buildGate must be visible in C++ selector source.`);
  }
}

assert.match(runtimeSource, /commercialSelectable/);
assert.match(runtimeSource, /fallbackAllowed/);
assert.match(runtimeSource, /fallbackApplied/);
assert.match(runtimeSource, /selectionPolicy/);
assert.match(runtimeSource, /no-fallback/);
assert.match(runtimeSource, /unsupported_native_engine/);
assert.match(runtimeSource, /availableEngines/);
assert.match(runtimeSource, /runtime_engine_supported_for_platform\(native_runtime_platform, engine\)/);

console.log("Native runtime backend matrix parity regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
