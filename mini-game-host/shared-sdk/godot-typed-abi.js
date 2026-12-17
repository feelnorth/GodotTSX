"use strict";

function loadBundledJsonModule(candidates) {
  for (let index = 0; index < candidates.length; index += 1) {
    try {
      const loaded = candidates[index]();
      if (loaded && typeof loaded === "object" && Object.keys(loaded).length > 0) {
        return loaded;
      }
    } catch {
      // 按优先级依次尝试紧凑运行时包装、完整包装与源码 JSON。
    }
  }
  throw new Error("JSB_TYPED_ABI_MANIFEST_MISSING: 无法加载 Godot typed ABI 清单模块。");
}

function loadDynamicFallbackModule(prefix, suffix) {
  const dynamicReq = typeof module !== "undefined" && module && typeof module.require === "function"
    ? module.require.bind(module)
    : require;
  return dynamicReq(prefix + suffix);
}

const typedObjectModel = loadBundledJsonModule([
  () => require("./generated/godot-typed-object-model.runtime.json.js"),
  () => loadDynamicFallbackModule("./generated/", "godot-typed-object-model.manifest.json.js"),
  () => loadDynamicFallbackModule("./generated/", "godot-typed-object-model.manifest.json"),
]);
const fullApiAbiManifest = loadBundledJsonModule([
  () => require("./generated/godot-full-api-abi.runtime.json.js"),
  () => loadDynamicFallbackModule("./generated/", "godot-full-api-abi.manifest.json.js"),
  () => loadDynamicFallbackModule("./generated/", "godot-full-api-abi.manifest.json"),
]);

const TYPED_ABI_V2_VERSION = 2;
const TYPED_ABI_V2_MAGIC = 0x3242534a;
const TYPED_ABI_V2_REQUIRED_CAPABILITIES = 0xff;
const TYPED_ABI_V2_MAX_ARGS = 16;
const TYPED_ABI_V2_MAX_BATCH = 1024;
const VALUE_DESCRIPTOR_BYTES = 64;
const DISPATCH_REQUEST_BYTES = 64;
const RESPONSE_HEADER_BYTES = 32;
const MUTATION_RECORD_BYTES = 72;
const CONTAINER_BATCH_HEADER_BYTES = 32;
const CONTAINER_OPERATION_BYTES = 152;
const DEFAULT_RESPONSE_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024 * 1024;
const NATIVE_CONTAINER_FACTORY_PROPERTY = "__godottsxNativeContainerFactoryV1";
const VARIANT_HANDLE = Symbol("godottsx.variantHandle");
const VARIANT_BRIDGE = Symbol("godottsx.variantBridge");
const VARIANT_DISPOSED = Symbol("godottsx.variantDisposed");
const PACKED_WIRE_KIND = Symbol("godottsx.packedWireKind");
const OBJECT_BRIDGE = Symbol("godottsx.objectBridge");
const publicContainerPrototypes = new WeakMap();
const installedContainerFactories = new WeakMap();
const SHARED_TEXT_ENCODER = typeof TextEncoder === "function" ? new TextEncoder() : null;
const SHARED_TEXT_DECODER = typeof TextDecoder === "function" ? new TextDecoder("utf-8", { fatal: true }) : null;

const VALUE_KIND = Object.freeze({
  NIL: 0,
  BOOL: 1,
  INT: 2,
  FLOAT: 3,
  STRING: 4,
  VECTOR2: 19,
  VECTOR3: 20,
  COLOR: 21,
  VECTOR4: 22,
  QUATERNION: 23,
  BASIS: 24,
  TRANSFORM3D: 25,
  RECT2: 26,
  VECTOR2I: 27,
  VECTOR3I: 28,
  VECTOR4I: 29,
  OBJECT_HANDLE: 30,
  RECT2I: 31,
  AABB: 32,
  PLANE: 33,
  TRANSFORM2D: 34,
  PROJECTION: 35,
  RID: 36,
  PACKED_BYTE_ARRAY: 37,
  PACKED_INT32_ARRAY: 38,
  PACKED_INT64_ARRAY: 39,
  PACKED_FLOAT32_ARRAY: 40,
  PACKED_FLOAT64_ARRAY: 41,
  PACKED_STRING_ARRAY: 42,
  PACKED_VECTOR2_ARRAY: 43,
  PACKED_VECTOR3_ARRAY: 44,
  PACKED_COLOR_ARRAY: 45,
  PACKED_VECTOR4_ARRAY: 46,
  VARIANT_HANDLE: 64,
});

const NATIVE_CONTAINER_KIND_BY_NAME = Object.freeze({
  Array: 2,
  Dictionary: 3,
  PackedByteArray: VALUE_KIND.PACKED_BYTE_ARRAY,
  PackedInt32Array: VALUE_KIND.PACKED_INT32_ARRAY,
  PackedInt64Array: VALUE_KIND.PACKED_INT64_ARRAY,
  PackedFloat32Array: VALUE_KIND.PACKED_FLOAT32_ARRAY,
  PackedFloat64Array: VALUE_KIND.PACKED_FLOAT64_ARRAY,
  PackedStringArray: VALUE_KIND.PACKED_STRING_ARRAY,
  PackedVector2Array: VALUE_KIND.PACKED_VECTOR2_ARRAY,
  PackedVector3Array: VALUE_KIND.PACKED_VECTOR3_ARRAY,
  PackedVector4Array: VALUE_KIND.PACKED_VECTOR4_ARRAY,
  PackedColorArray: VALUE_KIND.PACKED_COLOR_ARRAY,
});

const ARG_FLAGS = Object.freeze({
  INPUT: 1,
  OUTPUT: 2,
  INOUT: 3,
  HANDLE: 4,
  SNAPSHOT: 8,
});

const DISPATCH_OPERATION = Object.freeze({
  METHOD: 1,
  CONSTRUCTOR: 2,
  PROPERTY_GET: 3,
  PROPERTY_SET: 4,
  SIGNAL_CONNECT: 5,
  UTILITY: 6,
  BUILTIN: 7,
  OBJECT_RELEASE: 8,
  SINGLETON_METHOD: 9,
  STATIC_METHOD: 10,
});

const CONTAINER_OPERATION = Object.freeze({
  SIZE: 1,
  GET_INDEX: 2,
  GET_KEY: 3,
  ITERATE: 4,
  SET_INDEX: 5,
  SET_KEY: 6,
  PUSH: 7,
  ERASE: 8,
  DUPLICATE: 9,
  HAS_KEY: 10,
  CREATE_PACKED: 11,
  RELEASE: 12,
  CREATE_CONTAINER: 13,
  CLEAR: 14,
});

const REQUIRED_EXPORTS = Object.freeze([
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_runtime_id",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]);

const OPTIONAL_FAST_EXPORTS = Object.freeze([
  "godottsx_web_fast_call_0",
  "godottsx_web_fast_call_obj1",
  "godottsx_web_fast_call_vec3",
  "godottsx_web_fast_get_prop",
  "godottsx_web_fast_set_bool",
  "godottsx_web_fast_set_number",
  "godottsx_web_fast_set_vec3",
  "godottsx_web_fast_singleton_int1",
  "godottsx_web_fast_free_object",
  "godottsx_web_fast_call_bool1",
  "godottsx_web_fast_call_num1",
  "godottsx_web_fast_call_str1",
  "godottsx_web_fast_call_str_obj",
  "godottsx_web_fast_call_vec2",
  "godottsx_web_fast_call_num2",
  "godottsx_web_fast_call_vec3_2",
  "godottsx_web_fast_set_str",
  "godottsx_web_fast_set_vec2",
  "godottsx_web_fast_set_vec4",
  "godottsx_web_fast_set_obj",
  "godottsx_web_fast_construct",
  "godottsx_web_fast_singleton_0",
  "godottsx_web_fast_singleton_str1",
]);

const FAST_UNHANDLED = Symbol("godottsx.fastUnhandled");

class TypedAbiBufferPool {
  constructor(capacity = 256, wasmMemory = null, typedAbiOffset = 0) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError("TypedAbiBufferPool capacity must be a positive integer.");
    }
    this.capacity = capacity;
    this.wasmMemory = wasmMemory;
    this.typedAbiOffset = typedAbiOffset >>> 0;
    this.batchCount = 0;
    this.calls = [];
  }

  reset() {
    this.batchCount = 0;
    this.calls.length = 0;
  }
}

class GodotVariantRef {
  constructor(bridge, handle) {
    definePrivateState(this, VARIANT_BRIDGE, bridge, false);
    definePrivateState(this, VARIANT_HANDLE, Object.freeze(normalizeVariantHandle(handle)), false);
    definePrivateState(this, VARIANT_DISPOSED, false, true);
  }

  assertValid() {
    if (this[VARIANT_DISPOSED]) {
      throw new Error("JSB_OBJECT_DISPOSED: 原生 Variant wrapper 已释放。");
    }
  }

  dispose() {
    if (this[VARIANT_DISPOSED]) {
      throw new Error("JSB_OBJECT_DISPOSED: 原生 Variant wrapper 已释放。");
    }
    getBridge(this).releaseContainer(this, getPackedWireKind(this));
    this[VARIANT_DISPOSED] = true;
  }
}

class GodotContainerRefBase extends GodotVariantRef {}

class GodotArrayRef extends GodotContainerRefBase {
  get length() {
    this.assertValid();
    return Number(getBridge(this).containerRead(this, CONTAINER_OPERATION.SIZE));
  }

  get(index) {
    this.assertValid();
    return getBridge(this).containerRead(this, CONTAINER_OPERATION.GET_INDEX, index);
  }

  set(index, value) {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.SET_INDEX, index, value);
  }

  push(...values) {
    this.assertValid();
    if (values.length === 0) return this.length;
    const results = getBridge(this).containerBatchWrite(values.map(value => ({
      container: this,
      operation: CONTAINER_OPERATION.PUSH,
      value,
    })));
    return Number(results[results.length - 1]);
  }

  erase(value) {
    this.assertValid();
    return Boolean(getBridge(this).containerWrite(this, CONTAINER_OPERATION.ERASE, undefined, value));
  }

  clear() {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.CLEAR);
  }

  duplicate(deep = false) {
    this.assertValid();
    return getBridge(this).containerRead(this, CONTAINER_OPERATION.DUPLICATE, Boolean(deep));
  }

  snapshot() {
    this.assertValid();
    const result = [];
    for (let index = 0; index < this.length; index += 1) {
      result.push(snapshotValue(this.get(index)));
    }
    return result;
  }

  *[Symbol.iterator]() {
    for (let index = 0; index < this.length; index += 1) {
      yield this.get(index);
    }
  }
}

class GodotPackedArrayRef extends GodotContainerRefBase {
  constructor(bridge, handle, wireKind) {
    super(bridge, handle);
    if (!isPackedWireKind(wireKind)) {
      throw new Error(`JSB_TYPE_MISMATCH: 无效的 PackedArray wire kind ${wireKind}。`);
    }
    definePrivateState(this, PACKED_WIRE_KIND, wireKind, false);
  }

  get length() {
    this.assertValid();
    return Number(getBridge(this).containerRead(this, CONTAINER_OPERATION.SIZE, undefined, getPackedWireKind(this)));
  }

  get(index) {
    this.assertValid();
    const wireKind = getPackedWireKind(this);
    const value = getBridge(this).containerRead(this, CONTAINER_OPERATION.GET_INDEX, index, wireKind);
    return wireKind === VALUE_KIND.PACKED_INT64_ARRAY ? BigInt(value) : value;
  }

  set(index, value) {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.SET_INDEX, index, value, getPackedWireKind(this));
  }

  push(...values) {
    this.assertValid();
    if (values.length === 0) return this.length;
    const wireKind = getPackedWireKind(this);
    const results = getBridge(this).containerBatchWrite(values.map(value => ({
      container: this,
      operation: CONTAINER_OPERATION.PUSH,
      value,
      packedWireKind: wireKind,
    })));
    return Number(results[results.length - 1]);
  }

  clear() {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.CLEAR, undefined, undefined, getPackedWireKind(this));
  }

  duplicate() {
    this.assertValid();
    const wireKind = getPackedWireKind(this);
    const duplicated = getBridge(this).containerRead(this, CONTAINER_OPERATION.DUPLICATE, undefined, wireKind);
    if (!isGodotVariantRef(duplicated) || getPackedWireKind(duplicated) !== wireKind) {
      duplicated?.dispose?.();
      throw new Error("JSB_TYPE_MISMATCH: PackedArray duplicate 返回了错误类型。");
    }
    return duplicated;
  }

  snapshot() {
    this.assertValid();
    const values = Array.from({ length: this.length }, (_, index) => snapshotValue(this.get(index)));
    switch (getPackedWireKind(this)) {
      case VALUE_KIND.PACKED_BYTE_ARRAY: return Uint8Array.from(values);
      case VALUE_KIND.PACKED_INT32_ARRAY: return Int32Array.from(values);
      case VALUE_KIND.PACKED_INT64_ARRAY: return BigInt64Array.from(values, value => BigInt(value));
      case VALUE_KIND.PACKED_FLOAT32_ARRAY: return Float32Array.from(values);
      case VALUE_KIND.PACKED_FLOAT64_ARRAY: return Float64Array.from(values);
      default: return Object.freeze(values);
    }
  }

  *[Symbol.iterator]() {
    for (let index = 0; index < this.length; index += 1) {
      yield this.get(index);
    }
  }
}

class GodotDictionaryRef extends GodotContainerRefBase {
  get(key) {
    this.assertValid();
    return getBridge(this).containerRead(this, CONTAINER_OPERATION.GET_KEY, key);
  }

  set(key, value) {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.SET_KEY, key, value);
  }

  has(key) {
    this.assertValid();
    return Boolean(getBridge(this).containerRead(this, CONTAINER_OPERATION.HAS_KEY, key));
  }

  erase(key) {
    this.assertValid();
    return Boolean(getBridge(this).containerWrite(this, CONTAINER_OPERATION.ERASE, key));
  }

  clear() {
    this.assertValid();
    getBridge(this).containerWrite(this, CONTAINER_OPERATION.CLEAR);
  }

  duplicate(deep = false) {
    this.assertValid();
    return getBridge(this).containerRead(this, CONTAINER_OPERATION.DUPLICATE, Boolean(deep));
  }

  *entries() {
    this.assertValid();
    const size = Number(getBridge(this).containerRead(this, CONTAINER_OPERATION.SIZE));
    for (let index = 0; index < size; index += 1) {
      const entry = getBridge(this).containerRead(this, CONTAINER_OPERATION.ITERATE, index);
      if (!isGodotVariantRef(entry) || getHandle(entry).kind !== 2) {
        throw new Error("JSB_TYPE_MISMATCH: dictionary iterator did not return a native entry pair.");
      }
      try {
        yield [entry.get(0), entry.get(1)];
      } finally {
        entry.dispose();
      }
    }
  }

  snapshot() {
    return Array.from(this.entries(), ([key, value]) => [snapshotValue(key), snapshotValue(value)]);
  }

  [Symbol.iterator]() {
    return this.entries();
  }
}

function definePrivateState(target, key, value, writable) {
  Object.defineProperty(target, key, {
    value,
    enumerable: false,
    configurable: false,
    writable,
  });
}

function getHandle(value) {
  const handle = value && typeof value === "object" ? value[VARIANT_HANDLE] : undefined;
  if (!isVariantHandle(handle)) {
    throw new TypeError("JSB_TYPE_MISMATCH: 需要当前模块创建的原生 Variant wrapper。");
  }
  return handle;
}

function getBridge(value) {
  const bridge = value && typeof value === "object" ? value[VARIANT_BRIDGE] : undefined;
  if (!bridge || typeof bridge !== "object") {
    throw new TypeError("JSB_TYPE_MISMATCH: 原生 Variant wrapper 缺少所属 Typed ABI v2 bridge。");
  }
  return bridge;
}

function getPackedWireKind(value) {
  const wireKind = value && typeof value === "object" ? value[PACKED_WIRE_KIND] : undefined;
  return isPackedWireKind(wireKind) ? wireKind : undefined;
}

