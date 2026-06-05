#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const generator = path.join(root, "tools", "commercial-acceptance-boundary", "generate-commercial-acceptance-boundary.cjs");
const jsonPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.json");
const markdownPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.md");

assert.equal(
  packageJson.scripts["test:commercial-acceptance-boundary"],
  "node tests/commercial-acceptance-boundary-regression.cjs",
);

const result = childProcess.spawnSync(process.execPath, [generator, "--check"], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) {
  throw result.error;
}
assert.equal(result.status, 0, "商业验收边界清单必须是最新生成结果。");

const boundary = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
const markdown = fs.readFileSync(markdownPath, "utf8");

assert.equal(boundary.schemaVersion, 1);
assert.equal(boundary.finalCommercialClosed, false);
assert.equal(boundary.finalCommercialBlocker, "ios-macos-validation-required");
assert.deepEqual(boundary.currentCommercialBaselineClosedPlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);

for (const requiredGate of [
  "test:cross-platform-commercial-acceptance",
  "test:godot-ts-commercial-dev-workflow",
  "test:godot-ts-editor-debugger-commercial",
  "test:godot-ts-debugger-editor-panel",
  "test:commercial-startup-diagnostics",
]) {
  assert.ok(
    boundary.automaticGates.some(gate => gate.script === requiredGate),
    `automatic boundary should include ${requiredGate}`,
  );
  assert.ok(packageJson.scripts[requiredGate], `${requiredGate} must exist in package.json`);
}

for (const manualId of [
  "wechat-basketball",
  "douyin-basketball",
  "windows-basketball",
  "android-device-apk",
]) {
  const item = boundary.manualAcceptance.find(entry => entry.id === manualId);
  assert.ok(item, `manual acceptance should include ${manualId}`);
  assert.equal(item.status, "passed");
}

for (const pendingId of [
  "ios-device",
  "macos-runner",
  "v8-backend",
  "jsc-backend",
  "quickjs-source-line-debugger",
]) {
  const item = boundary.notClosed.find(entry => entry.id === pendingId);
  assert.ok(item, `notClosed should include ${pendingId}`);
  assert.notEqual(item.status, "closed");
}

assert.match(markdown, /# 商业验收边界清单/);
assert.match(markdown, /自动门禁/);
assert.match(markdown, /人工验收/);
assert.match(markdown, /未闭合项/);
assert.match(markdown, /不得声明完整最终商业级全平台闭合/);
assert.doesNotMatch(markdown, /MVP|demo|样板链路|�|鍟|妗|璁|楠|闂|乣/);

console.log("Commercial acceptance boundary regression passed.");
