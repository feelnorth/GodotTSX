#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registrySource = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const generatedTypedCpp = read("native/jsbradge_runtime/generated/godot_typed_bindings.cpp");
const generator = read("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs");
const typedGenerator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const analyzerTest = read("tests/godot-typed-fast-path-analyzer-regression.cjs");
const ptrcallTest = read("tests/godot-ptrcall-bindings-regression.cjs");
const script = read("godot-js-bridge-demo/tests/headless_utility_object_validation.gd");
const runner = read("tests/run-godot-utility-object-validation.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(
  registryHeader,
  /typedef JsBradgeTypedCallResult \(\*JsBradgeTypedUtilityThunk\)\(\s*JsBradgeTypedHandleStore &store,\s*const JsBradgeTypedValue \*args,\s*int arg_count\s*\);/,
  "utility thunk ABI must receive the typed handle store",
);
assert.match(
  registrySource,
  /\(\*thunk\)\(handle_store,\s*args,\s*arg_count\)/,
  "utility dispatch must pass the typed handle store to generated utility thunks",
);

for (const utilityName of ["instance_from_id", "is_instance_valid", "is_same", "weakref"]) {
  assert.match(analyzerTest, new RegExp(utilityName));
  assert.match(ptrcallTest, new RegExp(`jsb_utility_call_${utilityName}`));
  assert.match(generatedCpp, new RegExp(`jsb_utility_call_${utilityName}`));
  assert.doesNotMatch(
    generatedCpp,
    new RegExp(`UtilityFunctions::${utilityName}[\\s\\S]{0,240}VARIANT_SLOW_PATH`),
    `${utilityName} must not return object data through the generic Variant slow path`,
  );
}

assert.match(generatedCpp, /decode_variant_with_objects\(store, args\[0\], instance\)/);
assert.match(generatedCpp, /Object \*ret = UtilityFunctions::instance_from_id/);
assert.match(generatedCpp, /store\.bind_object\(ret, jsbradge_typed_class_id_for_object\(ret\), false\)/);
assert.match(generatedCpp, /Object \*ret_object = ret/);
assert.match(generator, /objectAwareUtilityAllowlist/);
assert.match(typedGenerator, /WeakRef\.get_ref/);
assert.match(generatedTypedCpp, /jsb_typed_call_WeakRef_get_ref/);
assert.match(generatedTypedCpp, /jsbradge_typed_class_id_for_object\(typed_ret\)/);
assert.doesNotMatch(generatedTypedCpp, /target->callv\(StringName\("get_ref"\)/);
assert.doesNotMatch(
  generatedCpp,
  /"WeakRef",[\s\S]{0,120}"get_ref",[\s\S]{0,120}"method:Variant\(\)"/,
  "WeakRef.get_ref must not be registered as a MethodBind ptrcall hotspot because it must return a typed object handle.",
);
assert.match(script, /utility_object_validation_passed/);
assert.match(script, /UTILITY_INSTANCE_FROM_ID/);
assert.match(script, /UTILITY_WEAKREF/);
assert.match(runner, /headless_utility_object_validation\.gd/);
assert.ok(packageJson.scripts?.["test:godot-utility-object"]);
assert.match(packageJson.scripts["test:godot-utility-object"], /generate:godot-typed-bindings/);
assert.match(packageJson.scripts["test:godot-utility-object"], /build:native-runtime-windows-debug/);
assert.match(packageJson.scripts["test:godot-utility-object"], /build:native-runtime-windows-release/);
assert.match(packageJson.scripts["test:full-commercial-framework-v2"], /test:godot-utility-object/);

console.log("Godot utility object runtime regression passed.");
