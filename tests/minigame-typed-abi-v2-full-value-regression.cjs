#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/web/godottsx_typed_abi_v2.h"), "utf8");
const nativeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/web/godottsx_typed_abi_v2.cpp"), "utf8");
const sdk = require("../mini-game-host/shared-sdk/godot-typed-abi.js");

for (const token of [
  "VECTOR2I", "VECTOR3I", "VECTOR4I", "RECT2", "RECT2I", "AABB", "PLANE", "BASIS",
  "TRANSFORM2D", "TRANSFORM3D", "PROJECTION", "RID", "PACKED_BYTE_ARRAY", "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY", "PACKED_FLOAT32_ARRAY", "PACKED_FLOAT64_ARRAY", "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY", "PACKED_VECTOR3_ARRAY", "PACKED_VECTOR4_ARRAY", "PACKED_COLOR_ARRAY",
]) {
  assert.match(nativeHeader, new RegExp(`JSB_TYPED_ABI_VALUE_${token}`), `C ABI v2 缺少 ${token} wire kind。`);
  assert.match(nativeSource, new RegExp(`JSB_TYPED_ABI_VALUE_${token}`), `C ABI v2 缺少 ${token} 编解码。`);
}

const fixtureModel = {
  classes: {
    Fixture: {
      classId: 9000,
      methods: {
        packed_strings: { methodId: 1, arguments: [{ tag: "packed-string-array" }] },
        packed_vector2: { methodId: 2, arguments: [{ tag: "packed-vector2-array" }] },
        packed_vector3: { methodId: 3, arguments: [{ tag: "packed-vector3-array" }] },
        packed_vector4: { methodId: 4, arguments: [{ tag: "packed-vector4-array" }] },
        packed_color: { methodId: 5, arguments: [{ tag: "packed-color-array" }] },
      },
    },
  },
};
const bridge = sdk.createTypedAbiBridge({ module: createEchoModule(), typedObjectModel: fixtureModel });

for (const integer of [
  Number.MAX_SAFE_INTEGER,
  9_007_199_254_740_993n,
  -9_007_199_254_740_993n,
  9_223_372_036_854_775_807n,
  -9_223_372_036_854_775_808n,
]) {
  assert.equal(
    bridge.callTypedMethod(9000, 0, 99, [integer]),
    integer,
    `Godot int64 must round-trip without precision loss: ${integer}`,
  );
}
assert.throws(
  () => bridge.callTypedMethod(9000, 0, 99, [Number.MAX_SAFE_INTEGER + 1]),
  /unsafe integer.*bigint/i,
  "Unsafe integer Number input must fail closed and require bigint.",
);

for (const [value, expected] of [
  [{ __godotType: "Vector2i", x: 1, y: -2 }, { __godotType: "Vector2i", x: 1, y: -2 }],
  [{ __godotType: "Vector3i", x: 1, y: -2, z: 3 }, { __godotType: "Vector3i", x: 1, y: -2, z: 3 }],
  [{ __godotType: "Vector4i", x: 1, y: -2, z: 3, w: -4 }, { __godotType: "Vector4i", x: 1, y: -2, z: 3, w: -4 }],
  [{ __godotType: "Rect2", position: { x: 1, y: 2 }, size: { x: 3, y: 4 } }, { __godotType: "Rect2", position: { x: 1, y: 2 }, size: { x: 3, y: 4 } }],
  [{ __godotType: "Rect2i", position: { x: 1, y: 2 }, size: { x: 3, y: 4 } }, { __godotType: "Rect2i", position: { x: 1, y: 2 }, size: { x: 3, y: 4 } }],
  [{ __godotType: "AABB", position: { x: 1, y: 2, z: 3 }, size: { x: 4, y: 5, z: 6 } }, { __godotType: "AABB", position: { x: 1, y: 2, z: 3 }, size: { x: 4, y: 5, z: 6 } }],
  [{ __godotType: "Plane", normal: { x: 1, y: 2, z: 3 }, d: 4 }, { __godotType: "Plane", normal: { x: 1, y: 2, z: 3 }, d: 4 }],
  [{ __godotType: "Basis", x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } }, { __godotType: "Basis", x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } }],
  [{ __godotType: "Transform2D", x: { x: 1, y: 0 }, y: { x: 0, y: 1 }, origin: { x: 2, y: 3 } }, { __godotType: "Transform2D", x: { x: 1, y: 0 }, y: { x: 0, y: 1 }, origin: { x: 2, y: 3 } }],
  [{ __godotType: "Transform3D", basis: { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } }, origin: { x: 2, y: 3, z: 4 } }, { __godotType: "Transform3D", basis: { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } }, origin: { x: 2, y: 3, z: 4 } }],
]) {
  assert.deepEqual(bridge.callTypedMethod(9000, 0, 99, [value]), expected);
}

