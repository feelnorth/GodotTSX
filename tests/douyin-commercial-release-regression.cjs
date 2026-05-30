#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { writeDouyinCommercialReleaseReport } = require("../tools/douyin-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
run("npm", ["run", "test:douyin-minigame-package"]);

const manifestPath = path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const report = writeDouyinCommercialReleaseReport({ root, packageManifest: manifest });
assert.ok(fs.existsSync(report.markdownPath), "Douyin commercial release report should exist.");
const markdown = fs.readFileSync(report.markdownPath, "utf8");
assert.match(markdown, /抖音商业发布验收/);
assert.match(markdown, /STAGE_DOUYIN_A/);
assert.match(markdown, /STAGE_DOUYIN_B/);
assert.match(markdown, /STAGE_DOUYIN_C/);
assert.match(markdown, /STAGE_DOUYIN_D/);
assert.match(markdown, /STAGE_DOUYIN_E/);
assert.match(markdown, /system\/lifecycle/);
assert.match(markdown, /diagnostics\/release/);
assert.match(markdown, /平台侧不写游戏业务逻辑/);
assert.doesNotMatch(markdown, /marker fallback|direct visual overlay|wechat-canvas-visual-ready/i);

console.log("Douyin commercial release regression passed.");

function run(command, args) {
  const result = require("node:child_process").spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}
