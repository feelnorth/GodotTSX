#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const frameHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_call_frame.h"), "utf8");
const frameSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_call_frame.cpp"), "utf8");
assert.match(frameHeader, /JSBRADGE_TYPED_MAX_ARGS/);
assert.match(frameHeader, /JsBradgeTypedCallFrame/);
assert.match(frameHeader, /alignas\(JsBradgeTypedValue\)\s+std::byte\s+values_storage/);
assert.match(frameHeader, /alignas\(JsBradgeTypedArgDescriptorV2\)\s+std::byte\s+descriptors_storage/);
assert.match(frameHeader, /alignas\(JsBradgeTypedMutationRecordV2\)\s+std::byte\s+mutation_records_storage/);
assert.doesNotMatch(frameHeader, /JsBradgeTypedValue\s+values\s*\[/);
assert.doesNotMatch(frameHeader, /JsBradgeTypedArgDescriptorV2\s+descriptors\s*\[/);
assert.doesNotMatch(frameHeader, /JsBradgeTypedMutationRecordV2\s+mutation_records\s*\[/);
assert.match(frameHeader, /~JsBradgeTypedCallFrame\s*\(/);
assert.match(frameHeader, /JsBradgeTypedCallFrame\(const JsBradgeTypedCallFrame &\) = delete/);
assert.match(frameSource, /::new[\s\S]{0,180}JsBradgeTypedArgDescriptorV2\s*\(/);
assert.match(frameSource, /::new[\s\S]{0,180}JsBradgeTypedValue\s*\(/);
assert.match(frameSource, /~JsBradgeTypedArgDescriptorV2\s*\(/);
assert.match(frameSource, /~JsBradgeTypedMutationRecordV2\s*\(/);

for (const file of [
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /std::vector<JsBradgeTypedValue>/, `${file} must not allocate vector for typed args`);
  assert.match(text, /JsBradgeTypedCallFrame/);
}

console.log("Native typed call frame regression passed.");
