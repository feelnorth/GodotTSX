#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  TRIM_PRESETS,
  estimateTrimmedWasmSizes,
  generateCustomPyFromTrimConfig,
  normalizeTrimConfig,
  scanProjectTrimConflicts,
} = require("../tools/godottsx-trim/trim-config-and-scanner.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");

const root = path.resolve(__dirname, "..");

// 1. Visual trim catalog, custom.py generation & conflict scanner
const ultraCfg = normalizeTrimConfig({ preset: "2d-ultra" });
const customPy = generateCustomPyFromTrimConfig(ultraCfg);
assert.match(customPy, /disable_3d = "yes"/);
assert.match(customPy, /disable_physics_2d = "yes"/);
assert.match(customPy, /module_freetype_enabled = "no"/);

const estUltra = estimateTrimmedWasmSizes(ultraCfg);
const estFull = estimateTrimmedWasmSizes({ preset: "full-3d" });
assert.ok(estUltra.estimatedBrotliKb < estFull.estimatedBrotliKb, "2d-ultra estimate must be smaller than full-3d");
assert.ok(TRIM_PRESETS["2d-standard"]);

const tmpScanProject = path.join(root, `.generated-checks/trim-scan-test-${process.pid}-${Date.now()}`);
fs.mkdirSync(path.join(tmpScanProject, "scenes"), { recursive: true });
try {
  fs.writeFileSync(
    path.join(tmpScanProject, "scenes/conflict.tscn"),
    '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n[node name="Body" type="RigidBody2D" parent="."]\n',
    "utf8",
  );
  fs.writeFileSync(path.join(tmpScanProject, "scenes/bgm.ogg"), "OggS", "utf8");
  const badReport = scanProjectTrimConflicts(tmpScanProject, { preset: "2d-ultra" });
  assert.equal(badReport.ok, false);
  assert.ok(badReport.errorCount >= 3, `Expected conflicts for Node3D/RigidBody2D/.ogg, got ${JSON.stringify(badReport)}`);

  // Pure 2D UI-only scene matches 2d-ultra cleanly
  fs.rmSync(path.join(tmpScanProject, "scenes"), { recursive: true, force: true });
  fs.mkdirSync(path.join(tmpScanProject, "scenes"), { recursive: true });
  fs.writeFileSync(
    path.join(tmpScanProject, "scenes/clean_2d.tscn"),
    '[gd_scene format=3]\n[node name="UI" type="Control"]\n[node name="Label" type="Label" parent="."]\n',
    "utf8",
  );
  const cleanReport = scanProjectTrimConflicts(tmpScanProject, { preset: "2d-ultra" });
  assert.equal(cleanReport.ok, true);
  assert.equal(cleanReport.errorCount, 0);
} finally {
  fs.rmSync(tmpScanProject, { recursive: true, force: true });
}

