#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const header = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_return.h"), "utf8");
const codecHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_value_codec.h"), "utf8");
assert.match(header, /GodotTSXTypedReturnValue/);
assert.match(header, /OBJECT_HANDLE/);
assert.match(header, /OBJECT_POINTER/);
assert.match(header, /object_lifetime_guard/);
assert.match(header, /VECTOR3/);
assert.match(codecHeader, /GodotTSXTypedVector3 vector3/);
assert.match(codecHeader, /Object \*object_ptr/);
assert.match(codecHeader, /GodotTSXEngineObjectV1 engine_object_ptr/);
assert.match(codecHeader, /encode_object_pointer/);
assert.match(codecHeader, /encode_engine_object_pointer/);

const generated = readRepositoryGeneratedTypedBindings(root);
assert.match(generated, /GodotTSXTypedReturnValue/);
assert.match(generated, /#if defined\(GODOTTSX_WITH_V8\)/);
assert.match(generated, /encode_engine_object_pointer/);
assert.doesNotMatch(generated, /result\.value = Variant\(ret\)/);

for (const file of [
  "native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /typed_return_to_/);
  assert.match(text, /case GodotTSXTypedReturnKind::OBJECT_POINTER:/);
}

const v8 = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
assert.match(v8, /typed\.engine_object_ptr/);
assert.match(v8, /materialize_v8_engine_object/);
for (const file of [
  "native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp",
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /engine_object_ptr/);
}

console.log("Native typed return ABI regression passed.");
