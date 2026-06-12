#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");
const minigameResourceBuilderSource = fs.readFileSync(
  path.join(root, "tools/build-minigame-js-resources/build-minigame-js-resources.cjs"),
  "utf8",
);
const wechatPackageSource = fs.readFileSync(
  path.join(root, "tools/package-wechat-minigame/package-wechat-minigame.cjs"),
  "utf8",
);

const forbiddenWechatCommercialPackagerTokens = [
  "JsBradge bridge visual demo",
  "startPapiVisualDemo",
  "startBasketballCanvasValidationDemo",
  "drawWechatCanvasVisualDemo",
  "papi-visual-demo-ready",
  "papi-visual-demo-tick",
  "papi-visual-demo-failed",
  "wechat-canvas-visual-ready",
  "basketball-canvas-validation-ready",
  "godot-basketball-visual-demo",
  "visualSpec",
  "fallbackSpec",
  "headless-canvas-validation",
  "--headless",
];

for (const token of forbiddenWechatCommercialPackagerTokens) {
  assert.ok(
    !wechatPackageSource.includes(token),
    `Commercial WeChat packager source must not retain legacy visual validation token: ${token}`,
  );
}

const forbiddenMiniGameResourceBuilderTokens = [
  "sample-game/minigame",
  "createGodotBasketballVisualSpec",
  "godot-basketball-visual-demo",
  "puerts-basketball-style-godot-visual",
  "Puerts-style Godot WX visual bridge",
  "writeDefaultResource",
  "defaultResourceGenerated: true",
];

for (const token of forbiddenMiniGameResourceBuilderTokens) {
  assert.ok(
    !minigameResourceBuilderSource.includes(token),
    `Mini-game JS resource builder must not retain default visual resource token: ${token}`,
  );
}

