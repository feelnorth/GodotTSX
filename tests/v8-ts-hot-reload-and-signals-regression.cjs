#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");

async function runHotReloadAndSignalsScenario(variant) {
  const isSpeed = variant === "speed";
  const bindingProfile = isSpeed ? "speed" : "compact";
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: false });
  assertNativeRuntimeArtifactFresh({
    root,
    ...artifact,
    artifactLabel: `windows-v8-${bindingProfile}-hmr-signals`,
    requireProvenance: false,
  });

  const defaultOfficialBin = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find((c) => c && fs.existsSync(c));
  const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const projectDir = path.join(root, `.generated-checks/v8-ts-hmr-signals-${bindingProfile}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });

  try {
    const cli = path.join(root, "tools/godottsx-cli/godottsx-cli.cjs");
    const initRun = spawnSync(process.execPath, [cli, "init", "--project", projectDir, "--profile", bindingProfile], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(initRun.status, 0, initRun.stderr || initRun.stdout);
    const generatedLaunch = JSON.parse(fs.readFileSync(path.join(projectDir, ".vscode/launch.json"), "utf8"));
    const cfgNames = (generatedLaunch.configurations || []).map((c) => c.name);
    assert.ok(cfgNames.includes("Launch Godot & Debug TS (F5)"), "launch.json must include 1-key Launch F5 config");
    assert.ok(cfgNames.includes("Attach GodotTSX V8 (9229)"), "launch.json must include Attach 9229 config");

    const scriptDir = path.join(projectDir, "scripts/ts");
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(
      path.join(scriptDir, "SignalAndHmrHero.ts"),
      [
        'import { GodotBehaviour, gdclass, gdexport, gdsignal } from "../../libs/godottsx/types/index.js";',
        "",
        '@gdclass({ name: "SignalAndHmrHero", base: "Node2D" })',
        '@gdsignal("onDamaged", ["amount:int", "source:string"])',
        "export class SignalAndHmrHero extends GodotBehaviour {",
        '  @gdexport("float")',
        "  speed = 120;",
        "",
        "  @gdsignal()",
        "  onReadyOnce?: () => void;",
        "",
        "  private ticks = 0;",
        "",
        "  _ready(): void {",
        '    this.emitSignal("onDamaged", 42, "boss");',
        '    this.emitSignal("onReadyOnce");',
        '    console.log("hmr_start:" + JSON.stringify({ ver: "v1", speed: this.speed }));',
        "  }",
        "",
        "  _process(_dt: number): void {",
        "    this.ticks += 1;",
        '    console.log("hmr_tick:" + JSON.stringify({ ver: "v1", speed: this.speed, ticks: this.ticks }));',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const bundleRun = spawnSync(process.execPath, [cli, "bundle", "--project", projectDir, "--sourcemap", "--profile", bindingProfile], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(bundleRun.status, 0, bundleRun.stderr || bundleRun.stdout);
    assert.ok(fs.existsSync(path.join(projectDir, "bundle/entry.js")), "bundle/entry.js must exist");

    const sourceDllPath = path.resolve(root, artifact.artifactPath);
    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(sourceDllPath, stagedDll);
    fs.writeFileSync(
      path.join(projectDir, "addons/godottsx_runtime/runtime.gdextension"),
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
      "utf8",
    );
    fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/runtime.gdextension\n", "utf8");
    fs.writeFileSync(path.join(projectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
    fs.writeFileSync(projectDir + "/project.godot", 'config_version=5\n\n[application]\nconfig/name="HmrSignalsRegression"\n', "utf8");

    const mutateHelperPath = path.join(projectDir, "mutate-entry.cjs").replace(/\\/g, "/");
    fs.writeFileSync(
      mutateHelperPath,
      [
        'const fs = require("node:fs");',
        'const path = require("node:path");',
        "const [entryPath, modPath, mode, bumpSecStr] = process.argv.slice(2);",
        "const bumpSec = Number(bumpSecStr || 2);",
        'const targetCodePath = fs.existsSync(modPath) ? modPath : entryPath;',
        'if (mode === "broken") {',
        '  fs.writeFileSync(entryPath, "const broken_hmr_syntax = {{{;", "utf8");',
        "  const now = new Date(Date.now() + bumpSec * 1000);",
        "  fs.utimesSync(entryPath, now, now);",
        '} else if (mode === "broken_mod") {',
        '  fs.writeFileSync(targetCodePath, "const broken_module_syntax = {{{;", "utf8");',
        "  const now = new Date(Date.now() + bumpSec * 1000);",
        "  fs.utimesSync(targetCodePath, now, now);",
        "} else {",
        '  let text = fs.readFileSync(targetCodePath, "utf8");',
        '  if (mode === "v2") text = text.replace(/v1/g, "v2");',
        '  else if (mode === "v3") {',
        '    text = text.replace(/v2/g, "v3");',
        '    text = text.replace("this.ticks = 0;", "this.ticks = 9999; this.newCombo = 100;");',
        '    text = text.replace("this.ticks += 1;", "this.ticks += 1; this.newCombo += 1;");',
        '    text = text.replace("ticks: this.ticks", "ticks: this.ticks, combo: this.newCombo");',
        "  }",
        '  fs.writeFileSync(targetCodePath, text, "utf8");',
        "  const now = new Date(Date.now() + bumpSec * 1000);",
        "  fs.utimesSync(targetCodePath, now, now);",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const entryAbsPath = path.join(projectDir, "bundle/entry.js").replace(/\\/g, "/");
    const modAbsPath = path.join(projectDir, "bundle/scripts/ts/SignalAndHmrHero.js").replace(/\\/g, "/");
    const nodeExec = process.execPath.replace(/\\/g, "/");

    fs.writeFileSync(
      path.join(projectDir, "run.gd"),
      [
        "extends SceneTree",
        "var damaged_events := []",
        "var ready_once_count := 0",
        "",
        "func _on_damaged(amount: int, source: String) -> void:",
        '\tdamaged_events.append({"amount": amount, "source": source})',
        "",
        "func _on_ready_once() -> void:",
        "\tready_once_count += 1",
        "",
        "func _mutate_entry(mode: String, bump_sec: int) -> void:",
        `\tvar out := []`,
        `\tvar rc := OS.execute("${nodeExec}", PackedStringArray(["${mutateHelperPath}", "${entryAbsPath}", "${modAbsPath}", mode, str(bump_sec)]), out, true)`,
        `\tassert(rc == 0, "Failed to mutate entry.js: " + "\\n".join(out))`,
        "",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "",
        "func _run() -> void:",
        "\t# Zero GodotTSXRuntime node in SceneTree: GodotTSXScriptLanguage hosts the global V8 VM automatically",
        '\tvar s: Script = ResourceLoader.load("res://scripts/ts/SignalAndHmrHero.ts")',
        "\tassert(s != null)",
        "\tvar sigs: Array = s.get_script_signal_list()",
        "\tvar sig_map := {}",
        "\tfor item in sigs:",
        '\t\tsig_map[String(item.get("name", ""))] = item',
        '\tassert(sig_map.has("onDamaged"), "@gdsignal onDamaged must appear in script signals")',
        '\tassert(sig_map.has("onReadyOnce"), "@gdsignal onReadyOnce must appear in script signals")',
        '\tvar dmg_args: Array = sig_map["onDamaged"].get("args", [])',
        "\tassert(dmg_args.size() == 2)",
        '\tassert(String(dmg_args[0].get("name", "")) == "amount" and int(dmg_args[0].get("type", 0)) == TYPE_INT)',
        '\tassert(String(dmg_args[1].get("name", "")) == "source" and int(dmg_args[1].get("type", 0)) == TYPE_STRING)',
        "",
        "\t# Verify VS Code launch args helper on GodotTSXScriptLanguage",
        "\tvar ts_lang: ScriptLanguage = null",
        "\tfor li in range(Engine.get_script_language_count()):",
        "\t\tvar cand := Engine.get_script_language(li)",
        '\t\tif cand != null and cand.has_method("build_external_editor_launch_args"):',
        "\t\t\tts_lang = cand",
        "\t\t\tbreak",
        '\tassert(ts_lang != null, "GodotTSX must expose build_external_editor_launch_args")',
        '\tvar launch_spec: Dictionary = ts_lang.call("build_external_editor_launch_args", "res://scripts/ts/SignalAndHmrHero.ts", 12, 3)',
        '\tassert(String(launch_spec.get("target", "")).ends_with(":12:3"))',
        '\tvar launch_args := PackedStringArray(launch_spec.get("args", PackedStringArray()))',
        '\tassert(Array(launch_args).has("-g"), "VS Code args must include -g")',
        '\tprint("VSCODE_ARGS:" + JSON.stringify(launch_spec))',
        "",
        "\tvar node := Node2D.new()",
        "\tnode.set_script(s)",
        '\tassert(node.has_signal("onDamaged"), "Node must expose @gdsignal onDamaged")',
        '\tassert(node.has_signal("onReadyOnce"), "Node must expose @gdsignal onReadyOnce")',
        '\tnode.connect("onDamaged", Callable(self, "_on_damaged"))',
        '\tnode.connect("onReadyOnce", Callable(self, "_on_ready_once"))',
        '\tnode.set("speed", 555.0)',
        "\troot.add_child(node)",
        '\tassert(root.get_node_or_null("GodotTSXRuntime") == null, "SceneTree must not require a GodotTSXRuntime node")',
        '\tvar rt: Object = ts_lang.call("get_default_runtime")',
        '\tassert(rt != null, "GodotTSXScriptLanguage must lazily create and host default V8 runtime")',
        "",
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        "",
        '\tassert(damaged_events.size() == 1 and int(damaged_events[0].get("amount", 0)) == 42 and String(damaged_events[0].get("source", "")) == "boss", "Signal onDamaged payload mismatch")',
        '\tassert(ready_once_count == 1, "Signal onReadyOnce must fire once")',
        '\tprint("SIGNAL_OK:" + JSON.stringify(damaged_events))',
        "",
        '\tvar hmr_init_status: Dictionary = rt.call("get_hot_reload_status")',
        '\tassert(bool(hmr_init_status.get("enabled", false)), "GODOTTSX_HOT_RELOAD=1 must auto-enable runtime HMR watch")',
        '\trt.call("set_hot_reload_watch_enabled", true, 0)',
        "",
        "\t# HMR phase 1: update SignalAndHmrHero.js to v2 via CommonJS hot-require and ensure @gdexport + private state persist",
        '\t_mutate_entry("v2", 3)',
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tvar status_v2: Dictionary = rt.call("get_hot_reload_status")',
        '\tassert(int(status_v2.get("autoTriggerCount", 0)) >= 1, "Auto HMR trigger expected for v2")',
        '\tassert(int(status_v2.get("reloadCount", 0)) >= 1, "reloadCount expected >= 1 after v2")',
        '\tvar last_v2 := Dictionary(status_v2.get("lastReloadResult", {}))',
        '\tassert(String(last_v2.get("mode", "")) == "hot-require", "Single module edit must use hot-require mode, got: " + JSON.stringify(last_v2))',
        '\tassert(is_equal_approx(float(node.get("speed")), 555.0), "Node @gdexport speed=555 must persist across v2 HMR")',
        "",
        "\t# HMR phase 2: live property_changed to 777 then update to v3",
        '\tnode.set("speed", 777.0)',
        "\tawait process_frame",
        '\t_mutate_entry("v3", 6)',
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tvar status_v3: Dictionary = rt.call("get_hot_reload_status")',
        '\tassert(int(status_v3.get("autoTriggerCount", 0)) >= 2, "Auto HMR trigger expected for v3")',
        '\tvar last_v3 := Dictionary(status_v3.get("lastReloadResult", {}))',
        '\tassert(String(last_v3.get("mode", "")) == "hot-require", "Single module edit v3 must use hot-require mode")',
        '\tassert(is_equal_approx(float(node.get("speed")), 777.0), "Live property_changed speed=777 must persist across v3 HMR")',
        "",
        "\t# HMR phase 2b: broken single module rolls back cache atomically in-place without resetting live instance state",
        '\t_mutate_entry("broken_mod", 9)',
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tvar status_mod_rb: Dictionary = rt.call("get_hot_reload_status")',
        '\tvar last_mod_rb := Dictionary(status_mod_rb.get("lastReloadResult", {}))',
        '\tassert(String(last_mod_rb.get("mode", "")) == "hot-require" and bool(last_mod_rb.get("rolledBack", false)), "Broken module must roll back in hot-require mode")',
        "",
        "\t# HMR phase 3: broken entry.js triggers full transactional rollback, preserves v3 + 777, and does not spin-loop",
        '\t_mutate_entry("broken", 12)',
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tvar health_rb: Dictionary = rt.call("get_runtime_health")',
        '\tassert(int(health_rb.get("reloadRollbackCount", 0)) >= 1, "Broken entry.js must trigger transactional rollback")',
        '\tassert(bool(health_rb.get("initialized", false)) and bool(health_rb.get("bundleLoaded", false)), "Runtime must stay ready after rollback")',
        '\tvar last_rb := Dictionary(health_rb.get("lastReloadResult", {}))',
        '\tassert(bool(last_rb.get("rolledBack", false)) and bool(last_rb.get("runtimeReady", false)), "Last reload must report rolledBack=true and runtimeReady=true")',
        '\tvar no_loop: Dictionary = rt.call("poll_hot_reload")',
        '\tassert(not bool(no_loop.get("reloaded", true)), "Unchanged broken bundle must not spin-loop reload")',
        "\tawait process_frame",
        "",
        '\tvar entries: Array = rt.call("get_recent_console_entries")',
        "\tfor item in entries:",
        "\t\tif item is Dictionary:",
        '\t\t\tprint("HMRLOG:" + String(item.get("message", "")))',
        '\tprint("HMRSTATUS:" + JSON.stringify(rt.call("get_hot_reload_status")))',
        "",
        "\t# Verify clean modern debugger panel + VLQ sourcemap mapper + invalid script _validate()",
        '\tvar dbg_panel_script: Script = ResourceLoader.load("res://addons/godottsx_editor/godottsx_debugger_panel.gd")',
        "\tassert(dbg_panel_script != null)",
        "\tvar dbg_panel: Control = dbg_panel_script.new()",
        "\troot.add_child(dbg_panel)",
        "\tawait process_frame",
        '\tassert(dbg_panel.get("_modern_root") != null and (dbg_panel.get("_modern_root") as Control).visible, "Modern debugger UI must be visible by default")',
        '\tassert(dbg_panel.get("_legacy_advanced_box") != null and not (dbg_panel.get("_legacy_advanced_box") as Control).visible, "Legacy harness UI must be hidden by default")',
        '\tdbg_panel.call("_rebuild_sourcemap_index")',
        '\tvar sm_loc: Dictionary = dbg_panel.call("_map_ts_to_generated", "res://scripts/ts/SignalAndHmrHero.ts", 15)',
        '\tassert(not String(sm_loc.get("relJs", "")).is_empty(), "SourceMap VLQ mapper must map TS line to bundle JS")',
        "\troot.remove_child(dbg_panel)",
        "\tdbg_panel.free()",
        "",
        "\t# Verify invalid .ts script loads safely with can_instantiate() == false and zero C++ ERR_CONTINUE",
        '\tvar bad_fa := FileAccess.open("res://scripts/ts/InvalidNoClass.ts", FileAccess.WRITE)',
        '\tbad_fa.store_string("export const nope = 123;\\n")',
        "\tbad_fa.close()",
        '\tvar bad_script: Script = ResourceLoader.load("res://scripts/ts/InvalidNoClass.ts")',
        '\tassert(bad_script != null and not bad_script.can_instantiate(), "Invalid TS script must not be instantiable")',
        "",
        "\troot.remove_child(node)",
        "\tnode.free()",
        "",
        "\t# Verify cross-scene V8 persistence: after first scene root is freed, mounting a new scene reuses the same language-hosted V8 VM",
        "\tvar node2 := Node2D.new()",
        "\tnode2.set_script(s)",
        '\tnode2.set("speed", 888.0)',
        "\troot.add_child(node2)",
        "\tawait process_frame",
        '\tassert(ts_lang.call("get_default_runtime") == rt, "Language-hosted V8 runtime must persist across scene switches")',
        "\troot.remove_child(node2)",
        "\tnode2.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
      "utf8",
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "120"],
      cwd: root,
    });
    const run = spawnSync(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 60000,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_HOT_RELOAD: "1",
      },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `HMR & signals smoke (${bindingProfile}) failed:\n${output}`);
    assert.doesNotMatch(output, /(?:^|\n)SCRIPT ERROR:|Leaked instance:|Condition "!err\.has\("line"\)"|Condition "!d\.has\("func"\)"/u, output);

    assert.match(output, /SIGNAL_OK:\[\{"amount":42,"source":"boss"\}\]/);
    assert.match(output, /VSCODE_ARGS:/);
    assert.match(output, /HMRLOG:hmr_start:\{"ver":"v1","speed":555\}/);
    assert.match(output, /HMRLOG:hmr_tick:\{"ver":"v2","speed":555,/);
    assert.match(output, /HMRLOG:hmr_tick:\{"ver":"v3","speed":777,/);

    // Ensure _ready() only ran ONCE (v1) during hot-require updates and private ticks kept accumulating without resetting to 1
    const lines = output.split(/\r?\n/).filter((l) => l.startsWith("HMRLOG:"));
    const startLinesBeforeEntryRb = [];
    for (const l of lines) {
      if (l.includes('"ver":"v3"')) break;
      if (l.startsWith("HMRLOG:hmr_start:")) startLinesBeforeEntryRb.push(l);
    }
    assert.equal(startLinesBeforeEntryRb.length, 1, `_ready() must NOT re-run during hot-require HMR:\n${output}`);
    const v2TickMatches = lines
      .filter((l) => l.startsWith("HMRLOG:hmr_tick:") && l.includes('"ver":"v2"'))
      .map((l) => JSON.parse(l.slice("HMRLOG:hmr_tick:".length)).ticks);
    const v3Entries = lines
      .filter((l) => l.startsWith("HMRLOG:hmr_tick:") && l.includes('"ver":"v3"'))
      .map((l) => JSON.parse(l.slice("HMRLOG:hmr_tick:".length)));
    const v3TickMatches = v3Entries.map((e) => e.ticks);
    assert.ok(v2TickMatches.length >= 1 && v2TickMatches[0] > 2, `Expected private ticks to persist (>2) on v2 hot-require, got ${JSON.stringify(v2TickMatches)}:\n${output}`);
    assert.ok(
      v3TickMatches.length >= 1 && v3TickMatches[0] > v2TickMatches[0] && v3TickMatches[0] < 100,
      `Expected existing private ticks to keep increasing without being overwritten by 9999 on v3 hot-require, got v2=${JSON.stringify(v2TickMatches)} v3=${JSON.stringify(v3TickMatches)}:\n${output}`,
    );
    assert.equal(
      v3Entries[0].combo,
      101,
      `Expected newly added field newCombo=100 to be auto-backfilled onto live instance (100 + 1 = 101), got ${JSON.stringify(v3Entries[0])}:\n${output}`,
    );

    const v3Count = lines.filter((l) => l.includes('"ver":"v3"') && l.includes('"speed":777')).length;
    assert.ok(v3Count >= 2, `Expected v3 to stay active after rollback (got ${v3Count} lines):\n${output}`);

    console.log(`V8 HMR + @gdsignal + VS Code launch args (${bindingProfile}) passed.`);
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

async function main() {
  await runHotReloadAndSignalsScenario("compact");
  await runHotReloadAndSignalsScenario("speed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
