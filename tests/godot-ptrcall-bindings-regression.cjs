#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const headerPath = path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.h");
const cppPath = path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const header = fs.readFileSync(headerPath, "utf8");
const cpp = fs.readFileSync(cppPath, "utf8");
const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const runtimeCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));

assert.match(header, /register_generated_godot_ptrcall_bindings/);
assert.match(cpp, /ptrcall|direct_call/);
assert.match(cpp, /apply_central_impulse|set_position|get_position/);
assert.match(cpp, /#include <godot_cpp\/variant\/utility_functions.hpp>/);
assert.match(cpp, /jsb_utility_call_sin/);
assert.match(cpp, /UtilityFunctions::sin/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_sin\)/);
assert.match(cpp, /decode_float\(args\[0\], angle_rad\)/);
assert.match(cpp, /JsBradgeTypedValueCodec::encode_float\(ret\)/);
assert.match(cpp, /jsb_utility_call_lerp/);
assert.match(cpp, /UtilityFunctions::lerp\(/);
assert.match(cpp, /decode_variant\(args\[0\], from\)/);
assert.match(cpp, /result\.value\.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH/);
assert.match(cpp, /result\.value\.variant_slow_path = ret/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_lerp\)/);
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
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_typeof_\)/);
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
assert.match(cpp, /jsb_utility_call_rid_from_int64/);
assert.match(cpp, /UtilityFunctions::rid_from_int64\(/);
assert.match(cpp, /decode_packed_byte_array\(args\[0\], bytes\)/);
assert.match(cpp, /PackedByteArray ret = UtilityFunctions::var_to_bytes/);
assert.match(cpp, /RID ret = UtilityFunctions::rid_from_int64/);
assert.match(cpp, /jsb_utility_call_weakref/);
assert.match(cpp, /UtilityFunctions::weakref\(/);
assert.match(cpp, /jsb_utility_call_instance_from_id/);
assert.match(cpp, /Object \*ret = UtilityFunctions::instance_from_id/);
assert.match(cpp, /jsb_utility_call_is_instance_valid/);
assert.match(cpp, /UtilityFunctions::is_instance_id_valid\(/);
assert.match(cpp, /jsb_utility_call_is_same/);
assert.match(cpp, /UtilityFunctions::is_same\(/);
assert.match(cpp, /decode_variant_with_objects\(store, args\[0\], instance\)/);
assert.match(cpp, /store\.bind_object\(ret, jsbradge_typed_class_id_for_object\(ret\), false\)/);
for (const utilityName of ["max", "min", "str", "print", "print_rich", "printerr", "printt", "prints", "printraw", "print_verbose", "push_error", "push_warning"]) {
  assert.match(cpp, new RegExp(`jsb_utility_call_${utilityName}`));
  assert.match(cpp, new RegExp(`call_utility_${utilityName}_vararg`));
  assert.match(cpp, new RegExp(`registry\\.register_utility_function\\(\\d+, jsb_utility_call_${utilityName}\\)`));
}
assert.match(cpp, /decode_vararg_variants_with_objects\(store, args, arg_count, variant_args\)/);
assert.match(cpp, /kGeneratedMethodBindPtrcallHotspots\[\]/);
assert.match(cpp, /for \(const JsBradgeMethodBindPtrcallHotspot &hotspot : kGeneratedMethodBindPtrcallHotspots\)/);
assert.doesNotMatch(
  cpp,
  /"WeakRef",[\s\S]{0,120}"get_ref",[\s\S]{0,120}"method:Variant\(\)"/,
  "WeakRef.get_ref must stay on generated typed binding because MethodBind ptrcall loses typed object handle identity.",
);
assert.doesNotMatch(
  cpp,
  /\n\s+const JsBradgeMethodBindPtrcallHotspot jsb_methodbind_hotspot_/,
  "ptrcall hotspot metadata must live in static storage, not thousands of automatic locals on Android GLThread stack.",
);
assert.match(runtimeSources, /generated\/godot_ptrcall_bindings\.cpp/);
assert.match(registryHeader, /mark_ptrcall_candidate/);
assert.match(runtimeCpp, /register_generated_godot_ptrcall_bindings\(typed_binding_registry\)/);
assert.ok(report.ptrcallCandidates.length > 0);
assert.doesNotMatch(cpp, /papi\.object|Basketball/);

const stableMtime = new Date("2026-01-01T00:00:00.000Z");
fs.utimesSync(headerPath, stableMtime, stableMtime);
fs.utimesSync(cppPath, stableMtime, stableMtime);

childProcess.execFileSync(process.execPath, ["tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs"], {
  cwd: root,
  stdio: "pipe",
});

assert.equal(fs.statSync(headerPath).mtimeMs, stableMtime.getTime(), "ptrcall header generator must not rewrite unchanged content.");
assert.equal(fs.statSync(cppPath).mtimeMs, stableMtime.getTime(), "ptrcall cpp generator must not rewrite unchanged content.");

console.log("Godot ptrcall bindings regression passed.");
