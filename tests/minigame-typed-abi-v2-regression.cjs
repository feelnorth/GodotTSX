#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wasmSourcePath = "native/godottsx_runtime/web/godottsx_typed_abi_v2.cpp";
assert.ok(fs.existsSync(path.join(root, wasmSourcePath)), `${wasmSourcePath} 必须存在。`);
const wasmArtifactPath = path.join(
  root,
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
);
assert.ok(fs.existsSync(wasmArtifactPath), "小游戏 ABI 回归必须检查真实 Web WASM 产物。");

const wasmSource = read(wasmSourcePath);
const runtimeSources = read("native/godottsx_runtime/build/scons/runtime_sources.py");
const shared = read("mini-game-host/shared-sdk/godot-typed-abi.js");
const manifest = read("mini-game-host/shared-sdk/commercial-manifest.js");
const wechatPackager = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
const douyinPackager = read("tools/package-douyin-minigame/package-douyin-minigame.cjs");
const nativeRuntime = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
const wechatRuntimeRunner = read("tests/run-wechat-devtools-runtime-log.cjs");

for (const exportName of [
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]) {
  assert.match(wasmSource, new RegExp(`extern \\\"C\\\"[\\s\\S]*?${exportName}`));
  assert.match(shared, new RegExp(exportName));
}