function isGodotVariantRef(value) {
  return Boolean(value && typeof value === "object" && isVariantHandle(value[VARIANT_HANDLE]));
}

function installNativeContainerFactory(bridge, target) {
  if (!target || (typeof target !== "object" && typeof target !== "function")) {
    throw new TypeError("JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: 小游戏容器 factory 安装目标无效。");
  }
  const factory = (typeName, publicPrototype) => {
    if (!Object.prototype.hasOwnProperty.call(NATIVE_CONTAINER_KIND_BY_NAME, typeName) ||
        !publicPrototype || typeof publicPrototype !== "object") {
      throw new TypeError("JSB_TYPE_MISMATCH: 原生容器 factory 参数无效。");
    }
    const wrapper = bridge.createContainer(typeName);
    return attachPublicContainerPrototype(bridge, wrapper, typeName, publicPrototype);
  };
  Object.defineProperty(target, NATIVE_CONTAINER_FACTORY_PROPERTY, {
    value: factory,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  installedContainerFactories.set(bridge, { target, factory });
  Object.defineProperty(bridge, "disposeNativeContainerBackend", {
    value() {
      const installed = installedContainerFactories.get(bridge);
      if (installed && installed.target[NATIVE_CONTAINER_FACTORY_PROPERTY] === installed.factory) {
        delete installed.target[NATIVE_CONTAINER_FACTORY_PROPERTY];
      }
      installedContainerFactories.delete(bridge);
      publicContainerPrototypes.delete(bridge);
    },
    enumerable: false,
    configurable: false,
    writable: false,
  });
}

function attachPublicContainerPrototype(bridge, wrapper, typeName, publicPrototype) {
  let prototypes = publicContainerPrototypes.get(bridge);
  if (!prototypes) {
    prototypes = new Map();
    publicContainerPrototypes.set(bridge, prototypes);
  }
  prototypes.set(typeName, publicPrototype);
  if (Object.getPrototypeOf(wrapper) === publicPrototype) return wrapper;
  copyBackendMethods(publicPrototype, Object.getPrototypeOf(wrapper));
  Object.setPrototypeOf(wrapper, publicPrototype);
  return wrapper;
}

function attachRegisteredPublicPrototype(bridge, wrapper, typeName) {
  const publicPrototype = publicContainerPrototypes.get(bridge)?.get(typeName);
  if (publicPrototype) Object.setPrototypeOf(wrapper, publicPrototype);
  return wrapper;
}

function copyBackendMethods(publicPrototype, backendPrototype) {
  const chain = [];
  for (let current = backendPrototype; current && current !== Object.prototype; current = Object.getPrototypeOf(current)) {
    chain.push(current);
  }
  chain.reverse();
  for (const source of chain) {
    for (const key of Reflect.ownKeys(source)) {
      if (key === "constructor") continue;
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (descriptor) Object.defineProperty(publicPrototype, key, descriptor);
    }
  }
}

function containerTypeName(handle, packedWireKind) {
  if (handle.kind === 2) return "Array";
  if (handle.kind === 3) return "Dictionary";
  if (handle.kind === 4) {
    return Object.keys(NATIVE_CONTAINER_KIND_BY_NAME).find(
      name => NATIVE_CONTAINER_KIND_BY_NAME[name] === packedWireKind,
    ) || "";
  }
  return "";
}

function TypedAbiObjectHandle(bridge, classId, objectHandle) {
  this.classId = classId >>> 0;
  this.objectHandle = objectHandle;
  this.handle = objectHandle;
  Object.defineProperty(this, OBJECT_BRIDGE, {
    value: bridge,
    enumerable: false,
    configurable: false,
    writable: false,
  });
}

TypedAbiObjectHandle.prototype = {
  constructor: TypedAbiObjectHandle,
  call(name, ...args) {
    if (typeof name !== "string") throw new TypeError("Object.call requires a Godot method name.");
    return this.__godottsxCallById(typedObjectModel.classes.Object.methods.callv.methodId, name, args);
  },
  __godottsxCallById(methodId) {
    const argc = arguments.length - 1;
    if (argc === 0) {
      return this[OBJECT_BRIDGE].callTypedMethod(this.classId, this.objectHandle, methodId, EMPTY_CALL_ARGS);
    }
    if (argc === 1 && typeof this[OBJECT_BRIDGE].callTypedMethod1 === "function") {
      return this[OBJECT_BRIDGE].callTypedMethod1(this.classId, this.objectHandle, methodId, arguments[1]);
    }
    if (argc === 2 && typeof this[OBJECT_BRIDGE].callTypedMethod2 === "function") {
      return this[OBJECT_BRIDGE].callTypedMethod2(this.classId, this.objectHandle, methodId, arguments[1], arguments[2]);
    }
    const args = new Array(argc);
    for (let index = 0; index < argc; index += 1) {
      args[index] = arguments[index + 1];
    }
    return this[OBJECT_BRIDGE].callTypedMethod(this.classId, this.objectHandle, methodId, args);
  },
  getProperty(propertyId) {
    return this[OBJECT_BRIDGE].getTypedProperty(this.classId, this.objectHandle, propertyId);
  },
  setProperty(propertyId, value) {
    return this[OBJECT_BRIDGE].setTypedProperty(this.classId, this.objectHandle, propertyId, value);
  },
  connectSignal(signalId, callbackId) {
    return this[OBJECT_BRIDGE].connectTypedSignal(this.classId, this.objectHandle, signalId, callbackId);
  },
  free() {
    return this[OBJECT_BRIDGE].freeObject(this.objectHandle);
  },
};

function makeVariantRef(bridge, handle, packedWireKind) {
  let wrapper;
  if (handle.kind === 2) wrapper = new GodotArrayRef(bridge, handle);
  else if (handle.kind === 3) wrapper = new GodotDictionaryRef(bridge, handle);
  else if (handle.kind === 4) wrapper = new GodotPackedArrayRef(bridge, handle, packedWireKind);
  else wrapper = new GodotVariantRef(bridge, handle);
  const typeName = containerTypeName(handle, packedWireKind);
  return typeName ? attachRegisteredPublicPrototype(bridge, wrapper, typeName) : wrapper;
}

function createTypedAbiBridge(options = {}) {
  const module = options.module || options.dispatcher || globalThis.__godottsxGodotWasmModule;
  const native = resolveNativeContract(module);
  const abiVersion = Number(native.exports.godottsx_typed_abi_version());
  if (abiVersion !== TYPED_ABI_V2_VERSION) {
    throw new Error(`JSB_TYPED_ABI_VERSION_MISMATCH: expected ${TYPED_ABI_V2_VERSION}, received ${abiVersion}.`);
  }
  const capabilities = Number(native.exports.godottsx_typed_abi_capabilities()) >>> 0;
  const missingCapabilities = TYPED_ABI_V2_REQUIRED_CAPABILITIES & ~capabilities;
  if (missingCapabilities !== 0) {
    throw new Error(`JSB_TYPED_ABI_CAPABILITY_MISSING: 0x${missingCapabilities.toString(16)}.`);
  }
  const runtimeId = Number(native.exports.godottsx_typed_abi_runtime_id()) >>> 0;
  const requestedRuntimeId = Number(options.runtimeId ?? module.runtimeId ?? runtimeId) >>> 0;
  if (runtimeId === 0) {
    throw new Error("JSB_TYPED_ABI_RUNTIME_NOT_FOUND: runtimeId is missing.");
  }
  if (requestedRuntimeId !== runtimeId) {
    throw new Error(`JSB_TYPED_ABI_RUNTIME_STALE: expected ${runtimeId}, received ${requestedRuntimeId}.`);
  }

  const hasWeakRef = typeof WeakRef === "function";
  const wrapperCache = hasWeakRef ? new Map() : null;
  const wrapperRegistry = hasWeakRef && typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry(handleKey => {
        const ref = wrapperCache.get(handleKey);
        if (ref && ref.deref() === undefined) {
          wrapperCache.delete(handleKey);
        }
      })
    : null;

  const bridge = {
    abiContract: "godottsx-typed-abi-v2",
    abiVersion,
    capabilities,
    runtimeId,
    registry: options.registry || {},
    typedObjectModel: options.typedObjectModel || typedObjectModel,
    fullApiAbiManifest: options.fullApiAbiManifest || fullApiAbiManifest,
    callTypedMethod(classId, objectHandle, methodId, args = EMPTY_CALL_ARGS) {
      if (native.fastExports && native.fastDepth < FAST_FRAME_DEPTH_MAX && Array.isArray(args)) {
        if (args.length === 0 && native.fastExports.godottsx_web_fast_call_0) {
          return dispatchFastCall0(bridge, native, classId, methodId, objectHandle);
        }
        if (args.length === 1) {
          const fastResult = tryDispatchFastCall1(bridge, native, classId, methodId, objectHandle, args[0]);
          if (fastResult !== FAST_UNHANDLED) {
            return fastResult;
          }
        }
        if (args.length === 2) {
          const fastResult = tryDispatchFastCall2(bridge, native, classId, methodId, objectHandle, args[0], args[1]);
          if (fastResult !== FAST_UNHANDLED) {
            return fastResult;
          }
        }
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.METHOD, classId, methodId, objectHandle, args, true);
    },
    callTypedMethod1(classId, objectHandle, methodId, arg0) {
      if (native.fastExports && native.fastDepth < FAST_FRAME_DEPTH_MAX) {
        const fastResult = tryDispatchFastCall1(bridge, native, classId, methodId, objectHandle, arg0);
        if (fastResult !== FAST_UNHANDLED) {
          return fastResult;
        }
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.METHOD, classId, methodId, objectHandle, [arg0], true);
    },
    callTypedMethod2(classId, objectHandle, methodId, arg0, arg1) {
      if (native.fastExports && native.fastDepth < FAST_FRAME_DEPTH_MAX) {
        const fastResult = tryDispatchFastCall2(bridge, native, classId, methodId, objectHandle, arg0, arg1);
        if (fastResult !== FAST_UNHANDLED) {
          return fastResult;
        }
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.METHOD, classId, methodId, objectHandle, [arg0, arg1], true);
    },
    callTypedMethodOutcome(classId, objectHandle, methodId, args = []) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.METHOD, classId, methodId, objectHandle, args, false);
    },
    constructObject(classId, className) {
      assertConstructibleObject(bridge.typedObjectModel, classId, className);
      if (native.fastExports && native.fastExports.godottsx_web_fast_construct && native.fastDepth < FAST_FRAME_DEPTH_MAX) {
        const fastObj = dispatchFastConstruct(bridge, native, classId);
        if (!fastObj || (typeof fastObj.objectHandle !== "number" && typeof fastObj.objectHandle !== "bigint")) {
          readObjectHandle(fastObj);
        }
        return fastObj;
      }
      const value = dispatchCall(bridge, native, DISPATCH_OPERATION.CONSTRUCTOR, classId, 0, 0, EMPTY_CALL_ARGS, true);
      return bridge.wrapTypedObject(classId, readObjectHandle(value));
    },
    freeObject(objectHandle) {
      if (wrapperCache) {
        wrapperCache.delete(objectHandle);
      }
      if (native.fastExports && native.fastExports.godottsx_web_fast_free_object) {
        const status = native.fastExports.godottsx_web_fast_free_object(
          bridge.runtimeId,
          handleLowBits(objectHandle),
          handleHighBits(objectHandle),
        );
        if (Number(status) < 0) {
          assertNativeStatus(status, "typed object release");
        }
        return Number(status) !== 0;
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.OBJECT_RELEASE, 0, 0, objectHandle, EMPTY_CALL_ARGS, true);
    },
    queueFreeObject(objectHandle) {
      return bridge.freeObject(objectHandle);
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      if (native.fastExports && native.fastExports.godottsx_web_fast_get_prop && native.fastDepth < FAST_FRAME_DEPTH_MAX) {
        return dispatchFastGetProp(bridge, native, classId, propertyId, objectHandle);
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.PROPERTY_GET, classId, propertyId, objectHandle, EMPTY_CALL_ARGS, true);
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      if (native.fastExports) {
        const fastStatus = tryDispatchFastSetProp(bridge, native, classId, propertyId, objectHandle, value);
        if (fastStatus !== FAST_UNHANDLED) {
          return null;
        }
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.PROPERTY_SET, classId, propertyId, objectHandle, [value], true);
    },
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.SIGNAL_CONNECT, classId, signalId, objectHandle, [callbackId], true);
    },
    callSingletonTypedMethod(classId, methodId, args = EMPTY_CALL_ARGS) {
      if (native.fastExports && native.fastDepth < FAST_FRAME_DEPTH_MAX && Array.isArray(args)) {
        if (args.length === 0 && native.fastExports.godottsx_web_fast_singleton_0) {
          return dispatchFastSingleton0(bridge, native, classId, methodId);
        }
        if (args.length === 1) {
          const arg0 = args[0];
          if (typeof arg0 === "number" && (arg0 | 0) === arg0 && native.fastExports.godottsx_web_fast_singleton_int1) {
            return dispatchFastSingletonInt1(bridge, native, classId, methodId, arg0 | 0);
          }
          if (typeof arg0 === "string" && native.fastExports.godottsx_web_fast_singleton_str1) {
            const fastRes = tryDispatchFastSingletonStr1(bridge, native, classId, methodId, arg0);
            if (fastRes !== FAST_UNHANDLED) {
              return fastRes;
            }
          }
        }
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.SINGLETON_METHOD, classId, methodId, 0, args, true);
    },
    callSingletonTypedMethodInt1(classId, methodId, arg0) {
      if (native.fastExports && native.fastDepth < FAST_FRAME_DEPTH_MAX && typeof arg0 === "number" && (arg0 | 0) === arg0) {
        return dispatchFastSingletonInt1(bridge, native, classId, methodId, arg0 | 0);
      }
      return dispatchCall(bridge, native, DISPATCH_OPERATION.SINGLETON_METHOD, classId, methodId, 0, [arg0], true);
    },
    callStaticTypedMethod(classId, methodId, args = []) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.STATIC_METHOD, classId, methodId, 0, args, true);
    },
    callUtilityFunction(functionId, args = []) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.UTILITY, 0, functionId, 0, args, true);
    },
    callBuiltinMethod(builtinClassId, methodId, base, args = []) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.BUILTIN, builtinClassId, methodId, 0, [base, ...args], true);
    },
    callStaticBuiltinMethod(builtinClassId, methodId, args = []) {
      return dispatchCall(bridge, native, DISPATCH_OPERATION.BUILTIN, builtinClassId, methodId, 0, [null, ...args], true);
    },
    wrapTypedObject(classId, objectHandle) {
      const normalizedClassId = classId >>> 0;
      if (wrapperCache) {
        const ref = wrapperCache.get(objectHandle);
        if (ref) {
          const cached = ref.deref();
          if (cached && cached.classId === normalizedClassId) {
            return cached;
          }
        }
        const created = Object.freeze(new TypedAbiObjectHandle(bridge, normalizedClassId, objectHandle));
        wrapperCache.set(objectHandle, new WeakRef(created));
        if (wrapperRegistry) {
          wrapperRegistry.register(created, objectHandle);
        }
        return created;
      }
      return Object.freeze(new TypedAbiObjectHandle(bridge, normalizedClassId, objectHandle));
    },
    createPackedArray(value, wireKind = inferPackedWireKind(value)) {
      const created = dispatchContainerBatch(bridge, native, true, [{
        operation: CONTAINER_OPERATION.CREATE_PACKED,
        packedWireKind: wireKind,
        value,
      }])[0];
      if (!isGodotVariantRef(created) || getPackedWireKind(created) !== wireKind) {
        created?.dispose?.();
        throw new Error("JSB_TYPE_MISMATCH: PackedArray create 返回了错误类型。");
      }
      return created;
    },
    createContainer(typeName) {
      const containerKind = NATIVE_CONTAINER_KIND_BY_NAME[typeName];
      if (!containerKind) {
        throw new TypeError(`JSB_TYPE_MISMATCH: 不支持的原生容器类型 ${typeName}。`);
      }
      const created = dispatchContainerBatch(bridge, native, true, [{
        operation: CONTAINER_OPERATION.CREATE_CONTAINER,
        containerKind,
      }])[0];
      const handle = getHandle(created);
      const expectedHandleKind = containerKind === 2 || containerKind === 3 ? containerKind : 4;
      if (handle.kind !== expectedHandleKind || (expectedHandleKind === 4 && getPackedWireKind(created) !== containerKind)) {
        try { created.dispose(); } catch {}
        throw new Error("JSB_TYPE_MISMATCH: generic create-container 返回了错误 wrapper 类型。");
      }
      return created;
    },
    containerRead(container, operation, key, packedWireKind) {
      return dispatchContainerBatch(bridge, native, false, [{ container, operation, key, packedWireKind }])[0];
    },
    containerWrite(container, operation, key, value, packedWireKind) {
      return dispatchContainerBatch(bridge, native, true, [{ container, operation, key, value, packedWireKind }])[0];
    },
    containerBatchRead(operations) {
      return dispatchContainerBatch(bridge, native, false, operations);
    },
    containerBatchWrite(operations) {
      return dispatchContainerBatch(bridge, native, true, operations);
    },
    releaseContainer(container, packedWireKind) {
      dispatchContainerBatch(bridge, native, true, [{
        container,
        operation: CONTAINER_OPERATION.RELEASE,
        packedWireKind,
      }]);
    },
    releaseVariantHandle(handle) {
      dispatchContainerBatch(bridge, native, true, [{
        internalHandle: normalizeVariantHandle(handle),
        operation: CONTAINER_OPERATION.RELEASE,
      }]);
    },
    beginTypedBatch() {
      return beginTypedBatch(new TypedAbiBufferPool(options.capacity || 256));
    },
    commitTypedBatch(pool) {
      return pool.calls.map(call => bridge.callTypedMethod(call.classId, call.objectHandle, call.methodId, call.args));
    },
    callTypedBatch(calls) {
      return calls.map(call => bridge.callTypedMethod(call.classId, call.objectHandle, call.methodId, call.args || []));
    },
    registerCommercialSceneObject(handle, descriptor) {
      return registerCommercialSceneObject(bridge.registry, handle, descriptor);
    },
  };
  installNativeContainerFactory(bridge, options.containerFactoryTarget || globalThis);
  if (native.sideAotExports) {
    installEmbeddedSideModuleAotDispatcher(native, options.containerFactoryTarget || globalThis);
  }
  return bridge;
}

