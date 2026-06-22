#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const headlessValidation = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd"),
  "utf8",
);

assert.match(runtimeHeader, /get_runtime_stability_report/);
assert.match(runtimeSource, /D_METHOD\("get_runtime_stability_report"/);
assert.match(runtimeSource, /stabilitySchemaVersion/);
assert.match(runtimeSource, /jsbradge-runtime-stability-v1/);
assert.match(runtimeSource, /diagnosticCapacity/);
assert.match(runtimeSource, /dispatchResultCapacity/);
assert.match(runtimeSource, /eventCapacity/);
assert.match(runtimeSource, /reloadCount/);
assert.match(runtimeSource, /gcRunCount/);
assert.match(runtimeSource, /lastGcUnixMs/);
assert.match(runtimeSource, /memorySampleCount/);
assert.match(runtimeSource, /lastMemorySample/);
assert.match(runtimeSource, /peakMemoryUsedSize/);
assert.match(runtimeSource, /peakMallocSize/);
assert.match(quickjsHeader, /get_memory_usage/);
assert.match(quickjsSource, /JS_ComputeMemoryUsage/);
assert.match(quickjsSource, /memory_used_size/);
assert.match(quickjsSource, /malloc_size/);

assert.match(headlessValidation, /get_runtime_stability_report/);
assert.match(headlessValidation, /runtime_stability_exception_isolated/);
assert.match(headlessValidation, /runtime_stability_reload_preserved_contract/);
assert.match(headlessValidation, /runtime_stability_memory_sample_missing/);
assert.match(headlessValidation, /peakMemoryUsedSize/);
assert.match(headlessValidation, /dispatcherBackend/);
assert.match(headlessValidation, /dispatcherBackend=native-typed-binding/);
assert.match(headlessValidation, /runtime_stability_validation_passed/);

assert.equal(
  packageJson.scripts["test:native-runtime-stability"],
  "node tests/native-runtime-stability-regression.cjs",
);
assert.equal(
  packageJson.scripts["test:godot-native-runtime-stability"],
  "node tests/run-godot-native-runtime-stability-validation.cjs",
);
assert.match(packageJson.scripts["test:godot-ts-commercial-dev-workflow"], /test:native-runtime-stability/);
assert.match(packageJson.scripts["test:godot-ts-commercial-dev-workflow"], /test:godot-native-runtime-stability/);

console.log("Native runtime stability regression passed.");
