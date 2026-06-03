#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "commercial-boundary-"));

function assertViolation(result, code, file) {
  assert.ok(
    result.violations.some(v => v.code === code && (!file || v.file === file)),
    `Expected ${code}${file ? ` in ${file}` : ""}`
  );
}

try {
  const badDir = path.join(tempRoot, "bad");
  fs.mkdirSync(badDir, { recursive: true });
  fs.writeFileSync(path.join(badDir, "game.js"), `
    wx.onTouchStart(function (event) {
      dispatchGodotJsBehaviourTouchEvent("wechat.touch_start", event);
    });
    function startPapiVisualDemo() {}
    const fallbackSpec = {};
  `, "utf8");

  const bad = scanCommercialBoundary({ rootDir: badDir, commercial: true });
  assert.equal(bad.ok, false);
  assertViolation(bad, "DIRECT_PLATFORM_INPUT_TO_TS");
  assertViolation(bad, "VISUAL_FALLBACK_PATH");

  const headlessAndCanvasDir = path.join(tempRoot, "headless-and-canvas");
  fs.mkdirSync(headlessAndCanvasDir, { recursive: true });
  fs.writeFileSync(path.join(headlessAndCanvasDir, "headless.js"), `
    runValidation("headless-canvas-validation", ["--headless"]);
  `, "utf8");
  fs.writeFileSync(path.join(headlessAndCanvasDir, "business-canvas.js"), `
    function drawBasketball() {}
    const businessCanvas = canvasBusiness || gameplayCanvas;
  `, "utf8");

  const headlessAndCanvas = scanCommercialBoundary({ rootDir: headlessAndCanvasDir, commercial: true });
  assert.equal(headlessAndCanvas.ok, false);
  assertViolation(headlessAndCanvas, "HEADLESS_AS_RESULT", "headless.js");
  assertViolation(headlessAndCanvas, "BUSINESS_CANVAS_REDRAW", "business-canvas.js");

  const directInputOnlyDir = path.join(tempRoot, "direct-input-only");
  fs.mkdirSync(directInputOnlyDir, { recursive: true });
  const directInputTokens = [
    "wx.onTouchStart",
    "wx.onTouchMove",
    "wx.onTouchEnd",
    "wx.onTouchCancel",
    "tt.onTouchStart",
    "tt.onTouchMove",
    "tt.onTouchEnd",
    "tt.onTouchCancel"
  ];
  for (const token of directInputTokens) {
    fs.writeFileSync(
      path.join(directInputOnlyDir, `${token.replace(".", "-")}.js`),
      `${token}(function (event) {});\n`,
      "utf8"
    );
  }

  const directInputOnly = scanCommercialBoundary({ rootDir: directInputOnlyDir, commercial: true });
  assert.equal(directInputOnly.ok, false);
  for (const token of directInputTokens) {
    assertViolation(directInputOnly, "DIRECT_PLATFORM_INPUT_TO_TS", `${token.replace(".", "-")}.js`);
  }

  const nativeArtifactDir = path.join(tempRoot, "native-artifact");
  fs.mkdirSync(path.join(nativeArtifactDir, "runtime"), { recursive: true });
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "quickjs.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "jsbradge_runtime.dll"), Buffer.from([0x4d, 0x5a]));

  const nativeArtifact = scanCommercialBoundary({ rootDir: nativeArtifactDir, commercial: true });
  assert.equal(nativeArtifact.ok, false);
  assertViolation(nativeArtifact, "NATIVE_JS_ENGINE_IN_MINIGAME", "runtime/quickjs.wasm");
  assertViolation(nativeArtifact, "NATIVE_JS_ENGINE_IN_MINIGAME", "runtime/jsbradge_runtime.dll");

  const docsOnlyDir = path.join(tempRoot, "docs-only");
  fs.mkdirSync(docsOnlyDir, { recursive: true });
  fs.writeFileSync(path.join(docsOnlyDir, "README.md"), "Documenting quickjs as a forbidden commercial boundary keyword.", "utf8");

  const docsOnly = scanCommercialBoundary({ rootDir: docsOnlyDir, commercial: true });
  assert.equal(docsOnly.ok, false);
  assertViolation(docsOnly, "NATIVE_JS_ENGINE_IN_MINIGAME", "README.md");

  const goodDir = path.join(tempRoot, "good");
  fs.mkdirSync(goodDir, { recursive: true });
  fs.writeFileSync(path.join(goodDir, "game.js"), `
    require("./adapter/wechat-godot-adapter.js");
    require("./godot/index.js");
  `, "utf8");

  const good = scanCommercialBoundary({ rootDir: goodDir, commercial: true });
  assert.equal(good.ok, true);
  assert.deepEqual(good.violations, []);

  const missingRoot = path.join(tempRoot, "missing-root");
  const cli = childProcess.spawnSync(process.execPath, [
    path.join(root, "tools/commercial-boundary/scan-commercial-boundary.cjs"),
    missingRoot
  ], { encoding: "utf8" });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /Commercial boundary scan failed: root does not exist/);
  assert.doesNotMatch(cli.stderr, /ENOENT|at Object\.readdirSync/);
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Commercial package boundary regression passed.");
