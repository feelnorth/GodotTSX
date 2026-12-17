#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const adapterPath = path.join(root, "wechat-host", "wechat-godot-adapter.js");
const sharedBinaryIo = require("../mini-game-host/shared-sdk/minigame-binary-io.js");
const source = fs.readFileSync(adapterPath, "utf8");

const wxCallbacks = {};
const canvasEvents = [];
const nativeDispatchEvents = [];
const windowEvents = [];
const emscriptenStyleTouchEvents = [];
const visibleConsoleInfos = [];
const testConsole = {
  log() {},
  info(...args) {
    visibleConsoleInfos.push(args);
  },
  warn() {},
  error() {},
};
const sandbox = {
  console: testConsole,
  require(request) {
    if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") {
      return sharedBinaryIo;
    }
    throw new Error(`Unexpected require in adapter sandbox: ${request}`);
  },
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
        dispatchEvent(event) {
          nativeDispatchEvents.push({ target: "canvas", type: event && event.type });
          return true;
        },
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
assert.equal("ontouchstart" in sandbox.document.documentElement, true);
assert.equal(typeof sandbox.TouchEvent, "function");
assert.equal(sandbox.navigator.maxTouchPoints >= 1, true);
assert.equal(typeof sandbox.__godottsxInputProbeState, "function");

const initialProbe = sandbox.__godottsxInputProbeState();
assert.equal(initialProbe.schemaVersion, "godottsx-wechat-input-probe-v1");
assert.equal(initialProbe.touchEnvironment.window.ontouchstart, true);
assert.equal(initialProbe.touchEnvironment.documentElement.ontouchstart, true);

{
  const scopedWxCallbacks = {};
  const scopedConsole = {
    log() {},
    info() {},
    warn() {},
    error() {},
  };
  const scopedGlobalsSandbox = {
    console: scopedConsole,
    require(request) { if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") return sharedBinaryIo; throw new Error("Unexpected require: " + request); },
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
    window: {},
    self: {},
    GameGlobal: {},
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
          dispatchEvent() {
            return true;
          },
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
        scopedWxCallbacks.touchstart = handler;
      },
      onTouchMove(handler) {
        scopedWxCallbacks.touchmove = handler;
      },
      onTouchEnd(handler) {
        scopedWxCallbacks.touchend = handler;
      },
      onTouchCancel(handler) {
        scopedWxCallbacks.touchcancel = handler;
      },
      onShow() {},
      onHide() {},
      onWindowResize() {},
      onUnhandledRejection() {},
      onError() {},
    },
  };
  scopedGlobalsSandbox.globalThis = scopedGlobalsSandbox;
  vm.runInNewContext(source, scopedGlobalsSandbox, { filename: adapterPath });
  assert.equal(typeof scopedGlobalsSandbox.__godottsxInputProbeState, "function");
  assert.equal(typeof scopedGlobalsSandbox.window.__godottsxInputProbeState, "function");
  assert.equal(typeof scopedGlobalsSandbox.self.__godottsxInputProbeState, "function");
  assert.equal(typeof scopedGlobalsSandbox.GameGlobal.__godottsxInputProbeState, "function");
  assert.equal(typeof scopedGlobalsSandbox.wx.__godottsxInputProbeState, "function");
  assert.equal(typeof scopedGlobalsSandbox.console.__godottsxInputProbeState, "function");
  assert.equal(scopedGlobalsSandbox.window.__godottsxInputProbeState, scopedGlobalsSandbox.__godottsxInputProbeState);
  assert.equal(scopedGlobalsSandbox.GameGlobal.__godottsxWechatGodotAdapter, scopedGlobalsSandbox.__godottsxWechatGodotAdapter);
  assert.equal(scopedGlobalsSandbox.wx.__godottsxWechatGodotAdapter, scopedGlobalsSandbox.__godottsxWechatGodotAdapter);
}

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
if ("ontouchstart" in sandbox.document.documentElement) {
  sandbox.addEventListener("touchstart", event => emscriptenStyleTouchEvents.push(event.type));
  sandbox.addEventListener("touchend", event => emscriptenStyleTouchEvents.push(event.type));
}

