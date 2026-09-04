#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const headerPath = path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.h");
const cppPath = path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const header = fs.readFileSync(headerPath, "utf8");
const cpp = fs.readFileSync(cppPath, "utf8");
const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const v8Bindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
const ptrcallGenerator = fs.readFileSync(
  path.join(root, "tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs"),
  "utf8",
);
const typedCpp = readRepositoryGeneratedTypedBindings(root);
const runtimeCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));

assert.match(header, /register_generated_godot_ptrcall_bindings/);
assert.match(cpp, /ptrcall|direct_call/);
assert.match(cpp, /apply_central_impulse|set_position|get_position/);
assert.match(cpp, /#include <godot_cpp\/variant\/utility_functions.hpp>/);
assert.match(cpp, /jsb_utility_call_sin/);
assert.match(cpp, /UtilityFunctions::sin/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_sin, 0ull\)/);
assert.match(cpp, /decode_float\(args\[0\], angle_rad\)/);
assert.match(cpp, /JsBradgeTypedValueCodec::encode_float\(ret\)/);
assert.match(cpp, /jsb_utility_call_lerp/);
assert.match(cpp, /UtilityFunctions::lerp\(/);
assert.match(cpp, /decode_variant\(args\[0\], from\)/);
assert.match(cpp, /result\.value\.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH/);
assert.match(cpp, /result\.value\.variant_slow_path = ret/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_lerp, 0ull\)/);
assert.match(cpp, /jsb_utility_call_typeof_/);
assert.match(cpp, /UtilityFunctions::type_of\(/);
assert.match(cpp, /jsb_utility_call_type_convert/);
assert.match(cpp, /UtilityFunctions::type_convert\(/);
assert.match(cpp, /jsb_utility_call_var_to_str/);
assert.match(cpp, /UtilityFunctions::var_to_str\(/);
assert.match(cpp, /jsb_utility_call_str_to_var/);
assert.match(cpp, /UtilityFunctions::str_to_var\(/);
assert.match(cpp, /jsb_utility_call_hash/);
assert.match(cpp, /UtilityFunctions::hash\(/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_typeof_, 0ull\)/);
assert.match(cpp, /jsb_utility_call_rand_from_seed/);
assert.match(cpp, /UtilityFunctions::rand_from_seed\(/);
assert.match(cpp, /jsb_utility_call_var_to_bytes/);
assert.match(cpp, /UtilityFunctions::var_to_bytes\(/);
assert.match(cpp, /jsb_utility_call_bytes_to_var/);
assert.match(cpp, /UtilityFunctions::bytes_to_var\(/);
assert.match(cpp, /jsb_utility_call_var_to_bytes_with_objects/);
assert.match(cpp, /UtilityFunctions::var_to_bytes_with_objects\(/);
assert.match(cpp, /jsb_utility_call_bytes_to_var_with_objects/);
assert.match(cpp, /UtilityFunctions::bytes_to_var_with_objects\(/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_bytes_to_var, 1ull\)/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_bytes_to_var_with_objects, 1ull\)/);
assert.match(cpp, /jsb_utility_call_rid_from_int64/);
assert.match(cpp, /UtilityFunctions::rid_from_int64\(/);
assert.match(cpp, /decode_packed_byte_array\(args\[0\], bytes\)/);
assert.match(cpp, /PackedByteArray ret = UtilityFunctions::var_to_bytes/);
assert.match(cpp, /RID ret = UtilityFunctions::rid_from_int64/);
assert.match(cpp, /jsb_utility_call_weakref/);
assert.match(cpp, /jsb_utility_call_instance_from_id/);
for (const utilityName of ["weakref", "instance_from_id", "is_instance_valid", "is_same"]) {
  const thunk = cpp.match(new RegExp(
    `static JsBradgeTypedCallResult jsb_utility_call_${utilityName}[\\s\\S]*?\\n}`,
  ));
  assert.ok(thunk, `generated ${utilityName} thunk missing`);
  assert.match(thunk[0], new RegExp(`StringName\\("${utilityName}"\\)`));
  assert.match(thunk[0], /variant_get_ptr_utility_function/);
  assert.doesNotMatch(thunk[0], /UtilityFunctions::/);
}
assert.match(cpp, /jsb_utility_call_is_instance_valid/);
const isInstanceValidThunk = cpp.match(
  /static JsBradgeTypedCallResult jsb_utility_call_is_instance_valid[\s\S]*?static JsBradgeTypedCallResult jsb_utility_call_rid_from_int64/,
);
assert.ok(isInstanceValidThunk, "generated is_instance_valid thunk missing");
assert.match(isInstanceValidThunk[0], /StringName\("is_instance_valid"\)/);
assert.match(isInstanceValidThunk[0], /996128841/);
assert.match(isInstanceValidThunk[0], /_call_utility_ret<int8_t>/);
assert.doesNotMatch(isInstanceValidThunk[0], /is_instance_id_valid/);
assert.doesNotMatch(ptrcallGenerator, /fn\.name\s*===\s*["']is_instance_valid["']/);
assert.match(cpp, /jsb_utility_call_is_same/);
assert.match(cpp, /decode_variant_with_objects\(validated, 0, args\[0\], instance\)/);
assert.doesNotMatch(cpp, /store\.resolve_object\s*\(/);
assert.match(cpp, /store\.bind_object\(ret, jsbradge_typed_class_id_for_object\(ret\), false\)/);
for (const utilityName of ["max", "min", "str", "print", "print_rich", "printerr", "printt", "prints", "printraw", "print_verbose", "push_error", "push_warning"]) {
  assert.match(cpp, new RegExp(`jsb_utility_call_${utilityName}`));
  assert.match(cpp, new RegExp(`call_utility_${utilityName}_vararg`));
  assert.match(cpp, new RegExp(`registry\\.register_utility_function\\(\\d+, jsb_utility_call_${utilityName}, 0ull\\)`));
}
assert.match(cpp, /decode_vararg_variants_with_objects\(validated, args, arg_count, variant_args\)/);
assert.match(cpp, /kGeneratedMethodBindPtrcallBindings\[\]/);
assert.match(cpp, /for \(const JsBradgeMethodBindPtrcallBinding &binding : kGeneratedMethodBindPtrcallBindings\)/);
assert.doesNotMatch(
  cpp,
  /"WeakRef",[\s\S]{0,120}"get_ref",[\s\S]{0,120}"method:Variant\(\)"/,
  "WeakRef.get_ref must stay on generated typed binding because MethodBind ptrcall loses typed object handle identity.",
);
assert.doesNotMatch(
  cpp,
  /\n\s+const JsBradgeMethodBindPtrcallBinding jsb_methodbind_binding_/,
  "ptrcall binding metadata must live in static storage, not thousands of automatic locals on Android GLThread stack.",
);
assert.match(runtimeSources, /generated\/godot_ptrcall_bindings\.cpp/);
assert.doesNotMatch(registryHeader, /mark_ptrcall_candidate|ptrcall_candidates/);
assert.match(runtimeCpp, /register_generated_godot_ptrcall_bindings\(typed_binding_registry\)/);
assert.ok(report.methodBindSignatureFamilyCandidates.length > 1000);
assert.equal("ptrcallCandidates" in report, false);
assert.doesNotMatch(cpp, /Basketball/);
assert.match(registryHeader, /struct\s+JsBradgeValidatedObjectCall/);
assert.match(registryHeader, /call_typed_method_v2_validated\s*\(/);
assert.match(registryHeader, /call_typed_property_get_validated\s*\(/);
assert.match(registryHeader, /call_typed_property_set_validated\s*\(/);
assert.match(registryCpp, /validated\.receiver\.native_ptr/);
assert.match(registryCpp, /validated\.arguments\s*\[/);
assert.doesNotMatch(typedCpp, /Object::cast_to|dynamic_cast/);
assert.doesNotMatch(typedCpp, /store\.resolve\s*\(\s*object_handle/);
for (const signature of [
  "bool direct_v8_typed_method_to_native(",
  "bool direct_v8_typed_property_get_to_native(",
  "bool direct_v8_typed_property_set_to_native(",
]) {
  const body = findFunctionBody(v8Bindings, signature);
  assert.doesNotMatch(body, /switch\s*\(|JSB_METHOD_|JSB_PROPERTY_|Object::cast_to|dynamic_cast/);
}
for (const generatedBinding of ["apply_central_impulse", "get_position", "set_position"]) {
  assert.match(cpp, new RegExp(`"${generatedBinding}"`));
}

const headerMtimeBefore = fs.statSync(headerPath).mtimeMs;
const cppMtimeBefore = fs.statSync(cppPath).mtimeMs;

childProcess.execFileSync(process.execPath, ["tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs"], {
  cwd: root,
  stdio: "pipe",
});

assert.equal(fs.statSync(headerPath).mtimeMs, headerMtimeBefore, "ptrcall header generator must not rewrite unchanged content.");
assert.equal(fs.statSync(cppPath).mtimeMs, cppMtimeBefore, "ptrcall cpp generator must not rewrite unchanged content.");

console.log("Godot ptrcall bindings regression passed.");

function findFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `Missing function: ${signature}`);
  const brace = source.indexOf("{", start + signature.length);
  assert.notEqual(brace, -1, `Missing function body: ${signature}`);
  let depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Unterminated function: ${signature}`);
}
