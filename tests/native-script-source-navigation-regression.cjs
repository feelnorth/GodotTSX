#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const scriptHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script.h"), "utf8");
const scriptSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script.cpp"), "utf8");

assert.match(scriptHeader, /get_source_member_lines/);
assert.match(scriptSource, /collect_source_member_lines/);
assert.match(scriptSource, /source_member_lines/);
assert.match(scriptSource, /_get_script_method_list/);
assert.match(scriptSource, /_get_members/);
assert.match(scriptSource, /_get_member_line/);
assert.match(scriptSource, /line_contains_ts_method\(line, "start"\)/);
assert.match(scriptSource, /line_contains_ts_method\(line, "update"\)/);
assert.match(scriptSource, /line_contains_ts_method\(line, "physicsUpdate"\)/);
assert.match(scriptSource, /line_contains_ts_method\(line, "input"\)/);
assert.match(scriptSource, /line_contains_ts_method\(line, "dispose"\)/);
assert.match(scriptSource, /result\["name"\]/);
assert.match(scriptSource, /members\.push_back/);
assert.match(scriptSource, /return int32_t\(int64_t\(source_member_lines\.get\(member, -1\)\)\)/);
assert.doesNotMatch(scriptSource, /int32_t GodotTSXScript::_get_member_line\(const StringName &\) const \{ return -1; \}/);
assert.doesNotMatch(scriptSource, /TypedArray<Dictionary> GodotTSXScript::_get_script_method_list\(\) const \{ return \{\}; \}/);
assert.doesNotMatch(scriptSource, /TypedArray<StringName> GodotTSXScript::_get_members\(\) const \{ return \{\}; \}/);

console.log("Native script source navigation regression passed.");