assert.throws(
  () => bridge.callTypedMethod(9000, 0, 99, [{ __godotType: "RID", id: 0x1_0000_0002n, valid: true }]),
  /invalid native Variant handle/,
  "RID 不允许仅凭公开 ID 重建，必须保留原生 opaque handle",
);
const ridHandle = Object.freeze({ runtimeId: 23, slot: 7, generation: 11, kind: 1 });
const rid = bridge.callTypedMethod(9000, 0, 99, [{ __godotType: "RID", id: 0x1_0000_0002n, valid: true, handle: ridHandle }]);
assert.equal(rid.__godotType, "RID");
assert.equal(rid.id, 0x1_0000_0002);
assert.equal(rid.valid, true);
assert.deepEqual(rid.handle, ridHandle);
assert.equal(typeof rid.dispose, "function");

assert.deepEqual(Array.from(bridge.callTypedMethod(9000, 0, 99, [new Uint8Array([1, 2, 255])])), [1, 2, 255]);
assert.deepEqual(Array.from(bridge.callTypedMethod(9000, 0, 99, [new Int32Array([-2, 3])])), [-2, 3]);
assert.deepEqual(Array.from(bridge.callTypedMethod(9000, 0, 99, [new BigInt64Array([-2n, 3n])])), [-2n, 3n]);
assert.deepEqual(Array.from(bridge.callTypedMethod(9000, 0, 99, [new Float32Array([1.5, -2.25])])), [1.5, -2.25]);
assert.deepEqual(Array.from(bridge.callTypedMethod(9000, 0, 99, [new Float64Array([1.5, -2.25])])), [1.5, -2.25]);
assert.deepEqual(bridge.callTypedMethod(9000, 0, 1, [["a", "中文"]]), ["a", "中文"]);
assert.deepEqual(bridge.callTypedMethod(9000, 0, 2, [[{ x: 1, y: 2 }]]), [{ x: 1, y: 2 }]);
assert.deepEqual(bridge.callTypedMethod(9000, 0, 3, [[{ x: 1, y: 2, z: 3 }]]), [{ x: 1, y: 2, z: 3 }]);
assert.deepEqual(bridge.callTypedMethod(9000, 0, 4, [[{ x: 1, y: 2, z: 3, w: 4 }]]), [{ x: 1, y: 2, z: 3, w: 4 }]);
assert.deepEqual(bridge.callTypedMethod(9000, 0, 5, [[{ r: 1, g: 0.5, b: 0.25, a: 1 }]]), [{ r: 1, g: 0.5, b: 0.25, a: 1 }]);

