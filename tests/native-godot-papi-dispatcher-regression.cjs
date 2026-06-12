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
const objectStoreSource = read("native/jsbradge_runtime/core/native_godot_object_store.cpp");
const variantCodecHeader = read("native/jsbradge_runtime/core/native_godot_variant_codec.h");
const variantCodecSource = read("native/jsbradge_runtime/core/native_godot_variant_codec.cpp");
const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeSource = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
const nativeHeadlessValidation = read("godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd");
const packageJson = JSON.parse(read("package.json"));

assert.match(dispatcherHeader, /class NativeGodotPapiDispatcher/);
assert.match(dispatcherHeader, /Dictionary\s+dispatch_api_call\s*\(\s*const\s+String\s*&\s*\w+\s*,\s*const\s+Dictionary\s*&\s*\w+\s*\)/);
assert.match(dispatcherHeader, /Dictionary get_dispatcher_stats\(\) const/);
assert.match(dispatcherHeader, /void reset_dispatcher_stats\(\)/);

assert.match(objectStoreHeader, /class NativeGodotObjectStore/);
assert.match(objectStoreHeader, /register_object/);
assert.match(objectStoreHeader, /resolve_object/);
assert.match(objectStoreHeader, /release_handle/);
assert.match(objectStoreHeader, /find_object_handle/);
assert.match(objectStoreHeader, /get_store_stats/);
assert.match(
  objectStoreHeader,
  /Dictionary\s+make_object_ref\s*\(\s*const\s+String\s*&\s*\w+\s*,\s*Object\s*\*\s*\w+\s*,\s*const\s+String\s*&\s*\w+\s*=\s*String\(\)\s*\)\s*const\s*;/,
);
assert.match(
  objectStoreHeader,
  /Dictionary\s+make_variant_ref\s*\(\s*const\s+String\s*&\s*\w+\s*,\s*const\s+Variant\s*&\s*\w+\s*,\s*const\s+String\s*&\s*\w+\s*=\s*String\(\)\s*\)\s*const\s*;/,
);
assert.match(objectStoreSource, /ref\["className"\]\s*=/);
assert.match(objectStoreSource, /ref\["objectId"\]\s*=/);
assert.match(objectStoreSource, /find_object_handle\s*\(\s*object\s*\)/);
assert.match(objectStoreSource, /Object::cast_to<RefCounted>/);
assert.match(objectStoreSource, /->reference\s*\(\s*\)/);
assert.match(objectStoreSource, /->unreference\s*\(\s*\)/);

assert.match(variantCodecHeader, /class NativeGodotVariantCodec/);
assert.match(variantCodecHeader, /encode_variant/);
assert.match(variantCodecHeader, /decode_variant/);
assert.match(variantCodecHeader, /make_error/);
assert.match(variantCodecHeader, /NativeGodotObjectStore\s*\*\s*store\s*=/);
assert.match(variantCodecHeader, /encode_dictionary/);
assert.match(variantCodecHeader, /decode_dictionary/);
assert.match(variantCodecHeader, /encode_array/);
assert.match(variantCodecHeader, /decode_array/);

for (const godotType of [
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Rect2",
  "Rect2i",
  "Color",
  "Quaternion",
  "Plane",
  "Basis",
  "Transform2D",
  "Transform3D",
  "Projection",
  "RID",
  "Callable",
  "Signal",
  "ObjectRef",
]) {
  assert.match(
    variantCodecSource,
    new RegExp(`"__godotType"\\]\\s*=\\s*"${escapeRegExp(godotType)}"`),
    `native variant codec must encode ${godotType}`,
  );
  assert.match(
    variantCodecSource,
    new RegExp(`godot_type\\s*==\\s*"${escapeRegExp(godotType)}"|type\\s*==\\s*"${escapeRegExp(godotType)}"`),
    `native variant codec must decode ${godotType}`,
  );
}

