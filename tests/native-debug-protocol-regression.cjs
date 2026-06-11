#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");

assert.match(runtimeHeader, /set_debug_breakpoint/);
assert.match(runtimeHeader, /clear_debug_breakpoint/);
assert.match(runtimeHeader, /clear_debug_breakpoints/);
assert.match(runtimeHeader, /get_debug_protocol_snapshot/);
assert.match(runtimeHeader, /debug_breakpoints/);
assert.match(runtimeSource, /jsbradge-debug-v1/);
assert.match(runtimeSource, /protocolVersion/);
assert.match(runtimeSource, /breakpoints/);
assert.match(runtimeSource, /recentConsoleEntries/);
assert.match(runtimeSource, /recentDiagnostics/);
assert.match(runtimeSource, /runtimeHealth/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("set_debug_breakpoint"/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("get_debug_protocol_snapshot"/);

console.log("Native debug protocol regression passed.");
