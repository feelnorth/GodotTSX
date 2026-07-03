import assert from "node:assert/strict";

import * as sdk from "../dist/js-core/index.js";

const REQUIRED_RUNTIME_EXPORTS = [
  "GODOT_TYPED_CLASS_IDS",
  "GODOT_TYPED_METHOD_IDS",
  "GODOT_TYPED_PROPERTY_IDS",
  "GODOT_TYPED_SIGNAL_IDS",
  "GodotBehaviour",
  "GodotBehaviourRegistry",
  "GodotJsBehaviourHost",
  "GodotObjectRef",
  "GodotTypedApi",
  "MemoryTypedBindingBridge",
  "Node",
  "Node3D",
  "Object",
  "PackedScene",
  "Resource",
  "ResourceLoader",
  "RigidBody3D",
  "TypedGodotObject",
  "Vector3",
  "behaviourToGodotVariant",
  "clearGodotRuntimeBridge",
  "createDefaultGodotBehaviourContext",
  "createGlobalTypedBindingBridge",
  "createGodotBehaviourContext",
  "createMemoryTypedBindingBridge",
  "getGodotRuntimeBridge",
  "setGodotRuntimeBridge",
  "vector3",
  "wrapGodotObject",
].sort();

const REPRESENTATIVE_GENERATED_GODOT_EXPORTS = [
  "Button",
  "Camera3D",
  "Input",
  "SceneTree",
  "Transform3D",
  "Viewport",
];

const LEGACY_PAPI_EXPORTS = [
  "AnimationPlayerApi",
  "BridgeTransport",
  "GeneratedGodotApi",
  "GodotApiClient",
  "GodotBridgeHost",
  "GodotCommercialApi",
  "GodotPapiRuntime",
  "JsBradgeRuntime",
  "MemoryMiniGamePlatform",
  "NodeApi",
  "RigidBody3DApi",
  "createBridgeCommand",
  "createGodotApiClient",
  "createGodotCommercialApi",
  "createGodotPapiRuntime",
  "createJsBradgeRuntime",
  "createMiniGamePlatform",
  "toGodotPapiVariant",
  "wrapGeneratedPapiObject",
];

for (const exportName of REQUIRED_RUNTIME_EXPORTS) {
  assert.equal(exportName in sdk, true, `${exportName} must be exported by the default commercial SDK entry.`);
}
for (const exportName of REPRESENTATIVE_GENERATED_GODOT_EXPORTS) {
  assert.equal(exportName in sdk, true, `${exportName} must be exported as part of the generated Godot typed binding surface.`);
}
assert.equal("DemoRuntime" in sdk, false);
assert.equal("createDemoRuntime" in sdk, false);
assert.equal("NodeDevBackend" in sdk, false);
assert.equal("createNodeDevBackend" in sdk, false);

for (const exportName of LEGACY_PAPI_EXPORTS) {
  assert.equal(exportName in sdk, false, `${exportName} must not be exported by the default commercial SDK entry.`);
}

const bridge = sdk.createMemoryTypedBindingBridge();
const api = new sdk.GodotTypedApi(bridge);
const ball = api.wrapObject(sdk.RigidBody3D, 42);
const constructedBall = new sdk.RigidBody3D();
const impulse = new sdk.Vector3(0, 7.5, -12);

ball.applyCentralImpulse(impulse);

assert.equal(ball instanceof sdk.TypedGodotObject, true);
assert.equal(ball.typedClassId, sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D);
assert.equal(ball.typedObjectHandle, 42);
assert.equal(constructedBall.typedClassId, sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D);
assert.deepEqual(bridge.constructedObjects.at(-1), {
  classId: sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D,
  className: "RigidBody3D",
  objectHandle: constructedBall.typedObjectHandle,
});
assert.deepEqual(impulse.toArray(), [0, 7.5, -12]);
assert.deepEqual(bridge.calls, [
  {
    classId: sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D,
    methodId: sdk.GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"],
    objectHandle: 42,
    args: [impulse],
  },
]);

const nativeBall = ball.toNativeTypedObject();
nativeBall.call(sdk.GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], impulse);
assert.equal(bridge.calls.length, 2);
assert.equal(bridge.calls[1].classId, sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D);
assert.equal(bridge.calls[1].objectHandle, 42);

ball.position = impulse;
ball.connectTypedSignal(sdk.GODOT_TYPED_SIGNAL_IDS["Node.ready"], "callback_native_ready");

assert.deepEqual(bridge.propertySets, [
  {
    classId: sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D,
    propertyId: sdk.GODOT_TYPED_PROPERTY_IDS["Node3D.position"],
    objectHandle: 42,
    value: impulse,
  },
]);
assert.deepEqual(bridge.signalConnections, [
  {
    classId: sdk.GODOT_TYPED_CLASS_IDS.RigidBody3D,
    signalId: sdk.GODOT_TYPED_SIGNAL_IDS["Node.ready"],
    objectHandle: 42,
    callbackId: "callback_native_ready",
  },
]);

const behaviourBridge = {
  calls: [],
  call(op, params) {
    this.calls.push({ op, params });
    return { ok: true };
  },
};
const events = [];
const behaviourContext = sdk.createGodotBehaviourContext(behaviourBridge, {
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});
class ExportedPanelBehaviour extends sdk.GodotBehaviour {
  Start() {
    this.context.recordEvent?.("started", this.node.toVariant());
  }
}
const behaviourRegistry = new sdk.GodotBehaviourRegistry().register("ExportedPanelBehaviour", ExportedPanelBehaviour);
const node = new sdk.GodotObjectRef(behaviourBridge, "panel", "Control");
const behaviour = new ExportedPanelBehaviour(node, behaviourContext);

behaviour.Start();

assert.equal(behaviourRegistry.factories.ExportedPanelBehaviour instanceof Function, true);
assert.equal(behaviour instanceof sdk.GodotBehaviour, true);
assert.deepEqual(node.toVariant(), { __godotType: "ObjectRef", handle: "panel", className: "Control" });
assert.deepEqual(sdk.vector3(1, 2, 3), { __godotType: "Vector3", x: 1, y: 2, z: 3 });
assert.deepEqual(sdk.behaviourToGodotVariant({ velocity: sdk.vector3(1, 2, 3), node }), {
  velocity: { __godotType: "Vector3", x: 1, y: 2, z: 3 },
  node: { __godotType: "ObjectRef", handle: "panel", className: "Control" },
});
assert.deepEqual(events, [
  {
    type: "started",
    detail: { __godotType: "ObjectRef", handle: "panel", className: "Control" },
  },
]);

console.log("Export interface regression passed.");
