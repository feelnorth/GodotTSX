#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

const runtimeValidation = read("godot-js-bridge-demo/tests/headless_builtin_method_facade_validation.gd");
const runner = read("tests/run-godot-builtin-method-facade-validation.cjs");
const nativeGeneratedHeader = read("native/jsbradge_runtime/generated/godot_builtin_method_bindings.h");
const nativeGeneratedCpp = read("native/jsbradge_runtime/generated/godot_builtin_method_bindings.cpp");
const typedRegistryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const typedRegistryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const v8TypedBackend = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const quickjsTypedBackend = read("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const jscTypedBackend = read("native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
const fullApiGenerator = read("tools/generate-godot-full-api/generate-godot-full-api.cjs");
const packageJson = JSON.parse(read("package.json"));

assert.match(runtimeValidation, /typed\.builtin\.call/);
assert.match(runtimeValidation, /Vector3/);
assert.match(runtimeValidation, /normalized/);
assert.match(runtimeValidation, /dot/);
for (const builtinMethod of [
  "String.length",
  "Vector2.length",
  "Vector3.normalized",
  "Vector3.dot",
  "Rect2.has_point",
  "Color.lerp",
  "Quaternion.normalized",
  "Transform3D.translated",
]) {
  const [className, methodName] = builtinMethod.split(".");
  assert.match(runtimeValidation, new RegExp(className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(runtimeValidation, new RegExp(methodName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.doesNotMatch(runtimeValidation, /"builtinClass"|"methodName"|"returnType"|"argumentTypes"/);
assert.match(runtimeValidation, /godot_builtin_method_facade_validation_passed/);

assert.match(nativeGeneratedHeader, /find_generated_godot_builtin_method_binding/);
assert.match(nativeGeneratedCpp, /Vector3/);
assert.match(nativeGeneratedCpp, /normalized/);
assert.match(nativeGeneratedCpp, /dot/);
assert.match(nativeGeneratedCpp, /1776574132/);
assert.match(nativeGeneratedCpp, /1047977935/);
assert.match(typedRegistryHeader, /call_builtin_method/);
assert.match(typedRegistryCpp, /find_generated_godot_builtin_method_binding/);
assert.match(typedRegistryCpp, /resolve_builtin_method_ptr/);
assert.match(v8TypedBackend, /v8_call_builtin_typed_method/);
assert.match(v8TypedBackend, /callBuiltinMethod/);
assert.match(quickjsTypedBackend, /quickjs_call_builtin_typed_method/);
assert.match(quickjsTypedBackend, /callBuiltinMethod/);
assert.match(jscTypedBackend, /jsc_call_builtin_typed_method/);
assert.match(jscTypedBackend, /callBuiltinMethod/);
assert.match(runtimeSources, /generated\/godot_builtin_method_bindings\.cpp/);
assert.match(fullApiGenerator, /function writeIfChanged/);
assert.match(fullApiGenerator, /writeNative\(fileName, content\)[\s\S]*writeIfChanged/);

assert.match(runner, /headless_builtin_method_facade_validation\.gd/);
assert.match(runner, /godot_builtin_method_facade_validation_passed/);
assert.match(runner, /ERROR\|SCRIPT ERROR/);

assert.ok(packageJson.scripts["test:godot-builtin-method-facade"]);
assert.match(packageJson.scripts["test:godot-builtin-method-facade"], /build:native-runtime-windows-debug/);
assert.match(packageJson.scripts["test:godot-builtin-method-facade"], /godot-builtin-method-facade-regression\.cjs/);
assert.match(packageJson.scripts["test:godot-builtin-method-facade"], /run-godot-builtin-method-facade-validation\.cjs/);
assert.match(packageJson.scripts["test:full-commercial-framework-v2"], /test:godot-builtin-method-facade/);

console.log("Godot builtin method runtime validation regression passed.");
