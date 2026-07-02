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

console.log("Godot full API registry regression passed.");
