#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");

assert.match(quickjsHeader, /run_gc/);
assert.match(quickjsHeader, /get_runtime_stats/);
assert.match(quickjsSource, /JS_RunGC/);
assert.match(runtimeHeader, /get_runtime_health/);
assert.match(runtimeSource, /dispatchCount/);
assert.match(runtimeSource, /failedDispatchCount/);
assert.match(runtimeSource, /lastReloadUnixMs/);
assert.match(runtimeSource, /bundle_manifest_missing/);
assert.match(runtimeSource, /bundle_entry_missing/);

console.log("Native runtime hardening regression passed.");
