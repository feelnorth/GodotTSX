#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function readRepoText(relPath) {
  assert.equal(relPath.includes(".generated-checks"), false, "Regression test must not depend on .generated-checks/");
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function extractFunctionBody(source, signature) {
  let start = source.indexOf(signature);
  let open = -1;
  while (start !== -1) {
    open = source.indexOf("{", start + signature.length);
    const semi = source.indexOf(";", start + signature.length);
    if (open !== -1 && (semi === -1 || open < semi)) break;
    start = source.indexOf(signature, start + signature.length);
    open = -1;
  }
  assert.notEqual(start, -1, `Missing function signature: ${signature}`);
  assert.notEqual(open, -1, `Missing function body: ${signature}`);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, i + 1);
  }
  assert.fail(`Unclosed function body: ${signature}`);
}

// 1. Verify C++ host-JS signal dispatch & object-handle lifetime contract (no full-file hash locks)
const runtimeSource = readRepoText("native/godottsx_runtime/core/godottsx_runtime.cpp");
const recordSignalBody = extractFunctionBody(runtimeSource, "void GodotTSXRuntime::record_api_signal(");
assert.doesNotMatch(
  recordSignalBody,
  /#\s*if(?:def)?\s+__EMSCRIPTEN__/,
  "record_api_signal must use runtime is_host_js_dispatcher() check rather than #ifdef __EMSCRIPTEN__",
);
assert.match(recordSignalBody, /if\s*\(\s*is_host_js_dispatcher\s*\(\s*\)\s*\)/);
assert.match(recordSignalBody, /serialize_host_js_event_value\s*\(/);
assert.match(recordSignalBody, /emit_web_ts_lifecycle_event\s*\([\s\S]*"godot\.signal"/);
assert.match(recordSignalBody, /release_transient_host_js_event_handles\s*\(/);
assert.ok(
  recordSignalBody.indexOf("is_host_js_dispatcher()") <
    recordSignalBody.indexOf("__godottsxNativeReceiveGodotEvent"),
  "host-JS signal branch must emit via emit_web_ts_lifecycle_event and return before embedded VM dispatch",
);

const serializeBody = extractFunctionBody(runtimeSource, "Variant GodotTSXRuntime::serialize_host_js_event_value(");
assert.match(serializeBody, /case\s+Variant::OBJECT:/);
assert.match(serializeBody, /"typedClassId"/);
assert.match(serializeBody, /"typedObjectHandle"/);
assert.match(serializeBody, /"__godottsxBackendTypedObjectRef"/);
assert.match(serializeBody, /case\s+Variant::ARRAY:/);
assert.match(serializeBody, /case\s+Variant::DICTIONARY:/);

const acquireHandleBody = extractFunctionBody(
  runtimeSource,
  "uint64_t GodotTSXRuntime::acquire_host_js_event_object_handle(",
);
assert.match(
  acquireHandleBody,
  /is_typed_object_ref_counted[\s\S]*transient_handles\.push_back/,
  "RefCounted event objects must be tracked as transient handles and released after synchronous host dispatch",
);
assert.match(
  acquireHandleBody,
  /host_js_event_object_handles\.getptr/,
  "Non-RefCounted live objects must reuse existing handles by ObjectID instead of leaking a new slot per emission",
);
assert.match(
  acquireHandleBody,
  /sweep_dead_host_js_event_object_handles\s*\(\s*\)/,
  "Freed ObjectIDs must be swept so destroyed nodes do not accumulate handles",
);

// 2. Execute real host-JS event pipeline (boot-h5 receiver -> godottsx-minigame-compat -> GodotJsBehaviourHost -> real SDK classes)
const typedAbiSdk = require(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"));
const godotSdk = require(path.join(root, "dist/js-core/index.js"));
const compatSource = readRepoText("wechat-host/godottsx-minigame-compat.js");

const {
  Area3D,
  CharacterBody3D,
  GodotBehaviour,
  GodotJsBehaviourHost,
  Node,
  Timer,
  gdclass,
} = godotSdk;

assert.equal(typeof Timer.typedClassId, "number");
assert.equal(typeof Area3D.typedClassId, "number");
assert.equal(typeof CharacterBody3D.typedClassId, "number");
assert.equal(typeof Node.typedClassId, "number");

const connectedSignals = [];
const dispatchedNativeCalls = [];

function createMockTypedBridge() {
  const memory = new WebAssembly.Memory({ initial: 4 });
  let bump = 1024;
  const module = {
    wasmMemory: memory,
    HEAPU8: new Uint8Array(memory.buffer),
    _malloc(bytes) {
      const ptr = bump;
      bump = (bump + (bytes >>> 0) + 15) & ~15;
      return ptr;
    },
    _free() {},
    asm: {
      godottsx_typed_abi_version: () => 2,
      godottsx_typed_abi_capabilities: () => 0x7fffffff,
      godottsx_typed_abi_runtime_id: () => 77,
      godottsx_typed_abi_alloc(bytes) {
        const ptr = bump;
        bump = (bump + (bytes >>> 0) + 15) & ~15;
        return ptr;
      },
      godottsx_typed_abi_free() {},
      godottsx_typed_abi_dispatch_v2() {
        return 0;
      },
      godottsx_typed_abi_resume_v2() {
        return 0;
      },
      godottsx_typed_abi_discard_v2() {
        return 0;
      },
      godottsx_typed_container_batch_read() {
        return 0;
      },
      godottsx_typed_container_batch_write() {
        return 0;
      },
    },
  };
  const realBridge = typedAbiSdk.createTypedAbiBridge({ module });
  const bridge = Object.create(realBridge);
  bridge.connectTypedSignal = function connectTypedSignal(classId, objectHandle, signalId, callbackId) {
    connectedSignals.push({ classId, objectHandle, signalId, callbackId });
    return true;
  };
  bridge.disconnectTypedSignal = function disconnectTypedSignal() {
    return true;
  };
  bridge.callTypedMethod = function callTypedMethod(classId, objectHandle, methodId, args = []) {
    dispatchedNativeCalls.push({ classId, objectHandle, methodId, args });
    if (args.length === 1 && args[0] === "mob") {
      return true;
    }
    return null;
  };
  bridge.callTypedMethod1 = function callTypedMethod1(classId, objectHandle, methodId, arg0) {
    return bridge.callTypedMethod(classId, objectHandle, methodId, [arg0]);
  };
  bridge.wrapTypedObject = function wrapTypedObject(classId, objectHandle) {
    const raw = realBridge.wrapTypedObject(classId, objectHandle);
    return raw;
  };
  // Intercept callTypedMethod1/callTypedMethod on realBridge too since TypedAbiObjectHandle stores realBridge internally
  realBridge.connectTypedSignal = bridge.connectTypedSignal;
  realBridge.disconnectTypedSignal = bridge.disconnectTypedSignal;
  realBridge.callTypedMethod = bridge.callTypedMethod;
  realBridge.callTypedMethod1 = bridge.callTypedMethod1;
  return realBridge;
}

const mockBridge = createMockTypedBridge();
const typedApiForTargets = new godotSdk.GodotTypedApi(mockBridge);
let timeoutFireCount = 0;
const receivedBodies = [];

class SignalProbeBehaviour extends GodotBehaviour {
  _ready() {
    const timerWrapper = typedApiForTargets.wrapObject(
      Timer,
      mockBridge.wrapTypedObject(Timer.typedClassId, 0x100000002),
    );
    const areaWrapper = typedApiForTargets.wrapObject(
      Area3D,
      mockBridge.wrapTypedObject(Area3D.typedClassId, 0x100000003),
    );
    this.listenSignal(timerWrapper, "timeout", () => {
      timeoutFireCount += 1;
    });
    this.listenSignal(areaWrapper, "body_entered", (body) => {
      receivedBodies.push(body);
    });
  }
}
gdclass({ name: "SignalProbeBehaviour", base: "Node" })(SignalProbeBehaviour);

const runtimeLogs = [];
const sandbox = {
  console,
  Buffer,
  Uint8Array,
  Int32Array,
  Float64Array,
  ArrayBuffer,
  DataView,
  Map,
  Set,
  WeakMap,
  WeakRef,
  FinalizationRegistry,
  Symbol,
  BigInt,
  Promise,
  JSON,
  Object,
  Array,
  Number,
  String,
  Boolean,
  Error,
  TypeError,
  RangeError,
  setTimeout,
  clearTimeout,
  __godottsxRecordRuntimeLog(level, source, detail) {
    runtimeLogs.push({ level, source, detail });
  },
  __godottsxLoadPuertsMiniGameModule(specifier) {
    if (specifier === "godottsx/godot") {
      return godotSdk;
    }
    if (specifier === "entry") {
      const factories = {
        SignalProbeBehaviour: Object.assign(
          (node, context) => new SignalProbeBehaviour(node, context),
          { _jsbProto: SignalProbeBehaviour.prototype },
        ),
      };
      return {
        factories,
        createGodotJsBehaviourHost(context) {
          return new GodotJsBehaviourHost(factories, context);
        },
      };
    }
    throw new Error(`Unexpected module specifier: ${specifier}`);
  },
};
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

vm.runInContext(compatSource, sandbox, { filename: "godottsx-minigame-compat.js" });
sandbox.__godottsxReceiveGodotEvent = function receiveFromCxxEmitWebTsLifecycleEvent(rawJson) {
  let ev = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
  if (Array.isArray(ev)) ev = ev[0];
  if (ev && typeof sandbox.__godottsxForwardMiniGameGodotEvent === "function") {
    sandbox.__godottsxForwardMiniGameGodotEvent(ev, () => mockBridge);
  }
};
assert.equal(typeof typedAbiSdk.createTypedAbiBridge, "function");

// Step A: Emit _ready lifecycle so SignalProbeBehaviour connects Timer.timeout & Area3D.body_entered
sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.behaviour.start",
    timestamp: 10,
    payload: {
      handle: "SignalProbeBehaviour_101",
      className: "SignalProbeBehaviour",
      methodId: 1,
      args: [],
      object: {
        __godottsxBackendTypedObjectRef: true,
        typedClassId: Node.typedClassId,
        typedObjectHandle: 0x100000001,
        dispatcherContract: "native-typed-binding",
      },
    },
  }),
);

const runtimeErrorsAfterStart = runtimeLogs.filter((e) => e.level === "error");
assert.deepEqual(runtimeErrorsAfterStart, [], `Unexpected start errors: ${JSON.stringify(runtimeErrorsAfterStart)}`);
assert.equal(connectedSignals.length, 2, `Expected 2 connected signals, got ${JSON.stringify(connectedSignals)}`);
const timeoutConn = connectedSignals.find((c) => c.classId === Timer.typedClassId);
const bodyEnteredConn = connectedSignals.find((c) => c.classId === Area3D.typedClassId);
assert.ok(timeoutConn && timeoutConn.callbackId, "Timer.timeout callbackId must be connected");
assert.ok(bodyEnteredConn && bodyEnteredConn.callbackId, "Area3D.body_entered callbackId must be connected");

// Step B: Simulate C++ record_api_signal -> emit_web_ts_lifecycle_event("godot.signal", ...) for 0-arg Timer.timeout
sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 25,
    payload: {
      callbackId: timeoutConn.callbackId,
      signalName: "timeout",
      args: [],
    },
  }),
);
assert.equal(timeoutFireCount, 1, "0-arg Timer.timeout must fire through __godottsxReceiveGodotEvent");

