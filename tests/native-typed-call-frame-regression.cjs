#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const frameHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_call_frame.h"), "utf8");
const frameSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_call_frame.cpp"), "utf8");
assert.match(frameHeader, /GODOTTSX_TYPED_MAX_ARGS/);
assert.match(frameHeader, /GodotTSXTypedCallFrame/);
assert.match(frameHeader, /alignas\(GodotTSXTypedValue\)\s+std::byte\s+values_storage/);
assert.match(frameHeader, /alignas\(GodotTSXTypedArgDescriptorV2\)\s+std::byte\s+descriptors_storage/);
assert.match(frameHeader, /alignas\(GodotTSXTypedMutationRecordV2\)\s+std::byte\s+mutation_records_storage/);
assert.doesNotMatch(frameHeader, /GodotTSXTypedValue\s+values\s*\[/);
assert.doesNotMatch(frameHeader, /GodotTSXTypedArgDescriptorV2\s+descriptors\s*\[/);
assert.doesNotMatch(frameHeader, /GodotTSXTypedMutationRecordV2\s+mutation_records\s*\[/);
assert.match(frameHeader, /~GodotTSXTypedCallFrame\s*\(/);
assert.match(frameHeader, /GodotTSXTypedCallFrame\(const GodotTSXTypedCallFrame &\) = delete/);
assert.match(frameSource, /::new[\s\S]{0,180}GodotTSXTypedArgDescriptorV2\s*\(/);
assert.match(frameSource, /::new[\s\S]{0,180}GodotTSXTypedValue\s*\(/);
assert.match(frameSource, /~GodotTSXTypedArgDescriptorV2\s*\(/);
assert.match(frameSource, /~GodotTSXTypedMutationRecordV2\s*\(/);

for (const file of [
  "native/godottsx_runtime/core/godottsx_runtime.cpp",
  "native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /std::vector<GodotTSXTypedValue>/, `${file} must not allocate vector for typed args`);
  assert.match(text, /GodotTSXTypedCallFrame/);
}

console.log("Native typed call frame regression passed.");
