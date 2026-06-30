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
const calls = [];
const bridge = sharedSdk.createTypedAbiBridge({
  typedObjectModel: objectModel,
  dispatcher: {
    constructObject(classId, className) {
      calls.push(["constructObject", classId, className]);
      return { objectHandle: 42 };
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      calls.push(["getTypedProperty", classId, objectHandle, propertyId]);
      return { value: "CourtRoot" };
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      calls.push(["setTypedProperty", classId, objectHandle, propertyId, value]);
      return { value: true };
    },
    queueFreeObject(objectHandle) {
      calls.push(["queueFreeObject", objectHandle]);
      return { value: true };
    },
  },
});
const node = bridge.constructObject(objectModel.classes.Node3D.classId, "Node3D");
assert.equal(node.objectHandle, 42);
assert.equal(node.getProperty(objectModel.classes.Node3D.properties.position.propertyId), "CourtRoot");
node.setProperty(objectModel.classes.Node3D.properties.position.propertyId, { x: 1, y: 2, z: 3 });
bridge.queueFreeObject(node.objectHandle);
assert.deepEqual(calls[0], ["constructObject", objectModel.classes.Node3D.classId, "Node3D"]);
assert.deepEqual(calls.at(-1), ["queueFreeObject", 42]);
assert.throws(
  () => bridge.constructObject(objectModel.classes.ResourceLoader.classId, "ResourceLoader"),
  /not constructible/
);

for (const file of ["wechat-host/godot-typed-abi-adapter.js", "douyin-host/godot-typed-abi-adapter.js"]) {
  const text = read(file);
  assert.match(text, /godot-typed-object-model\.manifest\.json|typedObjectModel/);
  assert.doesNotMatch(text, /basketball_manager|shoot_ball|record_score|record_prescore/);
}

console.log("Godot TS minigame typed object model regression passed.");
