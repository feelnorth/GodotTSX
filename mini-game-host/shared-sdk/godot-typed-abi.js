"use strict";

const typedObjectModel = require("./generated/godot-typed-object-model.manifest.json");
const fullApiAbiManifest = require("./generated/godot-full-api-abi.manifest.json");

const COMPLEX_VARIANT_KIND = Object.freeze({
  ARRAY: 100,
  DICTIONARY: 101,
  CALLABLE: 102,
  SIGNAL: 103,
  RID: 104,
  PACKED_BYTE_ARRAY: 109,
  PACKED_FLOAT32_ARRAY: 110,
  PACKED_FLOAT64_ARRAY: 111,
  PACKED_INT32_ARRAY: 112,
  PACKED_VECTOR2_ARRAY: 113,
  PACKED_VECTOR3_ARRAY: 114,
  PACKED_COLOR_ARRAY: 115,
  PACKED_INT64_ARRAY: 116,
  PACKED_STRING_ARRAY: 117,
  PACKED_VECTOR4_ARRAY: 118,
  QUATERNION: 120,
  BASIS: 121,
  TRANSFORM3D: 122,
});

class TypedAbiBufferPool {
  constructor(capacity = 256, wasmMemory = null, typedAbiOffset = 0) {
    this.capacity = capacity;
    this.wasmMemory = wasmMemory;
    this.typedAbiOffset = typedAbiOffset >>> 0;
    this.callHeaderStride = 32;
    this.callNumberStride = 48;
    this.batchCount = 0;
    this.batchMode = false;
    if (wasmMemory) {
      const wasmBuffer = wasmMemory.buffer || wasmMemory;
      if (!wasmBuffer || typeof wasmBuffer.byteLength !== "number") {
        throw new TypeError("TypedAbiBufferPool wasmMemory must expose an ArrayBuffer-compatible buffer.");
      }
      const numberOffset = align8(this.typedAbiOffset + capacity * 4);
      const requiredBytes = numberOffset + capacity * 3 * 8;
      if (wasmBuffer.byteLength < requiredBytes) {
        throw new RangeError("TypedAbiBufferPool wasmMemory is too small for the requested typed ABI capacity.");
      }
      this.header = new Uint32Array(wasmBuffer, this.typedAbiOffset, capacity);
      this.numbers = new Float64Array(wasmBuffer, numberOffset, capacity * 3);
    } else {
      this.header = new Uint32Array(capacity);
      this.numbers = new Float64Array(capacity * 3);
    }
    this.strings = [];
    this.objects = [];
  }

  reset() {
    this.header.fill(0);
    this.numbers.fill(0);
    this.strings.length = 0;
    this.objects.length = 0;
    this.batchCount = 0;
    this.batchMode = false;
  }
}

