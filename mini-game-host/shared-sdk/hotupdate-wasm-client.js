"use strict";

function createStandaloneWasmImports(getMemory, hostBridge = {}) {
  return {
    env: {
      emscripten_notify_memory_growth: () => {
        if (typeof hostBridge.onMemoryGrowth === "function") {
          hostBridge.onMemoryGrowth();
        }
      },
      jb_host_gd_set_pos3d: (handle, x, y, z) => {
        if (typeof hostBridge.onSetNodePosition3D === "function") {
          hostBridge.onSetNodePosition3D(handle | 0, x, y, z);
        }
      },
    },
    wasi_snapshot_preview1: {
      fd_close: () => 0,
      fd_seek: () => 0,
      fd_write: (_fd, _iov, _iovcnt, pnum) => {
        const mem = getMemory();
        if (mem && pnum) new DataView(mem.buffer).setUint32(pnum, 0, true);
        return 0;
      },
      clock_time_get: (_id, _prec, ptime) => {
        const mem = getMemory();
        if (mem && ptime) {
          const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
          new DataView(mem.buffer).setBigUint64(ptime, BigInt(Math.round(nowMs * 1e6)), true);
        }
        return 0;
      },
      environ_sizes_get: (pcount, pbufSize) => {
        const mem = getMemory();
        if (mem) {
          const dv = new DataView(mem.buffer);
          if (pcount) dv.setUint32(pcount, 0, true);
          if (pbufSize) dv.setUint32(pbufSize, 0, true);
        }
        return 0;
      },
      environ_get: () => 0,
    },
  };
}

function encodeUtf8Bytes(str) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(String(str || ""));
  }
  const s = String(str || "");
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function decodeUtf8CString(memory, ptr) {
  if (!ptr) return "";
  const u8 = new Uint8Array(memory.buffer);
  let end = ptr >>> 0;
  while (end < u8.length && u8[end] !== 0) end++;
  const slice = u8.subarray(ptr >>> 0, end);
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(slice);
  }
  let s = "";
  for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
  return s;
}

const COLOCATED_EXPORT_NAMES = [
  "jb_hu_init",
  "jb_hu_dispose",
  "jb_hu_run_gc",
  "jb_hu_alloc",
  "jb_hu_free",
  "jb_hu_get_node_pos3d_buffer",
  "jb_hu_set_master_key",
  "jb_hu_get_last_error",
  "jb_hu_get_last_trap_json",
  "jb_hu_get_script_meta_json",
  "jb_hu_load_vendor_jse",
  "jb_hu_load_jse",
  "jb_hu_load_tvm_jse",
  "jb_hu_bind_godot_runtime",
  "jb_hu_bind_godot_node_handle",
  "jb_hu_clear_godot_node_handles",
  "jb_hu_get_colocated_capabilities",
  "jb_hu_call_tvm_f64",
  "jb_hu_call_tvm_buf_step",
  "jb_hu_instantiate_gdclass",
  "jb_hu_tick_instance",
  "jb_hu_tick_instance_n",
  "jb_hu_call_instance_json",
  "jb_hu_call_module_export_json",
  "godottsx_typed_abi_runtime_id",
];

function safeReadOwnOrProtoProp(obj, key) {
  if (!obj || typeof obj !== "object") return undefined;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (desc) {
    if ("value" in desc) return desc.value;
    // Avoid triggering Emscripten -sASSERTIONS=1 abort getters (e.g. Module.wasmExports / Module.asm / Module.memory)
    if (typeof desc.get === "function") {
      const src = String(desc.get);
      if (src.indexOf("abort(") >= 0 || src.indexOf("was not exported") >= 0) {
        return undefined;
      }
      try {
        return obj[key];
      } catch (_e) {
        return undefined;
      }
    }
    return undefined;
  }
  try {
    return obj[key];
  } catch (_e) {
    return undefined;
  }
}

function hasColocatedInitExports(src) {
  if (!src || typeof src !== "object") return false;
  const initFn = safeReadOwnOrProtoProp(src, "jb_hu_init") || safeReadOwnOrProtoProp(src, "_jb_hu_init");
  const allocFn = safeReadOwnOrProtoProp(src, "jb_hu_alloc") || safeReadOwnOrProtoProp(src, "_jb_hu_alloc");
  const loadFn = safeReadOwnOrProtoProp(src, "jb_hu_load_jse") || safeReadOwnOrProtoProp(src, "_jb_hu_load_jse");
  return typeof initFn === "function" && typeof allocFn === "function" && typeof loadFn === "function";
}

