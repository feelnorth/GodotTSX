#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const v8Source = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_runtime.cpp"), "utf8");
const headlessValidation = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/tests/headless_native_runtime_stability_validation.gd"),
  "utf8",
);

assert.match(runtimeHeader, /get_runtime_stability_report/);
assert.match(runtimeSource, /D_METHOD\("get_runtime_stability_report"/);
assert.match(runtimeSource, /stabilitySchemaVersion/);
assert.match(runtimeSource, /godottsx-runtime-stability-v1/);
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
assert.match(runtimeHeader, /dispose_runtime_internal\(bool preserve_reload_state\)/u);
assert.match(runtimeSource, /reload_bundle_transaction/u);
assert.match(runtimeSource, /committed_bundle_source_image/u);
assert.doesNotMatch(
  functionBody(runtimeSource, "Dictionary GodotTSXRuntime::reload_bundle"),
  /dispose_runtime_internal\(true\)/u,
);
assert.match(runtimeSource, /runtime_reload_object_disposed/u);
assert.match(runtimeSource, /runtime_reload_object_rebind_failed/u);
assert.match(runtimeSource, /runtime_reload_instance_restore_failed/u);
assert.match(runtimeSource, /restoredInstanceCount/u);
assert.match(runtimeSource, /const char \*runtime_selection_keys\[\]/u);
assert.match(runtimeSource, /"requestedEngine"[\s\S]*"runtimeBackend"/u);
assert.match(
  runtimeSource,
  /loaded_bundle_manifest\[key\]\s*=\s*selection_manifest\[key\]/u,
  "规范化后的 bundle manifest 必须保留 Runtime 选择字段，避免 reload 切换后端",
);
assert.match(quickjsHeader, /get_memory_usage/);
assert.match(quickjsSource, /JS_ComputeMemoryUsage/);
assert.match(quickjsSource, /memory_used_size/);
assert.match(quickjsSource, /malloc_size/);
assert.match(v8Source, /memory\["memorySchemaVersion"\]\s*=\s*"godottsx-runtime-memory-v1"/u);
assert.match(v8Source, /memory\["memoryUsedSize"\]\s*=\s*used_heap_size/u);
assert.match(
  v8Source,
  /memory\["mallocSize"\]\s*=\s*total_physical_size\s*\+\s*malloced_memory\s*\+\s*external_memory/u,
);
assert.match(v8Source, /memory\["memoryUsedMetric"\]\s*=\s*"v8\.used_heap_size"/u);

assert.match(headlessValidation, /get_runtime_stability_report/);
assert.match(headlessValidation, /runtime_stability_exception_isolated/);
assert.match(headlessValidation, /runtime_stability_reload_preserved_contract/);
assert.match(headlessValidation, /runtime_stability_reload_instance_restore_missing/u);
assert.match(headlessValidation, /runtime_stability_memory_sample_missing/);
assert.match(headlessValidation, /peakMemoryUsedSize/);
assert.match(headlessValidation, /dispatcherBackend/);
assert.match(headlessValidation, /dispatcherBackend=native-typed-binding/);
assert.match(headlessValidation, /runtime_stability_validation_passed/);

console.log("Native runtime stability regression passed.");

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `missing function: ${signature}`);
  const open = source.indexOf("{", start + signature.length);
  assert.notEqual(open, -1, `missing body: ${signature}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`unclosed body: ${signature}`);
}
