#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const sdk = require("../mini-game-host/shared-sdk/godot-typed-abi.js");

const runtimeId = 23;
const continuationId = 71;
const largeString = "x".repeat(80 * 1024);
const fixtureModel = { classes: {} };
const arrayHandle = Object.freeze({ runtimeId, slot: 5, generation: 3, kind: 2 });

const batchModule = createLargeBatchModule(largeString);
const batchBridge = sdk.createTypedAbiBridge({ module: batchModule, typedObjectModel: fixtureModel });
const array = new sdk.GodotArrayRef(batchBridge, arrayHandle);
assert.equal(array.handle, undefined);
assert.deepEqual(
  batchBridge.containerBatchWrite([
    { container: array, operation: sdk.CONTAINER_OPERATION.PUSH, value: largeString },
    { container: array, operation: sdk.CONTAINER_OPERATION.GET_INDEX, key: 0 },
  ]),
  [1, largeString],
  "容器写批次的大响应必须从 native continuation 取回。",
);
assert.equal(batchModule.batchDispatchCount, 1, "大响应不得重复执行容器批次。");
assert.equal(batchModule.sideEffectCount, 1, "PUSH 副作用必须且只能执行一次。");
assert.equal(batchModule.resumeCount, 1, "大响应必须且只能 resume 一次。");
assert.equal(batchModule.discardCount, 0, "成功消费的 continuation 不得再次 discard。");

const allocationFailureModule = createMethodContinuationModule({ value: largeString, failResumeAllocation: true });
const allocationFailureBridge = sdk.createTypedAbiBridge({
  module: allocationFailureModule,
  typedObjectModel: fixtureModel,
});
assert.throws(
  () => allocationFailureBridge.callTypedMethod(9000, 0, 99, []),
  /JSB_TYPED_ABI_ALLOCATION_FAILED/,
);
assert.equal(allocationFailureModule.dispatchCount, 1);
assert.equal(allocationFailureModule.resumeCount, 0);
assert.equal(allocationFailureModule.discardCount, 1, "resume 缓冲分配失败必须清理 native continuation。");

const resumeFailureModule = createMethodContinuationModule({ value: largeString, failResumeStatus: true });
const resumeFailureBridge = sdk.createTypedAbiBridge({ module: resumeFailureModule, typedObjectModel: fixtureModel });
assert.throws(
  () => resumeFailureBridge.callTypedMethod(9000, 0, 99, []),
  /typed method dispatch continuation returned -8/,
);
assert.equal(resumeFailureModule.dispatchCount, 1);
assert.equal(resumeFailureModule.resumeCount, 1);
assert.equal(resumeFailureModule.discardCount, 1, "resume 失败必须清理尚未消费的 continuation。");

console.log("小游戏 Typed ABI v2 continuation 生命周期回归通过。");

function createBaseModule() {
  const memory = new WebAssembly.Memory({ initial: 64 });
  let cursor = 1024;
  const module = {
    runtimeId,
    wasmMemory: memory,
    allocationCount: 0,
    _malloc(size) {
      this.allocationCount += 1;
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + size;
      return pointer;
    },
    _free() {},
    jsbradge_typed_abi_version: () => 2,
    jsbradge_typed_abi_capabilities: () => 0xff,
    jsbradge_typed_abi_runtime_id: () => runtimeId,
    jsbradge_typed_container_batch_read: () => 0,
    jsbradge_typed_container_batch_write: () => 0,
    jsbradge_typed_abi_dispatch_v2: () => 0,
    jsbradge_typed_abi_resume_v2: () => 0,
    jsbradge_typed_abi_discard_v2: () => 0,
  };
  module._malloc = module._malloc.bind(module);
  return module;
}

function createMethodContinuationModule(options) {
  const encoded = Buffer.from(options.value, "utf8");
  const requiredBytes = 32 + 64 + encoded.length;
  const module = Object.assign(createBaseModule(), {
    dispatchCount: 0,
    resumeCount: 0,
    discardCount: 0,
  });
  const baseMalloc = module._malloc;
  module._malloc = function malloc(size) {
    if (options.failResumeAllocation && this.allocationCount === 2) {
      this.allocationCount += 1;
      return 0;
    }
    return baseMalloc.call(this, size);
  };
  module.jsbradge_typed_abi_dispatch_v2 = function dispatch(
    receivedRuntimeId,
    requestPointer,
    requestSize,
    responsePointer,
  ) {
    assert.equal(receivedRuntimeId, runtimeId);
    assert.ok(requestPointer > 0 && requestSize >= 64);
    this.dispatchCount += 1;
    writeResizeHeader(this.wasmMemory, responsePointer, requiredBytes);
    return -10;
  };
  module.jsbradge_typed_abi_resume_v2 = function resume(
    receivedRuntimeId,
    receivedContinuationId,
    responsePointer,
    responseSize,
  ) {
    assert.deepEqual([receivedRuntimeId, receivedContinuationId], [runtimeId, continuationId]);
    assert.ok(responseSize >= requiredBytes);
    this.resumeCount += 1;
    if (options.failResumeStatus) return -8;
    writeStringResponse(this.wasmMemory, responsePointer, requiredBytes, encoded);
    return 0;
  };
  module.jsbradge_typed_abi_discard_v2 = function discard(receivedRuntimeId, receivedContinuationId) {
    assert.deepEqual([receivedRuntimeId, receivedContinuationId], [runtimeId, continuationId]);
    this.discardCount += 1;
    return 0;
  };
  module._malloc = module._malloc.bind(module);
  module.jsbradge_typed_abi_dispatch_v2 = module.jsbradge_typed_abi_dispatch_v2.bind(module);
  module.jsbradge_typed_abi_resume_v2 = module.jsbradge_typed_abi_resume_v2.bind(module);
  module.jsbradge_typed_abi_discard_v2 = module.jsbradge_typed_abi_discard_v2.bind(module);
  return module;
}

