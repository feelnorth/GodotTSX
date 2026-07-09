#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const script = read("godot-js-bridge-demo/tests/headless_utility_packed_rid_validation.gd");
const runner = read("tests/run-godot-utility-packed-rid-validation.cjs");
const analyzerTest = read("tests/godot-typed-fast-path-analyzer-regression.cjs");
const ptrcallTest = read("tests/godot-ptrcall-bindings-regression.cjs");
const ptrcallGenerator = read("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs");
const generatedPtrcallBindings = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const packageJson = JSON.parse(read("package.json"));

for (const marker of [
  "UTILITY_RAND_FROM_SEED",
  "UTILITY_VAR_TO_BYTES",
  "UTILITY_BYTES_TO_VAR",
  "UTILITY_VAR_TO_BYTES_WITH_OBJECTS",
  "UTILITY_BYTES_TO_VAR_WITH_OBJECTS",
  "UTILITY_RID_FROM_INT64",
]) {
  assert.match(script, new RegExp(marker));
}
for (const utilityName of [
  "rand_from_seed",
  "var_to_bytes",
  "bytes_to_var",
  "var_to_bytes_with_objects",
  "bytes_to_var_with_objects",
  "rid_from_int64",
]) {
  assert.match(analyzerTest, new RegExp(utilityName));
  assert.match(ptrcallTest, new RegExp(`jsb_utility_call_${utilityName}`));
}

assert.match(script, /typed\.utility\.call/);
assert.match(script, /_has_failed/);
assert.match(script, /utility_packed_rid_validation_passed/);
assert.match(runner, /headless_utility_packed_rid_validation\.gd/);
assert.match(runner, /failed\|type\|size\|value\|godot_type\|id\|valid/);
assert.match(ptrcallGenerator, /JsBradgeTypedValueCodec::decode_packed_byte_array/);
assert.match(generatedPtrcallBindings, /JsBradgeTypedValueCodec::decode_packed_byte_array/);
assert.ok(packageJson.scripts?.["test:godot-utility-packed-rid"]);
assert.match(packageJson.scripts["test:full-commercial-framework-v2"], /test:godot-utility-packed-rid/);

console.log("Godot utility Packed/RID runtime regression passed.");
