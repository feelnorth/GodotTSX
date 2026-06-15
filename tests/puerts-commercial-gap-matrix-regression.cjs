#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const scriptPath = path.join(root, "tools", "puerts-commercial-gap", "generate-puerts-commercial-gap.cjs");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");
const generatorSource = fs.readFileSync(scriptPath, "utf8");

assert.ok(fs.existsSync(scriptPath), "Missing Puerts commercial gap generator.");
assert.match(
  generatorSource,
  /require\("\.\.\/commercial-final-acceptance-report\/utf8-bom\.cjs"\)/,
  "Puerts commercial gap generator must use the shared UTF-8 BOM helper",
);
assert.match(
  generatorSource,
  /withUtf8Bom\(render\(\)\)/,
  "Puerts commercial gap generator must compare and write BOM-prefixed Markdown",
);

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
const rawMatrix = fs.readFileSync(matrixPath);
assert.deepEqual(
  Array.from(rawMatrix.slice(0, 3)),
  [0xef, 0xbb, 0xbf],
  "Puerts commercial gap matrix Markdown must keep UTF-8 BOM for Windows default readability",
);

assert.match(matrix, /^\uFEFF?# Puerts 商业级差距矩阵/m);
assert.match(matrix, /## 商业级结论/);
assert.match(matrix, /微信平台 SDK\/API 能力矩阵门禁已闭合/);
assert.match(matrix, /不代表整个跨平台最终商业闭合/);
assert.match(matrix, /Puerts 参考包 303 个 `WX_\*` 入口已完成语义分级/);
assert.match(matrix, /methodTableOnly=0/);
assert.doesNotMatch(matrix, /当前只允许标记为方法表覆盖/);
assert.doesNotMatch(matrix, /SDK\/API 矩阵仍未达到商业闭合/);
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

for (const status of ["真实实现", "Godot 替代", "平台不支持明确失败"]) {
  assert.match(matrix, new RegExp(`\\| ${escapeRegExp(status)} \\|`), `Missing status: ${status}`);
}
assert.match(matrix, /\| `sdk\.js` \| sdk\.js \+ wx-api\.js \+ wx-api-methods\.js \| 真实实现 \|/);
assert.doesNotMatch(matrix, /\| `sdk\.js` \| sdk\.js \+ wx-api\.js \+ wx-api-methods\.js \| 方法表覆盖 \|/);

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
assert.match(matrix, /阶段 E：微信 SDK\/API 门禁已闭合/);
assert.match(matrix, /最终商业闭合仍必须等待全部目标平台证据/);

const moduleMap = fs.readFileSync(path.join(root, "docs", "project", "module-map.md"), "utf8");
assert.match(moduleMap, /puerts-commercial-gap-matrix\.md/);
assert.match(moduleMap, /Puerts 商业级差距矩阵/);

const bridgePlan = fs.readFileSync(path.join(root, "docs", "project", "wechat-js-bridge-plan.md"), "utf8");
assert.match(bridgePlan, /Puerts 商业级差距矩阵/);
assert.match(bridgePlan, /矩阵门禁/);

assertNoMojibake("matrix", matrix);

console.log("Puerts commercial gap matrix regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertNoMojibake(label, source) {
  assert.doesNotMatch(source, createVisibleMojibakePattern(), `${label} 不能包含可见乱码字符。`);
}
