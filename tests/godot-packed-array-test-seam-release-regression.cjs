#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const runner = read("tests/run-godot-packed-array-unknown-nibble-validation.cjs");
const fixture = read("godot-js-bridge-demo/tests/headless_packed_array_unknown_nibble_validation.gd");

const oldPublicEntry = "debug_inject_packed_array_signatures";
assert.doesNotMatch(runtimeHeader, new RegExp(oldPublicEntry), "runtime public header must not expose a signature writer");
assert.doesNotMatch(runtimeCpp, new RegExp(`D_METHOD\\(\"${oldPublicEntry}`), "ClassDB must not bind a signature writer in any build");
assert.doesNotMatch(
  fixture,
  new RegExp(`runtime\\.call\\(\"${oldPublicEntry}`),
  "ordinary GDScript must not call a generated-signature writer",
);
assert.match(
  fixture,
  new RegExp(`if runtime\\.has_method\\(\"${oldPublicEntry}\"\\):[\\s\\S]*?public_injection_leaked`),
  "the debug runtime fixture must prove the old public capability is absent",
);

assert.match(
  runtimeHeader,
  /#ifdef DEBUG_ENABLED[\s\S]*?Array test_packed_array_signature_overrides;[\s\S]*?consume_test_packed_array_signature_override_environment\(\)[\s\S]*?#endif/,
  "runtime test override state and seam must only exist in DEBUG_ENABLED builds",
);
assert.match(
  registryHeader,
  /#ifdef DEBUG_ENABLED[\s\S]*?test_override_typed_method_packed_array_signature[\s\S]*?test_override_typed_property_packed_array_kind[\s\S]*?#endif/,
  "registry signature writers must not be declared in release builds",
);
assert.match(
  registryCpp,
  /#ifdef DEBUG_ENABLED[\s\S]*?test_override_typed_method_packed_array_signature[\s\S]*?test_override_typed_property_packed_array_kind[\s\S]*?#endif/,
  "registry signature writer definitions must not be compiled in release builds",
);

for (const variable of [
  "JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_AUTH",
  "JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE_FILE",
]) {
  assert.match(runtimeCpp, new RegExp(variable));
  assert.match(runtimeCpp, new RegExp(`unset_environment\\(${JSON.stringify(variable)}\\)`), `${variable} must be consumed once`);
  assert.match(runner, new RegExp(variable), `${variable} must be supplied only by the Node test runner`);
}
assert.match(runtimeCpp, /value < 11 \|\| value > 14/, "the test seam must only accept unknown nibbles 11..14");
assert.match(runtimeCpp, /class_id > int64_t\(std::numeric_limits<uint32_t>::max\(\)\)/);
assert.match(runtimeCpp, /member_id > int64_t\(std::numeric_limits<uint32_t>::max\(\)\)/);
assert.match(runtimeCpp, /is_absolute_path\(\)/);
assert.match(runtimeCpp, /jsbradge-packed-array-signature-overrides\.json/);
assert.match(runner, /packed_array_test_seam_unauthorized_passed/,
  "debug runtime must prove that an override file without authorization is ignored");

const releaseDllPath = path.join(
  root,
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll",
);
assert.ok(fs.existsSync(releaseDllPath), "release runtime DLL must exist for the production seam gate");
const releaseDll = fs.readFileSync(releaseDllPath);
for (const forbidden of [
  oldPublicEntry,
  "JSBRADGE_TEST_PACKED_ARRAY_SIGNATURE_OVERRIDE",
  "test_override_typed_method_packed_array_signature",
  "test_override_typed_property_packed_array_kind",
]) {
  assert.equal(releaseDll.includes(Buffer.from(forbidden)), false, `release DLL leaked test seam text/symbol: ${forbidden}`);
}

console.log("Godot PackedArray debug test seam release isolation regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}
