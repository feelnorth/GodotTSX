#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const requiredFiles = [
  "native/jsbradge_runtime/core/native_godot_object_store.h",
  "native/jsbradge_runtime/core/native_godot_object_store.cpp",
  "native/jsbradge_runtime/core/native_godot_variant_codec.h",
  "native/jsbradge_runtime/core/native_godot_variant_codec.cpp",
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.h",
  "native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp",
];

for (const relativePath of requiredFiles) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `missing native dispatcher file: ${relativePath}`);
}

const dispatcherHeader = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.h");
const dispatcherSource = read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp");
const objectStoreHeader = read("native/jsbradge_runtime/core/native_godot_object_store.h");
const variantCodecHeader = read("native/jsbradge_runtime/core/native_godot_variant_codec.h");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
const packageJson = JSON.parse(read("package.json"));

assert.match(dispatcherHeader, /class NativeGodotPapiDispatcher/);
assert.match(dispatcherHeader, /Dictionary dispatch_api_call\(const String &op, const Dictionary &params\)/);
assert.match(dispatcherHeader, /Dictionary get_dispatcher_stats\(\) const/);
assert.match(dispatcherHeader, /void reset_dispatcher_stats\(\)/);

assert.match(objectStoreHeader, /class NativeGodotObjectStore/);
assert.match(objectStoreHeader, /register_object/);
assert.match(objectStoreHeader, /resolve_object/);
assert.match(objectStoreHeader, /release_handle/);
assert.match(objectStoreHeader, /get_store_stats/);

assert.match(variantCodecHeader, /class NativeGodotVariantCodec/);
assert.match(variantCodecHeader, /encode_variant/);
assert.match(variantCodecHeader, /decode_variant/);

for (const operation of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.node.get_tree",
  "papi.class.create",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.object.is_valid",
  "papi.object.release",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.scene.change_to_file",
  "papi.scene.reload_current",
  "papi.singleton.get",
]) {
  assert.match(dispatcherSource, new RegExp(operation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `missing native op ${operation}`);
}

assert.match(runtimeHeader, /NativeGodotPapiDispatcher/);
assert.match(runtimeSource, /dispatcher_backend\s*=\s*"native-cpp"/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /dispatcherBackend/);
assert.match(runtimeSource, /dispatcherStats/);
assert.doesNotMatch(runtimeSource, /BridgeRuntime\.dispatch is required for native JS PAPI calls/);

for (const source of [
  "core/native_godot_object_store.cpp",
  "core/native_godot_variant_codec.cpp",
  "core/native_godot_papi_dispatcher.cpp",
]) {
  assert.match(runtimeSources, new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `runtime_sources.py must include ${source}`);
}

assert.equal(
  packageJson.scripts["test:native-godot-papi-dispatcher"],
  "node tests/native-godot-papi-dispatcher-regression.cjs",
);

console.log("Native Godot PAPI dispatcher static regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
