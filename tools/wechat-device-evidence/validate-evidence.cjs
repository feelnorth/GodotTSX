#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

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

const runtimeReport = JSON.parse(fs.readFileSync(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), "utf8"));
assert.ok(runtimeReport.rendererRuntimeReport, "runtime report must include rendererRuntimeReport.");
assert.strictEqual(runtimeReport.rendererRuntimeReport.renderStrategy, "godot-webgl-direct");
assert.strictEqual(runtimeReport.rendererRuntimeReport.profileName, "basketball");
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotStarted, true, "rendererRuntimeReport.godotStarted must be true.");
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotRenderBlocked, false);
assert.strictEqual(runtimeReport.rendererRuntimeReport.directVisualPresent, true);

console.log(`WeChat device evidence validation passed: ${evidenceDir}`);
