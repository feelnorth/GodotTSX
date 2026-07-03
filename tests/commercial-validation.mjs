import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCommercialMiniGameSample } from "../sample-game/commercial-mini-game.mjs";
import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_METHOD_IDS,
  GODOT_TYPED_PROPERTY_IDS,
  GODOT_TYPED_SIGNAL_IDS,
  Node,
  Node3D,
  RigidBody3D,
  Vector3,
} from "../dist/js-core/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

const sample = runCommercialMiniGameSample();
const { bridge } = sample;

assert.equal(sample.root instanceof Node, true);
assert.equal(sample.player instanceof RigidBody3D, true);
assert.equal(sample.marker instanceof Node3D, true);
assert.equal(sample.typeChecks.root, true);
assert.equal(sample.typeChecks.player, true);
assert.equal(sample.typeChecks.marker, true);

assert.deepEqual(sample.vectors.spawnPosition.toArray(), [0, 1.2, 3]);
assert.deepEqual(sample.vectors.shootImpulse.toArray(), [0, 7.5, -12]);
assert.equal(sample.ids.addChild, GODOT_TYPED_METHOD_IDS["Node.add_child"]);
assert.equal(sample.ids.applyCentralImpulse, GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"]);
assert.equal(sample.ids.position, GODOT_TYPED_PROPERTY_IDS["Node3D.position"]);
assert.equal(sample.ids.ready, GODOT_TYPED_SIGNAL_IDS["Node.ready"]);

assert.deepEqual(
  bridge.constructedObjects.map((item) => ({ classId: item.classId, className: item.className })),
  [
    { classId: GODOT_TYPED_CLASS_IDS.RigidBody3D, className: "RigidBody3D" },
    { classId: GODOT_TYPED_CLASS_IDS.Node3D, className: "Node3D" },
  ],
);

assert.equal(
  bridge.calls.filter((call) => call.methodId === GODOT_TYPED_METHOD_IDS["Node.add_child"]).length,
  2,
);
assert.ok(
  bridge.calls.some(
    (call) =>
      call.classId === GODOT_TYPED_CLASS_IDS.Node &&
      call.objectHandle === 100 &&
      call.methodId === GODOT_TYPED_METHOD_IDS["Node.add_child"] &&
      call.args[0]?.objectHandle === sample.player.typedObjectHandle,
  ),
);
assert.ok(
  bridge.calls.some(
    (call) =>
      call.classId === GODOT_TYPED_CLASS_IDS.RigidBody3D &&
      call.objectHandle === sample.player.typedObjectHandle &&
      call.methodId === GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"] &&
      call.args[0] instanceof Vector3 &&
      call.args[0].z === -12,
  ),
);
assert.deepEqual(bridge.propertySets, [
  {
    classId: GODOT_TYPED_CLASS_IDS.RigidBody3D,
    propertyId: GODOT_TYPED_PROPERTY_IDS["Node3D.position"],
    objectHandle: sample.player.typedObjectHandle,
    value: sample.vectors.spawnPosition,
  },
]);
assert.deepEqual(bridge.signalConnections, [
  {
    classId: GODOT_TYPED_CLASS_IDS.RigidBody3D,
    signalId: GODOT_TYPED_SIGNAL_IDS["Node.ready"],
    objectHandle: sample.player.typedObjectHandle,
    callbackId: "commercial_sample_ready",
  },
]);

const recordedHotPathText = JSON.stringify({
  constructedObjects: bridge.constructedObjects,
  calls: bridge.calls,
  propertySets: bridge.propertySets,
  signalConnections: bridge.signalConnections,
});
assert.doesNotMatch(recordedHotPathText, /papi\./i);
assert.doesNotMatch(recordedHotPathText, /GodotPapiRuntime|GeneratedGodotApi|godot-api\.js/i);

const docs = fs.readFileSync(path.join(root, "docs/project/wechat-js-bridge-plan.md"), "utf8");
for (const milestone of ["M1", "M2", "M3", "M4", "M5"]) {
  assert.ok(docs.includes(milestone), `Missing commercial milestone: ${milestone}`);
}

const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
assert.ok(/commercial|商业/i.test(readme), "README must describe commercial binding goal");
assert.match(readme, /GodotTypedApi|typed binding|native-typed-binding/i);
assert.doesNotMatch(readme, /GodotPapiRuntime|GeneratedGodotApi|业务样例只走 `papi\.\*`/);

console.log("Commercial validation passed.");
