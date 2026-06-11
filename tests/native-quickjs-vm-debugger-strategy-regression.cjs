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
  packageJson.scripts["test:native-quickjs-vm-debugger-strategy"],
  "node tests/native-quickjs-vm-debugger-strategy-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-debugger-boundary-controls"],
  /test:native-quickjs-vm-debugger-strategy/,
);

assert.match(quickjsHeader, /set_debug_hook_breakpoint\(const Dictionary &breakpoint\)/);
assert.match(quickjsHeader, /clear_debug_hook_breakpoint\(const Dictionary &breakpoint\)/);
assert.match(quickjsHeader, /clear_debug_hook_breakpoints\(\)/);
assert.match(quickjsHeader, /step_debug_hook\(\)/);
assert.match(quickjsHeader, /step_debug_hook_source_line\(const Dictionary &origin\)/);
assert.match(quickjsHeader, /reset_debug_hook_turn_state\(\)/);
assert.match(quickjsHeader, /resolve_source_location_to_generated\(const Dictionary &source_location\) const/);
assert.match(quickjsHeader, /get_last_debug_hook_pause\(\) const/);
assert.match(quickjsHeader, /clear_debug_hook_pause_state\(\)/);
assert.match(quickjsHeader, /debug_hook_breakpoints/);
assert.match(quickjsHeader, /debug_hook_step_mode/);
assert.match(quickjsHeader, /debug_hook_source_line_step_mode/);
assert.match(quickjsHeader, /debug_hook_source_line_step_origin/);
assert.match(quickjsHeader, /last_debug_hook_pause/);
assert.match(quickjsHeader, /should_pause_for_debug_hook_event\(const Dictionary &event\)/);

assert.match(quickjsSource, /debugger_quickjs_vm_breakpoint_pause/);
assert.match(quickjsSource, /debugger_quickjs_vm_step_pause/);
assert.match(quickjsSource, /debugger_quickjs_vm_source_line_step_pause/);
assert.match(quickjsSource, /sourceMapResolved/);
assert.match(quickjsSource, /vmHookBreakpoint/);
assert.match(quickjsSource, /vmHookStep/);
assert.match(quickjsSource, /vmHookSourceLineStep/);
assert.match(quickjsSource, /debug_hook_turn_counted_breakpoints/);
assert.match(quickjsSource, /debug_hook_turn_counted_breakpoints\.has\(key\)/);
assert.match(quickjsSource, /generatedLine/);
assert.match(quickjsSource, /generatedColumn/);
assert.match(quickjsSource, /generatedSourcePath/);
assert.match(quickjsSource, /mappedSourcePath/);
assert.match(quickjsSource, /mappedLine/);
assert.match(quickjsSource, /mappedColumn/);
assert.match(quickjsSource, /apply_source_map\(generated_location\)/);
assert.match(quickjsSource, /localVariables/);
assert.match(quickjsSource, /nativeLocalVariables/);
assert.match(quickjsSource, /nativeLocalsAvailable/);
assert.match(quickjsSource, /nativeLocalsAvailable"\] = true/);
assert.match(quickjsSource, /nativeLocalsCompleteness/);
assert.doesNotMatch(quickjsSource, /quickjs-ng-debug-hook-does-not-expose-frame-locals/);
assert.match(quickjsSource, /find_generated_source_map_mapping/);
assert.match(quickjsHeader, /find_generated_standard_source_map_mapping/);
assert.match(quickjsSource, /find_generated_standard_source_map_mapping\(source_map, source_path, source_line, source_column\)/);
const generatedReverseMappingFunction = quickjsSource.slice(
  quickjsSource.indexOf("Dictionary QuickJsRuntime::find_generated_source_map_mapping"),
  quickjsSource.indexOf("Dictionary QuickJsRuntime::find_generated_standard_source_map_mapping"),
);
assert.ok(
  generatedReverseMappingFunction.indexOf("find_generated_standard_source_map_mapping(source_map, source_path, source_line, source_column)") <
    generatedReverseMappingFunction.indexOf("x_jsbradgeLineMappings"),
  "source-line VM breakpoints must resolve through the standard source map before x_jsbradgeLineMappings fallback",
);
assert.match(quickjsSource, /source_path_matches/);
assert.match(quickjsSource, /hitCondition/);
assert.match(quickjsSource, /return 1;/);

assert.match(runtimeHeader, /step_quickjs_vm_debug_hook\(\)/);
assert.match(runtimeHeader, /step_quickjs_vm_source_line\(\)/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("step_quickjs_vm_debug_hook"/);
assert.match(runtimeSource, /ClassDB::bind_method\(D_METHOD\("step_quickjs_vm_source_line"/);
assert.match(runtimeSource, /runtime_backend\(\)\.set_debug_hook_breakpoint\(normalized\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.resolve_source_location_to_generated\(normalized\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.clear_debug_hook_breakpoint\(normalized\)/);
assert.match(runtimeSource, /vmHookRequired/);
assert.match(runtimeSource, /breakpoint\.get\("vmHookRequired"/);
assert.match(runtimeSource, /runtime_backend\(\)\.clear_debug_hook_breakpoints\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.step_debug_hook\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.step_debug_hook_source_line\(debug_pause_reason\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.reset_debug_hook_turn_state\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.get_last_debug_hook_pause\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.get_last_error\(\)/);
assert.match(runtimeSource, /callStackCompleteness/);
assert.match(runtimeSource, /quickjs-exception-stack/);
assert.match(runtimeSource, /runtime_backend\(\)\.clear_debug_hook_pause_state\(\)/);
assert.doesNotMatch(runtimeSource, /quickjs\.(set_debug_hook_breakpoint|resolve_source_location_to_generated|clear_debug_hook_breakpoint|clear_debug_hook_breakpoints|step_debug_hook|step_debug_hook_source_line|reset_debug_hook_turn_state|get_last_debug_hook_pause|get_last_error|clear_debug_hook_pause_state)/);
assert.match(runtimeSource, /debugger_quickjs_vm_pause/);
assert.match(runtimeSource, /quickjsVmDebugHook/);
assert.match(runtimeSource, /vmHookRequired/);

console.log("Native QuickJS VM debugger strategy regression passed.");
