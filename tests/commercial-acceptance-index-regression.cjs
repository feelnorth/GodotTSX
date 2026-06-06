#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const indexPath = path.join(root, "docs", "project", "final-commercial-acceptance-index.md");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["test:commercial-acceptance-index"],
  "node tests/commercial-acceptance-index-regression.cjs",
);

const index = fs.readFileSync(indexPath, "utf8");

assert.match(index, /# 最终商业验收索引/);
assert.match(index, /当前可以通知人工验收的范围/);
assert.match(index, /微信/);
assert.match(index, /抖音/);
assert.match(index, /Godot 编辑器/);
assert.match(index, /Windows/);
assert.match(index, /Android/);

for (const command of [
  "npm run test:commercial",
  "npm run test:cross-platform-commercial-acceptance",
  "npm run test:godot-ts-commercial-dev-workflow",
  "npm run test:wechat-minigame-package",
  "npm run test:douyin-minigame-package",
  "npm run test:godot-windows-embedded-export",
  "npm run test:godot-android-embedded-export",
]) {
  assert.match(index, new RegExp(escapeRegExp(command)), `验收索引必须列出命令：${command}`);
}

for (const blocker of [
  "ios-device-validation-required",
  "macos-runner-validation-required",
  "v8-backend-implementation-required",
  "jsc-backend-implementation-required",
]) {
  assert.match(index, new RegExp(escapeRegExp(blocker)), `验收索引必须列出最终阻断项：${blocker}`);
}

assert.match(index, /不得声明完整最终商业级全平台闭合/);
assert.match(index, /小游戏侧不承载游戏业务逻辑/);
assert.match(index, /Godot\/TS 业务逻辑/);
assert.match(index, /微信、抖音小游戏使用宿主 JS VM/);
assert.match(index, /编辑器、Windows、Android 使用内嵌 QuickJS-ng/);
assert.match(index, /V8\/JSC 当前不是可选商业完成后端/);
assert.match(index, /iOS\/macOS 需要目标设备或 macOS runner/);
assert.match(index, /docs\/project\/commercial-acceptance-boundary\.json/);
assert.match(index, /docs\/project\/commercial-acceptance-boundary\.md/);
assert.match(index, /docs\/project\/godot-side-commercial-readiness-audit\.md/);
assert.match(index, /docs\/project\/puerts-commercial-parity-verification-report\.md/);

assert.doesNotMatch(index, /MVP|demo 性质|可以最终验收完整商业级|完整最终商业级已完成/);

console.log("Commercial acceptance index regression passed.");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
