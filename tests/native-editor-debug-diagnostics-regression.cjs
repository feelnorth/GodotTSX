#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");

assert.match(runtimeHeader, /reload_bundle/);
assert.match(runtimeHeader, /recent_diagnostics/);
assert.match(runtimeSource, /sourcePath/);
assert.match(runtimeSource, /line/);
assert.match(runtimeSource, /column/);
assert.match(runtimeSource, /severity/);
assert.match(runtimeSource, /runtime\.backend\.reload/);
assert.match(runtimeSource, /runtime\.dispatch\.exception/);
assert.match(quickjsSource, /stack/);
assert.match(quickjsSource, /JS_GetPropertyStr\(context, exception, "stack"\)/);

console.log("Native editor debug diagnostics regression passed.");
