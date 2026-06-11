#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");

assert.equal(
  packageJson.scripts["test:native-quickjs-vm-debug-hook-bridge"],
  "node tests/native-quickjs-vm-debug-hook-bridge-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-debugger-boundary-controls"],
  /test:native-quickjs-vm-debug-hook-bridge/,
);

assert.match(quickjsHeader, /enable_debug_hook\(\)/);
assert.match(quickjsHeader, /disable_debug_hook\(\)/);
assert.match(quickjsHeader, /drain_debug_hook_events\(\)/);
assert.match(quickjsHeader, /handle_debug_hook\(JSContext \*ctx, const JSDebugHookInfo \*info, void \*opaque\)/);
assert.match(quickjsHeader, /debug_hook_enabled/);
assert.match(quickjsHeader, /debug_hook_events/);
assert.match(quickjsHeader, /debug_hook_event_count/);

assert.match(quickjsSource, /JS_SetDebugHook\(runtime,\s*&QuickJsRuntime::handle_debug_hook,\s*this\)/);
assert.match(quickjsSource, /JS_SetDebugHook\(runtime,\s*nullptr,\s*nullptr\)/);
assert.match(quickjsSource, /quickjsVmDebugHook/);
assert.match(quickjsSource, /"filename"/);
assert.match(quickjsSource, /"line"/);
assert.match(quickjsSource, /"column"/);
assert.match(quickjsSource, /"opcode"/);
assert.match(quickjsSource, /"pc"/);

assert.match(runtimeHeader, /enable_quickjs_vm_debug_hook/);
assert.match(runtimeHeader, /disable_quickjs_vm_debug_hook/);
assert.match(runtimeHeader, /drain_quickjs_vm_debug_hook_events/);

assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("enable_quickjs_vm_debug_hook"/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("drain_quickjs_vm_debug_hook_events"/);
assert.match(runtimeSource, /runtime_backend\(\)\.enable_debug_hook\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.disable_debug_hook\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.drain_debug_hook_events\(\)/);
assert.doesNotMatch(runtimeSource, /quickjs\.enable_debug_hook\(\)/);
assert.doesNotMatch(runtimeSource, /quickjs\.disable_debug_hook\(\)/);
assert.doesNotMatch(runtimeSource, /quickjs\.drain_debug_hook_events\(\)/);
assert.match(runtimeSource, /snapshot\["quickjsVmDebugHook"\]/);
assert.match(runtimeSource, /enableQuickJsVmDebugHook/);

console.log("Native QuickJS VM debug hook bridge regression passed.");
