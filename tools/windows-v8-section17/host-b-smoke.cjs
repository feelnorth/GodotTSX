#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  exportHostBPackage,
  inspectHostB,
  inspectSpeedReleaseRuntime,
  sha256File,
  verifyExecutableShaBeforeAndAfter,
  writeCSharpProjectScaffolding,
} = require("./host-b-config.cjs");
const { syncBinariesAndEditor, runBundleOnce } = require("../godottsx-cli/godottsx-cli.cjs");
const { installWindowsEmbeddedRuntime, listPckEntries } = require("../../tests/helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultOutRoot = path.join(root, ".generated-checks", "windows-v8-section17", "host-b-smoke");

function assertCleanGodotOutput(logText, label) {
  assert.doesNotMatch(
    logText,
    /(?:^|\r?\n)(?:SCRIPT ERROR:|ERROR:|Fatal error|Check failed:)|ObjectDB instances leaked|Resources still in use/u,
    `${label} 输出包含错误或泄漏:\n${logText}`,
  );
}

function runExportedHostBSmoke(exportExePath, expectedHostSha256, resultPath, extraEnv = {}) {
  fs.rmSync(resultPath, { force: true });
  const userHome = path.join(path.dirname(resultPath), "user-home");
  fs.mkdirSync(userHome, { recursive: true });
  const env = {
    ...process.env,
    APPDATA: userHome,
    LOCALAPPDATA: userHome,
    USERPROFILE: userHome,
    SEC17_SMOKE_RESULT: resultPath,
    ...extraEnv,
  };
  delete env.GODOTTSX_INSPECTOR_PORT;
  delete env.GODOTTSX_INSPECTOR_WAIT;

  const { outcome, hostIntegrity } = verifyExecutableShaBeforeAndAfter(
    exportExePath,
    expectedHostSha256,
    () =>
      cp.spawnSync(exportExePath, ["--headless", "--quit-after", "120"], {
        cwd: path.dirname(exportExePath),
        env,
        encoding: "utf8",
        windowsHide: true,
        timeout: 120000,
      }),
  );
  const combinedLog = `${outcome.stdout || ""}\n${outcome.stderr || ""}`;
  fs.writeFileSync(`${resultPath}.log`, combinedLog, "utf8");
  assert.ifError(outcome.error);
  assert.equal(outcome.status, 0, `宿主 B 冒烟进程退出非 0 (${outcome.status}):\n${combinedLog}`);
  assertCleanGodotOutput(combinedLog, path.basename(exportExePath));
  assert.ok(fs.existsSync(resultPath), `宿主 B 冒烟未生成结果文件：${resultPath}`);
  const payload = JSON.parse(fs.readFileSync(resultPath, "utf8"));
  assert.equal(payload.debugBuild, false, `宿主 B 必须为 release 构建 (debugBuild=false): ${JSON.stringify(payload)}`);
  assert.equal(payload.smokeChecksum, 1042, `宿主 B 冒烟业务校验值不匹配: ${JSON.stringify(payload)}`);
  return {
    payload,
    hostIntegrity,
    logPath: `${resultPath}.log`,
  };
}

function smokeGdscript(hostB, workDir) {
  const projectDir = path.join(workDir, "gdscript-project");
  const exportDir = path.join(workDir, "gdscript-export");
  fs.rmSync(projectDir, { recursive: true, force: true });
  fs.mkdirSync(projectDir, { recursive: true });

  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="Section17HostBGdscriptSmoke"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Script" path="res://smoke_driver.gd" id="1"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "smoke_driver.gd"),
    [
      "extends Node",
      "",
      "signal tick_smoke(a: int, b: int)",
      "var _sig_acc: int = 0",
      "",
      "func _on_tick(a: int, b: int) -> void:",
      "\t_sig_acc += a + b",
      "",
      "func _ready() -> void:",
      '\tcall_deferred("_run_smoke")',
      "",
      "func _run_smoke() -> void:",
      "\tvar n := Node3D.new()",
      "\tadd_child(n)",
      "\tvar c := Node3D.new()",
      "\tn.add_child(c)",
      "\tconnect(\"tick_smoke\", _on_tick)",
      "\temit_signal(\"tick_smoke\", 19, 23)",
      "\tvar packed := PackedInt32Array()",
      "\tpacked.push_back(1000)",
      "\tvar checksum: int = int(packed[0]) + _sig_acc * int(n.get_child_count())",
      "\tn.remove_child(c)",
      "\tc.free()",
      "\tremove_child(n)",
      "\tn.free()",
      "\tvar out_path: String = OS.get_environment(\"SEC17_SMOKE_RESULT\")",
      "\tvar payload := {",
      '\t\t"engine": "gdscript",',
      '\t\t"host": "host-b-dotnet-release-template",',
      '\t\t"godotVersion": String(Engine.get_version_info().get("string", "")),',
      '\t\t"debugBuild": OS.is_debug_build(),',
      '\t\t"processId": OS.get_process_id(),',
      '\t\t"smokeChecksum": checksum,',
      '\t\t"timingStarted": false,',
      "\t}",
      "\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
      "\tf.store_string(JSON.stringify(payload, \"  \"))",
      "\tf.close()",
      "\tget_tree().quit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  const exported = exportHostBPackage({
    hostB,
    projectDir,
    exportDir,
    exeBaseName: "HostBGdscriptSmoke",
  });
  const run = runExportedHostBSmoke(
    exported.exportExePath,
    hostB.releaseTemplateExecutable.sha256,
    path.join(workDir, "gdscript-smoke-result.json"),
  );
  return { exported, ...run };
}