function installEmbeddedSideModuleAotDispatcher(native, targetGlobal) {
  const s = native.sideAotExports;
  if (!s || !targetGlobal || typeof targetGlobal !== "object") return;
  if (typeof s.jb_wasm_init === "function") {
    s.jb_wasm_init(0, 0, 0);
  }
  const ensureAlloc = (byteLen) => {
    const aligned = (Math.max(8, byteLen) + 7) & ~7;
    const ptr = Number(s.jb_wasm_arena_alloc(aligned)) >>> 0;
    if (ptr === 0) {
      throw new RangeError("JSB_WASM_AOT_OOM");
    }
    return ptr;
  };
  const encodeArgs = (args) => {
    const argc = args.length;
    const argvPtr = argc > 0 ? ensureAlloc(argc * 24) : 0;
    const writeBacks = [];
    for (let i = 0; i < argc; i += 1) {
      const arg = args[i];
      const cellOff = argvPtr + i * 24;
      let tag = 0;
      let lenField = 0;
      let numField = 0;
      let ptrField = 0;
      if (typeof arg === "number") {
        tag = 1;
        numField = arg;
      } else if (typeof arg === "boolean") {
        tag = 2;
        numField = arg ? 1 : 0;
      } else if (typeof arg === "string") {
        tag = 3;
        const enc = new Uint8Array(arg.length * 3 + 4);
        let pos = 0;
        for (let k = 0; k < arg.length; k += 1) {
          const c = arg.charCodeAt(k);
          if (c < 0x80) enc[pos++] = c;
          else if (c < 0x800) { enc[pos++] = 0xc0 | (c >> 6); enc[pos++] = 0x80 | (c & 0x3f); }
          else { enc[pos++] = 0xe0 | (c >> 12); enc[pos++] = 0x80 | ((c >> 6) & 0x3f); enc[pos++] = 0x80 | (c & 0x3f); }
        }
        lenField = pos;
        if (lenField > 0) {
          ptrField = ensureAlloc(lenField + 1);
          const u8 = native.u8();
          u8.set(enc.subarray(0, lenField), ptrField);
          u8[ptrField + lenField] = 0;
        }
      } else if (ArrayBuffer.isView(arg)) {
        if (arg instanceof Float32Array) tag = 4;
        else if (arg instanceof Float64Array) tag = 5;
        else if (arg instanceof Int32Array) tag = 6;
        else if (arg instanceof Uint32Array) tag = 7;
        else if (arg instanceof Uint8Array || (typeof Uint8ClampedArray === "function" && arg instanceof Uint8ClampedArray)) tag = 8;
        if (tag !== 0) {
          lenField = arg.length;
          const byteLen = arg.byteLength;
          if (byteLen > 0) {
            const liveBuf = native.buffer();
            if (arg.buffer === liveBuf) {
              ptrField = arg.byteOffset;
            } else {
              ptrField = ensureAlloc(byteLen);
              const srcBytes = new Uint8Array(arg.buffer, arg.byteOffset, byteLen);
              new Uint8Array(native.buffer(), ptrField, byteLen).set(srcBytes);
              writeBacks.push({ targetBytes: srcBytes, wasmPtr: ptrField, byteLen });
            }
          }
        }
      }
      const dv = new DataView(native.buffer(), cellOff, 24);
      dv.setUint8(0, tag);
      dv.setUint8(1, 0);
      dv.setUint16(2, 0, true);
      dv.setUint32(4, lenField >>> 0, true);
      dv.setFloat64(8, numField, true);
      dv.setUint32(16, ptrField >>> 0, true);
      dv.setUint32(20, 0, true);
    }
    return { argvPtr, writeBacks };
  };
  const flushWriteBacks = (writeBacks) => {
    const buf = native.buffer();
    for (let i = 0; i < writeBacks.length; i += 1) {
      const wb = writeBacks[i];
      wb.targetBytes.set(new Uint8Array(buf, wb.wasmPtr, wb.byteLen));
    }
  };
  const dispatcher = {
    callSync(slotId, ...args) {
      s.jb_wasm_arena_reset();
      try {
        const { argvPtr, writeBacks } = encodeArgs(args);
        const outResPtr = ensureAlloc(24);
        const rc = s.jb_wasm_dispatch(slotId >>> 0, args.length, argvPtr, outResPtr);
        if (rc !== 0) throw new Error(`JSB_WASM_AOT_DISPATCH_FAILED:${rc}`);
        flushWriteBacks(writeBacks);
        const dv = new DataView(native.buffer(), outResPtr, 24);
        const outTag = dv.getUint8(0);
        if (outTag === 1) return dv.getFloat64(8, true);
        if (outTag === 2) return dv.getFloat64(8, true) !== 0;
        if (outTag === 3) {
          const slen = dv.getUint32(4, true);
          const sptr = dv.getUint32(16, true);
          if (slen === 0 || sptr === 0) return "";
          const bytes = new Uint8Array(native.buffer(), sptr, slen);
          let out = "";
          for (let j = 0; j < bytes.length; j += 1) out += String.fromCharCode(bytes[j]);
          return out;
        }
        return undefined;
      } finally {
        s.jb_wasm_arena_reset();
      }
    },
    parallelRange(slotId, rangeOffset, totalCount, ...args) {
      if (!(totalCount > 0)) return;
      s.jb_wasm_arena_reset();
      try {
        const { argvPtr, writeBacks } = encodeArgs(args);
        const rc = s.jb_wasm_parallel_range(slotId >>> 0, rangeOffset | 0, 0, totalCount | 0, args.length, argvPtr);
        if (rc !== 0) throw new Error(`JSB_WASM_AOT_PARALLEL_FAILED:${rc}`);
        flushWriteBacks(writeBacks);
      } finally {
        s.jb_wasm_arena_reset();
      }
    },
  };
  targetGlobal.__jsb_wasm_aot = dispatcher;
  if (typeof targetGlobal.__jsb_a !== "function") {
    targetGlobal.__jsb_a = (slotId, ...args) => dispatcher.callSync(slotId, ...args);
  }
}

const EMPTY_CALL_ARGS = Object.freeze([]);
const EMPTY_ENCODED_ARGS = Object.freeze([]);
const EMPTY_OUTPUT_ARGS = Object.freeze([]);
const FAST_FRAME_DEPTH_MAX = 8;
const FAST_FRAME_OUT_BYTES = 32;
const FAST_FRAME_STR_CAP = 2048;
const FAST_FRAME_RES_CAP = 2048;
const FAST_FRAME_STRIDE = FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP + FAST_FRAME_RES_CAP; // 4128 (8-byte aligned)

function ensureFastFramePool(native) {
  if (native.fastPoolPtr === 0) {
    const ptr = Number(native.malloc(FAST_FRAME_DEPTH_MAX * FAST_FRAME_STRIDE)) >>> 0;
    if (ptr === 0) {
      throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
    }
    native.fastPoolPtr = ptr;
  }
}

function ensureScratchBuffers(native, requestSize) {
  if (native.scratchRequestPtr === 0 || native.scratchResponsePtr === 0) {
    const targetReqCap = Math.max(requestSize, SCRATCH_REQUEST_POOL_CAP);
    const targetResCap = DEFAULT_RESPONSE_BYTES;
    const reqPtr = native.scratchRequestPtr || (Number(native.malloc(targetReqCap)) >>> 0);
    const resPtr = reqPtr !== 0 ? (native.scratchResponsePtr || (Number(native.malloc(targetResCap)) >>> 0)) : 0;
    if (reqPtr === 0 || resPtr === 0) {
      if (reqPtr !== 0 && reqPtr !== native.scratchRequestPtr) native.free(reqPtr);
      if (resPtr !== 0 && resPtr !== native.scratchResponsePtr) native.free(resPtr);
      throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
    }
    native.scratchRequestPtr = reqPtr;
    native.scratchRequestCap = targetReqCap;
    native.scratchResponsePtr = resPtr;
    native.scratchResponseCap = targetResCap;
  }
  if (native.fastExports && native.fastOutPtr === 0) {
    const outPtr = Number(native.malloc(32)) >>> 0;
    if (outPtr === 0) {
      throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
    }
    native.fastOutPtr = outPtr;
  }
}

function handleLowBits(value) {
  if (typeof value === "bigint") {
    return Number(value & 0xffffffffn) >>> 0;
  }
  return Math.trunc(Number(value || 0)) >>> 0;
}

function handleHighBits(value) {
  if (typeof value === "bigint") {
    return Number((value >> 32n) & 0xffffffffn) >>> 0;
  }
  const num = Math.trunc(Number(value || 0));
  if (num >= 0 && num <= 0x1fffffffffffff) {
    return Math.floor(num / 4294967296) >>> 0;
  }
  const big = BigInt(num);
  return Number((big >> 32n) & 0xffffffffn) >>> 0;
}

function isPlainObjectHandleValue(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    (typeof value.objectHandle === "number" || typeof value.objectHandle === "bigint") &&
    value.__godotType !== "RID" &&
    !value[VARIANT_HANDLE] &&
    value.mode !== "inout",
  );
}

function isPlainFiniteVec3Value(value) {
  if (!value || typeof value !== "object" || value.mode === "inout") {
    return false;
  }
  const gt = value.__godotType;
  if (gt && gt !== "Vector3") {
    return false;
  }
  return isFiniteVec3(value) &&
    !(typeof value.w === "number" && Number.isFinite(value.w)) &&
    !isFiniteColor(value) &&
    typeof value.objectHandle !== "number" &&
    typeof value.objectHandle !== "bigint" &&
    !value[VARIANT_HANDLE];
}

function isPlainFiniteVec2Value(value) {
  if (!value || typeof value !== "object" || value.mode === "inout") {
    return false;
  }
  const gt = value.__godotType;
  if (gt && gt !== "Vector2") {
    return false;
  }
  return isFiniteVec2(value) &&
    !(typeof value.z === "number" && Number.isFinite(value.z)) &&
    !(typeof value.w === "number" && Number.isFinite(value.w)) &&
    !isFiniteColor(value) &&
    typeof value.objectHandle !== "number" &&
    typeof value.objectHandle !== "bigint" &&
    !value[VARIANT_HANDLE];
}

function writeFastStringBytesTo(native, dstPtr, cap, text) {
  const len = text.length;
  if (len === 0) {
    return 0;
  }
  if (len <= 128 && len <= cap) {
    const u8 = native.u8();
    let ascii = true;
    for (let i = 0; i < len; i += 1) {
      const code = text.charCodeAt(i);
      if (code >= 0x80) {
        ascii = false;
        break;
      }
      u8[dstPtr + i] = code;
    }
    if (ascii) {
      return len;
    }
  }
  if (
    SHARED_TEXT_ENCODER &&
    typeof SHARED_TEXT_ENCODER.encodeInto === "function" &&
    len * 3 <= cap
  ) {
    const res = SHARED_TEXT_ENCODER.encodeInto(
      text,
      native.u8().subarray(dstPtr, dstPtr + cap),
    );
    if (res.read === len) {
      return res.written;
    }
  }
  const bytes = encodeUtf8(text);
  if (bytes.length > cap) {
    return -1;
  }
  native.u8().set(bytes, dstPtr);
  return bytes.length;
}

function decodeFastReturn(bridge, native, status, operationLabel, outPtr, resPtr, resCap) {
  const kind = Number(status);
  if (kind === 0) {
    return null;
  }
  if (kind === 1 || kind === 2 || kind === 3) {
    const f64 = (outPtr & 7) === 0 ? native.f64() : null;
    const v0 = f64 ? f64[outPtr >>> 3] : native.view().getFloat64(outPtr, true);
    return kind === 1 ? v0 !== 0 : v0;
  }
  if (kind === 4) {
    if ((outPtr & 7) === 0) {
      const f64 = native.f64();
      const idx = outPtr >>> 3;
      return { x: f64[idx], y: f64[idx + 1] };
    }
    const view = native.view();
    return { x: view.getFloat64(outPtr, true), y: view.getFloat64(outPtr + 8, true) };
  }
  if (kind === 5) {
    if ((outPtr & 7) === 0) {
      const f64 = native.f64();
      const idx = outPtr >>> 3;
      return { x: f64[idx], y: f64[idx + 1], z: f64[idx + 2] };
    }
    const view = native.view();
    return {
      x: view.getFloat64(outPtr, true),
      y: view.getFloat64(outPtr + 8, true),
      z: view.getFloat64(outPtr + 16, true),
    };
  }
  if (kind === 8 || kind === 9 || kind === 10) {
    let f0;
    let f1;
    let f2;
    let f3;
    if ((outPtr & 7) === 0) {
      const f64 = native.f64();
      const idx = outPtr >>> 3;
      f0 = f64[idx];
      f1 = f64[idx + 1];
      f2 = f64[idx + 2];
      f3 = f64[idx + 3];
    } else {
      const view = native.view();
      f0 = view.getFloat64(outPtr, true);
      f1 = view.getFloat64(outPtr + 8, true);
      f2 = view.getFloat64(outPtr + 16, true);
      f3 = view.getFloat64(outPtr + 24, true);
    }
    if (kind === 9) {
      return { __godotType: "Quaternion", x: f0, y: f1, z: f2, w: f3 };
    }
    if (kind === 10) {
      return { r: f0, g: f1, b: f2, a: f3 };
    }
    return { x: f0, y: f1, z: f2, w: f3 };
  }
  if (kind === 6) {
    let lo;
    let hi;
    let cls;
    if ((outPtr & 7) === 0) {
      const f64 = native.f64();
      const idx = outPtr >>> 3;
      lo = f64[idx] >>> 0;
      hi = f64[idx + 1] >>> 0;
      cls = f64[idx + 2] >>> 0;
    } else {
      const view = native.view();
      lo = view.getFloat64(outPtr, true) >>> 0;
      hi = view.getFloat64(outPtr + 8, true) >>> 0;
      cls = view.getFloat64(outPtr + 16, true) >>> 0;
    }
    return bridge.wrapTypedObject(cls, joinUint64(lo, hi));
  }
  if (kind === 11) {
    const byteLen = ((outPtr & 7) === 0 ? native.f64()[outPtr >>> 3] : native.view().getFloat64(outPtr, true)) >>> 0;
    if (byteLen === 0) {
      return "";
    }
    const u8 = native.u8();
    if (byteLen <= 64) {
      let ascii = true;
      for (let i = 0; i < byteLen; i += 1) {
        if (u8[resPtr + i] >= 0x80) {
          ascii = false;
          break;
        }
      }
      if (ascii) {
        let out = "";
        for (let i = 0; i < byteLen; i += 1) {
          out += String.fromCharCode(u8[resPtr + i]);
        }
        return out;
      }
    }
    return decodeUtf8(u8.subarray(resPtr, resPtr + byteLen));
  }
  if (kind === 7) {
    return decodeCallResponseValue(bridge, native, resPtr, resCap);
  }
  if (kind === -10) {
    return handleDispatchContinuation(bridge, native, resPtr, resCap, EMPTY_CALL_ARGS, true);
  }
  assertNativeStatus(kind, operationLabel);
  return null;
}

