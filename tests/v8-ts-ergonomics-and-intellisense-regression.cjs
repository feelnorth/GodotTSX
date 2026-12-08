#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const {
  windowsV8RuntimeArtifactDefinition,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");

function verifyTypeScriptQuoteIntellisense(projectDir) {
  const tsconfigPath = path.join(projectDir, "tsconfig.json");
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  assert.equal(configFile.error, undefined, "tsconfig.json must parse without errors");

  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, projectDir);
  const virtualFile = path.join(projectDir, "scripts/ts/__quote_probe__.ts").replace(/\\/g, "/");
  let currentContent = "";
  let currentVersion = 1;
  const rootFiles = [...parsed.fileNames.map((f) => f.replace(/\\/g, "/")), virtualFile];

  const host = {
    getScriptFileNames: () => rootFiles,
    getScriptVersion: (fileName) => (fileName.replace(/\\/g, "/") === virtualFile ? String(currentVersion) : "1"),
    getScriptSnapshot: (fileName) => {
      const norm = fileName.replace(/\\/g, "/");
      if (norm === virtualFile) return ts.ScriptSnapshot.fromString(currentContent);
      if (!fs.existsSync(fileName)) return undefined;
      return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, "utf8"));
    },
    getCurrentDirectory: () => projectDir,
    getCompilationSettings: () => parsed.options,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: (p) => p.replace(/\\/g, "/") === virtualFile || ts.sys.fileExists(p),
    readFile: (p) => (p.replace(/\\/g, "/") === virtualFile ? currentContent : ts.sys.readFile(p)),
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };

  const ls = ts.createLanguageService(host, ts.createDocumentRegistry());

  const queryCompletions = (sourceWithPipe) => {
    const cursor = sourceWithPipe.indexOf("|");
    assert(cursor >= 0, "Missing | marker");
    currentContent = sourceWithPipe.slice(0, cursor) + sourceWithPipe.slice(cursor + 1);
    currentVersion += 1;
    const res = ls.getCompletionsAtPosition(virtualFile, cursor, {
      triggerCharacter: '"',
      includeExternalModuleExports: true,
    });
    return res ? res.entries.map((e) => e.name) : [];
  };

  const queryDiagnostics = (source) => {
    currentContent = source;
    currentVersion += 1;
    return [...ls.getSyntacticDiagnostics(virtualFile), ...ls.getSemanticDiagnostics(virtualFile)];
  };

  // 1. Empty quote module specifier completion
  const modNames = queryCompletions('import { GodotBehaviour } from "|";\n');
  assert(modNames.includes("godottsx/godot"), `Expected godottsx/godot in empty-quote import completions, got: ${modNames.join(",")}`);

  // 2. @gdclass base class quote completion (900+ Godot classes)
  const baseNames = queryCompletions([
    'import { GodotBehaviour, gdclass } from "godottsx/godot";',
    '@gdclass({ name: "Probe", base: "|" })',
    "export class Probe extends GodotBehaviour {}",
  ].join("\n"));
  assert(baseNames.length > 500 && baseNames.includes("Node3D") && baseNames.includes("Label") && baseNames.includes("CharacterBody2D"));

  // 3. @gdexport type & hint quote completions
  const exportTypes = queryCompletions([
    'import { GodotBehaviour, gdexport } from "godottsx/godot";',
    "export class Probe extends GodotBehaviour {",
    '  @gdexport({ type: "|" })',
    "  speed = 10;",
    "}",
  ].join("\n"));
  assert(exportTypes.includes("float") && exportTypes.includes("Vector3") && exportTypes.includes("PackedScene"));

  // 4. @gdsignal arg type completions & template-literal suffix validation
  const sigTypes = queryCompletions([
    'import { GodotBehaviour, gdsignal } from "godottsx/godot";',
    '@gdsignal("scoreChanged", ["|"])',
    "export class Probe extends GodotBehaviour {}",
  ].join("\n"));
  assert(sigTypes.includes("int") && sigTypes.includes("string") && sigTypes.includes("Vector3"));

  const badSigDiags = queryDiagnostics([
    'import { GodotBehaviour, gdsignal } from "godottsx/godot";',
    '@gdsignal("scoreChanged", ["score:invalid_type"])',
    "export class Probe extends GodotBehaviour {}",
  ].join("\n"));
  assert(badSigDiags.length > 0, "Invalid signal arg type suffix must report a TS error");

  // 5. Typed emitSignal quote completion + GodotBehaviour<Node3D> direct native `this.owner`
  const emitNames = queryCompletions([
    'import { GodotBehaviour, Node3D } from "godottsx/godot";',
    "type Signals = { scoreChanged: [number, string]; roundEnded: [] };",
    "export class Probe extends GodotBehaviour<Node3D, Signals> {",
    "  _ready() {",
    '    this.emitSignal("|");',
    "  }",
    "}",
  ].join("\n"));
  assert(emitNames.includes("scoreChanged") && emitNames.includes("roundEnded"));

  // 6. Native Godot Node.getNode("") & @gdnode("") quote completions from .tscn via project.env.d.ts
  const nativeNodeGetCompletions = queryCompletions([
    'import { GodotBehaviour, Node2D } from "godottsx/godot";',
    "export class Probe extends GodotBehaviour<Node2D> {",
    "  _ready() {",
    '    this.owner.getNode("|");',
    "  }",
    "}",
  ].join("\n"));
  assert(
    nativeNodeGetCompletions.includes("VisualRoot") &&
      nativeNodeGetCompletions.includes("%VisualRoot") &&
      nativeNodeGetCompletions.includes("VisualRoot/HitTip") &&
      nativeNodeGetCompletions.includes("../VisualRoot"),
    `Expected .tscn node paths in native this.owner.getNode("") completions, got: ${nativeNodeGetCompletions.join(",")}`,
  );
}

