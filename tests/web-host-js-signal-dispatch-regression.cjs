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
assert.match(recordSignalBody, /if\s*\(\s*!emit_web_ts_lifecycle_event\s*\([\s\S]*"godot\.signal"/);
assert.match(recordSignalBody, /release_transient_host_js_event_handles\s*\(/);
assert.ok(
  recordSignalBody.indexOf("is_host_js_dispatcher()") <
    recordSignalBody.indexOf("__godottsxNativeReceiveGodotEvent"),
  "host-JS signal branch must emit via emit_web_ts_lifecycle_event and return before embedded VM dispatch",
);

const serializeBody = extractFunctionBody(runtimeSource, "Variant GodotTSXRuntime::serialize_host_js_event_value(");
assert.match(serializeBody, /case\s+Variant::INT:/);
assert.match(serializeBody, /"Int64"/);
assert.match(serializeBody, /case\s+Variant::FLOAT:/);
assert.match(serializeBody, /"NonFiniteFloat"/);
assert.match(serializeBody, /case\s+Variant::OBJECT:/);
assert.match(serializeBody, /"typedClassId"/);
assert.match(serializeBody, /"typedObjectHandle"/);
assert.match(serializeBody, /"__godottsxBackendTypedObjectRef"/);
assert.match(serializeBody, /"refCounted"/);
assert.match(serializeBody, /case\s+Variant::ARRAY:/);
assert.match(serializeBody, /case\s+Variant::DICTIONARY:/);
assert.match(serializeBody, /NativeGodotVariantCodec/);
assert.match(serializeBody, /\.encode_variant\s*\(\s*value\s*\)/);

const acquireHandleBody = extractFunctionBody(
  runtimeSource,
  "uint64_t GodotTSXRuntime::acquire_host_js_event_object_handle(",
);
assert.match(
  acquireHandleBody,
  /is_typed_object_ref_counted[\s\S]*backend_payload_handles\.insert/,
  "RefCounted event objects must retain a bound handle in backend_payload_handles until JS wrapper GC or session teardown",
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
  AABB,
  Area3D,
  Basis,
  CallableVariant,
  CharacterBody3D,
  Color,
  ColorPicker,
  GodotBehaviour,
  GodotJsBehaviourHost,
  InputEventAction,
  NavigationAgent3D,
  Node,
  Plane,
  Projection,
  Quaternion,
  Rect2,
  Resource,
  RidVariant,
  SignalVariant,
  Timer,
  Transform2D,
  Transform3D,
  Vector2,
  Vector3,
  Vector4,
  gdclass,
} = godotSdk;

assert.equal(typeof Timer.typedClassId, "number");
assert.equal(typeof Area3D.typedClassId, "number");
assert.equal(typeof CharacterBody3D.typedClassId, "number");
assert.equal(typeof Node.typedClassId, "number");
assert.equal(typeof NavigationAgent3D.typedClassId, "number");
assert.equal(typeof ColorPicker.typedClassId, "number");
assert.equal(typeof InputEventAction.typedClassId, "number");
assert.equal(typeof Resource.typedClassId, "number");

const connectedSignals = [];
const dispatchedNativeCalls = [];
const freedObjectHandles = [];
const liveHandles = new Set([
  0x100000001,
  0x100000002,
  0x100000003,
  0x100000004,
  0x100000005,
  0x100000009,
  0x200000011,
  0x200000012,
]);
const finalizerRegistrations = [];

class TrackingFinalizationRegistry {
  constructor(cleanupCallback) {
    this._cleanup = cleanupCallback;
  }
  register(target, heldValue, unregisterToken) {
    finalizerRegistrations.push({ registry: this, target, heldValue, unregisterToken });
  }
  unregister() {}
}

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
      godottsx_typed_abi_dispatch_v2(_runtimeId, reqPtr, _reqSize, resPtr) {
        const view = new DataView(memory.buffer);
        const op = view.getUint32(reqPtr + 12, true);
        const lo = view.getUint32(reqPtr + 24, true);
        const hi = view.getUint32(reqPtr + 28, true);
        const handle = hi * 0x100000000 + lo;
        if (op === 8) {
          const had = liveHandles.delete(handle);
          view.setUint32(resPtr, 0x3242534a, true);
          view.setUint32(resPtr + 4, 2, true);
          view.setInt32(resPtr + 8, 0, true);
          view.setUint32(resPtr + 16, 32, true);
          view.setUint32(resPtr + 28, 96, true);
          view.setUint32(resPtr + 32, 1, true);
          view.setFloat64(resPtr + 64, had ? 1 : 0, true);
          return 0;
        }
        if (handle !== 0 && !liveHandles.has(handle)) {
          view.setUint32(resPtr, 0x3242534a, true);
          view.setUint32(resPtr + 4, 2, true);
          view.setInt32(resPtr + 8, -13, true);
          view.setUint32(resPtr + 12, 2, true);
          view.setUint32(resPtr + 28, 32, true);
          return -13;
        }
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
      godottsx_web_fast_call_0(_runtimeId, _classId, _methodId, lo, hi, outPtr) {
        const handle = (hi >>> 0) * 0x100000000 + (lo >>> 0);
        if (!liveHandles.has(handle)) {
          return -13; // JSB_TYPED_ABI_OBJECT_DISPOSED
        }
        new DataView(memory.buffer).setFloat64(outPtr, 1, true);
        return 1; // BOOL true
      },
      godottsx_web_fast_free_object(_runtimeId, lo, hi) {
        const handle = (hi >>> 0) * 0x100000000 + (lo >>> 0);
        freedObjectHandles.push(handle);
        return liveHandles.delete(handle) ? 1 : 0;
      },
    },
  };
  const realBridge = typedAbiSdk.createTypedAbiBridge({ module });
  const origFreeObject = realBridge.freeObject.bind(realBridge);
  const origCallTypedMethod = realBridge.callTypedMethod.bind(realBridge);
  const origGetTypedProperty = realBridge.getTypedProperty.bind(realBridge);
  realBridge.connectTypedSignal = function connectTypedSignal(classId, objectHandle, signalId, callbackId) {
    connectedSignals.push({ classId, objectHandle, signalId, callbackId });
    return true;
  };
  realBridge.disconnectTypedSignal = function disconnectTypedSignal() {
    return true;
  };
  realBridge.callTypedMethod = function callTypedMethod(classId, objectHandle, methodId, args = []) {
    if (!liveHandles.has(Number(objectHandle))) {
      return origCallTypedMethod(classId, objectHandle, methodId, args);
    }
    dispatchedNativeCalls.push({ classId, objectHandle, methodId, args });
    if (args.length === 1 && args[0] === "mob") {
      return true;
    }
    if (classId === InputEventAction.typedClassId) {
      // Simulate getAction() and isPressed() on retained InputEventAction
      return args.length === 0 ? "jump_web_retained" : true;
    }
    if (classId === Resource.typedClassId) {
      return "res://retained_signal_resource.tres";
    }
    return null;
  };
  realBridge.callTypedMethod1 = function callTypedMethod1(classId, objectHandle, methodId, arg0) {
    return realBridge.callTypedMethod(classId, objectHandle, methodId, [arg0]);
  };
  realBridge.callBuiltinMethod = function callBuiltinMethod(builtinClassId, methodId, base, args = []) {
    dispatchedNativeCalls.push({ builtinClassId, methodId, base, args });
    if (base instanceof Color) {
      const toHex = (c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, "0");
      const rgb = `${toHex(base.r)}${toHex(base.g)}${toHex(base.b)}`;
      return args[0] === false ? rgb : `${rgb}${toHex(base.a)}`;
    }
    return null;
  };
  realBridge.getTypedProperty = function getTypedProperty(classId, objectHandle, propertyId) {
    if (!liveHandles.has(Number(objectHandle))) {
      return origGetTypedProperty(classId, objectHandle, propertyId);
    }
    dispatchedNativeCalls.push({ op: "getProperty", classId, objectHandle, propertyId });
    if (classId === InputEventAction.typedClassId) {
      return "jump_web_retained";
    }
    if (classId === Resource.typedClassId) {
      return "res://retained_signal_resource.tres";
    }
    return null;
  };
  realBridge.freeObject = function freeObject(objectHandle) {
    return origFreeObject(objectHandle);
  };
  return realBridge;
}

const mockBridge = createMockTypedBridge();
const typedApiForTargets = new godotSdk.GodotTypedApi(mockBridge);
let timeoutFireCount = 0;
const receivedBodies = [];
const receivedVelocities = [];
const receivedColors = [];
const receivedComplexBundles = [];
const retainedObservations = [];

class SignalProbeBehaviour extends GodotBehaviour {
  constructor(owner, context) {
    super(owner, context);
    this.savedInputEvent = null;
    this.savedSignalResource = null;
  }
  _ready() {
    const timerWrapper = typedApiForTargets.wrapObject(
      Timer,
      mockBridge.wrapTypedObject(Timer.typedClassId, 0x100000002),
    );
    const areaWrapper = typedApiForTargets.wrapObject(
      Area3D,
      mockBridge.wrapTypedObject(Area3D.typedClassId, 0x100000003),
    );
    const navWrapper = typedApiForTargets.wrapObject(
      NavigationAgent3D,
      mockBridge.wrapTypedObject(NavigationAgent3D.typedClassId, 0x100000004),
    );
    const pickerWrapper = typedApiForTargets.wrapObject(
      ColorPicker,
      mockBridge.wrapTypedObject(ColorPicker.typedClassId, 0x100000005),
    );
    this.listenSignal(timerWrapper, "timeout", (...extraArgs) => {
      timeoutFireCount += 1;
      if (extraArgs.length > 0) {
        receivedComplexBundles.push(extraArgs);
        if (extraArgs[0] && extraArgs[0].resource instanceof Resource) {
          this.savedSignalResource = extraArgs[0].resource;
        }
      }
    });
    this.listenSignal(areaWrapper, "body_entered", (body) => {
      receivedBodies.push(body);
    });
    this.listenSignal(navWrapper, "velocity_computed", (safeVelocity) => {
      receivedVelocities.push({
        raw: safeVelocity,
        isVec3: safeVelocity instanceof Vector3,
        len: safeVelocity.length(),
        norm: safeVelocity.normalized(),
      });
    });
    this.listenSignal(pickerWrapper, "color_changed", (color) => {
      receivedColors.push({
        raw: color,
        isColor: color instanceof Color,
        htmlNoAlpha: color.toHtml(false),
        scaled: color.scale(0.5),
      });
    });
  }
  _input(event) {
    this.savedInputEvent = event;
  }
  _process(_delta) {
    if (this.savedInputEvent) {
      retainedObservations.push({
        kind: "input",
        isInputEventAction: this.savedInputEvent instanceof InputEventAction,
        action: this.savedInputEvent.getAction(),
      });
    }
    if (this.savedSignalResource) {
      retainedObservations.push({
        kind: "resource",
        isResource: this.savedSignalResource instanceof Resource,
        path: this.savedSignalResource.getPath(),
      });
    }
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
  FinalizationRegistry: TrackingFinalizationRegistry,
  BigInt64Array,
  Float32Array,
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
assert.equal(connectedSignals.length, 4, `Expected 4 connected signals, got ${JSON.stringify(connectedSignals)}`);
const timeoutConn = connectedSignals.find((c) => c.classId === Timer.typedClassId);
const bodyEnteredConn = connectedSignals.find((c) => c.classId === Area3D.typedClassId);
const velocityConn = connectedSignals.find((c) => c.classId === NavigationAgent3D.typedClassId);
const colorConn = connectedSignals.find((c) => c.classId === ColorPicker.typedClassId);
assert.ok(timeoutConn && timeoutConn.callbackId, "Timer.timeout callbackId must be connected");
assert.ok(bodyEnteredConn && bodyEnteredConn.callbackId, "Area3D.body_entered callbackId must be connected");
assert.ok(velocityConn && velocityConn.callbackId, "NavigationAgent3D.velocity_computed callbackId must be connected");
assert.ok(colorConn && colorConn.callbackId, "ColorPicker.color_changed callbackId must be connected");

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

// Step D: Math/value type signal arguments (Vector3, Color, Rect2, Quaternion, Basis, Transform2D/3D, AABB, Plane, Projection, RID, Callable, Signal) + method invocation
sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 60,
    payload: {
      callbackId: velocityConn.callbackId,
      signalName: "velocity_computed",
      args: [{ __godotType: "Vector3", x: 3, y: 4, z: 0 }],
    },
  }),
);
assert.equal(receivedVelocities.length, 1, "NavigationAgent3D.velocity_computed must fire");
assert.equal(receivedVelocities[0].isVec3, true, "velocity_computed argument must hydrate to godotSdk.Vector3");
assert.equal(receivedVelocities[0].len, 5, "hydrated Vector3 must support .length() method call");
assert.equal(receivedVelocities[0].norm instanceof Vector3, true, "Vector3.normalized() must return a Vector3 instance");
assert.ok(Math.abs(receivedVelocities[0].norm.x - 0.6) < 1e-9 && Math.abs(receivedVelocities[0].norm.y - 0.8) < 1e-9);

sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 65,
    payload: {
      callbackId: colorConn.callbackId,
      signalName: "color_changed",
      args: [{ __godotType: "Color", r: 1, g: 0.5, b: 0, a: 1 }],
    },
  }),
);
assert.equal(receivedColors.length, 1, "ColorPicker.color_changed must fire");
assert.equal(receivedColors[0].isColor, true, "color_changed argument must hydrate to godotSdk.Color");
assert.equal(receivedColors[0].htmlNoAlpha, "ff8000", "hydrated Color must support .toHtml(false) builtin method call");
assert.equal(receivedColors[0].scaled instanceof Color, true, "hydrated Color must support .scale() method");

// Step E: JSON boundary values (NaN, +-Inf, > 2^53 Int64), composite math types, and RefCounted Resource in signal payload
const signalResourceHandle = 0x200000012;
const complexPayloadArg = {
  vec2: { __godotType: "Vector2", x: 6, y: 8 },
  vec4: { __godotType: "Vector4", x: 1, y: 2, z: 3, w: 4 },
  rect2: {
    __godotType: "Rect2",
    position: { __godotType: "Vector2", x: 10, y: 20 },
    size: { __godotType: "Vector2", x: 30, y: 40 },
  },
  quat: { __godotType: "Quaternion", x: 0, y: 0, z: 0, w: 1 },
  plane: {
    __godotType: "Plane",
    normal: { __godotType: "Vector3", x: 0, y: 1, z: 0 },
    d: 5,
  },
  aabb: {
    __godotType: "AABB",
    position: { __godotType: "Vector3", x: -1, y: -2, z: -3 },
    size: { __godotType: "Vector3", x: 2, y: 4, z: 6 },
  },
  basis: {
    __godotType: "Basis",
    x: { __godotType: "Vector3", x: 1, y: 0, z: 0 },
    y: { __godotType: "Vector3", x: 0, y: 1, z: 0 },
    z: { __godotType: "Vector3", x: 0, y: 0, z: 1 },
  },
  xform2d: {
    __godotType: "Transform2D",
    x: { __godotType: "Vector2", x: 1, y: 0 },
    y: { __godotType: "Vector2", x: 0, y: 1 },
    origin: { __godotType: "Vector2", x: 12, y: 34 },
  },
  xform3d: {
    __godotType: "Transform3D",
    basis: {
      __godotType: "Basis",
      x: { __godotType: "Vector3", x: 1, y: 0, z: 0 },
      y: { __godotType: "Vector3", x: 0, y: 1, z: 0 },
      z: { __godotType: "Vector3", x: 0, y: 0, z: 1 },
    },
    origin: { __godotType: "Vector3", x: 7, y: 8, z: 9 },
  },
  proj: {
    __godotType: "Projection",
    x: { __godotType: "Vector4", x: 1, y: 0, z: 0, w: 0 },
    y: { __godotType: "Vector4", x: 0, y: 1, z: 0, w: 0 },
    z: { __godotType: "Vector4", x: 0, y: 0, z: 1, w: 0 },
    w: { __godotType: "Vector4", x: 0, y: 0, z: 0, w: 1 },
  },
  rid: {
    __godotType: "RID",
    id: { __godotType: "Int64", value: "9007199254740995" },
    valid: true,
  },
  callable: {
    __godotType: "Callable",
    method: "_on_hit",
    target: serializedMobRef,
  },
  signalVal: {
    __godotType: "Signal",
    signalName: "body_entered",
    target: {
      __godottsxBackendTypedObjectRef: true,
      typedClassId: Area3D.typedClassId,
      typedObjectHandle: 0x100000003,
      typedObjectHandleLo: 3,
      typedObjectHandleHi: 1,
      dispatcherContract: "native-typed-binding",
    },
  },
  nanScalar: { __godotType: "NonFiniteFloat", value: "NaN" },
  posInf: { __godotType: "NonFiniteFloat", value: "Infinity" },
  negInf: { __godotType: "NonFiniteFloat", value: "-Infinity" },
  vec3NonFinite: {
    __godotType: "Vector3",
    x: { __godotType: "NonFiniteFloat", value: "NaN" },
    y: { __godotType: "NonFiniteFloat", value: "Infinity" },
    z: { __godotType: "NonFiniteFloat", value: "-Infinity" },
  },
  unsafePosI64: { __godotType: "Int64", value: "9007199254740993" },
  unsafeNegI64: { __godotType: "Int64", value: "-9007199254740993" },
  maxI64: { __godotType: "Int64", value: "9223372036854775807" },
  minI64: { __godotType: "Int64", value: "-9223372036854775808" },
  packedBytes: { __godotType: "PackedByteArray", elements: [1, 2, 255] },
  packedI64: {
    __godotType: "PackedInt64Array",
    elements: [42, { __godotType: "Int64", value: "9007199254740999" }],
  },
  packedVec3: {
    __godotType: "PackedVector3Array",
    elements: [{ __godotType: "Vector3", x: 1, y: 2, z: 3 }],
  },
  resource: {
    __godottsxBackendTypedObjectRef: true,
    typedClassId: Resource.typedClassId,
    typedObjectHandle: signalResourceHandle,
    typedObjectHandleLo: signalResourceHandle & 0xffffffff,
    typedObjectHandleHi: Math.floor(signalResourceHandle / 0x100000000),
    refCounted: true,
    dispatcherContract: "native-typed-binding",
  },
};

sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.signal",
    timestamp: 70,
    payload: {
      callbackId: timeoutConn.callbackId,
      signalName: "timeout",
      args: [complexPayloadArg],
    },
  }),
);

assert.equal(receivedComplexBundles.length, 1);
const hydratedBundle = receivedComplexBundles[0][0];
assert.equal(hydratedBundle.vec2 instanceof Vector2, true);
assert.equal(hydratedBundle.vec2.length(), 10);
assert.equal(hydratedBundle.vec4 instanceof Vector4, true);
assert.equal(hydratedBundle.rect2 instanceof Rect2, true);
assert.equal(hydratedBundle.rect2.position instanceof Vector2, true);
assert.equal(hydratedBundle.quat instanceof Quaternion, true);
assert.equal(hydratedBundle.quat.mul(hydratedBundle.quat) instanceof Quaternion, true);
assert.equal(hydratedBundle.plane instanceof Plane, true);
assert.equal(hydratedBundle.plane.normal instanceof Vector3, true);
assert.equal(hydratedBundle.aabb instanceof AABB, true);
assert.equal(hydratedBundle.basis instanceof Basis, true);
assert.equal(hydratedBundle.xform2d instanceof Transform2D, true);
assert.equal(hydratedBundle.xform3d instanceof Transform3D, true);
assert.equal(hydratedBundle.xform3d.basis instanceof Basis, true);
assert.equal(hydratedBundle.xform3d.origin instanceof Vector3, true);
assert.equal(hydratedBundle.proj instanceof Projection, true);
assert.equal(hydratedBundle.rid instanceof RidVariant, true);
assert.equal(hydratedBundle.rid.id, 9007199254740995n);
assert.equal(hydratedBundle.callable instanceof CallableVariant, true);
assert.equal(hydratedBundle.callable.target instanceof CharacterBody3D, true);
assert.equal(hydratedBundle.signalVal instanceof SignalVariant, true);
assert.equal(hydratedBundle.signalVal.target instanceof Area3D, true);
assert.equal(Number.isNaN(hydratedBundle.nanScalar), true);
assert.equal(hydratedBundle.posInf, Infinity);
assert.equal(hydratedBundle.negInf, -Infinity);
assert.equal(hydratedBundle.vec3NonFinite instanceof Vector3, true);
assert.equal(Number.isNaN(hydratedBundle.vec3NonFinite.x), true);
assert.equal(hydratedBundle.vec3NonFinite.y, Infinity);
assert.equal(hydratedBundle.vec3NonFinite.z, -Infinity);
assert.equal(hydratedBundle.unsafePosI64, 9007199254740993n);
assert.equal(hydratedBundle.unsafeNegI64, -9007199254740993n);
assert.equal(hydratedBundle.maxI64, 9223372036854775807n);
assert.equal(hydratedBundle.minI64, -9223372036854775808n);
assert.equal(hydratedBundle.packedBytes instanceof Uint8Array, true);
assert.deepEqual(Array.from(hydratedBundle.packedBytes), [1, 2, 255]);
assert.equal(hydratedBundle.packedI64 instanceof BigInt64Array, true);
assert.equal(hydratedBundle.packedI64[1], 9007199254740999n);
assert.equal(hydratedBundle.packedVec3[0] instanceof Vector3, true);

