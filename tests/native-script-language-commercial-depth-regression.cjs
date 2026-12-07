#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const languageHeader = read("native/godottsx_runtime/godot/godottsx_script_language.h");
const languageSource = read("native/godottsx_runtime/godot/godottsx_script_language.cpp");

for (const field of [
  "reload_generation",
  "reload_all_count",
  "reload_script_count",
  "reload_tool_script_count",
  "profiling_enabled",
  "profiling_save_native_calls",
  "profiling_frame_count",
  "global_constants",
  "named_global_constants",
]) {
  assert.match(languageHeader, new RegExp(`\\b${field}\\b`), `GodotTSXScriptLanguage must keep ${field} state.`);
}

for (const forbidden of [
  /void GodotTSXScriptLanguage::_reload_all_scripts\(\) \{\}/,
  /void GodotTSXScriptLanguage::_reload_scripts\(const Array &, bool\) \{\}/,
  /void GodotTSXScriptLanguage::_reload_tool_script\(const Ref<Script> &, bool\) \{\}/,
  /TypedArray<Dictionary> GodotTSXScriptLanguage::_get_public_functions\(\) const \{ return \{\}; \}/,
  /Dictionary GodotTSXScriptLanguage::_get_public_constants\(\) const \{ return \{\}; \}/,
  /void GodotTSXScriptLanguage::_profiling_start\(\) \{\}/,
  /void GodotTSXScriptLanguage::_profiling_stop\(\) \{\}/,
  /void GodotTSXScriptLanguage::_profiling_set_save_native_calls\(bool\) \{\}/,
  /int32_t GodotTSXScriptLanguage::_profiling_get_accumulated_data\([^)]*\) \{\s*return 0;\s*\}/s,
  /int32_t GodotTSXScriptLanguage::_profiling_get_frame_data\([^)]*\) \{\s*return 0;\s*\}/s,
  /void GodotTSXScriptLanguage::_frame\(\) \{\}/,
  /bool GodotTSXScriptLanguage::_handles_global_class_type\(const String &\) const \{ return false; \}/,
  /Dictionary GodotTSXScriptLanguage::_get_global_class_name\(const String &\) const \{ return \{\}; \}/,
]) {
  assert.doesNotMatch(languageSource, forbidden);
}

assert.match(languageSource, /reload_generation\s*\+=\s*1/);
assert.match(languageSource, /reload_all_count\s*\+=\s*1/);
assert.match(languageSource, /reload_script_count\s*\+=\s*int64_t\(scripts\.size\(\)\)/);
assert.match(languageSource, /reload_tool_script_count\s*\+=\s*1/);
assert.match(languageSource, /script->reload\(soft_reload\)/);

for (const publicFunction of [
  "make_editor_template",
  "update_debug_snapshot",
  "clear_debug_snapshot",
  "get_reload_generation",
  "get_script_language_status",
]) {
  assert.match(
    languageSource,
    new RegExp(`(name"\\]\\s*=\\s*"${publicFunction}"|make_public_function\\("${publicFunction}")`),
  );
}

for (const constantName of [
  "GODOTTSX_SCRIPT_LANGUAGE_VERSION",
  "GODOTTSX_SCRIPT_LANGUAGE_NAME",
  "GODOTTSX_SCRIPT_LANGUAGE_EXTENSION",
  "GODOTTSX_SCRIPT_LANGUAGE_SUPPORTS_TS",
  "GODOTTSX_SCRIPT_LANGUAGE_SUPPORTS_JS",
]) {
  assert.match(languageSource, new RegExp(`append_constant\\("${constantName}"`));
}

assert.match(languageSource, /entry\["name"\]\s*=\s*name/);
assert.match(languageSource, /entry\["value"\]\s*=\s*value/);
assert.match(languageSource, /constants\[constant_index\+\+\]\s*=\s*entry/);

assert.match(languageSource, /global_constants\[name\]\s*=\s*value/);
assert.match(languageSource, /named_global_constants\[name\]\s*=\s*value/);
assert.match(languageSource, /named_global_constants\.erase\(name\)/);
assert.match(languageSource, /profiling_enabled\s*=\s*true/);
assert.match(languageSource, /profiling_enabled\s*=\s*false/);
assert.match(languageSource, /profiling_save_native_calls\s*=\s*enable/);
assert.match(languageSource, /profiling_frame_count\s*\+=\s*1/);
assert.match(languageSource, /ScriptLanguageExtensionProfilingInfo/);
assert.match(languageSource, /_handles_global_class_type\(const String &type\) const/);
assert.match(languageSource, /type\s*==\s*"GodotTSXScript"/);
assert.match(languageSource, /type\s*==\s*"GodotTSX"/);
assert.match(languageSource, /result\["name"\]\s*=\s*"GodotTSXScript"/);
assert.match(languageSource, /result\["base_type"\]\s*=\s*"Node"/);
assert.match(languageSource, /result\["language"\]\s*=\s*"GodotTSX"/);
assert.match(languageSource, /result\["path"\]\s*=\s*path/);

console.log("Native ScriptLanguage commercial depth regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