assert.match(variantCodecSource, /register_object\s*\(/, "Object encoding must register ObjectRef handles");
assert.match(variantCodecSource, /register_variant\s*\(/, "RID/Callable/Signal encoding must retain VariantRef handles");
assert.match(variantCodecSource, /resolve_variant\s*\(/, "RID/Callable/Signal decoding must prefer retained handles");
assert.match(variantCodecSource, /resolve_object\s*\(/, "ObjectRef decoding must resolve handles through the object store");
assert.match(variantCodecSource, /Callable\s*\(\s*target\s*,\s*StringName\s*\(/, "Callable fallback must rebuild from target and method");
assert.match(variantCodecSource, /Signal\s*\(\s*target\s*,\s*StringName\s*\(/, "Signal fallback must rebuild from target and signalName");
assert.match(variantCodecSource, /object_from_variant\s*\(/, "Object conversions must use a guarded helper");
assert.match(variantCodecSource, /value\.get_type\(\)\s*!=\s*Variant::VECTOR2/, "Vector2 decode helper must guard malformed nested fields");
assert.match(variantCodecSource, /value\.get_type\(\)\s*!=\s*Variant::VECTOR3/, "Vector3 decode helper must guard malformed nested fields");
assert.match(variantCodecSource, /encode_array\s*\(/);
assert.match(variantCodecSource, /decode_array\s*\(/);
assert.match(variantCodecSource, /encode_dictionary\s*\(/);
assert.match(variantCodecSource, /decode_dictionary\s*\(/);
assert.doesNotMatch(variantCodecSource, /\bTODO\b|not\s+implemented|implement\s+later/i);

assert.doesNotMatch(dispatcherSource, /\bTODO\b|not\s+implemented|implement\s+later/i);

const dispatchApiCallBody = extractFunctionBody(
  dispatcherSource,
  /Dictionary\s+NativeGodotPapiDispatcher::dispatch_api_call\s*\([^)]*\)/,
  "NativeGodotPapiDispatcher::dispatch_api_call",
);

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
  "papi.signal.connect",
  "papi.signal.disconnect",
]) {
  assert.match(dispatcherSource, new RegExp(operation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `missing native op ${operation}`);
  assert.match(dispatcherSource, operationRoutePattern(operation), `native op must be routed by dispatcher: ${operation}`);
}

assert.match(dispatcherHeader, /dispatch_signal_connect/, "native dispatcher must expose signal connect handler");
assert.match(dispatcherHeader, /dispatch_signal_disconnect/, "native dispatcher must expose signal disconnect handler");
assert.match(dispatcherSource, /NativeGodotPapiDispatcher::dispatch_signal_connect/, "native dispatcher must implement signal connect");
assert.match(dispatcherSource, /NativeGodotPapiDispatcher::dispatch_signal_disconnect/, "native dispatcher must implement signal disconnect");
assert.match(dispatcherSource, /has_signal\s*\(\s*StringName\s*\(\s*signal_name\s*\)\s*\)/, "native signal connect must validate target signal existence");
assert.match(dispatcherSource, /is_connected\s*\(\s*StringName\s*\(\s*signal_name\s*\)\s*,\s*callable\s*\)/, "native signal connect must avoid duplicate connections");
assert.match(dispatcherSource, /connect\s*\(\s*StringName\s*\(\s*signal_name\s*\)\s*,\s*callable\s*\)/, "native signal connect must call Godot Object.connect");
assert.match(dispatcherSource, /disconnect\s*\(\s*StringName\s*\(\s*signal_name\s*\)\s*,\s*callable\s*\)/, "native signal disconnect must call Godot Object.disconnect");

assert.match(runtimeHeader, /NativeGodotPapiDispatcher/);
assert.match(runtimeSource, /dispatcher_backend/);
assert.match(runtimeSource, /native-cpp/);
assert.match(runtimeSource, /native_papi_dispatcher\.dispatch_api_call\(op, params\)/);
assert.match(runtimeSource, /dispatcherBackend/);
assert.match(runtimeSource, /dispatcherStats/);
assert.match(runtimeHeader, /record_api_signal/, "runtime must record native signal events for TS callbacks");
assert.match(runtimeSource, /__jsbradgeNativeReceiveGodotEvent/, "runtime bootstrap must expose native signal event receiver");
assert.match(runtimeSource, /JsBradgeRuntime::record_api_signal/, "runtime must implement native signal event recording");
assert.match(runtimeSource, /JsBradgeRuntime::_on_api_signal_0/, "runtime must expose zero-argument native signal callback");
assert.match(runtimeSource, /JsBradgeRuntime::_on_api_signal_4/, "runtime must expose four-argument native signal callback");
assert.match(nativeHeadlessValidation, /"papi\.signal\.connect"/, "native headless validation must exercise signal connect");
assert.match(nativeHeadlessValidation, /"papi\.signal\.disconnect"/, "native headless validation must exercise signal disconnect");
assert.match(nativeHeadlessValidation, /"godot\.signal"/, "native headless validation must assert Godot signal event delivery");
assert.match(nativeHeadlessValidation, /callback_native_pressed/, "native headless validation must assert signal callback identity");

for (const legacyBridgePattern of [
  /resolve_bridge_runtime\s*\(/,
  /get_node_or_null\s*\(\s*NodePath\s*\(\s*"BridgeRuntime"\s*\)\s*\)/,
  /bridge->call\s*\(\s*"dispatch"/,
  /BridgeRuntime\.dispatch is required for native JS PAPI calls/,
]) {
  assert.doesNotMatch(dispatchApiCallBody, legacyBridgePattern);
}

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

function operationRoutePattern(operation) {
  const escaped = escapeRegExp(operation);
  const routeExpression = String.raw`[A-Za-z_]\w*(?:\s*(?:\.|->)\s*[A-Za-z_]\w*)*`;

  return new RegExp([
    `${routeExpression}\\s*==\\s*"${escaped}"`,
    `"${escaped}"\\s*==\\s*${routeExpression}`,
    `\\[\\s*"${escaped}"\\s*\\]`,
    `\\.insert\\s*\\(\\s*"${escaped}"`,
    `\\.set\\s*\\(\\s*"${escaped}"`,
    `\\{\\s*"${escaped}"\\s*,`,
  ].join("|"));
}

function extractFunctionBody(source, signaturePattern, functionName) {
  const signature = signaturePattern.exec(source);
  assert.ok(signature, `missing function definition: ${functionName}`);

  const bodyStart = source.indexOf("{", signature.index);
  assert.notEqual(bodyStart, -1, `missing function body: ${functionName}`);

  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === "{") {
      depth += 1;
    } else if (source[index] === "}") {
      depth -= 1;

      if (depth === 0) {
        return source.slice(bodyStart + 1, index);
      }
    }
  }

  assert.fail(`unterminated function body: ${functionName}`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
