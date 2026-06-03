#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const tt = ttMock.createTtMock();
const sdk = loadSdk(tt);

for (const fileName of ["system.js", "logger.js", "update.js", "keyboard.js", "sensors.js"]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinB.coreApi, true);
for (const name of ["system", "logger", "update", "keyboard", "sensors", "network"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.system.getSystemInfoSync().value.platform, "devtools");
assert.equal(sdk.system.getWindowInfo().value.windowWidth, 960);
assert.equal(sdk.system.getLaunchOptionsSync().value.scene, "douyin-devtools");
const offSystemError = sdk.system.onError(() => {});
assert.equal(offSystemError.ok, true);
assert.equal(typeof offSystemError.value, "function");
assert.equal(typeof tt.__callbacks.error, "function");
offSystemError.value();
assert.equal(tt.__callbacks.error, undefined);

assert.equal(sdk.logger.getLogManager().value.log("stage-b").ok, true);
assert.equal(sdk.logger.getRealtimeLogManager().value.info("stage-b").ok, true);
const updateManager = sdk.update.getUpdateManager().value;
const offUpdateCheck = updateManager.onCheckForUpdate(() => {});
assert.equal(offUpdateCheck.ok, true);
assert.equal(typeof offUpdateCheck.value, "function");
assert.equal(typeof tt.__callbacks.updateCheck, "function");
offUpdateCheck.value();
assert.equal(tt.__callbacks.updateCheck, undefined);

const offKeyboardInput = sdk.keyboard.onKeyboardInput(() => {});
assert.equal(offKeyboardInput.ok, true);
assert.equal(typeof offKeyboardInput.value, "function");
assert.equal(typeof tt.__callbacks.keyboardInput, "function");
offKeyboardInput.value();
assert.equal(tt.__callbacks.keyboardInput, undefined);
assert.equal(sdk.keyboard.showKeyboard({ defaultValue: "abc" }).ok, true);
assert.equal(sdk.keyboard.hideKeyboard().ok, true);
const offAccelerometer = sdk.sensors.onAccelerometerChange(() => {});
assert.equal(offAccelerometer.ok, true);
assert.equal(typeof offAccelerometer.value, "function");
assert.equal(typeof tt.__callbacks.accelerometer, "function");
offAccelerometer.value();
assert.equal(tt.__callbacks.accelerometer, undefined);
assert.equal(sdk.sensors.startDeviceMotionListening({ interval: "game" }).ok, true);

const requestTask = sdk.network.createRequestTask({ url: "https://example.test/api" }).value;
assert.match(requestTask.id, /^request-/);
assert.equal(requestTask.onHeadersReceived(() => {}).ok, true);
assert.equal(requestTask.onProgressUpdate(() => {}).ok, true);
assert.equal(requestTask.abort().ok, true);
assert.equal(requestTask.getState().value.aborted, true);

const downloadTask = sdk.network.createDownloadTask({ url: "https://example.test/a.bin" }).value;
assert.match(downloadTask.id, /^download-/);
const uploadTask = sdk.network.createUploadTask({ url: "https://example.test/up", filePath: "ttfile://tmp/a.bin", name: "file" }).value;
assert.match(uploadTask.id, /^upload-/);

console.log("Douyin core API stage B regression passed.");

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