const registeredProbe = sandbox.__godottsxInputProbeState();
assert.equal(registeredProbe.listenerCounts.canvas.touchstart, 1);
assert.equal(registeredProbe.listenerCounts.canvas.touchend, 1);
assert.equal(registeredProbe.listenerCounts.window.touchstart, 2);
assert.equal(registeredProbe.listenerCounts.window.touchend, 1);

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
assert.deepEqual(nativeDispatchEvents, [
  { target: "canvas", type: "touchstart" },
  { target: "canvas", type: "touchend" },
]);
assert.deepEqual(windowEvents, [{ type: "touchstart", x: 123 }]);
assert.deepEqual(emscriptenStyleTouchEvents, ["touchstart", "touchend"]);
const dispatchedProbe = sandbox.__godottsxInputProbeState();
assert.equal(dispatchedProbe.wxCallbackCounts.touchstart, 1);
assert.equal(dispatchedProbe.wxCallbackCounts.touchend, 1);
assert.equal(dispatchedProbe.dispatchCounts.canvas.touchstart, 1);
assert.equal(dispatchedProbe.dispatchCounts.document.touchstart, 1);
assert.equal(dispatchedProbe.dispatchCounts.window.touchstart, 1);
assert.equal(dispatchedProbe.lastEvents.some(event => event.kind === "wx-callback" && event.type === "touchstart"), true);
assert.equal(dispatchedProbe.lastEvents.some(event => event.kind === "dispatch" && event.target === "canvas" && event.type === "touchstart"), true);
assert.ok(
  sandbox.__godottsxRuntimeLogs.some(
    entry => entry && entry.source === "wechat-input-lifecycle-event" && entry.detail && entry.detail.type === "touchstart",
  ),
);
assert.ok(
  sandbox.__godottsxRuntimeLogs.some(
    entry => entry && entry.source === "wechat-input-wx-callback" && entry.detail && entry.detail.type === "touchstart",
  ),
);
assert.equal(
  visibleConsoleInfos.some(args => args[0] === "[GodotTSX]" && args[1] === "wechat-input-probe-state"),
  false,
  "WeChat input diagnostics must stay queryable but must not print visible console.info probe state by default.",
);

{
  const releaseEvents = [];
  sandbox.canvas.addEventListener("touchend", event => releaseEvents.push({
    touches: event.touches.length,
    changedTouches: event.changedTouches.map(touch => ({
      identifier: touch.identifier,
      x: touch.x,
      y: touch.y,
    })),
  }));
  wxCallbacks.touchstart({
    touches: [{ identifier: 9, x: 320, y: 180 }],
    changedTouches: [{ identifier: 9, x: 320, y: 180 }],
    timeStamp: 1200,
  });
  wxCallbacks.touchend({
    touches: [],
    timeStamp: 1216,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(releaseEvents.at(-1))),
    {
      touches: 0,
      changedTouches: [{ identifier: 9, x: 320, y: 180 }],
    },
    "WeChat touchend without changedTouches must still release the active Godot touch id.",
  );
}