function detectComplexVariantKind(value) {
  if (Array.isArray(value)) {
    return COMPLEX_VARIANT_KIND.ARRAY;
  }
  if (value instanceof Uint8Array) {
    return COMPLEX_VARIANT_KIND.PACKED_BYTE_ARRAY;
  }
  if (value instanceof Float32Array) {
    return COMPLEX_VARIANT_KIND.PACKED_FLOAT32_ARRAY;
  }
  if (value instanceof Float64Array) {
    return COMPLEX_VARIANT_KIND.PACKED_FLOAT64_ARRAY;
  }
  if (value instanceof Int32Array) {
    return COMPLEX_VARIANT_KIND.PACKED_INT32_ARRAY;
  }
  if (typeof BigInt64Array !== "undefined" && value instanceof BigInt64Array) {
    return COMPLEX_VARIANT_KIND.PACKED_INT64_ARRAY;
  }
  if (!value || typeof value !== "object") {
    return 0;
  }
  if (value.__godotType === "Dictionary") {
    return COMPLEX_VARIANT_KIND.DICTIONARY;
  }
  if (value.__godotType === "Callable") {
    return COMPLEX_VARIANT_KIND.CALLABLE;
  }
  if (value.__godotType === "Signal") {
    return COMPLEX_VARIANT_KIND.SIGNAL;
  }
  if (value.__godotType === "RID") {
    return COMPLEX_VARIANT_KIND.RID;
  }
  if (value.__godotType === "PackedByteArray") {
    return COMPLEX_VARIANT_KIND.PACKED_BYTE_ARRAY;
  }
  if (value.__godotType === "PackedInt32Array") {
    return COMPLEX_VARIANT_KIND.PACKED_INT32_ARRAY;
  }
  if (value.__godotType === "PackedInt64Array") {
    return COMPLEX_VARIANT_KIND.PACKED_INT64_ARRAY;
  }
  if (value.__godotType === "PackedFloat32Array") {
    return COMPLEX_VARIANT_KIND.PACKED_FLOAT32_ARRAY;
  }
  if (value.__godotType === "PackedFloat64Array") {
    return COMPLEX_VARIANT_KIND.PACKED_FLOAT64_ARRAY;
  }
  if (value.__godotType === "PackedStringArray") {
    return COMPLEX_VARIANT_KIND.PACKED_STRING_ARRAY;
  }
  if (value.__godotType === "PackedVector2Array") {
    return COMPLEX_VARIANT_KIND.PACKED_VECTOR2_ARRAY;
  }
  if (value.__godotType === "PackedVector3Array") {
    return COMPLEX_VARIANT_KIND.PACKED_VECTOR3_ARRAY;
  }
  if (value.__godotType === "PackedVector4Array") {
    return COMPLEX_VARIANT_KIND.PACKED_VECTOR4_ARRAY;
  }
  if (value.__godotType === "PackedColorArray") {
    return COMPLEX_VARIANT_KIND.PACKED_COLOR_ARRAY;
  }
  if (value.__godotType === "Transform3D") {
    return COMPLEX_VARIANT_KIND.TRANSFORM3D;
  }
  return 0;
}

function encodeTypedMethodCall(pool, classId, methodId, objectHandle, args, options = {}) {
  if (!(pool instanceof TypedAbiBufferPool)) {
    throw new TypeError("encodeTypedMethodCall requires a TypedAbiBufferPool.");
  }
  const append = options.append === true;
  if (!append) {
    pool.reset();
  }
  const callIndex = append ? pool.batchCount : 0;
  const headerOffset = append ? callIndex * pool.callHeaderStride : 0;
  const numberOffset = append ? callIndex * pool.callNumberStride : 0;
  if (headerOffset + pool.callHeaderStride > pool.header.length) {
    throw new RangeError("Typed ABI batch exceeds header capacity.");
  }
  if (numberOffset + pool.callNumberStride > pool.numbers.length) {
    throw new RangeError("Typed ABI batch exceeds number capacity.");
  }
  pool.header[headerOffset] = classId >>> 0;
  pool.header[headerOffset + 1] = methodId >>> 0;
  pool.header[headerOffset + 2] = objectHandle >>> 0;
  pool.header[headerOffset + 3] = args.length >>> 0;

  args.forEach((arg, index) => {
    const headerIndex = headerOffset + 4 + index;
    const numberIndex = numberOffset + index;
    const vectorIndex = numberOffset + index * 3;
    if (typeof arg === "number") {
      pool.header[headerIndex] = 3;
      pool.numbers[numberIndex] = arg;
      return;
    }
    if (typeof arg === "boolean") {
      pool.header[headerIndex] = 1;
      pool.numbers[numberIndex] = arg ? 1 : 0;
      return;
    }
    if (typeof arg === "string") {
      pool.header[headerIndex] = 4;
      pool.numbers[numberIndex] = pool.strings.length;
      pool.strings.push(arg);
      return;
    }
    if (arg && typeof arg === "object" && typeof arg.x === "number" && typeof arg.y === "number" && typeof arg.z === "number") {
      pool.header[headerIndex] = 20;
      pool.numbers[vectorIndex] = arg.x;
      pool.numbers[vectorIndex + 1] = arg.y;
      pool.numbers[vectorIndex + 2] = arg.z;
      return;
    }
    if (arg && typeof arg === "object" && typeof arg.x === "number" && typeof arg.y === "number") {
      pool.header[headerIndex] = 19;
      pool.numbers[vectorIndex] = arg.x;
      pool.numbers[vectorIndex + 1] = arg.y;
      return;
    }
    if (
      arg &&
      typeof arg === "object" &&
      typeof arg.r === "number" &&
      typeof arg.g === "number" &&
      typeof arg.b === "number"
    ) {
      pool.header[headerIndex] = 21;
      pool.numbers[vectorIndex] = arg.r;
      pool.numbers[vectorIndex + 1] = arg.g;
      pool.numbers[vectorIndex + 2] = arg.b;
      pool.numbers[vectorIndex + 3] = typeof arg.a === "number" ? arg.a : 1;
      return;
    }
    if (arg && typeof arg === "object" && Number.isFinite(arg.objectHandle ?? arg.handle)) {
      pool.header[headerIndex] = 30;
      pool.numbers[numberIndex] = Number(arg.objectHandle ?? arg.handle);
      return;
    }
    const complexVariantKind = detectComplexVariantKind(arg);
    if (complexVariantKind !== 0) {
      pool.header[headerIndex] = complexVariantKind;
      pool.numbers[numberIndex] = pool.objects.length;
      pool.objects.push(arg);
      return;
    }
    pool.header[headerIndex] = 99;
    pool.numbers[numberIndex] = pool.objects.length;
    pool.objects.push(arg);
  });
  if (append) {
    pool.batchCount += 1;
  }

  return {
    header: pool.header,
    numbers: pool.numbers,
    strings: pool.strings,
    objects: pool.objects,
    batchCount: append ? pool.batchCount : 1,
  };
}