function smokeCSharp(hostB, workDir) {
  const assemblyName = "Sec17HostBCSharpSmoke";
  const projectDir = path.join(workDir, "csharp-project");
  const exportDir = path.join(workDir, "csharp-export");
  fs.rmSync(projectDir, { recursive: true, force: true });
  writeCSharpProjectScaffolding(projectDir, assemblyName, hostB.nupkgDir);

  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="${assemblyName}"`,
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6", "C#")',
      "",
      "[dotnet]",
      `project/assembly_name="${assemblyName}"`,
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      '[ext_resource type="Script" path="res://SmokeDriver.cs" id="1"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "SmokeDriver.cs"),
    [
      "using System;",
      "using Godot;",
      "using Godot.Collections;",
      "",
      "public partial class SmokeDriver : Node",
      "{",
      "    [Signal]",
      "    public delegate void TickSmokeEventHandler(long a, long b);",
      "",
      "    private long _sigAcc = 0;",
      "",
      "    private void OnTick(long a, long b)",
      "    {",
      "        _sigAcc += a + b;",
      "    }",
      "",
      "    public override void _Ready()",
      "    {",
      "        CallDeferred(MethodName.RunSmoke);",
      "    }",
      "",
      "    private void RunSmoke()",
      "    {",
      "        var n = new Node3D();",
      "        AddChild(n);",
      "        var c = new Node3D();",
      "        n.AddChild(c);",
      "        Connect(SignalName.TickSmoke, Callable.From<long, long>(OnTick));",
      "        EmitSignal(SignalName.TickSmoke, 19L, 23L);",
      "        int[] packed = new int[] { 1000 };",
      "        long checksum = packed[0] + _sigAcc * n.GetChildCount();",
      "        n.RemoveChild(c);",
      "        c.Free();",
      "        RemoveChild(n);",
      "        n.Free();",
      "",
      "        var payload = new Dictionary",
      "        {",
      '            ["engine"] = "csharp",',
      '            ["host"] = "host-b-dotnet-release-template",',
      '            ["godotVersion"] = Engine.GetVersionInfo()["string"].AsString(),',
      '            ["dotnetRuntimeVersion"] = System.Environment.Version.ToString(),',
      '            ["frameworkDescription"] = System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription,',
      '            ["debugBuild"] = OS.IsDebugBuild(),',
      '            ["processId"] = OS.GetProcessId(),',
      '            ["smokeChecksum"] = checksum,',
      '            ["timingStarted"] = false,',
      "        };",
      '        string outPath = OS.GetEnvironment("SEC17_SMOKE_RESULT");',
      "        using var f = FileAccess.Open(outPath, FileAccess.ModeFlags.Write);",
      '        f.StoreString(Json.Stringify(payload, "  "));',
      "        GetTree().Quit(0);",
      "    }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  const exported = exportHostBPackage({
    hostB,
    projectDir,
    exportDir,
    exeBaseName: "HostBCSharpSmoke",
    isCSharp: true,
    assemblyName,
  });
  const run = runExportedHostBSmoke(
    exported.exportExePath,
    hostB.releaseTemplateExecutable.sha256,
    path.join(workDir, "csharp-smoke-result.json"),
  );
  return { exported, ...run };
}

async function smokeGodotTSX(hostB, runtime, workDir) {
  const projectDir = path.join(workDir, "godottsx-project");
  const exportDir = path.join(workDir, "godottsx-export");
  fs.rmSync(projectDir, { recursive: true, force: true });
  fs.mkdirSync(projectDir, { recursive: true });

  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="Section17HostBGodotTSXSmoke"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "main.tscn"),
    [
      "[gd_scene load_steps=3 format=3]",
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://SmokeProbe.ts" id="2"]',
      '[node name="Main" type="Node"]',
      'script = ExtResource("1")',
      '[node name="Probe" type="Node3D" parent="."]',
      'script = ExtResource("2")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "SmokeProbe.ts"),
    [
      'import { gdclass, GodotBehaviour, Node3D, PackedInt32Array } from "godottsx/godot";',
      "",
      '@gdclass({ name: "SmokeProbe", base: "Node3D" })',
      "export class SmokeProbe extends GodotBehaviour<Node3D> {",
      "  private sigAcc = 0;",
      "  _ready(): void {",
      "    const main = this.getNativeNode<Node3D>().getParent()!;",
      '    this.listenSignal(main, "tick_smoke", (a: number, b: number) => {',
      "      this.sigAcc += Number(a) + Number(b);",
      "    });",
      "  }",
      "  computeChecksum(): number {",
      "    const host = this.getNativeNode<Node3D>();",
      "    const child = new Node3D();",
      "    host.addChild(child);",
      "    const packed = new PackedInt32Array();",
      "    packed.push(1000);",
      "    const count = Number(host.getChildCount());",
      "    const val = Number(packed.get(0)) + this.sigAcc * count;",
      "    packed.dispose();",
      "    host.removeChild(child);",
      "    child.free();",
      "    return val;",
      "  }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "driver.gd"),
    [
      "extends Node",
      "",
      "signal tick_smoke(a: int, b: int)",
      "",
      "func _ready() -> void:",
      '\tcall_deferred("_finish_smoke")',
      "",
      "func _resolve_godottsx_runtime() -> Object:",
      "\tfor i in range(Engine.get_script_language_count()):",
      "\t\tvar lang = Engine.get_script_language(i)",
      '\t\tif lang != null and lang.has_method("get_default_runtime"):',
      '\t\t\treturn lang.call("get_default_runtime")',
      "\treturn null",
      "",
      "func _finish_smoke() -> void:",
      '\temit_signal("tick_smoke", 19, 23)',
      '\tvar checksum: int = int($Probe.call("computeChecksum"))',
      "\tvar rt: Object = _resolve_godottsx_runtime()",
      "\tvar health: Dictionary = rt.call(\"get_runtime_health\") if rt != null else {}",
      "\tvar cdp_status: Dictionary = rt.call(\"get_cdp_inspector_status\") if rt != null else {}",
      "\tvar v8_info: Dictionary = health.get(\"quickjs\", {})",
      "\tvar debug_hook_dict: Dictionary = v8_info.get(\"v8InspectorDebugHook\", {})",
      "\tvar payload := {",
      '\t\t"engine": "godottsx",',
      '\t\t"bindingProfile": "speed",',
      '\t\t"host": "host-b-dotnet-release-template",',
      '\t\t"godotVersion": String(Engine.get_version_info().get("string", "")),',
      '\t\t"jsEngine": String(v8_info.get("engine", "")),',
      '\t\t"jsEngineVersion": String(v8_info.get("version", v8_info.get("engineVersion", ""))),',
      '\t\t"cdpActive": bool(cdp_status.get("active", false)),',
      '\t\t"debugHook": bool(debug_hook_dict.get("enabled", false)),',
      '\t\t"debugBuild": OS.is_debug_build(),',
      '\t\t"processId": OS.get_process_id(),',
      '\t\t"smokeChecksum": checksum,',
      '\t\t"timingStarted": false,',
      "\t}",
      '\tvar out_path: String = OS.get_environment("SEC17_SMOKE_RESULT")',
      "\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
      '\tf.store_string(JSON.stringify(payload, "  "))',
      "\tf.close()",
      "\tget_tree().quit(0)",
      "",
    ].join("\n"),
    "utf8",
  );

  const manifestRel = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(projectDir, manifestRel)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifestRel), path.join(projectDir, manifestRel));
  fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, ".godot/extension_list.cfg"), `res://${manifestRel}\n`, "utf8");
  fs.writeFileSync(path.join(projectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  syncBinariesAndEditor(projectDir, "speed");
  await runBundleOnce(projectDir, { profile: "speed", release: true, sourcemap: false, silent: true });

  const stagedRelDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  assert.equal(sha256File(stagedRelDll), runtime.sha256, "Staged GodotTSX speed release DLL SHA256 mismatch");

  const exported = exportHostBPackage({
    hostB,
    projectDir,
    exportDir,
    exeBaseName: "HostBGodotTSXSmoke",
    includeFilter: "bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    excludeFilter:
      "addons/godottsx_editor/**,addons/godottsx_runtime/bin/windows/debug/**,addons/godottsx_runtime/bin/**/*.lib,addons/godottsx_runtime/bin/**/*.exp",
  });
  const embedded = installWindowsEmbeddedRuntime(projectDir, exportDir);
  assert.equal(embedded.sha256, runtime.sha256);
  const pckEntries = listPckEntries(exported.exportPckPath);
  assert.ok(pckEntries.some((entry) => entry.path === "bundle/entry.js"), "Host B GodotTSX PCK 缺少 bundle/entry.js");

  const run = runExportedHostBSmoke(
    exported.exportExePath,
    hostB.releaseTemplateExecutable.sha256,
    path.join(workDir, "godottsx-smoke-result.json"),
  );
  assert.equal(run.payload.jsEngine, "v8");
  assert.equal(run.payload.cdpActive, false);
  assert.equal(run.payload.debugHook, false);
  return {
    exported,
    runtimeDllSha256: embedded.sha256,
    ...run,
  };
}

async function runHostBSmokeSuite(options = {}) {
  const outRoot = path.resolve(options.outRoot || defaultOutRoot);
  fs.mkdirSync(outRoot, { recursive: true });
  const hostB = inspectHostB({ verifyArchivesSha512: options.verifyArchivesSha512 !== false });
  const runtime = inspectSpeedReleaseRuntime();

  const gdscript = smokeGdscript(hostB, outRoot);
  const csharp = smokeCSharp(hostB, outRoot);
  const godottsx = await smokeGodotTSX(hostB, runtime, outRoot);

  const receipt = {
    schema: "godottsx-section17-host-b-untimed-smoke-v1",
    generatedAt: new Date().toISOString(),
    formalSamples: 0,
    timingStarted: false,
    hostB,
    godottsxRuntime: runtime,
    smokes: {
      godottsx: {
        executablePath: godottsx.exported.exportExePath,
        pckSha256: godottsx.exported.exportPckSha256,
        runtimeDllSha256: godottsx.runtimeDllSha256,
        hostIntegrity: godottsx.hostIntegrity,
        result: godottsx.payload,
      },
      csharp: {
        executablePath: csharp.exported.exportExePath,
        pckSha256: csharp.exported.exportPckSha256,
        hostIntegrity: csharp.hostIntegrity,
        result: csharp.payload,
      },
      gdscript: {
        executablePath: gdscript.exported.exportExePath,
        pckSha256: gdscript.exported.exportPckSha256,
        hostIntegrity: gdscript.hostIntegrity,
        result: gdscript.payload,
      },
    },
  };
  const receiptPath = path.join(outRoot, "receipt.json");
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        receiptPath,
        formalSamples: 0,
        hostBTemplateSha256: hostB.releaseTemplateExecutable.sha256,
        dotnetSdk: hostB.dotnet.sdkVersion,
        targetFramework: hostB.dotnet.targetFramework,
        godottsx: godottsx.payload,
        csharp: csharp.payload,
        gdscript: gdscript.payload,
      },
      null,
      2,
    ),
  );
  return { receiptPath, receipt };
}

module.exports = { runHostBSmokeSuite };

if (require.main === module) {
  runHostBSmokeSuite().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
