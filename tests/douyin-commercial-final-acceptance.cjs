#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");

for (const script of [
  "test:douyin-puerts-parity-matrix",
  "test:douyin-core-api-stage-b",
  "test:douyin-media-resource-stage-c",
  "test:douyin-platform-extensions-stage-d",
  "test:douyin-minigame-package",
  "test:douyin-commercial-release",
]) {
  run("npm", ["run", script]);
}

const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinE.currentPlatformCommercialBaselineClosed, true);
assert.equal(snapshot.stageDouyinE.finalCommercialClosed, false);
assert.equal(snapshot.stageDouyinE.matrixClosed, false);
assert.equal(snapshot.platformContract.platformId, "douyin");
assert.equal(snapshot.platformContract.apiNamespace, "tt");

const packageManifest = JSON.parse(fs.readFileSync(path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json"), "utf8"));
assert.equal(packageManifest.godotSdk.stageDouyinE.currentPlatformCommercialBaselineClosed, true);
assert.equal(packageManifest.godotSdk.stageDouyinE.finalCommercialClosed, false);
assert.equal(packageManifest.commercialBoundary.noGameBusinessLogic, true);
assert.equal(packageManifest.commercialBoundary.noCanvasBusinessRedraw, true);
assert.equal(packageManifest.commercialBoundary.noFallbackAsCommercialResult, true);

const boundary = scanCommercialBoundary({ rootDir: packageDir, commercial: true });
assert.equal(
  boundary.ok,
  true,
  `Douyin commercial package boundary violations:\n${JSON.stringify(boundary.violations, null, 2)}`,
);

for (const relativeRoot of ["douyin-host"]) {
  for (const file of walkJsFiles(path.join(root, relativeRoot))) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of ["drawBasketball", "shoot_ball", "record_prescore", "marker fallback", "direct visual overlay", "wechat-canvas-visual-ready"]) {
      assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
    }
  }
}

console.log("Douyin commercial final acceptance passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walkJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) result.push(full);
  }
  return result;
}
