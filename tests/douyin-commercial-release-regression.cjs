#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { writeDouyinCommercialReleaseReport } = require("../tools/douyin-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
run("npm", ["run", "test:douyin-minigame-package"]);

const manifestPath = path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const report = writeDouyinCommercialReleaseReport({ root, packageManifest: manifest });
assert.ok(fs.existsSync(report.markdownPath), "Douyin commercial release report should exist.");
assert.ok(report.summaryPath, "Douyin commercial release report should return a machine-readable summary path.");
assert.ok(fs.existsSync(report.summaryPath), "Missing machine-readable Douyin commercial release summary.");
assert.deepStrictEqual(report.report, JSON.parse(fs.readFileSync(report.summaryPath, "utf8")));
assertStrictCommercialReleaseSummary(report.report, "douyin");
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

function assertStrictCommercialReleaseSummary(summary, targetPlatform) {
  assert.equal(summary.targetPlatform, targetPlatform);
  assert.equal(summary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0);
  assert.deepStrictEqual(summary.closedStages, ["A", "B"]);
  assert.ok(Array.isArray(summary.blockers));
  assert.ok(!summary.blockers.includes("startup-diagnostics-manual-sampling-required"));
  assert.ok(!summary.blockers.includes("capability-matrix-method-table-only"));
  assert.ok(!summary.blockers.includes("manual-platform-validation-required"));
  assert.deepStrictEqual(summary.blockers, FINAL_COMMERCIAL_BLOCKERS);
  assert.deepStrictEqual(summary.renderer, {
    godotWebglDirect: true,
    fallbackRejected: true,
  });
  assert.deepStrictEqual(summary.input, {
    source: "godot-input-facade",
  });
  assert.deepStrictEqual(summary.business, {
    owner: "typescript",
    sameBundle: true,
  });
  assert.deepStrictEqual(summary.platform, {
    noBusinessLogic: true,
    noBusinessRedraw: true,
  });
  assert.deepStrictEqual(summary.sdk, {
    matrixCommercialClosed: FINAL_COMMERCIAL_BLOCKERS.length === 0,
  });
}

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
