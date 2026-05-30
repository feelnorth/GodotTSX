#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const hostDir = path.join(root, "douyin-host");

for (const fileName of ["douyin-godot-adapter.js", "game.js"]) {
  const filePath = path.join(hostDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const ttMock = loadModule(path.join(hostDir, "tt-mock.js"));
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  require(request) {
    if (request === "./godot-sdk/index.js") return {};
    if (request === "./adapter/douyin-godot-adapter.js") return {};
    throw new Error("Unexpected require: " + request);
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  module: { exports: {} },
};
sandbox.globalThis = sandbox;

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), sandbox);
assert.equal(typeof sandbox.window, "object");
assert.equal(typeof sandbox.document, "object");
assert.equal(typeof sandbox.requestAnimationFrame, "function");
assert.equal(typeof sandbox.__jsbradgeDouyinAdapterSnapshot, "object");
assert.equal(sandbox.__jsbradgeDouyinAdapterSnapshot.platform, "douyin");

const fallbackSandbox = { console, setTimeout, clearTimeout, GameGlobal: {} };
fallbackSandbox.globalThis = fallbackSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), fallbackSandbox);
assert.equal(typeof fallbackSandbox.document.createElement("canvas").getContext, "function");

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "game.js"), "utf8"), sandbox);
assert.equal(sandbox.__jsbradgeDouyinBooted, true);

const source = fs.readFileSync(path.join(hostDir, "game.js"), "utf8");
assert.doesNotMatch(source, /shoot_ball|record_prescore|drawBasketball|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);

console.log("Douyin host regression passed.");

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  context.module = { exports: {} };
  context.exports = context.module.exports;
  new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
  return context.module.exports;
}
