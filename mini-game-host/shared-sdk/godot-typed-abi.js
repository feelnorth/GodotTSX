"use strict";

class TypedAbiBufferPool {
  constructor(capacity = 256) {
    this.header = new Uint32Array(capacity);
    this.numbers = new Float64Array(capacity * 3);
    this.strings = [];
    this.objects = [];
  }

  reset() {
    this.header.fill(0);
    this.numbers.fill(0);
    this.strings.length = 0;
    this.objects.length = 0;
  }
}

function encodeTypedMethodCall(pool, classId, methodId, objectHandle, args) {
  if (!(pool instanceof TypedAbiBufferPool)) {
    throw new TypeError("encodeTypedMethodCall requires a TypedAbiBufferPool.");
  }
  pool.reset();
  pool.header[0] = classId >>> 0;
  pool.header[1] = methodId >>> 0;
  pool.header[2] = objectHandle >>> 0;
  pool.header[3] = args.length >>> 0;

  args.forEach((arg, index) => {
    const headerIndex = 4 + index;
    if (typeof arg === "number") {
      pool.header[headerIndex] = 3;
      pool.numbers[index] = arg;
      return;
    }
    if (typeof arg === "boolean") {
      pool.header[headerIndex] = 1;
      pool.numbers[index] = arg ? 1 : 0;
      return;
    }
    if (typeof arg === "string") {
      pool.header[headerIndex] = 4;
      pool.header[64 + index] = pool.strings.length;
      pool.strings.push(arg);
      return;
    }
    if (arg && typeof arg === "object" && typeof arg.x === "number" && typeof arg.y === "number" && typeof arg.z === "number") {
      pool.header[headerIndex] = 20;
      pool.numbers[index * 3] = arg.x;
      pool.numbers[index * 3 + 1] = arg.y;
      pool.numbers[index * 3 + 2] = arg.z;
      return;
    }
    if (arg && typeof arg === "object" && Number.isFinite(arg.objectHandle ?? arg.handle)) {
      pool.header[headerIndex] = 30;
      pool.numbers[index] = Number(arg.objectHandle ?? arg.handle);
      return;
    }
    pool.header[headerIndex] = 99;
    pool.header[64 + index] = pool.objects.length;
    pool.objects.push(arg);
  });

  return {
    header: pool.header,
    numbers: pool.numbers,
    strings: pool.strings,
    objects: pool.objects,
  };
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
  const pool = options.pool || new TypedAbiBufferPool(options.capacity || 256);
  const dispatch = () => resolveTypedDispatch(options);
  const bridge = {
    pool,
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
  };
  return bridge;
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
  createTypedAbiBridge,
  decodeTypedMethodResult,
  encodeTypedMethodCall,
};
