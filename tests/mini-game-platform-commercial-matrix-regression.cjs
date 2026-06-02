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
assert.equal(result.status, 0, "跨平台商业矩阵必须是最新生成结果。");

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.match(matrix, /^# 小游戏跨平台商业矩阵/m);
assert.match(matrix, /\| 微信 \|/);
assert.match(matrix, /\| 抖音 \|/);
assert.match(matrix, /\| Godot 编辑器 \| 内嵌 JS 引擎 \|/);
assert.match(matrix, /\| Godot 原生脚本槽位 \| \.ts\/\.js Script 资源 \| 已过门禁，等待平台人工验收 \|/);
assert.match(matrix, /\| 商业 TS Authoring 闭环 \| 模板、metadata、bundle manifest、诊断、包体验收 \| 已过门禁，等待人工项目验收 \|/);
assert.match(matrix, /\| Windows \| 内嵌 JS 引擎导出 \|/);
assert.match(matrix, /\| Android \| 内嵌 JS 引擎导出 \|/);
assert.match(matrix, /\| iOS \| 内嵌 JS 引擎导出 \| 需要 macOS runner 真实验收 \|/);
assert.match(matrix, /test:embedded-js-runtime-commercial-acceptance/);
assert.match(matrix, /test:native-ts-script-slot-commercial-acceptance/);
assert.match(matrix, /test:commercial-ts-authoring-acceptance/);
assert.match(matrix, /test:wechat-commercial-final-acceptance/);
assert.match(matrix, /test:douyin-commercial-final-acceptance/);
assert.match(matrix, /test:douyin-devtools-resolver/);
assert.match(matrix, /test:douyin-renderer-runtime-evidence/);
assert.match(matrix, /test:douyin-renderer-runtime-evidence-final/);
assert.match(matrix, /开发者工具解析/);
assert.match(matrix, /Renderer runtime 证据入口/);
assert.match(matrix, /需要抖音开发者工具或真机证据/);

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

assert.match(matrix, /\| 微信 \| Renderer \| renderer-closed/);
assert.match(matrix, /\| 抖音 \| Renderer \| renderer-investigating/);
assert.match(matrix, /\| `godot-webgl-direct` \| renderer-closed \|/);
assert.match(matrix, /\| `godot-webgl-shader-trimmed` \| renderer-investigating \|/);
assert.match(matrix, /\| `minigame-renderer` \| renderer-investigating \|/);
assert.match(matrix, /不是小游戏侧重绘/);
assert.match(matrix, /GDExtension 红错/);
assert.match(matrix, /Puerts reference parity/);
assert.match(matrix, /final acceptance 已通过/);
assert.match(matrix, /最终商业闭合：未闭合/);
assert.match(matrix, /抖音 Renderer runtime 最终证据/);
assert.doesNotMatch(matrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS.*阻断/);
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
assert.match(crossPlatformAcceptance, /JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE/);
assert.match(crossPlatformAcceptance, /test:native-ts-script-slot-commercial-acceptance/);
assert.match(crossPlatformAcceptance, /Douyin Renderer final evidence and iOS require target-platform evidence/);

assertNoMojibake("matrix", matrix);
assertNoMojibake("embedded acceptance", embeddedAcceptance);
assertNoMojibake("cross-platform acceptance", crossPlatformAcceptance);

console.log("Mini-game platform commercial matrix regression passed.");

function assertNoMojibake(label, source) {
  assert.doesNotMatch(
    source,
    /\uFFFD|Ã|Â/,
    `${label} should not contain replacement characters or mojibake tokens.`,
  );
}
