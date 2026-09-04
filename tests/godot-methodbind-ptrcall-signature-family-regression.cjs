#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { assertStaticMethodBindBinding } = require("./helpers/godot-ptrcall-binding-assertions.cjs");

const root = path.resolve(__dirname, "..");
const fastPath = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));
const generatedCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const typedClassIdHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_class_id.h"), "utf8");
const typedClassIdCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_class_id.cpp"), "utf8");
const runtimeCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const quickjsTypedBindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"), "utf8");
const v8TypedBindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
const jscTypedBindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

for (const member of ["Object.get_class", "Object.has_signal", "AnimationPlayer.is_playing"]) {
  assert.ok(
    fastPath.methodBindSignatureFamilyCandidates.some((item) => item.member === member),
    `${member} must be selected by the generic MethodBind signature rule.`,
  );
  const [className, memberName] = member.split(".");
  assertStaticMethodBindBinding(generatedCpp, className, memberName);
}

assert.match(registryHeader, /signature_key/);
assert.match(generatedCpp, /"method:int\(\)"/);
assert.match(generatedCpp, /"method:String\(\)"/);
assert.match(generatedCpp, /"method:bool\(\)"/);
assert.match(generatedCpp, /"method:bool\(StringName\)"/);

assert.match(registryCpp, /is_basic_method_signature_binding/);
assert.match(generatedCpp, /method:int\(\)/);
assert.match(generatedCpp, /method:String\(\)/);
assert.match(generatedCpp, /method:bool\(\)/);
assert.match(generatedCpp, /method:bool\(StringName\)/);
assert.match(registryCpp, /PtrToArg<bool>::convert/);
assert.match(registryCpp, /decode_ptrcall_arg/);
assert.match(registryCpp, /slot\.string_name_value\s*=\s*StringName\(text\)/);
assert.match(registryCpp, /parse_method_signature/);
assert.match(registryCpp, /PtrcallMethodSignature/);
assert.doesNotMatch(registryCpp, /method_signature_single_argument_type/);

assert.match(typedClassIdHeader, /jsbradge_typed_class_id_for_object/);
assert.match(typedClassIdCpp, /visit_generated_godot_typed_classes/);
assert.match(typedClassIdCpp, /object->get_class\(\)/);
for (const source of [runtimeCpp, quickjsTypedBindings, v8TypedBindings, jscTypedBindings]) {
  assert.match(source, /jsbradge_typed_class_id_for_object/);
  assert.doesNotMatch(source, /uint32_t typed_class_id_for_object\(/);
  assert.doesNotMatch(source, /uint32_t typed_class_id_for_runtime_object\(/);
}

for (const forbidden of [
  /is_object_get_class_binding/,
  /is_object_has_signal_binding/,
  /is_animation_player_is_playing_binding/,
]) {
  assert.doesNotMatch(registryCpp, forbidden, "signature-family dispatch must not regress to per-API special cases.");
}

assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-binding-generation"],
  /godot-methodbind-ptrcall-signature-family-regression/,
  "signature-family validation must be part of the binding-generation gate."
);

console.log("Godot MethodBind ptrcall signature-family regression passed.");