async function runErgonomicsScenario(variant) {
  const isSpeed = variant === "speed";
  const bindingProfile = isSpeed ? "speed" : "compact";
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: false });
  const sourceDllPath = path.resolve(root, artifact.artifactPath);
  assert.ok(fs.existsSync(sourceDllPath), `Missing Windows V8 runtime DLL: ${sourceDllPath}`);

  const defaultOfficialBin = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].find((c) => c && fs.existsSync(c));
  const host = inspectCurrentValidationHost(defaultOfficialBin).commonHost.realPath;
  assert.ok(host, "Official Godot 4.6.2 host binary required");

  const projectDir = path.join(root, `.generated-checks/v8-ts-ergonomics-${bindingProfile}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(projectDir, { recursive: true });

  try {
    const cli = path.join(root, "tools/godottsx-cli/godottsx-cli.cjs");

    fs.writeFileSync(
      path.join(projectDir, "project.godot"),
      [
        "config_version=5",
        "",
        "[application]",
        'config/name="ErgonomicsRegression"',
        "",
      ].join("\n"),
      "utf8",
    );

    const scriptDir = path.join(projectDir, "scripts/ts");
    const scenesDir = path.join(projectDir, "scenes");
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.mkdirSync(scenesDir, { recursive: true });

    fs.writeFileSync(
      path.join(scenesDir, "bullet_prefab.tscn"),
      [
        "[gd_scene load_steps=2 format=3]",
        "",
        '[ext_resource type="Script" path="res://scripts/ts/BulletItem.ts" id="1_bullet"]',
        "",
        '[node name="BulletRoot" type="Node2D"]',
        'script = ExtResource("1_bullet")',
        "",
        '[node name="VisualRoot" type="Node2D" parent="."]',
        "unique_name_in_owner = true",
        "",
        '[node name="HitTip" type="Node2D" parent="VisualRoot"]',
        "",
      ].join("\n"),
      "utf8",
    );

    const initRun = spawnSync(process.execPath, [cli, "init", "--project", projectDir, "--profile", bindingProfile], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(initRun.status, 0, initRun.stderr || initRun.stdout);

    const snippetsPath = path.join(projectDir, ".vscode/godottsx.code-snippets");
    assert.ok(fs.existsSync(snippetsPath), "godottsx.code-snippets must be generated");
    const snippetsJson = JSON.parse(fs.readFileSync(snippetsPath, "utf8"));
    assert.ok(snippetsJson["GodotTSX @gdclass Behaviour"] && snippetsJson["GodotTSX @gdcomp TS Component Binding"]);
    assert.equal(snippetsJson["GodotTSX NodePool"], undefined, "Framework-opinionated NodePool snippet must not be present");

    if (bindingProfile === "compact") {
      verifyTypeScriptQuoteIntellisense(projectDir);
    }

    // BulletItem.ts (instantiated via Godot's native ResourceLoader.load + PackedScene.instantiate + bridged via asScript)
    fs.writeFileSync(
      path.join(scriptDir, "BulletItem.ts"),
      [
        'import { GodotBehaviour, Node2D, gdclass, gdnode } from "godottsx/godot";',
        "",
        '@gdclass({ name: "BulletItem", base: "Node2D" })',
        "export class BulletItem extends GodotBehaviour<Node2D> {",
        '  @gdnode("VisualRoot/HitTip")',
        "  hitTip!: Node2D;",
        "",
        "  describe(tag: string): string {",
        "    return `${tag}:${this.owner.getName()}:tip=${this.hitTip !== null}`;",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    // ScoreBoard.ts
    fs.writeFileSync(
      path.join(scriptDir, "ScoreBoard.ts"),
      [
        'import { Control, GodotBehaviour, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "ScoreBoard", base: "Control" })',
        "export class ScoreBoard extends GodotBehaviour<Control> {",
        "  private total = 0;",
        "",
        "  addPoints(points: number): number {",
        "    this.total += points;",
        "    return this.total;",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    // WorldCoordinator.ts, EnemyUnit.ts, WeaponSubComp.ts
    fs.writeFileSync(
      path.join(scriptDir, "WorldCoordinator.ts"),
      [
        'import { GodotBehaviour, Node, Node2D, gdclass } from "godottsx/godot";',
        "",
        "export abstract class BaseUnit extends GodotBehaviour<Node2D> {",
        "  abstract getUnitCode(): string;",
        "}",
        "",
        '@gdclass({ name: "WorldCoordinator", base: "Node" })',
        "export class WorldCoordinator extends GodotBehaviour<Node> {",
        '  readonly worldName = "Arena01";',
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(scriptDir, "EnemyUnit.ts"),
      [
        'import { gdclass } from "godottsx/godot";',
        'import { BaseUnit } from "./WorldCoordinator";',
        "",
        '@gdclass({ name: "EnemyUnit", base: "Node2D" })',
        "export class EnemyUnit extends BaseUnit {",
        "  getUnitCode(): string {",
        "    return this.owner.getName();",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(scriptDir, "WeaponSubComp.ts"),
      [
        'import { GodotBehaviour, Node, gdclass } from "godottsx/godot";',
        'import { WorldCoordinator } from "./WorldCoordinator";',
        "",
        '@gdclass({ name: "WeaponSubComp", base: "Node" })',
        "export class WeaponSubComp extends GodotBehaviour<Node> {",
        "  queryWorldFromChild(): string {",
        "    const world = this.getScriptInstance(this.owner.getParent()?.getParent(), WorldCoordinator);",
        '    return world ? world.worldName : "missing";',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(scriptDir, "SignalEmitter.ts"),
      [
        'import { GodotBehaviour, Node, gdclass, gdsignal } from "godottsx/godot";',
        "",
        "type EmitterSignals = { ping: [seq: number, tag: string] };",
        "",
        '@gdclass({ name: "SignalEmitter", base: "Node" })',
        '@gdsignal("ping", ["seq:int", "tag:string"])',
        "export class SignalEmitter extends GodotBehaviour<Node, EmitterSignals> {",
        "  firePing(seq: number, tag: string): void {",
        '    this.emitSignal("ping", seq, tag);',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    // ErgonomicsPanel.ts using pure Godot native APIs (ResourceLoader.load, PackedScene.instantiate, this.owner.addChild, asScript) + pure bridge decorators
    fs.writeFileSync(
      path.join(scriptDir, "ErgonomicsPanel.ts"),
      [
        'import { Control, GodotBehaviour, Label, PackedScene, ResourceLoader, Timer, asScript, gdclass, gdcomp, gdnode } from "godottsx/godot";',
        'import { BulletItem } from "./BulletItem";',
        'import { ScoreBoard } from "./ScoreBoard";',
        'import { WeaponSubComp } from "./WeaponSubComp";',
        'import { BaseUnit, WorldCoordinator } from "./WorldCoordinator";',
        "",
        '@gdclass({ name: "ErgonomicsPanel", base: "Control" })',
        "export class ErgonomicsPanel extends GodotBehaviour<Control> {",
        '  @gdnode("Header/TitleLabel")',
        "  titleLabel!: Label;",
        "",
        "  @gdnode()",
        "  DirectStatus!: Label;",
        "",
        '  @gdcomp(ScoreBoard, "../ScoreHudNode")',
        "  scoreBoard!: ScoreBoard;",
        "",
        "  private repeatTicks = 0;",
        "  private receivedPings: string[] = [];",
        "",
        "  async _ready(): Promise<void> {",
        '    const viaNativeOwner = this.owner.getNodeOrNull<Label>("Header/TitleLabel");',
        '    const missing = this.$<Label>("Does/Not/Exist");',
        '    console.log("ergo_nodes:" + JSON.stringify({',
        "      titleText: this.titleLabel?.getText(),",
        "      directText: this.DirectStatus?.getText(),",
        "      sameRef: viaNativeOwner !== null && this.titleLabel !== null,",
        "      missingIsNull: missing === null,",
        "    }));",
        "",
        "    const s1 = this.scoreBoard.addPoints(25);",
        '    const weapon = this.getScriptInstance(this.$("WeaponNode"), WeaponSubComp);',
        "    const worldNode = this.owner.getParent();",
        "    const units: BaseUnit[] = [];",
        "    for (let i = 0; worldNode && i < worldNode.getChildCount(); ++i) {",
        "      const unit = this.getScriptInstance(worldNode.getChild(i), BaseUnit);",
        "      if (unit) units.push(unit);",
        "    }",
        "",
        "    // Native Godot ResourceLoader + PackedScene.instantiate() + pure bridge cast asScript()",
        '    const prefab = ResourceLoader.load("res://scenes/bullet_prefab.tscn") as unknown as PackedScene;',
        "    const bulletNode = prefab.instantiate();",
        "    this.owner.addChild(bulletNode);",
        "    const bulletTs = asScript(bulletNode, BulletItem);",
        '    console.log("ergo_comp:" + JSON.stringify({',
        "      scoreAfterFirst: s1,",
        "      worldViaWeapon: weapon?.queryWorldFromChild(),",
        "      unitCodes: units.map((u) => u.getUnitCode()).sort(),",
        '      bulletDesc: bulletTs?.describe("nativeInstantiate"),',
        "    }));",
        "",
        "    this.context.setTimeout?.(() => {",
        '      console.log("ergo_once_fired");',
        "    }, 10);",
        '    const timer = this.$<Timer>("RepeatTimer")!;',
        '    this.listenSignal(timer, "timeout", () => {',
        "      this.repeatTicks += 1;",
        '      console.log("ergo_repeat:" + this.repeatTicks);',
        "      if (this.repeatTicks === 3) timer.stop();",
        "    });",
        "    timer.start(0.01);",
        "    await this.wait(0.025);",
        '    console.log("ergo_wait_resumed:" + this.repeatTicks);',
        "  }",
        "",
        "  bindEmitter(emitterNode: unknown): void {",
        '    this.listenSignal<[number, string]>(emitterNode, "ping", (seq, tag) => {',
        "      this.receivedPings.push(`${tag}#${seq}`);",
        '      console.log("ergo_ping:" + JSON.stringify({ list: this.receivedPings }));',
        "    });",
        "  }",
        "",
        "  logSummary(): void {",
        "    const nextScore = this.scoreBoard.addPoints(10);",
        '    console.log("ergo_summary:v1:" + (this.titleLabel?.getText() ?? "") + ":score=" + nextScore);',
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    fs.writeFileSync(
      path.join(scriptDir, "DoomedWaiter.ts"),
      [
        'import { GodotBehaviour, Node, gdclass } from "godottsx/godot";',
        "",
        '@gdclass({ name: "DoomedWaiter", base: "Node" })',
        "export class DoomedWaiter extends GodotBehaviour<Node> {",
        "  async beginLongWait(): Promise<void> {",
        "    this.context.setTimeout?.(() => {",
        '      console.log("ERROR_DOOMED_ONCE_LEAKED");',
        "    }, 60);",
        "    await this.wait(0.06);",
        '    console.log("ERROR_DOOMED_WAIT_LEAKED");',
        "  }",
        "",
        "  bindPostReadyEmitter(emitterNode: unknown): void {",
        '    this.listenSignal<[number, string]>(emitterNode, "ping", (seq, tag) => {',
        '      console.log("doomed_ping:" + tag + "#" + seq);',
        "    });",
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

    if (bindingProfile === "compact") {
      const tscCheck = spawnSync(
        process.execPath,
        [path.join(root, "node_modules/typescript/bin/tsc"), "-p", path.join(projectDir, "tsconfig.json"), "--noEmit"],
        { cwd: root, encoding: "utf8" },
      );
      assert.equal(tscCheck.status, 0, `Test project failed strict tsc check:\n${tscCheck.stdout}\n${tscCheck.stderr}`);
    }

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

    const hmrPatchHelper = path.join(projectDir, "patch-panel.cjs").replace(/\\/g, "/");
    fs.writeFileSync(
      hmrPatchHelper,
      [
        'const fs = require("node:fs");',
        'const cp = require("node:child_process");',
        "const [cliPath, projDir, profile, boardTsPath, boardJsPath, panelTsPath, panelJsPath] = process.argv.slice(2);",
        "fs.writeFileSync(boardTsPath, [",
        '  \'import { Control, GodotBehaviour, gdclass } from "godottsx/godot";\',',
        '  \'@gdclass({ name: "ScoreBoard", base: "Control" })\',',
        '  "export class ScoreBoard extends GodotBehaviour<Control> {",',
        '  "  private total = 0;",',
        '  "  addPoints(points: number): number {",',
        '  "    this.total += points * 10;",',
        '  "    return this.total;",',
        '  "  }",',
        '  "}",',
        '  ""',
        '].join("\\n"), "utf8");',
        "fs.writeFileSync(panelTsPath, [",
        '  \'import { Control, GodotBehaviour, Label, gdclass, gdcomp, gdnode } from "godottsx/godot";\',',
        '  \'import { ScoreBoard } from "./ScoreBoard";\',',
        '  \'@gdclass({ name: "ErgonomicsPanel", base: "Control" })\',',
        '  "export class ErgonomicsPanel extends GodotBehaviour<Control> {",',
        '  \'  @gdnode("Header/TitleLabel")\',',
        '  "  titleLabel!: Label;",',
        '  \'  @gdnode("LateChild")\',',
        '  "  lateChild!: Label;",',
        '  \'  @gdcomp(ScoreBoard, "../ScoreHudNode")\',',
        '  "  scoreBoard!: ScoreBoard;",',
        '  "  logSummary(): void {",',
        '  "    const nextScore = this.scoreBoard.addPoints(10);",',
        '  \'    console.log("ergo_summary:v2:" + (this.titleLabel?.getText() ?? "") + "|" + (this.lateChild?.getText() ?? "") + ":score=" + nextScore);\',',
        '  "  }",',
        '  "}",',
        '  ""',
        '].join("\\n"), "utf8");',
        "const future = new Date(Date.now() + 3000);",
        "fs.utimesSync(boardTsPath, future, future);",
        "fs.utimesSync(panelTsPath, future, future);",
        'const r = cp.spawnSync(process.execPath, [cliPath, "bundle", "--project", projDir, "--profile", profile, "--silent"], { encoding: "utf8" });',
        "if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }",
        "fs.utimesSync(boardJsPath, future, future);",
        "fs.utimesSync(panelJsPath, future, future);",
      ].join("\n"),
      "utf8",
    );

    const nodeExec = process.execPath.replace(/\\/g, "/");
    const cliAbs = cli.replace(/\\/g, "/");
    const projAbs = projectDir.replace(/\\/g, "/");
    const boardTsAbs = path.join(scriptDir, "ScoreBoard.ts").replace(/\\/g, "/");
    const boardJsAbs = path.join(projectDir, "bundle/scripts/ts/ScoreBoard.js").replace(/\\/g, "/");
    const panelTsAbs = path.join(scriptDir, "ErgonomicsPanel.ts").replace(/\\/g, "/");
    const panelJsAbs = path.join(projectDir, "bundle/scripts/ts/ErgonomicsPanel.js").replace(/\\/g, "/");

    fs.writeFileSync(
      path.join(projectDir, "run.gd"),
      [
        "extends SceneTree",
        "",
        "func _init() -> void:",
        '\tcall_deferred("_run")',
        "",
        "func _pump(frames: int, sleep_ms: int = 12) -> void:",
        "\tfor _i in range(frames):",
        "\t\tOS.delay_msec(sleep_ms)",
        "\t\tawait process_frame",
        "",
        "func _run() -> void:",
        '\tvar world_script: Script = ResourceLoader.load("res://scripts/ts/WorldCoordinator.ts")',
        '\tvar board_script: Script = ResourceLoader.load("res://scripts/ts/ScoreBoard.ts")',
        '\tvar enemy_script: Script = ResourceLoader.load("res://scripts/ts/EnemyUnit.ts")',
        '\tvar weapon_script: Script = ResourceLoader.load("res://scripts/ts/WeaponSubComp.ts")',
        '\tvar emitter_script: Script = ResourceLoader.load("res://scripts/ts/SignalEmitter.ts")',
        '\tvar panel_script: Script = ResourceLoader.load("res://scripts/ts/ErgonomicsPanel.ts")',
        '\tvar doomed_script: Script = ResourceLoader.load("res://scripts/ts/DoomedWaiter.ts")',
        "\tassert(world_script != null and board_script != null and emitter_script != null and panel_script != null and doomed_script != null)",
        "",
        "\tvar world_node := Node.new()",
        '\tworld_node.name = "WorldNode"',
        "\tworld_node.set_script(world_script)",
        "\troot.add_child(world_node)",
        "",
        "\tvar score_node := Control.new()",
        '\tscore_node.name = "ScoreHudNode"',
        "\tscore_node.set_script(board_script)",
        "\tworld_node.add_child(score_node)",
        "",
        "\tvar enemy_a := Node2D.new()",
        '\tenemy_a.name = "OrcAlpha"',
        "\tenemy_a.set_script(enemy_script)",
        "\tworld_node.add_child(enemy_a)",
        "\tvar enemy_b := Node2D.new()",
        '\tenemy_b.name = "GoblinBeta"',
        "\tenemy_b.set_script(enemy_script)",
        "\tworld_node.add_child(enemy_b)",
        "",
        "\tvar emitter := Node.new()",
        "\temitter.set_script(emitter_script)",
        "\tworld_node.add_child(emitter)",
        "",
        "\tvar panel := Control.new()",
        "\tvar header := Control.new()",
        '\theader.name = "Header"',
        "\tvar title_lbl := Label.new()",
        '\ttitle_lbl.name = "TitleLabel"',
        '\ttitle_lbl.text = "HelloNode"',
        "\theader.add_child(title_lbl)",
        "\tpanel.add_child(header)",
        "\tvar direct_lbl := Label.new()",
        '\tdirect_lbl.name = "DirectStatus"',
        '\tdirect_lbl.text = "ReadyOK"',
        "\tpanel.add_child(direct_lbl)",
        "\tvar late_lbl := Label.new()",
        '\tlate_lbl.name = "LateChild"',
        '\tlate_lbl.text = "HotNodeOK"',
        "\tpanel.add_child(late_lbl)",
        "\tvar weapon_node := Node.new()",
        '\tweapon_node.name = "WeaponNode"',
        "\tweapon_node.set_script(weapon_script)",
        "\tpanel.add_child(weapon_node)",
        "\tvar repeat_timer := Timer.new()",
        '\trepeat_timer.name = "RepeatTimer"',
        "\tpanel.add_child(repeat_timer)",
        "\tpanel.set_script(panel_script)",
        "\tworld_node.add_child(panel)",
        "",
        "\tvar doomed := Node.new()",
        "\tdoomed.set_script(doomed_script)",
        "\tworld_node.add_child(doomed)",
        "",
        "\tvar ts_lang: Object = null",
        "\tfor i in range(Engine.get_script_language_count()):",
        "\t\tvar cand := Engine.get_script_language(i)",
        '\t\tif cand != null and cand.get_class() == "GodotTSXScriptLanguage":',
        "\t\t\tts_lang = cand",
        "\tassert(ts_lang != null)",
        '\tvar rt: Object = ts_lang.call("get_default_runtime")',
        "\tassert(rt != null)",
        '\trt.call("set_hot_reload_watch_enabled", true, 0)',
        "",
        "\tawait process_frame",
        '\tpanel.call("bindEmitter", emitter)',
        '\tdoomed.call("bindPostReadyEmitter", emitter)',
        '\tdoomed.call("beginLongWait")',
        "",
        '\temitter.call("firePing", 1, "alpha")',
        "",
        "\tworld_node.remove_child(doomed)",
        "\tdoomed.free()",
        "",
        "\tawait _pump(10, 15)",
        "",
        '\temitter.call("firePing", 2, "beta")',
        "",
        '\tpanel.call("logSummary")',
        "\tvar out := []",
        `\tvar rc := OS.execute("${nodeExec}", PackedStringArray(["${hmrPatchHelper}", "${cliAbs}", "${projAbs}", "${bindingProfile}", "${boardTsAbs}", "${boardJsAbs}", "${panelTsAbs}", "${panelJsAbs}"]), out, true)`,
        '\tassert(rc == 0, "patch-panel failed: " + "\\n".join(out))',
        "\tawait _pump(6, 12)",
        '\tpanel.call("logSummary")',
        "",
        "\tworld_node.remove_child(panel)",
        "\tpanel.free()",
        '\temitter.call("firePing", 3, "gamma")',
        "\tawait process_frame",
        "",
        '\tvar entries: Array = rt.call("get_recent_console_entries")',
        "\tfor item in entries:",
        "\t\tif item is Dictionary:",
        '\t\t\tprint("TSLOG:" + String(item.get("message", "")))',
        "",
        "\troot.remove_child(world_node)",
        "\tworld_node.free()",
        '\tprint("ERGONOMICS_ALL_OK")',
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
    const combined = `${run.stdout || ""}\n${run.stderr || ""}`;
    assert.equal(run.status, 0, `Godot exited ${run.status}:\n${combined}`);
    assert.doesNotMatch(
      combined,
      /(?:^|\n)SCRIPT ERROR:|Leaked instance:|ObjectDB instances leaked|ERROR_DOOMED_ONCE_LEAKED|ERROR_DOOMED_WAIT_LEAKED/u,
      `Unexpected runtime error or leak:\n${combined}`,
    );
    assert.match(combined, /ERGONOMICS_ALL_OK/, `Missing ERGONOMICS_ALL_OK:\n${combined}`);

    const nodesMatch = combined.match(/TSLOG:ergo_nodes:(\{[^\r\n]+\})/);
    assert.ok(nodesMatch, `Missing ergo_nodes log:\n${combined}`);
    assert.deepEqual(JSON.parse(nodesMatch[1]), {
      titleText: "HelloNode",
      directText: "ReadyOK",
      sameRef: true,
      missingIsNull: true,
    });

    const compMatch = combined.match(/TSLOG:ergo_comp:(\{[^\r\n]+\})/);
    assert.ok(compMatch, `Missing ergo_comp log:\n${combined}`);
    assert.deepEqual(JSON.parse(compMatch[1]), {
      scoreAfterFirst: 25,
      worldViaWeapon: "Arena01",
      unitCodes: ["GoblinBeta", "OrcAlpha"],
      bulletDesc: "nativeInstantiate:BulletRoot:tip=true",
    });

    const doomedPings = [...combined.matchAll(/TSLOG:doomed_ping:([^\r\n]+)/g)].map((m) => m[1].trim());
    assert.deepEqual(doomedPings, ["alpha#1"]);
    const panelPingMatches = [...combined.matchAll(/TSLOG:ergo_ping:(\{[^\r\n]+\})/g)].map((m) => JSON.parse(m[1]).list);
    assert.deepEqual(panelPingMatches, [["alpha#1"], ["alpha#1", "beta#2"]]);

    assert.match(combined, /TSLOG:ergo_summary:v1:HelloNode:score=35/, `Missing pre-HMR summary:\n${combined}`);
    assert.match(combined, /TSLOG:ergo_summary:v2:HelloNode\|HotNodeOK:score=135/, `Live HMR @gdcomp/@gdnode failed:\n${combined}`);

    console.log(`[PASS] v8-ts-ergonomics-and-intellisense-regression (${bindingProfile})`);
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

(async () => {
  for (const variant of ["compact", "speed"]) {
    await runErgonomicsScenario(variant);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
