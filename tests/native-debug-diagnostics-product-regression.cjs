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

assert.match(quickjsHeader, /normalize_exception/);
assert.match(quickjsHeader, /parse_stack_frames/);
assert.match(quickjsSource, /JS_GetPropertyStr\(context, exception, "stack"\)/);
assert.match(quickjsSource, /stackFrames/);
assert.match(quickjsSource, /sourcePath/);
assert.match(quickjsSource, /line/);
assert.match(quickjsSource, /column/);
assert.match(runtimeHeader, /record_runtime_diagnostic/);
assert.match(runtimeHeader, /get_recent_diagnostics/);
assert.match(runtimeSource, /diagnosticSchemaVersion/);
assert.match(runtimeSource, /jsbradge-diagnostic-v1/);
assert.match(runtimeSource, /sourceMapIdentity/);
assert.doesNotMatch(runtimeSource, /native_runtime_scaffold/);

console.log("Native debug diagnostics product regression passed.");
