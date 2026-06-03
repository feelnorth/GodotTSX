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

for (const fileName of [
  "auth.js",
  "user.js",
  "share.js",
  "open-data.js",
  "ad.js",
  "cloud.js",
  "game-club.js",
  "chat.js",
  "bluetooth/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinD.platformExtensions, true);
for (const name of ["auth", "user", "share", "openData", "ad", "cloud", "gameClub", "chat", "bluetooth", "tcpSocket", "udpSocket"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.auth.authorize({ scope: "scope.userInfo" }).ok, true);
assert.equal(sdk.user.getUserInfo({}).ok, true);
assert.equal(sdk.share.shareAppMessage({ title: "hello" }).ok, true);
assert.equal(sdk.openData.getOpenDataContext().value.kind, "douyin-open-data-context");
const rewardedAd = sdk.ad.createRewardedVideoAd({ adUnitId: "ad" }).value;
assert.equal(rewardedAd.show().ok, true);
const offAdClose = rewardedAd.onClose(() => {});
assert.equal(offAdClose.ok, true);
assert.equal(typeof offAdClose.value, "function");
assert.equal(typeof rewardedAd.nativeAd.__handlers.close, "function");
offAdClose.value();
assert.equal(rewardedAd.nativeAd.__handlers.close, undefined);
assert.equal(sdk.cloud.callFunction({ name: "ping" }).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.gameClub.createGameClubButton({}).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.chat.joinVoIPChat({}).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.bluetooth.openBluetoothAdapter({}).ok, true);
assert.equal(sdk.bluetooth.createBLEConnection({ deviceId: "device" }).ok, true);

const tcp = sdk.tcpSocket.createTCPSocket().value;
assert.equal(tcp.connect({ address: "127.0.0.1", port: 80 }).ok, true);
const offTcpMessage = tcp.onMessage(() => {});
assert.equal(offTcpMessage.ok, true);
assert.equal(typeof offTcpMessage.value, "function");
assert.equal(typeof tcp.nativeSocket.__handlers.message, "function");
offTcpMessage.value();
assert.equal(tcp.nativeSocket.__handlers.message, undefined);
assert.equal(tcp.close().ok, true);
const udp = sdk.udpSocket.createUDPSocket().value;
assert.equal(udp.bind(0).ok, true);
assert.equal(udp.send({ address: "127.0.0.1", port: 80, message: "x" }).ok, true);
const offUdpMessage = udp.onMessage(() => {});
assert.equal(offUdpMessage.ok, true);
assert.equal(typeof offUdpMessage.value, "function");
assert.equal(typeof udp.nativeSocket.__handlers.message, "function");
offUdpMessage.value();
assert.equal(udp.nativeSocket.__handlers.message, undefined);
assert.equal(udp.close().ok, true);

console.log("Douyin platform extensions stage D regression passed.");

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
