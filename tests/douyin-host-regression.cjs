#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const hostDir = path.join(root, "douyin-host");

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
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
  __jsbradgeDispatchedCommands: [],
  __jsbradgeDispatchJson(json) {
    const command = JSON.parse(json);
    this.__jsbradgeDispatchedCommands.push(command);
    return JSON.stringify({ ok: true, command: "minigame_input" });
  },
  require(request) {
    if (request === "./godot-sdk/index.js") return {};
    if (request === "./adapter/douyin-godot-adapter.js") return {};
    if (request === "./godot-typed-abi-adapter.js") {
      return {
        createDouyinTypedAbiBridge(options = {}) {
          options.registry.basketball_manager = {
            className: "JsBradgeBasketballRuntimeService",
            nodePath: "/root/BasketballDemo/BasketballRuntimeService",
          };
          return { registry: options.registry };
        },
      };
    }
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
assert.equal(typeof sandbox.fetch, "function");
assert.equal(typeof sandbox.Response, "function");
assert.equal(typeof sandbox.ReadableStream, "function");
assert.equal(typeof sandbox.__jsbradgeDouyinAdapterSnapshot, "object");
assert.equal(sandbox.__jsbradgeDouyinAdapterSnapshot.platform, "douyin");
assert.equal(sandbox.__jsbradgeDouyinAdapterSnapshot.hasFetch, true);
assert.equal(typeof sandbox.GameGlobal.__jsbradgeCreateCanvas, "function");
assert.deepEqual(sandbox.GameGlobal.__jsbradgeDouyinAdapterSnapshot, sandbox.__jsbradgeDouyinAdapterSnapshot);
assert.equal(sandbox.document.querySelector("#"), null);
assert.deepEqual(Array.from(sandbox.document.querySelectorAll("#")), []);
assert.equal(sandbox.document.getElementById(""), null);
const canvas = sandbox.__jsbradgeCreateCanvas("godot-canvas");
assert.equal(sandbox.document.querySelector("#godot-canvas"), canvas);
assert.deepEqual(Array.from(sandbox.document.querySelectorAll("#godot-canvas")), [canvas]);
assert.equal(sandbox.document.getElementById("godot-canvas"), canvas);
const dispatchedEvents = [];
canvas.addEventListener("touchstart", event => dispatchedEvents.push({ target: "canvas", type: event.type, x: event.changedTouches[0].x }));
sandbox.addEventListener("touchstart", event => dispatchedEvents.push({ target: "window", type: event.type, x: event.changedTouches[0].x }));
sandbox.tt.__callbacks.touchstart({
  touches: [{ identifier: 7, x: 12, y: 34 }],
  changedTouches: [{ identifier: 7, x: 12, y: 34 }],
});
assert.deepEqual(sandbox.__jsbradgeDispatchedCommands, []);
assert.ok(dispatchedEvents.some(event => event.target === "canvas" && event.type === "touchstart" && event.x === 12));
assert.ok(dispatchedEvents.some(event => event.target === "window" && event.type === "touchstart" && event.x === 12));
const fsManager = sandbox.tt.getFileSystemManager();
const packageBytes = new Uint8Array([1, 2, 3, 4]);
fsManager.writeFileSync("godot/index.bin", packageBytes.buffer);
const response = await sandbox.fetch("godot/index.pck");
assert.equal(response.__jsbradgeMiniResponse, true);
assert.equal(response.status, 200);
assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), Array.from(packageBytes));

const nativeFetchCalls = [];
const devtoolsSandbox = {
  console,
  setTimeout,
  clearTimeout,
  tt: ttMock.createTtMock(),
  GameGlobal: {},
  fetch(url) {
    nativeFetchCalls.push(String(url));
    return Promise.resolve({
      ok: false,
      status: 404,
      url: String(url),
      arrayBuffer: () => Promise.resolve(new Uint8Array([9, 9, 9]).buffer),
    });
  },
};
devtoolsSandbox.globalThis = devtoolsSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), devtoolsSandbox);
const devtoolsFsManager = devtoolsSandbox.tt.getFileSystemManager();
const sideModuleBytes = new Uint8Array([5, 6, 7, 8]);
devtoolsFsManager.writeFileSync("godot/index.side.wasm", sideModuleBytes.buffer);
const sideModuleResponse = await devtoolsSandbox.fetch("godot/index.side.wasm");
assert.equal(sideModuleResponse.__jsbradgeMiniResponse, true);
assert.equal(sideModuleResponse.status, 200);
assert.deepEqual(Array.from(new Uint8Array(await sideModuleResponse.arrayBuffer())), Array.from(sideModuleBytes));
assert.deepEqual(nativeFetchCalls, []);

const fallbackSandbox = { console, setTimeout, clearTimeout, GameGlobal: {} };
fallbackSandbox.globalThis = fallbackSandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), fallbackSandbox);
assert.equal(typeof fallbackSandbox.document.createElement("canvas").getContext, "function");
assert.equal(typeof fallbackSandbox.fetch, "function");

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "game.js"), "utf8"), sandbox);
assert.equal(sandbox.__jsbradgeDouyinBooted, true);
assert.equal(sandbox.__jsbradgeDouyinRuntimeRegistry.basketball_manager.className, "JsBradgeBasketballRuntimeService");
assert.equal(
  sandbox.__jsbradgeDouyinRuntimeRegistry.basketball_manager.nodePath,
  "/root/BasketballDemo/BasketballRuntimeService",
);

const source = fs.readFileSync(path.join(hostDir, "game.js"), "utf8");
assert.doesNotMatch(source, /shoot_ball|record_prescore|drawBasketball|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);
const adapterSource = fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8");
assert.doesNotMatch(adapterSource, /minigame_input|__jsbradgeMiniGameInputDispatch/);
assert.doesNotMatch(adapterSource, /dispatchGodotJsBehaviourTouchEvent|shootBall|spawnBall|basketball-ts-shot/);

console.log("Douyin host regression passed.");
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  context.module = { exports: {} };
  context.exports = context.module.exports;
  new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
  return context.module.exports;
}
