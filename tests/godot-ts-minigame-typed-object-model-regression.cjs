#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));

const objectModel = json("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json");
assert.equal(objectModel.schemaVersion, 1);
assert.equal(objectModel.failClosed, true);
assert.ok(objectModel.classes.Node3D.constructible);
assert.ok(objectModel.classes.RigidBody3D.constructible);
assert.equal(objectModel.singletons.ResourceLoader.constructible, false);

const sharedAbi = read("mini-game-host/shared-sdk/godot-typed-abi.js");
for (const token of ["constructObject", "freeObject", "queueFreeObject", "callTypedMethod", "getTypedProperty", "setTypedProperty"]) {
  assert.match(sharedAbi, new RegExp(token));
}

const sharedSdk = require("../mini-game-host/shared-sdk/godot-typed-abi.js");
const fixture = createTypedObjectAbiV2Fixture();
const bridge = sharedSdk.createTypedAbiBridge({
  typedObjectModel: objectModel,
  module: fixture.module,
});
const node = bridge.constructObject(objectModel.classes.Node3D.classId, "Node3D");
assert.equal(node.objectHandle, 42);
assert.equal(node.getProperty(objectModel.classes.Node3D.properties.position.propertyId), "CourtRoot");
node.setProperty(objectModel.classes.Node3D.properties.position.propertyId, { x: 1, y: 2, z: 3 });
bridge.queueFreeObject(node.objectHandle);
assert.deepEqual(fixture.calls[0], {
  operation: 2,
  classId: objectModel.classes.Node3D.classId,
  memberId: 0,
  objectHandle: 0,
  argumentCount: 0,
  firstArgumentKind: 0,
});
assert.deepEqual(fixture.calls.at(-1), {
  operation: 8,
  classId: 0,
  memberId: 0,
  objectHandle: 42,
  argumentCount: 0,
  firstArgumentKind: 0,
});
assert.throws(
  () => bridge.constructObject(objectModel.classes.ResourceLoader.classId, "ResourceLoader"),
  /not constructible/
);

for (const file of ["wechat-host/godot-typed-abi-adapter.js", "douyin-host/godot-typed-abi-adapter.js"]) {
  const text = read(file);
  assert.match(text, /godot-typed-object-model\.manifest\.json|typedObjectModel/);
  assert.doesNotMatch(text, /basketball_manager|shoot_ball|record_score|record_prescore/);
}

function createTypedObjectAbiV2Fixture() {
  const runtimeId = 73;
  const memory = new WebAssembly.Memory({ initial: 16 });
  const calls = [];
  let cursor = 1024;
  const module = {
    runtimeId,
    wasmMemory: memory,
    get HEAPU8() { return new Uint8Array(memory.buffer); },
    _malloc(size) {
      const pointer = (cursor + 7) & ~7;
      cursor = pointer + Number(size);
      return pointer;
    },
    _free() {},
    godottsx_typed_abi_version: () => 2,
    godottsx_typed_abi_capabilities: () => 0xff,
    godottsx_typed_abi_runtime_id: () => runtimeId,
    godottsx_typed_abi_dispatch_v2(callRuntimeId, requestPointer, requestSize, responsePointer, responseSize) {
      assert.equal(callRuntimeId, runtimeId);
      assert.ok(requestSize >= 64);
      assert.ok(responseSize >= 96);
      const view = new DataView(memory.buffer);
      assert.equal(view.getUint32(requestPointer, true), 0x3242534a);
      assert.equal(view.getUint32(requestPointer + 4, true), 2);
      assert.equal(view.getUint32(requestPointer + 8, true), runtimeId);
      const operation = view.getUint32(requestPointer + 12, true);
      const classId = view.getUint32(requestPointer + 16, true);
      const memberId = view.getUint32(requestPointer + 20, true);
      const objectHandle = joinUint64(
        view.getUint32(requestPointer + 24, true),
        view.getUint32(requestPointer + 28, true),
      );
      const argumentCount = view.getUint32(requestPointer + 32, true);
      calls.push({
        operation,
        classId,
        memberId,
        objectHandle,
        argumentCount,
        firstArgumentKind: argumentCount === 0 ? 0 : view.getUint32(requestPointer + 64, true),
      });
      if (operation === 2) writeResponse(view, responsePointer, { kind: 30, scalar: [42, 0, classId] });
      else if (operation === 3) writeResponse(view, responsePointer, { kind: 4, text: "CourtRoot" });
      else writeResponse(view, responsePointer, { kind: 1, scalar: [1] });
      return 0;
    },
    godottsx_typed_abi_resume_v2: () => 0,
    godottsx_typed_abi_discard_v2: () => 0,
    godottsx_typed_container_batch_read: () => 0,
    godottsx_typed_container_batch_write: () => 0,
  };
  return { module, calls };
}

function writeResponse(view, responsePointer, value) {
  const descriptorOffset = 32;
  const descriptor = responsePointer + descriptorOffset;
  const payload = value.text === undefined ? null : Buffer.from(value.text, "utf8");
  const payloadOffset = 96;
  const bytesWritten = payloadOffset + (payload?.length || 0);
  view.setUint32(responsePointer, 0x3242534a, true);
  view.setUint32(responsePointer + 4, 2, true);
  view.setInt32(responsePointer + 8, 0, true);
  view.setUint32(responsePointer + 16, descriptorOffset, true);
  view.setUint32(responsePointer + 20, 0, true);
  view.setUint32(responsePointer + 24, 0, true);
  view.setUint32(responsePointer + 28, bytesWritten, true);
  view.setUint32(descriptor, value.kind, true);
  view.setUint32(descriptor + 4, 1, true);
  if (payload) {
    view.setUint32(descriptor + 8, payloadOffset, true);
    view.setUint32(descriptor + 12, payload.length, true);
    new Uint8Array(view.buffer, responsePointer + payloadOffset, payload.length).set(payload);
  }
  for (let index = 0; index < (value.scalar?.length || 0); index += 1) {
    view.setFloat64(descriptor + 32 + index * 8, value.scalar[index], true);
  }
}

function joinUint64(low, high) {
  const value = (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;
}

console.log("Godot TS minigame typed object model regression passed.");
