#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const addonDir = path.join(root, "godot-js-bridge-demo/addons/jsbradge_editor");
const pluginCfgPath = path.join(addonDir, "plugin.cfg");
const pluginPath = path.join(addonDir, "plugin.gd");
const panelPath = path.join(addonDir, "jsbradge_debugger_panel.gd");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.ok(fs.existsSync(pluginCfgPath), "plugin.cfg is required.");
assert.ok(fs.existsSync(pluginPath), "plugin.gd is required.");
assert.ok(fs.existsSync(panelPath), "jsbradge_debugger_panel.gd is required.");

const pluginCfg = fs.readFileSync(pluginCfgPath, "utf8");
const plugin = fs.readFileSync(pluginPath, "utf8");
const panel = fs.readFileSync(panelPath, "utf8");
const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo/export_presets.cfg"), "utf8");

assert.match(pluginCfg, /name="JsBradge TS Debugger"/);
assert.match(pluginCfg, /script="plugin\.gd"/);
assert.match(plugin, /extends EditorPlugin/);
assert.match(plugin, /add_control_to_bottom_panel/);
assert.match(plugin, /remove_control_from_bottom_panel/);
assert.match(plugin, /set_editor_plugin/);
assert.match(panel, /源码行调试/);
assert.match(panel, /get_debug_protocol_snapshot/);
assert.match(panel, /set_debug_breakpoint/);
assert.match(panel, /sourceMemberLines/);
assert.match(panel, /_on_apply_source_line_pressed/);
assert.match(panel, /_apply_selected_source_line_to_breakpoint/);
assert.match(panel, /_debug_method_for_event/);
assert.match(panel, /_render_source_member_lines/);
assert.match(panel, /set_editor_plugin/);
assert.match(panel, /_on_open_source_pressed/);
assert.match(panel, /_open_selected_script_source/);
assert.match(panel, /_build_selected_source_request/);
assert.match(panel, /_last_open_source_request/);
assert.match(panel, /_build_debug_config_snapshot/);
assert.match(panel, /jsbradge-debug-config-v1/);
assert.match(panel, /_apply_debug_config_snapshot/);
assert.match(panel, /_on_apply_debug_config_pressed/);
assert.match(panel, /_save_debug_config_profile/);
assert.match(panel, /_load_debug_config_profile/);
assert.match(panel, /_list_debug_config_profiles/);
assert.match(panel, /_delete_debug_config_profile/);
assert.match(panel, /jsbradge-debug-profile-store-v1/);
assert.match(panel, /edit_resource/);
assert.match(panel, /get_script_editor/);
assert.match(panel, /pause_debugger/);
assert.match(panel, /resume_debugger/);
assert.match(panel, /step_debugger/);
assert.match(panel, /inspect_debug_variables/);
assert.match(panel, /recentConsoleEntries/);
assert.match(panel, /recentDiagnostics/);
assert.match(panel, /recentDebugHits/);
assert.match(panel, /TabContainer/);
assert.match(panel, /ItemList/);
assert.match(panel, /clear_debug_breakpoint/);
assert.match(panel, /clear_debug_breakpoints/);
assert.match(panel, /scriptRecords/);
assert.match(panel, /runtimeHealth/);
assert.match(panel, /_find_runtime/);
assert.match(panel, /_render_snapshot/);
assert.match(panel, /_populate_snapshot/);
assert.match(panel, /_render_console_entries/);
assert.match(panel, /_render_diagnostics/);
assert.match(panel, /_render_debug_hits/);
assert.match(panel, /_inspect_selected_script/);
assert.match(exportPresets, /addons\/jsbradge_editor\/\*\*/);
assert.match(packageJson.scripts["test:godot-ts-commercial-dev-workflow"], /test:godot-ts-debugger-editor-panel/);

console.log("Godot editor debugger panel regression passed.");