assert.match(minigameResourceBuilderSource, /npm\.cmd"[\s\S]*"exec"[\s\S]*"--"[\s\S]*"tsc"/);
assert.match(minigameResourceBuilderSource, /command: "npm"[\s\S]*"exec"[\s\S]*"--"[\s\S]*"tsc"/);
assert.match(
  minigameResourceBuilderSource,
  /localTypeScriptBin\s*=\s*path\.join\(root,\s*"node_modules",\s*"typescript",\s*"bin",\s*"tsc"\)/,
  "Mini-game JS resource builder must resolve the project-local TypeScript compiler package.",
);
assert.match(
  minigameResourceBuilderSource,
  /command:\s*process\.execPath,\s*args:\s*\[localTypeScriptBin\]/,
  "Mini-game JS resource builder must prefer the project-local TypeScript compiler via node, not global tsc.",
);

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

  const directInputAdapterDir = path.join(tempRoot, "direct-input-adapter");
  fs.mkdirSync(directInputAdapterDir, { recursive: true });
  fs.writeFileSync(path.join(directInputAdapterDir, "adapter.js"), `
    wx.onTouchStart(event => canvas.dispatchEvent(new TouchEvent("touchstart", { touches: event.touches })));
    wx.onTouchMove(event => canvas.dispatchEvent(new TouchEvent("touchmove", { touches: event.touches })));
    wx.onTouchEnd(event => canvas.dispatchEvent(new TouchEvent("touchend", { changedTouches: event.changedTouches })));
    wx.onTouchCancel(event => canvas.dispatchEvent(new TouchEvent("touchcancel", { changedTouches: event.changedTouches })));
    tt.onTouchStart(event => canvas.dispatchEvent(new TouchEvent("touchstart", { touches: event.touches })));
    tt.onTouchMove(event => canvas.dispatchEvent(new TouchEvent("touchmove", { touches: event.touches })));
    tt.onTouchEnd(event => canvas.dispatchEvent(new TouchEvent("touchend", { changedTouches: event.changedTouches })));
    tt.onTouchCancel(event => canvas.dispatchEvent(new TouchEvent("touchcancel", { changedTouches: event.changedTouches })));
  `, "utf8");

  const directInputAdapter = scanCommercialBoundary({ rootDir: directInputAdapterDir, commercial: true });
  assert.equal(directInputAdapter.ok, true);
  assert.deepEqual(directInputAdapter.violations, []);

  const directInputBadDir = path.join(tempRoot, "direct-input-bad");
  fs.mkdirSync(directInputBadDir, { recursive: true });
  const directInputCases = [
    ["wx-onTouchStart-behaviour.js", "wx.onTouchStart(event => dispatchGodotJsBehaviourTouchEvent(\"wechat.touch_start\", event));"],
    ["wx-onTouchMove-event.js", "wx.onTouchMove(event => dispatchGodotJsBehaviourEvent({ type: \"wechat.touch_move\", event }));"],
    ["wx-onTouchEnd-host.js", "wx.onTouchEnd(event => runtime.host.receiveEvent(createBridgeEvent(\"wechat.touch_end\", event)));"],
    ["wx-onTouchCancel-context.js", "wx.onTouchCancel(event => { context.input = event; });"],
    ["wx-onTouchStart-context-property.js", "wx.onTouchStart(event => { this.context.input.touchCount = event.touches.length; });"],
    ["tt-onTouchStart-behaviour.js", "tt.onTouchStart(event => dispatchGodotJsBehaviourTouchEvent(\"douyin.touch_start\", event));"],
    ["tt-onTouchMove-event.js", "tt.onTouchMove(event => dispatchGodotJsBehaviourEvent({ type: \"douyin.touch_move\", event }));"],
    ["tt-onTouchEnd-host.js", "tt.onTouchEnd(event => runtime.host.receiveEvent(createBridgeEvent(\"douyin.touch_end\", event)));"],
    ["tt-onTouchCancel-context.js", "tt.onTouchCancel(event => { __jsbradgeGodotJsBehaviourContext.input = event; });"],
    ["tt-onTouchCancel-context-property.js", "tt.onTouchCancel(event => { __jsbradgeGodotJsBehaviourContext.input.touchCount = event.touches.length; });"]
  ];
  for (const [file, source] of directInputCases) {
    fs.writeFileSync(
      path.join(directInputBadDir, file),
      `${source}\n`,
      "utf8"
    );
  }

  const directInputBad = scanCommercialBoundary({ rootDir: directInputBadDir, commercial: true });
  assert.equal(directInputBad.ok, false);
  for (const [file] of directInputCases) {
    assertViolation(directInputBad, "DIRECT_PLATFORM_INPUT_TO_TS", file);
  }

  const nativeArtifactDir = path.join(tempRoot, "native-artifact");
  fs.mkdirSync(path.join(nativeArtifactDir, "runtime"), { recursive: true });
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "quickjs.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));
  fs.writeFileSync(path.join(nativeArtifactDir, "runtime", "jsbradge_runtime.dll"), Buffer.from([0x4d, 0x5a]));

  const nativeArtifact = scanCommercialBoundary({ rootDir: nativeArtifactDir, commercial: true });
  assert.equal(nativeArtifact.ok, false);
  assertViolation(nativeArtifact, "NATIVE_JS_ENGINE_IN_MINIGAME", "runtime/quickjs.wasm");
  assertViolation(nativeArtifact, "NATIVE_JS_ENGINE_IN_MINIGAME", "runtime/jsbradge_runtime.dll");

  const webWasmDispatcherDir = path.join(tempRoot, "web-wasm-dispatcher");
  fs.mkdirSync(path.join(webWasmDispatcherDir, "godot"), { recursive: true });
  fs.writeFileSync(path.join(webWasmDispatcherDir, "godot", "jsbradge_runtime.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));
  fs.writeFileSync(path.join(webWasmDispatcherDir, "godot", "jsbradge_runtime.wasm.br"), Buffer.from([0x1b, 0x00]));

  const webWasmDispatcher = scanCommercialBoundary({ rootDir: webWasmDispatcherDir, commercial: true });
  assert.equal(webWasmDispatcher.ok, true);
  assert.deepEqual(webWasmDispatcher.violations, []);

  const docsOnlyDir = path.join(tempRoot, "docs-only");
  fs.mkdirSync(docsOnlyDir, { recursive: true });
  fs.writeFileSync(path.join(docsOnlyDir, "README.md"), "Documenting quickjs as a forbidden commercial boundary keyword.", "utf8");
  fs.writeFileSync(path.join(docsOnlyDir, "quickjs-notes.ts"), "export const note = \"quickjs is documented but not packaged\";\n", "utf8");

  const docsOnly = scanCommercialBoundary({ rootDir: docsOnlyDir, commercial: true });
  assert.equal(docsOnly.ok, true);
  assert.deepEqual(docsOnly.violations, []);

  const goodDir = path.join(tempRoot, "good");
  fs.mkdirSync(goodDir, { recursive: true });
  fs.writeFileSync(path.join(goodDir, "game.js"), `
    require("./adapter/wechat-godot-adapter.js");
    require("./godot/index.js");
  `, "utf8");
  fs.writeFileSync(path.join(goodDir, "jsbradge.package.json"), JSON.stringify({
    profile: {
      commercialPolicy: {
        directVisualOverlayAllowed: false
      }
    },
    commercialBoundary: {
      noCanvasBusinessRedraw: true
    }
  }), "utf8");
  fs.mkdirSync(path.join(goodDir, "mini-game-host", "shared-sdk"), { recursive: true });
  fs.mkdirSync(path.join(goodDir, "godot-sdk"), { recursive: true });
  fs.writeFileSync(
    path.join(goodDir, "mini-game-host", "shared-sdk", "canvas-context.js"),
    "function assertNoBusinessRedraw() { const forbidden = ['businessCanvas', 'draw' + 'Basket' + 'ball']; }\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(goodDir, "godot-sdk", "texture.js"),
    "function assertNoBusinessRedraw() { const forbiddenKeys = ['gameplay', 'businessCanvas', 'drawLoop']; }\n",
    "utf8"
  );

  const good = scanCommercialBoundary({ rootDir: goodDir, commercial: true });
  assert.equal(good.ok, true);
  assert.deepEqual(good.violations, []);

  assert.throws(
    () => buildMiniGameJsResources({
      root,
      sourceDir: path.join(tempRoot, "missing-commercial-resources"),
      outputDir: path.join(tempRoot, "commercial-output"),
      commercial: true,
    }),
    /Commercial mini-game JS resources source directory is missing/,
  );

  const sdkBusinessRedrawDir = path.join(tempRoot, "sdk-business-redraw");
  fs.mkdirSync(path.join(sdkBusinessRedrawDir, "mini-game-host", "shared-sdk"), { recursive: true });
  fs.mkdirSync(path.join(sdkBusinessRedrawDir, "godot-sdk"), { recursive: true });
  fs.writeFileSync(
    path.join(sdkBusinessRedrawDir, "mini-game-host", "shared-sdk", "canvas-context.js"),
    "function assertNoBusinessRedraw() {}\nfunction drawBasketball() {}\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(sdkBusinessRedrawDir, "godot-sdk", "texture.js"),
    "function assertNoBusinessRedraw() {}\nconst businessCanvas = true;\n",
    "utf8"
  );

  const sdkBusinessRedraw = scanCommercialBoundary({ rootDir: sdkBusinessRedrawDir, commercial: true });
  assert.equal(sdkBusinessRedraw.ok, false);
  assertViolation(sdkBusinessRedraw, "BUSINESS_CANVAS_REDRAW", "mini-game-host/shared-sdk/canvas-context.js");
  assertViolation(sdkBusinessRedraw, "BUSINESS_CANVAS_REDRAW", "godot-sdk/texture.js");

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