function dispatchFastConstruct(bridge, native, classId) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_construct(
      bridge.runtimeId,
      Number(classId) >>> 0,
      outPtr,
    );
    return decodeFastReturn(bridge, native, status, "typed construct fast", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function dispatchFastCall0(bridge, native, classId, methodId, objectHandle) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_call_0(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(methodId) >>> 0,
      handleLowBits(objectHandle),
      handleHighBits(objectHandle),
      outPtr,
      resPtr,
      FAST_FRAME_RES_CAP,
    );
    return decodeFastReturn(bridge, native, status, "typed method fast call_0", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function tryDispatchFastCall1(bridge, native, classId, methodId, objectHandle, arg0) {
  const fast = native.fastExports;
  if (typeof arg0 === "boolean" && fast.godottsx_web_fast_call_bool1) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_call_bool1(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(methodId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        arg0 ? 1 : 0,
        outPtr,
        resPtr,
        FAST_FRAME_RES_CAP,
      );
      return decodeFastReturn(bridge, native, status, "typed method fast call_bool1", outPtr, resPtr, FAST_FRAME_RES_CAP);
    } finally {
      native.fastDepth = d;
    }
  }
  if (typeof arg0 === "number" && Number.isFinite(arg0) && fast.godottsx_web_fast_call_num1) {
    const isInt = Number.isInteger(arg0);
    if (!isInt || Number.isSafeInteger(arg0)) {
      ensureFastFramePool(native);
      const d = native.fastDepth;
      const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
      const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
      native.fastDepth = d + 1;
      try {
        const status = fast.godottsx_web_fast_call_num1(
          bridge.runtimeId,
          Number(classId) >>> 0,
          Number(methodId) >>> 0,
          handleLowBits(objectHandle),
          handleHighBits(objectHandle),
          arg0,
          isInt ? 1 : 0,
          outPtr,
          resPtr,
          FAST_FRAME_RES_CAP,
        );
        return decodeFastReturn(bridge, native, status, "typed method fast call_num1", outPtr, resPtr, FAST_FRAME_RES_CAP);
      } finally {
        native.fastDepth = d;
      }
    }
  }
  if (typeof arg0 === "string" && fast.godottsx_web_fast_call_str1) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const strPtr = outPtr + FAST_FRAME_OUT_BYTES;
    const resPtr = strPtr + FAST_FRAME_STR_CAP;
    const byteLen = writeFastStringBytesTo(native, strPtr, FAST_FRAME_STR_CAP, arg0);
    if (byteLen >= 0) {
      native.fastDepth = d + 1;
      try {
        const status = fast.godottsx_web_fast_call_str1(
          bridge.runtimeId,
          Number(classId) >>> 0,
          Number(methodId) >>> 0,
          handleLowBits(objectHandle),
          handleHighBits(objectHandle),
          byteLen > 0 ? strPtr : 0,
          byteLen,
          outPtr,
          resPtr,
          FAST_FRAME_RES_CAP,
        );
        return decodeFastReturn(bridge, native, status, "typed method fast call_str1", outPtr, resPtr, FAST_FRAME_RES_CAP);
      } finally {
        native.fastDepth = d;
      }
    }
  }
  if (isPlainObjectHandleValue(arg0) && fast.godottsx_web_fast_call_obj1) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_call_obj1(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(methodId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        Number(arg0.classId || 0) >>> 0,
        handleLowBits(arg0.objectHandle),
        handleHighBits(arg0.objectHandle),
        outPtr,
        resPtr,
        FAST_FRAME_RES_CAP,
      );
      return decodeFastReturn(bridge, native, status, "typed method fast call_obj1", outPtr, resPtr, FAST_FRAME_RES_CAP);
    } finally {
      native.fastDepth = d;
    }
  }
  if (isPlainFiniteVec3Value(arg0) && fast.godottsx_web_fast_call_vec3) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_call_vec3(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(methodId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        arg0.x,
        arg0.y,
        arg0.z,
        outPtr,
        resPtr,
        FAST_FRAME_RES_CAP,
      );
      return decodeFastReturn(bridge, native, status, "typed method fast call_vec3", outPtr, resPtr, FAST_FRAME_RES_CAP);
    } finally {
      native.fastDepth = d;
    }
  }
  if (isPlainFiniteVec2Value(arg0) && fast.godottsx_web_fast_call_vec2) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_call_vec2(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(methodId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        arg0.x,
        arg0.y,
        outPtr,
        resPtr,
        FAST_FRAME_RES_CAP,
      );
      return decodeFastReturn(bridge, native, status, "typed method fast call_vec2", outPtr, resPtr, FAST_FRAME_RES_CAP);
    } finally {
      native.fastDepth = d;
    }
  }
  return FAST_UNHANDLED;
}

function tryDispatchFastCall2(bridge, native, classId, methodId, objectHandle, arg0, arg1) {
  const fast = native.fastExports;
  if (typeof arg0 === "string" && isPlainObjectHandleValue(arg1) && fast.godottsx_web_fast_call_str_obj) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const strPtr = outPtr + FAST_FRAME_OUT_BYTES;
    const resPtr = strPtr + FAST_FRAME_STR_CAP;
    const byteLen = writeFastStringBytesTo(native, strPtr, FAST_FRAME_STR_CAP, arg0);
    if (byteLen >= 0) {
      native.fastDepth = d + 1;
      try {
        const status = fast.godottsx_web_fast_call_str_obj(
          bridge.runtimeId,
          Number(classId) >>> 0,
          Number(methodId) >>> 0,
          handleLowBits(objectHandle),
          handleHighBits(objectHandle),
          byteLen > 0 ? strPtr : 0,
          byteLen,
          Number(arg1.classId || 0) >>> 0,
          handleLowBits(arg1.objectHandle),
          handleHighBits(arg1.objectHandle),
          outPtr,
          resPtr,
          FAST_FRAME_RES_CAP,
        );
        return decodeFastReturn(bridge, native, status, "typed method fast call_str_obj", outPtr, resPtr, FAST_FRAME_RES_CAP);
      } finally {
        native.fastDepth = d;
      }
    }
  }
  if (
    typeof arg0 === "number" &&
    typeof arg1 === "number" &&
    Number.isFinite(arg0) &&
    Number.isFinite(arg1) &&
    fast.godottsx_web_fast_call_num2
  ) {
    const a0Int = Number.isInteger(arg0);
    const a1Int = Number.isInteger(arg1);
    if ((!a0Int || Number.isSafeInteger(arg0)) && (!a1Int || Number.isSafeInteger(arg1))) {
      ensureFastFramePool(native);
      const d = native.fastDepth;
      const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
      const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
      native.fastDepth = d + 1;
      try {
        const status = fast.godottsx_web_fast_call_num2(
          bridge.runtimeId,
          Number(classId) >>> 0,
          Number(methodId) >>> 0,
          handleLowBits(objectHandle),
          handleHighBits(objectHandle),
          arg0,
          a0Int ? 1 : 0,
          arg1,
          a1Int ? 1 : 0,
          outPtr,
          resPtr,
          FAST_FRAME_RES_CAP,
        );
        return decodeFastReturn(bridge, native, status, "typed method fast call_num2", outPtr, resPtr, FAST_FRAME_RES_CAP);
      } finally {
        native.fastDepth = d;
      }
    }
  }
  if (isPlainFiniteVec3Value(arg0) && isPlainFiniteVec3Value(arg1) && fast.godottsx_web_fast_call_vec3_2) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
    const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_call_vec3_2(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(methodId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        arg0.x,
        arg0.y,
        arg0.z,
        arg1.x,
        arg1.y,
        arg1.z,
        outPtr,
        resPtr,
        FAST_FRAME_RES_CAP,
      );
      return decodeFastReturn(bridge, native, status, "typed method fast call_vec3_2", outPtr, resPtr, FAST_FRAME_RES_CAP);
    } finally {
      native.fastDepth = d;
    }
  }
  return FAST_UNHANDLED;
}

function dispatchFastGetProp(bridge, native, classId, propId, objectHandle) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_get_prop(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(propId) >>> 0,
      handleLowBits(objectHandle),
      handleHighBits(objectHandle),
      outPtr,
      resPtr,
      FAST_FRAME_RES_CAP,
    );
    return decodeFastReturn(bridge, native, status, "typed property fast get", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function tryDispatchFastSetProp(bridge, native, classId, propId, objectHandle, value) {
  const fast = native.fastExports;
  if (typeof value === "boolean" && fast.godottsx_web_fast_set_bool) {
    const status = fast.godottsx_web_fast_set_bool(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(propId) >>> 0,
      handleLowBits(objectHandle),
      handleHighBits(objectHandle),
      value ? 1 : 0,
    );
    assertNativeStatus(status, "typed property fast set_bool");
    return 0;
  }
  if (typeof value === "number" && fast.godottsx_web_fast_set_number) {
    if (!Number.isFinite(value)) {
      return FAST_UNHANDLED;
    }
    const isInt = Number.isInteger(value);
    if (isInt && !Number.isSafeInteger(value)) {
      return FAST_UNHANDLED;
    }
    const status = fast.godottsx_web_fast_set_number(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(propId) >>> 0,
      handleLowBits(objectHandle),
      handleHighBits(objectHandle),
      value,
      isInt ? 1 : 0,
    );
    assertNativeStatus(status, "typed property fast set_number");
    return 0;
  }
  if (typeof value === "string" && fast.godottsx_web_fast_set_str && native.fastDepth < FAST_FRAME_DEPTH_MAX) {
    ensureFastFramePool(native);
    const d = native.fastDepth;
    const strPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE + FAST_FRAME_OUT_BYTES;
    const byteLen = writeFastStringBytesTo(native, strPtr, FAST_FRAME_STR_CAP, value);
    if (byteLen < 0) {
      return FAST_UNHANDLED;
    }
    native.fastDepth = d + 1;
    try {
      const status = fast.godottsx_web_fast_set_str(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        byteLen > 0 ? strPtr : 0,
        byteLen,
      );
      assertNativeStatus(status, "typed property fast set_str");
      return 0;
    } finally {
      native.fastDepth = d;
    }
  }
  if (isPlainObjectHandleValue(value) && fast.godottsx_web_fast_set_obj) {
    const status = fast.godottsx_web_fast_set_obj(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(propId) >>> 0,
      handleLowBits(objectHandle),
      handleHighBits(objectHandle),
      Number(value.classId || 0) >>> 0,
      handleLowBits(value.objectHandle),
      handleHighBits(value.objectHandle),
    );
    assertNativeStatus(status, "typed property fast set_obj");
    return 0;
  }
  if (value && typeof value === "object" && value.mode !== "inout") {
    const gt = value.__godotType;
    if (
      (gt === "Vector3" || !gt) &&
      typeof value.x === "number" &&
      typeof value.y === "number" &&
      typeof value.z === "number" &&
      value.w === undefined &&
      value.r === undefined &&
      value.objectHandle === undefined &&
      !value[VARIANT_HANDLE] &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y) &&
      Number.isFinite(value.z) &&
      fast.godottsx_web_fast_set_vec3
    ) {
      const status = fast.godottsx_web_fast_set_vec3(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.x,
        value.y,
        value.z,
      );
      assertNativeStatus(status, "typed property fast set_vec3");
      return 0;
    }
    if (!gt && isFiniteColor(value) && fast.godottsx_web_fast_set_vec4) {
      const status = fast.godottsx_web_fast_set_vec4(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.r,
        value.g,
        value.b,
        Number.isFinite(value.a) ? value.a : 1,
        2,
      );
      assertNativeStatus(status, "typed property fast set_color");
      return 0;
    }
    if (gt === "Color" && isFiniteColor(value) && fast.godottsx_web_fast_set_vec4) {
      const status = fast.godottsx_web_fast_set_vec4(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.r,
        value.g,
        value.b,
        Number.isFinite(value.a) ? value.a : 1,
        2,
      );
      assertNativeStatus(status, "typed property fast set_color");
      return 0;
    }
    if ((gt === "Quaternion" || gt === "Vector4" || !gt) && isFiniteVec4(value) && !isFiniteColor(value) && fast.godottsx_web_fast_set_vec4) {
      const status = fast.godottsx_web_fast_set_vec4(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.x,
        value.y,
        value.z,
        value.w,
        gt === "Quaternion" ? 1 : 0,
      );
      assertNativeStatus(status, "typed property fast set_vec4");
      return 0;
    }
    if (isPlainFiniteVec3Value(value) && fast.godottsx_web_fast_set_vec3) {
      const status = fast.godottsx_web_fast_set_vec3(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.x,
        value.y,
        value.z,
      );
      assertNativeStatus(status, "typed property fast set_vec3");
      return 0;
    }
    if (isPlainFiniteVec2Value(value) && fast.godottsx_web_fast_set_vec2) {
      const status = fast.godottsx_web_fast_set_vec2(
        bridge.runtimeId,
        Number(classId) >>> 0,
        Number(propId) >>> 0,
        handleLowBits(objectHandle),
        handleHighBits(objectHandle),
        value.x,
        value.y,
      );
      assertNativeStatus(status, "typed property fast set_vec2");
      return 0;
    }
  }
  return FAST_UNHANDLED;
}