const genericVariantModule = createEchoModule();
let genericVariantReleaseCount = 0;
genericVariantModule.godottsx_typed_abi_dispatch_v2 = function writeGenericVariantHandle(
  runtimeId,
  requestPointer,
  requestSize,
  responsePointer,
) {
  assert.equal(runtimeId, 23);
  assert.ok(requestPointer > 0 && requestSize >= 64);
  const view = new DataView(genericVariantModule.wasmMemory.buffer);
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, 32, true);
  view.setUint32(responsePointer + 28, 96, true);
  view.setUint32(responsePointer + 32, sdk.VALUE_KIND.VARIANT_HANDLE, true);
  view.setUint32(responsePointer + 36, sdk.ARG_FLAGS.HANDLE, true);
  view.setUint32(responsePointer + 48, 23, true);
  view.setUint32(responsePointer + 52, 19, true);
  view.setUint32(responsePointer + 56, 7, true);
  view.setUint32(responsePointer + 60, 1, true);
  return 0;
};
genericVariantModule.godottsx_typed_container_batch_write = function releaseGenericVariant(
  runtimeId,
  requestPointer,
  requestSize,
  responsePointer,
) {
  const view = new DataView(genericVariantModule.wasmMemory.buffer);
  assert.ok(requestSize >= 184);
  assert.deepEqual([
    runtimeId,
    view.getUint32(requestPointer + 32, true),
    view.getUint32(requestPointer + 40, true),
    view.getUint32(requestPointer + 44, true),
    view.getUint32(requestPointer + 48, true),
    view.getUint32(requestPointer + 52, true),
  ], [23, sdk.CONTAINER_OPERATION.RELEASE, 23, 19, 7, 1]);
  genericVariantReleaseCount += 1;
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, 32, true);
  view.setUint32(responsePointer + 20, 1, true);
  view.setUint32(responsePointer + 24, 32, true);
  view.setUint32(responsePointer + 28, 96, true);
  view.setUint32(responsePointer + 32, sdk.VALUE_KIND.BOOL, true);
  view.setFloat64(responsePointer + 64, 1, true);
  return 0;
};
const genericVariantBridge = sdk.createTypedAbiBridge({ module: genericVariantModule, typedObjectModel: fixtureModel });
const genericVariant = genericVariantBridge.callTypedMethod(9000, 0, 99, [1]);
assert.ok(genericVariant instanceof sdk.GodotVariantRef);
assert.equal(genericVariant.handle, undefined);
assert.equal(Object.keys(genericVariant).includes("handle"), false);
assert.equal(Object.getOwnPropertyNames(genericVariant).includes("handle"), false);
assert.equal(JSON.stringify(genericVariant).includes("handle"), false);
genericVariant.dispose();
assert.throws(() => genericVariant.dispose(), /JSB_OBJECT_DISPOSED/);
assert.equal(genericVariantReleaseCount, 1);
assert.throws(
  () => genericVariantBridge.callTypedMethod(9000, 0, 99, [genericVariant]),
  /JSB_OBJECT_DISPOSED/,
  "已释放的通用 Variant handle 不得重新进入 ABI v2",
);

const truncatedResponseModule = createEchoModule();
truncatedResponseModule.godottsx_typed_abi_dispatch_v2 = function writeTruncatedResponse(
  runtimeId,
  requestPointer,
  requestSize,
  responsePointer,
) {
  assert.equal(runtimeId, 23);
  assert.ok(requestPointer > 0 && requestSize >= 64);
  const view = new DataView(truncatedResponseModule.wasmMemory.buffer);
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, 32, true);
  view.setUint32(responsePointer + 28, 96, true);
  view.setUint32(responsePointer + 32, sdk.VALUE_KIND.PACKED_BYTE_ARRAY, true);
  view.setUint32(responsePointer + 40, 128, true);
  view.setUint32(responsePointer + 44, 4, true);
  return 0;
};
const truncatedResponseBridge = sdk.createTypedAbiBridge({ module: truncatedResponseModule, typedObjectModel: fixtureModel });
assert.throws(
  () => truncatedResponseBridge.callTypedMethod(9000, 0, 99, [1]),
  /JSB_TYPED_ABI_BOUNDS/,
  "响应 payload 必须受原生 bytesWritten 限制，不能读取未写入的线性内存",
);

console.log("小游戏 Typed ABI v2 全量值类型线性内存回归通过。");

const largeString = "x".repeat(80 * 1024);
const resizableResponseModule = createResizableResponseModule(largeString);
const resizableResponseBridge = sdk.createTypedAbiBridge({ module: resizableResponseModule, typedObjectModel: fixtureModel });
assert.equal(
  resizableResponseBridge.callTypedMethod(9000, 0, 99, []),
  largeString,
  "Responses larger than 64 KiB must resume from native-owned encoded bytes.",
);
assert.equal(resizableResponseModule.dispatchCount, 1, "Resizable response must not execute the Godot method twice.");
assert.equal(resizableResponseModule.resumeCount, 1, "Resizable response must use exactly one continuation transfer.");

