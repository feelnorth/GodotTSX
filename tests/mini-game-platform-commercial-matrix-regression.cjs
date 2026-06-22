#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "mini-game-platform-matrix", "generate-mini-game-platform-matrix.cjs");
const matrixPath = path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md");
const generatorSource = fs.readFileSync(script, "utf8");

assert.match(
  generatorSource,
  /require\("\.\.\/commercial-final-acceptance-report\/utf8-bom\.cjs"\)/,
  "mini-game platform matrix generator must use the shared UTF-8 BOM helper",
);
assert.match(
  generatorSource,
  /withUtf8Bom\(render\(\)\)/,
  "mini-game platform matrix generator must compare and write BOM-prefixed Markdown",
);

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
const rawMatrix = fs.readFileSync(matrixPath);
assert.deepEqual(
  Array.from(rawMatrix.slice(0, 3)),
  [0xef, 0xbb, 0xbf],
  "mini-game platform matrix Markdown must keep UTF-8 BOM for Windows default readability",
);

for (const expected of [
  "# 小游戏跨平台商业矩阵",
  "| 微信 |",
  "| 抖音 |",
  "| Godot 编辑器 | 内嵌 JS 引擎 |",
  "| .ts/.js 原生脚本槽位 | .ts/.js Script 资源 | 已通过门禁，等待平台人工验收 |",
  "| 商业 TS Authoring 闭环 | 模板、metadata、bundle manifest、诊断、包体验收 | 已通过门禁，等待人工项目验收 |",
  "| Windows | 内嵌 JS 引擎导出 | 已通过导出与运行链路验收 |",
  "| Android | 内嵌 JS 引擎导出 | 已通过 APK 导出与真机运行验收 |",
  "| iOS/macOS | 内嵌 JS 引擎导出 | 待目标设备或 macOS runner 验收 |",
  "| 商业启动诊断 | 启动摘要、错误模型、平台验收闭环 | 商业启动诊断已通过自动门禁与目标平台人工采样 |",
  "| 微信 | 商业包结构 | 已通过人工验收 |",
  "| 抖音 | 商业包结构 | 已通过人工验收 |",
  "| 抖音 | Renderer runtime 最终证据 | 已闭合：真实抖音运行证据包含 runtime-observed `typed-abi-smoke-passed` |",
  "最终商业闭合：未闭合",
  "iOS/macOS 待目标设备或 macOS runner 验收",
  "商业启动诊断已通过自动门禁与目标平台人工采样",
  "真实实现",
  "Godot 替代",
  "平台不支持明确失败",
  "方法表覆盖",
  "待实现",
]) {
  assert.ok(matrix.includes(expected), `Matrix should include: ${expected}`);
}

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
assert.match(matrix, /抖音 Renderer 当前保留 Godot WebGL direct 基线证据，`test:douyin-renderer-runtime-evidence-final` 必须读取真实 evidence 文件并包含 `typed-abi-smoke-passed`/);
assert.match(matrix, /\| `godot-webgl-direct` \| renderer-closed \|/);
assert.match(matrix, /\| `godot-webgl-shader-trimmed` \| renderer-investigating \|/);
assert.match(matrix, /\| `minigame-renderer` \| renderer-investigating \|/);
assert.match(matrix, /不依赖业务重绘/);
assert.match(matrix, /GDExtension 红错/);
assert.match(matrix, /Puerts reference parity/);
assert.match(matrix, /final acceptance/);
assert.doesNotMatch(matrix, /Renderer runtime 最终证据 \| 已由抖音开发者工具 evidence 闭合/);
assert.doesNotMatch(matrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS.*阻断/);
assert.doesNotMatch(matrix, /微信 Puerts 商业矩阵闭合/);
assertNoMojibake("matrix", matrix);

console.log("Mini-game platform commercial matrix regression passed.");

function assertNoMojibake(label, source) {
  assert.doesNotMatch(source, createVisibleMojibakePattern(), `${label} 不能包含可见乱码字符。`);
}
