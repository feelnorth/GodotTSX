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
const runtimeValidation = read("godot-js-bridge-demo/tests/headless_methodbind_ptrcall_method_dispatch_validation.gd");
const runner = read("tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs");
const audit = read("docs/project/full-commercial-framework-final-audit.md");
const packageJson = JSON.parse(read("package.json"));
const methodDispatchBody = registryCpp.slice(
  registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method"),
  registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get"),
);

assert.match(registryCpp, /is_int_no_arg_method_hotspot/);
assert.match(registryCpp, /is_void_vector3_method_hotspot/);
assert.match(registryCpp, /stable_text\(hotspot\.class_name\)\s*==\s*"Object"/);
assert.match(registryCpp, /stable_text\(hotspot\.member_name\)\s*==\s*"get_instance_id"/);
assert.match(registryCpp, /stable_text\(hotspot\.class_name\)\s*==\s*"RigidBody3D"/);
assert.match(registryCpp, /stable_text\(hotspot\.member_name\)\s*==\s*"apply_central_impulse"/);
assert.match(methodDispatchBody, /object_method_bind_ptrcall\(\s*hotspot->method_bind/);
assert.match(registryCpp, /method_ptrcall_dispatch_count\s*\+=\s*1/);
assert.match(registryCpp, /methodPtrcallDispatchCount/);
assert.match(methodDispatchBody, /is_basic_method_signature_hotspot\(\*hotspot\)/);
assert.match(methodDispatchBody, /dispatch_signature_family_methodbind_ptrcall\(\*hotspot/);
assert.match(methodDispatchBody, /is_void_vector3_method_hotspot\(\*hotspot\)/);
assert.match(registryCpp, /JsBradgeTypedReturnKind::INT/);
assert.match(methodDispatchBody, /decode_vector3\(args\[0\]/);
assert.match(methodDispatchBody, /const bool object_base_method\s*=\s*is_object_base_method_hotspot\(\*hotspot\)/);
assert.match(methodDispatchBody, /if\s*\(!object_base_method\s*&&\s*class_id\s*!=\s*hotspot->class_id\)/);
assert.match(methodDispatchBody, /class_id\s*!=\s*hotspot->class_id/);
assert.match(methodDispatchBody, /expected_class_id\s*=\s*object_base_method\s*\?\s*0\s*:\s*hotspot->class_id/);
assert.match(methodDispatchBody, /handle_store\.resolve\(object_handle,\s*expected_class_id\)/);

assert.match(runtimeValidation, /methodId":\s*3000/);
assert.match(runtimeValidation, /methodId":\s*3001/);
assert.match(runtimeValidation, /methodPtrcallDispatchCount/);
assert.match(runtimeValidation, /methodbind_ptrcall_method_wrong_object_accepted/);
assert.match(runner, /headless_methodbind_ptrcall_method_dispatch_validation\.gd/);

assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-method-dispatch"], /build:native-runtime-windows-debug/);
assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-method-dispatch"], /godot-methodbind-ptrcall-method-dispatch-regression\.cjs/);
assert.match(packageJson.scripts["test:godot-methodbind-ptrcall-method-dispatch"], /run-godot-methodbind-ptrcall-method-dispatch-validation\.cjs/);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-method-dispatch/,
);

assert.match(audit, /Object\.get_instance_id/);
assert.match(audit, /RigidBody3D\.apply_central_impulse/);
assert.match(audit, /methodPtrcallDispatchCount/);

console.log("godot_methodbind_ptrcall_method_dispatch_regression_passed");
