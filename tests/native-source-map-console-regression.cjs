#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjsHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");

assert.match(quickjsHeader, /inject_console_capture/);
assert.match(quickjsHeader, /drain_console_entries/);
assert.match(quickjsSource, /__godottsxConsoleEntries/);
assert.match(quickjsSource, /console\.log/);
assert.match(quickjsSource, /console\.warn/);
assert.match(quickjsSource, /console\.error/);
assert.match(quickjsSource, /sourceMapIdentity/);
assert.match(quickjsSource, /parse_stack_location/);
assert.match(quickjsSource, /rfind\(":"\)/);
assert.doesNotMatch(
  quickjsSource,
  /frame\["line"\]\s*=\s*int64_t\(0\);\s*frame\["column"\]\s*=\s*int64_t\(0\);/,
  "stack frame parser must not hard-code line/column to zero"
);
assert.match(runtimeHeader, /get_recent_console_entries/);
assert.match(runtimeSource, /recent_console_entries/);
assert.match(runtimeSource, /recentConsoleEntries/);

console.log("Native source map console regression passed.");