function beginTypedBatch(pool) {
  if (!(pool instanceof TypedAbiBufferPool)) {
    throw new TypeError("beginTypedBatch requires a TypedAbiBufferPool.");
  }
  pool.reset();
  pool.batchMode = true;
  return pool;
}

function commitTypedBatch(pool, dispatch) {
  if (!(pool instanceof TypedAbiBufferPool)) {
    throw new TypeError("commitTypedBatch requires a TypedAbiBufferPool.");
  }
  if (typeof dispatch !== "function") {
    throw new TypeError("commitTypedBatch requires a dispatch function.");
  }
  const payload = {
    header: pool.header,
    numbers: pool.numbers,
    strings: pool.strings,
    objects: pool.objects,
    batchCount: pool.batchCount,
  };
  return dispatch(payload);
}

function decodeTypedMethodResult(result) {
  if (result && typeof result === "object" && result.ok === false) {
    const message = result.message || result.errorCode || "typed ABI dispatch failed";
    throw new Error(String(message));
  }
  if (result && typeof result === "object" && Object.prototype.hasOwnProperty.call(result, "value")) {
    return result.value;
  }
  return result;
}

function findObjectModelClass(objectModel, classId, className) {
  const classes = objectModel && objectModel.classes && typeof objectModel.classes === "object"
    ? objectModel.classes
    : {};
  if (className && classes[className]) {
    return classes[className];
  }
  return Object.values(classes).find((entry) => entry && entry.classId === classId) || null;
}

function assertConstructibleObject(objectModel, classId, className) {
  const entry = findObjectModelClass(objectModel, classId, className);
  if (!entry) {
    throw new Error(`JSB_METHOD_NOT_BOUND: typed Godot class is not in object model (${className || classId}).`);
  }
  if (entry.constructible !== true) {
    throw new Error(`JSB_METHOD_NOT_BOUND: typed Godot class is not constructible (${className || classId}).`);
  }
}

function readTypedObjectHandle(result) {
  const value = decodeTypedMethodResult(result);
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (value && typeof value === "object") {
    for (const candidate of [value.objectHandle, value.typedObjectHandle, value.handle]) {
      if (typeof candidate === "number" && Number.isFinite(candidate)) {
        return candidate;
      }
    }
  }
  throw new Error("JSB_TYPE_MISMATCH: typed ABI did not return an object handle.");
}

