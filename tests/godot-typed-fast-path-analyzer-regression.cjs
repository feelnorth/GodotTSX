#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
assert.ok(fs.existsSync(reportPath), "typed fast path report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedFromFullApiRegistry, true);
assert.ok(report.totalMembers > 1000);
assert.ok(report.typedFastPathMembers.length > 100);
assert.ok(report.genericVariantMembers.length > 0);
assert.ok(Array.isArray(report.ptrcallCandidates));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "RigidBody3D.apply_central_impulse"));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "RigidBody3D.linear_velocity"));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "CharacterBody3D.velocity"));
assert.ok(Array.isArray(report.utilityFastPathFunctions));
assert.ok(Array.isArray(report.utilityGenericVariantFunctions));
assert.ok(Array.isArray(report.utilityPtrcallCandidates));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sin" && item.reason === "utility-signature-is-static"));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sqrt"));
assert.ok(report.utilityPtrcallCandidates.some((item) => item.function === "sin"));
assert.ok(report.utilityGenericVariantFunctions.some((item) => item.function === "lerp"));
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);

const directMembers = new Set(report.nativeDirectCallMembers.map((item) => item.member));
assert.ok(directMembers.has("Node.set_process_mode"), "enum argument methods must be eligible for native direct call coverage");
assert.ok(directMembers.has("Node.add_child"), "Node.add_child must be eligible once enum arguments are decoded as typed integers");

const directProperties = new Set(report.nativeDirectPropertyMembers.map((item) => item.member));
assert.ok(directProperties.has("RigidBody3D.linear_velocity"), "RigidBody3D.linear_velocity must be eligible for Vector3 property ptrcall coverage");
assert.ok(directProperties.has("CharacterBody3D.velocity"), "CharacterBody3D.velocity must be eligible for Vector3 property ptrcall coverage");

const genericMembers = new Set(report.genericVariantMembers.map((item) => item.member));
for (const member of [
  "SceneTree.set_multiplayer",
  "Texture2D._get_width",
  "AnimationTree.get_tree_root",
  "Viewport.get_world_3d",
  "Node3D.get_world_3d",
  "Node.get_multiplayer",
]) {
  assert.ok(genericMembers.has(member), `${member} must stay on generic variant path until native direct-call safety is proven`);
}

console.log("Godot typed fast path analyzer regression passed.");
