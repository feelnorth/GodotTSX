#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");

assert.match(runtimeHeader, /pause_debugger/);
assert.match(runtimeHeader, /resume_debugger/);
assert.match(runtimeHeader, /step_debugger/);
assert.match(runtimeHeader, /inspect_debug_variables/);
assert.match(runtimeHeader, /evaluate_debug_expression/);
assert.match(runtimeHeader, /recent_debug_hits/);
assert.match(runtimeHeader, /debugger_paused/);
assert.match(runtimeHeader, /debug_step_mode/);
assert.match(runtimeHeader, /debug_pause_reason/);
assert.match(runtimeSource, /__jsbradgeNativeDebugInspect/);
assert.match(runtimeSource, /__jsbradgeNativeDebugEvaluate/);
assert.match(runtimeSource, /sideEffectsAllowed/);
assert.match(runtimeSource, /debug_expression_side_effect_rejected/);
assert.match(runtimeSource, /check_debug_breakpoint_hit/);
assert.match(runtimeSource, /debuggerPaused/);
assert.match(runtimeSource, /pauseReason/);
assert.match(runtimeSource, /stepMode/);
assert.match(runtimeSource, /recentDebugHits/);
assert.match(runtimeSource, /pauseOnHit/);
assert.match(runtimeSource, /debugger_paused_event/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("pause_debugger"/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("inspect_debug_variables"/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("evaluate_debug_expression"/);

console.log("Native debug boundary controls regression passed.");