function resolveColocatedExportBag(candidate) {
  if (!candidate || typeof candidate !== "object") return null;
  const mainModule = safeReadOwnOrProtoProp(candidate, "mainModule") || candidate;
  const probes = [
    () => safeReadOwnOrProtoProp(candidate, "__godottsxStaticWasmExports"),
    () => safeReadOwnOrProtoProp(candidate, "exports"),
    () => candidate,
    () => safeReadOwnOrProtoProp(candidate, "wasmExports"),
    () => safeReadOwnOrProtoProp(mainModule, "__godottsxStaticWasmExports"),
    () => safeReadOwnOrProtoProp(mainModule, "wasmExports"),
    () => safeReadOwnOrProtoProp(mainModule, "asm"),
  ];
  let foundSource = null;
  for (let i = 0; i < probes.length; i += 1) {
    const src = probes[i]();
    if (hasColocatedInitExports(src)) {
      foundSource = src;
      break;
    }
  }
  if (!foundSource) return null;

  const normalized = Object.create(null);
  for (let i = 0; i < COLOCATED_EXPORT_NAMES.length; i += 1) {
    const name = COLOCATED_EXPORT_NAMES[i];
    const fn = safeReadOwnOrProtoProp(foundSource, name) || safeReadOwnOrProtoProp(foundSource, "_" + name);
    if (typeof fn === "function") {
      normalized[name] = fn;
    }
  }

  function resolveLiveMemoryObject() {
    const memProbes = [
      () => safeReadOwnOrProtoProp(foundSource, "memory"),
      () => safeReadOwnOrProtoProp(candidate, "wasmMemory"),
      () => safeReadOwnOrProtoProp(mainModule, "wasmMemory"),
      () => safeReadOwnOrProtoProp(candidate, "memory"),
      () => safeReadOwnOrProtoProp(mainModule, "memory"),
    ];
    for (let i = 0; i < memProbes.length; i += 1) {
      const m = memProbes[i]();
      if (m && typeof m === "object" && m.buffer instanceof ArrayBuffer) {
        return m;
      }
    }
    return {
      get buffer() {
        const h =
          safeReadOwnOrProtoProp(mainModule, "HEAPU8") ||
          safeReadOwnOrProtoProp(mainModule, "HEAP8") ||
          safeReadOwnOrProtoProp(mainModule, "HEAP32") ||
          safeReadOwnOrProtoProp(candidate, "HEAPU8");
        if (h && h.buffer instanceof ArrayBuffer) return h.buffer;
        const wm = safeReadOwnOrProtoProp(candidate, "wasmMemory");
        if (wm instanceof ArrayBuffer) return wm;
        return null;
      },
    };
  }

  Object.defineProperty(normalized, "memory", {
    configurable: true,
    enumerable: true,
    get() {
      return resolveLiveMemoryObject();
    },
  });

  return {
    exports: normalized,
    mainModule,
  };
}

class MiniGameDualHotUpdateVm {
  constructor(wasmInstance, options = {}) {
    this.instance = wasmInstance;
    this.exports = wasmInstance.exports;
    this.colocated = Boolean(options.colocated);
    this.disposed = false;
  }

  static hasColocatedExports(candidate) {
    return resolveColocatedExportBag(candidate) !== null;
  }

  static resolveColocatedFromGlobal(targetRoot) {
    const r = targetRoot || (typeof globalThis !== "undefined" ? globalThis : null);
    if (!r || typeof r !== "object") return null;
    const gg = r.GameGlobal || r.$global || null;
    const candidates = [
      r.__godottsxGodotWasmModule,
      r.__godottsxGodotModule,
      r.__engine && r.__engine.module,
      gg && gg.__godottsxGodotWasmModule,
      gg && gg.__godottsxGodotModule,
      gg && gg.__engine && gg.__engine.module,
    ];
    for (let i = 0; i < candidates.length; i += 1) {
      if (candidates[i] && MiniGameDualHotUpdateVm.hasColocatedExports(candidates[i])) {
        return candidates[i];
      }
    }
    return null;
  }