const realWasmModule = new WebAssembly.Module(fs.readFileSync(wasmArtifactPath));
const realWasmExports = new Set(WebAssembly.Module.exports(realWasmModule).map(item => item.name));
for (const exportName of [
  "godottsx_typed_abi_version",
  "godottsx_typed_abi_capabilities",
  "godottsx_typed_abi_dispatch_v2",
  "godottsx_typed_abi_resume_v2",
  "godottsx_typed_abi_discard_v2",
  "godottsx_typed_container_batch_read",
  "godottsx_typed_container_batch_write",
]) {
  assert.ok(realWasmExports.has(exportName), `真实 WASM 产物缺少 ABI v2 导出：${exportName}`);
}
assert.doesNotMatch(wasmSource, /int32_t\s+godottsx_typed_container_release\s*\(/);
assert.doesNotMatch(shared, /native\.exports\.godottsx_typed_container_release\s*\(/);

assert.match(wasmSource, /GodotTSXTypedArgDescriptorV2/);
assert.match(wasmSource, /GodotTSXTypedMutationRecordV2/);
assert.match(wasmSource, /linear_memory/);
assert.match(wasmSource, /bounds/i);
assert.match(runtimeSources, /web\/godottsx_typed_abi_v2\.cpp/);
for (const directOperation of [
  "create",
  "size",
  "get_indexed",
  "set_indexed",
  "push_back",
  "clear",
  "duplicate",
  "release",
]) {
  assert.match(
    wasmSource,
    new RegExp(`variant_cells\\(\\)\\.${directOperation}\\(`),
    `WASM PackedArray 路径必须调用 VariantCellStore.${directOperation} 直接操作。`,
  );
}
const packedBatchBranch = sourceBetween(
  wasmSource,
  "if (handle.kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY)",
  "Variant container;",
);
assert.doesNotMatch(
  packedBatchBranch,
  /packed_type_probe|variant_cells\(\)\.read\(handle/,
  "WASM PackedArray descriptor 路径不得读取整个容器副本来探测类型。",
);
assert.match(shared, /CREATE_PACKED:\s*11/);
assert.match(shared, /RELEASE:\s*12/);
assert.match(shared, /CREATE_CONTAINER:\s*13/);
assert.match(shared, /CLEAR:\s*14/);
assert.match(shared, /createPackedArray\(/);
assert.match(shared, /createContainer\(/);
assert.match(shared, /packedWireKind/);
assert.match(shared, /const VARIANT_HANDLE = Symbol\(/);
assert.match(shared, /const PACKED_WIRE_KIND = Symbol\(/);
assert.doesNotMatch(shared, /Symbol\.for\(/);
assert.match(shared, /definePrivateState\(this, VARIANT_HANDLE/);
assert.match(shared, /function getHandle\(/);
assert.match(packedBatchBranch, /case\s+JSB_TYPED_CONTAINER_RELEASE/);
assert.match(wasmSource, /begin_mutation_transaction\s*\(/);
assert.match(wasmSource, /case\s+JSB_TYPED_CONTAINER_ERASE:[\s\S]{0,320}array\.find\([\s\S]{0,160}result\s*=\s*erased/);
assert.match(wasmSource, /reserve_container_response\s*\(/);
assert.match(wasmSource, /commit_mutation_transaction\s*\(/);
assert.match(wasmSource, /rollback_mutation_transaction\s*\(/);
assert.match(wasmSource, /validate_packed_array_type\s*\(/);

assert.match(shared, /godottsx-typed-abi-v2/);
assert.match(shared, /capability/i);
assert.match(shared, /WebAssembly\.Memory|HEAPU8/);
assert.doesNotMatch(shared, /ccall\([^\n]*\["object"\]/);
assert.doesNotMatch(shared, /JSON\.stringify\([^\n]*typed/i);
assert.match(shared, /class GodotPackedArrayRef/);
assert.match(shared, /handle\.kind\s*===\s*4/);
assert.match(shared, /BigInt64Array/);

for (const [label, source] of [["微信", wechatPackager], ["抖音", douyinPackager]]) {
  assert.doesNotMatch(source, /requiredSmoke/, `${label} 不得合成 requiredSmoke 成功。`);
  assert.match(source, /godottsx_typed_abi_version/);
  assert.match(source, /godottsx_typed_abi_capabilities/);
  assert.match(source, /JSB_TYPED_ABI_CAPABILITY_MISSING/);
  assert.match(source, /typed-abi-v2-continuation-probe-passed/);
  assert.match(source, /containerBatchWrite/);
  assert.match(source, /80\s*\*\s*1024/);
  assert.match(source, /continuationProbeSideEffectCount/);
  assert.doesNotMatch(source, /constructObject\(100843,\s*["']JSON["']\)/);
  assert.doesNotMatch(source, /\.call\(\s*214751/);
}

assert.match(manifest, /godottsx-typed-abi-v2/);
assert.doesNotMatch(manifest, /godottsx-typed-abi-v1/);
assert.doesNotMatch(manifest, /requiredSmoke/);

assert.match(nativeRuntime, /install_web_typed_abi_v2_session/);
assert.match(nativeRuntime, /JSB_TYPED_ABI_SESSION_REGISTER_FAILED/);
assert.match(nativeRuntime, /bundle_loaded\s*=\s*initialized/);
assert.match(wechatRuntimeRunner, /typed-abi-v2-contract-passed/);
assert.match(wechatRuntimeRunner, /abiVersion\s*===\s*2|Number\([^)]*abiVersion[^)]*\)\s*===\s*2/);
assert.match(wechatRuntimeRunner, /dispatcherBackend\s*===\s*["']web-wasm-typed-abi["']/);

const sharedSdk = require("../mini-game-host/shared-sdk/godot-typed-abi.js");
assert.equal(sharedSdk.TYPED_ABI_V2_VERSION, 2);
assert.equal(sharedSdk.TYPED_ABI_V2_REQUIRED_CAPABILITIES, 0xff);

const memory = new WebAssembly.Memory({ initial: 256 });
let allocationCursor = 1024;
let releasedContainerCount = 0;
let nextPackedSlot = 100;
let pendingResponse = null;
let continuationProbeSideEffectCount = 0;
const packedStores = new Map();
const wasmModule = {
  runtimeId: 17,
  wasmMemory: memory,
  get HEAPU8() {
    return new Uint8Array(memory.buffer);
  },
  _malloc(size) {
    const pointer = (allocationCursor + 7) & ~7;
    allocationCursor = pointer + size;
    return pointer;
  },
  _free() {},
  godottsx_typed_abi_version() {
    return 2;
  },
  godottsx_typed_abi_capabilities() {
    return 0xff;
  },
  godottsx_typed_abi_runtime_id() {
    return 17;
  },
  godottsx_typed_abi_dispatch_v2(runtimeId, requestPointer, requestSize, responsePointer, responseSize) {
    assert.equal(runtimeId, 17);
    assert.ok(requestSize >= 64);
    assert.ok(responseSize >= 96);
    const view = new DataView(memory.buffer);
    assert.equal(view.getUint32(requestPointer, true), 0x3242534a);
    assert.equal(view.getUint32(requestPointer + 4, true), 2);
    assert.equal(view.getUint32(requestPointer + 8, true), 17);
    const methodId = view.getUint32(requestPointer + 20, true);
    if (methodId === 999) {
      continuationProbeSideEffectCount += 1;
      const encoded = encodeLargeStringResponse(80 * 1024);
      assert.ok(encoded.length > responseSize);
      pendingResponse = encoded;
      view.setUint32(responsePointer, 0x3242534a, true);
      view.setUint32(responsePointer + 4, 2, true);
      view.setInt32(responsePointer + 8, -10, true);
      view.setUint32(responsePointer + 16, encoded.length, true);
      view.setUint32(responsePointer + 20, 1, true);
      view.setUint32(responsePointer + 28, 32, true);
      return -10;
    }
    view.setUint32(responsePointer, 0x3242534a, true);
    view.setUint32(responsePointer + 4, 2, true);
    view.setInt32(responsePointer + 8, 0, true);
    view.setUint32(responsePointer + 16, 32, true);
    view.setUint32(responsePointer + 28, 96, true);
    view.setUint32(responsePointer + 32, 3, true);
    view.setFloat64(responsePointer + 64, 42.5, true);
    return 0;
  },
  godottsx_typed_container_batch_read(runtimeId, requestPointer, requestSize, responsePointer) {
    assert.equal(runtimeId, 17);
    const view = new DataView(memory.buffer);
    assert.equal(view.getUint32(requestPointer, true), 0x3242534a);
    assert.equal(view.getUint32(requestPointer + 12, true), 1);
    assert.ok(requestSize >= 184);
    const operationPointer = requestPointer + 32;
    const slot = view.getUint32(operationPointer + 12, true);
    const handleKind = view.getUint32(operationPointer + 20, true);
    const operation = view.getUint32(operationPointer, true);
    if (handleKind === 4 || operation === sharedSdk.CONTAINER_OPERATION.CREATE_PACKED) {
      return processPackedOperation(false, view, operationPointer, responsePointer, slot);
    }
    writeScalarResponse(view, responsePointer, 3, 4);
    return 0;
  },
  godottsx_typed_container_batch_write(runtimeId, requestPointer, requestSize, responsePointer) {
    assert.equal(runtimeId, 17);
    assert.ok(requestSize >= 184);
    const view = new DataView(memory.buffer);
    const operationPointer = requestPointer + 32;
    const slot = view.getUint32(operationPointer + 12, true);
    const handleRuntimeId = view.getUint32(operationPointer + 8, true);
    const generation = view.getUint32(operationPointer + 16, true);
    const handleKind = view.getUint32(operationPointer + 20, true);
    const operation = view.getUint32(operationPointer, true);
    if (operation === sharedSdk.CONTAINER_OPERATION.RELEASE && handleKind !== 4) {
      if (handleRuntimeId !== 17 || generation !== 2 || handleKind !== 2) return -6;
      releasedContainerCount += 1;
      writeValueResponse(view, responsePointer, true);
      return 0;
    }
    if (handleKind === 4 || operation === sharedSdk.CONTAINER_OPERATION.CREATE_PACKED) {
      return processPackedOperation(true, view, operationPointer, responsePointer, slot);
    }
    writeScalarResponse(view, responsePointer, 1, 1);
    return 0;
  },
  godottsx_typed_abi_resume_v2(runtimeId, continuationId, responsePointer, responseSize) {
    if (runtimeId !== 17 || continuationId !== 1 || !pendingResponse || responseSize !== pendingResponse.length) return -6;
    new Uint8Array(memory.buffer, responsePointer, responseSize).set(pendingResponse);
    pendingResponse = null;
    return 0;
  },
  godottsx_typed_abi_discard_v2() {
    pendingResponse = null;
    return 0;
  },
};

const bridge = sharedSdk.createTypedAbiBridge({ module: wasmModule });
assert.equal(bridge.abiVersion, 2);
assert.equal(bridge.capabilities, 0xff);
assert.equal(bridge.callTypedMethod(1, 0, 2, [3]), 42.5);
const arrayHandle = { runtimeId: 17, slot: 3, generation: 2, kind: 2 };
const array = new sharedSdk.GodotArrayRef(bridge, arrayHandle);
assert.equal(array.handle, undefined);
assert.equal(Object.getOwnPropertyNames(array).includes("handle"), false);
assert.equal(bridge.containerRead(array, sharedSdk.CONTAINER_OPERATION.SIZE), 4);
assert.equal(bridge.containerWrite(array, sharedSdk.CONTAINER_OPERATION.PUSH, undefined, 9), true);
array.dispose();
assert.equal(releasedContainerCount, 1);
assert.throws(
  () => bridge.releaseContainer({ ...arrayHandle, runtimeId: 99 }),
  /JSB_TYPE_MISMATCH/,
);

const packedCases = [
  [37, 1, 255, Uint8Array],
  [38, -2, 2147483647, Int32Array],
  [39, 9007199254740993n, -9007199254740993n, BigInt64Array],
  [40, 1.25, 2.5, Float32Array],
  [41, 1.5, 3.25, Float64Array],
  [42, "初始", "替换", Array],
  [43, { x: 1, y: 2 }, { x: 3, y: 4 }, Array],
  [44, { x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }, Array],
  [45, { r: 0.1, g: 0.2, b: 0.3, a: 0.4 }, { r: 0.5, g: 0.6, b: 0.7, a: 0.8 }, Array],
  [46, { x: 1, y: 2, z: 3, w: 4 }, { x: 5, y: 6, z: 7, w: 8 }, Array],
];

for (const [wireKind, initialValue, replacementValue, snapshotType] of packedCases) {
  const packed = bridge.createPackedArray(packedSnapshot(wireKind, [initialValue]), wireKind);
  assert.equal(packed.handle, undefined, `Packed kind ${wireKind} 不得公开 handle。`);
  assert.equal(packed.wireKind, undefined, "PackedArray wire kind 必须是 backend 私有状态。");
  assert.equal(Object.getOwnPropertyNames(packed).includes("handle"), false);
  assert.equal(Object.keys(packed).includes("handle"), false);
  assert.equal(JSON.stringify(packed).includes("handle"), false);
  assert.equal(packed.length, 1);
  assert.deepEqual(packed.get(0), initialValue);
  packed.set(0, replacementValue);
  assert.deepEqual(packed.get(0), replacementValue);
  assert.equal(packed.push(initialValue), 2);
  const duplicated = packed.duplicate();
  assert.equal(duplicated.length, 2);
  assert.throws(() => packed.get(99), /JSB_TYPED_ABI_NATIVE_ERROR/);
  packed.clear();
  assert.equal(packed.length, 0);
  const snapshot = duplicated.snapshot();
  assert.ok(snapshot instanceof snapshotType, `Packed kind ${wireKind} snapshot 类型错误。`);
  assert.deepEqual(Array.from(snapshot), [replacementValue, initialValue]);
  packed.dispose();
  duplicated.dispose();
}

assert.throws(
  () => bridge.containerRead(
    { runtimeId: 17, slot: 0xffff, generation: 1, kind: 4 },
    sharedSdk.CONTAINER_OPERATION.SIZE,
    undefined,
    sharedSdk.VALUE_KIND.PACKED_BYTE_ARRAY,
  ),
  /JSB_TYPE_MISMATCH/,
  "伪造 PackedArray wrapper 必须在进入 ABI 前 fail-closed。",
);

const continuationPayload = bridge.callTypedMethod(1, 0, 999, []);
assert.equal(continuationPayload.length, 80 * 1024);
assert.equal(continuationProbeSideEffectCount, 1, "80 KiB continuation 不得重复执行原生副作用。");

assert.throws(
  () => sharedSdk.createTypedAbiBridge({
    module: { ...wasmModule, godottsx_typed_abi_version: () => 1 },
  }),
  /JSB_TYPED_ABI_VERSION_MISMATCH/,
);
assert.throws(
  () => sharedSdk.createTypedAbiBridge({
    module: { ...wasmModule, godottsx_typed_abi_capabilities: () => 0x01 },
  }),
  /JSB_TYPED_ABI_CAPABILITY_MISSING/,
);
assert.throws(
  () => sharedSdk.createTypedAbiBridge({
    module: { ...wasmModule, runtimeId: 99 },
  }),
  /JSB_TYPED_ABI_RUNTIME_STALE/,
);

{
  let fastCallCount = 0;
  let fastSlowDispatchCount = 0;
  const setCalls = [];
  const fastModule = {
    ...wasmModule,
    godottsx_typed_abi_dispatch_v2() {
      fastSlowDispatchCount += 1;
      throw new Error("fast path must not invoke godottsx_typed_abi_dispatch_v2");
    },
    godottsx_web_fast_call_0(runtimeId, classId, methodId, lo, hi, outPtr) {
      assert.equal(runtimeId, 17);
      fastCallCount += 1;
      new DataView(memory.buffer).setFloat64(outPtr, 99, true);
      return 2; // INT
    },
    godottsx_web_fast_call_obj1(runtimeId, classId, methodId, lo, hi, argCls, argLo, argHi, outPtr) {
      fastCallCount += 1;
      assert.equal(argCls, 12);
      assert.equal(argLo, 7);
      assert.equal(argHi, 0);
      return 0; // NIL
    },
    godottsx_web_fast_call_vec3(runtimeId, classId, methodId, lo, hi, x, y, z, outPtr) {
      fastCallCount += 1;
      new DataView(memory.buffer).setFloat64(outPtr, x + 1, true);
      new DataView(memory.buffer).setFloat64(outPtr + 8, y + 2, true);
      new DataView(memory.buffer).setFloat64(outPtr + 16, z + 3, true);
      return 5; // VECTOR3
    },
    godottsx_web_fast_get_prop(runtimeId, classId, propId, lo, hi, outPtr, resPtr) {
      fastCallCount += 1;
      if (propId === 501) {
        writeValueResponse(new DataView(memory.buffer), resPtr, "fallback-ok");
        return 7; // FALLBACK_ENCODED
      }
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, 11, true);
      f64.setFloat64(outPtr + 8, 22, true);
      f64.setFloat64(outPtr + 16, 33, true);
      return 5; // VECTOR3
    },
    godottsx_web_fast_set_bool(runtimeId, classId, propId, lo, hi, value) {
      fastCallCount += 1;
      setCalls.push(["bool", propId, value]);
      return 0;
    },
    godottsx_web_fast_set_number(runtimeId, classId, propId, lo, hi, value, isInt) {
      fastCallCount += 1;
      setCalls.push(["number", propId, value, isInt]);
      return 0;
    },
    godottsx_web_fast_set_vec3(runtimeId, classId, propId, lo, hi, x, y, z) {
      fastCallCount += 1;
      setCalls.push(["vec3", propId, x, y, z]);
      return 0;
    },
    godottsx_web_fast_singleton_int1(runtimeId, classId, methodId, arg0, outPtr) {
      fastCallCount += 1;
      new DataView(memory.buffer).setFloat64(outPtr, arg0 === 1 ? 1 : 0, true);
      return 1; // BOOL
    },
    godottsx_web_fast_free_object(runtimeId, lo, hi) {
      fastCallCount += 1;
      assert.equal(lo, 5);
      assert.equal(hi, 0);
      return 1;
    },
    godottsx_web_fast_call_bool1(runtimeId, classId, methodId, lo, hi, arg0, outPtr) {
      fastCallCount += 1;
      new DataView(memory.buffer).setFloat64(outPtr, arg0 ? 1 : 0, true);
      return 1; // BOOL
    },
    godottsx_web_fast_call_num1(runtimeId, classId, methodId, lo, hi, arg0, isInt, outPtr) {
      fastCallCount += 1;
      new DataView(memory.buffer).setFloat64(outPtr, arg0 + (isInt ? 10 : 0.5), true);
      return isInt ? 2 : 3;
    },
    godottsx_web_fast_call_str1(runtimeId, classId, methodId, lo, hi, strPtr, strLen, outPtr) {
      fastCallCount += 1;
      const text = strLen > 0 ? new TextDecoder().decode(new Uint8Array(memory.buffer, strPtr, strLen)) : "";
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, 88, true);
      f64.setFloat64(outPtr + 8, 0, true);
      f64.setFloat64(outPtr + 16, text.length, true);
      return 6; // OBJECT
    },
    godottsx_web_fast_call_vec2(runtimeId, classId, methodId, lo, hi, x, y, outPtr) {
      fastCallCount += 1;
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, x * 2, true);
      f64.setFloat64(outPtr + 8, y * 2, true);
      return 4; // VECTOR2
    },
    godottsx_web_fast_call_num2(runtimeId, classId, methodId, lo, hi, a0, a0Int, a1, a1Int, outPtr) {
      fastCallCount += 1;
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, a0, true);
      f64.setFloat64(outPtr + 8, a1, true);
      f64.setFloat64(outPtr + 16, a0Int + a1Int, true);
      f64.setFloat64(outPtr + 24, 1, true);
      return 9; // QUATERNION
    },
    godottsx_web_fast_call_vec3_2(runtimeId, classId, methodId, lo, hi, x0, y0, z0, x1, y1, z1, outPtr) {
      fastCallCount += 1;
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, x0 + x1, true);
      f64.setFloat64(outPtr + 8, y0 + y1, true);
      f64.setFloat64(outPtr + 16, z0 + z1, true);
      f64.setFloat64(outPtr + 24, 0.5, true);
      return 10; // COLOR
    },
    godottsx_web_fast_set_str(runtimeId, classId, propId, lo, hi, strPtr, strLen) {
      fastCallCount += 1;
      const text = strLen > 0 ? new TextDecoder().decode(new Uint8Array(memory.buffer, strPtr, strLen)) : "";
      setCalls.push(["str", propId, text]);
      return 0;
    },
    godottsx_web_fast_set_vec2(runtimeId, classId, propId, lo, hi, x, y) {
      fastCallCount += 1;
      setCalls.push(["vec2", propId, x, y]);
      return 0;
    },
    godottsx_web_fast_set_vec4(runtimeId, classId, propId, lo, hi, a, b, c, d, kind) {
      fastCallCount += 1;
      setCalls.push(["vec4", propId, a, b, c, d, kind]);
      return 0;
    },
    godottsx_web_fast_set_obj(runtimeId, classId, propId, lo, hi, argCls, argLo, argHi) {
      fastCallCount += 1;
      setCalls.push(["obj", propId, argCls, argLo, argHi]);
      return 0;
    },
    godottsx_web_fast_construct(runtimeId, classId, outPtr) {
      fastCallCount += 1;
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, 123, true);
      f64.setFloat64(outPtr + 8, 0, true);
      f64.setFloat64(outPtr + 16, classId, true);
      return 6; // OBJECT
    },
    godottsx_web_fast_singleton_0(runtimeId, classId, methodId, outPtr) {
      fastCallCount += 1;
      const f64 = new DataView(memory.buffer);
      f64.setFloat64(outPtr, 1, true);
      f64.setFloat64(outPtr + 8, 2, true);
      f64.setFloat64(outPtr + 16, 3, true);
      f64.setFloat64(outPtr + 24, 4, true);
      return 8; // VECTOR4
    },
    godottsx_web_fast_singleton_str1(runtimeId, classId, methodId, strPtr, strLen, outPtr) {
      fastCallCount += 1;
      const text = strLen > 0 ? new TextDecoder().decode(new Uint8Array(memory.buffer, strPtr, strLen)) : "";
      new DataView(memory.buffer).setFloat64(outPtr, text.length, true);
      return 2; // INT
    },
  };
  const fastBridge = sharedSdk.createTypedAbiBridge({ module: fastModule });
  const handleObj = fastBridge.wrapTypedObject(10, 5);
  assert.strictEqual(fastBridge.wrapTypedObject(10, 5), handleObj, "WeakRef wrapper cache must reuse frozen wrapper");
  assert.equal(handleObj.__godottsxCallById(1), 99);
  assert.equal(handleObj.__godottsxCallById(2, fastBridge.wrapTypedObject(12, 7)), null);
  assert.deepEqual(handleObj.__godottsxCallById(3, { x: 1, y: 2, z: 3 }), { x: 2, y: 4, z: 6 });
  assert.equal(handleObj.__godottsxCallById(4, true), true);
  assert.equal(handleObj.__godottsxCallById(5, 5), 15);
  assert.equal(handleObj.__godottsxCallById(6, 2.5), 3.0);
  const strObjRes = handleObj.__godottsxCallById(7, "ball_99");
  assert.equal(strObjRes.objectHandle, 88);
  assert.equal(strObjRes.classId, 7);
  assert.deepEqual(handleObj.__godottsxCallById(8, { x: 3, y: 4 }), { x: 6, y: 8 });
  assert.deepEqual(handleObj.__godottsxCallById(9, 10, 2.5), { __godotType: "Quaternion", x: 10, y: 2.5, z: 1, w: 1 });
  assert.deepEqual(handleObj.__godottsxCallById(10, { x: 0.1, y: 0.2, z: 0.3 }, { x: 0.2, y: 0.3, z: 0.4 }), {
    r: 0.1 + 0.2,
    g: 0.2 + 0.3,
    b: 0.3 + 0.4,
    a: 0.5,
  });
  assert.deepEqual(fastBridge.getTypedProperty(10, 5, 500), { x: 11, y: 22, z: 33 });
  assert.equal(fastBridge.getTypedProperty(10, 5, 501), "fallback-ok");
  assert.equal(fastBridge.setTypedProperty(10, 5, 600, false), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 601, 1.5), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 602, { x: 4, y: 5, z: 6 }), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 603, "hero"), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 604, { x: 7, y: 8 }), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 605, { __godotType: "Quaternion", x: 0, y: 0, z: 0, w: 1 }), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 606, { r: 1, g: 0, b: 0, a: 1 }), null);
  assert.equal(fastBridge.setTypedProperty(10, 5, 607, strObjRes), null);
  const constructed = fastBridge.constructObject(1000, "Object");
  assert.equal(constructed.objectHandle, 123);
  assert.deepEqual(fastBridge.callSingletonTypedMethod(1026, 213010, []), { x: 1, y: 2, z: 3, w: 4 });
  assert.equal(fastBridge.callSingletonTypedMethod(1026, 213011, ["hello"]), 5);
  assert.equal(fastBridge.callSingletonTypedMethod(1026, 213012, [1]), true);
  assert.equal(fastBridge.callSingletonTypedMethodInt1(1026, 213012, 2), false);
  assert.equal(fastBridge.freeObject(5), true);
  assert.notStrictEqual(fastBridge.wrapTypedObject(10, 5), handleObj, "freeObject must evict wrapper cache");
  assert.equal(fastSlowDispatchCount, 0);
  assert.equal(fastCallCount, 26);
  assert.deepEqual(setCalls, [
    ["bool", 600, 0],
    ["number", 601, 1.5, 0],
    ["vec3", 602, 4, 5, 6],
    ["str", 603, "hero"],
    ["vec2", 604, 7, 8],
    ["vec4", 605, 0, 0, 0, 1, 1],
    ["vec4", 606, 1, 0, 0, 1, 2],
    ["obj", 607, 7, 88, 0],
  ]);

  // §1 fast_call_str_obj + re-entrant fast scratch stack + JSB_FAST_RET_STRING (kind=11)
  let reentrantSlowFallback = 0;
  const reentrantOutPtrs = [];
  const reentrantFastNames = [];
  let reentrantBridge = null;
  const reentrantModule = {
    ...wasmModule,
    godottsx_typed_abi_dispatch_v2(...args) {
      reentrantSlowFallback += 1;
      return wasmModule.godottsx_typed_abi_dispatch_v2(...args);
    },
    godottsx_web_fast_call_str_obj(
      _rid, _cls, _mid, _lo, _hi, strPtr, strLen, argCls, argLo, _argHi, outPtr, _resPtr, _resSize,
    ) {
      reentrantOutPtrs.push(outPtr);
      const signalName = new TextDecoder().decode(new Uint8Array(memory.buffer, strPtr, strLen));
      assert.equal(signalName, "body_entered");
      // Simulate synchronous re-entrant signal callback reading body.name (ASCII + UTF-8)
      reentrantFastNames.push(reentrantBridge.getTypedProperty(argCls, argLo, 701));
      reentrantFastNames.push(reentrantBridge.getTypedProperty(argCls, argLo, 702));
      reentrantFastNames.push(reentrantBridge.getTypedProperty(argCls, argLo, 703));
      new DataView(memory.buffer).setFloat64(outPtr, 0, true);
      return 2; // JSB_FAST_RET_INT (Error.OK = 0)
    },
    godottsx_web_fast_get_prop(_rid, _cls, propId, _lo, _hi, outPtr, resPtr, resSize) {
      reentrantOutPtrs.push(outPtr);
      const text = propId === 701 ? "Body_42" : propId === 702 ? "怪物_42" : "";
      const encoded = new TextEncoder().encode(text);
      assert.ok(encoded.length <= resSize);
      new Uint8Array(memory.buffer, resPtr, encoded.length).set(encoded);
      new DataView(memory.buffer).setFloat64(outPtr, encoded.length, true);
      return 11; // JSB_FAST_RET_STRING
    },
  };
  reentrantBridge = sharedSdk.createTypedAbiBridge({ module: reentrantModule });
  const emitter = reentrantBridge.wrapTypedObject(10, 50);
  const bodyArg = reentrantBridge.wrapTypedObject(12, 51);
  assert.equal(emitter.__godottsxCallById(99, "body_entered", bodyArg), 0);
  assert.deepEqual(reentrantFastNames, ["Body_42", "怪物_42", ""]);
  assert.equal(reentrantSlowFallback, 0, "Re-entrant body.name inside emitSignal must NOT fall back to dispatch_v2");
  assert.notEqual(reentrantOutPtrs[0], reentrantOutPtrs[1], "Nested fast call must use a distinct scratch frame slot");

  // Verify C++ fast-path and hybrid O(1) handle table contracts
  const compactBindingsSrc = read("native/godottsx_runtime/web/web_compact_bindings.cpp");
  const handlesHdrSrc = read("native/godottsx_runtime/core/godottsx_typed_handles.h");
  const handlesCppSrc = read("native/godottsx_runtime/core/godottsx_typed_handles.cpp");
  assert.match(wasmSource, /godottsx_web_fast_call_str_obj/);
  assert.match(wasmSource, /JSB_FAST_RET_STRING\s*=\s*11/);
  assert.match(compactBindingsSrc, /web_compact_fast_get_prop\s*\(/);
  assert.match(compactBindingsSrc, /web_compact_fast_set_vec3\s*\(/);
  assert.match(compactBindingsSrc, /string_to_utf8_chars/);
  assert.match(compactBindingsSrc, /s_web_prop_resolve_cache/);
  assert.match(handlesHdrSrc, /kFastSlotCapacityLimit/);
  assert.match(handlesCppSrc, /fast_slots/);
  assert.match(handlesCppSrc, /handles\.insert\(handle_slot,\s*handle\)/);
}

console.log("小游戏 WASM Typed ABI v2 结构回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function writeScalarResponse(view, responsePointer, kind, value) {
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, 32, true);
  view.setUint32(responsePointer + 20, 1, true);
  view.setUint32(responsePointer + 24, 32, true);
  view.setUint32(responsePointer + 28, 96, true);
  view.setUint32(responsePointer + 32, kind, true);
  view.setFloat64(responsePointer + 64, value, true);
}

function initialPackedValue(wireKind) {
  return new Map([
    [37, 1],
    [38, -2],
    [39, 9007199254740993n],
    [40, 1.25],
    [41, 1.5],
    [42, "初始"],
    [43, { x: 1, y: 2 }],
    [44, { x: 1, y: 2, z: 3 }],
    [45, { r: 0.1, g: 0.2, b: 0.3, a: 0.4 }],
    [46, { x: 1, y: 2, z: 3, w: 4 }],
  ]).get(wireKind);
}

function processPackedOperation(write, view, operationPointer, responsePointer, slot) {
  const operation = view.getUint32(operationPointer, true);
  const requestPointer = operationPointer - 32;
  const wireKind = view.getUint32(operationPointer + 4, true);
  if (operation === sharedSdk.CONTAINER_OPERATION.CREATE_PACKED) {
    if (!write || wireKind < 37 || wireKind > 46) return -8;
    const values = readRequestValue(view, requestPointer, operationPointer + 88);
    const createdSlot = nextPackedSlot++;
    packedStores.set(createdSlot, { wireKind, values: Array.from(values) });
    writePackedHandleResponse(view, responsePointer, createdSlot, wireKind);
    return 0;
  }
  const store = packedStores.get(slot);
  if (!store) return -6;
  if (wireKind !== store.wireKind) return -8;
  if (operation === sharedSdk.CONTAINER_OPERATION.RELEASE) {
    if (!write || !packedStores.delete(slot)) return -6;
    releasedContainerCount += 1;
    writeValueResponse(view, responsePointer, true);
    return 0;
  }
  if (operation === sharedSdk.CONTAINER_OPERATION.SIZE) {
    writeValueResponse(view, responsePointer, store.values.length);
    return 0;
  }
  if (operation === sharedSdk.CONTAINER_OPERATION.GET_INDEX) {
    const index = Number(readRequestValue(view, requestPointer, operationPointer + 24));
    if (!Number.isInteger(index) || index < 0 || index >= store.values.length) return -2;
    writeValueResponse(view, responsePointer, store.values[index]);
    return 0;
  }
  if (operation === sharedSdk.CONTAINER_OPERATION.DUPLICATE) {
    const duplicateSlot = nextPackedSlot++;
    packedStores.set(duplicateSlot, { wireKind: store.wireKind, values: structuredClone(store.values) });
    writePackedHandleResponse(view, responsePointer, duplicateSlot, store.wireKind);
    return 0;
  }
  if (!write) return -1;
  if (operation === sharedSdk.CONTAINER_OPERATION.SET_INDEX) {
    const index = Number(readRequestValue(view, requestPointer, operationPointer + 24));
    if (!Number.isInteger(index) || index < 0 || index >= store.values.length) return -2;
    store.values[index] = readRequestValue(view, requestPointer, operationPointer + 88);
    writeValueResponse(view, responsePointer, true);
    return 0;
  }
  if (operation === sharedSdk.CONTAINER_OPERATION.PUSH) {
    store.values.push(readRequestValue(view, requestPointer, operationPointer + 88));
    writeValueResponse(view, responsePointer, store.values.length);
    return 0;
  }
  if (operation === sharedSdk.CONTAINER_OPERATION.CLEAR) {
    store.values.length = 0;
    writeValueResponse(view, responsePointer, true);
    return 0;
  }
  return -1;
}

function readRequestValue(view, requestPointer, descriptorPointer) {
  const kind = view.getUint32(descriptorPointer, true);
  if (kind === 0) return null;
  if (kind === 1) return view.getFloat64(descriptorPointer + 32, true) !== 0;
  if (kind === 2) {
    const low = BigInt(view.getUint32(descriptorPointer + 16, true));
    const high = BigInt(view.getUint32(descriptorPointer + 20, true));
    const value = BigInt.asIntN(64, (high << 32n) | low);
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value;
  }
  if (kind === 3) return view.getFloat64(descriptorPointer + 32, true);
  if (kind === 4) {
    const offset = view.getUint32(descriptorPointer + 8, true);
    const size = view.getUint32(descriptorPointer + 12, true);
    return new TextDecoder().decode(new Uint8Array(memory.buffer, requestPointer + offset, size));
  }
  if (kind === 19) return { x: scalar(0), y: scalar(1) };
  if (kind === 20) return { x: scalar(0), y: scalar(1), z: scalar(2) };
  if (kind === 21) return { r: scalar(0), g: scalar(1), b: scalar(2), a: scalar(3) };
  if (kind === 22) return { x: scalar(0), y: scalar(1), z: scalar(2), w: scalar(3) };
  if (kind >= 37 && kind <= 46) return readPackedRequestValue(kind, view, requestPointer, descriptorPointer);
  throw new Error(`测试 WASM 收到不支持的 value kind：${kind}`);

  function scalar(index) {
    return view.getFloat64(descriptorPointer + 32 + index * 8, true);
  }
}

function packedSnapshot(wireKind, values) {
  switch (wireKind) {
    case 37: return Uint8Array.from(values);
    case 38: return Int32Array.from(values);
    case 39: return BigInt64Array.from(values, value => BigInt(value));
    case 40: return Float32Array.from(values);
    case 41: return Float64Array.from(values);
    default: return values;
  }
}

function readPackedRequestValue(kind, view, requestPointer, descriptorPointer) {
  const offset = requestPointer + view.getUint32(descriptorPointer + 8, true);
  const size = view.getUint32(descriptorPointer + 12, true);
  if (kind === 37) return new Uint8Array(memory.buffer, offset, size).slice();
  if (kind === 38) return Array.from({ length: size / 4 }, (_, index) => view.getInt32(offset + index * 4, true));
  if (kind === 39) return Array.from({ length: size / 8 }, (_, index) => view.getBigInt64(offset + index * 8, true));
  if (kind === 40) return Array.from({ length: size / 4 }, (_, index) => view.getFloat32(offset + index * 4, true));
  if (kind === 41) return Array.from({ length: size / 8 }, (_, index) => view.getFloat64(offset + index * 8, true));
  if (kind === 42) {
    const count = view.getUint32(offset, true);
    return Array.from({ length: count }, (_, index) => {
      const entryOffset = view.getUint32(offset + 4 + index * 8, true);
      const entrySize = view.getUint32(offset + 8 + index * 8, true);
      return new TextDecoder().decode(new Uint8Array(memory.buffer, offset + entryOffset, entrySize));
    });
  }
  const keys = kind === 43 ? ["x", "y"] : kind === 44 ? ["x", "y", "z"] : kind === 45 ? ["r", "g", "b", "a"] : ["x", "y", "z", "w"];
  return Array.from({ length: size / (keys.length * 8) }, (_, index) => Object.fromEntries(
    keys.map((key, component) => [key, view.getFloat64(offset + (index * keys.length + component) * 8, true)]),
  ));
}

function functionSource(source, functionName) {
  const start = source.indexOf(`${functionName}(`);
  assert.notEqual(start, -1, `缺少函数：${functionName}`);
  const next = source.indexOf("\n}", start);
  return source.slice(start, next === -1 ? source.length : next + 2);
}

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `缺少源码标记：${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `缺少源码标记：${endMarker}`);
  return source.slice(start, end);
}

function writePackedHandleResponse(view, responsePointer, slot, wireKind, resultCount = 1) {
  writeResponseHeader(view, responsePointer, 96, resultCount);
  const descriptorPointer = responsePointer + 32;
  view.setUint32(descriptorPointer, 64, true);
  view.setUint32(descriptorPointer + 4, 8, true);
  view.setUint32(descriptorPointer + 16, 17, true);
  view.setUint32(descriptorPointer + 20, slot, true);
  view.setUint32(descriptorPointer + 24, 1, true);
  view.setUint32(descriptorPointer + 28, 4, true);
  view.setFloat64(descriptorPointer + 32, wireKind, true);
}

function writeValueResponse(view, responsePointer, value) {
  const descriptorPointer = responsePointer + 32;
  new Uint8Array(memory.buffer, descriptorPointer, 64).fill(0);
  let bytesWritten = 96;
  if (typeof value === "boolean") {
    view.setUint32(descriptorPointer, 1, true);
    view.setFloat64(descriptorPointer + 32, value ? 1 : 0, true);
  } else if (typeof value === "bigint" || Number.isInteger(value)) {
    const big = BigInt.asUintN(64, typeof value === "bigint" ? value : BigInt(value));
    view.setUint32(descriptorPointer, 2, true);
    view.setUint32(descriptorPointer + 16, Number(big & 0xffffffffn), true);
    view.setUint32(descriptorPointer + 20, Number(big >> 32n), true);
  } else if (typeof value === "number") {
    view.setUint32(descriptorPointer, 3, true);
    view.setFloat64(descriptorPointer + 32, value, true);
  } else if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    view.setUint32(descriptorPointer, 4, true);
    view.setUint32(descriptorPointer + 8, 96, true);
    view.setUint32(descriptorPointer + 12, bytes.length, true);
    new Uint8Array(memory.buffer, responsePointer + 96, bytes.length).set(bytes);
    bytesWritten += bytes.length;
  } else {
    const keys = Object.hasOwn(value, "r") ? ["r", "g", "b", "a"] : Object.hasOwn(value, "w") ? ["x", "y", "z", "w"] : Object.hasOwn(value, "z") ? ["x", "y", "z"] : ["x", "y"];
    view.setUint32(descriptorPointer, keys[0] === "r" ? 21 : keys.length === 4 ? 22 : keys.length === 3 ? 20 : 19, true);
    keys.forEach((key, index) => view.setFloat64(descriptorPointer + 32 + index * 8, value[key], true));
  }
  writeResponseHeader(view, responsePointer, bytesWritten, 1);
}

function writeResponseHeader(view, responsePointer, bytesWritten, resultCount) {
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, 32, true);
  view.setUint32(responsePointer + 20, resultCount, true);
  view.setUint32(responsePointer + 24, 32, true);
  view.setUint32(responsePointer + 28, bytesWritten, true);
}

function encodeLargeStringResponse(payloadSize) {
  const bytes = new Uint8Array(96 + payloadSize);
  const view = new DataView(bytes.buffer);
  writeResponseHeader(view, 0, bytes.length, 0);
  view.setUint32(32, 4, true);
  view.setUint32(40, 96, true);
  view.setUint32(44, payloadSize, true);
  bytes.fill(0x61, 96);
  return bytes;
}
