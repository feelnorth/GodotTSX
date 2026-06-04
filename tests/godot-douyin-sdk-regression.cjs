#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const requiredFiles = [
  "index.js",
  "sdk.js",
  "capabilities.js",
  "storage.js",
  "lifecycle.js",
  "system.js",
  "logger.js",
  "update.js",
  "network.js",
  "canvas.js",
  "touch/index.js",
  "keyboard.js",
  "sensors.js",
  "audio/index.js",
  "open-capabilities.js",
];

for (const fileName of requiredFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());

main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main() {
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.platform, "douyin-minigame");
assert.equal(snapshot.apiNamespace, "tt");
assert.equal(snapshot.stageDouyinA.commercialBaseline, true);
assert.equal(snapshot.stageDouyinB.coreApi, true);
assert.ok(snapshot.modules.includes("storage"));
assert.ok(snapshot.modules.includes("network"));
assert.ok(snapshot.modules.includes("canvas"));
assert.ok(snapshot.modules.includes("system"));
assert.ok(snapshot.modules.includes("logger"));
assert.ok(snapshot.modules.includes("update"));
assert.ok(snapshot.modules.includes("keyboard"));
assert.ok(snapshot.modules.includes("sensors"));
assert.equal(sdk.storage.setJson("profile", { level: 3 }).ok, true);
assert.deepEqual(JSON.parse(JSON.stringify(sdk.storage.getJson("profile").value)), { level: 3 });
assert.equal(sdk.lifecycle.onShow(() => {}).ok, true);
assert.equal(sdk.touch.onTouchStart(() => {}).ok, true);
assert.equal(sdk.canvas.createCanvas().ok, true);
assert.equal(sdk.canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(sdk.audio.createAudio("res://click.mp3").ok, true);
assert.equal((await sdk.network.request({ url: "https://example.test/api" })).ok, true);
assert.equal(sdk.openCapabilities.login({}).code, "PLATFORM_API_UNAVAILABLE");

for (const file of walkJsFiles(path.join(root, "douyin-host"))) {
  const source = fs.readFileSync(file, "utf8");
  for (const token of ["drawBasketball", "wechat-canvas-visual-ready", "marker fallback", "direct visual overlay"]) {
    assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
  }
}

console.log("Godot Douyin SDK regression passed.");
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
  if (cache.has(normalized)) {
    return cache.get(normalized).exports;
  }
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => {
    if (request.startsWith("node:")) {
      return require(request);
    }
    return loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  };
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
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(full);
    }
  }
  return result;
}