// Step F: RefCounted InputEvent stored in _input and read in subsequent _process, then released via FinalizationRegistry -> post-release access throws JSB_OBJECT_DISPOSED
const inputEventHandle = 0x200000011;
const serializedInputEventRef = {
  __godottsxBackendTypedObjectRef: true,
  typedClassId: InputEventAction.typedClassId,
  typedObjectHandle: inputEventHandle,
  typedObjectHandleLo: inputEventHandle & 0xffffffff,
  typedObjectHandleHi: Math.floor(inputEventHandle / 0x100000000),
  refCounted: true,
  dispatcherContract: "native-typed-binding",
};

sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.behaviour.input",
    timestamp: 80,
    payload: {
      handle: "SignalProbeBehaviour_101",
      methodId: 4,
      event: serializedInputEventRef,
      args: [serializedInputEventRef],
    },
  }),
);
assert.equal(
  freedObjectHandles.includes(inputEventHandle),
  false,
  "RefCounted InputEvent handle must NOT be released immediately on _input return when FinalizationRegistry is present",
);
assert.equal(
  freedObjectHandles.includes(signalResourceHandle),
  false,
  "RefCounted Resource handle must NOT be released immediately on signal callback return",
);

// Run _process in subsequent frame and confirm both retained RefCounted wrappers are still live and usable
sandbox.__godottsxReceiveGodotEvent(
  JSON.stringify({
    type: "godot.behaviour.update",
    timestamp: 96,
    payload: {
      handle: "SignalProbeBehaviour_101",
      methodId: 2,
      delta: 0.016,
      args: [0.016],
    },
  }),
);

