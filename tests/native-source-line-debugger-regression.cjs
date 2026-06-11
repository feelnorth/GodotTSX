#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const scriptInstanceSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_instance.cpp"), "utf8");
const headlessValidationPath = path.join(root, "godot-js-bridge-demo/tests/headless_source_line_debugger_validation.gd");
const headlessValidation = fs.readFileSync(headlessValidationPath, "utf8");
const docs = fs.readFileSync(path.join(root, "docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md"), "utf8");
const editorBundleManifest = JSON.parse(fs.readFileSync(path.join(root, "sample-game/editor-commercial-flow/jsbradge.bundle.json"), "utf8"));
const editorEntry = fs.readFileSync(path.join(root, "sample-game/editor-commercial-flow/entry.js"), "utf8");

assert.equal(
  packageJson.scripts["test:native-source-line-debugger"],
  "node tests/native-source-line-debugger-regression.cjs",
);
assert.equal(
  packageJson.scripts["test:godot-source-line-debugger"],
  "node tests/run-godot-source-line-debugger-validation.cjs",
);
assert.match(packageJson.scripts["test:godot-ts-debugger-boundary-controls"], /test:native-source-line-debugger/);
assert.match(packageJson.scripts["test:godot-ts-debugger-boundary-controls"], /test:godot-source-line-debugger/);

assert.match(scriptInstanceSource, /get_source_member_lines/);
assert.match(scriptInstanceSource, /sourceMemberLines/);

assert.match(runtimeHeader, /debug_method_for_event/);
assert.match(runtimeHeader, /is_breakpoint_line_in_method_range/);
assert.match(runtimeHeader, /normalize_debug_hit_condition/);
assert.match(runtimeHeader, /make_debug_probe_state/);
assert.match(runtimeSource, /sourceMemberLines/);
assert.match(runtimeSource, /debug_method_for_event/);
assert.match(runtimeSource, /is_breakpoint_line_in_method_range/);
assert.match(runtimeSource, /__jsbradgeNativeDebugState/);
assert.match(runtimeSource, /__jsbradgeNativeDebugProbe/);
assert.match(runtimeSource, /debugger_source_line_probe_pause/);
assert.match(runtimeSource, /hitCondition/);
assert.match(runtimeSource, /hitCount/);
assert.match(runtimeSource, /normalizedHitCondition/);
assert.match(runtimeSource, /debugger_breakpoint_hit_condition_pending/);
assert.match(runtimeSource, /sourceLineBreakpoint/);
assert.match(runtimeSource, /locals/);
assert.match(runtimeSource, /members/);
assert.match(runtimeSource, /variableTree/);
assert.match(runtimeSource, /callStack/);
assert.match(runtimeSource, /selectedFrameIndex/);
assert.match(runtimeSource, /scopeTree/);
assert.match(runtimeSource, /get_script_language_debug_snapshot/);

assert.ok(fs.existsSync(headlessValidationPath), "Godot source-line debugger validation script is missing.");
assert.match(headlessValidation, /debug_source_line_wrong_method_should_not_pause/);
assert.match(headlessValidation, /debug_source_line_update_should_pause/);
assert.match(headlessValidation, /debug_source_line_probe_inside_update_should_pause/);
assert.match(headlessValidation, /debugger_source_line_probe_pause/);
assert.match(headlessValidation, /debug_source_line_hit_condition_should_wait/);
assert.match(headlessValidation, /debug_source_line_hit_condition_should_pause/);
assert.match(headlessValidation, /hitCondition/);
assert.match(headlessValidation, /hitCount/);
assert.match(headlessValidation, /sourceMemberLines/);
assert.match(headlessValidation, /locals/);
assert.match(headlessValidation, /members/);
assert.match(headlessValidation, /variableTree/);
assert.match(headlessValidation, /callStack/);
assert.match(headlessValidation, /selectedFrameIndex/);
assert.match(headlessValidation, /scopeTree/);
assert.match(headlessValidation, /get_script_language_debug_snapshot/);
assert.match(headlessValidation, /source_line_debugger_validation_passed/);

assert.equal(editorBundleManifest.debugInstrumentation?.schemaVersion, "jsbradge-debug-instrumentation-v1");
assert.equal(editorBundleManifest.debugInstrumentation?.mode, "source-line-probe");
assert.match(editorEntry, /__jsbradgeNativeDebugProbe/);
assert.match(editorEntry, /source-line-probe/);
assert.match(editorEntry, /line:\s*21/);

assert.match(docs, /插桩源码行断点/);
assert.match(docs, /locals\/members\/variableTree/);
assert.match(docs, /hitCondition/);

console.log("Native source-line debugger regression passed.");
