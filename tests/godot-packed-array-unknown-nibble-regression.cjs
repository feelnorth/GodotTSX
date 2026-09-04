#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
const signature = read("native/jsbradge_runtime/core/jsbradge_packed_array_signature.h");
const registry = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const quickjs = read("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const runtime = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runner = read("tests/run-godot-packed-array-unknown-nibble-validation.cjs");
const fixture = read("godot-js-bridge-demo/tests/headless_packed_array_unknown_nibble_validation.gd");

assert.match(signature, /JSBRADGE_PACKED_ARRAY_SIGNATURE_MAX_ARGS\s*=\s*16/);
assert.match(signature, /jsbradge_normalize_packed_array_kind\(uint8_t value\)/);
assert.match(signature, /value\s*<=\s*static_cast<uint8_t>\(JsBradgePackedArrayKind::COLOR\)/);
assert.match(signature, /return JsBradgePackedArrayKind::INVALID;/);
assert.match(signature, /return jsbradge_normalize_packed_array_kind\(static_cast<uint8_t>\(value\)\);/);
assert.match(
  registry,
  /typed_property_packed_array_kind[\s\S]*?jsbradge_normalize_packed_array_kind\(static_cast<uint8_t>\(\*kind\)\)/,
  "property kinds must normalize injected/corrupt enum values before either backend sees them",
);
assert.match(
  registry,
  /call_typed_method_v2[\s\S]*?typed_method_packed_array_kind[\s\S]*?JsBradgePackedArrayKind::INVALID[\s\S]*?try_call_methodbind_ptrcall_method/,
  "method dispatch must reject unknown signature nibbles before ptrcall or generated thunk dispatch",
);
assert.match(
  registry,
  /call_typed_property_set[\s\S]*?typed_property_packed_array_kind[\s\S]*?JsBradgePackedArrayKind::INVALID[\s\S]*?try_call_methodbind_ptrcall_property_set/,
  "property dispatch must reject unknown kinds before ptrcall or generated thunk dispatch",
);

for (const [backend, liveWrapperMarker] of [
  [quickjs, "variant_cell"],
  [v8, "is_v8_native_variant_wrapper"],
]) {
  const invalidGuard = backend.indexOf("expected_kind == JsBradgePackedArrayKind::INVALID");
  const liveWrapperBranch = backend.indexOf(liveWrapperMarker, invalidGuard);
  assert.ok(invalidGuard >= 0 && liveWrapperBranch > invalidGuard, "unknown target kinds must fail before live-wrapper materialization");
}
const directV8Callback = v8.slice(v8.lastIndexOf("void v8_direct_typed_method_call"));
assert.ok(
  directV8Callback.indexOf("JsBradgePackedArrayKind::INVALID") >= 0 &&
    directV8Callback.indexOf("JsBradgePackedArrayKind::INVALID") < directV8Callback.indexOf("direct_v8_typed_method_to_native"),
  "V8 direct methods must reject unknown signatures before direct-native dispatch",
);

for (const nibble of [11, 12, 13, 14]) {
  assert.match(runner, new RegExp(`UNKNOWN_NIBBLES[^;]*\\b${nibble}\\b`, "s"));
}
for (const marker of ["method-live", "method-typed-array", "method-readonly-array", "property-live", "zero-side-effect"]) {
  assert.ok(runner.includes(marker), `runtime runner must cover ${marker}`);
}
assert.match(fixture, /has_method\("debug_inject_packed_array_signatures"\)[\s\S]*?_fail\("packed_unknown_nibble_public_injection_leaked"/);
assert.doesNotMatch(runtime, /ClassDB::bind_method\([^\n]*packed_array[^\n]*signature[^\n]*override/i);
assert.doesNotMatch(runtime, /debug_inject_packed_array_signatures/);
assert.match(
  runtimeHeader,
  /private:[\s\S]*?#ifdef DEBUG_ENABLED[\s\S]*?test_packed_array_signature_overrides[\s\S]*?#endif[\s\S]*?consume_test_packed_array_signature_override_environment/,
  "the test seam must remain private and DEBUG_ENABLED-only",
);
assert.match(
  registryHeader,
  /#ifdef DEBUG_ENABLED[\s\S]*?test_override_typed_method_packed_array_signature[\s\S]*?test_override_typed_property_packed_array_kind[\s\S]*?#endif/,
  "registry mutation helpers must not exist in release builds",
);
assert.match(
  runtime,
  /#ifdef DEBUG_ENABLED[\s\S]*?JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH[\s\S]*?test_packed_array_signature_environment_consumed[\s\S]*?#endif/,
  "test environment state must be compiled only for DEBUG_ENABLED",
);
assert.match(
  runtime,
  /consume_test_packed_array_signature_override_environment\(\)[\s\S]*?test_packed_array_signature_environment_consumed[\s\S]*?unset_environment\("JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH"\)[\s\S]*?unset_environment\("JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE"\)[\s\S]*?JSB_TEST_SIGNATURE_UNAUTHORIZED/,
  "test environment input must be consumed once, erased, and explicitly authorized",
);
assert.match(
  runtime,
  /normalized_path\.length\(\) > 4096[\s\S]*?!normalized_path\.is_absolute_path\(\)[\s\S]*?normalized_path\.get_file\(\) != JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_FILE_NAME[\s\S]*?JSB_TEST_SIGNATURE_INVALID_PATH/,
  "test input must use the fixed absolute override-file path contract",
);
assert.match(
  runtime,
  /document\.size\(\) != 3[\s\S]*?schemaVersion[\s\S]*?authorization[\s\S]*?overrides[\s\S]*?JSB_TEST_SIGNATURE_INVALID_DOCUMENT/,
  "test input must use the exact authorized document schema",
);
assert.match(
  runtime,
  /parse_test_json_uint32_integer\(item\.get\("classId"[\s\S]*?parse_test_json_uint32_integer\(item\.get\("memberId"[\s\S]*?value < 11 \|\| value > 14/,
  "override ids must be uint32 integers and injected nibbles must be restricted to 11..14",
);
const validateMethod = runtime.indexOf("typed_method_packed_array_signature(", runtime.indexOf("apply_test_packed_array_signature_overrides"));
const validateProperty = runtime.indexOf("typed_property_packed_array_kind(", validateMethod);
const mutationLoop = runtime.indexOf("test_override_typed_method_packed_array_signature", validateProperty);
assert.ok(
  validateMethod >= 0 && validateProperty > validateMethod && mutationLoop > validateProperty,
  "all method/property targets must be validated as bound Packed members before any registry mutation",
);
assert.match(
  runtime,
  /install_typed_bindings_if_initialized[\s\S]*?install_typed_godot_bindings\(&typed_binding_registry\)[\s\S]*?apply_test_packed_array_signature_overrides/,
  "runtime must replay authorized test overrides after backend installation re-registers generated signatures",
);
assert.match(runner, /JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH/);
assert.match(runner, /JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE/);
console.log("Godot PackedArray unknown nibble regression passed.");
