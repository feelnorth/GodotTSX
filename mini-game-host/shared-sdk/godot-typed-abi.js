"use strict";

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
    if (arg && typeof arg === "object" && Number.isFinite(arg.objectHandle ?? arg.handle)) {
      pool.header[headerIndex] = 30;
      pool.numbers[numberIndex] = Number(arg.objectHandle ?? arg.handle);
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

function createTypedAbiBridge(options = {}) {
  const pool = options.pool || new TypedAbiBufferPool(
    options.capacity || 256,
    options.wasmMemory || null,
    options.typedAbiOffset || 0,
  );
  const registry = options.registry || {};
  const dispatch = () => resolveTypedDispatch(options);
  const bridge = {
    pool,
    registry,
    wrapTypedObject(classId, objectHandle) {
      return {
        classId,
        objectHandle,
        handle: objectHandle,
        call(methodId, ...args) {
          return bridge.callTypedMethod(classId, objectHandle, methodId, args);
        },
      };
    },
    callTypedMethod(classId, objectHandle, methodId, args) {
      const encoded = encodeTypedMethodCall(pool, classId, methodId, objectHandle, args);
      return decodeTypedMethodResult(dispatch()(encoded));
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
    dispatchTypedBasketballCommand(command) {
      return dispatchTypedBasketballCommand(registry, command);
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

function dispatchTypedBasketballCommand(registry, command) {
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
  TypedAbiBufferPool,
  beginTypedBatch,
  commitTypedBatch,
  createTypedAbiBridge,
  decodeTypedMethodResult,
  encodeTypedMethodCall,
  registerCommercialSceneObject,
  dispatchTypedBasketballCommand,
};

function align8(value) {
  return (value + 7) & ~7;
}