assert.deepEqual(
  runtimeLogs.filter((e) => e.level === "error"),
  [],
  `Unexpected errors during retained RefCounted _process: ${JSON.stringify(runtimeLogs.filter((e) => e.level === "error"))}`,
);
assert.equal(
  retainedObservations.some((o) => o.kind === "input" && o.isInputEventAction && o.action === "jump_web_retained"),
  true,
  "InputEventAction stored in _input must remain valid and callable in subsequent _process frames",
);
assert.equal(
  retainedObservations.some((o) => o.kind === "resource" && o.isResource && o.path === "res://retained_signal_resource.tres"),
  true,
  "Resource stored in signal callback must remain valid and callable in subsequent _process frames",
);

// Verify FinalizationRegistry registered both RefCounted handles (and NOT non-RefCounted mobObjectHandle)
const registeredHandles = finalizerRegistrations
  .filter((r) => r.heldValue && typeof r.heldValue === "object" && "handle" in r.heldValue)
  .map((r) => r.heldValue.handle);
assert.equal(registeredHandles.includes(inputEventHandle), true, "InputEvent RefCounted handle must be registered in FinalizationRegistry");
assert.equal(registeredHandles.includes(signalResourceHandle), true, "Resource RefCounted handle must be registered in FinalizationRegistry");
assert.equal(registeredHandles.includes(mobObjectHandle), false, "Non-RefCounted CharacterBody3D handle must NOT be registered for GC disposal");