{
  const readonlyWxCallbacks = {};
  const readonlyCanvasEvents = [];
  const readonlyNativeDispatchEvents = [];
  const readonlyCanvas = {
    width: 375,
    height: 667,
    style: {},
    getContext(type) {
      return { type, canvas: this };
    },
  };
  Object.defineProperty(readonlyCanvas, "dispatchEvent", {
    value(event) {
      readonlyNativeDispatchEvents.push({ type: event && event.type });
      return true;
    },
    writable: false,
    configurable: false,
    enumerable: true,
  });
  const readonlySandbox = {
    require(request) { if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") return sharedBinaryIo; throw new Error("Unexpected require: " + request); },
    console: {
      log() {},
      info() {},
      warn() {},
      error() {},
    },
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
        return readonlyCanvas;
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
        readonlyWxCallbacks.touchstart = handler;
      },
      onTouchMove(handler) {
        readonlyWxCallbacks.touchmove = handler;
      },
      onTouchEnd(handler) {
        readonlyWxCallbacks.touchend = handler;
      },
      onTouchCancel(handler) {
        readonlyWxCallbacks.touchcancel = handler;
      },
      onShow() {},
      onHide() {},
      onWindowResize() {},
      onUnhandledRejection() {},
      onError() {},
    },
  };
  readonlySandbox.globalThis = readonlySandbox;
  vm.runInNewContext(source, readonlySandbox, { filename: adapterPath });
  readonlySandbox.canvas.addEventListener("touchstart", event => readonlyCanvasEvents.push({
    type: event.type,
    x: event.changedTouches[0].x,
  }));
  readonlyWxCallbacks.touchstart({
    touches: [{ identifier: 9, x: 45, y: 67 }],
    changedTouches: [{ identifier: 9, x: 45, y: 67 }],
    timeStamp: 1200,
  });
  assert.deepEqual(
    readonlyCanvasEvents,
    [{ type: "touchstart", x: 45 }],
    "只读原生 canvas.dispatchEvent 不能阻断 adapter 内部 EventTarget 监听。",
  );
  assert.deepEqual(readonlyNativeDispatchEvents, [{ type: "touchstart" }]);
}

assert.doesNotMatch(source, /createMouseCompatEvent|mousedown|mouseup/);
assert.doesNotMatch(source, /dispatchGodotJsBehaviourTouchEvent|shootBall|spawnBall|probe-ts-action/);