function getTypedAbiExportNames(operation) {
  return {
    constructObject: ["jsbradge_typed_construct_object", "_jsbradge_typed_construct_object", "constructObject", "typedConstructObject"],
    freeObject: ["jsbradge_typed_free_object", "_jsbradge_typed_free_object", "freeObject", "typedFreeObject"],
    queueFreeObject: ["jsbradge_typed_queue_free_object", "_jsbradge_typed_queue_free_object", "queueFreeObject", "typedQueueFreeObject"],
    getTypedProperty: ["jsbradge_typed_get_property", "_jsbradge_typed_get_property", "getTypedProperty", "typedGetProperty"],
    setTypedProperty: ["jsbradge_typed_set_property", "_jsbradge_typed_set_property", "setTypedProperty", "typedSetProperty"],
    connectTypedSignal: ["jsbradge_typed_connect_signal", "_jsbradge_typed_connect_signal", "connectTypedSignal", "typedConnectSignal"],
    callSingletonTypedMethod: ["jsbradge_typed_call_singleton_method", "_jsbradge_typed_call_singleton_method", "callSingletonTypedMethod", "typedCallSingletonMethod"],
  }[operation] || [];
}

function callTypedAbiExport(fn, operation, payload) {
  switch (operation) {
    case "constructObject":
      return fn(payload.classId, payload.className, payload);
    case "freeObject":
    case "queueFreeObject":
      return fn(payload.objectHandle, payload);
    case "getTypedProperty":
      return fn(payload.classId, payload.objectHandle, payload.propertyId, payload);
    case "setTypedProperty":
      return fn(payload.classId, payload.objectHandle, payload.propertyId, payload.value, payload);
    case "connectTypedSignal":
      return fn(payload.classId, payload.objectHandle, payload.signalId, payload.callbackId, payload);
    case "callSingletonTypedMethod":
      return fn(payload.classId, payload.methodId, payload.args, payload);
    default:
      return fn(payload);
  }
}

function resolveTypedAbiDispatch(options, operation) {
  const roots = [
    options.dispatcher,
    options.module,
    options.module && options.module.asm,
    globalThis.__jsbradgeGodotTypedDispatcher,
    globalThis.__jsbradgeGodotWasmModule,
    globalThis.__jsbradgeGodotWasmModule && globalThis.__jsbradgeGodotWasmModule.asm,
  ].filter(Boolean);
  for (const root of roots) {
    for (const name of getTypedAbiExportNames(operation)) {
      if (typeof root[name] === "function") {
        return (payload) => callTypedAbiExport(root[name], operation, payload);
      }
    }
    for (const name of ["jsbradge_typed_object_dispatch", "_jsbradge_typed_object_dispatch", "typedObjectDispatch", "dispatchTypedAbi"]) {
      if (typeof root[name] === "function") {
        return (payload) => root[name](operation, payload);
      }
    }
  }
  throw new Error(`JSB_METHOD_NOT_BOUND: typed ABI operation is not installed (${operation}).`);
}

function dispatchTypedAbi(options, operation, payload) {
  return decodeTypedMethodResult(resolveTypedAbiDispatch(options, operation)(payload));
}

