#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const scriptPath = path.join(root, "tools", "puerts-commercial-gap", "generate-puerts-commercial-gap.cjs");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");

assert.ok(fs.existsSync(scriptPath), "Missing Puerts commercial gap generator.");

const result = childProcess.spawnSync(process.execPath, [scriptPath, "--check"], {
  cwd: root,
  encoding: "utf8",
  stdio: "pipe",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.strictEqual(result.status, 0, "Puerts commercial gap generator check must pass.");

assert.ok(fs.existsSync(matrixPath), "Missing generated Puerts commercial gap matrix.");
const matrix = fs.readFileSync(matrixPath, "utf8");

assert.match(matrix, /^# Puerts 商业级差距矩阵/m);
assert.match(matrix, /## 商业级结论/);
assert.match(matrix, /当前状态：微信平台 SDK\/API 矩阵门禁已闭合/);
assert.match(matrix, /这不等于 Godot Renderer 闭合，也不等于最终商业闭合/);
assert.match(matrix, /Puerts 参考包 303 个 `WX_\*` 入口/);
assert.doesNotMatch(matrix, /当前状态：微信平台 Puerts 商业级矩阵门禁已闭合/);
assert.doesNotMatch(matrix, /微信平台 Puerts 商业级矩阵门禁已闭合/);
assert.doesNotMatch(matrix, /当前状态：未达到 Puerts 商业级/);
assert.doesNotMatch(matrix, /\|\s*必须实现\s*\|/);
assert.doesNotMatch(matrix, /\|\s*微信平台通用但后置\s*\|/);

for (const moduleName of [
  "ad.js",
  "open-data.js",
  "mobileKeyboard/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
  "bluetooth/index.js",
  "gyroscope/index.js",
  "game-recorder.js",
  "font/index.js",
  "texture.js",
  "response.js",
  "canvas-context.js",
  "cloud.js",
  "chat.js",
  "sdk.js",
]) {
  assert.match(matrix, new RegExp(`\\| \`${escapeRegExp(moduleName)}\` \\|`), `Missing Puerts module row: ${moduleName}`);
}

for (const status of ["已覆盖", "Godot 替代实现", "Unity 专属不实现"]) {
  assert.match(matrix, new RegExp(`\\| ${escapeRegExp(status)} \\|`), `Missing status: ${status}`);
}

for (const capability of [
  "系统信息与生命周期",
  "任务对象",
  "键盘输入",
  "开放数据",
  "广告",
  "云能力",
  "蓝牙",
  "TCP/UDP",
  "字体",
  "纹理",
  "游戏录屏",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(capability)), `Missing capability summary: ${capability}`);
}

assert.match(matrix, /## 后续实施顺序/);
assert.match(matrix, /阶段 B：商业核心 API 已补齐/);
assert.match(matrix, /阶段 C：媒体与资源工程化已补齐/);
assert.match(matrix, /阶段 D：扩展平台能力与跨平台抽象准备已补齐/);
assert.match(matrix, /阶段 E：微信商业验收矩阵已闭合/);

const moduleMap = fs.readFileSync(path.join(root, "docs", "project", "module-map.md"), "utf8");
assert.match(moduleMap, /puerts-commercial-gap-matrix\.md/);
assert.match(moduleMap, /Puerts 商业级差距矩阵/);

const bridgePlan = fs.readFileSync(path.join(root, "docs", "project", "wechat-js-bridge-plan.md"), "utf8");
assert.match(bridgePlan, /Puerts 商业级差距矩阵/);
assert.match(bridgePlan, /未达到矩阵门禁前/);

console.log("Puerts commercial gap matrix regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
