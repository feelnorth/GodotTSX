#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const generatedCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const audit = fs.readFileSync(path.join(root, "docs/project/full-commercial-framework-final-audit.md"), "utf8");
const fastPath = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));

assert.match(registryHeader, /struct JsBradgeMethodBindPtrcallHotspot/);
assert.match(registryHeader, /register_methodbind_ptrcall_hotspot/);
assert.match(registryHeader, /methodbind_ptrcall_hotspots/);
assert.match(registryCpp, /register_methodbind_ptrcall_hotspot/);
assert.match(generatedCpp, /JsBradgeMethodBindPtrcallHotspot/);
assert.match(generatedCpp, /registry\.register_methodbind_ptrcall_hotspot/);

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
  assert.match(generatedCpp, new RegExp(member.replace(/[.]/g, "\\.")));
}

const profilePtrcallCount = Array.isArray(fastPath.profilePtrcallCandidates) ? fastPath.profilePtrcallCandidates.length : 0;
const signatureFamilyCandidateCount = Array.isArray(fastPath.methodBindSignatureFamilyCandidates)
  ? fastPath.methodBindSignatureFamilyCandidates.length
  : 0;
const methodBindPtrcallHotspotsMatch = audit.match(/methodBindPtrcallHotspots=(\d+)/);
assert.ok(methodBindPtrcallHotspotsMatch, "audit must report methodBindPtrcallHotspots.");
assert.ok(
  Number(methodBindPtrcallHotspotsMatch[1]) > profilePtrcallCount,
  "methodBindPtrcallHotspots must describe generated signature-family registrations, not only the profile subset.",
);
assert.match(audit, new RegExp(`profilePtrcallCandidates=${profilePtrcallCount}`));
assert.match(audit, new RegExp(`methodBindSignatureFamilyCandidates=${signatureFamilyCandidateCount}`));
assert.match(audit, /methodBindSignatureFamilyCandidateSignatures=/);
assert.match(audit, /methodBindSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindStaticResolvedMarkers=0/);
assert.match(audit, /methodBindSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindSignatureFamilyMembers=Object\.get_class, Object\.has_signal, AnimationPlayer\.is_playing/);
assert.match(audit, /profilePtrcallDispatchClosed=true/);
assert.match(audit, /当前 11 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch/);
assert.match(audit, /fullTypedMethodBindPtrcallDefault=true/);
assert.match(audit, /仍保留边界：虚方法、未进入 ABI-safe 签名族的复杂返回\/复杂参数/);
assert.doesNotMatch(audit, /本阶段不声明全量 MethodBind ptrcall 完成/);

console.log("Godot MethodBind ptrcall hotspot regression passed.");
