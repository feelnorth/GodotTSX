#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { assertStaticMethodBindBinding } = require("./helpers/godot-ptrcall-binding-assertions.cjs");

const root = path.resolve(__dirname, "..");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const generatedCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const fastPath = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));

assert.match(registryHeader, /struct JsBradgeMethodBindPtrcallBinding/);
assert.match(registryHeader, /register_methodbind_ptrcall_binding/);
assert.match(registryHeader, /methodbind_ptrcall_bindings/);
assert.match(registryCpp, /register_methodbind_ptrcall_binding/);
assert.match(generatedCpp, /JsBradgeMethodBindPtrcallBinding/);
assert.match(generatedCpp, /registry\.register_methodbind_ptrcall_binding/);

for (const member of [
  "RigidBody3D.apply_central_impulse",
  "Node3D.look_at",
  "Node.add_child",
  "Node.get_node",
  "Object.get_instance_id",
  "Object.get_class",
  "Object.has_signal",
  "AnimationPlayer.is_playing",
]) {
  const [className, memberName] = member.split(".");
  assertStaticMethodBindBinding(generatedCpp, className, memberName);
}

const signatureFamilyCandidateCount = Array.isArray(fastPath.methodBindSignatureFamilyCandidates)
  ? fastPath.methodBindSignatureFamilyCandidates.length
  : 0;
assert.ok(signatureFamilyCandidateCount > 1000, "MethodBind 元数据必须来自全量签名规则。");
assert.equal("profilePtrcallCandidates" in fastPath, false);
assert.equal("ptrcallCandidates" in fastPath, false);

const inheritedAccessorBinding = generatedCpp.match(
  /"DirectionalLight2D",\s*"height",\s*"property",[\s\S]*?100105, \/\/ declaring_class_id consumed with the validated receiver batch/,
);
assert.ok(inheritedAccessorBinding, "继承自基类的方法必须能为派生类属性提供 accessor MethodBind 元数据。");
assert.match(inheritedAccessorBinding[0], /"get_height",\s*1740695150/);
assert.match(inheritedAccessorBinding[0], /"set_height",\s*373806689/);

console.log("Godot MethodBind ptrcall binding regression passed.");