function createTypedAbiBridge(options = {}) {
  const pool = options.pool || new TypedAbiBufferPool(
    options.capacity || 256,
    options.wasmMemory || null,
    options.typedAbiOffset || 0,
  );
  const registry = options.registry || {};
  const objectModel = options.typedObjectModel || typedObjectModel;
  const fullApiAbi = options.fullApiAbiManifest || fullApiAbiManifest;
  const dispatch = () => resolveTypedDispatch(options);
  const bridge = {
    pool,
    registry,
    typedObjectModel: objectModel,
    fullApiAbiManifest: fullApiAbi,
    wrapTypedObject(classId, objectHandle) {
      return {
        classId,
        objectHandle,
        handle: objectHandle,
        call(methodId, ...args) {
          return bridge.callTypedMethod(classId, objectHandle, methodId, args);
        },
        getProperty(propertyId) {
          return bridge.getTypedProperty(classId, objectHandle, propertyId);
        },
        setProperty(propertyId, value) {
          return bridge.setTypedProperty(classId, objectHandle, propertyId, value);
        },
        connectSignal(signalId, callbackId) {
          return bridge.connectTypedSignal(classId, objectHandle, signalId, callbackId);
        },
      };
    },
    constructObject(classId, className) {
      assertConstructibleObject(objectModel, classId, className);
      const result = dispatchTypedAbi(options, "constructObject", { classId, className });
      if (result && typeof result === "object" && typeof result.call === "function") {
        return result;
      }
      return bridge.wrapTypedObject(classId, readTypedObjectHandle(result));
    },
    freeObject(objectHandle) {
      return dispatchTypedAbi(options, "freeObject", { objectHandle });
    },
    queueFreeObject(objectHandle) {
      return dispatchTypedAbi(options, "queueFreeObject", { objectHandle });
    },
    callTypedMethod(classId, objectHandle, methodId, args) {
      const encoded = encodeTypedMethodCall(pool, classId, methodId, objectHandle, args);
      return decodeTypedMethodResult(dispatch()(encoded));
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      return dispatchTypedAbi(options, "getTypedProperty", { classId, objectHandle, propertyId });
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      return dispatchTypedAbi(options, "setTypedProperty", { classId, objectHandle, propertyId, value });
    },
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
      return dispatchTypedAbi(options, "connectTypedSignal", { classId, objectHandle, signalId, callbackId });
    },
    callSingletonTypedMethod(classId, methodId, args) {
      return dispatchTypedAbi(options, "callSingletonTypedMethod", { classId, methodId, args });
    },
    beginTypedBatch() {
      return beginTypedBatch(pool);
    },
    commitTypedBatch() {
      return decodeTypedMethodResult(commitTypedBatch(pool, dispatch()));
    },
    callTypedBatch(calls) {
      beginTypedBatch(pool);
      for (const call of calls) {
        encodeTypedMethodCall(pool, call.classId, call.methodId, call.objectHandle, call.args || [], { append: true });
      }
      return decodeTypedMethodResult(commitTypedBatch(pool, dispatch()));
    },
    registerCommercialSceneObject(handle, descriptor) {
      return registerCommercialSceneObject(registry, handle, descriptor);
    },
    dispatchTypedSceneCommand(command) {
      return dispatchTypedSceneCommand(registry, command);
    },
  };
  return bridge;
}

function registerCommercialSceneObject(registry, handle, descriptor) {
  if (!registry || typeof registry !== "object") {
    throw new Error("JSB_TYPED_ABI_REGISTRY_REQUIRED");
  }
  if (!handle || typeof handle !== "string") {
    throw new Error("JSB_TYPED_ABI_HANDLE_REQUIRED");
  }
  const source = descriptor && typeof descriptor === "object" ? descriptor : {};
  registry[handle] = {
    handle,
    className: source.className || "Object",
    nodePath: source.nodePath || "",
    methods: source.methods || {},
    properties: source.properties || {},
  };
  return registry[handle];
}

function dispatchTypedSceneCommand(registry, command) {
  if (!command || typeof command !== "object") {
    return { ok: false, errorCode: "typed_command_invalid" };
  }
  const target = registry && registry[command.target];
  if (!target) {
    return { ok: false, errorCode: "typed_target_missing" };
  }
  return {
    ok: true,
    dispatcherContract: "web-wasm-typed-abi",
    target: target.handle,
    methodId: command.methodId || 0,
  };
}

function resolveTypedDispatch(options) {
  const candidates = [
    options.dispatcher && options.dispatcher.jsbradge_typed_dispatch,
    options.dispatcher && options.dispatcher.typedDispatch,
    options.module && options.module.jsbradge_typed_dispatch,
    options.module && options.module._jsbradge_typed_dispatch,
    options.module && options.module.asm && options.module.asm.jsbradge_typed_dispatch,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "function") {
      return candidate;
    }
  }
  if (options.module && typeof options.module.ccall === "function") {
    return (encoded) => options.module.ccall("jsbradge_typed_dispatch", "number", ["object"], [encoded]);
  }
  throw new Error("JSB_METHOD_NOT_BOUND: jsbradge_typed_dispatch is not installed.");
}

module.exports = {
  COMPLEX_VARIANT_KIND,
  TypedAbiBufferPool,
  beginTypedBatch,
  commitTypedBatch,
  createTypedAbiBridge,
  decodeTypedMethodResult,
  detectComplexVariantKind,
  dispatchTypedAbi,
  encodeTypedMethodCall,
  registerCommercialSceneObject,
  dispatchTypedSceneCommand,
  fullApiAbiManifest,
  typedObjectModel,
};

function align8(value) {
  return (value + 7) & ~7;
}