function dispatchFastSingleton0(bridge, native, classId, methodId) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_singleton_0(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(methodId) >>> 0,
      outPtr,
      resPtr,
      FAST_FRAME_RES_CAP,
    );
    return decodeFastReturn(bridge, native, status, "typed singleton fast 0", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function tryDispatchFastSingletonStr1(bridge, native, classId, methodId, arg0) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const strPtr = outPtr + FAST_FRAME_OUT_BYTES;
  const resPtr = strPtr + FAST_FRAME_STR_CAP;
  const byteLen = writeFastStringBytesTo(native, strPtr, FAST_FRAME_STR_CAP, arg0);
  if (byteLen < 0) {
    return FAST_UNHANDLED;
  }
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_singleton_str1(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(methodId) >>> 0,
      byteLen > 0 ? strPtr : 0,
      byteLen,
      outPtr,
      resPtr,
      FAST_FRAME_RES_CAP,
    );
    return decodeFastReturn(bridge, native, status, "typed singleton fast str1", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function dispatchFastSingletonInt1(bridge, native, classId, methodId, arg0) {
  ensureFastFramePool(native);
  const d = native.fastDepth;
  const outPtr = native.fastPoolPtr + d * FAST_FRAME_STRIDE;
  const resPtr = outPtr + FAST_FRAME_OUT_BYTES + FAST_FRAME_STR_CAP;
  native.fastDepth = d + 1;
  try {
    const status = native.fastExports.godottsx_web_fast_singleton_int1(
      bridge.runtimeId,
      Number(classId) >>> 0,
      Number(methodId) >>> 0,
      arg0 | 0,
      outPtr,
      resPtr,
      FAST_FRAME_RES_CAP,
    );
    return decodeFastReturn(bridge, native, status, "typed singleton fast int1", outPtr, resPtr, FAST_FRAME_RES_CAP);
  } finally {
    native.fastDepth = d;
  }
}

function handleDispatchContinuation(bridge, native, responsePointer, responseSize, args, valueOnly) {
  const continuation = readResizeResponse(native.view(), responsePointer, responseSize);
  const resumedPointer = Number(native.malloc(continuation.requiredBytes)) >>> 0;
  if (resumedPointer === 0) {
    native.exports.godottsx_typed_abi_discard_v2(bridge.runtimeId, continuation.continuationId);
    throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
  }
  let resumed = false;
  try {
    native.u8().fill(0, resumedPointer, resumedPointer + continuation.requiredBytes);
    const resumeStatus = native.exports.godottsx_typed_abi_resume_v2(
      bridge.runtimeId,
      continuation.continuationId,
      resumedPointer,
      continuation.requiredBytes,
    );
    assertNativeStatus(resumeStatus, "typed method dispatch continuation");
    resumed = true;
    return valueOnly
      ? decodeCallResponseValue(bridge, native, resumedPointer, continuation.requiredBytes)
      : decodeCallResponse(bridge, native, resumedPointer, continuation.requiredBytes, args);
  } finally {
    if (!resumed) {
      native.exports.godottsx_typed_abi_discard_v2(bridge.runtimeId, continuation.continuationId);
    }
    native.free(resumedPointer);
  }
}

function dispatchCall(bridge, native, operation, classId, memberId, objectHandle, args, valueOnly = false) {
  if (!Array.isArray(args) || args.length > TYPED_ABI_V2_MAX_ARGS) {
    throw new RangeError(`JSB_TYPED_ABI_COUNT_LIMIT: maximum argument count is ${TYPED_ABI_V2_MAX_ARGS}.`);
  }
  const argCount = args.length;
  let encoded = EMPTY_ENCODED_ARGS;
  let payloadBytes = 0;
  if (argCount > 0) {
    const argumentTags = resolveArgumentTags(bridge.typedObjectModel, operation, classId, memberId);
    encoded = new Array(argCount);
    for (let index = 0; index < argCount; index += 1) {
      const entry = encodeJsValue(args[index], argumentTags[index] || "");
      encoded[index] = entry;
      if (entry.payloadBytes) {
        payloadBytes += entry.payloadBytes.length;
      }
    }
  }
  const requestSize = DISPATCH_REQUEST_BYTES + argCount * VALUE_DESCRIPTOR_BYTES + payloadBytes;
  const responseSize = Math.max(DEFAULT_RESPONSE_BYTES, RESPONSE_HEADER_BYTES + VALUE_DESCRIPTOR_BYTES + argCount * MUTATION_RECORD_BYTES);
  const useScratch = !native.scratchBusy && requestSize <= SCRATCH_REQUEST_POOL_CAP && responseSize <= DEFAULT_RESPONSE_BYTES;
  let requestPointer = 0;
  let responsePointer = 0;
  if (useScratch) {
    ensureScratchBuffers(native, requestSize);
    requestPointer = native.scratchRequestPtr;
    responsePointer = native.scratchResponsePtr;
    native.scratchBusy = true;
  } else {
    requestPointer = Number(native.malloc(requestSize)) >>> 0;
    responsePointer = Number(native.malloc(responseSize)) >>> 0;
    if (requestPointer === 0 || responsePointer === 0) {
      if (requestPointer !== 0) native.free(requestPointer);
      if (responsePointer !== 0) native.free(responsePointer);
      throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
    }
  }
  try {
    const u8 = native.u8();
    u8.fill(0, requestPointer, requestPointer + requestSize);
    u8.fill(0, responsePointer, responsePointer + Math.min(responseSize, RESPONSE_HEADER_BYTES));
    const view = native.view();
    writeDispatchHeader(view, requestPointer, bridge.runtimeId, operation, classId, memberId, objectHandle, argCount);
    let payloadOffset = DISPATCH_REQUEST_BYTES + argCount * VALUE_DESCRIPTOR_BYTES;
    for (let index = 0; index < argCount; index += 1) {
      payloadOffset = writeValueDescriptor(
        view,
        requestPointer,
        DISPATCH_REQUEST_BYTES + index * VALUE_DESCRIPTOR_BYTES,
        encoded[index],
        payloadOffset,
        u8,
      );
    }
    const status = native.exports.godottsx_typed_abi_dispatch_v2(
      bridge.runtimeId,
      requestPointer,
      requestSize,
      responsePointer,
      responseSize,
    );
    if (Number(status) === -10) {
      return handleDispatchContinuation(bridge, native, responsePointer, responseSize, args, valueOnly);
    }
    assertNativeStatus(status, "typed method dispatch");
    return valueOnly
      ? decodeCallResponseValue(bridge, native, responsePointer, responseSize)
      : decodeCallResponse(bridge, native, responsePointer, responseSize, args);
  } finally {
    if (useScratch) {
      native.scratchBusy = false;
    } else {
      native.free(responsePointer);
      native.free(requestPointer);
    }
  }
}

function dispatchContainerBatch(bridge, native, write, operations) {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > TYPED_ABI_V2_MAX_BATCH) {
    throw new RangeError(`JSB_TYPED_ABI_COUNT_LIMIT: container batch must contain 1-${TYPED_ABI_V2_MAX_BATCH} operations.`);
  }
  const encoded = operations.map(operation => {
    const createPacked = operation.operation === CONTAINER_OPERATION.CREATE_PACKED;
    const createContainer = operation.operation === CONTAINER_OPERATION.CREATE_CONTAINER;
    const creates = createPacked || createContainer;
    const handle = creates
      ? { runtimeId: 0, slot: 0, generation: 0, kind: 0 }
      : operation.internalHandle
        ? normalizeVariantHandle(operation.internalHandle)
        : getHandle(operation.container);
    const containerKind = createContainer ? normalizeContainerKind(operation.containerKind) : 0;
    const packedWireKind = createPacked || handle.kind === 4
      ? normalizePackedWireKind(operation.packedWireKind)
      : 0;
    const value = encodeJsValue(operation.value, packedWireKindToTag(packedWireKind));
    if (createPacked && value.kind !== packedWireKind) {
      throw new TypeError("JSB_TYPE_MISMATCH: PackedArray create 的快照类型与 wire kind 不一致。");
    }
    return {
      source: operation,
      handle,
      containerKind,
      packedWireKind,
      key: encodeJsValue(operation.key, ""),
      value,
    };
  });
  const stringBytes = encoded.reduce(
    (total, entry) => total + (entry.key.payloadBytes?.length || 0) + (entry.value.payloadBytes?.length || 0),
    0,
  );
  const requestSize = CONTAINER_BATCH_HEADER_BYTES + encoded.length * CONTAINER_OPERATION_BYTES + stringBytes;
  const responseSize = Math.max(DEFAULT_RESPONSE_BYTES, RESPONSE_HEADER_BYTES + encoded.length * VALUE_DESCRIPTOR_BYTES);
  return withNativeBuffers(native, requestSize, responseSize, (requestPointer, responsePointer) => {
    const view = native.view();
    view.setUint32(requestPointer, TYPED_ABI_V2_MAGIC, true);
    view.setUint32(requestPointer + 4, TYPED_ABI_V2_VERSION, true);
    view.setUint32(requestPointer + 8, bridge.runtimeId, true);
    view.setUint32(requestPointer + 12, encoded.length, true);
    view.setUint32(requestPointer + 16, CONTAINER_BATCH_HEADER_BYTES, true);
    let payloadOffset = CONTAINER_BATCH_HEADER_BYTES + encoded.length * CONTAINER_OPERATION_BYTES;
    for (let index = 0; index < encoded.length; index += 1) {
      const entry = encoded[index];
      const base = requestPointer + CONTAINER_BATCH_HEADER_BYTES + index * CONTAINER_OPERATION_BYTES;
      view.setUint32(base, Number(entry.source.operation) >>> 0, true);
      view.setUint32(base + 4, entry.containerKind || entry.packedWireKind || index, true);
      view.setUint32(base + 8, entry.handle.runtimeId, true);
      view.setUint32(base + 12, entry.handle.slot, true);
      view.setUint32(base + 16, entry.handle.generation, true);
      view.setUint32(base + 20, entry.handle.kind, true);
      payloadOffset = writeValueDescriptor(view, requestPointer, CONTAINER_BATCH_HEADER_BYTES + index * CONTAINER_OPERATION_BYTES + 24, entry.key, payloadOffset);
      payloadOffset = writeValueDescriptor(view, requestPointer, CONTAINER_BATCH_HEADER_BYTES + index * CONTAINER_OPERATION_BYTES + 88, entry.value, payloadOffset);
    }
    const nativeFunction = write
      ? native.exports.godottsx_typed_container_batch_write
      : native.exports.godottsx_typed_container_batch_read;
    const status = nativeFunction(bridge.runtimeId, requestPointer, requestSize, responsePointer, responseSize);
    return decodeNativeResponse(
      native,
      bridge.runtimeId,
      status,
      responsePointer,
      responseSize,
      (resolvedPointer, resolvedSize) => {
        const response = readResponseHeader(native.view(), resolvedPointer, resolvedSize);
        const values = [];
        for (let index = 0; index < operations.length; index += 1) {
          values.push(decodeValueDescriptor(
            bridge,
            native,
            resolvedPointer,
            resolvedSize,
            response.bytesWritten,
            response.valueOffset + index * VALUE_DESCRIPTOR_BYTES,
          ));
        }
        return values;
      },
      write ? "container batch write" : "container batch read",
    );
  });
}

function resolveNativeContract(module) {
  if (!module || typeof module !== "object") {
    throw new Error("JSB_TYPED_ABI_CAPABILITY_MISSING: WASM module is not installed.");
  }
  const roots = [module, module.asm].filter(Boolean);
  const exports = {};
  for (const name of REQUIRED_EXPORTS) {
    const candidate = roots.map(root => root[name] || root[`_${name}`]).find(value => typeof value === "function");
    if (!candidate) {
      throw new Error(`JSB_TYPED_ABI_CAPABILITY_MISSING: ${name}.`);
    }
    exports[name] = candidate;
  }
  const fastExports = {};
  let hasAnyFastExport = false;
  for (const name of OPTIONAL_FAST_EXPORTS) {
    for (let i = 0; i < roots.length; i += 1) {
      const root = roots[i];
      const fn = root[name] || root[`_${name}`];
      if (typeof fn === "function") {
        fastExports[name] = fn;
        hasAnyFastExport = true;
        break;
      }
    }
  }
  const malloc = roots.map(root => root._malloc || root.malloc).find(value => typeof value === "function");
  const free = roots.map(root => root._free || root.free).find(value => typeof value === "function");
  if (!malloc || !free) {
    throw new Error("JSB_TYPED_ABI_CAPABILITY_MISSING: _malloc/_free.");
  }
  const wasmMemory = [module.wasmMemory, module.memory, module.asm?.memory, module.mainModule?.wasmMemory]
    .find(isWasmMemoryLike);
  const readLiveBuffer = () => {
    if (wasmMemory && isWasmRawBuffer(wasmMemory.buffer)) return wasmMemory.buffer;
    const liveHeap = module.mainModule?.HEAPU8 || module.HEAPU8 || module.HEAP8 || module.HEAP32;
    if (liveHeap && isWasmRawBuffer(liveHeap.buffer)) {
      return liveHeap.buffer;
    }
    const fallback = module.wasmMemory || module.memory;
    if (isWasmRawBuffer(fallback)) return fallback;
    return null;
  };
  const initialBuffer = readLiveBuffer();
  if (!isWasmRawBuffer(initialBuffer)) {
    throw new Error("JSB_TYPED_ABI_CAPABILITY_MISSING: WebAssembly.Memory/HEAPU8.");
  }
  let cachedBuffer = initialBuffer;
  let cachedView = new DataView(initialBuffer);
  let cachedU8 = new Uint8Array(initialBuffer);
  let cachedF64 = initialBuffer.byteLength % 8 === 0 ? new Float64Array(initialBuffer) : null;
  const syncToBuffer = (live) => {
    cachedBuffer = live;
    cachedView = new DataView(live);
    cachedU8 = new Uint8Array(live);
    cachedF64 = live.byteLength % 8 === 0 ? new Float64Array(live) : null;
  };
  const refreshMemoryWrappers = () => {
    if (wasmMemory) {
      const live = wasmMemory.buffer;
      if (live === cachedBuffer) {
        return;
      }
      if (isWasmRawBuffer(live)) {
        syncToBuffer(live);
        return;
      }
    }
    const live = readLiveBuffer() || initialBuffer;
    if (live !== cachedBuffer) {
      syncToBuffer(live);
    }
  };
  const aotDispatch = roots.map(root => root.jb_wasm_dispatch || root._jb_wasm_dispatch).find(v => typeof v === "function");
  const aotReset = roots.map(root => root.jb_wasm_arena_reset || root._jb_wasm_arena_reset).find(v => typeof v === "function");
  const aotAlloc = roots.map(root => root.jb_wasm_arena_alloc || root._jb_wasm_arena_alloc).find(v => typeof v === "function");
  const aotParallel = roots.map(root => root.jb_wasm_parallel_range || root._jb_wasm_parallel_range).find(v => typeof v === "function");
  const aotInit = roots.map(root => root.jb_wasm_init || root._jb_wasm_init).find(v => typeof v === "function");
  const sideAotExports = aotDispatch && aotReset && aotAlloc && aotParallel
    ? {
        jb_wasm_init: aotInit || null,
        jb_wasm_arena_reset: aotReset,
        jb_wasm_arena_alloc: aotAlloc,
        jb_wasm_dispatch: aotDispatch,
        jb_wasm_parallel_range: aotParallel,
      }
    : null;
  return {
    exports,
    fastExports: hasAnyFastExport ? fastExports : null,
    sideAotExports,
    wasmMemory: wasmMemory || null,
    malloc,
    free,
    fastOutPtr: 0,
    fastPoolPtr: 0,
    fastDepth: 0,
    scratchRequestPtr: 0,
    scratchRequestCap: 0,
    scratchResponsePtr: 0,
    scratchResponseCap: 0,
    scratchBusy: false,
    buffer() {
      if (wasmMemory) {
        const live = wasmMemory.buffer;
        if (live === cachedBuffer) return cachedBuffer;
      }
      refreshMemoryWrappers();
      return cachedBuffer;
    },
    view() {
      if (wasmMemory) {
        const live = wasmMemory.buffer;
        if (live === cachedBuffer) return cachedView;
      }
      refreshMemoryWrappers();
      return cachedView;
    },
    u8() {
      if (wasmMemory) {
        const live = wasmMemory.buffer;
        if (live === cachedBuffer) return cachedU8;
      }
      refreshMemoryWrappers();
      return cachedU8;
    },
    f64() {
      if (wasmMemory) {
        const live = wasmMemory.buffer;
        if (live === cachedBuffer) return cachedF64;
      }
      refreshMemoryWrappers();
      return cachedF64;
    },
  };
}

function isWasmRawBuffer(candidate) {
  if (!candidate || typeof candidate !== "object" || typeof candidate.byteLength !== "number" || candidate.byteLength <= 0) {
    return false;
  }
  if (typeof ArrayBuffer !== "undefined" && candidate instanceof ArrayBuffer) return true;
  if (typeof SharedArrayBuffer !== "undefined" && candidate instanceof SharedArrayBuffer) return true;
  const tag = Object.prototype.toString.call(candidate);
  return tag === "[object ArrayBuffer]" || tag === "[object SharedArrayBuffer]";
}

function isWasmMemoryLike(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  if (typeof WebAssembly !== "undefined" && WebAssembly.Memory && candidate instanceof WebAssembly.Memory) return true;
  return isWasmRawBuffer(candidate.buffer);
}

const SCRATCH_REQUEST_POOL_CAP = 16384;

function withNativeBuffers(native, requestSize, responseSize, callback) {
  if (!native.scratchBusy && requestSize <= SCRATCH_REQUEST_POOL_CAP && responseSize <= DEFAULT_RESPONSE_BYTES) {
    if (native.scratchRequestPtr === 0 || native.scratchResponsePtr === 0) {
      const targetReqCap = Math.max(requestSize, SCRATCH_REQUEST_POOL_CAP);
      const targetResCap = DEFAULT_RESPONSE_BYTES;
      const reqPtr = native.scratchRequestPtr || (Number(native.malloc(targetReqCap)) >>> 0);
      const resPtr = reqPtr !== 0 ? (native.scratchResponsePtr || (Number(native.malloc(targetResCap)) >>> 0)) : 0;
      if (reqPtr === 0 || resPtr === 0) {
        if (reqPtr !== 0 && reqPtr !== native.scratchRequestPtr) native.free(reqPtr);
        if (resPtr !== 0 && resPtr !== native.scratchResponsePtr) native.free(resPtr);
        throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
      }
      native.scratchRequestPtr = reqPtr;
      native.scratchRequestCap = targetReqCap;
      native.scratchResponsePtr = resPtr;
      native.scratchResponseCap = targetResCap;
    }
    native.scratchBusy = true;
    try {
      const u8 = typeof native.u8 === "function" ? native.u8() : new Uint8Array(native.buffer());
      u8.fill(0, native.scratchRequestPtr, native.scratchRequestPtr + requestSize);
      u8.fill(0, native.scratchResponsePtr, native.scratchResponsePtr + Math.min(responseSize, RESPONSE_HEADER_BYTES));
      return callback(native.scratchRequestPtr, native.scratchResponsePtr);
    } finally {
      native.scratchBusy = false;
    }
  }
  const requestPointer = Number(native.malloc(requestSize)) >>> 0;
  const responsePointer = Number(native.malloc(responseSize)) >>> 0;
  if (requestPointer === 0 || responsePointer === 0) {
    if (requestPointer !== 0) native.free(requestPointer);
    if (responsePointer !== 0) native.free(responsePointer);
    throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
  }
  try {
    const u8 = typeof native.u8 === "function" ? native.u8() : new Uint8Array(native.buffer());
    u8.fill(0, requestPointer, requestPointer + requestSize);
    u8.fill(0, responsePointer, responsePointer + Math.min(responseSize, RESPONSE_HEADER_BYTES));
    return callback(requestPointer, responsePointer);
  } finally {
    native.free(responsePointer);
    native.free(requestPointer);
  }
}

function decodeNativeResponse(native, runtimeId, status, responsePointer, responseSize, decode, operation) {
  if (Number(status) !== -10) {
    assertNativeStatus(status, operation);
    return decode(responsePointer, responseSize);
  }
  const continuation = readResizeResponse(native.view(), responsePointer, responseSize);
  const resumedPointer = Number(native.malloc(continuation.requiredBytes)) >>> 0;
  if (resumedPointer === 0) {
    native.exports.godottsx_typed_abi_discard_v2(runtimeId, continuation.continuationId);
    throw new Error("JSB_TYPED_ABI_ALLOCATION_FAILED");
  }
  let resumed = false;
  try {
    new Uint8Array(native.buffer(), resumedPointer, continuation.requiredBytes).fill(0);
    const resumeStatus = native.exports.godottsx_typed_abi_resume_v2(
      runtimeId,
      continuation.continuationId,
      resumedPointer,
      continuation.requiredBytes,
    );
    assertNativeStatus(resumeStatus, `${operation} continuation`);
    resumed = true;
    return decode(resumedPointer, continuation.requiredBytes);
  } finally {
    if (!resumed) {
      native.exports.godottsx_typed_abi_discard_v2(runtimeId, continuation.continuationId);
    }
    native.free(resumedPointer);
  }
}

function readResizeResponse(view, responsePointer, responseSize) {
  if (responseSize < RESPONSE_HEADER_BYTES || view.getUint32(responsePointer, true) !== TYPED_ABI_V2_MAGIC) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: invalid resize response header.");
  }
  const version = view.getUint32(responsePointer + 4, true);
  const status = view.getInt32(responsePointer + 8, true);
  const requiredBytes = view.getUint32(responsePointer + 16, true);
  const continuationId = view.getUint32(responsePointer + 20, true);
  if (version !== TYPED_ABI_V2_VERSION || status !== -10) {
    throw new Error("JSB_TYPED_ABI_VERSION_MISMATCH: invalid resize response contract.");
  }
  if (requiredBytes <= responseSize || requiredBytes > MAX_RESPONSE_BYTES || continuationId === 0) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: invalid resize response bounds.");
  }
  return { requiredBytes, continuationId };
}

