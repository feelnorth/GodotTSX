#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_return.h"), "utf8");
const runtime = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
assert.match(header, /JsBradgeTypedReturnValue/);
assert.match(header, /OBJECT_HANDLE/);
assert.match(header, /VECTOR3/);
assert.match(runtime, /"__godotType"\]\s*=\s*"Vector3"/);
assert.match(runtime, /"x"\]\s*=\s*value\.typed\.vector3\.x/);
assert.match(runtime, /"y"\]\s*=\s*value\.typed\.vector3\.y/);
assert.match(runtime, /"z"\]\s*=\s*value\.typed\.vector3\.z/);

const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");
assert.match(generated, /JsBradgeTypedReturnValue/);
assert.doesNotMatch(generated, /result\.value = Variant\(ret\)/);

for (const file of [
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /typed_return_to_/);
}

console.log("Native typed return ABI regression passed.");
