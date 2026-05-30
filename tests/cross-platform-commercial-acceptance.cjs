#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

for (const script of [
  "test:mini-game-platform-contract",
  "test:wechat-commercial-final-acceptance",
  "test:godot-douyin-sdk",
  "test:douyin-host",
  "test:douyin-minigame-package",
  "test:douyin-commercial-release",
  "test:douyin-commercial-final-acceptance",
  "test:mini-game-platform-commercial-matrix",
]) {
  run("npm", ["run", script]);
}

const matrix = fs.readFileSync(path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"), "utf8");
assert.doesNotMatch(matrix, /\|\s*待实现\s*\|/);
assert.match(matrix, /微信 Puerts 商业矩阵闭合/);
assert.match(matrix, /抖音 Puerts-like 商业能力对齐阶段闭合/);

for (const relativeRoot of ["wechat-host", "douyin-host"]) {
  for (const file of walkJsFiles(path.join(root, relativeRoot))) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of ["drawBasketball", "marker fallback", "direct visual overlay"]) {
      assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
    }
  }
}

console.log("Cross-platform commercial acceptance passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(full);
    }
  }
  return result;
}
