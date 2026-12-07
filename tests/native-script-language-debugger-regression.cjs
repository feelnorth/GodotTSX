#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const languageHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_language.h"), "utf8");
const languageSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_language.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
const registerTypesSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/register_types.cpp"), "utf8");

assert.match(languageHeader, /update_debug_snapshot/);
assert.match(languageHeader, /clear_debug_snapshot/);
assert.match(languageHeader, /current_debug_snapshot/);
assert.match(languageHeader, /get_debug_frame/);
assert.match(languageHeader, /get_debug_variables/);

assert.match(languageSource, /String GodotTSXScriptLanguage::_debug_get_error\(\) const/);
assert.match(languageSource, /int32_t GodotTSXScriptLanguage::_debug_get_stack_level_count\(\) const/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_stack_level_line/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_stack_level_function/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_stack_level_source/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_stack_level_locals/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_stack_level_members/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_globals/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_parse_stack_level_expression/);
assert.match(languageSource, /GodotTSXScriptLanguage::_debug_get_current_stack_info/);
assert.match(languageSource, /current_debug_snapshot\.get\("stackFrames"/);
assert.match(languageSource, /current_debug_snapshot\.get\("variables"/);
assert.match(languageSource, /normalize_godot_stack_frame/);
assert.match(languageSource, /frame\["file"\]/);
assert.match(languageSource, /frame\["function"\]/);
assert.doesNotMatch(languageSource, /String GodotTSXScriptLanguage::_debug_get_error\(\) const \{ return ""; \}/);
assert.doesNotMatch(languageSource, /int32_t GodotTSXScriptLanguage::_debug_get_stack_level_count\(\) const \{ return 0; \}/);
assert.doesNotMatch(languageSource, /TypedArray<Dictionary> GodotTSXScriptLanguage::_debug_get_current_stack_info\(\) \{ return \{\}; \}/);

assert.match(runtimeHeader, /publish_debug_snapshot/);
assert.match(runtimeHeader, /make_debug_snapshot_from_pause/);
assert.match(runtimeHeader, /make_debug_snapshot_from_diagnostic/);
assert.match(runtimeHeader, /ScriptLanguageDebugSnapshotProvider/);
assert.match(runtimeHeader, /ScriptLanguageDebugSnapshotUpdater/);
assert.match(runtimeHeader, /ScriptLanguageDebugSnapshotClearer/);
assert.match(runtimeHeader, /set_script_language_debug_bridge/);
assert.match(runtimeSource, /publish_debug_snapshot\(make_debug_snapshot_from_pause/);
assert.match(runtimeSource, /publish_debug_snapshot\(make_debug_snapshot_from_diagnostic/);
assert.match(runtimeSource, /script_language_debug_snapshot_updater\(snapshot\)/);
assert.match(runtimeSource, /script_language_debug_snapshot_clearer\(\)/);
assert.match(registerTypesSource, /#include "godottsx_script_language\.h"/);
assert.match(registerTypesSource, /get_script_language_debug_snapshot_bridge/);
assert.match(registerTypesSource, /update_script_language_debug_snapshot_bridge/);
assert.match(registerTypesSource, /clear_script_language_debug_snapshot_bridge/);
assert.match(registerTypesSource, /GodotTSXScriptLanguage::get_singleton/);
assert.match(registerTypesSource, /language->update_debug_snapshot/);
assert.match(registerTypesSource, /language->clear_debug_snapshot/);
assert.match(registerTypesSource, /GodotTSXRuntime::set_script_language_debug_bridge/);
assert.match(runtimeSource, /snapshot\["protocolVersion"\]\s*=\s*"godottsx-debug-v1"/);
assert.match(runtimeSource, /snapshot\["stackFrames"\]/);
assert.match(runtimeSource, /snapshot\["variables"\]/);
assert.match(runtimeSource, /debug_pause_reason\["variables"\]/);
assert.match(runtimeSource, /frame\["file"\]/);
assert.match(runtimeSource, /frame\["function"\]/);

console.log("Native ScriptLanguage debugger bridge regression passed.");
