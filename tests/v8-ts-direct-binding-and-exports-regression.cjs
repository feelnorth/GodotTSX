#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");

async function runDirectBindingAndCliTests() {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: false });
  assertNativeRuntimeArtifactFresh({ root, ...artifact, artifactLabel: "windows-v8-compact-exports", requireProvenance: false });
  const defaultOfficialBin = [
    process.env.JSBRADGE_OFFICIAL_GODOT_BIN,
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find((c) => c && fs.existsSync(c));
  const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const projectDir = path.join(root, `.generated-checks/v8-ts-direct-binding-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });

  try {
    const cli = path.join(root, "tools/jsbradge-cli/jsbradge-cli.cjs");
    const initRun = spawnSync(process.execPath, [cli, "init", "--project", projectDir, "--profile", "compact"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(initRun.status, 0, initRun.stderr || initRun.stdout);
    assert.ok(fs.existsSync(path.join(projectDir, ".vscode/launch.json")), "CLI init must write .vscode/launch.json");
    assert.ok(fs.existsSync(path.join(projectDir, "libs/jsbradge/package.json")), "CLI init must sync libs/jsbradge");

    // Zero-boilerplate TS script (pure @gdclass / @gdexport decorators)
    const scriptDir = path.join(projectDir, "scripts/ts");
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(
      path.join(scriptDir, "ZeroBoilerplateHero.ts"),
      [
        'import { GodotBehaviour, gdclass, gdexport, Vector2, Color, Rect2 } from "../../libs/jsbradge/types/index.js";',
        "",
        '@gdclass({ name: "ZeroBoilerplateHero", base: "Node2D" })',
        "export class ZeroBoilerplateHero extends GodotBehaviour {",
        '  @gdexport({ type: "float", min: 0, max: 500, step: 5 })',
        "  speed = 180;",
        "",
        '  @gdexport("Vector2")',
        "  offset = new Vector2(12, 24);",
        "",
        '  @gdexport("Color")',
        "  tint = new Color(1, 0.5, 0.25, 1);",
        "",
        '  @gdexport("Rect2")',
        "  bounds: any = null;",
        "",
        '  @gdexport({ type: "int", hint: "enum", hintString: "Idle,Move,Attack" })',
        "  mode = 1;",
        "",
        '  @gdexport("PackedScene")',
        "  prefab: any = null;",
        "",
        "  lastChanged = '';",
        "",
        "  Start(): void {",
        "    const snapshot = {",
        "      speed: this.speed,",
        "      offsetX: (this.offset as any)?.x,",
        "      offsetY: (this.offset as any)?.y,",
        "      tintG: Number((this.tint as any)?.g?.toFixed?.(2) ?? -1),",
        "      mode: this.mode,",
        '      hasPrefab: Boolean(this.prefab && typeof this.prefab.getClass === "function"),',
        "    };",
        '    console.log("zb_start:" + JSON.stringify(snapshot));',
        "  }",
        "",
        "  OnPropertyChanged(name: string, val: unknown): void {",
        "    this.lastChanged = name + ':' + String(val);",
        '    console.log("zb_changed:" + this.lastChanged);',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const bundleRun = spawnSync(process.execPath, [cli, "bundle", "--project", projectDir, "--sourcemap", "--profile", "compact"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(bundleRun.status, 0, bundleRun.stderr || bundleRun.stdout);
    assert.ok(fs.existsSync(path.join(projectDir, "bundle/entry.js.map")), "CLI bundle --sourcemap must produce entry.js.map");
    assert.ok(fs.existsSync(path.join(projectDir, "bundle/jsbradge.bundle.json")));

    // Stage runtime DLL & project.godot (with Autoload-like root JsBradgeRuntime test)
    const stagedDll = path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(
      path.join(projectDir, "addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"),
      stagedDll,
    );
    fs.writeFileSync(
      path.join(projectDir, "addons/jsbradge_runtime/runtime.gdextension"),
      [
        "[configuration]",
        'entry_symbol = "jsbradge_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        'windows.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"',
        "",
      ].join("\n"),
      "utf8",
    );
    fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
    fs.writeFileSync(path.join(projectDir, ".godot/extension_list.cfg"), "res://addons/jsbradge_runtime/runtime.gdextension\n", "utf8");
    fs.writeFileSync(path.join(projectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
    fs.writeFileSync(path.join(projectDir, "project.godot"), 'config_version=5\n\n[application]\nconfig/name="ZbDirectBinding"\n', "utf8");

    fs.writeFileSync(
      path.join(projectDir, "run.gd"),
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _run() -> void:",
        '\tvar rt: Node = ClassDB.instantiate("JsBradgeRuntime")',
        '\trt.name = "JsBradgeRuntime"',
        "\troot.add_child(rt)",
        '\tvar s: Script = ResourceLoader.load("res://scripts/ts/ZeroBoilerplateHero.ts")',
        "\tassert(s != null)",
        '\tassert(String(s.get_instance_base_type()) == "Node2D", "Expected base Node2D")',
        "\tassert(not s.is_tool(), \"Normal script must not be tool\")",
        "\tvar node := Node2D.new()",
        "\tnode.set_script(s)",
        "\tvar props: Array = node.get_property_list()",
        "\tvar prop_map := {}",
        "\tfor p in props:",
        '\t\tprop_map[String(p.get("name", ""))] = p',
        '\tassert(prop_map.has("speed") and int(prop_map["speed"].get("hint", 0)) == PROPERTY_HINT_RANGE)',
        '\tassert(prop_map.has("mode") and int(prop_map["mode"].get("hint", 0)) == PROPERTY_HINT_ENUM)',
        '\tassert(prop_map.has("prefab") and int(prop_map["prefab"].get("hint", 0)) == PROPERTY_HINT_RESOURCE_TYPE)',
        '\tassert(node.property_can_revert("speed"))',
        '\tassert(int(node.property_get_revert("speed")) == 180)',
        '\tnode.set("speed", 420.0)',
        '\tnode.set("offset", Vector2(7.0, 9.0))',
        '\tnode.set("tint", Color(0.2, 0.8, 0.4, 1.0))',
        '\tnode.set("mode", 2)',
        "\tvar dummy_scene := PackedScene.new()",
        '\tnode.set("prefab", dummy_scene)',
        "\troot.add_child(node)",
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tnode.set("speed", 777.0)',
        "\tawait process_frame",
        '\tvar entries: Array = rt.call("get_recent_console_entries")',
        "\tfor item in entries:",
        "\t\tif item is Dictionary:",
        '\t\t\tprint("ZBLOG:" + String(item.get("message", "")))',
        "\troot.remove_child(node)",
        "\tnode.free()",
        "\t# Verify native ScriptLanguage template creation -> save .ts -> ResourceLoader.load -> attach to Node2D",
        "\tvar ts_lang: ScriptLanguage = null",
        "\tfor li in range(Engine.get_script_language_count()):",
        "\t\tvar candidate := Engine.get_script_language(li)",
        '\t\tif candidate != null and candidate.has_method("make_editor_template"):',
        "\t\t\tts_lang = candidate",
        "\t\t\tbreak",
        '\tassert(ts_lang != null, "JsBradgeTS language must be registered")',
        '\tvar tpl_script: Script = ts_lang.call("make_editor_template", "Hero", "Node2D")',
        '\tassert(tpl_script != null, "make_editor_template must return JsBradgeScript")',
        "\tvar tpl_src := tpl_script.source_code",
        '\tassert(tpl_src.contains("@gdclass({ name: \\"Hero\\", base: \\"Node2D\\" })"), "Template must emit @gdclass")',
        '\tassert(tpl_src.contains("@gdexport("), "Default template must emit @gdexport")',
        '\tassert(ResourceSaver.save(tpl_script, "res://scripts/ts/HeroGenerated.ts") == OK)',
        '\tvar reloaded_tpl: Script = ResourceLoader.load("res://scripts/ts/HeroGenerated.ts")',
        '\tassert(reloaded_tpl != null and String(reloaded_tpl.get_instance_base_type()) == "Node2D")',
        "\tvar hero_node := Node2D.new()",
        "\thero_node.set_script(reloaded_tpl)",
        '\tvar hero_props := {}',
        "\tfor hp in hero_node.get_property_list():",
        '\t\thero_props[String(hp.get("name", ""))] = hp',
        '\tassert(hero_props.has("speed"), "Template @gdexport speed must appear on attached node Inspector")',
        "\thero_node.free()",
        "\troot.remove_child(rt)",
        "\trt.free()",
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
      env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, `Direct binding smoke failed:\n${output}`);
    assert.doesNotMatch(output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|Leaked instance:/u, output);

    const startLine = output.split(/\r?\n/).find((l) => l.includes("ZBLOG:zb_start:"));
    assert.ok(startLine, `Missing ZBLOG:zb_start line:\n${output}`);
    const parsedStart = JSON.parse(startLine.slice(startLine.indexOf("zb_start:") + "zb_start:".length));
    assert.equal(parsedStart.speed, 420);
    assert.equal(parsedStart.offsetX, 7);
    assert.equal(parsedStart.offsetY, 9);
    assert.equal(parsedStart.tintG, 0.8);
    assert.equal(parsedStart.mode, 2);
    assert.equal(parsedStart.hasPrefab, true);
    assert.match(output, /ZBLOG:zb_changed:speed:777/);

    console.log("V8 zero-boilerplate direct TS binding, @gdexport Inspector types, and CLI regression passed.");
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

runDirectBindingAndCliTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
