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
assert.match(quickjsHeader, /typedef int JSDebugHook\(JSContext \*ctx, const JSDebugHookInfo \*info, void \*opaque\)/);
assert.match(quickjsHeader, /JS_SetDebugHook\(JSRuntime \*rt, JSDebugHook \*cb, void \*opaque\)/);

assert.match(quickjsSource, /debug_hook/);
assert.match(quickjsSource, /debug_opaque/);
assert.match(quickjsSource, /static int find_line_num\(JSContext \*ctx, JSFunctionBytecode \*b,\s*uint32_t pc_value, int \*col\);/);
assert.match(quickjsSource, /js_call_debug_hook/);
assert.match(quickjsSource, /find_line_num\(ctx,\s*b,\s*pc_offset/);
assert.match(quickjsSource, /JS_ThrowInternalError\(ctx,\s*"JsBradge QuickJS debug hook pause"/);
assert.match(quickjsSource, /JS_SetDebugHook\(JSRuntime \*rt, JSDebugHook \*cb, void \*opaque\)/);

const pending = boundary.notClosed.find((entry) => entry.id === "quickjs-vm-step-debugger");
assert.ok(pending, "quickjs-vm-step-debugger boundary item is required.");
assert.notEqual(pending.status, "closed");
assert.match(pending.reason, /VM hook/);
assert.match(pending.reason, /VM 单步暂停基础/);
assert.match(pending.reason, /VM 源码行 step 基础/);
assert.match(pending.reason, /source map 回源位置/);
assert.match(pending.reason, /TS 源码行 VM breakpoint 到 generated VM 位置/);
assert.match(pending.reason, /标准 source map 反向解析/);
assert.match(pending.reason, /VM pause 调用栈/);
assert.match(pending.reason, /变量树来源/);
assert.match(pending.reason, /断点策略矩阵/);

console.log("QuickJS VM debug hook regression passed.");
