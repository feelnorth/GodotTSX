#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { scanCommercialBoundary } = require("../tools/commercial-boundary/scan-commercial-boundary.cjs");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "wechat-host", "godot-sdk");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");
const puertsSdkPath = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "build-minigame",
  "2_Basketball",
  "minigame",
  "unity-sdk",
  "sdk.js",
);

const requiredFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "wx-api-methods.js",
  "wx-api.js",
  "ad.js",
  "cloud.js",
  "game-club.js",
  "chat.js",
  "bluetooth/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
  "gyroscope/index.js",
];

for (const fileName of requiredFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse`);
}

const puertsMethods = extractPuertsMethods();
assert.equal(puertsMethods.length, 303, "Puerts reference method count should stay explicit.");

const sdk = loadSdk(createWxMock());
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageD.platformExtensions, true);
assert.equal(snapshot.stageE.commercialAcceptance, true);
assert.equal(sdk.wxApi.getCoverage().value.total, puertsMethods.length);
for (const method of puertsMethods) {
  assert.equal(sdk.wxApi.hasMethod(method).value, true, `${method} should exist in Godot wxApi surface`);
}

assert.equal(sdk.response.ok({ ready: true }).ok, true);
assert.equal(sdk.canvasContext.createCanvasContext({ id: "main", type: "2d" }).ok, true);
assert.equal(sdk.canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(sdk.ad.createRewardedVideoAd({ adUnitId: "ad" }).ok, true);
assert.equal(sdk.cloud.callFunction({ name: "hello" }).ok, true);
assert.equal(sdk.bluetooth.openBluetoothAdapter({}).ok, true);
assert.equal(sdk.tcpSocket.createTCPSocket().ok, true);
assert.equal(sdk.udpSocket.createUDPSocket().ok, true);
assert.equal(sdk.sensors.startGyroscope({}).ok, true);
assert.equal(sdk.gameClub.createGameClubButton({}).ok, true);
assert.equal(sdk.chat.joinVoIPChat({ groupId: "g" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_ShowToast", { title: "ok" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_OpenBluetoothAdapter", {}).ok, true);
assert.equal(sdk.wxApi.invoke("WX_NotInPuerts", {}).ok, false);

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.doesNotMatch(matrix, /\|\s*必须实现\s*\|/);
assert.doesNotMatch(matrix, /\|\s*微信平台通用但后置\s*\|/);
assert.match(matrix, /\| `sdk\.js` \|[^|]*wx-api\.js/);
assert.match(matrix, /\| `canvas-context\.js` \|[^|]*canvas-context\.js/);
assert.match(matrix, /\| `ad\.js` \|[^|]*ad\.js/);
assert.match(matrix, /\| `TCPSocket\/index\.js` \|[^|]*TCPSocket\/index\.js/);

const forbidden = [
  "drawBasketball",
  "direct visual overlay",
  "marker fallback",
  "wechat-canvas-visual-ready",
];
for (const file of walkJsFiles(sdkDir)) {
  const source = fs.readFileSync(file, "utf8");
  for (const token of forbidden) {
    assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
  }
}

const boundary = scanCommercialBoundary({ rootDir: packageDir, commercial: true });
assert.equal(
  boundary.ok,
  true,
  `WeChat commercial package boundary violations:\n${JSON.stringify(boundary.violations, null, 2)}`,
);

run("npm", ["run", "test:puerts-commercial-gap"]);
console.log("WeChat commercial final acceptance regression passed.");

function extractPuertsMethods() {
  const source = fs.readFileSync(puertsSdkPath, "utf8");
  return Array.from(new Set(Array.from(source.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1]))).sort();
}

function loadSdk(wx) {
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    wx,
    GameGlobal: {},
    globalThis: null,
  });
  context.globalThis = context;
  const cache = new Map();

  function load(fileName) {
    const normalizedName = fileName.replace(/^\.\//, "");
    if (cache.has(normalizedName)) {
      return cache.get(normalizedName).exports;
    }
    const filePath = path.join(sdkDir, normalizedName);
    const module = { exports: {} };
    cache.set(normalizedName, module);
    const previous = { module: context.module, exports: context.exports, require: context.require };
    context.module = module;
    context.exports = module.exports;
    context.require = request => load(request);
    new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
    return module.exports;
  }

  load("index.js");
  return context.__jsbradgeGodotSDK;
}

function createWxMock() {
  return {
    env: { USER_DATA_PATH: "wxfile://usr" },
    showToast(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "showToast:ok" });
      return { errMsg: "showToast:ok" };
    },
    openBluetoothAdapter(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "openBluetoothAdapter:ok" });
      return { errMsg: "openBluetoothAdapter:ok" };
    },
    createRewardedVideoAd() { return createNativeObject("rewardedVideoAd", ["load", "show", "destroy"]); },
    cloud: {
      callFunction(options) {
        if (options && typeof options.success === "function") options.success({ result: { ok: true } });
        return { errMsg: "callFunction:ok" };
      },
    },
    createTCPSocket() { return createNativeObject("tcp", ["connect", "write", "close"]); },
    createUDPSocket() { return createNativeObject("udp", ["bind", "send", "close"]); },
    startGyroscope(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "startGyroscope:ok" });
      return { errMsg: "startGyroscope:ok" };
    },
    createGameClubButton() { return createNativeObject("gameClubButton", ["show", "hide", "destroy"]); },
    joinVoIPChat(options) {
      if (options && typeof options.success === "function") options.success({ errMsg: "joinVoIPChat:ok" });
      return { errMsg: "joinVoIPChat:ok" };
    },
    createCanvas() { return { getContext() { return {}; } }; },
    getFileSystemManager() { return {}; },
    createInnerAudioContext() { return {}; },
    getStorageSync() {},
    setStorageSync() {},
    removeStorageSync() {},
    onTouchStart() {},
  };
}

function createNativeObject(kind, methods) {
  const object = { kind };
  for (const method of methods) {
    object[method] = () => ({ errMsg: `${method}:ok` });
  }
  return object;
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(fullPath);
    }
  }
  return result;
}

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
