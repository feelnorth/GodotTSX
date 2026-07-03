#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const runtimeValidation = read("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_profile_closure_validation.gd");
const signatureValidation = read("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_validation.gd");
const runner = read("tests/run-godot-methodbind-ptrcall-profile-closure-validation.cjs");
const audit = read("docs/project/full-commercial-framework-final-audit.md");
const packageJson = JSON.parse(read("package.json"));
const methodDispatchBody = registryCpp.slice(
  registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method"),
  registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get"),
);

for (const helper of [
  "is_void_node_bool_int_method_hotspot",
  "is_object_nodepath_method_hotspot",
  "is_basic_method_signature_hotspot",
]) {
  assert.match(registryCpp, new RegExp(helper));
}
assert.match(registryCpp, /parse_method_signature/);
assert.match(generatedPtrcall, /method:void\(Vector3,Vector3,bool\)/);
assert.doesNotMatch(registryCpp, /is_void_vector3_vector3_bool_method_hotspot/);

for (const member of [
  "Node3D.look_at",
  "Node.add_child",
  "Node.get_node",
  "Object.get_instance_id",
  "RigidBody3D.apply_central_impulse",
  "Node3D.position",
  "RigidBody3D.linear_velocity",
  "CharacterBody3D.velocity",
]) {
  assert.match(runtimeValidation, new RegExp(member.replace(".", "\\.")));
  assert.match(audit, new RegExp(member.replace(".", "\\.")));
}

for (const member of [
  "Object.get_class",
  "Object.has_signal",
  "AnimationPlayer.is_playing",
]) {
  assert.match(signatureValidation, new RegExp(member.replace(".", "\\.")));
  assert.match(audit, new RegExp(member.replace(".", "\\.")));
}

assert.match(methodDispatchBody, /object_method_bind_ptrcall\(\s*hotspot->method_bind/);
assert.match(methodDispatchBody, /PtrToArg<bool>::encode/);
assert.match(methodDispatchBody, /GDExtensionObjectPtr\s+child_owner/);
assert.match(methodDispatchBody, /&child_owner/);
assert.doesNotMatch(methodDispatchBody, /const GDExtensionConstTypePtr ptrcall_args\[[^\]]+\]\s*=\s*\{\s*child_node\s*\}/);
assert.match(methodDispatchBody, /GodotObject\s*\*\s*ret/);
assert.match(methodDispatchBody, /internal::get_object_instance_binding\(ret\)/);
assert.match(methodDispatchBody, /JsBradgeTypedReturnKind::OBJECT_HANDLE/);
assert.match(methodDispatchBody, /method_ptrcall_dispatch_count\s*\+=\s*1/);

assert.match(runtimeValidation, /methodPtrcallDispatchCount/);
assert.match(runtimeValidation, /propertyPtrcallDispatchCount/);
assert.match(runtimeValidation, /profilePtrcallDispatchClosed/);
assert.match(signatureValidation, /methodBindSignatureFamilyDispatch=true/);
assert.match(runner, /headless_methodbind_ptrcall_profile_closure_validation\.gd/);

assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-profile-closure"], /build:native-runtime-windows-debug/);
assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-profile-closure"], /godot-methodbind-ptrcall-profile-closure-regression\.cjs/);
assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-profile-closure"], /run-godot-methodbind-ptrcall-profile-closure-validation\.cjs/);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-profile-closure/,
);

assert.match(audit, /profilePtrcallDispatchClosed=true/);
assert.match(audit, /当前 11 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch/);
assert.match(audit, /不声明全量 MethodBind ptrcall 完成/);

console.log("godot_methodbind_ptrcall_profile_closure_regression_passed");