// Simulate GC finalizer firing for inputEventHandle -> frees C++ handle, and subsequent access throws clear JSB_OBJECT_DISPOSED error
const inputFinalizerEntry = finalizerRegistrations.find(
  (r) => r.heldValue && typeof r.heldValue === "object" && r.heldValue.handle === inputEventHandle,
);
assert.ok(inputFinalizerEntry, "Missing FinalizationRegistry entry for inputEventHandle");
const staleInputWrapper = typedApiForTargets.wrapObject(
  InputEventAction,
  mockBridge.wrapTypedObject(InputEventAction.typedClassId, inputEventHandle),
);
inputFinalizerEntry.registry._cleanup(inputFinalizerEntry.heldValue);
assert.equal(freedObjectHandles.includes(inputEventHandle), true, "FinalizationRegistry cleanup must invoke bridge.freeObject(inputEventHandle)");
assert.throws(
  () => staleInputWrapper.isPressed(),
  /JSB_OBJECT_DISPOSED/,
  "Accessing an already-released Web object handle via fast ABI path must throw a clear JSB_OBJECT_DISPOSED error",
);
assert.throws(
  () => mockBridge.callTypedMethodOutcome(InputEventAction.typedClassId, inputEventHandle, 1, []),
  /JSB_OBJECT_DISPOSED/,
  "Accessing an already-released Web object handle via dispatch_v2 path must throw a clear JSB_OBJECT_DISPOSED error",
);

