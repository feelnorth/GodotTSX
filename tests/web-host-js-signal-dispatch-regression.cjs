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
const recordSignalEntryBody = extractFunctionBody(runtimeSource, "void GodotTSXRuntime::record_api_signal(");
assert.match(
  recordSignalEntryBody,
  /record_api_signal_internal\s*\(\s*callback_id\s*,\s*signal_name\s*,\s*args\s*,\s*false\s*\)/,
  "record_api_signal must delegate to record_api_signal_internal(..., false)",
);
const recordSignalBody = extractFunctionBody(runtimeSource, "void GodotTSXRuntime::record_api_signal_internal(");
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
  __godottsxLoadMiniGameModule(specifier) {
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
    __godottsxLoadMiniGameModule(specifier) {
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
    assert.match(src, /__godottsxReceiveGodotEventUtf8/, `${rel} must expose __godottsxReceiveGodotEventUtf8 for EM_JS direct bridge`);
    assert.match(src, /__godottsxDefaultEventReceiver\s*=\s*true/, `${rel} must mark default event receiver for binary signal fast path`);
  }
}

// Step H: §3.4 Synchronous binary signal dispatch, re-entrancy, emitter free, disconnect, all Variant types, and all RefCounted drop paths
{
  const {
    NodePathVariant,
    Rect2i,
    Vector2i,
    Vector3i,
    Vector4i,
  } = godotSdk;

  // H1: Verify C++ §3.3 Steps 1-5 contracts
  const codecSource = readRepoText("native/godottsx_runtime/core/native_godot_variant_codec.cpp");
  const webDirectSource = readRepoText("native/godottsx_runtime/web/web_direct_lifecycle.cpp");
  const emitEventBody = extractFunctionBody(runtimeSource, "bool GodotTSXRuntime::emit_web_ts_lifecycle_event(");
  assert.match(recordSignalBody, /should_record_host_js_signal_history\s*\(\s*\)/, "Step 1: host JS signal history must be gated by should_record_host_js_signal_history()");
  assert.match(recordSignalBody, /try_emit_host_js_signal_binary\s*\(/, "Step 5: record_api_signal must attempt synchronous binary signal dispatch");
  assert.match(runtimeSource, /resolve_cached_web_event_receiver_root\s*\(/, "Step 2: receiver root must be cached");
  assert.match(runtimeSource, /invalidate_web_event_receiver_cache\s*\(/, "Step 2: cached receiver root must support invalidation");
  assert.doesNotMatch(emitEventBody, /payload\.duplicate\s*\(\s*true\s*\)/, "Step 3: emit_web_ts_lifecycle_event must not deep-copy payload");
  assert.match(emitEventBody, /godottsx_web_emit_event_utf8\s*\(/, "Step 4: emit_web_ts_lifecycle_event must route through EM_JS UTF-8 direct bridge");
  assert.match(codecSource, /NativeGodotVariantCodec::append_binary_variant\s*\(/, "Step 5: NativeGodotVariantCodec must own binary argument encoding");
  assert.match(webDirectSource, /godottsx_em_emit_signal_bin/, "Step 5: web_direct_lifecycle.cpp must expose EM_JS binary signal bridge");
  const tryBinBody = extractFunctionBody(runtimeSource, "int32_t GodotTSXRuntime::try_emit_host_js_signal_binary(");
  assert.match(tryBinBody, /HostJsSignalBinFrameGuard/, "Step 5: binary arena must use RAII stack-framed cursor for safe re-entrancy");
  assert.match(tryBinBody, /if\s*\(\s*rc\s*==\s*0\s*\)\s*\{\s*release_transient_host_js_event_handles\s*\(/, "Step 5: declining binary dispatch must release transient RefCounted handles before JSON fallback");

  // Binary wire encoder matching NativeGodotVariantCodec::append_binary_variant (magic 0x4E494247, v1)
  class SignalBinWriter {
    constructor(arena, startOffset = 0) {
      this.arena = arena;
      this.start = startOffset;
      this.pos = startOffset;
      this.dv = new DataView(arena.buffer, arena.byteOffset, arena.byteLength);
    }
    u8(v) { this.arena[this.pos++] = v & 0xff; }
    u16(v) { this.dv.setUint16(this.pos, v, true); this.pos += 2; }
    u32(v) { this.dv.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
    i32(v) { this.dv.setInt32(this.pos, v | 0, true); this.pos += 4; }
    i64(v) {
      const bi = BigInt(v);
      const lo = Number(bi & 0xffffffffn);
      const hi = Number((bi >> 32n) & 0xffffffffn);
      this.dv.setUint32(this.pos, lo >>> 0, true);
      this.dv.setUint32(this.pos + 4, hi >>> 0, true);
      this.pos += 8;
    }
    f32(v) { this.dv.setFloat32(this.pos, v, true); this.pos += 4; }
    f64(v) { this.dv.setFloat64(this.pos, v, true); this.pos += 8; }
    str(s) {
      const bytes = Buffer.from(String(s), "utf8");
      this.u32(bytes.length);
      this.arena.set(bytes, this.pos);
      this.pos += bytes.length;
    }
    header(callbackId, signalName, argCount, flags = 0) {
      this.u32(0x4e494247);
      this.u8(1);
      this.u8(flags);
      this.u16(argCount);
      this.str(callbackId);
      this.str(signalName);
    }
    valNil() { this.u8(0); }
    valBool(b) { this.u8(1); this.u8(b ? 1 : 0); }
    valInt64(v) { this.u8(2); this.i64(v); }
    valFloat64(v) { this.u8(3); this.f64(v); }
    valString(s) { this.u8(4); this.str(s); }
    valObject(classId, handle, refCounted = false) {
      this.u8(5);
      this.u32(classId);
      const bi = BigInt(handle);
      this.u32(Number(bi & 0xffffffffn));
      this.u32(Number((bi >> 32n) & 0xffffffffn));
      this.u8(refCounted ? 1 : 0);
    }
    valVec2(x, y) { this.u8(6); this.f64(x); this.f64(y); }
    valVec2i(x, y) { this.u8(7); this.i32(x); this.i32(y); }
    valVec3(x, y, z) { this.u8(8); this.f64(x); this.f64(y); this.f64(z); }
    valVec3i(x, y, z) { this.u8(9); this.i32(x); this.i32(y); this.i32(z); }
    valVec4(x, y, z, w) { this.u8(10); this.f64(x); this.f64(y); this.f64(z); this.f64(w); }
    valVec4i(x, y, z, w) { this.u8(11); this.i32(x); this.i32(y); this.i32(z); this.i32(w); }
    valRect2(px, py, sx, sy) { this.u8(12); this.f64(px); this.f64(py); this.f64(sx); this.f64(sy); }
    valRect2i(px, py, sx, sy) { this.u8(13); this.i32(px); this.i32(py); this.i32(sx); this.i32(sy); }
    valColor(r, g, b, a) { this.u8(14); this.f64(r); this.f64(g); this.f64(b); this.f64(a); }
    valQuat(x, y, z, w) { this.u8(15); this.f64(x); this.f64(y); this.f64(z); this.f64(w); }
    valAabb(px, py, pz, sx, sy, sz) { this.u8(16); this.f64(px); this.f64(py); this.f64(pz); this.f64(sx); this.f64(sy); this.f64(sz); }
    valPlane(nx, ny, nz, d) { this.u8(17); this.f64(nx); this.f64(ny); this.f64(nz); this.f64(d); }
    valBasis(c0, c1, c2) { this.u8(18); for (const c of [c0, c1, c2]) { this.f64(c[0]); this.f64(c[1]); this.f64(c[2]); } }
    valTransform2D(x, y, o) { this.u8(19); for (const v of [x, y, o]) { this.f64(v[0]); this.f64(v[1]); } }
    valTransform3D(c0, c1, c2, o) { this.u8(20); for (const c of [c0, c1, c2, o]) { this.f64(c[0]); this.f64(c[1]); this.f64(c[2]); } }
    valProjection(x, y, z, w) { this.u8(21); for (const v of [x, y, z, w]) { this.f64(v[0]); this.f64(v[1]); this.f64(v[2]); this.f64(v[3]); } }
    valRid(id, valid) { this.u8(22); this.i64(id); this.u8(valid ? 1 : 0); }
    valCallable(writeTarget, method) {
      this.u8(23);
      if (writeTarget) { this.u8(1); writeTarget(this); } else { this.u8(0); }
      this.str(method);
    }
    valSignal(writeTarget, sigName) {
      this.u8(24);
      if (writeTarget) { this.u8(1); writeTarget(this); } else { this.u8(0); }
      this.str(sigName);
    }
    valArray(writers) { this.u8(25); this.u32(writers.length); for (const fn of writers) fn(this); }
    valDict(entries) { this.u8(26); this.u32(entries.length); for (const [k, fn] of entries) { this.str(k); fn(this); } }
    valPackedBytes(arr) { this.u8(27); this.u32(arr.length); this.arena.set(arr, this.pos); this.pos += arr.length; }
    valPackedI32(arr) { this.u8(28); this.u32(arr.length); for (const v of arr) this.i32(v); }
    valPackedI64(arr) { this.u8(29); this.u32(arr.length); for (const v of arr) this.i64(v); }
    valPackedF32(arr) { this.u8(30); this.u32(arr.length); for (const v of arr) this.f32(v); }
    valPackedF64(arr) { this.u8(31); this.u32(arr.length); for (const v of arr) this.f64(v); }
    valPackedStr(arr) { this.u8(32); this.u32(arr.length); for (const s of arr) this.str(s); }
    valPackedVec2(arr) { this.u8(33); this.u32(arr.length); for (const v of arr) { this.f64(v[0]); this.f64(v[1]); } }
    valPackedVec3(arr) { this.u8(34); this.u32(arr.length); for (const v of arr) { this.f64(v[0]); this.f64(v[1]); this.f64(v[2]); } }
    valPackedColor(arr) { this.u8(35); this.u32(arr.length); for (const v of arr) { this.f64(v[0]); this.f64(v[1]); this.f64(v[2]); this.f64(v[3]); } }
    valPackedVec4(arr) { this.u8(36); this.u32(arr.length); for (const v of arr) { this.f64(v[0]); this.f64(v[1]); this.f64(v[2]); this.f64(v[3]); } }
    valJsonFallback(obj) { this.u8(37); this.str(JSON.stringify(obj)); }
    get length() { return this.pos - this.start; }
  }

  // Mark default receiver in main sandbox so binary signal fast path activates
  const origMainRecv = sandbox.__godottsxReceiveGodotEvent;
  origMainRecv.__godottsxDefaultEventReceiver = true;
  assert.equal(sandbox.__godottsxCanReceiveGodotSignalBin(), 1, "Binary signal receiver must be active when default receiver and host are ready");

  // Reusable stack-framed arena mirroring C++ HostJsSignalBinArena
  const sharedArena = new Uint8Array(65536);
  let arenaCursor = 0;
  function emitBinSync(callbackId, signalName, argCount, writeArgs, flags = 0) {
    const saved = arenaCursor;
    const w = new SignalBinWriter(sharedArena, saved);
    w.header(callbackId, signalName, argCount, flags);
    if (writeArgs) writeArgs(w);
    arenaCursor = w.pos;
    try {
      return sandbox.__godottsxReceiveGodotSignalBin(sharedArena, saved, w.length);
    } finally {
      arenaCursor = saved;
    }
  }

  // H2: Synchronous execution order & 3-level nested re-entrant emit on shared reusable arena
  {
    const orderTrace = [];
    const emitterA = typedApiForTargets.wrapObject(Area3D, mockBridge.wrapTypedObject(Area3D.typedClassId, 0x100000002));
    let cbIdA = "";
    let cbIdB = "";
    let cbIdC = "";
    emitterA.connectBodyEntered((tag) => {
      orderTrace.push(`enter:A:${tag}`);
      const rcB = emitBinSync(cbIdB, "body_entered", 1, (w) => w.valString("inner-B"));
      assert.equal(rcB, 1);
      orderTrace.push(`exit:A:${tag}`);
    });
    cbIdA = connectedSignals[connectedSignals.length - 1].callbackId;
    emitterA.connectBodyEntered((tag) => {
      orderTrace.push(`enter:B:${tag}`);
      const rcC = emitBinSync(cbIdC, "body_entered", 1, (w) => w.valString("innermost-C"));
      assert.equal(rcC, 1);
      orderTrace.push(`exit:B:${tag}`);
    });
    cbIdB = connectedSignals[connectedSignals.length - 1].callbackId;
    emitterA.connectBodyEntered((tag) => {
      orderTrace.push(`enter:C:${tag}`);
      orderTrace.push(`exit:C:${tag}`);
    });
    cbIdC = connectedSignals[connectedSignals.length - 1].callbackId;

    orderTrace.push("before-emit");
    const rcA = emitBinSync(cbIdA, "body_entered", 1, (w) => w.valString("outer-A"));
    orderTrace.push("after-emit");
    assert.equal(rcA, 1);
    assert.equal(arenaCursor, 0, "Stack-framed arena cursor must unwind to 0 after nested re-entrant emits");
    assert.deepEqual(
      orderTrace,
      [
        "before-emit",
        "enter:A:outer-A",
        "enter:B:inner-B",
        "enter:C:innermost-C",
        "exit:C:innermost-C",
        "exit:B:inner-B",
        "exit:A:outer-A",
        "after-emit",
      ],
      "Binary signal dispatch must execute synchronously inside emit and support nested re-entrant emits with exact order",
    );
  }

  // H3: Freeing emitter inside signal handler
  {
    const freeableHandle = 0x500000001;
    liveHandles.add(freeableHandle);
    const freeableEmitter = typedApiForTargets.wrapObject(
      Area3D,
      mockBridge.wrapTypedObject(Area3D.typedClassId, freeableHandle),
    );
    let handlerRan = 0;
    freeableEmitter.connectBodyEntered(() => {
      handlerRan += 1;
      mockBridge.freeObject(freeableHandle);
    });
    const freeCbId = connectedSignals[connectedSignals.length - 1].callbackId;
    const rc = emitBinSync(freeCbId, "body_entered", 0);
    assert.equal(rc, 1);
    assert.equal(handlerRan, 1, "Handler freeing emitter must run cleanly");
    assert.equal(freedObjectHandles.includes(freeableHandle), true, "Emitter handle must be freed when freed inside handler");
    assert.throws(
      () => mockBridge.callTypedMethodOutcome(Area3D.typedClassId, freeableHandle, 1, []),
      /JSB_OBJECT_DISPOSED/,
      "Accessing emitter after freeing it inside signal handler must throw JSB_OBJECT_DISPOSED",
    );
  }

  // H4: Disconnecting signal inside signal handler
  {
    const discEmitter = typedApiForTargets.wrapObject(
      Area3D,
      mockBridge.wrapTypedObject(Area3D.typedClassId, 0x100000002),
    );
    let fireCount = 0;
    const onDiscHit = () => {
      fireCount += 1;
      if (typeof discEmitter.disconnectBodyEntered === "function") {
        discEmitter.disconnectBodyEntered(onDiscHit);
      } else {
        godotSdk.unregisterTypedSignalCallback(discCbId);
      }
    };
    discEmitter.connectBodyEntered(onDiscHit);
    const discCbId = connectedSignals[connectedSignals.length - 1].callbackId;
    assert.equal(emitBinSync(discCbId, "body_entered", 0), 1);
    assert.equal(fireCount, 1, "First emission before disconnect must invoke handler once");
    assert.equal(emitBinSync(discCbId, "body_entered", 0), 1);
    assert.equal(fireCount, 1, "Second emission after disconnecting inside handler must NOT invoke handler again");
  }

  // H5: Round-trip binary hydration of EVERY supported NativeGodotVariantCodec argument type (tags 0..37)
  {
    const allTypesEmitter = typedApiForTargets.wrapObject(
      Area3D,
      mockBridge.wrapTypedObject(Area3D.typedClassId, 0x100000002),
    );
    const binRefHandle = 0x500000021;
    liveHandles.add(binRefHandle);
    let capturedArgs = null;
    allTypesEmitter.connectBodyEntered((...args) => {
      capturedArgs = args;
    });
    const allCbId = connectedSignals[connectedSignals.length - 1].callbackId;
    const rc = emitBinSync(
      allCbId,
      "body_entered",
      41,
      (w) => {
        w.valNil(); // 0
        w.valBool(true); // 1
        w.valBool(false); // 2
        w.valInt64(42); // 3
        w.valInt64(-12345); // 4
        w.valInt64(9007199254740993n); // 5 (> 2^53)
        w.valInt64(-9007199254740993n); // 6 (< -2^53)
        w.valFloat64(3.1415926535); // 7
        w.valFloat64(NaN); // 8
        w.valFloat64(Infinity); // 9
        w.valFloat64(-Infinity); // 10
        w.valString("ascii_signal_str"); // 11
        w.valString("中文🚀信号"); // 12
        w.valObject(CharacterBody3D.typedClassId, 0x100000003, false); // 13 non-RefCounted
        w.valObject(Resource.typedClassId, binRefHandle, true); // 14 RefCounted
        w.valVec2(1.5, -2.5); // 15
        w.valVec2i(7, -8); // 16
        w.valVec3(1, 2, 3); // 17
        w.valVec3i(-1, -2, -3); // 18
        w.valVec4(1, 2, 3, 4); // 19
        w.valVec4i(4, 5, 6, 7); // 20
        w.valRect2(10, 20, 30, 40); // 21
        w.valRect2i(1, 2, 3, 4); // 22
        w.valColor(0.25, 0.5, 0.75, 1.0); // 23
        w.valQuat(0, 0, 0.707, 0.707); // 24
        w.valAabb(1, 2, 3, 4, 5, 6); // 25
        w.valPlane(0, 1, 0, 5.5); // 26
        w.valBasis([1, 0, 0], [0, 1, 0], [0, 0, 1]); // 27
        w.valTransform2D([1, 0], [0, 1], [9, 8]); // 28
        w.valTransform3D([1, 0, 0], [0, 1, 0], [0, 0, 1], [7, 8, 9]); // 29
        w.valProjection([1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]); // 30
        w.valRid(0x123456789abcn, true); // 31
        w.valCallable((cw) => cw.valObject(CharacterBody3D.typedClassId, 0x100000003, false), "on_hit"); // 32
        w.valSignal((sw) => sw.valObject(CharacterBody3D.typedClassId, 0x100000003, false), "died"); // 33
        w.valArray([(aw) => aw.valVec3(9, 8, 7), (aw) => aw.valString("nested")]); // 34
        w.valDict([["k", (dw) => dw.valInt64(99)], ["np", (dw) => dw.valDict([["__godotType", (nw) => nw.valString("NodePath")], ["value", (nw) => nw.valString("/root/Main")]])]]); // 35
        w.valPackedBytes([1, 2, 255]); // 36
        w.valPackedI32([-10, 20]); // 37
        w.valPackedI64([9007199254740993n, -5n]); // 38
        w.valPackedF32([1.5, -2.5]); // 39
        w.valJsonFallback({ __godotType: "Vector2", x: 11, y: 22 }); // 40
      },
      1,
    );
    assert.equal(rc, 1);
    assert.ok(Array.isArray(capturedArgs) && capturedArgs.length === 41);
    assert.equal(capturedArgs[0], null);
    assert.equal(capturedArgs[1], true);
    assert.equal(capturedArgs[2], false);
    assert.equal(capturedArgs[3], 42);
    assert.equal(capturedArgs[4], -12345);
    assert.equal(capturedArgs[5], 9007199254740993n);
    assert.equal(capturedArgs[6], -9007199254740993n);
    assert.ok(Math.abs(capturedArgs[7] - 3.1415926535) < 1e-9);
    assert.equal(Number.isNaN(capturedArgs[8]), true);
    assert.equal(capturedArgs[9], Infinity);
    assert.equal(capturedArgs[10], -Infinity);
    assert.equal(capturedArgs[11], "ascii_signal_str");
    assert.equal(capturedArgs[12], "中文🚀信号");
    assert.equal(capturedArgs[13] instanceof CharacterBody3D, true);
    assert.equal(capturedArgs[14] instanceof Resource, true);
    assert.equal(capturedArgs[15] instanceof Vector2 && capturedArgs[15].x === 1.5 && capturedArgs[15].y === -2.5, true);
    assert.equal(capturedArgs[16] instanceof Vector2i && capturedArgs[16].x === 7 && capturedArgs[16].y === -8, true);
    assert.equal(capturedArgs[17] instanceof Vector3 && capturedArgs[17].z === 3, true);
    assert.equal(capturedArgs[18] instanceof Vector3i && capturedArgs[18].z === -3, true);
    assert.equal(capturedArgs[19] instanceof Vector4 && capturedArgs[19].w === 4, true);
    assert.equal(capturedArgs[20] instanceof Vector4i && capturedArgs[20].w === 7, true);
    assert.equal(capturedArgs[21] instanceof Rect2 && capturedArgs[21].size.y === 40, true);
    assert.equal(capturedArgs[22] instanceof Rect2i && capturedArgs[22].size.y === 4, true);
    assert.equal(capturedArgs[23] instanceof Color && capturedArgs[23].r === 0.25 && capturedArgs[23].a === 1, true);
    assert.equal(capturedArgs[24] instanceof Quaternion && Math.abs(capturedArgs[24].w - 0.707) < 1e-6, true);
    assert.equal(capturedArgs[25] instanceof AABB && capturedArgs[25].size.z === 6, true);
    assert.equal(capturedArgs[26] instanceof Plane && capturedArgs[26].d === 5.5, true);
    assert.equal(capturedArgs[27] instanceof Basis && capturedArgs[27].z.z === 1, true);
    assert.equal(capturedArgs[28] instanceof Transform2D && capturedArgs[28].origin.x === 9, true);
    assert.equal(capturedArgs[29] instanceof Transform3D && capturedArgs[29].origin.z === 9, true);
    assert.equal(capturedArgs[30] instanceof Projection && capturedArgs[30].w.w === 1, true);
    assert.equal(capturedArgs[31] instanceof RidVariant && capturedArgs[31].id === 0x123456789abcn && capturedArgs[31].valid === true, true);
    assert.equal(capturedArgs[32] instanceof CallableVariant && capturedArgs[32].target instanceof CharacterBody3D && capturedArgs[32].method === "on_hit", true);
    assert.equal(capturedArgs[33] instanceof SignalVariant && capturedArgs[33].target instanceof CharacterBody3D && capturedArgs[33].signalName === "died", true);
    assert.equal(Array.isArray(capturedArgs[34]) && capturedArgs[34][0] instanceof Vector3 && capturedArgs[34][1] === "nested", true);
    assert.equal(capturedArgs[35].k, 99);
    assert.equal(capturedArgs[35].np instanceof NodePathVariant && capturedArgs[35].np.value === "/root/Main", true);
    assert.equal(capturedArgs[36] instanceof Uint8Array && capturedArgs[36][2] === 255, true);
    assert.equal(capturedArgs[37] instanceof Int32Array && capturedArgs[37][0] === -10, true);
    assert.equal(capturedArgs[38] instanceof BigInt64Array && capturedArgs[38][0] === 9007199254740993n, true);
    assert.equal(capturedArgs[39] instanceof Float32Array && capturedArgs[39][1] === -2.5, true);
    assert.equal(capturedArgs[40] instanceof Vector2 && capturedArgs[40].x === 11 && capturedArgs[40].y === 22, true);

    // Also test remaining Packed*Array tags (31..36: f64, string, vec2, vec3, color, vec4)
    const rc2 = emitBinSync(allCbId, "body_entered", 6, (w) => {
      w.valPackedF64([1.25, -3.5]);
      w.valPackedStr(["a", "中"]);
      w.valPackedVec2([[1, 2], [3, 4]]);
      w.valPackedVec3([[1, 2, 3]]);
      w.valPackedColor([[0.1, 0.2, 0.3, 0.4]]);
      w.valPackedVec4([[5, 6, 7, 8]]);
    });
    assert.equal(rc2, 1);
    assert.equal(capturedArgs[0] instanceof Float64Array && capturedArgs[0][1] === -3.5, true);
    assert.deepEqual(capturedArgs[1], ["a", "中"]);
    assert.equal(capturedArgs[2][1] instanceof Vector2 && capturedArgs[2][1].y === 4, true);
    assert.equal(capturedArgs[3][0] instanceof Vector3 && capturedArgs[3][0].z === 3, true);
    assert.equal(capturedArgs[4][0] instanceof Color && Math.abs(capturedArgs[4][0].a - 0.4) < 1e-6, true);
    assert.equal(capturedArgs[5][0] instanceof Vector4 && capturedArgs[5][0].w === 8, true);

    // Confirm RefCounted binRefHandle was registered with FinalizationRegistry and NOT eagerly freed
    assert.equal(
      finalizerRegistrations.some((r) => r.heldValue && r.heldValue.handle === binRefHandle),
      true,
      "Binary RefCounted object handle must be registered in FinalizationRegistry",
    );
    assert.equal(freedObjectHandles.includes(binRefHandle), false);
  }

  // H6: RefCounted handle release across ALL binary & UTF-8 drop/fallback/error paths
  {
    // H6a: Truncated binary frame after decoding a RefCounted arg -> deterministically frees RefCounted handle & returns -1
    const truncRefHandle = 0x500000031;
    liveHandles.add(truncRefHandle);
    const badW = new SignalBinWriter(sharedArena, 0);
    badW.header("cb_trunc", "body_entered", 2, 1);
    badW.valObject(Resource.typedClassId, truncRefHandle, true); // arg 0 valid RefCounted
    badW.u8(3); // arg 1 FLOAT64 tag but truncated (missing 8 bytes)!
    const rcTrunc = sandbox.__godottsxReceiveGodotSignalBin(sharedArena, 0, badW.length);
    assert.equal(rcTrunc, -1, "Truncated binary frame must return -1 (do not double-dispatch)");
    assert.equal(
      freedObjectHandles.includes(truncRefHandle),
      true,
      "Truncated binary frame drop path must immediately free decoded RefCounted handles",
    );

    // H6b: Custom receiver override -> binary fast path declines (returns 0) so C++ releases transient handles and falls back to custom receiver
    sandbox.__godottsxReceiveGodotEvent = function customUserReceiver() {};
    assert.equal(sandbox.__godottsxCanReceiveGodotSignalBin(), 0);
    assert.equal(emitBinSync("cb_custom", "body_entered", 0), 0, "Custom receiver must cause binary fast path to decline (return 0)");
    sandbox.__godottsxReceiveGodotEvent = origMainRecv;

    // H6c: Diagnostics active -> binary fast path declines (returns 0) so diagnostic logger captures full JSON event
    sandbox.__godottsxRuntimeLogSession = "diag-session";
    assert.equal(sandbox.__godottsxCanReceiveGodotSignalBin(), 0);
    sandbox.__godottsxRuntimeLogSession = "";
    assert.equal(sandbox.__godottsxCanReceiveGodotSignalBin(), 1);

    // H6d: __godottsxReceiveGodotEventUtf8 returns 0 when __godottsxReceiveGodotEvent is removed
    sandbox.__godottsxReceiveGodotEvent = undefined;
    const sampleJsonBytes = Buffer.from('{"type":"godot.signal","payload":{}}', "utf8");
    assert.equal(
      sandbox.__godottsxReceiveGodotEventUtf8(sampleJsonBytes, 0, sampleJsonBytes.length),
      0,
      "__godottsxReceiveGodotEventUtf8 must return 0 when __godottsxReceiveGodotEvent is absent so C++ releases transient handles",
    );
    sandbox.__godottsxReceiveGodotEvent = origMainRecv;

    // H6e: Missing FinalizationRegistry + throwing handler -> frees RefCounted handle immediately in finally
    const noFrFreed = [];
    const noFrBridge = {
      runtimeId: 77,
      freeObject(h) { noFrFreed.push(h); },
      wrapTypedObject(classId, handle) { return { classId, handle }; },
    };
    const noFrErrors = [];
    let noFrHandlerShouldThrow = false;
    const noFrSandbox = {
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
      DataView,
      Uint8Array,
      Int32Array,
      Float32Array,
      Float64Array,
      BigInt64Array,
      FinalizationRegistry: undefined,
      __godottsxRecordRuntimeLog(level, source, detail) {
        if (level === "error") noFrErrors.push({ source, detail });
      },
      __godottsxLoadMiniGameModule(specifier) {
        if (specifier === "entry") {
          return {
            createGodotJsBehaviourHost() {
              return {
                instances: new Map(),
                receiveEvent(ev) {
                  if (noFrHandlerShouldThrow) throw new Error("handler boom");
                  return { status: "signal_dispatched", ev };
                },
              };
            },
          };
        }
        return null;
      },
    };
    noFrSandbox.globalThis = noFrSandbox;
    noFrSandbox.self = noFrSandbox;
    vm.createContext(noFrSandbox);
    vm.runInContext(compatSource, noFrSandbox, { filename: "godottsx-minigame-compat.js" });
    noFrSandbox.__godottsxReceiveGodotEvent = function defaultRecv(ev) {
      noFrSandbox.__godottsxForwardMiniGameGodotEvent(typeof ev === "string" ? JSON.parse(ev) : ev, () => noFrBridge);
    };
    noFrSandbox.__godottsxReceiveGodotEvent.__godottsxDefaultEventReceiver = true;
    // Prime activeBehaviourHost & activeBehaviourBridge via initial event
    noFrSandbox.__godottsxReceiveGodotEvent(JSON.stringify({ type: "godot.signal", payload: { callbackId: "init", signalName: "init", args: [] } }));
    assert.equal(noFrSandbox.__godottsxCanReceiveGodotSignalBin(), 1);

    const noFrBuf = new Uint8Array(256);
    const wNoFr1 = new SignalBinWriter(noFrBuf, 0);
    wNoFr1.header("cb_nofr_ok", "body_entered", 1, 1);
    wNoFr1.valObject(Resource.typedClassId, 0x600000001, true);
    assert.equal(noFrSandbox.__godottsxReceiveGodotSignalBin(noFrBuf, 0, wNoFr1.length), 1);
    assert.deepEqual(noFrFreed, [0x600000001], "Without FinalizationRegistry, binary dispatch must free RefCounted handle immediately in finally");

    noFrFreed.length = 0;
    noFrHandlerShouldThrow = true;
    const wNoFr2 = new SignalBinWriter(noFrBuf, 0);
    wNoFr2.header("cb_nofr_throw", "body_entered", 1, 1);
    wNoFr2.valObject(Resource.typedClassId, 0x600000002, true);
    assert.equal(noFrSandbox.__godottsxReceiveGodotSignalBin(noFrBuf, 0, wNoFr2.length), 1);
    assert.deepEqual(noFrFreed, [0x600000002], "When handler throws without FinalizationRegistry, binary dispatch must still free RefCounted handle in finally");
    assert.equal(noFrErrors.length >= 1, true, "Throwing handler error must be caught and logged");

    // H6f: Standalone boot-h5.js __godottsxReceiveGodotEventUtf8 dropped RefCounted release when forwarder is absent
    const bootH5Source2 = readRepoText("tools/package-web-h5/runtime-templates/boot-h5.js");
    const bootUtf8Freed = [];
    const fakeMem2 = new WebAssembly.Memory({ initial: 1 });
    const fakeEl2 = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener() {}, setAttribute() {}, appendChild() {}, textContent: "" });
    function FakeEngine2() {
      this.module = {
        wasmMemory: fakeMem2,
        HEAPU8: new Uint8Array(fakeMem2.buffer),
        wasmExports: {
          memory: fakeMem2,
          godottsx_typed_abi_runtime_id: () => 99,
          godottsx_typed_abi_alloc: () => 64,
          godottsx_typed_abi_free: () => {},
        },
      };
    }
    FakeEngine2.prototype.startGame = () => new Promise(() => {});
    const bootUtf8Sandbox = {
      console: { log() {}, info() {}, warn() {}, error() {} },
      JSON, Object, Array, Number, String, Boolean, Math, Set, Map, BigInt, Uint8Array, ArrayBuffer, WebAssembly, Promise, Error, Date, TextDecoder,
      performance: { now: () => 0 }, navigator: { userAgent: "test" }, location: { search: "", href: "http://localhost/" }, URLSearchParams,
      fetch: () => new Promise(() => {}), innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
      setTimeout() { return 1; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {},
      document: { getElementById: () => fakeEl2(), querySelector: () => fakeEl2(), createElement: () => fakeEl2(), addEventListener() {}, body: fakeEl2() },
      __GODOTTSX_H5_CONFIG__: { title: "Utf8DropTest", compression: "raw", staticSingleWasm: true },
      __minigameRequire(id) {
        if (id === "mini-game-host/shared-sdk/godot-typed-abi.js") {
          return { createTypedAbiBridge: () => ({ runtimeId: 99, freeObject(h) { bootUtf8Freed.push(h); } }) };
        }
        return {};
      },
      Engine: FakeEngine2,
    };
    bootUtf8Sandbox.window = bootUtf8Sandbox;
    bootUtf8Sandbox.globalThis = bootUtf8Sandbox;
    bootUtf8Sandbox.self = bootUtf8Sandbox;
    vm.createContext(bootUtf8Sandbox);
    vm.runInContext(bootH5Source2, bootUtf8Sandbox, { filename: "boot-h5.js" });
    assert.equal(typeof bootUtf8Sandbox.__godottsxReceiveGodotEventUtf8, "function", "Standalone boot-h5.js must install __godottsxReceiveGodotEventUtf8");
    const droppedUtf8Json = Buffer.from(
      JSON.stringify({
        type: "godot.signal",
        payload: {
          args: [{
            __godottsxBackendTypedObjectRef: true,
            typedClassId: Resource.typedClassId,
            typedObjectHandle: 0x700000001,
            typedObjectHandleLo: 0x00000001,
            typedObjectHandleHi: 0x00000007,
            refCounted: true,
            dispatcherContract: "native-typed-binding",
          }],
        },
      }),
      "utf8",
    );
    assert.equal(bootUtf8Sandbox.__godottsxReceiveGodotEventUtf8(droppedUtf8Json, 0, droppedUtf8Json.length), 1);
    assert.deepEqual(bootUtf8Freed, [0x700000001], "Standalone boot-h5.js __godottsxReceiveGodotEventUtf8 must release dropped RefCounted handles when forwarder is absent");
  }
}

// Step I: Batch 2 §0.1 & §0.3 regressions (no retry on throwing custom receiver, arena 256 KB shrink, no duplicate binary attempt)
{
  // I1: C++ call_cached_web_event_receiver contract — single callp, invalidate cache on error, return true once invoked
  const callCachedBody = extractFunctionBody(runtimeSource, "bool GodotTSXRuntime::call_cached_web_event_receiver(");
  const callpMatches = callCachedBody.match(/\.callp\s*\(/g) || [];
  assert.equal(
    callpMatches.length,
    1,
    `call_cached_web_event_receiver must invoke callp exactly once with no retry (found ${callpMatches.length})`,
  );
  assert.match(
    callCachedBody,
    /if\s*\(\s*!receiver_root\.is_valid\(\)\s*\)\s*\{\s*return\s+false\s*;\s*\}/,
    "call_cached_web_event_receiver must return false only when no receiver root exists",
  );
  assert.match(
    callCachedBody,
    /if\s*\(\s*call_err\.error\s*!=\s*GDEXTENSION_CALL_OK\s*\)\s*\{\s*invalidate_web_event_receiver_cache\s*\(\s*\)\s*;\s*\}\s*return\s+true\s*;/,
    "call_cached_web_event_receiver must invalidate cache on callp error and still return true once invoked",
  );

  // Behavioral simulation of C++ JavaScriptBridge fallback + custom receiver throwing after dispatch:
  // verifies handler runs exactly once, C++ does NOT release already-handed-off RefCounted handle, and cache is invalidated.
  {
    const cppReleasedHandles = [];
    const jsDispatched = [];
    let cachedRoot = { installed: true };
    let resolveCount = 0;

    function resolveCachedRoot(currentGlobalRoot) {
      if (cachedRoot) return cachedRoot;
      resolveCount += 1;
      cachedRoot = currentGlobalRoot && typeof currentGlobalRoot.__godottsxReceiveGodotEvent === "function"
        ? currentGlobalRoot
        : null;
      return cachedRoot;
    }

    function simulateCppCallCachedReceiver(currentGlobalRoot, serialized) {
      const rootObj = resolveCachedRoot(currentGlobalRoot);
      if (!rootObj) {
        return false;
      }
      let callOk = true;
      try {
        rootObj.__godottsxReceiveGodotEvent(serialized);
      } catch (_err) {
        callOk = false;
      }
      if (!callOk) {
        cachedRoot = null; // invalidate_web_event_receiver_cache()
      }
      return true;
    }

    const customGlobal = {
      __godottsxReceiveGodotEvent(raw) {
        const ev = JSON.parse(raw);
        jsDispatched.push(ev.payload.args[0].typedObjectHandle);
        throw new Error("自定义接收器派发后抛错");
      },
    };
    cachedRoot = customGlobal; // simulate warm cache hit

    const transientHandles = [0x800000001];
    const serialized = JSON.stringify({
      type: "godot.signal",
      payload: {
        callbackId: "cb_custom_throw",
        signalName: "body_entered",
        args: [{ typedObjectHandle: 0x800000001, refCounted: true }],
      },
    });
    const delivered = simulateCppCallCachedReceiver(customGlobal, serialized);
    if (!delivered) {
      cppReleasedHandles.push(...transientHandles);
    }

    assert.equal(delivered, true, "Once custom receiver was invoked, C++ must treat event as handed off even if JS threw");
    assert.deepEqual(jsDispatched, [0x800000001], "Throwing custom receiver must execute handler exactly once (no retry)");
    assert.deepEqual(cppReleasedHandles, [], "C++ must not double-release RefCounted handle already handed to JS");
    assert.equal(cachedRoot, null, "callp error must invalidate cached receiver root");

    // Next call when receiver was removed must re-resolve, see null, return false, and let C++ release transient handle
    delete customGlobal.__godottsxReceiveGodotEvent;
    const deliveredAfterRemove = simulateCppCallCachedReceiver(customGlobal, serialized);
    if (!deliveredAfterRemove) {
      cppReleasedHandles.push(0x800000002);
    }
    assert.equal(resolveCount, 1, "Invalidated cache must re-resolve on next event");
    assert.equal(deliveredAfterRemove, false, "Missing receiver must return false");
    assert.deepEqual(cppReleasedHandles, [0x800000002], "Missing receiver must allow C++ to release transient handle");
  }

  // I2: §0.3 arena capacity shrink above 256 KB on outermost frame + no duplicate binary attempt from _on_api_signal_N
  assert.match(
    runtimeSource,
    /kMaxRetainedCapacityBytes\s*=\s*256u\s*\*\s*1024u/,
    "HostJsSignalBinArena must cap retained capacity at 256 KB",
  );
  assert.match(
    runtimeSource,
    /if\s*\(\s*saved_cursor\s*==\s*0u\s*&&\s*arena\.buf\.capacity\(\)\s*>\s*HostJsSignalBinArena::kMaxRetainedCapacityBytes\s*\)/,
    "HostJsSignalBinFrameGuard destructor must shrink arena to initial reserve when outermost frame exceeds 256 KB",
  );
  assert.match(
    recordSignalBody,
    /if\s*\(\s*!binary_already_attempted\s*\)\s*\{[\s\S]*try_emit_host_js_signal_binary\s*\(/,
    "record_api_signal_internal must skip duplicate binary attempt when _on_api_signal_N already tried it",
  );
  for (let n = 0; n <= 4; n += 1) {
    const fnBody = extractFunctionBody(runtimeSource, `void GodotTSXRuntime::_on_api_signal_${n}(`);
    assert.match(
      fnBody,
      /binary_attempted\s*=\s*true\s*;[\s\S]*record_api_signal_internal\s*\([\s\S]*,\s*binary_attempted\s*\)/,
      `_on_api_signal_${n} must pass binary_attempted flag to record_api_signal_internal`,
    );
  }
}

// Step J: §1 WeakRef SDK wrapper reuse (lifetime neutral) & direct signal dispatch vs custom receiveEvent override
{
  const jFreed = [];
  const jLiveHandles = new Set([0x700000001, 0x700000002]);
  const jRawHandleCache = new Map();
  let wrapObjectCallCount = 0;
  const jFinalizerRegs = [];

  class JTrackingFinalizationRegistry {
    constructor(cb) {
      this._cb = cb;
    }
    register(target, heldValue) {
      jFinalizerRegs.push({ targetRef: new WeakRef(target), heldValue, cb: this._cb });
    }
  }

  class JFakeNode3D {
    constructor(rawHandle) {
      this.__raw = rawHandle;
      this.classId = rawHandle.classId;
      this.objectHandle = rawHandle.objectHandle;
    }
    readName() {
      if (!jLiveHandles.has(this.objectHandle)) {
        throw new Error("JSB_OBJECT_DISPOSED");
      }
      return "Node_" + this.objectHandle;
    }
  }
  JFakeNode3D.typedClassId = 404;

  const jBridge = {
    runtimeId: 77,
    wrapTypedObject(classId, handle) {
      const existing = jRawHandleCache.get(handle);
      if (existing) {
        const deref = existing.deref();
        if (deref) return deref;
      }
      const created = Object.freeze({ classId, objectHandle: handle });
      jRawHandleCache.set(handle, new WeakRef(created));
      return created;
    },
    freeObject(handle) {
      jFreed.push(handle);
      jLiveHandles.delete(handle);
      jRawHandleCache.delete(handle);
      return true;
    },
  };

  const directReceived = [];
  const customReceived = [];
  function defaultReceiveEvent(ev) {
    customReceived.push(ev);
  }
  defaultReceiveEvent.__godottsxDefaultHostReceiveEvent = true;

  const jHost = {
    receiveEvent: defaultReceiveEvent,
    dispatchSignalDirect0(cbId) {
      directReceived.push({ kind: 0, cbId });
      return true;
    },
    dispatchSignalDirect1(cbId, arg0) {
      directReceived.push({ kind: 1, cbId, arg0 });
      return true;
    },
    dispatchSignalDirect(cbId, args) {
      directReceived.push({ kind: 2, cbId, args });
      return true;
    },
  };

  const jSandbox = {
    console,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    WeakMap,
    WeakRef,
    BigInt,
    Error,
    TypeError,
    Uint8Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    TextEncoder,
    FinalizationRegistry: JTrackingFinalizationRegistry,
    __godottsxRecordRuntimeLog() {},
    __godottsxLoadMiniGameModule(spec) {
      if (spec === "entry") {
        return { createGodotJsBehaviourHost: () => jHost };
      }
      if (spec === "godottsx/godot") {
        return {
          Node3D: JFakeNode3D,
          GodotTypedApi: function FakeTypedApi() {
            this.wrapObject = function (Ctor, rawHandle) {
              wrapObjectCallCount += 1;
              return new Ctor(rawHandle);
            };
          },
        };
      }
      return null;
    },
  };
  jSandbox.globalThis = jSandbox;
  jSandbox.self = jSandbox;
  vm.createContext(jSandbox);
  vm.runInContext(compatSource, jSandbox, { filename: "godottsx-minigame-compat.js" });
  jSandbox.__godottsxReceiveGodotEvent = Object.assign(function defaultEventReceiver() {}, {
    __godottsxDefaultEventReceiver: true,
  });
  jSandbox.__godottsxForwardMiniGameGodotEvent({ type: "godot.signal", payload: { callbackId: "init", args: [] } }, () => jBridge);
  customReceived.length = 0;

  function encodeObjSignalFrame(cbId, sigName, classId, handle, isRefCounted) {
    const cbB = Buffer.from(cbId, "utf8");
    const sigB = Buffer.from(sigName, "utf8");
    const total = 8 + 4 + cbB.length + 4 + sigB.length + 14;
    const buf = new Uint8Array(total);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 0x4e494247, true);
    buf[4] = 1;
    buf[5] = isRefCounted ? 1 : 0;
    dv.setUint16(6, 1, true);
    let pos = 8;
    dv.setUint32(pos, cbB.length, true);
    pos += 4;
    buf.set(cbB, pos);
    pos += cbB.length;
    dv.setUint32(pos, sigB.length, true);
    pos += 4;
    buf.set(sigB, pos);
    pos += sigB.length;
    buf[pos] = 5; // BIN_OBJECT
    dv.setUint32(pos + 1, classId, true);
    dv.setUint32(pos + 5, handle >>> 0, true);
    dv.setUint32(pos + 9, Math.floor(handle / 4294967296) >>> 0, true);
    buf[pos + 13] = isRefCounted ? 1 : 0;
    return buf;
  }

  // J1: Repeated non-RefCounted object signal reuses same SDK wrapper via WeakRef + dispatches via direct host method
  const f1 = encodeObjSignalFrame("cb_j1", "body_entered", 404, 0x700000001, false);
  assert.equal(jSandbox.__godottsxReceiveGodotSignalBin(f1, 0, f1.length), 1);
  assert.equal(jSandbox.__godottsxReceiveGodotSignalBin(f1, 0, f1.length), 1);
  assert.equal(directReceived.length, 2, "Default host receiveEvent must route through dispatchSignalDirect1");
  assert.equal(customReceived.length, 0, "Direct dispatch must bypass object-allocating receiveEvent");
  assert.strictEqual(directReceived[0].arg0, directReceived[1].arg0, "WeakRef cache must reuse identical SDK wrapper for live rawHandle");
  assert.equal(wrapObjectCallCount, 1, "wrapObject must be called only once while wrapper is alive");

  // J2: RefCounted object signal still registers FinalizationRegistry & honors freeObject disposal (no lifetime extension/shortening)
  const fRef = encodeObjSignalFrame("cb_j2", "res_ready", 404, 0x700000002, true);
  assert.equal(jSandbox.__godottsxReceiveGodotSignalBin(fRef, 0, fRef.length), 1);
  assert.equal(jFreed.includes(0x700000002), false, "RefCounted object must not be prematurely freed on signal return");
  const regEntry = jFinalizerRegs.find((r) => r.heldValue && r.heldValue.handle === 0x700000002);
  assert.ok(regEntry, "RefCounted object must still be registered in FinalizationRegistry");
  const refWrapper = directReceived[2].args[0];
  assert.equal(refWrapper.readName(), "Node_" + 0x700000002);
  regEntry.cb(regEntry.heldValue);
  assert.equal(jFreed.includes(0x700000002), true, "FinalizationRegistry callback must free RefCounted handle");
  assert.throws(() => refWrapper.readName(), /JSB_OBJECT_DISPOSED/, "Disposed handle must still fail after WeakRef caching");

  // J3: Overriding host.receiveEvent with a custom spy must bypass dispatchSignalDirect1 and invoke custom receiveEvent
  jHost.receiveEvent = function customSpy(ev) {
    customReceived.push(ev);
  };
  assert.equal(jSandbox.__godottsxReceiveGodotSignalBin(f1, 0, f1.length), 1);
  assert.equal(customReceived.length, 1, "Custom overridden receiveEvent must still be called");
  assert.equal(customReceived[0].payload.callbackId, "cb_j1");
}

console.log("Web host-JS signal dispatch, math/value hydration & RefCounted lifetime regression passed.");