  static fromColocatedModule(colocatedModule, { nodeCapacity = 16384, runtimeId = 0 } = {}) {
    const bag = resolveColocatedExportBag(colocatedModule);
    if (!bag) {
      throw new Error("未在同址主 WASM 中探测到双核热更导出符号 (jb_hu_init / jb_hu_load_jse)");
    }
    const rc = bag.exports.jb_hu_init(nodeCapacity >>> 0);
    if (rc !== 0) {
      throw new Error(`初始化同址双核热更虚拟机失败: rc=${rc}`);
    }
    if (typeof bag.exports.jb_hu_bind_godot_runtime === "function") {
      const rid =
        runtimeId >>> 0 ||
        (typeof bag.exports.godottsx_typed_abi_runtime_id === "function"
          ? Number(bag.exports.godottsx_typed_abi_runtime_id()) >>> 0
          : 0);
      if (rid > 0) {
        bag.exports.jb_hu_bind_godot_runtime(rid);
      }
    }
    return new MiniGameDualHotUpdateVm({ exports: bag.exports }, { colocated: true });
  }

  static async instantiate({
    wasmSource,
    colocatedModule = null,
    preferColocated = true,
    root = null,
    wasmPathInPackage = "wasm/godottsx_hotupdate_vm.wasm.br",
    nodeCapacity = 16384,
    hostBridge = {},
  } = {}) {
    if (colocatedModule && MiniGameDualHotUpdateVm.hasColocatedExports(colocatedModule)) {
      return MiniGameDualHotUpdateVm.fromColocatedModule(colocatedModule, { nodeCapacity });
    }
    if (!wasmSource && preferColocated !== false) {
      const detected = MiniGameDualHotUpdateVm.resolveColocatedFromGlobal(root);
      if (detected) {
        return MiniGameDualHotUpdateVm.fromColocatedModule(detected, { nodeCapacity });
      }
    }
    let instRef = null;
    const imports = createStandaloneWasmImports(
      () => (instRef ? instRef.exports.memory : null),
      hostBridge,
    );

    let instance;
    if (wasmSource instanceof WebAssembly.Module) {
      instance = await WebAssembly.instantiate(wasmSource, imports);
    } else if (wasmSource && (wasmSource instanceof ArrayBuffer || ArrayBuffer.isView(wasmSource))) {
      const bytes = ArrayBuffer.isView(wasmSource)
        ? new Uint8Array(wasmSource.buffer, wasmSource.byteOffset, wasmSource.byteLength)
        : new Uint8Array(wasmSource);
      const res = await WebAssembly.instantiate(bytes, imports);
      instance = res.instance || res;
    } else if (typeof WXWebAssembly !== "undefined" && typeof WXWebAssembly.instantiate === "function") {
      // WeChat Minigame compliant base-package `.wasm.br` loading
      const res = await WXWebAssembly.instantiate(wasmPathInPackage, imports);
      instance = res.instance || res;
    } else if (typeof TTWebAssembly !== "undefined" && typeof TTWebAssembly.instantiate === "function") {
      // Douyin Minigame compliant base-package `.wasm.br` loading
      const res = await TTWebAssembly.instantiate(wasmPathInPackage, imports);
      instance = res.instance || res;
    } else {
      throw new Error("未提供 wasmSource 且当前环境无 WXWebAssembly/TTWebAssembly");
    }

    instRef = instance;
    if (typeof instance.exports._initialize === "function") {
      instance.exports._initialize();
    }
    const rc = instance.exports.jb_hu_init(nodeCapacity >>> 0);
    if (rc !== 0) {
      throw new Error(`初始化小游戏双核热更虚拟机失败: rc=${rc}`);
    }
    return new MiniGameDualHotUpdateVm(instance, { colocated: false });
  }

  isColocated() {
    return this.colocated === true;
  }

  getColocatedCapabilities() {
    if (typeof this.exports.jb_hu_get_colocated_capabilities !== "function") return 0;
    return this.exports.jb_hu_get_colocated_capabilities() >>> 0;
  }

  bindGodotRuntime(runtimeId = 0) {
    if (typeof this.exports.jb_hu_bind_godot_runtime !== "function") return -1;
    return this.exports.jb_hu_bind_godot_runtime(runtimeId >>> 0) | 0;
  }

  bindGodotNodeHandle(slot, classId, handleLo, handleHi) {
    if (typeof this.exports.jb_hu_bind_godot_node_handle !== "function") return -1;
    return this.exports.jb_hu_bind_godot_node_handle(
      slot | 0,
      classId >>> 0,
      handleLo >>> 0,
      handleHi >>> 0,
    ) | 0;
  }

