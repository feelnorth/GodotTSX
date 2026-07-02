#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const coveragePath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-coverage.json");

assert.ok(fs.existsSync(registryPath), "Full API registry must be generated.");
assert.ok(fs.existsSync(coveragePath), "Full API coverage report must be generated.");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const coverage = JSON.parse(fs.readFileSync(coveragePath, "utf8"));

assert.equal(registry.schemaVersion, 1);
assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource.kind, "real-godot-extension-api");
assert.match(registry.apiSource.path, /extension_api\.json$/);
assert.ok(registry.classes.length >= 700, `expected real Godot class coverage, got ${registry.classes.length}`);
assert.ok(Array.isArray(registry.globalEnums), "registry.globalEnums must be an array");
assert.ok(Array.isArray(registry.globalConstants), "registry.globalConstants must be an array");
assert.ok(Array.isArray(registry.utilityFunctions), "registry.utilityFunctions must be an array");
assert.ok(Array.isArray(registry.builtinClasses), "registry.builtinClasses must be an array");
assert.ok(registry.globalEnums.length >= 20, `expected real Godot global enum coverage, got ${registry.globalEnums.length}`);
assert.ok(
  registry.utilityFunctions.length >= 100,
  `expected real Godot utility function coverage, got ${registry.utilityFunctions.length}`,
);
assert.ok(
  registry.builtinClasses.length >= 30,
  `expected real Godot builtin class coverage, got ${registry.builtinClasses.length}`,
);
assert.ok(registry.globalEnums.some((item) => item.name === "Side"), "missing global enum Side");
assert.ok(
  registry.utilityFunctions.some((item) => item.name === "sin" && item.returnType === "float"),
  "missing utility function sin",
);
assert.ok(
  registry.builtinClasses.some(
    (item) => item.name === "Vector3" && item.methods.some((method) => method.name === "angle_to"),
  ),
  "missing builtin class Vector3.angle_to",
);

for (const className of ["Object", "Node", "Node3D", "RigidBody3D", "Control", "ResourceLoader", "Input"]) {
  const cls = registry.classes.find((candidate) => candidate.name === className);
  assert.ok(cls, `missing ${className}`);
  assert.ok(Array.isArray(cls.methods), `${className}.methods must be an array`);
  assert.ok(Array.isArray(cls.properties), `${className}.properties must be an array`);
  assert.ok(Array.isArray(cls.signals), `${className}.signals must be an array`);
}

assert.equal(coverage.schemaVersion, 1);
assert.equal(coverage.generatedFromRegistry, true);
assert.equal(coverage.emptyMemberClasses.every((item) => item.reason), true);
assert.ok(coverage.totalClasses >= registry.classes.length);
assert.ok(coverage.totalGlobalEnums >= registry.globalEnums.length);
assert.ok(coverage.totalUtilityFunctions >= registry.utilityFunctions.length);
assert.ok(coverage.totalBuiltinClasses >= registry.builtinClasses.length);

console.log("Godot full API registry regression passed.");