function createEchoModule() {
  const memory = new WebAssembly.Memory({ initial: 64 });
  let cursor = 1024;
  return {
    runtimeId: 23,
    wasmMemory: memory,
    _malloc(size) {
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + size;
      return pointer;
    },
    _free() {},
    godottsx_typed_abi_version: () => 2,
    godottsx_typed_abi_capabilities: () => 0xff,
    godottsx_typed_abi_runtime_id: () => 23,
    godottsx_typed_abi_dispatch_v2(runtimeId, requestPointer, requestSize, responsePointer, responseSize) {
      assert.equal(runtimeId, 23);
      const view = new DataView(memory.buffer);
      const descriptorOffset = view.getUint32(requestPointer + 36, true);
      const payloadOffset = view.getUint32(requestPointer + descriptorOffset + 8, true);
      const payloadSize = view.getUint32(requestPointer + descriptorOffset + 12, true);
      const responseDescriptor = responsePointer + 32;
      new Uint8Array(memory.buffer, responseDescriptor, 64).set(new Uint8Array(memory.buffer, requestPointer + descriptorOffset, 64));
      let bytesWritten = 96;
      if (payloadSize > 0) {
        assert.ok(96 + payloadSize <= responseSize);
        new Uint8Array(memory.buffer, responsePointer + 96, payloadSize).set(new Uint8Array(memory.buffer, requestPointer + payloadOffset, payloadSize));
        view.setUint32(responseDescriptor + 8, 96, true);
        bytesWritten += payloadSize;
      }
      view.setUint32(responsePointer, 0x3242534a, true);
      view.setUint32(responsePointer + 4, 2, true);
      view.setInt32(responsePointer + 8, 0, true);
      view.setUint32(responsePointer + 16, 32, true);
      view.setUint32(responsePointer + 28, bytesWritten, true);
      return 0;
    },
    godottsx_typed_container_batch_read: () => 0,
    godottsx_typed_container_batch_write: () => 0,
    godottsx_typed_abi_resume_v2: () => 0,
    godottsx_typed_abi_discard_v2: () => 0,
  };
}

function createResizableResponseModule(value) {
  const encoded = Buffer.from(value, "utf8");
  const memory = new WebAssembly.Memory({ initial: 64 });
  const requiredBytes = 32 + 64 + encoded.length;
  let cursor = 1024;
  const module = {
    runtimeId: 23,
    wasmMemory: memory,
    dispatchCount: 0,
    resumeCount: 0,
    _malloc(size) {
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + size;
      return pointer;
    },
    _free() {},
    godottsx_typed_abi_version: () => 2,
    godottsx_typed_abi_capabilities: () => 0xff,
    godottsx_typed_abi_runtime_id: () => 23,
    godottsx_typed_abi_dispatch_v2(runtimeId, requestPointer, requestSize, responsePointer) {
      assert.equal(runtimeId, 23);
      assert.ok(requestPointer > 0 && requestSize >= 64);
      module.dispatchCount += 1;
      const view = new DataView(memory.buffer);
      view.setUint32(responsePointer, 0x3242534a, true);
      view.setUint32(responsePointer + 4, 2, true);
      view.setInt32(responsePointer + 8, -10, true);
      view.setUint32(responsePointer + 16, requiredBytes, true);
      view.setUint32(responsePointer + 20, 71, true);
      view.setUint32(responsePointer + 28, 32, true);
      return -10;
    },
    godottsx_typed_abi_resume_v2(runtimeId, continuationId, responsePointer, responseSize) {
      assert.deepEqual([runtimeId, continuationId], [23, 71]);
      assert.ok(responseSize >= requiredBytes);
      module.resumeCount += 1;
      const view = new DataView(memory.buffer);
      view.setUint32(responsePointer, 0x3242534a, true);
      view.setUint32(responsePointer + 4, 2, true);
      view.setInt32(responsePointer + 8, 0, true);
      view.setUint32(responsePointer + 16, 32, true);
      view.setUint32(responsePointer + 28, requiredBytes, true);
      view.setUint32(responsePointer + 32, sdk.VALUE_KIND.STRING, true);
      view.setUint32(responsePointer + 40, 96, true);
      view.setUint32(responsePointer + 44, encoded.length, true);
      new Uint8Array(memory.buffer, responsePointer + 96, encoded.length).set(encoded);
      return 0;
    },
    godottsx_typed_abi_discard_v2() {
      throw new Error("Successful continuation must not be discarded.");
    },
    godottsx_typed_container_batch_read: () => 0,
    godottsx_typed_container_batch_write: () => 0,
  };
  return module;
}