  bindGodotObject(slot, sdkOrNativeObj) {
    if (!sdkOrNativeObj || typeof sdkOrNativeObj !== "object") return -1;
    const raw = sdkOrNativeObj.nativeObject || sdkOrNativeObj;
    const classId = Number(raw.classId || raw.typedClassId || 0) >>> 0;
    const h = raw.objectHandle !== undefined ? raw.objectHandle : raw.typedObjectHandle;
    if (h === undefined || h === null) return -1;
    let lo = 0;
    let hi = 0;
    if (typeof h === "bigint") {
      lo = Number(h & 0xffffffffn) >>> 0;
      hi = Number((h >> 32n) & 0xffffffffn) >>> 0;
    } else {
      const n = Number(h);
      if (!Number.isFinite(n) || n <= 0) return -1;
      lo = n >>> 0;
      hi = Math.floor(n / 4294967296) >>> 0;
    }
    return this.bindGodotNodeHandle(slot, classId, lo, hi);
  }

  clearGodotNodeHandles() {
    if (typeof this.exports.jb_hu_clear_godot_node_handles !== "function") return -1;
    return this.exports.jb_hu_clear_godot_node_handles() | 0;
  }

  loadTvmJseBundle(jseBytes) {
    if (typeof this.exports.jb_hu_load_tvm_jse !== "function") {
      throw new Error("当前热更虚拟机不支持 jb_hu_load_tvm_jse");
    }
    const raw = ArrayBuffer.isView(jseBytes)
      ? new Uint8Array(jseBytes.buffer, jseBytes.byteOffset, jseBytes.byteLength)
      : new Uint8Array(jseBytes);
    const jsePtr = this.exports.jb_hu_alloc(raw.length);
    if (!jsePtr) throw new Error("WASM TVM .jse 缓冲区分配失败");
    try {
      new Uint8Array(this.exports.memory.buffer).set(raw, jsePtr);
      const rc = this.exports.jb_hu_load_tvm_jse(jsePtr, raw.length);
      new Uint8Array(this.exports.memory.buffer, jsePtr, raw.length).fill(0);
      if (rc !== 0) {
        const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
        throw new Error(`加载热更 TVM .jse 失败 (rc=${rc}): ${err}`);
      }
      return true;
    } finally {
      this.exports.jb_hu_free(jsePtr);
    }
  }

  withCString(str, fn) {
    const bytes = encodeUtf8Bytes(str);
    const ptr = this.exports.jb_hu_alloc(bytes.length + 1);
    if (!ptr) throw new Error("WASM CString 内存分配失败");
    try {
      const u8 = new Uint8Array(this.exports.memory.buffer);
      u8.set(bytes, ptr);
      u8[ptr + bytes.length] = 0;
      return fn(ptr, bytes.length);
    } finally {
      this.exports.jb_hu_free(ptr);
    }
  }

  setMasterKey(keyBytes) {
    const u8Key = keyBytes instanceof Uint8Array ? keyBytes : new Uint8Array(keyBytes);
    if (u8Key.length !== 32) throw new Error("热更主密钥必须为 32 字节");
    const ptr = this.exports.jb_hu_alloc(32);
    if (!ptr) throw new Error("WASM 密钥分配失败");
    try {
      new Uint8Array(this.exports.memory.buffer).set(u8Key, ptr);
      const rc = this.exports.jb_hu_set_master_key(ptr, 32);
      new Uint8Array(this.exports.memory.buffer, ptr, 32).fill(0);
      if (rc !== 0) throw new Error(`设置热更密钥失败: rc=${rc}`);
    } finally {
      this.exports.jb_hu_free(ptr);
    }
  }

  loadVendorJseBundle(vendorJseBytes) {
    const raw = ArrayBuffer.isView(vendorJseBytes)
      ? new Uint8Array(vendorJseBytes.buffer, vendorJseBytes.byteOffset, vendorJseBytes.byteLength)
      : new Uint8Array(vendorJseBytes);
    const jsePtr = this.exports.jb_hu_alloc(raw.length);
    if (!jsePtr) throw new Error("WASM vendor .jse 缓冲区分配失败");
    try {
      new Uint8Array(this.exports.memory.buffer).set(raw, jsePtr);
      const rc = this.exports.jb_hu_load_vendor_jse(jsePtr, raw.length);
      new Uint8Array(this.exports.memory.buffer, jsePtr, raw.length).fill(0);
      if (rc !== 0) {
        const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
        throw new Error(`加载热更 vendor.jse 失败 (rc=${rc}): ${err}`);
      }
      return true;
    } finally {
      this.exports.jb_hu_free(jsePtr);
    }
  }

