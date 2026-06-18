import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_METHOD_IDS,
  GodotTypedApi,
  RigidBody3D,
  TypedGodotObject,
  Vector3,
  createMemoryTypedBindingBridge,
} from "../dist/js-core/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const typedApiSource = fs.readFileSync(path.join(root, "js-core/godot-typed-api.ts"), "utf8");
const generatedSource = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "js-core/runtime.ts"), "utf8");
const indexSource = fs.readFileSync(path.join(root, "js-core/index.ts"), "utf8");

assert.match(typedApiSource, /class TypedGodotObject/);
assert.match(typedApiSource, /class Vector3/);
assert.match(typedApiSource, /callTypedMethod/);
assert.doesNotMatch(typedApiSource, /papi\.object\.call/);
assert.match(generatedSource, /extends TypedGodotObject/);
assert.match(generatedSource, /GODOT_TYPED_METHOD_IDS/);
assert.doesNotMatch(generatedSource, /provided by the runtime/);
assert.match(runtimeSource, /readonly typed: GodotTypedApi/);
assert.doesNotMatch(runtimeSource, /readonly papi:/);
assert.match(indexSource, /godot-typed-api/);
assert.match(indexSource, /generated\/godot\.typed\.generated/);
assert.doesNotMatch(indexSource, /export \* from "\.\/godot-papi-runtime\.js"/);

const bridge = createMemoryTypedBindingBridge();
const api = new GodotTypedApi(bridge);
const ball = api.wrapObject(RigidBody3D, 42);
const impulse = new Vector3(0, 7.5, -12);

ball.applyCentralImpulse(impulse);

assert.equal(ball instanceof TypedGodotObject, true);
assert.equal(ball.typedClassId, GODOT_TYPED_CLASS_IDS.RigidBody3D);
assert.equal(ball.typedObjectHandle, 42);
assert.deepEqual(impulse.toArray(), [0, 7.5, -12]);
assert.deepEqual(bridge.calls, [
  {
    classId: GODOT_TYPED_CLASS_IDS.RigidBody3D,
    methodId: GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"],
    objectHandle: 42,
    args: [impulse],
  },
]);

console.log("Godot typed API regression passed.");