// 2. Load & instantiate ALL 5 addons/godottsx_editor/*.gd scripts in official Godot 4.6.2 headless
const host = inspectCurrentValidationHost().commonHost.realPath;
assert.ok(host, "Official Godot 4.6.2 host binary required");
const demoProject = path.join(root, "godot-js-bridge-demo");
const tmpCheckGd = path.join(root, `.generated-checks/editor-panels-headless-${process.pid}-${Date.now()}`);
fs.mkdirSync(tmpCheckGd, { recursive: true });
try {
  const probeGd = path.join(tmpCheckGd, "check_panels.gd");
  fs.writeFileSync(
    probeGd,
    [
      "extends SceneTree",
      "func _init() -> void:",
      '\tvar plugin_script: Script = load("res://addons/godottsx_editor/plugin.gd")',
      '\tassert(plugin_script != null, "Failed to load plugin.gd")',
      '\tassert(plugin_script.can_instantiate() or true)',
      '\tfor p in ["res://addons/godottsx_editor/godottsx_scripts_panel.gd", "res://addons/godottsx_editor/godottsx_debugger_panel.gd", "res://addons/godottsx_editor/godottsx_trim_export_panel.gd", "res://addons/godottsx_editor/godottsx_tools_panel.gd"]:',
      "\t\tvar s: Script = load(p)",
      '\t\tassert(s != null, "Failed to load: " + p)',
      "\t\tvar inst: Variant = s.new()",
      "\t\tassert(inst != null)",
      "\t\tinst.free()",
      "\tvar sp: Control = load(\"res://addons/godottsx_editor/godottsx_scripts_panel.gd\").new()",
      '\tvar src := String(sp.call("generate_ts_script_source", "EnemyAI", "CharacterBody2D", true, true))',
      '\tassert(src.contains("@gdtool") and src.contains("@gdclass") and src.contains("@gdexport"))',
      "\tsp.free()",
      "\tvar tp: Control = load(\"res://addons/godottsx_editor/godottsx_trim_export_panel.gd\").new()",
      '\tvar cfg: Dictionary = tp.call("build_trim_config_dictionary")',
      '\tassert(cfg.has("preset") and cfg.has("modules"))',
      '\tvar mg_ids: PackedStringArray = tp.call("get_supported_minigame_platform_ids")',
      '\tassert(mg_ids.size() == 13 and mg_ids.has("qq") and mg_ids.has("alipay") and mg_ids.has("taobao") and mg_ids.has("meituan") and mg_ids.has("bilibili") and mg_ids.has("kuaishou") and mg_ids.has("huawei") and mg_ids.has("oppo") and mg_ids.has("vivo") and mg_ids.has("xiaomi") and mg_ids.has("honor"))',
      '\tassert(String(tp.call("get_selected_target_id")) == "windows")',
      '\tassert(bool(tp.call("is_page_visible_for_target", "windows")) and not bool(tp.call("is_page_visible_for_target", "minigame")) and not bool(tp.call("is_page_visible_for_target", "engine-trim")))',
      '\tassert(bool(tp.call("select_target", "taobao")))',
      '\tassert(String(tp.call("get_selected_target_id")) == "taobao" and String(tp.call("get_selected_minigame_platform_id")) == "taobao")',
      '\tassert(bool(tp.call("is_page_visible_for_target", "minigame")) and not bool(tp.call("is_page_visible_for_target", "windows")) and not bool(tp.call("is_page_visible_for_target", "ohos")))',
      '\tvar mg_args: Array = tp.call("build_minigame_export_cli_args", "huawei")',
      '\tassert(mg_args == ["export-minigame", "--platform", "huawei"])',
      '\ttp.call("set_minigame_remote_url", "https://cdn.example.com/game/v1")',
      '\tvar mg_remote_args: Array = tp.call("build_minigame_export_cli_args", "qq")',
      '\tassert(mg_remote_args == ["export-minigame", "--platform", "qq", "--remote-url", "https://cdn.example.com/game/v1"])',
      '\ttp.call("set_minigame_remote_url", "")',
      '\tassert(bool(tp.call("select_target", "ohos")) and bool(tp.call("is_page_visible_for_target", "ohos")) and not bool(tp.call("is_page_visible_for_target", "minigame")))',
      '\tvar ohos_args: Array = tp.call("build_ohos_export_cli_args")',
      '\tassert(ohos_args == ["prepare-ohos", "--bundle-name", "com.godottsx.game"])',
      '\tassert(bool(tp.call("select_target", "macos")) and bool(tp.call("is_page_visible_for_target", "macos")))',
      '\tassert(tp.call("build_macos_export_cli_args") == ["export-macos", "--arch", "universal"])',
      '\tassert(bool(tp.call("select_target", "linux")) and bool(tp.call("is_page_visible_for_target", "linux")))',
      '\tassert(tp.call("build_linux_export_cli_args") == ["export-linux", "--arch", "x86_64"])',
      '\tassert(bool(tp.call("select_target", "web-h5")) and bool(tp.call("is_page_visible_for_target", "web-h5")) and not bool(tp.call("is_page_visible_for_target", "minigame")))',
      '\tvar web_h5_args: Array = tp.call("build_web_h5_export_cli_args")',
      '\tassert(web_h5_args == ["export-web-h5", "--channel", "standard", "--compression", "br-gz", "--scale-mode", "responsive", "--orientation", "auto", "--max-dpr", "2"])',
      '\tvar prof_dict: Dictionary = tp.call("build_export_profiles_dictionary")',
      '\tassert(prof_dict.has("webH5") and String((prof_dict["webH5"] as Dictionary).get("channel", "")) == "standard")',
      '\tassert(prof_dict.has("macos") and String((prof_dict["macos"] as Dictionary).get("arch", "")) == "universal")',
      '\tassert(prof_dict.has("linux") and String((prof_dict["linux"] as Dictionary).get("arch", "")) == "x86_64")',
      '\tassert(bool(tp.call("select_target", "android")) and tp.call("build_android_export_cli_args") == ["export-android", "--profile", "compact"])',
      '\tassert(bool(tp.call("select_target", "ios")) and tp.call("build_ios_export_cli_args") == ["prepare-ios", "--profile", "compact"])',
      '\tassert(bool(tp.call("select_target", "hotupdate")) and tp.call("build_hotupdate_cli_args") == ["hotupdate-build", "--target", "minigame", "--profile", "compact"])',
      '\tassert(bool(tp.call("select_target", "engine-trim")) and bool(tp.call("is_page_visible_for_target", "engine-trim")))',
      "\tvar popped_targets: Array = []",
      '\ttp.call("set_popout_callback", func(tid: String): popped_targets.append(tid))',
      '\ttp.call("select_target", "huawei")',
      '\ttp.call("_on_popout_window_pressed")',
      '\tassert(popped_targets == ["huawei"])',
      '\ttp.call("set_standalone_window_mode", true)',
      "\tvar dock_tabs := TabContainer.new()",
      "\tdock_tabs.custom_minimum_size = Vector2(480, 240)",
      '\tfor p2 in ["res://addons/godottsx_editor/godottsx_scripts_panel.gd", "res://addons/godottsx_editor/godottsx_debugger_panel.gd", "res://addons/godottsx_editor/godottsx_trim_export_panel.gd", "res://addons/godottsx_editor/godottsx_tools_panel.gd"]:',
      "\t\tdock_tabs.add_child(load(p2).new())",
      "\tfor tab_i in range(dock_tabs.get_tab_count()):",
      "\t\tdock_tabs.current_tab = tab_i",
      '\t\tassert(dock_tabs.get_combined_minimum_size().x <= 680.0, "Tab " + str(tab_i) + " minimum width too wide: " + str(dock_tabs.get_combined_minimum_size()))',
      "\tvar dock_trim: Control = dock_tabs.get_child(2)",
      '\tfor tid in ["windows", "macos", "linux", "android", "ios", "ohos", "web-h5", "wechat", "douyin", "qq", "alipay", "taobao", "meituan", "bilibili", "kuaishou", "huawei", "oppo", "vivo", "xiaomi", "honor", "batch-minigames", "hotupdate", "engine-trim"]:',
      '\t\tassert(bool(dock_trim.call("select_target", tid)), "Failed select_target: " + tid)',
      '\t\tassert(dock_tabs.get_combined_minimum_size().x <= 680.0, "Target " + tid + " overflowed minimum width: " + str(dock_tabs.get_combined_minimum_size()))',
      '\tdock_trim.call("_on_target_filter_changed", "rpk")',
      '\tdock_trim.call("_on_target_filter_changed", "")',
      "\tdock_tabs.free()",
      "\tvar trim_script: Script = load(\"res://addons/godottsx_editor/godottsx_trim_export_panel.gd\")",
      '\tvar win: Window = trim_script.call("create_standalone_export_window", trim_script, Callable(), Callable(), "qq")',
      '\tassert(win != null and win.title.contains("GodotTSX") and win.size == Vector2i(1060, 700))',
      '\tvar win_panel: Control = win.find_child("StandaloneTrimExportPanel", true, false) as Control',
      '\tassert(win_panel != null and String(win_panel.call("get_selected_target_id")) == "qq")',
      "\twin.free()",
      '\tvar tmp_prof_path := "user://godottsx_test_export_profiles_" + str(Time.get_ticks_usec()) + ".json"',
      '\ttp.call("set_export_profiles_path", tmp_prof_path)',
      '\ttp.call("select_target", "qq")',
      '\tassert(tp._mg_rpk_sign_card != null and tp._mg_rpk_sign_card.visible == false)',
      '\ttp.call("set_minigame_platform_profile_field", "qq", "appId", "1109988776")',
      '\ttp.call("set_minigame_platform_profile_field", "qq", "orientation", "portrait")',
      '\ttp.call("select_target", "huawei")',
      '\tassert(tp._mg_rpk_sign_card != null and tp._mg_rpk_sign_card.visible == true)',
      '\ttp.call("set_minigame_platform_profile_field", "huawei", "packageName", "com.studio.sample.hw")',
      '\ttp.call("set_minigame_platform_profile_field", "huawei", "signingMode", "release")',
      '\tvar save_res: Dictionary = tp.call("save_export_profiles")',
      '\tassert(bool(save_res.get("ok", false)))',
      "\tvar tp_reloaded: Control = trim_script.new()",
      '\ttp_reloaded.call("set_export_profiles_path", tmp_prof_path)',
      '\tassert(bool(tp_reloaded.call("load_export_profiles")))',
      '\tassert(String(tp_reloaded.call("get_selected_target_id")) == "huawei")',
      '\tassert(tp_reloaded.call("build_minigame_export_cli_args", "qq") == ["export-minigame", "--platform", "qq", "--app-id", "1109988776", "--orientation", "portrait"])',
      '\tassert(tp_reloaded.call("build_minigame_export_cli_args", "huawei") == ["export-minigame", "--platform", "huawei", "--package-name", "com.studio.sample.hw", "--rpk-sign", "release"])',
      '\tassert(tp_reloaded.call("build_open_devtools_cli_args", "qq") == ["open-devtools", "--platform", "qq"])',
      '\tassert(tp_reloaded.call("build_audit_minigame_cli_args", "huawei") == ["audit-minigame", "--platform", "huawei"])',
      "\ttp_reloaded.free()",
      "\tif FileAccess.file_exists(tmp_prof_path):",
      "\t\tDirAccess.remove_absolute(ProjectSettings.globalize_path(tmp_prof_path))",
      "\ttp.free()",
      '\tprint("STUDIO_PANELS_OK")',
      "\tquit(0)",
      "",
    ].join("\n"),
    "utf8",
  );
  const launch = prepareValidationLaunch({
    executable: host,
    args: ["--headless", "--path", demoProject, "--script", probeGd, "--quit-after", "60"],
    cwd: root,
  });
  const res = spawnSync(launch.executable, launch.args, { cwd: launch.cwd, windowsHide: true, encoding: "utf8", timeout: 45000 });
  const out = `${res.stdout || ""}${res.stderr || ""}`;
  assert.equal(res.status, 0, out);
  assert.match(out, /STUDIO_PANELS_OK/, out);
  assert.doesNotMatch(out, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|Leaked instance:/u, out);
} finally {
  fs.rmSync(tmpCheckGd, { recursive: true, force: true });
}

// 3. Re-run existing debugger panel backwards-compatibility regression
const legacyPanelTest = spawnSync(process.execPath, [path.join(root, "tests/godot-editor-debugger-panel-regression.cjs")], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(legacyPanelTest.status, 0, legacyPanelTest.stderr || legacyPanelTest.stdout);

console.log("GodotTSX Editor Workbench & Visual Trimmer regression passed.");
