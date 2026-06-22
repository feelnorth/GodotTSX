#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  buildDouyinRendererRuntimeGate,
} = require("../tools/douyin-runtime-report/douyin-runtime-report.cjs");

const root = path.resolve(__dirname, "..");

const baseLogs = [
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
];

const packageSnapshot = {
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
};

const consoleScreenshot = {
  status: "passed",
  report: {
    directVisualPresent: true,
    godotBasketballScenePresent: true,
    visualFrameChanged: true,
    markerFallbackAccepted: false,
  },
};

const passingGate = buildDouyinRendererRuntimeGate({
  evidenceSource: "douyin-devtools",
  logs: baseLogs,
  packageSnapshot,
  consoleScreenshot,
});

assert.equal(passingGate.status, "passed");
assert.equal(passingGate.platform, "douyin");
assert.equal(passingGate.rendererClosed, true);
assert.equal(passingGate.report.godotStarted, true);
assert.equal(passingGate.report.webglVersion, "webgl1");
assert.equal(passingGate.failures.length, 0);

const finalGateMissingTypedAbiSmoke = buildDouyinRendererRuntimeGate({
  evidenceSource: "douyin-devtools",
  logs: baseLogs,
  packageSnapshot,
  consoleScreenshot,
  requireTypedAbiRuntimeObservation: true,
});
assert.equal(finalGateMissingTypedAbiSmoke.status, "failed");
assert.equal(finalGateMissingTypedAbiSmoke.typedAbiRuntimeObservation, null);
assert.match(finalGateMissingTypedAbiSmoke.failures.join("\n"), /typed-abi-smoke-passed/);

const finalGateWithTypedAbiSmoke = buildDouyinRendererRuntimeGate({
  evidenceSource: "douyin-devtools",
  logs: [
    ...baseLogs,
    {
      source: "douyin-typed-abi-smoke-started",
      timestamp: 1000,
      detail: { reason: "engine-start" },
    },
    {
      source: "typed-abi-smoke-passed",
      timestamp: 1026,
      transport: "douyin-devtools-console",
      detail: {
        status: "passed",
        startedAt: 1000,
        completedAt: 1026,
        elapsedMs: 26,
        operations: 3,
        requiredSmoke: {
          op: "typed.method.call",
          target: "BasketballController",
          dispatcherBackend: "web-wasm-typed-abi",
          result: "typed-abi-smoke-passed",
        },
      },
    },
  ],
  packageSnapshot,
  consoleScreenshot,
  requireTypedAbiRuntimeObservation: true,
});
assert.equal(finalGateWithTypedAbiSmoke.status, "passed");
assert.deepEqual(finalGateWithTypedAbiSmoke.typedAbiRuntimeObservation, {
  source: "typed-abi-smoke-passed",
  transport: "douyin-devtools-console",
  startedAt: 1000,
  completedAt: 1026,
  elapsedMs: 26,
  operationCount: 3,
  requiredSmoke: {
    op: "typed.method.call",
    target: "BasketballController",
    dispatcherBackend: "web-wasm-typed-abi",
    result: "typed-abi-smoke-passed",
  },
});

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

const failedScreenshotGate = buildDouyinRendererRuntimeGate({
  logs: baseLogs,
  packageSnapshot,
  consoleScreenshot: {
    status: "failed",
    report: {
      godotBasketballScenePresent: false,
      markerFallbackAccepted: false,
    },
  },
});
assert.equal(failedScreenshotGate.status, "failed");
assert.match(failedScreenshotGate.failures.join("\n"), /screenshot diagnostic/);
assert.match(failedScreenshotGate.failures.join("\n"), /commercial basketball scene/);

const wrongPlatformGate = buildDouyinRendererRuntimeGate({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: {} },
  ],
  packageSnapshot: { manifest: { platform: "wechat", profile: { name: "basketball" } } },
});
assert.equal(wrongPlatformGate.status, "failed");
assert.match(wrongPlatformGate.failures.join("\n"), /platform must be douyin/);

const runnerSource = fs.readFileSync(path.join(root, "tests", "run-douyin-renderer-runtime-evidence.cjs"), "utf8");
assert.match(runnerSource, /requireTypedAbiRuntimeObservation:\s*!allowBlocked/);
assert.match(runnerSource, /logs:\s*evidence\.logs/);
assert.doesNotMatch(runnerSource, /DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE\s*\|\|\s*defaultEvidencePath/);

console.log("Douyin runtime renderer report regression passed.");
