"use strict";

function createStandaloneWasmImports(getMemory, hostBridge = {}) {
  return {
    env: {
      emscripten_notify_memory_growth: () => {
        if (typeof hostBridge.onMemoryGrowth === "function") {
          hostBridge.onMemoryGrowth();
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

class MiniGameDualHotUpdateVm {
  constructor(wasmInstance) {
    this.instance = wasmInstance;
    this.exports = wasmInstance.exports;
    this.disposed = false;
  }

  static async instantiate({ wasmSource, wasmPathInPackage = "wasm/godottsx_hotupdate_vm.wasm.br", nodeCapacity = 16384 } = {}) {
    let instRef = null;
    const imports = createStandaloneWasmImports(() => (instRef ? instRef.exports.memory : null));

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
    return new MiniGameDualHotUpdateVm(instance);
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