// Step G: Dropped-event RefCounted handle cleanup across godottsx-minigame-compat.js, boot-h5.js, and MiniGame packagers
{
  const makeRefPayload = (handle, refCounted = true) => ({
    __godottsxBackendTypedObjectRef: true,
    typedClassId: InputEventAction.typedClassId,
    typedObjectHandle: handle,
    typedObjectHandleLo: handle & 0xffffffff,
    typedObjectHandleHi: Math.floor(handle / 0x100000000),
    ...(refCounted ? { refCounted: true } : {}),
    dispatcherContract: "native-typed-binding",
  });

  // G1-G3: godottsx-minigame-compat.js dropped paths (!host, unsupported type, >128 queue eviction before bridge resolves)
  const droppedFreed = [];
  const dropBridge = {
    runtimeId: 91,
    freeObject(h) {
      droppedFreed.push(h);
    },
    wrapTypedObject(classId, handle) {
      return { classId, handle };
    },
  };
  let bridgeAvailable = true;
  let entryReturnsNullHost = true;
  const dropSandbox = {
    console,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    BigInt,
    Error,
    TypeError,
    FinalizationRegistry: TrackingFinalizationRegistry,
    __godottsxRecordRuntimeLog() {},
    __godottsxLoadPuertsMiniGameModule(specifier) {
      if (specifier === "entry" && entryReturnsNullHost) {
        return { createGodotJsBehaviourHost: () => null };
      }
      return null;
    },
  };
  dropSandbox.globalThis = dropSandbox;
  dropSandbox.self = dropSandbox;
  vm.createContext(dropSandbox);
  vm.runInContext(compatSource, dropSandbox, { filename: "godottsx-minigame-compat.js" });

  // G3 (cold start before bridge resolves): >128 queue eviction while bridge is null, then drained once bridge becomes available
  bridgeAvailable = false;
  for (let i = 0; i < 130; i += 1) {
    const payload = i < 2 ? { evictedRef: makeRefPayload(0x300000010 + i, true) } : { tick: i };
    dropSandbox.__godottsxForwardMiniGameGodotEvent(
      { type: "godot.signal", payload },
      () => (bridgeAvailable ? dropBridge : null),
    );
  }
  assert.deepEqual(droppedFreed, [], "Evicted handles must wait safely while bridge is still null");
  bridgeAvailable = true;
  dropSandbox.__godottsxForwardMiniGameGodotEvent(
    { type: "godot.signal", payload: { afterBridge: makeRefPayload(0x300000020, true) } },
    () => dropBridge,
  );
  assert.equal(droppedFreed.includes(0x300000010), true, "Evicted event 0 refCounted handle must be freed once bridge resolves");
  assert.equal(droppedFreed.includes(0x300000011), true, "Evicted event 1 refCounted handle must be freed once bridge resolves");
  assert.equal(droppedFreed.includes(0x300000020), true, "!host flushed event refCounted handle must also be freed");

  // G1a: !host in dispatchSingleGodotEvent (dedupes duplicate handle, frees nested RefCounted, skips non-RefCounted)
  droppedFreed.length = 0;
  dropSandbox.__godottsxForwardMiniGameGodotEvent(
    {
      type: "godot.behaviour.input",
      payload: {
        event: makeRefPayload(0x300000001, true),
        args: [makeRefPayload(0x300000001, true), { nested: [makeRefPayload(0x300000002, true)] }],
        nonRef: makeRefPayload(0x300000099, false),
      },
    },
    () => (bridgeAvailable ? dropBridge : null),
  );
  assert.deepEqual(
    droppedFreed,
    [0x300000001, 0x300000002],
    "dispatchSingleGodotEvent (!host) must release distinct refCounted handles once and skip non-RefCounted handles",
  );

  // G1b: ensureMiniGameBehaviourHost throws when entry module is not yet loaded -> still releases RefCounted handles
  droppedFreed.length = 0;
  entryReturnsNullHost = false;
  dropSandbox.__godottsxForwardMiniGameGodotEvent(
    {
      type: "godot.signal",
      payload: {
        args: [makeRefPayload(0x300000005, true)],
      },
    },
    () => dropBridge,
  );
  assert.deepEqual(
    droppedFreed,
    [0x300000005],
    "dispatchSingleGodotEvent pre-hydration host initialization throw must also release refCounted handles",
  );
  entryReturnsNullHost = true;

  // G2: Unsupported event type in forwardMiniGameGodotEvent
  droppedFreed.length = 0;
  dropSandbox.__godottsxForwardMiniGameGodotEvent(
    {
      type: "godot.unsupported_custom_event",
      payload: {
        item: makeRefPayload(0x300000003, true),
      },
    },
    () => dropBridge,
  );
  assert.deepEqual(
    droppedFreed,
    [0x300000003],
    "forwardMiniGameGodotEvent unsupported eventType must release refCounted handles",
  );

  // G4: boot-h5.js __godottsxReceiveGodotEvent when __godottsxForwardMiniGameGodotEvent is absent
  const bootH5Source = readRepoText("tools/package-web-h5/runtime-templates/boot-h5.js");
  const bootFreed = [];
  const createdBridges = [];
  let bootModuleReady = false;
  let scheduledBootRetry = null;
  const fakeWasmMem = new WebAssembly.Memory({ initial: 1 });
  const fakeSideExports = {
    memory: fakeWasmMem,
    godottsx_typed_abi_runtime_id: () => 88,
    godottsx_typed_abi_alloc: () => 64,
    godottsx_typed_abi_free: () => {},
  };
  const makeFakeEl = () => ({
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {},
    setAttribute() {},
    appendChild() {},
    textContent: "",
  });
  function FakeEngine() {
    this.module = null;
  }
  FakeEngine.prototype.startGame = () => new Promise(() => {});

  const bootSandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    Set,
    Map,
    BigInt,
    Uint8Array,
    ArrayBuffer,
    WebAssembly,
    Promise,
    Error,
    Date,
    performance: { now: () => 0 },
    navigator: { userAgent: "test" },
    location: { search: "", href: "http://localhost/" },
    URLSearchParams,
    fetch: () => new Promise(() => {}),
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    setTimeout(fn) {
      scheduledBootRetry = fn;
      return 1;
    },
    clearTimeout() {},
    addEventListener() {},
    removeEventListener() {},
    document: {
      getElementById: () => makeFakeEl(),
      querySelector: () => makeFakeEl(),
      createElement: () => makeFakeEl(),
      addEventListener() {},
      body: makeFakeEl(),
    },
    __GODOTTSX_H5_CONFIG__: { title: "DropTest", compression: "raw", staticSingleWasm: true },
    __minigameRequire(id) {
      if (id === "mini-game-host/shared-sdk/godot-typed-abi.js") {
        return {
          createTypedAbiBridge() {
            const b = {
              runtimeId: 88,
              freeObject(h) {
                bootFreed.push(h);
              },
            };
            createdBridges.push(b);
            return b;
          },
        };
      }
      return {};
    },
    Engine: FakeEngine,
  };
  bootSandbox.window = bootSandbox;
  bootSandbox.globalThis = bootSandbox;
  bootSandbox.self = bootSandbox;
  vm.createContext(bootSandbox);
  vm.runInContext(bootH5Source, bootSandbox, { filename: "boot-h5.js" });
  assert.equal(typeof bootSandbox.__godottsxReceiveGodotEvent, "function");
  assert.equal(typeof bootSandbox.__godottsxForwardMiniGameGodotEvent, "undefined");

  // Early dropped event before __engine.module is populated -> queued, then freed on retry once module is ready
  bootSandbox.__godottsxReceiveGodotEvent(
    JSON.stringify({
      type: "godot.signal",
      payload: {
        args: [makeRefPayload(0x400000001, true)],
        nonRef: makeRefPayload(0x400000098, false),
      },
    }),
  );
  assert.deepEqual(bootFreed, [], "Before WASM module exports exist, boot-h5 must queue dropped RefCounted handles");
  bootModuleReady = true;
  bootSandbox.__engine.module = {
    wasmMemory: fakeWasmMem,
    HEAPU8: new Uint8Array(fakeWasmMem.buffer),
    wasmExports: bootModuleReady ? fakeSideExports : null,
  };
  if (typeof scheduledBootRetry === "function") {
    scheduledBootRetry();
  }
  assert.deepEqual(bootFreed, [0x400000001], "Queued dropped RefCounted handle in boot-h5 must be freed once bridge resolves");

  // Immediate dropped event when __engine.module is already ready (deduped across duplicate payload refs)
  bootFreed.length = 0;
  bootSandbox.__godottsxReceiveGodotEvent(
    JSON.stringify({
      type: "godot.behaviour.input",
      payload: {
        event: makeRefPayload(0x400000002, true),
        args: [makeRefPayload(0x400000002, true)],
        nonRef: makeRefPayload(0x400000099, false),
      },
    }),
  );
  assert.deepEqual(
    bootFreed,
    [0x400000002],
    "boot-h5 missing-forwarder path must immediately free distinct refCounted handles and ignore non-RefCounted handles",
  );

  // Verify MiniGame packager boot templates also release dropped RefCounted handles when forwarder is absent
  for (const rel of [
    "tools/package-domestic-minigame/package-domestic-minigame-core.cjs",
    "tools/package-douyin-minigame/package-douyin-minigame.cjs",
    "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  ]) {
    const src = readRepoText(rel);
    assert.match(src, /releaseDroppedGodotEventRefHandles\s*\(\s*normalized\s*\)/, `${rel} must release dropped RefCounted handles`);
  }
}

console.log("Web host-JS signal dispatch, math/value hydration & RefCounted lifetime regression passed.");
