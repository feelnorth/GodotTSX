#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeRoot = path.join(root, "native", "jsbradge_runtime");

const handlesHeader = read("core/jsbradge_typed_handles.h");
const handlesImpl = read("core/jsbradge_typed_handles.cpp");
const codecImpl = read("core/jsbradge_typed_value_codec.cpp");
const runtimeSources = read("build/scons/runtime_sources.py");

assertContains(handlesHeader, "struct JsBradgeTypedObjectHandle", "typed handle struct");
assertContains(handlesHeader, "ObjectID object_id", "typed handle ObjectID");
assertContains(handlesHeader, "uint32_t class_id", "typed handle class id");
assertContains(handlesHeader, "uint32_t generation", "typed handle generation");
assertContains(handlesHeader, "enum class JsBradgeTypedError", "typed error enum");
assertContains(handlesHeader, "JsBradgeTypedObjectHandle *resolve", "typed handle resolve metadata signature");

assertContains(handlesImpl, "JSB_OBJECT_DISPOSED", "object disposed error mapping");
assertContains(handlesImpl, "JSB_TYPE_MISMATCH", "type mismatch error mapping");
assertContains(handlesImpl, "JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve", "typed handle resolve implementation signature");
assertContains(handlesImpl, "expected_class_id != 0", "class id wildcard handling");
assertContains(handlesImpl, "handle->native_ptr = object", "native pointer refresh");

assertContains(codecImpl, "Vector3", "Vector3 typed value support");
assertContains(codecImpl, "encode_vector3", "Vector3 encoder");
assertContains(codecImpl, "decode_vector3", "Vector3 decoder");
assertContains(codecImpl, "Vector2", "Vector2 typed value support");
assertContains(codecImpl, "encode_vector2", "Vector2 encoder");
assertContains(codecImpl, "decode_vector2", "Vector2 decoder");
assertContains(codecImpl, "Color", "Color typed value support");
assertContains(codecImpl, "encode_color", "Color encoder");
assertContains(codecImpl, "decode_color", "Color decoder");

assertContains(runtimeSources, "core/jsbradge_typed_handles.cpp", "typed handle source entry");
assertContains(runtimeSources, "core/jsbradge_typed_value_codec.cpp", "typed value codec source entry");

for (const [label, source] of [
  ["typed handle header", handlesHeader],
  ["typed handle implementation", handlesImpl],
  ["typed value codec header", read("core/jsbradge_typed_value_codec.h")],
  ["typed value codec implementation", codecImpl],
]) {
  assert.doesNotMatch(source, /papi\.object/i, `${label} must not use PAPI object string protocol.`);
  assert.doesNotMatch(source, /Dictionary/, `${label} must not use Dictionary string protocol traces.`);
}

console.log("Native typed object model regression passed.");

function read(relativePath) {
  const filePath = path.join(runtimeRoot, relativePath);
  assert.ok(fs.existsSync(filePath), `missing native typed object model file: ${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}

function assertContains(source, expected, label) {
  assert.ok(source.includes(expected), `missing ${label}: ${expected}`);
}
