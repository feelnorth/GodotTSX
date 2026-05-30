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
assert.equal(result.status, 0, "Cross-platform matrix should be up to date.");

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.match(matrix, /^# 小游戏跨平台商业矩阵/m);
assert.match(matrix, /\| 微信 \|/);
assert.match(matrix, /\| 抖音 \|/);
assert.doesNotMatch(matrix, /\|\s*待实现\s*\|/);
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

console.log("Mini-game platform commercial matrix regression passed.");