  getLastTrapInfo() {
    if (typeof this.exports.jb_hu_get_last_trap_json !== "function") return { trapped: false };
    const raw = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_trap_json());
    return raw ? JSON.parse(raw) : { trapped: false };
  }

  loadJseBundle(jseBytes, entryHint = "entry.js") {
    const raw = ArrayBuffer.isView(jseBytes)
      ? new Uint8Array(jseBytes.buffer, jseBytes.byteOffset, jseBytes.byteLength)
      : new Uint8Array(jseBytes);
    const jsePtr = this.exports.jb_hu_alloc(raw.length);
    if (!jsePtr) throw new Error("WASM .jse 缓冲区分配失败");
    try {
      new Uint8Array(this.exports.memory.buffer).set(raw, jsePtr);
      const rc = this.withCString(entryHint, (hintPtr) =>
        this.exports.jb_hu_load_jse(jsePtr, raw.length, hintPtr),
      );
      new Uint8Array(this.exports.memory.buffer, jsePtr, raw.length).fill(0);
      if (rc !== 0) {
        const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
        throw new Error(`加载热更 .jse 失败 (rc=${rc}): ${err}`);
      }
      const metaRaw = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_script_meta_json());
      return metaRaw ? JSON.parse(metaRaw) : {};
    } finally {
      this.exports.jb_hu_free(jsePtr);
    }
  }

  instantiateClass(className, nodeHandle = 0, initialProps = null) {
    const propsStr = initialProps ? JSON.stringify(initialProps) : "";
    const id = this.withCString(className, (cPtr) =>
      this.withCString(propsStr, (pPtr) =>
        this.exports.jb_hu_instantiate_gdclass(cPtr, nodeHandle | 0, pPtr),
      ),
    );
    if (id < 0) {
      const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
      throw new Error(`实例化热更类 ${className} 失败 (rc=${id}): ${err}`);
    }
    return id;
  }

  tickInstance(instanceId, delta) {
    const rc = this.exports.jb_hu_tick_instance(instanceId | 0, +delta);
    if (rc !== 0) {
      throw new Error(`热更实例 Tick 失败 (id=${instanceId}, rc=${rc})`);
    }
  }

  callInstanceMethod(instanceId, methodName, args = []) {
    const argsJson = JSON.stringify(args);
    const retPtr = this.withCString(methodName, (mPtr) =>
      this.withCString(argsJson, (aPtr) =>
        this.exports.jb_hu_call_instance_json(instanceId | 0, mPtr, aPtr),
      ),
    );
    const jsonText = decodeUtf8CString(this.exports.memory, retPtr);
    if (!jsonText) {
      const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
      if (err) throw new Error(`热更方法 ${methodName} 执行异常: ${err}`);
      return undefined;
    }
    return JSON.parse(jsonText);
  }

  callModuleExport(moduleId, exportName, args = []) {
    const argsJson = JSON.stringify(args);
    const retPtr = this.withCString(moduleId, (modPtr) =>
      this.withCString(exportName, (expPtr) =>
        this.withCString(argsJson, (argPtr) =>
          this.exports.jb_hu_call_module_export_json(modPtr, expPtr, argPtr),
        ),
      ),
    );
    const jsonText = decodeUtf8CString(this.exports.memory, retPtr);
    if (!jsonText) {
      const err = decodeUtf8CString(this.exports.memory, this.exports.jb_hu_get_last_error());
      if (err) throw new Error(`热更模块方法 ${moduleId}.${exportName} 执行异常: ${err}`);
      return undefined;
    }
    return JSON.parse(jsonText);
  }

  getNodePosition3DView(nodeCount = 16384) {
    const ptr = this.exports.jb_hu_get_node_pos3d_buffer();
    if (!ptr) return null;
    return new Float32Array(this.exports.memory.buffer, ptr >>> 0, nodeCount * 3);
  }

  runGc() {
    if (typeof this.exports.jb_hu_run_gc === "function") {
      this.exports.jb_hu_run_gc();
      return true;
    }
    return false;
  }

  dispose() {
    if (!this.disposed) {
      this.exports.jb_hu_dispose();
      this.disposed = true;
    }
  }
}

/**
 * Co-Linear Memory Hot-Update Tier-2 Kernel Client:
 * Operates directly inside `godottsx_runtime.wasm` sharing Godot's single `WebAssembly.Memory`
 * (0 extra WASM heap overhead on iOS low-end minigames + direct C++ GDExtension `ptrcall`!).
 */
