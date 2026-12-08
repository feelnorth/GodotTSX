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

async function runToolAndEditorPluginTest() {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: false });
  assertNativeRuntimeArtifactFresh({ root, ...artifact, artifactLabel: "windows-v8-compact-tool", requireProvenance: false });
  const defaultOfficialBin = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find((c) => c && fs.existsSync(c));
  const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const projectDir = path.join(root, `.generated-checks/v8-ts-tool-plugin-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });
  const ts = require(path.join(root, "node_modules/typescript"));

  try {
    const write = (rel, content) => {
      const full = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    };
    write("project.godot", 'config_version=5\n\n[application]\nconfig/name="V8ToolPluginTest"\n');
    write(
      "addons/godottsx_runtime/runtime.gdextension",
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
    );
    write(
      "addons/godottsx_runtime/native-runtime-selection.json",
      JSON.stringify({ engine: "v8", platform: "windows", typedHostMode: "public-gdextension" }, null, 2) + "\n",
    );
    write(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    write(".godot/global_script_class_cache.cfg", "list=[]\n");
    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(artifact.artifactPath, stagedDll);

    const sdkModules = [
      "godottsx/index.js",
      "godottsx/behaviour-runtime.js",
      "godottsx/godot-typed-api.js",
      "godottsx/godot-typed-internal.js",
      "godottsx/godot-variant-types.js",
      "godottsx/godot-native-containers.js",
      "godottsx/godot-runtime-context.js",
      "godottsx/worker-runtime.js",
      "godottsx/async-module-loader.js",
      "godottsx/generated/godot.typed.generated.js",
      "godottsx/generated/godot.typed.ids.js",
      "godottsx/generated/godot.full.generated.js",
      "godottsx/generated/godot.full.ids.js",
      "godottsx/generated/godot.full.public.js",
    ];
    writeCurrentV8Sdk(root, path.join(projectDir, "bundle"), sdkModules, "compact");
    write("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');

    write(
      "scripts/ts/EditorGridTool.ts",
      [
        'import { GodotBehaviour, GodotTsEditorPlugin, registerEditorPlugin, getRegisteredEditorPlugins, gdclass, gdexport, gdtool, type GodotTsEditorHostBridge } from "../../bundle/godottsx/index.js";',
        "",
        "class SampleDesignPlugin extends GodotTsEditorPlugin {",
        "  override onEnterTree(host: GodotTsEditorHostBridge): void {",
        "    super.onEnterTree(host);",
        '    host.addToolMenuItem?.("SampleDesign:Ping", () => console.log("plugin_menu_ping"));',
        "  }",
        "}",
        'registerEditorPlugin("SampleDesignPlugin", SampleDesignPlugin);',
        "",
        "@gdtool",
        '@gdclass({ name: "EditorGridTool", base: "Node2D" })',
        "export class EditorGridTool extends GodotBehaviour {",
        '  @gdexport({ type: "int", min: 8, max: 128 })',
        "  gridSize = 32;",
        "",
        "  _ready(): void {",
        "    const plugins = getRegisteredEditorPlugins();",
        "    const events: string[] = [];",
        "    for (const p of plugins) {",
        "      const inst = new p.ctor();",
        "      inst.onEnterTree({ addToolMenuItem: (t, cb) => { events.push(t); cb(); } });",
        "      inst.onExitTree();",
        "    }",
        '    console.log("tool_start:" + JSON.stringify({ gridSize: this.gridSize, pluginCount: plugins.length, events }));',
        "  }",
        "}",
        "",
      ].join("\n"),
    );

    write(
      "scripts/ts/NormalGameplayScript.ts",
      [
        'import { GodotBehaviour, gdclass } from "../../bundle/godottsx/index.js";',
        '@gdclass("NormalGameplayScript")',
        "export class NormalGameplayScript extends GodotBehaviour {",
        "  _ready(): void {}",
        "}",
        "",
      ].join("\n"),
    );

    const compileMod = (relTs, relOutJs) => {
      const rawTs = fs.readFileSync(path.join(projectDir, relTs), "utf8").replace("../../bundle/godottsx/index.js", "godottsx/godot");
      const out = ts.transpileModule(rawTs, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
        fileName: path.join(projectDir, relTs),
      });
      write(relOutJs, out.outputText);
    };
    compileMod("scripts/ts/EditorGridTool.ts", "bundle/EditorGridTool.js");
    compileMod("scripts/ts/NormalGameplayScript.ts", "bundle/NormalGameplayScript.js");
    write(
      "bundle/entry.js",
      [
        'const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");',
        'const { EditorGridTool } = require("./EditorGridTool.js");',
        'const { NormalGameplayScript } = require("./NormalGameplayScript.js");',
        'const registry = new GodotBehaviourRegistry().register("EditorGridTool", EditorGridTool).register("NormalGameplayScript", NormalGameplayScript);',
        "const factories = registry.factories;",
        "function createGodotJsBehaviourHost(ctx) { return new GodotJsBehaviourHost(factories, ctx); }",
        "module.exports = { factories, createGodotJsBehaviourHost, EditorGridTool: factories.EditorGridTool, NormalGameplayScript: factories.NormalGameplayScript };",
        "",
      ].join("\n"),
    );

    write(
      "bundle/godottsx.bundle.json",
      JSON.stringify({
        name: "v8-tool-plugin-test",
        entry: "entry.js",
        modules: ["entry.js", "EditorGridTool.js", "NormalGameplayScript.js", ...sdkModules, "godottsx/godot.js"],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2) + "\n",
    );

    write(
      "run.gd",
      [
        "extends SceneTree",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "func _run() -> void:",
        '\tvar tool_rt: Node = ClassDB.instantiate("GodotTSXRuntime")',
        '\ttool_rt.name = "GodotTSXRuntime"',
        "\troot.add_child(tool_rt)",
        '\tvar tool_script: Script = ResourceLoader.load("res://scripts/ts/EditorGridTool.ts")',
        '\tvar normal_script: Script = ResourceLoader.load("res://scripts/ts/NormalGameplayScript.ts")',
        "\tassert(tool_script.is_tool(), \"@gdtool script must report is_tool() == true\")",
        "\tassert(not normal_script.is_tool(), \"Normal script must report is_tool() == false\")",
        "\tvar node := Node2D.new()",
        "\tnode.set_script(tool_script)",
        '\tnode.set("gridSize", 64)',
        "\troot.add_child(node)",
        "\tfor _i in range(3):",
        "\t\tawait process_frame",
        '\tvar entries: Array = tool_rt.call("get_recent_console_entries")',
        "\tfor item in entries:",
        "\t\tif item is Dictionary:",
        '\t\t\tprint("TOOLLOG:" + String(item.get("message", "")))',
        "\troot.remove_child(node)",
        "\tnode.free()",
        "\troot.remove_child(tool_rt)",
        "\ttool_rt.free()",
        "\tquit(0)",
        "",
      ].join("\n"),
    );

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const launch = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "120"],
      cwd: root,
    });
    const run = spawnSync(launch.executable, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, output);
    assert.doesNotMatch(output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|Leaked instance:/u, output);
    const startLine = output.split(/\r?\n/).find((l) => l.includes("TOOLLOG:tool_start:"));
    assert.ok(startLine, `Missing tool_start log:\n${output}`);
    const parsed = JSON.parse(startLine.slice(startLine.indexOf("tool_start:") + "tool_start:".length));
    assert.equal(parsed.gridSize, 64);
    assert.equal(parsed.pluginCount, 1);
    assert.deepEqual(parsed.events, ["SampleDesign:Ping"]);
    assert.match(output, /TOOLLOG:plugin_menu_ping/);

    console.log("V8 @gdtool & GodotTsEditorPlugin regression passed.");
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

runToolAndEditorPluginTest().catch((err) => {
  console.error(err);
  process.exit(1);
});
