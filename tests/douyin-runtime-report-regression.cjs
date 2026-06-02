#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const {
  buildDouyinRendererRuntimeGate,
} = require("../tools/douyin-runtime-report/douyin-runtime-report.cjs");

const passingGate = buildDouyinRendererRuntimeGate({
  evidenceSource: "douyin-devtools",
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: { platform: "douyin" } },
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: {
          canvasId: "godot-canvas",
          width: 960,
          height: 540,
          contextType: "webgl1",
          maxFragmentUniformVectors: 512,
          maxVertexUniformVectors: 1024,
          maxTextureImageUnits: 8,
          maxCombinedTextureImageUnits: 16,
        },
      },
    },
    { source: "godot-render-diagnostic", detail: { source: "webgl.commit_frame", detail: {} } },
  ],
  packageSnapshot: {
    manifest: {
      platform: "douyin",
      profile: { name: "basketball" },
      godot: { renderStrategy: { mode: "godot-webgl-direct" } },
      commercialBoundary: {
        noGameBusinessLogic: true,
        noCanvasBusinessRedraw: true,
        noFallbackAsCommercialResult: true,
      },
    },
  },
  consoleScreenshot: {
    status: "passed",
    report: {
      directVisualPresent: true,
      visualFrameChanged: true,
      markerFallbackAccepted: false,
    },
  },
});

assert.equal(passingGate.status, "passed");
assert.equal(passingGate.platform, "douyin");
assert.equal(passingGate.rendererClosed, true);
assert.equal(passingGate.report.godotStarted, true);
assert.equal(passingGate.report.webglVersion, "webgl1");
assert.equal(passingGate.failures.length, 0);

const missingGodotGate = buildDouyinRendererRuntimeGate({
  logs: [{ source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } }],
  packageSnapshot: { manifest: { platform: "douyin", profile: { name: "basketball" } } },
});
assert.equal(missingGodotGate.status, "failed");
assert.match(missingGodotGate.failures.join("\n"), /Godot runtime did not start/);

const fallbackGate = buildDouyinRendererRuntimeGate({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: {} },
  ],
  packageSnapshot: { manifest: { platform: "douyin", profile: { name: "basketball" } } },
  consoleScreenshot: { status: "passed", report: { markerFallbackAccepted: true } },
});
assert.equal(fallbackGate.status, "failed");
assert.match(fallbackGate.failures.join("\n"), /fallback/);

const wrongPlatformGate = buildDouyinRendererRuntimeGate({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: {} },
  ],
  packageSnapshot: { manifest: { platform: "wechat", profile: { name: "basketball" } } },
});
assert.equal(wrongPlatformGate.status, "failed");
assert.match(wrongPlatformGate.failures.join("\n"), /platform must be douyin/);

console.log("Douyin runtime renderer report regression passed.");
