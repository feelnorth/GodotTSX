import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_METHOD_IDS,
  CallableVariant,
  GodotTypedApi,
  RigidBody3D,
  TypedGodotObject,
  Vector3,
  createGlobalTypedBindingBridge,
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
assert.match(generatedSource, /extends TypedGodotObject/);
assert.match(generatedSource, /GODOT_TYPED_METHOD_IDS/);
assert.doesNotMatch(generatedSource, /provided by the runtime/);
assert.match(runtimeSource, /readonly typed: GodotTypedApi/);
assert.match(indexSource, /godot-typed-api/);
assert.match(indexSource, /generated\/godot\.typed\.generated/);

const bridge = createMemoryTypedBindingBridge();
const api = new GodotTypedApi(bridge);
const nativeBall = bridge.constructObject(GODOT_TYPED_CLASS_IDS.RigidBody3D, "RigidBody3D");
const ball = api.wrapObject(RigidBody3D, nativeBall);
const impulse = new Vector3(0, 7.5, -12);

ball.applyCentralImpulse(impulse);

assert.equal(ball instanceof TypedGodotObject, true);
assert.equal(ball.typedClassId, GODOT_TYPED_CLASS_IDS.RigidBody3D);
assert.equal(ball.toNativeTypedObject(), nativeBall);
const rewrappedBall = api.wrapObject(RigidBody3D, ball);
assert.equal(rewrappedBall.toNativeTypedObject(), nativeBall);
assert.equal(api.unwrapObject(rewrappedBall), nativeBall);
assert.deepEqual(impulse.toArray(), [0, 7.5, -12]);
assert.deepEqual(bridge.calls, [
  {
    classId: GODOT_TYPED_CLASS_IDS.RigidBody3D,
    methodId: GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"],
    args: [impulse],
  },
]);

const directApi = new GodotTypedApi({ directNativeObjectInstances: true });
const directBall = directApi.wrapObject(RigidBody3D, nativeBall);
assert.equal(directBall, nativeBall);
assert.equal(directApi.unwrapObject(directBall), nativeBall);

let capturedBuiltinBase;
const globalBridge = createGlobalTypedBindingBridge({
  __godottsxTypedGodot: {
    callBuiltinMethod(_builtinClassId, _methodId, base) {
      capturedBuiltinBase = base;
      return undefined;
    },
  },
});
const callableFacade = new CallableVariant(null, "facade_method");
globalBridge.callBuiltinMethod(1, 2, callableFacade, []);
assert.deepEqual(capturedBuiltinBase, {
  __godotType: "Callable",
  target: null,
  method: "facade_method",
});

const nativeCallablePrototype = Object.create(CallableVariant.prototype);
Object.defineProperty(nativeCallablePrototype, "__godottsxNativeVariantPrototypeV2", {
  value: true,
  writable: false,
  configurable: false,
  enumerable: false,
});
const nativeCallable = Object.create(nativeCallablePrototype);
globalBridge.callBuiltinMethod(1, 2, nativeCallable, []);
assert.equal(
  capturedBuiltinBase,
  nativeCallable,
  "native Variant wrappers must cross the typed bridge without facade re-encoding",
);

const nativeCallback = () => 41;
globalBridge.callBuiltinMethod(1, 2, nativeCallback, []);
assert.equal(
  capturedBuiltinBase,
  nativeCallback,
  "embedded runtimes must receive the original JS function identity",
);

console.log("Godot typed API regression passed.");
