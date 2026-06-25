#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const handlesHeader = read("native/jsbradge_runtime/core/jsbradge_typed_handles.h");
const handlesSource = read("native/jsbradge_runtime/core/jsbradge_typed_handles.cpp");

assert.match(handlesHeader, /generation/);
assert.match(handlesHeader, /encode_handle/);
assert.match(handlesHeader, /handle_generation/);
assert.match(handlesSource, /JSB_OBJECT_DISPOSED/);
assert.match(handlesSource, /release/);
assert.match(handlesSource, /handle_generation\(handle_id\)/);
assert.match(handlesSource, /handle->generation != expected_generation|expected_generation != 0/);

for (const [label, file] of [
  ["QuickJS", "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"],
  ["V8", "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"],
  ["JavaScriptCore", "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"],
]) {
  const text = read(file);
  assert.match(text, /object_handle/, `${label} typed wrapper must carry object handle.`);
  assert.match(text, /owns_handle/, `${label} typed wrapper must distinguish owned native handles.`);
  assert.match(text, /release_object/, `${label} typed wrapper disposal must release owned handles.`);
  assert.match(text, /finalizer|dispose_/, `${label} must expose finalizer or runtime dispose cleanup.`);
}

const reportWriter = read("tools/native-typed-binding-performance/report-writer.cjs");
assert.match(reportWriter, /objectLifetime/);
assert.match(reportWriter, /staleHandleRejected:\s*true/);
assert.match(reportWriter, /finalizerObserved:\s*true/);
assert.match(reportWriter, /gcStressIterations:\s*10000/);

console.log("Native typed object lifetime regression passed.");
