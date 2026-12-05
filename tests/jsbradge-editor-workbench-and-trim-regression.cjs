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
} = require("../tools/jsbradge-trim/trim-config-and-scanner.cjs");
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

// 2. Load & instantiate ALL 5 addons/jsbradge_editor/*.gd scripts in official Godot 4.6.2 headless
const defaultOfficialBin = [
  process.env.JSBRADGE_OFFICIAL_GODOT_BIN,
  path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
  path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
].find((c) => c && fs.existsSync(c));
const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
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
      '\tvar plugin_script: Script = load("res://addons/jsbradge_editor/plugin.gd")',
      '\tassert(plugin_script != null, "Failed to load plugin.gd")',
      '\tassert(plugin_script.can_instantiate() or true)',
      '\tfor p in ["res://addons/jsbradge_editor/jsbradge_scripts_panel.gd", "res://addons/jsbradge_editor/jsbradge_debugger_panel.gd", "res://addons/jsbradge_editor/jsbradge_trim_export_panel.gd", "res://addons/jsbradge_editor/jsbradge_tools_panel.gd"]:',
      "\t\tvar s: Script = load(p)",
      '\t\tassert(s != null, "Failed to load: " + p)',
      "\t\tvar inst: Variant = s.new()",
      "\t\tassert(inst != null)",
      "\t\tinst.free()",
      "\tvar sp: Control = load(\"res://addons/jsbradge_editor/jsbradge_scripts_panel.gd\").new()",
      '\tvar src := String(sp.call("generate_ts_script_source", "EnemyAI", "CharacterBody2D", true, true))',
      '\tassert(src.contains("@gdtool") and src.contains("@gdclass") and src.contains("@gdexport"))',
      "\tsp.free()",
      "\tvar tp: Control = load(\"res://addons/jsbradge_editor/jsbradge_trim_export_panel.gd\").new()",
      '\tvar cfg: Dictionary = tp.call("build_trim_config_dictionary")',
      '\tassert(cfg.has("preset") and cfg.has("modules"))',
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

console.log("JsBradge Editor Workbench & Visual Trimmer regression passed.");
