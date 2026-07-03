#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const profile = JSON.parse(fs.readFileSync(path.join(root, "tools/godot-full-api-registry/full-api.profile.json"), "utf8"));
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

const hotMembers = new Set(profile.fastPathProfile?.hotMembers || []);
for (const member of ["Object.get_class", "Object.has_signal", "AnimationPlayer.is_playing"]) {
  assert.ok(hotMembers.has(member), `${member} must be part of the MethodBind ptrcall signature-family profile.`);
  assert.match(generatedCpp, new RegExp(member.replace(/[.]/g, "\\.")));
}

assert.match(registryHeader, /signature_key/);
assert.match(generatedCpp, /"method:int\(\)"/);
assert.match(generatedCpp, /"method:String\(\)"/);
assert.match(generatedCpp, /"method:bool\(\)"/);
assert.match(generatedCpp, /"method:bool\(StringName\)"/);

assert.match(registryCpp, /is_basic_method_signature_hotspot/);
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
  /is_object_get_class_hotspot/,
  /is_object_has_signal_hotspot/,
  /is_animation_player_is_playing_hotspot/,
]) {
  assert.doesNotMatch(registryCpp, forbidden, "signature-family dispatch must not regress to per-API special cases.");
}

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-signature-family."
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-signature-family/,
  "signature-family validation must be part of the ptrcall dispatch aggregate gate."
);

console.log("Godot MethodBind ptrcall signature-family regression passed.");
