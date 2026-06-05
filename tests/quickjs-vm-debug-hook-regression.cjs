#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/third_party/quickjs-ng/quickjs.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c"), "utf8");
const boundary = JSON.parse(fs.readFileSync(path.join(root, "docs/project/commercial-acceptance-boundary.json"), "utf8"));

assert.equal(
  packageJson.scripts["test:quickjs-vm-debug-hook"],
  "node tests/quickjs-vm-debug-hook-regression.cjs",
);

assert.match(quickjsHeader, /typedef struct JSDebugHookInfo/);
assert.match(quickjsHeader, /int64_t\s+pc/);
assert.match(quickjsHeader, /int\s+line_num/);
assert.match(quickjsHeader, /int\s+col_num/);
assert.match(quickjsHeader, /const char \*filename/);
assert.match(quickjsHeader, /typedef struct JSDebugLocalVariableInfo/);
assert.match(quickjsHeader, /const JSDebugLocalVariableInfo \*local_variables/);
assert.match(quickjsHeader, /int\s+local_variable_count/);
assert.match(quickjsHeader, /native_locals_available/);
assert.match(quickjsHeader, /native_locals_completeness/);
assert.match(quickjsHeader, /typedef int JSDebugHook\(JSContext \*ctx, const JSDebugHookInfo \*info, void \*opaque\)/);
assert.match(quickjsHeader, /JS_SetDebugHook\(JSRuntime \*rt, JSDebugHook \*cb, void \*opaque\)/);

assert.match(quickjsSource, /debug_hook/);
assert.match(quickjsSource, /debug_opaque/);
assert.match(quickjsSource, /static int find_line_num\(JSContext \*ctx, JSFunctionBytecode \*b,\s*uint32_t pc_value, int \*col\);/);
assert.match(quickjsSource, /js_call_debug_hook/);
assert.match(quickjsSource, /find_line_num\(ctx,\s*b,\s*pc_offset/);
assert.match(quickjsSource, /build_debug_hook_local_variables/);
assert.match(quickjsSource, /JSStackFrame \*sf = ctx->rt->current_stack_frame/);
assert.match(quickjsSource, /sf->var_buf == NULL/);
assert.match(quickjsSource, /JS_ThrowInternalError\(ctx,\s*"JsBradge QuickJS debug hook pause"/);
assert.match(quickjsSource, /JS_SetDebugHook\(JSRuntime \*rt, JSDebugHook \*cb, void \*opaque\)/);

assert.ok(
  !boundary.notClosed.some((entry) => entry.id === "quickjs-vm-step-debugger"),
  "quickjs-vm-step-debugger must not remain in notClosed once native locals snapshots are exposed.",
);
const debuggerEvidence = boundary.closedEvidence.quickjsVmStepDebugger;
assert.ok(debuggerEvidence, "quickjs-vm-step-debugger closed evidence is required.");
assert.equal(debuggerEvidence.status, "closed-current-platform-baseline");
assert.equal(debuggerEvidence.gate, "test:godot-ts-debugger-boundary-controls");
assert.equal(debuggerEvidence.localVariablesProtocol, "quickjsVmDebugHook.localVariables");
assert.equal(debuggerEvidence.nativeLocalsAvailable, true);
assert.equal(debuggerEvidence.nativeLocalsCompleteness, "args-and-locals-readonly-snapshot");

console.log("QuickJS VM debug hook regression passed.");
