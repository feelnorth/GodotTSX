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
assert.strictEqual(
  manifest.godot && manifest.godot.renderStrategy && manifest.godot.renderStrategy.mode,
  "godot-webgl-direct",
  "manifest godot.renderStrategy.mode must be godot-webgl-direct.",
);
assert.strictEqual(
  manifest.profile && manifest.profile.name,
  "basketball",
  "manifest profile.name must be basketball.",
);

const runtimeReport = JSON.parse(fs.readFileSync(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), "utf8"));
assert.strictEqual(runtimeReport.status, "passed", "runtime report status must be passed.");
assert.strictEqual(runtimeReport.fatalCount || 0, 0, "runtime report fatalCount must be 0.");
assert.strictEqual(runtimeReport.abortRejectionCount || 0, 0, "runtime report abortRejectionCount must be 0.");
assert.ok(runtimeReport.rendererRuntimeReport, "runtime report must include rendererRuntimeReport.");
assert.strictEqual(
  runtimeReport.rendererRuntimeReport.renderStrategy,
  "godot-webgl-direct",
  "rendererRuntimeReport.renderStrategy must be godot-webgl-direct.",
);
assert.strictEqual(
  runtimeReport.rendererRuntimeReport.profileName,
  "basketball",
  "rendererRuntimeReport.profileName must be basketball.",
);
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotStarted, true, "rendererRuntimeReport.godotStarted must be true.");
assert.strictEqual(
  runtimeReport.rendererRuntimeReport.godotRenderBlocked,
  false,
  "rendererRuntimeReport.godotRenderBlocked must be false.",
);
assert.strictEqual(
  runtimeReport.rendererRuntimeReport.basketballCommercialScenePresent,
  true,
  "rendererRuntimeReport.basketballCommercialScenePresent must be true.",
);
assert.strictEqual(
  runtimeReport.rendererRuntimeReport.fallbackRejected,
  true,
  "rendererRuntimeReport.fallbackRejected must be true.",
);
assert.ok((runtimeReport.basketballCommercialSmokePassedCount || 0) > 0, "runtime report must include basketball commercial smoke.");
assert.ok((runtimeReport.basketballTouchInputObservedCount || 0) > 0, "runtime report must include touch input evidence.");
assert.ok((runtimeReport.basketballShotStateChangedCount || 0) > 0, "runtime report must include shot state evidence.");
assert.ok((runtimeReport.basketballScoreChainObservedCount || 0) > 0, "runtime report must include score chain evidence.");
assert.strictEqual(
  runtimeReport.basketballCanvasValidationReadyCount || 0,
  0,
  "runtime report basketballCanvasValidationReadyCount must be 0.",
);
assert.strictEqual(
  runtimeReport.papiVisualDemoTickCount || 0,
  0,
  "runtime report papiVisualDemoTickCount must be 0.",
);

const screenshotReport = analyzeScreenshot(path.join(evidenceDir, "screenshot.png"), {
  visualMode: "godot-basketball-commercial",
  requireDevToolsWindow: false,
});
assert.strictEqual(
  screenshotReport.godotBasketballScenePresent,
  true,
  "screenshot must show the real Godot Basketball commercial scene.",
);
assert.strictEqual(screenshotReport.status, "passed", "commercial Godot Basketball screenshot analysis must pass.");

console.log(`WeChat device evidence validation passed: ${evidenceDir}`);