function verifyPureGenericFastSingletonHostAndDirectSlot() {
  const compatPath = path.join(root, "wechat-host", "godottsx-minigame-compat.js");
  const compatSource = fs.readFileSync(compatPath, "utf8");
  assert.doesNotMatch(source, /__godottsxWebInputState|0x20000000|classId\s*===\s*1026|213012/);
  assert.doesNotMatch(compatSource, /__godottsxWebInputState|0x20000000|classId\s*===\s*1026|213012/);

  let updateCallCount = 0;
  const observedPassthrough = [];
  const fakeWindow = {};
  const fakeGameGlobal = {};
  const encoder = new TextEncoder();

  const compatSandbox = {
    require(request) { if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") return sharedBinaryIo; throw new Error("Unexpected require: " + request); },
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    ArrayBuffer,
    Uint8Array,
    WeakMap,
    Map,
    Set,
    BigInt,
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
    TextDecoder,
    TextEncoder,
    window: fakeWindow,
    GameGlobal: fakeGameGlobal,
    wx: {
      env: { USER_DATA_PATH: "wxfile://usr" },
      getSystemInfoSync() {
        return { windowWidth: 375, windowHeight: 667, screenWidth: 375, screenHeight: 667, pixelRatio: 2, platform: "devtools", language: "zh_CN" };
      },
      createCanvas() {
        return { width: 375, height: 667, style: {}, dispatchEvent() { return true; }, getContext() { return {}; } };
      },
      getFileSystemManager() {
        return { accessSync() {}, mkdirSync() {}, readFileSync() { return new ArrayBuffer(0); }, writeFileSync() {} };
      },
      request() { return {}; },
      onTouchStart() {},
      onTouchMove() {},
      onTouchEnd() {},
      onTouchCancel() {},
      onShow() {},
      onHide() {},
      onWindowResize() {},
      onUnhandledRejection() {},
      onError() {},
    },
    wxRequire(modPath) {
      if (modPath === "godottsx_minigame_js_resources/entry.js") {
        return {
          createGodotJsBehaviourHost() {
            const instances = new Map();
            const registerSlotInstance = (handle, className) => {
              instances.set(handle, {
                handle,
                className,
                instance: {
                  _process() {
                    updateCallCount += 1;
                    observedPassthrough.push(compatSandbox.__godottsxFastSingletonHost.boolInt1(7001, 88002, 3));
                    observedPassthrough.push(compatSandbox.__godottsxFastSingletonHost.boolInt1(9002, 99003, 7));
                  },
                },
              });
            };
            return {
              instances,
              registerVerifiedNativeInstance(_map, handle, className) {
                registerSlotInstance(handle, className);
                return 1;
              },
              dispatchVerifiedNativeLifecycle() { return null; },
              dispatchNativeTypedLifecycle() { return null; },
              dispatchEvent(event) {
                if (event && event.payload && event.payload.handle) {
                  registerSlotInstance(event.payload.handle, event.payload.className || "GenericManager");
                }
                return null;
              },
              receiveEvent() { return null; },
            };
          },
        };
      }
      throw new Error("Unexpected module: " + modPath);
    },
  };
  compatSandbox.globalThis = compatSandbox;
  vm.runInNewContext(source, compatSandbox, { filename: adapterPath });
  vm.runInNewContext(compatSource, compatSandbox, { filename: compatPath });

  assert.equal(compatSandbox.__godottsxWebInputState, undefined);
  assert.equal(fakeGameGlobal.__godottsxWebInputState, undefined);
  assert.equal(typeof fakeGameGlobal.__godottsxWebDirectTick, "function");

  const handleBytes = encoder.encode("handle-slot-1");
  compatSandbox.__godottsxWebDirectBindSlotUtf8(1, handleBytes, 0, handleBytes.length);

  const recordedBridgeCalls = [];
  const fakeBridge = {
    runtimeId: 42,
    wrapTypedObject(_cls, handle) { return { handle }; },
    callSingletonTypedMethodInt1(classId, methodId, arg0) {
      recordedBridgeCalls.push([classId, methodId, arg0]);
      return classId === 7001 && methodId === 88002 && arg0 === 3;
    },
  };
  compatSandbox.__godottsxForwardMiniGameGodotEvent(
    {
      type: "godot.behaviour.start",
      payload: { handle: "handle-slot-1", className: "GenericManager" },
    },
    () => fakeBridge,
  );

  assert.ok(compatSandbox.__godottsxFastSingletonHost, "fastSingletonHost must be installed");
  assert.equal(fakeGameGlobal.__godottsxFastSingletonHost, compatSandbox.__godottsxFastSingletonHost);
  assert.equal("inputState" in compatSandbox.__godottsxFastSingletonHost, false);

  assert.equal(compatSandbox.__godottsxWebDirectTick(1, 2, 0.016), 1);
  assert.equal(updateCallCount, 1);
  assert.deepEqual(observedPassthrough, [1, 0]);
  assert.deepEqual(recordedBridgeCalls, [
    [7001, 88002, 3],
    [9002, 99003, 7],
  ]);
}

function verifyWechatKeyboardInputBridge() {
  const keyWxCallbacks = {};
  const nativeWindowListeners = Object.create(null);
  const receivedCanvasKeys = [];
  const kbSandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    require(request) {
      if (request === "../mini-game-host/shared-sdk/minigame-binary-io.js") return sharedBinaryIo;
      throw new Error(`Unexpected require: ${request}`);
    },
    setTimeout,
    clearTimeout,
    ArrayBuffer,
    Uint8Array,
    WeakMap,
    Map,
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
    addEventListener(type, fn) {
      if (!nativeWindowListeners[type]) nativeWindowListeners[type] = [];
      nativeWindowListeners[type].push(fn);
    },
    removeEventListener() {},
    wx: {
      env: { USER_DATA_PATH: "wxfile://usr" },
      getSystemInfoSync() {
        return { windowWidth: 844, windowHeight: 390, screenWidth: 844, screenHeight: 390, pixelRatio: 2, platform: "devtools" };
      },
      createCanvas() {
        return {
          width: 844,
          height: 390,
          tabIndex: -1,
          style: {},
          getContext(type) { return { type, canvas: this }; },
        };
      },
      getFileSystemManager() {
        return { accessSync() {}, mkdirSync() {}, readFileSync() { return new ArrayBuffer(0); }, writeFileSync() {} };
      },
      request() { return {}; },
      onTouchStart() {},
      onTouchMove() {},
      onTouchEnd() {},
      onTouchCancel() {},
      onKeyDown(fn) { keyWxCallbacks.keydown = fn; },
      onKeyUp(fn) { keyWxCallbacks.keyup = fn; },
      onShow() {},
      onHide(fn) { keyWxCallbacks.hide = fn; },
      onWindowResize() {},
      onUnhandledRejection() {},
      onError() {},
    },
  };
  kbSandbox.globalThis = kbSandbox;
  vm.runInNewContext(source, kbSandbox, { filename: adapterPath });

  const canvas = kbSandbox.__godottsxWechatGodotAdapter.getScreenCanvas();
  assert.equal(canvas.tabIndex, 0, "Screen canvas tabIndex must be upgraded from -1 to 0 for keyboard focus.");
  assert.equal(typeof keyWxCallbacks.keydown, "function", "Adapter must subscribe to wx.onKeyDown.");
  assert.equal(typeof keyWxCallbacks.keyup, "function", "Adapter must subscribe to wx.onKeyUp.");
  assert.ok(kbSandbox.__godottsxWechatInputLifecycle.installed.some(entry => entry.api === "onKeyDown" && entry.event === "keydown"));
  assert.ok(kbSandbox.__godottsxWechatInputLifecycle.installed.some(entry => entry.api === "onKeyUp" && entry.event === "keyup"));

  canvas.addEventListener("keydown", ev => {
    ev.preventDefault();
    receivedCanvasKeys.push({ type: ev.type, code: ev.code, key: ev.key, repeat: ev.repeat, shiftKey: ev.shiftKey });
  });
  canvas.addEventListener("keyup", ev => {
    receivedCanvasKeys.push({ type: ev.type, code: ev.code, key: ev.key, repeat: ev.repeat, shiftKey: ev.shiftKey });
  });

  // 1. wx.onKeyDown / onKeyUp (PC WeChat & DevTools API) including code/key inference & repeat
  keyWxCallbacks.keydown({ key: "w", code: "KeyW" });
  keyWxCallbacks.keydown({ key: "w", code: "KeyW" }); // held repeat
  keyWxCallbacks.keyup({ key: "w", code: "KeyW" });
  keyWxCallbacks.keydown({ key: " " }); // missing code -> Space
  keyWxCallbacks.keyup({ code: "Space" }); // missing key -> " "

  assert.deepEqual(receivedCanvasKeys, [
    { type: "keydown", code: "KeyW", key: "w", repeat: false, shiftKey: false },
    { type: "keydown", code: "KeyW", key: "w", repeat: true, shiftKey: false },
    { type: "keyup", code: "KeyW", key: "w", repeat: false, shiftKey: false },
    { type: "keydown", code: "Space", key: " ", repeat: false, shiftKey: false },
    { type: "keyup", code: "Space", key: " ", repeat: false, shiftKey: false },
  ]);

  // 2. Native DOM window fallback (unfocused canvas) + deduplication with wx.onKeyDown
  receivedCanvasKeys.length = 0;
  let domPrevented = false;
  const domKeyDown = {
    code: "KeyD",
    key: "d",
    repeat: false,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target: { tagName: "BODY" },
    preventDefault() { domPrevented = true; },
  };
  for (const fn of nativeWindowListeners.keydown || []) fn(domKeyDown);
  // Simulate DevTools also firing wx.onKeyDown for the exact same press -> must be deduplicated!
  keyWxCallbacks.keydown({ code: "KeyD", key: "d" });
  assert.equal(domPrevented, true, "Consumed Godot keyboard event must preventDefault on host DOM event.");
  assert.equal(receivedCanvasKeys.length, 1, "Duplicate wx.onKeyDown for active DOM press must be suppressed.");
  assert.deepEqual(receivedCanvasKeys[0], { type: "keydown", code: "KeyD", key: "d", repeat: false, shiftKey: false });

  // 3. wx.onHide releases stuck held keys automatically
  keyWxCallbacks.hide({});
  assert.equal(receivedCanvasKeys.length, 2, "wx.onHide must release still-held keys.");
  assert.deepEqual(receivedCanvasKeys[1], { type: "keyup", code: "KeyD", key: "d", repeat: false, shiftKey: false });
}

verifyPureGenericFastSingletonHostAndDirectSlot();
verifyWechatKeyboardInputBridge();
console.log("WeChat adapter input regression passed.");