function writeUint64(view, offset, value) {
  if (typeof value === "bigint") {
    view.setUint32(offset, Number(value & 0xffffffffn), true);
    view.setUint32(offset + 4, Number((value >> 32n) & 0xffffffffn), true);
    return;
  }
  const num = Math.trunc(Number(value || 0));
  if (num >= 0 && num <= 0x1fffffffffffff) {
    view.setUint32(offset, num >>> 0, true);
    view.setUint32(offset + 4, Math.floor(num / 4294967296) >>> 0, true);
    return;
  }
  const big = BigInt(num);
  view.setUint32(offset, Number(big & 0xffffffffn), true);
  view.setUint32(offset + 4, Number((big >> 32n) & 0xffffffffn), true);
}

function writeDispatchHeader(view, pointer, runtimeId, operation, classId, memberId, objectHandle, argumentCount) {
  view.setUint32(pointer, TYPED_ABI_V2_MAGIC, true);
  view.setUint32(pointer + 4, TYPED_ABI_V2_VERSION, true);
  view.setUint32(pointer + 8, runtimeId >>> 0, true);
  view.setUint32(pointer + 12, operation >>> 0, true);
  view.setUint32(pointer + 16, Number(classId) >>> 0, true);
  view.setUint32(pointer + 20, Number(memberId) >>> 0, true);
  writeUint64(view, pointer + 24, objectHandle);
  view.setUint32(pointer + 32, argumentCount >>> 0, true);
  view.setUint32(pointer + 36, DISPATCH_REQUEST_BYTES, true);
}

function encodeJsValue(source, expectedTag = "") {
  let value = source;
  let flags = ARG_FLAGS.INPUT | ARG_FLAGS.SNAPSHOT;
  if (source && typeof source === "object" && source.mode === "inout" && Object.prototype.hasOwnProperty.call(source, "value")) {
    value = source.value;
    flags = ARG_FLAGS.INOUT;
  }
  if (value === undefined || value === null) return { kind: VALUE_KIND.NIL, flags };
  if (typeof value === "boolean") return { kind: VALUE_KIND.BOOL, flags, scalar: [value ? 1 : 0] };
  if (typeof value === "bigint") {
    const [low, high] = splitInt64(value);
    return { kind: VALUE_KIND.INT, flags, intLow: low, intHigh: high };
  }
  if (typeof value === "number") {
    const packedFloat = expectedTag === "packed-float32-array" || expectedTag === "packed-float64-array";
    if (!Number.isFinite(value) && !packedFloat) throw new TypeError("JSB_TYPE_MISMATCH: numeric argument must be finite.");
    if (Number.isInteger(value)) {
      if (!Number.isSafeInteger(value)) {
        throw new TypeError("JSB_TYPE_MISMATCH: unsafe integer Number input must be passed as bigint.");
      }
      return {
        kind: VALUE_KIND.INT,
        flags,
        intLow: value >>> 0,
        intHigh: Math.floor(value / 4294967296) >>> 0,
      };
    }
    return { kind: VALUE_KIND.FLOAT, flags, scalar: [value] };
  }
  if (typeof value === "string") return { kind: VALUE_KIND.STRING, flags, payloadBytes: encodeUtf8(value) };
  const typedTag = value && typeof value === "object" ? Object.prototype.toString.call(value) : "";
  if (value instanceof Uint8Array || typedTag === "[object Uint8Array]") return { kind: VALUE_KIND.PACKED_BYTE_ARRAY, flags, payloadBytes: new Uint8Array(value) };
  if (value instanceof Int32Array || typedTag === "[object Int32Array]") return { kind: VALUE_KIND.PACKED_INT32_ARRAY, flags, payloadBytes: encodeInt32Array(value) };
  if ((typeof BigInt64Array !== "undefined" && value instanceof BigInt64Array) || typedTag === "[object BigInt64Array]") return { kind: VALUE_KIND.PACKED_INT64_ARRAY, flags, payloadBytes: encodeInt64Array(value) };
  if (value instanceof Float32Array || typedTag === "[object Float32Array]") return { kind: VALUE_KIND.PACKED_FLOAT32_ARRAY, flags, payloadBytes: encodeFloat32Array(value) };
  if (value instanceof Float64Array || typedTag === "[object Float64Array]") return { kind: VALUE_KIND.PACKED_FLOAT64_ARRAY, flags, payloadBytes: encodeFloat64Payload(Array.from(value)) };
  if (Array.isArray(value)) {
    if (expectedTag === "packed-string-array") return { kind: VALUE_KIND.PACKED_STRING_ARRAY, flags, payloadBytes: encodePackedStringArray(value) };
    if (expectedTag === "packed-vector2-array") return { kind: VALUE_KIND.PACKED_VECTOR2_ARRAY, flags, payloadBytes: encodePackedVectorArray(value, ["x", "y"]) };
    if (expectedTag === "packed-vector3-array") return { kind: VALUE_KIND.PACKED_VECTOR3_ARRAY, flags, payloadBytes: encodePackedVectorArray(value, ["x", "y", "z"]) };
    if (expectedTag === "packed-vector4-array") return { kind: VALUE_KIND.PACKED_VECTOR4_ARRAY, flags, payloadBytes: encodePackedVectorArray(value, ["x", "y", "z", "w"]) };
    if (expectedTag === "packed-color-array") return { kind: VALUE_KIND.PACKED_COLOR_ARRAY, flags, payloadBytes: encodePackedVectorArray(value, ["r", "g", "b", "a"]) };
    throw new TypeError("JSB_TYPE_MISMATCH: plain arrays require a generated packed-array argument tag or a native Array handle.");
  }
  if (value?.__godotType === "RID") {
    const handle = normalizeVariantHandle(value.handle);
    const [low, high] = splitUint64(value.id || 0);
    return { kind: VALUE_KIND.RID, flags: flags | ARG_FLAGS.HANDLE, handle, scalar: [low, high] };
  }
  if (isGodotVariantRef(value)) {
    value.assertValid();
    const handle = getHandle(value);
    return { kind: VALUE_KIND.VARIANT_HANDLE, flags: flags | ARG_FLAGS.HANDLE, handle };
  }
  if (typeof value === "object" && (typeof value.objectHandle === "number" || typeof value.objectHandle === "bigint")) {
    const numHandle = typeof value.objectHandle === "bigint" ? Number(value.objectHandle) : value.objectHandle;
    if (typeof value.objectHandle !== "bigint" && numHandle >= 0 && numHandle <= 0x1fffffffffffff) {
      return {
        kind: VALUE_KIND.OBJECT_HANDLE,
        flags,
        scalar: [numHandle >>> 0, Math.floor(numHandle / 4294967296) >>> 0, Number(value.classId || 0)],
      };
    }
    const [low, high] = splitUint64(value.objectHandle);
    return { kind: VALUE_KIND.OBJECT_HANDLE, flags, scalar: [low, high, Number(value.classId || 0)] };
  }
  const godotType = typeof value === "object" ? String(value.__godotType || "") : "";
  if (godotType === "Vector2i" && finiteNumbers(value, ["x", "y"])) return { kind: VALUE_KIND.VECTOR2I, flags, scalar: [value.x, value.y] };
  if (godotType === "Vector3i" && finiteNumbers(value, ["x", "y", "z"])) return { kind: VALUE_KIND.VECTOR3I, flags, scalar: [value.x, value.y, value.z] };
  if (godotType === "Vector4i" && finiteNumbers(value, ["x", "y", "z", "w"])) return { kind: VALUE_KIND.VECTOR4I, flags, scalar: [value.x, value.y, value.z, value.w] };
  if (godotType === "Rect2" && hasVector(value.position, ["x", "y"]) && hasVector(value.size, ["x", "y"])) {
    return { kind: VALUE_KIND.RECT2, flags, scalar: [value.position.x, value.position.y, value.size.x, value.size.y] };
  }
  if (godotType === "Rect2i" && hasVector(value.position, ["x", "y"]) && hasVector(value.size, ["x", "y"])) {
    return { kind: VALUE_KIND.RECT2I, flags, scalar: [value.position.x, value.position.y, value.size.x, value.size.y] };
  }
  if (godotType === "Plane" && hasVector(value.normal, ["x", "y", "z"]) && Number.isFinite(value.d)) {
    return { kind: VALUE_KIND.PLANE, flags, scalar: [value.normal.x, value.normal.y, value.normal.z, value.d] };
  }
  if (godotType === "AABB" && hasVector(value.position, ["x", "y", "z"]) && hasVector(value.size, ["x", "y", "z"])) {
    return { kind: VALUE_KIND.AABB, flags, payloadBytes: encodeFloat64Payload(flattenVectors([value.position, value.size], ["x", "y", "z"])) };
  }
  if (godotType === "Basis" && hasVector(value.x, ["x", "y", "z"]) && hasVector(value.y, ["x", "y", "z"]) && hasVector(value.z, ["x", "y", "z"])) {
    return { kind: VALUE_KIND.BASIS, flags, payloadBytes: encodeFloat64Payload(flattenVectors([value.x, value.y, value.z], ["x", "y", "z"])) };
  }
  if (godotType === "Transform2D" && hasVector(value.x, ["x", "y"]) && hasVector(value.y, ["x", "y"]) && hasVector(value.origin, ["x", "y"])) {
    return { kind: VALUE_KIND.TRANSFORM2D, flags, payloadBytes: encodeFloat64Payload(flattenVectors([value.x, value.y, value.origin], ["x", "y"])) };
  }
  if (godotType === "Transform3D" && value.basis && hasVector(value.origin, ["x", "y", "z"])) {
    const basis = value.basis;
    if (!hasVector(basis.x, ["x", "y", "z"]) || !hasVector(basis.y, ["x", "y", "z"]) || !hasVector(basis.z, ["x", "y", "z"])) {
      throw new TypeError("JSB_TYPE_MISMATCH: invalid Transform3D basis.");
    }
    return { kind: VALUE_KIND.TRANSFORM3D, flags, payloadBytes: encodeFloat64Payload(flattenVectors([basis.x, basis.y, basis.z, value.origin], ["x", "y", "z"])) };
  }
  if (godotType === "Projection" && hasVector(value.x, ["x", "y", "z", "w"]) && hasVector(value.y, ["x", "y", "z", "w"]) && hasVector(value.z, ["x", "y", "z", "w"]) && hasVector(value.w, ["x", "y", "z", "w"])) {
    return { kind: VALUE_KIND.PROJECTION, flags, payloadBytes: encodeFloat64Payload(flattenVectors([value.x, value.y, value.z, value.w], ["x", "y", "z", "w"])) };
  }
  if (typeof value === "object" && isFiniteColor(value)) {
    return { kind: VALUE_KIND.COLOR, flags, scalar: [value.r, value.g, value.b, Number.isFinite(value.a) ? value.a : 1] };
  }
  if (typeof value === "object" && isFiniteVec4(value)) {
    return { kind: value.__godotType === "Quaternion" ? VALUE_KIND.QUATERNION : VALUE_KIND.VECTOR4, flags, scalar: [value.x, value.y, value.z, value.w] };
  }
  if (typeof value === "object" && isFiniteVec3(value)) {
    return { kind: VALUE_KIND.VECTOR3, flags, scalar: [value.x, value.y, value.z] };
  }
  if (typeof value === "object" && isFiniteVec2(value)) {
    return { kind: VALUE_KIND.VECTOR2, flags, scalar: [value.x, value.y] };
  }
  throw new TypeError("JSB_TYPE_MISMATCH: value is not representable by typed ABI v2; pass a native container handle for Array/Dictionary.");
}

