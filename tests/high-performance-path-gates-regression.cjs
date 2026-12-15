#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");

assert.equal(packageJson.scripts.test, "npm run test:windows-v8-development-stage");

for (const command of [
  "test:windows-v8-development-stage",
  "verify:godot-cpp-patch",
  "build:native-runtime-windows-release-v8",
  "build:native-runtime-windows-release-v8-test-probes",
  "test:native-runtime-build-output-isolation",
  "test:engine-typed-host-windows-stage",
  "benchmark:windows-v8-canonical-mechanisms",
]) {
  assert.equal(typeof packageJson.scripts[command], "string", `当前 Windows V8 命令缺失：${command}`);
}

for (const requiredGate of [
  "test:windows-v8-active-route",
  "tests/native-runtime-artifact-freshness-gate-regression.cjs",
  "test:native-runtime-build-output-isolation",
  "test:godot-methodbind-ptrcall-binding-generation",
  "tests/run-godot-methodbind-ptrcall-resolver-validation.cjs",
]) {
  assert.match(
    packageJson.scripts["test:windows-v8-development-stage"],
    new RegExp(escapeRegExp(requiredGate)),
    `Windows V8 总门禁缺少 ${requiredGate}`,
  );
}

require("./runtime-no-class-method-hardcoding-regression.cjs");
require("./r15-shipping-source-hardening-regression.cjs");
require("./v8-arena-struct-layout-regression.cjs");

console.log("Windows V8 高性能路径门禁回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