function createLargeBatchModule(value) {
  const encoded = Buffer.from(value, "utf8");
  const requiredBytes = 32 + 2 * 64 + encoded.length;
  const module = Object.assign(createBaseModule(), {
    batchDispatchCount: 0,
    sideEffectCount: 0,
    resumeCount: 0,
    discardCount: 0,
  });
  module.jsbradge_typed_container_batch_write = function batchWrite(
    receivedRuntimeId,
    requestPointer,
    requestSize,
    responsePointer,
  ) {
    assert.equal(receivedRuntimeId, runtimeId);
    const requestView = new DataView(this.wasmMemory.buffer);
    assert.equal(requestView.getUint32(requestPointer + 12, true), 2);
    assert.ok(requestSize >= 32 + 2 * 152);
    this.batchDispatchCount += 1;
    this.sideEffectCount += 1;
    writeResizeHeader(this.wasmMemory, responsePointer, requiredBytes);
    return -10;
  };
  module.jsbradge_typed_abi_resume_v2 = function resume(
    receivedRuntimeId,
    receivedContinuationId,
    responsePointer,
    responseSize,
  ) {
    assert.deepEqual([receivedRuntimeId, receivedContinuationId], [runtimeId, continuationId]);
    assert.ok(responseSize >= requiredBytes);
    this.resumeCount += 1;
    const view = new DataView(this.wasmMemory.buffer);
    writeSuccessHeader(view, responsePointer, requiredBytes);
    view.setUint32(responsePointer + 32, sdk.VALUE_KIND.INT, true);
    view.setUint32(responsePointer + 48, 1, true);
    view.setUint32(responsePointer + 96, sdk.VALUE_KIND.STRING, true);
    view.setUint32(responsePointer + 104, 160, true);
    view.setUint32(responsePointer + 108, encoded.length, true);
    new Uint8Array(this.wasmMemory.buffer, responsePointer + 160, encoded.length).set(encoded);
    return 0;
  };
  module.jsbradge_typed_abi_discard_v2 = function discard() {
    this.discardCount += 1;
    return 0;
  };
  module.jsbradge_typed_container_batch_write = module.jsbradge_typed_container_batch_write.bind(module);
  module.jsbradge_typed_abi_resume_v2 = module.jsbradge_typed_abi_resume_v2.bind(module);
  module.jsbradge_typed_abi_discard_v2 = module.jsbradge_typed_abi_discard_v2.bind(module);
  return module;
}

function writeResizeHeader(memory, pointer, requiredBytes) {
  const view = new DataView(memory.buffer);
  view.setUint32(pointer, 0x3242534a, true);
  view.setUint32(pointer + 4, 2, true);
  view.setInt32(pointer + 8, -10, true);
  view.setUint32(pointer + 16, requiredBytes, true);
  view.setUint32(pointer + 20, continuationId, true);
  view.setUint32(pointer + 28, 32, true);
}

function writeSuccessHeader(view, pointer, bytesWritten) {
  view.setUint32(pointer, 0x3242534a, true);
  view.setUint32(pointer + 4, 2, true);
  view.setInt32(pointer + 8, 0, true);
  view.setUint32(pointer + 16, 32, true);
  view.setUint32(pointer + 28, bytesWritten, true);
}

function writeStringResponse(memory, pointer, requiredBytes, encoded) {
  const view = new DataView(memory.buffer);
  writeSuccessHeader(view, pointer, requiredBytes);
  view.setUint32(pointer + 32, sdk.VALUE_KIND.STRING, true);
  view.setUint32(pointer + 40, 96, true);
  view.setUint32(pointer + 44, encoded.length, true);
  new Uint8Array(memory.buffer, pointer + 96, encoded.length).set(encoded);
}