function writeValueDescriptor(view, requestPointer, relativeOffset, encoded, payloadOffset, u8) {
  const base = requestPointer + relativeOffset;
  view.setUint32(base, encoded.kind >>> 0, true);
  view.setUint32(base + 4, encoded.flags >>> 0, true);
  if (encoded.payloadBytes) {
    view.setUint32(base + 8, payloadOffset, true);
    view.setUint32(base + 12, encoded.payloadBytes.length, true);
    if (u8) {
      u8.set(encoded.payloadBytes, requestPointer + payloadOffset);
    } else {
      new Uint8Array(view.buffer, requestPointer + payloadOffset, encoded.payloadBytes.length).set(encoded.payloadBytes);
    }
    payloadOffset += encoded.payloadBytes.length;
  }
  if (encoded.handle) {
    view.setUint32(base + 16, encoded.handle.runtimeId, true);
    view.setUint32(base + 20, encoded.handle.slot, true);
    view.setUint32(base + 24, encoded.handle.generation, true);
    view.setUint32(base + 28, encoded.handle.kind, true);
  }
  if (encoded.intLow !== undefined) {
    view.setUint32(base + 16, encoded.intLow, true);
    view.setUint32(base + 20, encoded.intHigh, true);
  } else if (encoded.integer) {
    view.setUint32(base + 16, encoded.integer[0], true);
    view.setUint32(base + 20, encoded.integer[1], true);
  }
  const scalar = encoded.scalar;
  if (scalar) {
    const count = scalar.length < 4 ? scalar.length : 4;
    for (let index = 0; index < count; index += 1) {
      view.setFloat64(base + 32 + index * 8, scalar[index], true);
    }
  }
  return payloadOffset;
}

function decodeCallResponseValue(bridge, native, responsePointer, responseSize) {
  const view = native.view();
  if (responseSize < RESPONSE_HEADER_BYTES || view.getUint32(responsePointer, true) !== TYPED_ABI_V2_MAGIC) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: invalid response header.");
  }
  const version = view.getUint32(responsePointer + 4, true);
  if (version !== TYPED_ABI_V2_VERSION) {
    throw new Error(`JSB_TYPED_ABI_VERSION_MISMATCH: response version ${version}.`);
  }
  const status = view.getInt32(responsePointer + 8, true);
  if (status !== 0) {
    const errCode = view.getUint32(responsePointer + 12, true);
    if (status === -13 || errCode === 2) {
      throw new Error(`JSB_OBJECT_DISPOSED: JSB_TYPED_ABI_NATIVE_ERROR: response status ${status}, error ${errCode} (native object handle has been released or disposed).`);
    }
    throw new Error(`JSB_TYPED_ABI_NATIVE_ERROR: response status ${status}, error ${errCode}.`);
  }
  const valueOffset = view.getUint32(responsePointer + 16, true);
  const bytesWritten = view.getUint32(responsePointer + 28, true);
  if (bytesWritten > responseSize || valueOffset + VALUE_DESCRIPTOR_BYTES > bytesWritten) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: response descriptor is outside response bounds.");
  }
  return decodeValueDescriptor(bridge, native, responsePointer, responseSize, bytesWritten, valueOffset);
}

function decodeCallResponse(bridge, native, responsePointer, responseSize, args) {
  const view = native.view();
  const response = readResponseHeader(view, responsePointer, responseSize);
  const value = decodeValueDescriptor(bridge, native, responsePointer, responseSize, response.bytesWritten, response.valueOffset);
  if (args.length === 0 && response.mutationCount === 0) {
    return Object.freeze({ value, args: EMPTY_OUTPUT_ARGS, mutationCount: 0 });
  }
  const outputArgs = args.slice();
  for (let index = 0; index < response.mutationCount; index += 1) {
    const offset = response.mutationsOffset + index * MUTATION_RECORD_BYTES;
    if (offset < RESPONSE_HEADER_BYTES || offset + MUTATION_RECORD_BYTES > response.bytesWritten) {
      throw new Error("JSB_TYPED_ABI_BOUNDS: mutation record is outside response bounds.");
    }
    const argumentIndex = view.getUint32(responsePointer + offset, true);
    if (argumentIndex >= outputArgs.length) {
      throw new Error("JSB_TYPED_ABI_BOUNDS: mutation argument index is invalid.");
    }
    outputArgs[argumentIndex] = decodeValueDescriptor(
      bridge,
      native,
      responsePointer,
      responseSize,
      response.bytesWritten,
      offset + 8,
    );
  }
  return Object.freeze({ value, args: Object.freeze(outputArgs), mutationCount: response.mutationCount });
}

function readResponseHeader(view, responsePointer, responseSize) {
  if (responseSize < RESPONSE_HEADER_BYTES || view.getUint32(responsePointer, true) !== TYPED_ABI_V2_MAGIC) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: invalid response header.");
  }
  const version = view.getUint32(responsePointer + 4, true);
  if (version !== TYPED_ABI_V2_VERSION) {
    throw new Error(`JSB_TYPED_ABI_VERSION_MISMATCH: response version ${version}.`);
  }
  const status = view.getInt32(responsePointer + 8, true);
  if (status !== 0) {
    const errCode = view.getUint32(responsePointer + 12, true);
    if (status === -13 || errCode === 2) {
      throw new Error(`JSB_OBJECT_DISPOSED: JSB_TYPED_ABI_NATIVE_ERROR: response status ${status}, error ${errCode} (native object handle has been released or disposed).`);
    }
    throw new Error(`JSB_TYPED_ABI_NATIVE_ERROR: response status ${status}, error ${errCode}.`);
  }
  const result = {
    valueOffset: view.getUint32(responsePointer + 16, true),
    mutationCount: view.getUint32(responsePointer + 20, true),
    mutationsOffset: view.getUint32(responsePointer + 24, true),
    bytesWritten: view.getUint32(responsePointer + 28, true),
  };
  if (result.bytesWritten > responseSize || result.valueOffset + VALUE_DESCRIPTOR_BYTES > result.bytesWritten) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: response descriptor is outside response bounds.");
  }
  return result;
}

function readDescriptorScalar(view, base, index) {
  return view.getFloat64(base + 32 + index * 8, true);
}

function readDescriptorPayloadBounds(view, base, responsePointer, responseLimit) {
  const payloadOffset = view.getUint32(base + 8, true);
  const payloadSize = view.getUint32(base + 12, true);
  if (payloadOffset > responseLimit || payloadSize > responseLimit - payloadOffset) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: value payload is outside response bounds.");
  }
  return { offset: responsePointer + payloadOffset, size: payloadSize };
}

function readDescriptorFloat64Array(view, base, responsePointer, responseLimit, expectedCount) {
  const payloadOffset = view.getUint32(base + 8, true);
  const payloadSize = view.getUint32(base + 12, true);
  if (payloadOffset > responseLimit || payloadSize > responseLimit - payloadOffset) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: value payload is outside response bounds.");
  }
  if (payloadSize !== expectedCount * 8) {
    throw new Error("JSB_TYPE_MISMATCH: invalid float64 payload length.");
  }
  const offset = responsePointer + payloadOffset;
  const out = new Array(expectedCount);
  for (let index = 0; index < expectedCount; index += 1) {
    out[index] = view.getFloat64(offset + index * 8, true);
  }
  return out;
}

function decodeValueDescriptor(bridge, native, responsePointer, responseSize, responseLimit, relativeOffset) {
  if (responseLimit > responseSize || relativeOffset > responseLimit || VALUE_DESCRIPTOR_BYTES > responseLimit - relativeOffset) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: value descriptor is outside response bounds.");
  }
  const view = native.view();
  const base = responsePointer + relativeOffset;
  const kind = view.getUint32(base, true);
  switch (kind) {
    case VALUE_KIND.NIL: return null;
    case VALUE_KIND.BOOL: return readDescriptorScalar(view, base, 0) !== 0;
    case VALUE_KIND.INT:
      return joinInt64(view.getUint32(base + 16, true), view.getUint32(base + 20, true));
    case VALUE_KIND.FLOAT: return readDescriptorScalar(view, base, 0);
    case VALUE_KIND.STRING: {
      const payloadOffset = view.getUint32(base + 8, true);
      const payloadSize = view.getUint32(base + 12, true);
      if (payloadOffset > responseLimit || payloadSize > responseLimit - payloadOffset) {
        throw new Error("JSB_TYPED_ABI_BOUNDS: value payload is outside response bounds.");
      }
      const absOffset = responsePointer + payloadOffset;
      return decodeUtf8(native.u8().subarray(absOffset, absOffset + payloadSize));
    }
    case VALUE_KIND.VECTOR2: return { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1) };
    case VALUE_KIND.VECTOR3: return { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2) };
    case VALUE_KIND.VECTOR4: return { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2), w: readDescriptorScalar(view, base, 3) };
    case VALUE_KIND.QUATERNION: return { __godotType: "Quaternion", x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2), w: readDescriptorScalar(view, base, 3) };
    case VALUE_KIND.COLOR: return { r: readDescriptorScalar(view, base, 0), g: readDescriptorScalar(view, base, 1), b: readDescriptorScalar(view, base, 2), a: readDescriptorScalar(view, base, 3) };
    case VALUE_KIND.VECTOR2I: return { __godotType: "Vector2i", x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1) };
    case VALUE_KIND.VECTOR3I: return { __godotType: "Vector3i", x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2) };
    case VALUE_KIND.VECTOR4I: return { __godotType: "Vector4i", x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2), w: readDescriptorScalar(view, base, 3) };
    case VALUE_KIND.RECT2: return { __godotType: "Rect2", position: { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1) }, size: { x: readDescriptorScalar(view, base, 2), y: readDescriptorScalar(view, base, 3) } };
    case VALUE_KIND.RECT2I: return { __godotType: "Rect2i", position: { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1) }, size: { x: readDescriptorScalar(view, base, 2), y: readDescriptorScalar(view, base, 3) } };
    case VALUE_KIND.PLANE: return { __godotType: "Plane", normal: { x: readDescriptorScalar(view, base, 0), y: readDescriptorScalar(view, base, 1), z: readDescriptorScalar(view, base, 2) }, d: readDescriptorScalar(view, base, 3) };
    case VALUE_KIND.AABB: {
      const value = readDescriptorFloat64Array(view, base, responsePointer, responseLimit, 6);
      return { __godotType: "AABB", position: { x: value[0], y: value[1], z: value[2] }, size: { x: value[3], y: value[4], z: value[5] } };
    }
    case VALUE_KIND.BASIS: {
      const value = readDescriptorFloat64Array(view, base, responsePointer, responseLimit, 9);
      return { __godotType: "Basis", x: { x: value[0], y: value[1], z: value[2] }, y: { x: value[3], y: value[4], z: value[5] }, z: { x: value[6], y: value[7], z: value[8] } };
    }
    case VALUE_KIND.TRANSFORM2D: {
      const value = readDescriptorFloat64Array(view, base, responsePointer, responseLimit, 6);
      return { __godotType: "Transform2D", x: { x: value[0], y: value[1] }, y: { x: value[2], y: value[3] }, origin: { x: value[4], y: value[5] } };
    }
    case VALUE_KIND.TRANSFORM3D: {
      const value = readDescriptorFloat64Array(view, base, responsePointer, responseLimit, 12);
      return { __godotType: "Transform3D", basis: { x: { x: value[0], y: value[1], z: value[2] }, y: { x: value[3], y: value[4], z: value[5] }, z: { x: value[6], y: value[7], z: value[8] } }, origin: { x: value[9], y: value[10], z: value[11] } };
    }
    case VALUE_KIND.PROJECTION: {
      const value = readDescriptorFloat64Array(view, base, responsePointer, responseLimit, 16);
      return { __godotType: "Projection", x: { x: value[0], y: value[1], z: value[2], w: value[3] }, y: { x: value[4], y: value[5], z: value[6], w: value[7] }, z: { x: value[8], y: value[9], z: value[10], w: value[11] }, w: { x: value[12], y: value[13], z: value[14], w: value[15] } };
    }
    case VALUE_KIND.RID: {
      const handle = normalizeVariantHandle({ runtimeId: view.getUint32(base + 16, true), slot: view.getUint32(base + 20, true), generation: view.getUint32(base + 24, true), kind: view.getUint32(base + 28, true) });
      const rid = {
        __godotType: "RID",
        id: joinUint64(Number(readDescriptorScalar(view, base, 0)) >>> 0, Number(readDescriptorScalar(view, base, 1)) >>> 0),
        valid: true,
        handle,
        dispose() { bridge.releaseVariantHandle(handle); },
      };
      return Object.freeze(rid);
    }
    case VALUE_KIND.PACKED_BYTE_ARRAY: {
      const source = readDescriptorPayloadBounds(view, base, responsePointer, responseLimit);
      return new Uint8Array(native.buffer().slice(source.offset, source.offset + source.size));
    }
    case VALUE_KIND.PACKED_INT32_ARRAY: return decodeTypedArray(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), 4, (offset) => view.getInt32(offset, true), Int32Array);
    case VALUE_KIND.PACKED_INT64_ARRAY: return decodeTypedArray(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), 8, (offset) => view.getBigInt64(offset, true), BigInt64Array);
    case VALUE_KIND.PACKED_FLOAT32_ARRAY: return decodeTypedArray(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), 4, (offset) => view.getFloat32(offset, true), Float32Array);
    case VALUE_KIND.PACKED_FLOAT64_ARRAY: return decodeTypedArray(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), 8, (offset) => view.getFloat64(offset, true), Float64Array);
    case VALUE_KIND.PACKED_STRING_ARRAY: return decodePackedStringArray(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), view, native.buffer());
    case VALUE_KIND.PACKED_VECTOR2_ARRAY: return decodePackedVectors(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), view, ["x", "y"]);
    case VALUE_KIND.PACKED_VECTOR3_ARRAY: return decodePackedVectors(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), view, ["x", "y", "z"]);
    case VALUE_KIND.PACKED_VECTOR4_ARRAY: return decodePackedVectors(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), view, ["x", "y", "z", "w"]);
    case VALUE_KIND.PACKED_COLOR_ARRAY: return decodePackedVectors(readDescriptorPayloadBounds(view, base, responsePointer, responseLimit), view, ["r", "g", "b", "a"]);
    case VALUE_KIND.OBJECT_HANDLE:
      return bridge.wrapTypedObject(Number(readDescriptorScalar(view, base, 2)) >>> 0, joinUint64(Number(readDescriptorScalar(view, base, 0)) >>> 0, Number(readDescriptorScalar(view, base, 1)) >>> 0));
    case VALUE_KIND.VARIANT_HANDLE: {
      const handle = normalizeVariantHandle({
        runtimeId: view.getUint32(base + 16, true),
        slot: view.getUint32(base + 20, true),
        generation: view.getUint32(base + 24, true),
        kind: view.getUint32(base + 28, true),
      });
      return makeVariantRef(bridge, handle, Number(readDescriptorScalar(view, base, 0)));
    }
    default:
      throw new Error(`JSB_TYPE_MISMATCH: unsupported response value kind ${kind}.`);
  }
}

function beginTypedBatch(pool) {
  if (!(pool instanceof TypedAbiBufferPool)) throw new TypeError("beginTypedBatch requires a TypedAbiBufferPool.");
  pool.reset();
  return pool;
}

function encodeTypedMethodCall(pool, classId, methodId, objectHandle, args, options = {}) {
  if (!(pool instanceof TypedAbiBufferPool)) throw new TypeError("encodeTypedMethodCall requires a TypedAbiBufferPool.");
  if (options.append !== true) pool.reset();
  if (pool.calls.length >= pool.capacity) throw new RangeError("JSB_TYPED_ABI_COUNT_LIMIT: batch capacity exceeded.");
  const call = { classId, methodId, objectHandle, args: Array.from(args || []) };
  pool.calls.push(call);
  pool.batchCount = pool.calls.length;
  return call;
}

