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
assert.match(matrix, /\| Godot 原生脚本槽位 \| \.ts\/\.js Script 资源 \| 已通过门禁，等待平台人工验收 \|/);
assert.match(
  matrix,
  /\| 商业 TS Authoring 闭环 \| 模板、metadata、bundle manifest、诊断、包体验收 \| 已通过门禁，等待人工项目验收 \|/,
);
assert.match(matrix, /\| Windows \| 内嵌 JS 引擎导出 \| 已通过导出与运行链路验收 \|/);
assert.match(matrix, /\| Android \| 内嵌 JS 引擎导出 \| 已通过 APK 导出与真机运行验收 \|/);
assert.match(matrix, /\| iOS\/macOS \| 内嵌 JS 引擎导出 \| 待目标设备或 macOS runner 验收 \|/);
assert.match(matrix, /\| 商业启动诊断 \| 启动摘要、错误模型、平台验收闭环 \| 本阶段实施中 \|/);
assert.match(matrix, /\| 微信 \| 商业包结构 \| 已通过人工验收 \|/);
assert.match(matrix, /\| 抖音 \| 商业包结构 \| 已通过人工验收 \|/);
assert.match(matrix, /最终商业闭合：未闭合/);
assert.match(matrix, /iOS\/macOS 待目标设备或 macOS runner 验收/);
assert.match(matrix, /商业启动诊断本阶段实施中/);
assert.match(matrix, /真实实现/);
assert.match(matrix, /Godot 替代/);
assert.match(matrix, /平台不支持明确失败/);
assert.match(matrix, /方法表覆盖/);
assert.match(matrix, /待实现/);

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
assert.match(matrix, /\| 抖音 \| Renderer \| renderer-closed/);
assert.match(matrix, /\| `godot-webgl-direct` \| renderer-closed \|/);
assert.match(matrix, /\| `godot-webgl-shader-trimmed` \| renderer-investigating \|/);
assert.match(matrix, /\| `minigame-renderer` \| renderer-investigating \|/);
assert.match(matrix, /不依赖业务重绘/);
assert.match(matrix, /GDExtension 红错/);
assert.match(matrix, /Puerts reference parity/);
assert.match(matrix, /final acceptance/);
assert.doesNotMatch(matrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS.*阻断/);
assert.doesNotMatch(matrix, /微信 Puerts 商业矩阵闭合/);

assertNoMojibake("matrix", matrix);

console.log("Mini-game platform commercial matrix regression passed.");

function assertNoMojibake(label, source) {
  const mojibakeTokens = [
    "\\uFFFD",
    "\\ufffd",
    "\\u951f",
    "\\u8119",
    "\\u8117",
    "\\u9474\\u6aa4\\u9474\\u68b6\\u93c9\\u2542\\u5298",
    "\\u93c9\\u2542\\u5298",
    "\\u95c1\\u630e\\u7468",
    "\\u940f\\u5fd3\\u7e51\\u9416\\u79e5\\u95b9\\u8235\\u7260\\u9413\\u79e5\\u7035\\u90a6\\u5595\\u6dc7",
    "\\u940f\\u5fd3\\u7e51",
    "\\u704f\\u5fd4\\u7236\\u93b4\\u5fda\\u6cd5",
    "\\u935f\\u55d5\\u7b1f",
    "\\u5bf0\\ue1bb\\u4fca",
    "\\u93b6\\u682d\\u7176",
    "\\u9350\\u546d\\u7975",
    "\\u6960\\u5c7e\\u6579",
    "\\u93c8\\u20ac\\u7f01\\u581d\\u6662\\u6d93\\u6c36\\u68f4\\u935a\\u580f",
  ];
  assert.doesNotMatch(
    source,
    new RegExp(mojibakeTokens.join("|")),
    `${label} should not contain replacement characters or mojibake tokens.`,
  );
}
