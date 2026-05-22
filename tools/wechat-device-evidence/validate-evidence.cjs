#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { analyzeScreenshot } = require("../../tests/check-wechat-devtools-console-screenshot.cjs");

const evidenceDir = path.resolve(process.env.JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR || "");
assert.ok(process.env.JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR, "JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR is required.");
assert.ok(fs.existsSync(evidenceDir), `Evidence directory does not exist: ${evidenceDir}`);

const requiredFiles = [
  "jsbradge.package.json",
  "wechat-devtools-runtime-log.json",
  "screenshot.png",
  "device.json",
];

for (const file of requiredFiles) {
  const filePath = path.join(evidenceDir, file);
  assert.ok(fs.existsSync(filePath), `Missing device evidence file: ${filePath}`);
  assert.ok(fs.statSync(filePath).size > 0, `Device evidence file is empty: ${filePath}`);
}

const device = JSON.parse(fs.readFileSync(path.join(evidenceDir, "device.json"), "utf8"));
assert.ok(device.model, "device.json must include model.");
assert.ok(device.wechatVersion, "device.json must include wechatVersion.");
assert.ok(device.baseLibraryVersion, "device.json must include baseLibraryVersion.");

const manifest = JSON.parse(fs.readFileSync(path.join(evidenceDir, "jsbradge.package.json"), "utf8"));
assert.strictEqual(manifest.godot && manifest.godot.renderStrategy && manifest.godot.renderStrategy.mode, "godot-webgl-direct");
assert.strictEqual(manifest.profile && manifest.profile.name, "basketball");

const runtimeReport = JSON.parse(fs.readFileSync(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), "utf8"));
assert.strictEqual(runtimeReport.status, "passed", "runtime report status must be passed.");
assert.strictEqual(runtimeReport.fatalCount || 0, 0, "runtime report fatalCount must be 0.");
assert.strictEqual(runtimeReport.abortRejectionCount || 0, 0, "runtime report abortRejectionCount must be 0.");
assert.ok(runtimeReport.rendererRuntimeReport, "runtime report must include rendererRuntimeReport.");
assert.strictEqual(runtimeReport.rendererRuntimeReport.renderStrategy, "godot-webgl-direct");
assert.strictEqual(runtimeReport.rendererRuntimeReport.profileName, "basketball");
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotStarted, true, "rendererRuntimeReport.godotStarted must be true.");
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotRenderBlocked, false);
assert.strictEqual(runtimeReport.rendererRuntimeReport.directVisualPresent, true);

const screenshotReport = analyzeScreenshot(path.join(evidenceDir, "screenshot.png"), {
  visualMode: "godot-direct",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  screenshotReport.directVisualPresent,
  true,
  "direct Godot renderer screenshot must show Basketball direct visual output.",
);
assert.strictEqual(screenshotReport.status, "passed", "direct Godot renderer screenshot analysis must pass.");

console.log(`WeChat device evidence validation passed: ${evidenceDir}`);
