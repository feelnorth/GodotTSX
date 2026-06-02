#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "mini-game-platform-matrix", "generate-mini-game-platform-matrix.cjs");
const matrixPath = path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md");

const result = childProcess.spawnSync(process.execPath, [script, "--check"], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) {
  throw result.error;
}
assert.equal(result.status, 0, "Cross-platform matrix should be up to date.");

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.match(matrix, /^# 小游戏跨平台商业矩阵/m);
assert.match(matrix, /\| 微信 \|/);
assert.match(matrix, /\| 抖音 \|/);
assert.match(matrix, /\| Godot 编辑器 \| 内嵌 JS 引擎 \|/);
assert.match(matrix, /\| Godot 原生脚本槽位 \| \.ts\/\.js Script 资源 \| 已门禁，等待平台人工验收 \|/);
assert.match(matrix, /\| 商业 TS Authoring 闭环 \| 模板、metadata、bundle manifest、诊断、包体验收 \| 已门禁，等待人工项目验收 \|/);
assert.match(matrix, /\| Windows \| 内嵌 JS 引擎导出 \|/);
assert.match(matrix, /\| Android \| 内嵌 JS 引擎导出 \|/);
assert.match(matrix, /\| iOS \| 内嵌 JS 引擎导出 \| 需要 macOS runner 真实验收 \|/);
assert.match(matrix, /test:embedded-js-runtime-commercial-acceptance/);
assert.match(matrix, /test:native-ts-script-slot-commercial-acceptance/);
assert.match(matrix, /test:godot-embedded-js-runtime/);
assert.match(matrix, /test:godot-native-ts-script-slot/);
assert.match(matrix, /test:collect-godot-script-slot-resources/);
assert.match(matrix, /test:commercial-ts-authoring-acceptance/);
assert.match(matrix, /test:windows-embedded-runtime/);
assert.match(matrix, /test:godot-windows-embedded-export/);
assert.match(matrix, /test:godot-android-embedded-export/);
assert.match(matrix, /test:godot-ios-embedded-export/);
assert.match(matrix, /test:wechat-commercial-final-acceptance/);
assert.match(matrix, /test:godot-douyin-sdk/);
assert.match(matrix, /test:douyin-minigame-package/);
assert.match(matrix, /抖音 \| Stage B 核心 API/);
assert.match(matrix, /抖音 \| Stage C 媒体资源/);
assert.match(matrix, /抖音 \| Stage D 平台扩展/);
assert.match(matrix, /抖音 \| Stage E Puerts-like 商业对齐/);
assert.match(matrix, /test:douyin-core-api-stage-b/);
assert.match(matrix, /test:douyin-media-resource-stage-c/);
assert.match(matrix, /test:douyin-platform-extensions-stage-d/);
assert.match(matrix, /test:douyin-commercial-final-acceptance/);

for (const token of [
  "platform-sdk-closed",
  "authoring-closed",
  "renderer-investigating",
  "renderer-blocked",
  "renderer-closed",
  "final-commercial-closed",
]) {
  assert.match(matrix, new RegExp(token));
}

assert.match(matrix, /\| 微信 \| Renderer \| renderer-blocked/);
assert.match(matrix, /\| 抖音 \| Renderer \| renderer-investigating/);
assert.match(matrix, /\| `godot-webgl-direct` \| renderer-blocked \|/);
assert.match(matrix, /\| `godot-webgl-shader-trimmed` \| renderer-investigating \|/);
assert.match(matrix, /\| `minigame-renderer` \| renderer-investigating \|/);
assert.match(matrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(matrix, /最终商业闭合：未闭合/);
assert.doesNotMatch(matrix, /微信 Puerts 商业矩阵闭合/);

const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert.match(
  packageJson.scripts["test:commercial-ts-authoring-acceptance"] || "",
  /test:commercial-ts-bundle-manifest/,
);
assert.match(
  packageJson.scripts["test:native-ts-script-slot-commercial-acceptance"] || "",
  /test:godot-native-ts-script-slot/,
);
assert.match(
  packageJson.scripts["test:native-ts-script-slot-commercial-acceptance"] || "",
  /test:wechat-minigame-package/,
);
assert.match(
  packageJson.scripts["test:native-ts-script-slot-commercial-acceptance"] || "",
  /test:douyin-minigame-package/,
);

const embeddedAcceptance = fs.readFileSync(
  path.join(root, "tests", "embedded-js-runtime-commercial-acceptance.cjs"),
  "utf8",
);
const crossPlatformAcceptance = fs.readFileSync(
  path.join(root, "tests", "cross-platform-commercial-acceptance.cjs"),
  "utf8",
);
assert.match(embeddedAcceptance, /JSBRADGE_IOS_ACCEPTANCE_REQUIRED/);
assert.match(embeddedAcceptance, /test:godot-ios-embedded-export/);
assert.match(embeddedAcceptance, /test:native-script-language-scaffold/);
assert.match(embeddedAcceptance, /test:jsbradge-script-metadata/);
assert.match(embeddedAcceptance, /test:godot-native-ts-script-slot/);
assert.match(embeddedAcceptance, /test:collect-godot-script-slot-resources/);
assert.match(embeddedAcceptance, /test:commercial-ts-authoring-acceptance/);
assert.match(embeddedAcceptance, /iOS is not closed on this non-macOS runner/);
assert.match(crossPlatformAcceptance, /JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE/);
assert.match(crossPlatformAcceptance, /test:native-ts-script-slot-commercial-acceptance/);
assert.match(crossPlatformAcceptance, /test:commercial-ts-authoring-acceptance/);
assert.match(crossPlatformAcceptance, /test:godot-ios-embedded-export/);
assert.match(crossPlatformAcceptance, /iOS requires macOS runner before final dual-runtime closure/);

assertNoMojibake("matrix", matrix);
assertNoMojibake("embedded acceptance", embeddedAcceptance);
assertNoMojibake("cross-platform acceptance", crossPlatformAcceptance);

console.log("Mini-game platform commercial matrix regression passed.");

function assertNoMojibake(label, source) {
  const mojibakeLabel = String.fromCharCode(20081, 30721);
  assert.doesNotMatch(
    source,
    new RegExp(`\\uFFFD|${mojibakeLabel}`),
    `${label} should not contain replacement characters or mojibake labels.`,
  );
  for (const token of [
    "\u5bf0\ue1bb\u4fca",
    "\u93b6\u682d\u7176",
    "\u935f\u55d5\u7b1f",
    "\u942d\u2545\u6a00",
    "\u7f02\u682c\u7deb",
    "\u9350\u546d\u7975",
    "\u6d94\u8fa9\u721c",
  ]) {
    assert.equal(source.includes(token), false, `${label} should not contain mojibake token ${JSON.stringify(token)}.`);
  }
}