class MiniGameCoLinearHotUpdateKernel {
  constructor(sideExports, sharedWasmMemory) {
    this.exports = sideExports;
    this.memory = sharedWasmMemory;
  }

  alloc(byteLen) {
    return this.exports.godottsx_typed_abi_alloc(byteLen >>> 0) >>> 0;
  }

  free(ptr) {
    if (ptr) this.exports.godottsx_typed_abi_free(ptr >>> 0);
  }

  loadRawTvmBytecode(tvmBytes) {
    const u8 = ArrayBuffer.isView(tvmBytes)
      ? new Uint8Array(tvmBytes.buffer, tvmBytes.byteOffset, tvmBytes.byteLength)
      : new Uint8Array(tvmBytes);
    const ptr = this.alloc(u8.length);
    if (!ptr) throw new Error("共享线性内存分配 TVM 字节码失败");
    try {
      new Uint8Array(this.memory.buffer).set(u8, ptr);
      const count = this.exports.godottsx_hotupdate_tvm_load_raw(ptr, u8.length);
      if (count < 0) throw new Error(`挂载同址 TVM 超指令核失败: rc=${count}`);
      return count;
    } finally {
      this.free(ptr);
    }
  }

  bindInstance(instId, fieldCount, runtimeId = 0, handleLo = 0, handleHi = 0) {
    const ptr =
      this.exports.godottsx_hotupdate_tvm_bind_instance(
        instId | 0,
        runtimeId >>> 0,
        handleLo >>> 0,
        handleHi >>> 0,
        fieldCount >>> 0,
      ) >>> 0;
    if (!ptr) throw new Error(`绑定同址实例槽位失败: id=${instId}`);
    return {
      fieldsPtr: ptr,
      getFieldsView: () => new Float64Array(this.memory.buffer, ptr, Math.max(1, fieldCount >>> 0)),
    };
  }

  callF64(funcId, selfInstId = -1, a0 = 0, a1 = 0, a2 = 0, a3 = 0, argc = 0) {
    return this.exports.godottsx_hotupdate_tvm_call_f64(
      funcId >>> 0,
      selfInstId | 0,
      +a0,
      +a1,
      +a2,
      +a3,
      argc >>> 0,
    );
  }

  callLinearBuffer(funcId, bufPtr, bufByteLen, iArg = 0, fArg0 = 0, fArg1 = 0, selfInstId = -1) {
    const outPtr = this.alloc(8);
    try {
      const rc = this.exports.godottsx_hotupdate_tvm_call_buf(
        funcId >>> 0,
        selfInstId | 0,
        bufPtr >>> 0,
        bufByteLen >>> 0,
        iArg | 0,
        +fArg0,
        +fArg1,
        outPtr,
      );
      if (rc !== 0) {
        const trap = this.getLastTrap();
        throw new Error(trap ? trap.token : `同址线性内存超指令执行失败: rc=${rc}`);
      }
      return new Float64Array(this.memory.buffer, outPtr, 1)[0];
    } finally {
      this.free(outPtr);
    }
  }

  tickBatch(instIdsInt32, funcId, delta) {
    const count = instIdsInt32.length >>> 0;
    const byteLen = count * 4;
    const ptr = this.alloc(Math.max(4, byteLen));
    try {
      if (count > 0) {
        new Int32Array(this.memory.buffer, ptr, count).set(instIdsInt32);
      }
      const rc = this.exports.godottsx_hotupdate_tvm_tick_batch(ptr, count, funcId >>> 0, +delta);
      if (rc !== 0) {
        const trap = this.getLastTrap();
        throw new Error(trap ? trap.token : `同址批量实体 Tick 失败: rc=${rc}`);
      }
    } finally {
      this.free(ptr);
    }
  }

  getLastTrap() {
    const ptr = this.alloc(16);
    try {
      const trapped = this.exports.godottsx_hotupdate_tvm_last_trap(ptr);
      if (!trapped) return null;
      const u32 = new Uint32Array(this.memory.buffer, ptr, 4);
      const trapCode = u32[3] | 0;
      return {
        trapped: true,
        funcId: u32[1],
        pc: u32[2],
        trapCode,
        token: `JB_TVM_TRAP:fn=${u32[1]}:pc=${u32[2]}:op=169:code=${trapCode}`,
      };
    } finally {
      this.free(ptr);
    }
  }
}

module.exports = {
  MiniGameDualHotUpdateVm,
  MiniGameCoLinearHotUpdateKernel,
  createStandaloneWasmImports,
};
