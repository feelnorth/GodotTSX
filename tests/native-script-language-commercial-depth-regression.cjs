#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const languageHeader = read("native/jsbradge_runtime/godot/jsbradge_script_language.h");
const languageSource = read("native/jsbradge_runtime/godot/jsbradge_script_language.cpp");

assert.equal(
  packageJson.scripts["test:native-script-language-commercial-depth"],
  "node tests/native-script-language-commercial-depth-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-commercial-dev-workflow"],
  /npm run test:native-script-language-commercial-depth/,
);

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
  assert.match(languageHeader, new RegExp(`\\b${field}\\b`), `JsBradgeScriptLanguage must keep ${field} state.`);
}

for (const forbidden of [
  /void JsBradgeScriptLanguage::_reload_all_scripts\(\) \{\}/,
  /void JsBradgeScriptLanguage::_reload_scripts\(const Array &, bool\) \{\}/,
  /void JsBradgeScriptLanguage::_reload_tool_script\(const Ref<Script> &, bool\) \{\}/,
  /TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_functions\(\) const \{ return \{\}; \}/,
  /Dictionary JsBradgeScriptLanguage::_get_public_constants\(\) const \{ return \{\}; \}/,
  /void JsBradgeScriptLanguage::_profiling_start\(\) \{\}/,
  /void JsBradgeScriptLanguage::_profiling_stop\(\) \{\}/,
  /void JsBradgeScriptLanguage::_profiling_set_save_native_calls\(bool\) \{\}/,
  /int32_t JsBradgeScriptLanguage::_profiling_get_accumulated_data\([^)]*\) \{\s*return 0;\s*\}/s,
  /int32_t JsBradgeScriptLanguage::_profiling_get_frame_data\([^)]*\) \{\s*return 0;\s*\}/s,
  /void JsBradgeScriptLanguage::_frame\(\) \{\}/,
  /bool JsBradgeScriptLanguage::_handles_global_class_type\(const String &\) const \{ return false; \}/,
  /Dictionary JsBradgeScriptLanguage::_get_global_class_name\(const String &\) const \{ return \{\}; \}/,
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
  "JSBRADGE_SCRIPT_LANGUAGE_VERSION",
  "JSBRADGE_SCRIPT_LANGUAGE_NAME",
  "JSBRADGE_SCRIPT_LANGUAGE_EXTENSION",
  "JSBRADGE_SCRIPT_LANGUAGE_SUPPORTS_TS",
  "JSBRADGE_SCRIPT_LANGUAGE_SUPPORTS_JS",
]) {
  assert.match(languageSource, new RegExp(`constants\\["${constantName}"\\]`));
}

assert.match(languageSource, /global_constants\[name\]\s*=\s*value/);
assert.match(languageSource, /named_global_constants\[name\]\s*=\s*value/);
assert.match(languageSource, /named_global_constants\.erase\(name\)/);
assert.match(languageSource, /profiling_enabled\s*=\s*true/);
assert.match(languageSource, /profiling_enabled\s*=\s*false/);
assert.match(languageSource, /profiling_save_native_calls\s*=\s*enable/);
assert.match(languageSource, /profiling_frame_count\s*\+=\s*1/);
assert.match(languageSource, /ScriptLanguageExtensionProfilingInfo/);
assert.match(languageSource, /_handles_global_class_type\(const String &type\) const/);
assert.match(languageSource, /type\s*==\s*"JsBradgeScript"/);
assert.match(languageSource, /type\s*==\s*"JsBradgeTS"/);
assert.match(languageSource, /result\["name"\]\s*=\s*"JsBradgeScript"/);
assert.match(languageSource, /result\["base_type"\]\s*=\s*"Node"/);
assert.match(languageSource, /result\["language"\]\s*=\s*"JsBradgeTS"/);
assert.match(languageSource, /result\["path"\]\s*=\s*path/);

console.log("Native ScriptLanguage commercial depth regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
