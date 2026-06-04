#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const adapterPath = path.join(root, "wechat-host", "wechat-godot-adapter.js");
const source = fs.readFileSync(adapterPath, "utf8");

const wxCallbacks = {};
const canvasEvents = [];
const windowEvents = [];
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  ArrayBuffer,
  Uint8Array,
  WeakMap,
  Date,
  Math,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  TypeError,
  JSON,
  Promise,
  wx: {
    env: {
      USER_DATA_PATH: "wxfile://usr",
    },
    getSystemInfoSync() {
      return {
        windowWidth: 375,
        windowHeight: 667,
        screenWidth: 375,
        screenHeight: 667,
        pixelRatio: 2,
        platform: "devtools",
        language: "zh_CN",
      };
    },
    createCanvas() {
      return {
        width: 375,
        height: 667,
        style: {},
        getContext(type) {
          return { type, canvas: this };
        },
      };
    },
    getFileSystemManager() {
      return {
        accessSync() {},
        mkdirSync() {},
        readFileSync() {
          return new ArrayBuffer(0);
        },
        writeFileSync() {},
      };
    },
    request(options) {
      if (options && typeof options.success === "function") {
        options.success({ statusCode: 200, data: new ArrayBuffer(0) });
      }
      return {};
    },
    onTouchStart(handler) {
      wxCallbacks.touchstart = handler;
    },
    onTouchMove(handler) {
      wxCallbacks.touchmove = handler;
    },
    onTouchEnd(handler) {
      wxCallbacks.touchend = handler;
    },
    onTouchCancel(handler) {
      wxCallbacks.touchcancel = handler;
    },
    onShow() {},
    onHide() {},
    onWindowResize() {},
    onUnhandledRejection() {},
    onError() {},
  },
};
sandbox.globalThis = sandbox;

vm.runInNewContext(source, sandbox, { filename: adapterPath });

assert.equal("ontouchstart" in sandbox, true);
assert.equal(typeof sandbox.TouchEvent, "function");
assert.equal(sandbox.navigator.maxTouchPoints >= 1, true);

sandbox.canvas.addEventListener("touchstart", event => canvasEvents.push({
  type: event.type,
  x: event.changedTouches[0].x,
  y: event.changedTouches[0].y,
  targetTouches: event.targetTouches.length,
}));
sandbox.canvas.addEventListener("touchend", event => canvasEvents.push({
  type: event.type,
  x: event.changedTouches[0].x,
  y: event.changedTouches[0].y,
  touches: event.touches.length,
}));
sandbox.addEventListener("touchstart", event => windowEvents.push({
  type: event.type,
  x: event.changedTouches[0].x,
}));

wxCallbacks.touchstart({
  touches: [{ identifier: 7, x: 123, y: 234 }],
  changedTouches: [{ identifier: 7, x: 123, y: 234 }],
  timeStamp: 1000,
});
wxCallbacks.touchend({
  touches: [],
  changedTouches: [{ identifier: 7, x: 123, y: 234 }],
  timeStamp: 1100,
});

assert.deepEqual(canvasEvents, [
  { type: "touchstart", x: 123, y: 234, targetTouches: 1 },
  { type: "touchend", x: 123, y: 234, touches: 0 },
]);
assert.deepEqual(windowEvents, [{ type: "touchstart", x: 123 }]);
assert.ok(
  sandbox.__jsbradgeRuntimeLogs.some(
    entry => entry && entry.source === "wechat-input-lifecycle-event" && entry.detail && entry.detail.type === "touchstart",
  ),
);

assert.doesNotMatch(source, /createMouseCompatEvent|mousedown|mouseup/);
assert.doesNotMatch(source, /dispatchGodotJsBehaviourTouchEvent|shootBall|spawnBall|basketball-ts-shot/);

console.log("WeChat adapter input regression passed.");
