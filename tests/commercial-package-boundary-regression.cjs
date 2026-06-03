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
  assert.ok(bad.violations.some(v => v.code === "DIRECT_PLATFORM_INPUT_TO_TS"));
  assert.ok(bad.violations.some(v => v.code === "VISUAL_FALLBACK_PATH"));

  const directInputOnlyDir = path.join(tempRoot, "direct-input-only");
  fs.mkdirSync(directInputOnlyDir, { recursive: true });
  fs.writeFileSync(path.join(directInputOnlyDir, "game.js"), `
    wx.onTouchMove(function (event) {});
    wx.onTouchEnd(function (event) {});
    tt.onTouchStart(function (event) {});
    tt.onTouchCancel(function (event) {});
  `, "utf8");

  const directInputOnly = scanCommercialBoundary({ rootDir: directInputOnlyDir, commercial: true });
  assert.equal(directInputOnly.ok, false);
  assert.ok(directInputOnly.violations.some(v => v.code === "DIRECT_PLATFORM_INPUT_TO_TS"));

  const nativeArtifactDir = path.join(tempRoot, "native-artifact");
  fs.mkdirSync(path.join(nativeArtifactDir, "runtime"), { recursive: true });
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "quickjs.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "jsbradge_runtime.dll"), Buffer.from([0x4d, 0x5a]));

  const nativeArtifact = scanCommercialBoundary({ rootDir: nativeArtifactDir, commercial: true });
  assert.equal(nativeArtifact.ok, false);
  assert.ok(nativeArtifact.violations.some(v => v.code === "NATIVE_JS_ENGINE_IN_MINIGAME" && v.file === "runtime/quickjs.wasm"));
  assert.ok(nativeArtifact.violations.some(v => v.code === "NATIVE_JS_ENGINE_IN_MINIGAME" && v.file === "runtime/jsbradge_runtime.dll"));

  const docsOnlyDir = path.join(tempRoot, "docs-only");
  fs.mkdirSync(docsOnlyDir, { recursive: true });
  fs.writeFileSync(path.join(docsOnlyDir, "README.md"), "Documenting quickjs as a forbidden commercial boundary keyword.", "utf8");

  const docsOnly = scanCommercialBoundary({ rootDir: docsOnlyDir, commercial: true });
  assert.equal(docsOnly.ok, false);
  assert.ok(docsOnly.violations.some(v => v.code === "NATIVE_JS_ENGINE_IN_MINIGAME" && v.file === "README.md"));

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
