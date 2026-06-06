#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeDir = path.join(root, "native", "jsbradge_runtime");
const runtimeHeader = read("src/jsbradge_runtime.h");
const runtimeSource = read("src/jsbradge_runtime.cpp");
const backendHeader = read("src/native_js_runtime_backend.h");
const quickjsHeader = read("src/quickjs_runtime.h");
const quickjsSource = read("src/quickjs_runtime.cpp");
const unsupportedHeader = read("src/unsupported_native_runtime_backend.h");
const unsupportedSource = read("src/unsupported_native_runtime_backend.cpp");
const sconstruct = fs.readFileSync(path.join(nativeDir, "SConstruct"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["test:native-runtime-backend-registry"],
  "node tests/native-runtime-backend-registry-regression.cjs",
);

assert.match(unsupportedHeader, /class UnsupportedNativeRuntimeBackend : public NativeJsRuntimeBackend/);
assert.match(unsupportedHeader, /UnsupportedNativeRuntimeBackend\(const String &engine_name, const String &error_code\)/);
assert.match(backendHeader, /virtual Dictionary get_backend_descriptor\(\) const = 0/);
assert.match(quickjsHeader, /Dictionary get_backend_descriptor\(\) const override/);
assert.match(quickjsSource, /QuickJsRuntime::get_backend_descriptor\(\) const/);
assert.match(quickjsSource, /commercialSelectable/);
assert.match(quickjsSource, /artifactKind/);
assert.match(quickjsSource, /buildGate/);
assert.match(unsupportedHeader, /Dictionary get_backend_descriptor\(\) const override/);
assert.match(unsupportedSource, /UnsupportedNativeRuntimeBackend::get_backend_descriptor\(\) const/);
assert.match(unsupportedHeader, /get_engine_name\(\) const/);
assert.match(unsupportedSource, /UnsupportedNativeRuntimeBackend::initialize\(\)/);
assert.match(unsupportedSource, /native_engine_not_implemented|node_dev_backend_not_embedded/);
assert.match(unsupportedSource, /selectionPolicy/);
assert.match(unsupportedSource, /no-fallback/);
assert.match(unsupportedSource, /fallbackAllowed/);
assert.match(unsupportedSource, /commercialSelectable/);
assert.match(unsupportedSource, /manual:v8-backend-implementation/);
assert.match(unsupportedSource, /manual:jsc-backend-implementation/);
assert.doesNotMatch(unsupportedSource, /manual:native-backend-implementation/);
assert.match(unsupportedSource, /engine_name == "javascriptcore"[\s\S]*system-framework/);
assert.match(unsupportedSource, /get_runtime_stats/);
assert.match(unsupportedSource, /get_memory_usage/);

assert.match(runtimeHeader, /#include "unsupported_native_runtime_backend.h"/);
assert.match(runtimeHeader, /UnsupportedNativeRuntimeBackend v8_backend/);
assert.match(runtimeHeader, /UnsupportedNativeRuntimeBackend javascriptcore_backend/);
assert.match(runtimeHeader, /UnsupportedNativeRuntimeBackend nodejs_backend/);

assert.match(runtimeSource, /v8_backend\("v8", "native_engine_not_implemented"\)/);
assert.match(runtimeSource, /javascriptcore_backend\("javascriptcore", "native_engine_not_implemented"\)/);
assert.match(runtimeSource, /nodejs_backend\("nodejs", "node_dev_backend_not_embedded"\)/);
assert.match(runtimeSource, /return &v8_backend/);
assert.match(runtimeSource, /return &javascriptcore_backend/);
assert.match(runtimeSource, /return &nodejs_backend/);
assert.match(runtimeSource, /backend_selection_error = v8_backend\.get_error_code\(\)/);
assert.match(runtimeSource, /backend_selection_error = javascriptcore_backend\.get_error_code\(\)/);
assert.match(runtimeSource, /backend_selection_error = nodejs_backend\.get_error_code\(\)/);
assert.doesNotMatch(runtimeSource, /backend_selection_error = "native_engine_not_implemented";\s*return active_runtime_backend;/);
assert.match(runtimeSource, /runtime_backend\(\)\.get_backend_descriptor\(\)/);

assert.match(sconstruct, /unsupported_native_runtime_backend\.cpp/);

console.log("Native runtime backend registry regression passed.");

function read(relativePath) {
  const filePath = path.join(nativeDir, relativePath);
  assert.ok(fs.existsSync(filePath), `missing native runtime backend registry file: ${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}