function commitTypedBatch(pool, dispatch) {
  if (!(pool instanceof TypedAbiBufferPool)) throw new TypeError("commitTypedBatch requires a TypedAbiBufferPool.");
  if (typeof dispatch !== "function") throw new TypeError("commitTypedBatch requires a dispatch function.");
  return dispatch(Object.freeze(pool.calls.slice()));
}

function registerCommercialSceneObject(registry, handle, descriptor) {
  if (!registry || typeof registry !== "object") throw new Error("JSB_TYPED_ABI_REGISTRY_REQUIRED");
  if (!handle || typeof handle !== "string") throw new Error("JSB_TYPED_ABI_HANDLE_REQUIRED");
  const source = descriptor && typeof descriptor === "object" ? descriptor : {};
  registry[handle] = Object.freeze({
    handle,
    className: source.className || "Object",
    nodePath: source.nodePath || "",
    objectHandle: source.objectHandle,
  });
  return registry[handle];
}

function assertConstructibleObject(objectModel, classId, className) {
  const classes = objectModel?.classes || {};
  const entry = (className && classes[className]) || Object.values(classes).find(candidate => candidate?.classId === classId);
  if (!entry || entry.constructible !== true) {
    throw new Error(`JSB_METHOD_NOT_BOUND: typed Godot class is not constructible (${className || classId}).`);
  }
}

function assertNativeStatus(status, operation) {
  const numeric = Number(status);
  if (numeric === -13) {
    throw new Error(`JSB_OBJECT_DISPOSED: JSB_TYPED_ABI_NATIVE_ERROR: ${operation} targeted an already released or disposed native object handle (${numeric}).`);
  }
  if (numeric !== 0) throw new Error(`JSB_TYPED_ABI_NATIVE_ERROR: ${operation} returned ${numeric}.`);
}

function normalizeVariantHandle(handle) {
  const result = {
    runtimeId: Number(handle?.runtimeId) >>> 0,
    slot: Number(handle?.slot) >>> 0,
    generation: Number(handle?.generation) >>> 0,
    kind: Number(handle?.kind) >>> 0,
  };
  if (result.runtimeId === 0 || result.generation === 0 || ![1, 2, 3, 4].includes(result.kind)) {
    throw new Error("JSB_TYPE_MISMATCH: invalid native Variant handle.");
  }
  return result;
}

function isVariantHandle(value) {
  return Boolean(value && typeof value === "object" && Number.isFinite(Number(value.runtimeId)) && Number.isFinite(Number(value.generation)));
}

function readObjectHandle(value) {
  if (typeof value === "number" || typeof value === "bigint") return value;
  if (value && (typeof value.objectHandle === "number" || typeof value.objectHandle === "bigint")) return value.objectHandle;
  throw new Error("JSB_TYPE_MISMATCH: constructor did not return an object handle.");
}

const classIndexByModel = new WeakMap();

function getClassEntryById(objectModel, classId) {
  if (!objectModel || typeof objectModel !== "object") {
    return null;
  }
  let index = classIndexByModel.get(objectModel);
  if (!index) {
    index = new Map();
    const classes = Object.values(objectModel.classes || {});
    for (let i = 0; i < classes.length; i += 1) {
      const entry = classes[i];
      if (entry && Number.isFinite(Number(entry.classId))) {
        index.set(Number(entry.classId), entry);
      }
    }
    classIndexByModel.set(objectModel, index);
  }
  return index.get(Number(classId)) || null;
}

const argTagsIndexByModel = new WeakMap();
const EMPTY_ARG_TAGS = Object.freeze([]);

function resolveArgumentTags(objectModel, operation, classId, memberId) {
  if (!objectModel || typeof objectModel !== "object") return EMPTY_ARG_TAGS;
  let tagCache = argTagsIndexByModel.get(objectModel);
  if (!tagCache) {
    tagCache = new Map();
    argTagsIndexByModel.set(objectModel, tagCache);
  }
  const normalizedOp = Number(operation);
  const normalizedClassId = Number(classId);
  const normalizedMemberId = Number(memberId);
  const cacheKey = `${normalizedOp}:${normalizedClassId}:${normalizedMemberId}`;
  const cached = tagCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  const classEntry = getClassEntryById(objectModel, normalizedClassId);
  let resolved = EMPTY_ARG_TAGS;
  if (classEntry) {
    if (normalizedOp === DISPATCH_OPERATION.PROPERTY_SET) {
      if (classEntry.properties) {
        for (const entry of Object.values(classEntry.properties)) {
          if (Number(entry?.propertyId) === normalizedMemberId) {
            const tag = String(entry.tag || entry.typeTag || "");
            resolved = tag ? Object.freeze([tag]) : EMPTY_ARG_TAGS;
            break;
          }
        }
      }
    } else {
      const collection = normalizedOp === DISPATCH_OPERATION.SIGNAL_CONNECT ? classEntry.signals : classEntry.methods;
      if (collection) {
        for (const member of Object.values(collection)) {
          if (Number(member?.methodId ?? member?.signalId) === normalizedMemberId) {
            if (Array.isArray(member.arguments) && member.arguments.length > 0) {
              const tags = member.arguments.map(argument => String(argument?.tag || argument?.typeTag || ""));
              if (tags.some(Boolean)) {
                resolved = Object.freeze(tags);
              }
            }
            break;
          }
        }
      }
    }
  }
  tagCache.set(cacheKey, resolved);
  return resolved;
}

function splitUint64(value) {
  const big = typeof value === "bigint" ? value : BigInt(Math.trunc(Number(value || 0)));
  return [Number(big & 0xffffffffn), Number((big >> 32n) & 0xffffffffn)];
}

function splitInt64(value) {
  const big = typeof value === "bigint" ? value : BigInt(value);
  if (big < -0x8000000000000000n || big > 0x7fffffffffffffffn) {
    throw new RangeError("JSB_TYPE_MISMATCH: bigint argument is outside signed int64 range.");
  }
  const bits = BigInt.asUintN(64, big);
  return [Number(bits & 0xffffffffn), Number((bits >> 32n) & 0xffffffffn)];
}

function joinInt64(low, high) {
  const hi = high | 0;
  const lo = low >>> 0;
  if ((hi > -0x200000 && hi < 0x200000) || (hi === -0x200000 && lo >= 1)) {
    return hi * 4294967296 + lo;
  }
  const bits = (BigInt(high >>> 0) << 32n) | BigInt(lo);
  return BigInt.asIntN(64, bits);
}

function joinUint64(low, high) {
  const hi = high >>> 0;
  const lo = low >>> 0;
  if (hi <= 0x1fffff) {
    return hi * 4294967296 + lo;
  }
  const value = (BigInt(hi) << 32n) | BigInt(lo);
  return value;
}

function isFiniteVec2(value) {
  return typeof value.x === "number" && Number.isFinite(value.x) &&
    typeof value.y === "number" && Number.isFinite(value.y);
}

function isFiniteVec3(value) {
  return typeof value.x === "number" && Number.isFinite(value.x) &&
    typeof value.y === "number" && Number.isFinite(value.y) &&
    typeof value.z === "number" && Number.isFinite(value.z);
}

function isFiniteVec4(value) {
  return typeof value.x === "number" && Number.isFinite(value.x) &&
    typeof value.y === "number" && Number.isFinite(value.y) &&
    typeof value.z === "number" && Number.isFinite(value.z) &&
    typeof value.w === "number" && Number.isFinite(value.w);
}

function isFiniteColor(value) {
  return typeof value.r === "number" && Number.isFinite(value.r) &&
    typeof value.g === "number" && Number.isFinite(value.g) &&
    typeof value.b === "number" && Number.isFinite(value.b);
}

function finiteNumbers(value, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    const num = value[keys[i]];
    if (typeof num !== "number" || !Number.isFinite(num)) return false;
  }
  return true;
}

function hasVector(value, keys) {
  return Boolean(value && typeof value === "object" && finiteNumbers(value, keys));
}

function flattenVectors(values, keys) {
  const result = [];
  for (const value of values) {
    if (!hasVector(value, keys)) throw new TypeError("JSB_TYPE_MISMATCH: invalid typed vector payload.");
    for (const key of keys) result.push(value[key]);
  }
  return result;
}

function encodeInt32Array(values) {
  const result = new Uint8Array(values.length * 4);
  const view = new DataView(result.buffer);
  for (let index = 0; index < values.length; index += 1) view.setInt32(index * 4, values[index], true);
  return result;
}

function encodeInt64Array(values) {
  const result = new Uint8Array(values.length * 8);
  const view = new DataView(result.buffer);
  for (let index = 0; index < values.length; index += 1) view.setBigInt64(index * 8, values[index], true);
  return result;
}

function encodeFloat32Array(values) {
  const result = new Uint8Array(values.length * 4);
  const view = new DataView(result.buffer);
  for (let index = 0; index < values.length; index += 1) view.setFloat32(index * 4, values[index], true);
  return result;
}

function encodeFloat64Payload(values) {
  const result = new Uint8Array(values.length * 8);
  const view = new DataView(result.buffer);
  for (let index = 0; index < values.length; index += 1) view.setFloat64(index * 8, values[index], true);
  return result;
}

function encodePackedVectorArray(values, keys) {
  return encodeFloat64Payload(flattenVectors(values, keys));
}

function encodePackedStringArray(values) {
  const strings = values.map(value => {
    if (typeof value !== "string") throw new TypeError("JSB_TYPE_MISMATCH: PackedStringArray entries must be strings.");
    return encodeUtf8(value);
  });
  const tableBytes = 4 + strings.length * 8;
  const totalBytes = strings.reduce((total, value) => total + value.length, tableBytes);
  const result = new Uint8Array(totalBytes);
  const view = new DataView(result.buffer);
  view.setUint32(0, strings.length, true);
  let cursor = tableBytes;
  strings.forEach((value, index) => {
    view.setUint32(4 + index * 8, cursor, true);
    view.setUint32(8 + index * 8, value.length, true);
    result.set(value, cursor);
    cursor += value.length;
  });
  return result;
}

function decodeTypedArray(source, elementBytes, readElement, TypedArray) {
  if (source.size % elementBytes !== 0) {
    throw new Error("JSB_TYPE_MISMATCH: packed array payload length is not aligned to its element size.");
  }
  const count = source.size / elementBytes;
  const result = new TypedArray(count);
  for (let index = 0; index < count; index += 1) {
    result[index] = readElement(source.offset + index * elementBytes);
  }
  return result;
}

function decodePackedStringArray(source, view, buffer) {
  if (source.size < 4) {
    throw new Error("JSB_TYPE_MISMATCH: PackedStringArray payload is missing its element count.");
  }
  const count = view.getUint32(source.offset, true);
  const tableBytes = 4 + count * 8;
  if (!Number.isSafeInteger(tableBytes) || tableBytes > source.size) {
    throw new Error("JSB_TYPED_ABI_BOUNDS: PackedStringArray table is outside payload bounds.");
  }
  const result = new Array(count);
  for (let index = 0; index < count; index += 1) {
    const entryOffset = view.getUint32(source.offset + 4 + index * 8, true);
    const entrySize = view.getUint32(source.offset + 8 + index * 8, true);
    if (entryOffset < tableBytes || entryOffset > source.size || entrySize > source.size - entryOffset) {
      throw new Error("JSB_TYPED_ABI_BOUNDS: PackedStringArray entry is outside payload bounds.");
    }
    result[index] = decodeUtf8(new Uint8Array(buffer, source.offset + entryOffset, entrySize));
  }
  return result;
}

function decodePackedVectors(source, view, keys) {
  const elementBytes = keys.length * 8;
  if (source.size % elementBytes !== 0) {
    throw new Error("JSB_TYPE_MISMATCH: packed vector payload length is not aligned to its element size.");
  }
  const count = source.size / elementBytes;
  return Array.from({ length: count }, (_, index) => {
    const value = {};
    const elementOffset = source.offset + index * elementBytes;
    for (let component = 0; component < keys.length; component += 1) {
      value[keys[component]] = view.getFloat64(elementOffset + component * 8, true);
    }
    return value;
  });
}

function encodeUtf8(value) {
  if (SHARED_TEXT_ENCODER) return SHARED_TEXT_ENCODER.encode(value);
  const escaped = unescape(encodeURIComponent(value));
  return Uint8Array.from(escaped, character => character.charCodeAt(0));
}

function decodeUtf8(bytes) {
  if (SHARED_TEXT_DECODER) return SHARED_TEXT_DECODER.decode(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return decodeURIComponent(escape(binary));
}

function snapshotValue(value) {
  if (isGodotVariantRef(value) && typeof value.snapshot === "function") return value.snapshot();
  return value;
}

function isPackedWireKind(value) {
  return Number.isInteger(value) &&
    value >= VALUE_KIND.PACKED_BYTE_ARRAY &&
    value <= VALUE_KIND.PACKED_VECTOR4_ARRAY;
}

function normalizePackedWireKind(value) {
  const normalized = Number(value);
  if (!isPackedWireKind(normalized)) {
    throw new TypeError(`JSB_TYPE_MISMATCH: 无效的 PackedArray wire kind ${value}。`);
  }
  return normalized;
}

function normalizeContainerKind(value) {
  const normalized = Number(value);
  if (normalized === 2 || normalized === 3 || isPackedWireKind(normalized)) return normalized;
  throw new TypeError(`JSB_TYPE_MISMATCH: 无效的 generic container kind ${value}。`);
}

function inferPackedWireKind(value) {
  const typedTag = value && typeof value === "object" ? Object.prototype.toString.call(value) : "";
  if (value instanceof Uint8Array || typedTag === "[object Uint8Array]") return VALUE_KIND.PACKED_BYTE_ARRAY;
  if (value instanceof Int32Array || typedTag === "[object Int32Array]") return VALUE_KIND.PACKED_INT32_ARRAY;
  if ((typeof BigInt64Array !== "undefined" && value instanceof BigInt64Array) || typedTag === "[object BigInt64Array]") return VALUE_KIND.PACKED_INT64_ARRAY;
  if (value instanceof Float32Array || typedTag === "[object Float32Array]") return VALUE_KIND.PACKED_FLOAT32_ARRAY;
  if (value instanceof Float64Array || typedTag === "[object Float64Array]") return VALUE_KIND.PACKED_FLOAT64_ARRAY;
  throw new TypeError("JSB_TYPE_MISMATCH: 普通数组创建 PackedArray 时必须提供 wire kind。");
}

function packedWireKindToTag(wireKind) {
  switch (wireKind) {
    case VALUE_KIND.PACKED_FLOAT32_ARRAY: return "packed-float32-array";
    case VALUE_KIND.PACKED_FLOAT64_ARRAY: return "packed-float64-array";
    case VALUE_KIND.PACKED_STRING_ARRAY: return "packed-string-array";
    case VALUE_KIND.PACKED_VECTOR2_ARRAY: return "packed-vector2-array";
    case VALUE_KIND.PACKED_VECTOR3_ARRAY: return "packed-vector3-array";
    case VALUE_KIND.PACKED_COLOR_ARRAY: return "packed-color-array";
    case VALUE_KIND.PACKED_VECTOR4_ARRAY: return "packed-vector4-array";
    default: return "";
  }
}

module.exports = {
  ARG_FLAGS,
  CONTAINER_OPERATION,
  DISPATCH_OPERATION,
  GodotArrayRef,
  GodotDictionaryRef,
  GodotVariantRef,
  TYPED_ABI_V2_MAGIC,
  TYPED_ABI_V2_REQUIRED_CAPABILITIES,
  TYPED_ABI_V2_VERSION,
  TypedAbiBufferPool,
  VALUE_KIND,
  beginTypedBatch,
  commitTypedBatch,
  createTypedAbiBridge,
  encodeTypedMethodCall,
  fullApiAbiManifest,
  registerCommercialSceneObject,
  typedObjectModel,
};
