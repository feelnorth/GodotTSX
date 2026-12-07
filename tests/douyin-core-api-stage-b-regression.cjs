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

main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main() {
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

const requestResult = await sdk.network.request({ url: "https://example.test/api" });
assert.equal(requestResult.ok, true);
assert.equal(requestResult.value.statusCode, 200);
assert.deepEqual(JSON.parse(JSON.stringify(requestResult.value.data)), {});

const downloadResult = await sdk.network.downloadFile({ url: "https://example.test/a.bin" });
assert.equal(downloadResult.ok, true);
assert.equal(downloadResult.value.statusCode, 200);
assert.equal(downloadResult.value.tempFilePath, "ttfile://tmp/file.bin");

const uploadResult = await sdk.network.uploadFile({
  url: "https://example.test/up",
  filePath: "ttfile://tmp/a.bin",
  name: "file",
});
assert.equal(uploadResult.ok, true);
assert.equal(uploadResult.value.statusCode, 200);
assert.equal(uploadResult.value.data, "{}");

const requestTask = sdk.network.createRequestTask({ url: "https://example.test/api" }).value;
assert.match(requestTask.id, /^request-/);
let requestHeaderCount = 0;
const offRequestHeaders = requestTask.onHeadersReceived(() => {
  requestHeaderCount += 1;
});
assert.equal(offRequestHeaders.ok, true);
assert.equal(typeof offRequestHeaders.value, "function");
requestTask.nativeTask.__handlers.headers({ header: { trace: "request" } });
assert.equal(requestHeaderCount, 1);
offRequestHeaders.value();
assert.equal(requestTask.nativeTask.__handlers.headers, undefined);
let requestProgressCount = 0;
const offRequestProgress = requestTask.onProgressUpdate(() => {
  requestProgressCount += 1;
});
assert.equal(offRequestProgress.ok, true);
requestTask.nativeTask.__handlers.progress({ progress: 10 });
assert.equal(requestProgressCount, 1);
offRequestProgress.value();
assert.equal(requestTask.nativeTask.__handlers.progress, undefined);
assert.equal(requestTask.abort().ok, true);
assert.equal(requestTask.getState().value.aborted, true);
assert.equal((await requestTask.promise).ok, true);

const downloadTask = sdk.network.createDownloadTask({ url: "https://example.test/a.bin" }).value;
assert.match(downloadTask.id, /^download-/);
assert.equal((await downloadTask.promise).value.tempFilePath, "ttfile://tmp/file.bin");
const uploadTask = sdk.network.createUploadTask({ url: "https://example.test/up", filePath: "ttfile://tmp/a.bin", name: "file" }).value;
assert.match(uploadTask.id, /^upload-/);
assert.equal((await uploadTask.promise).value.data, "{}");

const failingTt = ttMock.createTtMock();
failingTt.request = function request(options) {
  options.fail({ errMsg: "request:fail timeout" });
  return createNativeTask();
};
failingTt.downloadFile = function downloadFile(options) {
  options.success({ statusCode: 500, data: { error: "server" } });
  return createNativeTask();
};
failingTt.uploadFile = function uploadFile(options) {
  options.fail({ errMsg: "uploadFile:fail denied" });
  return createNativeTask();
};
const failingSdk = loadSdk(failingTt);
const failedRequest = await failingSdk.network.request({ url: "https://example.test/fail" });
assert.equal(failedRequest.ok, false);
assert.equal(failedRequest.code, "TT_REQUEST_FAILED");
const failedDownload = await failingSdk.network.downloadFile({ url: "https://example.test/fail.bin" });
assert.equal(failedDownload.ok, false);
assert.equal(failedDownload.code, "HTTP_STATUS_ERROR");
assert.equal(failedDownload.detail.statusCode, 500);
const failedUpload = await failingSdk.network.uploadFile({
  url: "https://example.test/upload",
  filePath: "ttfile://tmp/a.bin",
  name: "file",
});
assert.equal(failedUpload.ok, false);
assert.equal(failedUpload.code, "TT_UPLOAD_FAILED");

const unavailableSdk = loadSdk({});
assert.equal((await unavailableSdk.network.request({ url: "https://example.test" })).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(unavailableSdk.network.createRequestTask({ url: "https://example.test" }).code, "PLATFORM_API_UNAVAILABLE");

console.log("Douyin core API stage B regression passed.");
}

function createNativeTask() {
  return {
    abort() {},
    onHeadersReceived() {},
    offHeadersReceived() {},
    onProgressUpdate() {},
    offProgressUpdate() {},
  };
}

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__godottsxGodotSDK;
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