// Step C: Simulate C++ record_api_signal -> emit_web_ts_lifecycle_event("godot.signal", ...) for Object-arg Area3D.body_entered
const mobObjectHandle = 0x100000009; // (generation=1 << 32) | slot=9
const serializedMobRef = {
  __godottsxBackendTypedObjectRef: true,
  typedClassId: CharacterBody3D.typedClassId,
  typedObjectHandle: mobObjectHandle,
  typedObjectHandleLo: mobObjectHandle & 0xffffffff,
  typedObjectHandleHi: Math.floor(mobObjectHandle / 0x100000000),
  dispatcherContract: "native-typed-binding",
};

sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 40,
    payload: {
      callbackId: bodyEnteredConn.callbackId,
      signalName: "body_entered",
      args: [serializedMobRef],
    },
  }),
);
sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 55,
    payload: {
      callbackId: bodyEnteredConn.callbackId,
      signalName: "body_entered",
      args: [serializedMobRef],
    },
  }),
);

const runtimeErrors = runtimeLogs.filter((e) => e.level === "error");
assert.deepEqual(runtimeErrors, [], `Unexpected host-JS runtime errors: ${JSON.stringify(runtimeErrors)}`);
assert.equal(receivedBodies.length, 2, "Area3D.body_entered must fire twice");
assert.notEqual(typeof receivedBodies[0], "string", "body_entered argument must NOT degrade into a stringified Object");
assert.equal(typeof receivedBodies[0], "object", "body_entered argument must be hydrated as a typed object");
assert.equal(
  receivedBodies[0] instanceof CharacterBody3D,
  true,
  "body_entered argument must hydrate to the real CharacterBody3D typed class wrapper",
);
assert.equal(
  receivedBodies[0].isInGroup("mob"),
  true,
  "hydrated body_entered CharacterBody3D wrapper must dispatch isInGroup('mob') over the Typed ABI bridge",
);
assert.equal(
  dispatchedNativeCalls.some(
    (c) => c.objectHandle === mobObjectHandle && Array.isArray(c.args) && c.args[0] === "mob",
  ),
  true,
  "Typed ABI bridge must receive method call on the hydrated mobObjectHandle",
);
assert.equal(
  receivedBodies[0].nativeHandle,
  receivedBodies[1].nativeHandle,
  "Reused handle across repeated signals must preserve underlying TypedAbiObjectHandle identity",
);

console.log("Web host-JS signal dispatch & typed object hydration regression passed.");
