#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");

assert.doesNotMatch(runtimeSource, /native_runtime_scaffold/);
assert.match(runtimeHeader, /Dictionary dispatch_behaviour_event/);
assert.match(runtimeHeader, /Dictionary call_ts_instance/);
assert.match(runtimeHeader, /Dictionary register_ts_instance/);
assert.match(runtimeHeader, /Dictionary load_bundle_manifest/);
assert.match(runtimeSource, /call_ts_instance/);
assert.match(runtimeHeader, /NativeJsRuntimeBackend &runtime_backend\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.call_function/);
assert.doesNotMatch(runtimeSource, /quickjs\.call_function/);
assert.match(runtimeSource, /__jsbradgeNativeDispatch/);
assert.match(runtimeSource, /dispatchResult/);
assert.match(runtimeSource, /durationMs/);
assert.match(runtimeSource, /lastError/);
assert.match(quickjsHeader, /call_function/);
assert.match(quickjsSource, /JS_Call/);
assert.match(quickjsSource, /JS_ParseJSON|JS_JSONStringify/);

console.log("Native editor runtime dispatch contract regression passed.");
