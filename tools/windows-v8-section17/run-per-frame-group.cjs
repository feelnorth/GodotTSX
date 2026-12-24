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
  stageRenamedHostA,
  verifyExecutableShaBeforeAndAfter,
  writeCSharpProjectScaffolding,
} = require("./host-b-config.cjs");
const {
  createGdscriptInterleaveClientSource,
  runInterleavedGroup,
} = require("../windows-v8-benchmark-core/interleaved-coordinator.cjs");
const {
  benchmarkSchedulingGdscript,
} = require("../windows-v8-benchmark-core/godottsx-runner.cjs");
const {
  bootstrapGeometricMeanUpperBound,
  geometricMean,
  oneSidedQuantile,
} = require("../windows-v8-benchmark-core/statistics.cjs");
const {
  resolveWindowsSchedulingPolicy,
} = require("../windows-v8-benchmark-core/windows-process-scheduling.cjs");
const {
  syncBinariesAndEditor,
  runBundleOnce,
} = require("../godottsx-cli/godottsx-cli.cjs");
const {
  installWindowsEmbeddedRuntime,
  listPckEntries,
} = require("../../tests/helpers/windows-embedded-runtime.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultBaseDir = path.join(root, ".generated-checks", "windows-v8-section17", "per-frame-group");

const FRAME_VARIANTS = Object.freeze([
  {
    id: "empty",
    title: "空 _process",
    expectedDeltaPerFrame: 0,
    requiresProcessActive: true,
  },
  {
    id: "method_call",
    title: "_process 调用引擎方法 (getProcessPriority2 / get_process_priority / GetProcessPriority)",
    expectedDeltaPerFrame: 7,
    requiresProcessActive: true,
  },
  {
    id: "signal_2arg",
    title: "每帧发出一次带两个整数参数的信号 (frame_tick(1, 6))，所有节点脚本方法均连接该信号",
    expectedDeltaPerFrame: 7,
    requiresProcessActive: false,
  },
]);
const FRAME_NODE_COUNTS = Object.freeze([1000, 4000]);
const FRAME_CELLS = Object.freeze(
  FRAME_VARIANTS.flatMap((v) =>
    FRAME_NODE_COUNTS.map((nodeCount) => ({
      cellId: `${v.id}_${nodeCount}`,
      variant: v.id,
      variantTitle: v.title,
      nodeCount,
      expectedDeltaPerFrame: v.expectedDeltaPerFrame,
      requiresProcessActive: v.requiresProcessActive,
    })),
  ),
);

const WARMUP_VALID_FRAMES = 360; // 30 chunks (390 engine frames), applied uniformly to all arms so .NET 8 TieredCompilation and V8 TurboFan reach steady state before measured chunk 1
const MEASURED_VALID_FRAMES = 180;
const CHUNK_VALID_FRAMES = 12; // + 1 discarded lead-in frame = 13 engine frames per chunk (< 1s for full 4-process rotation)
const WARMUP_CHUNKS = WARMUP_VALID_FRAMES / CHUNK_VALID_FRAMES; // 30
const MEASURED_CHUNKS = MEASURED_VALID_FRAMES / CHUNK_VALID_FRAMES; // 15
const FORMAL_GROUP_COUNT = 5;

function createPerFrameDriverGdscript() {
  return [
    "extends Node",
    "",
    "signal frame_tick(a: int, b: int)",
    "",
    "@export var empty_scene: PackedScene",
    "@export var method_scene: PackedScene",
    "@export var signal_scene: PackedScene",
    "",
    createGdscriptInterleaveClientSource(),
    "",
    `const WARM_FRAMES: int = ${WARMUP_VALID_FRAMES}`,
    `const SAMPLE_FRAMES: int = ${MEASURED_VALID_FRAMES}`,
    `const CHUNK_VALID: int = ${CHUNK_VALID_FRAMES}`,
    "const CHUNK_ENGINE_FRAMES: int = CHUNK_VALID + 1",
    "",
    "var mode: String = \"formal\"",
    "var variant: String = \"empty\"",
    "var node_count: int = 1000",
    "var out_path: String = \"\"",
    "var interleave: InterleaveClient = null",
    "var sched_pre: Dictionary = {}",
    "var debug_build: bool = false",
    "var cdp_active: bool = false",
    "var debug_hook: bool = false",
    "var js_engine_version: String = \"\"",
    "",
    "var need_chunk_token: bool = false",
    "var chunk_idx: int = 0",
    "var chunk_frame_in_block: int = 0",
    "var valid_frames: int = 0",
    "var executed_frames: int = 0",
    "var first_usec: int = 0",
    "var callback_usec := PackedInt64Array()",
    "var untimed_target_frames: int = 4",
    "var finished_done: bool = false",
    "",
    "func _resolve_godottsx_runtime() -> Object:",
    "\tfor i in range(Engine.get_script_language_count()):",
    "\t\tvar lang = Engine.get_script_language(i)",
    '\t\tif lang != null and lang.has_method("get_default_runtime"):',
    '\t\t\treturn lang.call("get_default_runtime")',
    "\treturn null",
    "",
    "func _ready() -> void:",
    '\tmode = OS.get_environment("SEC17_FRAME_MODE")',
    '\tvariant = OS.get_environment("SEC17_FRAME_VARIANT")',
    '\tnode_count = int(OS.get_environment("SEC17_FRAME_NODES"))',
    '\tout_path = OS.get_environment("SEC17_FRAME_OUTPUT")',
    '\tif out_path.is_empty() or (mode != "untimed" and mode != "formal") or node_count < 1:',
    '\t\tpush_error("Invalid per-frame environment settings")',
    "\t\tget_tree().quit(2)",
    "\t\treturn",
    '\tif int(ProjectSettings.get_setting("application/run/low_processor_mode_sleep_usec")) != 0:',
    '\t\tpush_error("low_processor_mode_sleep_usec must be 0")',
    "\t\tget_tree().quit(3)",
    "\t\treturn",
    "\tdebug_build = OS.is_debug_build()",
    "\tif debug_build:",
    '\t\tpush_error("Per-frame benchmark requires release host (debugBuild=false)")',
    "\t\tget_tree().quit(10)",
    "\t\treturn",
    '\tif not OS.get_environment("GODOTTSX_INSPECTOR_PORT").is_empty():',
    '\t\tpush_error("GODOTTSX_INSPECTOR_PORT must not be set during per-frame benchmark")',
    "\t\tget_tree().quit(11)",
    "\t\treturn",
    "\tsched_pre = _capture_windows_process_scheduling(true)",
    "\tif sched_pre.is_empty():",
    "\t\tget_tree().quit(5)",
    "\t\treturn",
    "\tinterleave = InterleaveClient.open_from_env()",
    "\tif interleave != null:",
    '\t\tif not interleave.wait_token(0x53, "init-start"):',
    "\t\t\tget_tree().quit(6)",
    "\t\t\treturn",
    "\tvar scenes := {",
    '\t\t"empty": empty_scene,',
    '\t\t"method_call": method_scene,',
    '\t\t"signal_2arg": signal_scene,',
    "\t}",
    "\tvar scene: PackedScene = scenes.get(variant, null)",
    "\tif scene == null:",
    '\t\tpush_error("Unknown per-frame variant: " + variant)',
    "\t\tget_tree().quit(4)",
    "\t\treturn",
    "\tfor _i in range(node_count):",
    "\t\t$Nodes.add_child(scene.instantiate())",
    "\tvar rt: Object = _resolve_godottsx_runtime()",
    "\tif rt != null:",
    '\t\tvar health: Dictionary = rt.call("get_runtime_health")',
    '\t\tvar cdp: Dictionary = rt.call("get_cdp_inspector_status")',
    '\t\tvar v8_info: Dictionary = health.get("quickjs", {})',
    '\t\tcdp_active = bool(cdp.get("active", false))',
    '\t\tdebug_hook = bool(v8_info.get("v8InspectorDebugHook", {}).get("enabled", false))',
    '\t\tjs_engine_version = String(v8_info.get("version", v8_info.get("engineVersion", "")))',
    "\t\tif cdp_active or debug_hook:",
    '\t\t\tpush_error("CDP or V8 inspector debug hook is active during per-frame benchmark")',
    "\t\t\tget_tree().quit(12)",
    "\t\t\treturn",
    "\tif interleave != null:",
    "\t\tinterleave.send_byte(0x49)",
    "\t\tneed_chunk_token = true",
    "",
    "func _process(_delta: float) -> void:",
    "\tif finished_done:",
    "\t\treturn",
    '\tif mode == "formal" and interleave != null and need_chunk_token:',
    '\t\tif not interleave.wait_token(0x47, "chunk-go"):',
    "\t\t\tfinished_done = true",
    "\t\t\tget_tree().quit(7)",
    "\t\t\treturn",
    "\t\tneed_chunk_token = false",
    '\tif mode == "formal":',
    "\t\tfirst_usec = Time.get_ticks_usec()",
    "\texecuted_frames += 1",
    "\tchunk_frame_in_block += 1",
    '\tif variant == "signal_2arg":',
    "\t\tframe_tick.emit(1, 6)",
    "",
    "func end_frame() -> void:",
    "\tif finished_done:",
    "\t\treturn",
    '\tif mode == "untimed":',
    "\t\tif executed_frames >= untimed_target_frames:",
    "\t\t\t_finalize_and_quit()",
    "\t\treturn",
    "\tvar finish_usec: int = Time.get_ticks_usec()",
    "\tvar discard_first_of_chunk: bool = (interleave != null and chunk_frame_in_block == 1)",
    "\tif not discard_first_of_chunk:",
    "\t\tvalid_frames += 1",
    "\t\tif valid_frames > WARM_FRAMES:",
    "\t\t\tcallback_usec.push_back(finish_usec - first_usec)",
    "\tif interleave != null and chunk_frame_in_block == CHUNK_ENGINE_FRAMES:",
    "\t\tinterleave.send_step_done(chunk_idx)",
    "\t\tchunk_idx += 1",
    "\t\tchunk_frame_in_block = 0",
    "\t\tneed_chunk_token = true",
    "\tif valid_frames >= WARM_FRAMES + SAMPLE_FRAMES:",
    "\t\t_finalize_and_quit()",
    "",
    "func _finalize_and_quit() -> void:",
    "\tfinished_done = true",
    "\tif interleave != null:",
    '\t\tif not interleave.wait_token(0x43, "cleanup-go"):',
    "\t\t\tget_tree().quit(8)",
    "\t\t\treturn",
    "\tvar expected_delta: int = 0 if variant == \"empty\" else 7",
    "\tvar expected_sum: int = executed_frames * expected_delta",
    "\tvar expect_proc: bool = (variant != \"signal_2arg\")",
    "\tvar verified: int = 0",
    "\tfor child in $Nodes.get_children():",
    "\t\tvar proc_ok: bool = (child.is_processing() == expect_proc)",
    "\t\tvar prio_ok: bool = (child.get_process_priority() == 7)",
    "\t\tvar sum_val: int = int(child.call(\"readSum\"))",
    "\t\tif proc_ok and prio_ok and sum_val == expected_sum:",
    "\t\t\tverified += 1",
    "\tif verified != node_count:",
    '\t\tpush_error("Per-frame node verification mismatch: %d != %d (expected_sum=%d)" % [verified, node_count, expected_sum])',
    "\t\tget_tree().quit(13)",
    "\t\treturn",
    "\tvar sched_post: Dictionary = _capture_windows_process_scheduling(false)",
    "\tvar samples_out: Array = []",
    "\tfor v in callback_usec:",
    "\t\tsamples_out.push_back(int(v))",
    "\tvar payload := {",
    '\t\t"mode": mode,',
    '\t\t"variant": variant,',
    '\t\t"nodeCount": node_count,',
    '\t\t"verifiedNodes": verified,',
    '\t\t"expectedNodeSum": expected_sum,',
    '\t\t"executedEngineFrames": executed_frames,',
    '\t\t"validFrames": valid_frames,',
    '\t\t"chunkValidFrames": CHUNK_VALID,',
    '\t\t"discardedChunkLeadFrames": executed_frames - valid_frames if mode == "formal" else 0,',
    '\t\t"timingCollected": mode == "formal",',
    '\t\t"callbackUsec": samples_out,',
    '\t\t"debugBuild": debug_build,',
    '\t\t"cdpActive": cdp_active,',
    '\t\t"debugHook": debug_hook,',
    '\t\t"jsEngineVersion": js_engine_version,',
    '\t\t"godotVersion": String(Engine.get_version_info().get("string", "")),',
    '\t\t"processId": OS.get_process_id(),',
    '\t\t"headlessSleepUsec": int(ProjectSettings.get_setting("application/run/low_processor_mode_sleep_usec")),',
    '\t\t"processScheduling": {"pre": sched_pre, "post": sched_post},',
    "\t}",
    "\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
    "\tif f == null:",
    "\t\tget_tree().quit(14)",
    "\t\treturn",
    '\tf.store_string(JSON.stringify(payload, "  "))',
    "\tf.close()",
    "\tif interleave != null:",
    "\t\tif not interleave.finish_and_close():",
    "\t\t\tget_tree().quit(9)",
    "\t\t\treturn",
    "\tget_tree().quit(0)",
    "",
    benchmarkSchedulingGdscript(),
    "",
  ].join("\n");
}

function writeCommonPerFrameSceneFiles(projectDir, scriptPaths) {
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "driver.gd"), createPerFrameDriverGdscript(), "utf8");
  fs.writeFileSync(
    path.join(projectDir, "finish.gd"),
    ["extends Node", "", "func _process(_delta: float) -> void:", "\tget_parent().end_frame()", ""].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "launch_frame.gd"),
    [
      "extends SceneTree",
      "func _initialize() -> void:",
      '\tcall_deferred("_go")',
      "func _go() -> void:",
      '\tvar err := change_scene_to_file("res://main.tscn")',
      "\tif err != OK:",
      "\t\tpush_error(error_string(err))",
      "\t\tquit(1)",
      "",
    ].join("\n"),
    "utf8",
  );
  for (const [key, resPath] of Object.entries(scriptPaths)) {
    fs.writeFileSync(
      path.join(projectDir, `frame_${key}.tscn`),
      [
        "[gd_scene load_steps=2 format=3]",
        `[ext_resource type="Script" path="${resPath}" id="1"]`,
        '[node name="Model" type="Node3D"]',
        "process_priority = 7",
        'script = ExtResource("1")',
        "",
      ].join("\n"),
      "utf8",
    );
  }
  fs.writeFileSync(
    path.join(projectDir, "main.tscn"),
    [
      "[gd_scene load_steps=6 format=3]",
      '[ext_resource type="Script" path="res://driver.gd" id="1"]',
      '[ext_resource type="Script" path="res://finish.gd" id="2"]',
      '[ext_resource type="PackedScene" path="res://frame_empty.tscn" id="3"]',
      '[ext_resource type="PackedScene" path="res://frame_method_call.tscn" id="4"]',
      '[ext_resource type="PackedScene" path="res://frame_signal_2arg.tscn" id="5"]',
      '[node name="Main" type="Node"]',
      "process_priority = -10",
      'script = ExtResource("1")',
      'empty_scene = ExtResource("3")',
      'method_scene = ExtResource("4")',
      'signal_scene = ExtResource("5")',
      '[node name="Nodes" type="Node" parent="."]',
      '[node name="Finish" type="Node" parent="."]',
      "process_priority = 10",
      'script = ExtResource("2")',
      "",
    ].join("\n"),
    "utf8",
  );
}

function createFrameProjectGodotSource(appName, extraSections = []) {
  return [
    "config_version=5",
    "",
    "[application]",
    `config/name="${appName}"`,
    'run/main_scene="res://main.tscn"',
    "run/low_processor_mode_sleep_usec=0",
    ...extraSections,
    "",
    "[rendering]",
    'renderer/rendering_method="gl_compatibility"',
    "",
  ].join("\n");
}

async function stagePerFrameTargets(stageRoot) {
  fs.mkdirSync(stageRoot, { recursive: true });
  const hostA = stageRenamedHostA(path.join(stageRoot, "hosts"));
  const hostB = inspectHostB({ verifyArchivesSha512: false });
  const runtime = inspectSpeedReleaseRuntime();

  // 1. GDScript Per-Frame project (Host A --path & Host B exported)
  const gdProjectDir = path.join(stageRoot, "gdscript-project");
  const gdExportDir = path.join(stageRoot, "hostb-gdscript-export");
  fs.rmSync(gdProjectDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(gdProjectDir, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(gdProjectDir, "project.godot"),
    createFrameProjectGodotSource("Section17FrameGdscript", ['config/features=PackedStringArray("4.6")']),
    "utf8",
  );
  fs.writeFileSync(path.join(gdProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
  fs.writeFileSync(
    path.join(gdProjectDir, "FrameEmpty.gd"),
    ["extends Node3D", "func _process(_delta: float) -> void:", "\tpass", "func readSum() -> int:", "\treturn 0", ""].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(gdProjectDir, "FrameMethod.gd"),
    [
      "extends Node3D",
      "var sum: int = 0",
      "func _process(_delta: float) -> void:",
      "\tsum += get_process_priority()",
      "func readSum() -> int:",
      "\treturn sum",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(gdProjectDir, "FrameSignal.gd"),
    [
      "extends Node3D",
      "var sum: int = 0",
      "func _ready() -> void:",
      '\tget_parent().get_parent().connect("frame_tick", on_frame_tick)',
      "func on_frame_tick(a: int, b: int) -> void:",
      "\tsum += a + b",
      "func readSum() -> int:",
      "\treturn sum",
      "",
    ].join("\n"),
    "utf8",
  );
  writeCommonPerFrameSceneFiles(gdProjectDir, {
    empty: "res://FrameEmpty.gd",
    method_call: "res://FrameMethod.gd",
    signal_2arg: "res://FrameSignal.gd",
  });
  const hostBGdscript = exportHostBPackage({
    hostB,
    projectDir: gdProjectDir,
    exportDir: gdExportDir,
    exeBaseName: "HostBFrameGdscript",
  });

  // 2. GodotJS Per-Frame project (Host A only)
  const jsProjectDir = path.join(stageRoot, "godotjs-project");
  fs.rmSync(jsProjectDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(jsProjectDir, ".godot", "GodotJS"), { recursive: true });
  fs.writeFileSync(
    path.join(jsProjectDir, "project.godot"),
    createFrameProjectGodotSource("Section17FrameGodotJS", ['config/features=PackedStringArray("4.6")']),
    "utf8",
  );
  fs.writeFileSync(path.join(jsProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");
  const jsScripts = {
    FrameEmpty: [
      '"use strict";',
      'const { Node3D } = require("godot");',
      "class FrameEmpty extends Node3D {",
      "  _process(_delta) {}",
      "  readSum() { return 0; }",
      "}",
      "exports.default = FrameEmpty;",
      "",
    ].join("\n"),
    FrameMethod: [
      '"use strict";',
      'const { Node3D } = require("godot");',
      "class FrameMethod extends Node3D {",
      "  constructor() {",
      "    super();",
      "    this.sum = 0;",
      "  }",
      "  _process(_delta) {",
      "    this.sum += Number(this.process_priority);",
      "  }",
      "  readSum() { return this.sum; }",
      "}",
      "exports.default = FrameMethod;",
      "",
    ].join("\n"),
    FrameSignal: [
      '"use strict";',
      'const { Callable, Node3D } = require("godot");',
      "class FrameSignal extends Node3D {",
      "  constructor() {",
      "    super();",
      "    this.sum = 0;",
      "    this._cb = null;",
      "  }",
      "  _ready() {",
      "    const main = this.get_parent().get_parent();",
      "    this._cb = Callable.create((a, b) => this.onFrameTick(a, b));",
      '    main.connect("frame_tick", this._cb);',
      "  }",
      "  _exit_tree() {",
      "    const p = this.get_parent();",
      "    const main = p ? p.get_parent() : null;",
      '    if (main && this._cb && main.is_connected("frame_tick", this._cb)) {',
      '      main.disconnect("frame_tick", this._cb);',
      "    }",
      "    this._cb = null;",
      "  }",
      "  onFrameTick(a, b) {",
      "    this.sum += Number(a) + Number(b);",
      "  }",
      "  readSum() { return this.sum; }",
      "}",
      "exports.default = FrameSignal;",
      "",
    ].join("\n"),
  };
  for (const [cls, code] of Object.entries(jsScripts)) {
    fs.writeFileSync(path.join(jsProjectDir, `${cls}.ts`), code, "utf8");
    fs.writeFileSync(path.join(jsProjectDir, ".godot", "GodotJS", `${cls}.js`), code, "utf8");
  }
  writeCommonPerFrameSceneFiles(jsProjectDir, {
    empty: "res://.godot/GodotJS/FrameEmpty.js",
    method_call: "res://.godot/GodotJS/FrameMethod.js",
    signal_2arg: "res://.godot/GodotJS/FrameSignal.js",
  });

  // 3. C# Per-Frame project (Host B only)
  const csAssemblyName = "Sec17FrameCSharp";
  const csProjectDir = path.join(stageRoot, "csharp-project");
  const csExportDir = path.join(stageRoot, "hostb-csharp-export");
  fs.rmSync(csProjectDir, { recursive: true, force: true });
  writeCSharpProjectScaffolding(csProjectDir, csAssemblyName, hostB.nupkgDir);
  fs.writeFileSync(
    path.join(csProjectDir, "project.godot"),
    createFrameProjectGodotSource(csAssemblyName, [
      'config/features=PackedStringArray("4.6", "C#")',
      "",
      "[dotnet]",
      `project/assembly_name="${csAssemblyName}"`,
    ]),
    "utf8",
  );
  fs.writeFileSync(
    path.join(csProjectDir, "FrameEmpty.cs"),
    [
      "using Godot;",
      "public partial class FrameEmpty : Node3D",
      "{",
      "    public override void _Process(double delta) { }",
      "    public long readSum() => 0;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(csProjectDir, "FrameMethod.cs"),
    [
      "using Godot;",
      "public partial class FrameMethod : Node3D",
      "{",
      "    private long _sum = 0;",
      "    public override void _Process(double delta)",
      "    {",
      "        _sum += GetProcessPriority();",
      "    }",
      "    public long readSum() => _sum;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(csProjectDir, "FrameSignal.cs"),
    [
      "using Godot;",
      "public partial class FrameSignal : Node3D",
      "{",
      "    private long _sum = 0;",
      "    private Callable _cb;",
      "    public override void _Ready()",
      "    {",
      "        _cb = Callable.From<long, long>(OnFrameTick);",
      '        GetParent().GetParent().Connect("frame_tick", _cb);',
      "    }",
      "    public override void _ExitTree()",
      "    {",
      "        Node p = GetParent();",
      "        Node main = p?.GetParent();",
      '        if (main != null && main.IsConnected("frame_tick", _cb))',
      "        {",
      '            main.Disconnect("frame_tick", _cb);',
      "        }",
      "    }",
      "    public void OnFrameTick(long a, long b)",
      "    {",
      "        _sum += a + b;",
      "    }",
      "    public long readSum() => _sum;",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  writeCommonPerFrameSceneFiles(csProjectDir, {
    empty: "res://FrameEmpty.cs",
    method_call: "res://FrameMethod.cs",
    signal_2arg: "res://FrameSignal.cs",
  });
  const hostBCSharp = exportHostBPackage({
    hostB,
    projectDir: csProjectDir,
    exportDir: csExportDir,
    exeBaseName: "HostBFrameCSharp",
    isCSharp: true,
    assemblyName: csAssemblyName,
  });

  // 4. GodotTSX speed release Per-Frame project (Host A --path & Host B exported)
  const tsxProjectDir = path.join(stageRoot, "godottsx-project");
  const tsxExportDir = path.join(stageRoot, "hostb-godottsx-export");
  fs.rmSync(tsxProjectDir, { recursive: true, force: true });
  fs.mkdirSync(tsxProjectDir, { recursive: true });
  fs.writeFileSync(
    path.join(tsxProjectDir, "project.godot"),
    createFrameProjectGodotSource("Section17FrameGodotTSX", ['config/features=PackedStringArray("4.6")']),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "FrameEmpty.ts"),
    [
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      '@gdclass({ name: "FrameEmpty", base: "Node3D" })',
      "export class FrameEmpty extends GodotBehaviour<Node3D> {",
      "  _process(_delta: number): void {}",
      "  readSum(): number { return 0; }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "FrameMethod.ts"),
    [
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      '@gdclass({ name: "FrameMethod", base: "Node3D" })',
      "export class FrameMethod extends GodotBehaviour<Node3D> {",
      "  private sum = 0;",
      "  _process(_delta: number): void {",
      "    this.sum += Number(this.getNativeNode<Node3D>().getProcessPriority2());",
      "  }",
      "  readSum(): number { return this.sum; }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tsxProjectDir, "FrameSignal.ts"),
    [
      'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
      '@gdclass({ name: "FrameSignal", base: "Node3D" })',
      "export class FrameSignal extends GodotBehaviour<Node3D> {",
      "  private sum = 0;",
      "  _ready(): void {",
      "    const main = this.getNativeNode<Node3D>().getParent()!.getParent()!;",
      '    this.listenSignal(main, "frame_tick", (a: number, b: number) => this.onFrameTick(a, b));',
      "  }",
      "  onFrameTick(a: number, b: number): void {",
      "    this.sum += Number(a) + Number(b);",
      "  }",
      "  readSum(): number { return this.sum; }",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  writeCommonPerFrameSceneFiles(tsxProjectDir, {
    empty: "res://FrameEmpty.ts",
    method_call: "res://FrameMethod.ts",
    signal_2arg: "res://FrameSignal.ts",
  });

  const manifestRel = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(tsxProjectDir, manifestRel)), { recursive: true });
  fs.copyFileSync(path.join(root, "godot-js-bridge-demo", manifestRel), path.join(tsxProjectDir, manifestRel));
  fs.mkdirSync(path.join(tsxProjectDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(tsxProjectDir, ".godot/extension_list.cfg"), `res://${manifestRel}\n`, "utf8");
  fs.writeFileSync(path.join(tsxProjectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  syncBinariesAndEditor(tsxProjectDir, "speed");
  await runBundleOnce(tsxProjectDir, { profile: "speed", release: true, sourcemap: false, silent: true });
  assert.equal(
    sha256File(path.join(tsxProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")),
    runtime.sha256,
  );

  const hostBGodotTSX = exportHostBPackage({
    hostB,
    projectDir: tsxProjectDir,
    exportDir: tsxExportDir,
    exeBaseName: "HostBFrameGodotTSX",
    includeFilter: "bundle/**,*.ts,addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
    excludeFilter:
      "addons/godottsx_editor/**,addons/godottsx_runtime/bin/windows/debug/**,addons/godottsx_runtime/bin/**/*.lib,addons/godottsx_runtime/bin/**/*.exp",
  });
  const embedded = installWindowsEmbeddedRuntime(tsxProjectDir, tsxExportDir);
  assert.equal(embedded.sha256, runtime.sha256);
  const pckEntries = listPckEntries(hostBGodotTSX.exportPckPath);
  assert.ok(pckEntries.some((entry) => entry.path === "bundle/entry.js"));

  return {
    hostA,
    hostB,
    runtime,
    targets: {
      "host-a": {
        hostId: "host-a",
        expectedHostSha256: hostA.sha256,
        baselineEngine: "godotjs",
        godotjs: {
          command: hostA.renamedPath,
          args: ["--headless", "--max-fps", "0", "--path", jsProjectDir, "--script", "res://launch_frame.gd"],
          cwd: jsProjectDir,
          expectedHostSha256: hostA.sha256,
        },
        godottsx: {
          command: hostA.renamedPath,
          args: ["--headless", "--max-fps", "0", "--path", tsxProjectDir, "--script", "res://launch_frame.gd"],
          cwd: tsxProjectDir,
          expectedHostSha256: hostA.sha256,
          runtimeDllPath: path.join(tsxProjectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        gdscript: {
          command: hostA.renamedPath,
          args: ["--headless", "--max-fps", "0", "--path", gdProjectDir, "--script", "res://launch_frame.gd"],
          cwd: gdProjectDir,
          expectedHostSha256: hostA.sha256,
        },
      },
      "host-b": {
        hostId: "host-b",
        expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
        baselineEngine: "godottsx",
        godottsx: {
          command: hostBGodotTSX.exportExePath,
          args: ["--headless", "--max-fps", "0"],
          cwd: hostBGodotTSX.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBGodotTSX.exportPckSha256,
          runtimeDllPath: path.join(hostBGodotTSX.exportDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
        },
        csharp: {
          command: hostBCSharp.exportExePath,
          args: ["--headless", "--max-fps", "0"],
          cwd: hostBCSharp.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBCSharp.exportPckSha256,
        },
        gdscript: {
          command: hostBGdscript.exportExePath,
          args: ["--headless", "--max-fps", "0"],
          cwd: hostBGdscript.exportDir,
          expectedHostSha256: hostB.releaseTemplateExecutable.sha256,
          pckSha256: hostBGdscript.exportPckSha256,
        },
      },
    },
  };
}

function buildFrameEnv(outFile, mode, cell, policy) {
  const userHome = path.join(path.dirname(outFile), `user-${path.basename(outFile, ".json")}`);
  fs.mkdirSync(userHome, { recursive: true });
  const env = {
    ...process.env,
    APPDATA: userHome,
    LOCALAPPDATA: userHome,
    USERPROFILE: userHome,
    SEC17_FRAME_MODE: mode,
    SEC17_FRAME_VARIANT: cell.variant,
    SEC17_FRAME_NODES: String(cell.nodeCount),
    SEC17_FRAME_OUTPUT: outFile,
    GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
    GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
  };
  delete env.GODOTTSX_INSPECTOR_PORT;
  delete env.GODOTTSX_INSPECTOR_WAIT;
  return env;
}

function assertCleanFrameLog(logText, label) {
  assert.doesNotMatch(
    logText,
    /(?:^|\r?\n)(?:SCRIPT ERROR:|ERROR:|Fatal error|Check failed:)/u,
    `${label} 日志包含错误:\n${logText}`,
  );
}

async function runPerFrameAdmission(baseDir = defaultBaseDir) {
  const stageDir = path.join(baseDir, "staged");
  const admissionDir = path.join(baseDir, "admission");
  fs.rmSync(admissionDir, { recursive: true, force: true });
  fs.mkdirSync(admissionDir, { recursive: true });

  const staged = await stagePerFrameTargets(stageDir);
  const policy = resolveWindowsSchedulingPolicy();
  const checks = [];

  for (const [hostId, engines] of [
    ["host-a", ["godotjs", "godottsx", "gdscript"]],
    ["host-b", ["godottsx", "csharp", "gdscript"]],
  ]) {
    const hostTargets = staged.targets[hostId];
    for (const cell of FRAME_CELLS) {
      for (const engine of engines) {
        const spec = hostTargets[engine];
        const outFile = path.join(admissionDir, `${hostId}-${engine}-${cell.cellId}.json`);
        const env = buildFrameEnv(outFile, "untimed", cell, policy);
        const { outcome } = verifyExecutableShaBeforeAndAfter(
          spec.command,
          spec.expectedHostSha256,
          () =>
            cp.spawnSync(spec.command, spec.args, {
              cwd: spec.cwd,
              env,
              encoding: "utf8",
              windowsHide: true,
              timeout: 180000,
              maxBuffer: 16 * 1024 * 1024,
            }),
        );
        const logText = `${outcome.stdout || ""}\n${outcome.stderr || ""}`;
        fs.writeFileSync(`${outFile}.log`, logText, "utf8");
        assert.ifError(outcome.error);
        assert.equal(outcome.status, 0, `${hostId} ${engine} ${cell.cellId} 非计时准入失败:\n${logText}`);
        assertCleanFrameLog(logText, `${hostId} ${engine} ${cell.cellId}`);
        const parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
        assert.equal(parsed.debugBuild, false);
        assert.equal(parsed.cdpActive, false);
        assert.equal(parsed.debugHook, false);
        assert.equal(parsed.timingCollected, false);
        assert.equal(parsed.callbackUsec.length, 0);
        assert.equal(parsed.verifiedNodes, cell.nodeCount);
        assert.equal(parsed.expectedNodeSum, 4 * cell.expectedDeltaPerFrame);
        checks.push({
          hostId,
          engine,
          cellId: cell.cellId,
          variant: cell.variant,
          nodeCount: cell.nodeCount,
          verifiedNodes: parsed.verifiedNodes,
          expectedNodeSum: parsed.expectedNodeSum,
          debugBuild: parsed.debugBuild,
          cdpActive: parsed.cdpActive,
          debugHook: parsed.debugHook,
          processId: parsed.processId,
        });
      }
    }
  }

  const receipt = {
    schema: "godottsx-section17-per-frame-group-admission-v1",
    generatedAt: new Date().toISOString(),
    formalGroups: 0,
    formalProcesses: 0,
    formalSamples: 0,
    timingStarted: false,
    chunkProtocol: {
      warmupValidFrames: WARMUP_VALID_FRAMES,
      measuredValidFrames: MEASURED_VALID_FRAMES,
      chunkValidFrames: CHUNK_VALID_FRAMES,
      discardedLeadFramesPerChunk: 1,
      totalChunksPerCell: WARMUP_CHUNKS + MEASURED_CHUNKS,
    },
    cells: FRAME_CELLS,
    godottsxRuntimeSha256: staged.runtime.sha256,
    hostASha256: staged.hostA.sha256,
    hostBTemplateSha256: staged.hostB.releaseTemplateExecutable.sha256,
    untimedChecksCount: checks.length,
    checks,
  };
  const receiptPath = path.join(admissionDir, "receipt.json");
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        receiptPath,
        receiptSha256: sha256File(receiptPath),
        formalSamples: 0,
        untimedChecksPassed: checks.length,
      },
      null,
      2,
    ),
  );
  return { receiptPath, receipt };
}

function summarizeFrameSamples(callbackUsec, nodeCount) {
  assert.equal(callbackUsec.length, MEASURED_VALID_FRAMES, `Expected ${MEASURED_VALID_FRAMES} measured frames`);
  const values = callbackUsec.map((v) => Math.max(0.001, Number(v)));
  const meanUsec = values.reduce((a, b) => a + b, 0) / values.length;
  const p50Usec = oneSidedQuantile(values, 0.5);
  const p95Usec = oneSidedQuantile(values, 0.95);
  return {
    meanUsec,
    p50Usec,
    p95Usec,
    usecPerNode: meanUsec / nodeCount,
  };
}

async function executeInterleavedPerFrameGroups({
  baseDir = defaultBaseDir,
  hostId,
  mode, // "pilot" | "formal"
  runId,
}) {
  assert.ok(hostId === "host-a" || hostId === "host-b", `Unsupported hostId: ${hostId}`);
  assert.ok(mode === "pilot" || mode === "formal", `Unsupported mode: ${mode}`);
  const stageDir = path.join(baseDir, "staged");
  const staged = await stagePerFrameTargets(stageDir);
  const hostTargets = staged.targets[hostId];
  const policy = resolveWindowsSchedulingPolicy();

  const baseEngine = hostTargets.baselineEngine; // "godotjs" on host-a, "godottsx" on host-b
  const baseArmA = `${baseEngine}-a`;
  const baseArmB = `${baseEngine}-b`;

  const armDefs =
    mode === "pilot"
      ? [
          { armId: baseArmA, engine: baseEngine, spec: hostTargets[baseEngine] },
          { armId: baseArmB, engine: baseEngine, spec: hostTargets[baseEngine] },
        ]
      : hostId === "host-a"
        ? [
            { armId: "godotjs-a", engine: "godotjs", spec: hostTargets.godotjs },
            { armId: "godotjs-b", engine: "godotjs", spec: hostTargets.godotjs },
            { armId: "godottsx", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "gdscript", engine: "gdscript", spec: hostTargets.gdscript },
          ]
        : [
            { armId: "godottsx-a", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "godottsx-b", engine: "godottsx", spec: hostTargets.godottsx },
            { armId: "csharp", engine: "csharp", spec: hostTargets.csharp },
            { armId: "gdscript", engine: "gdscript", spec: hostTargets.gdscript },
          ];

  const groupCount = mode === "pilot" ? 1 : FORMAL_GROUP_COUNT;
  const resolvedRunId = runId || `${mode}-${hostId}-${Date.now()}`;
  const outDir = path.join(baseDir, "runs", resolvedRunId);
  assert.equal(fs.existsSync(outDir), false, `Refusing to overwrite existing run directory: ${outDir}`);
  fs.mkdirSync(outDir, { recursive: true });

  const groupRecords = [];
  for (let g = 0; g < groupCount; g += 1) {
    const groupDir = path.join(outDir, `group-${g + 1}`);
    fs.mkdirSync(groupDir, { recursive: true });
    const cellsById = {};
    let groupElapsedMs = 0;
    const busyList = [];

    for (let cellIdx = 0; cellIdx < FRAME_CELLS.length; cellIdx += 1) {
      const cell = FRAME_CELLS[(g + cellIdx) % FRAME_CELLS.length];
      const cellDir = path.join(groupDir, cell.cellId);
      fs.mkdirSync(cellDir, { recursive: true });

      const preHashes = armDefs.map((arm) => {
        const h = sha256File(arm.spec.command);
        assert.equal(h, arm.spec.expectedHostSha256);
        if (arm.spec.runtimeDllPath) {
          assert.equal(sha256File(arm.spec.runtimeDllPath), staged.runtime.sha256);
        }
        return h;
      });

      const outFiles = armDefs.map((arm) => path.join(cellDir, `${arm.armId}.json`));
      const coordResult = await runInterleavedGroup({
        groupIndex: g + cellIdx,
        warmupRounds: WARMUP_CHUNKS,
        measuredRounds: MEASURED_CHUNKS,
        itemsPerRound: 1,
        expectedItemIndex: (phase, r) => (phase === "warmup" ? r : WARMUP_CHUNKS + r),
        workers: armDefs.map((arm, slot) => ({
          id: arm.armId,
          command: arm.spec.command,
          args: arm.spec.args,
          cwd: arm.spec.cwd,
          env: buildFrameEnv(outFiles[slot], "formal", cell, policy),
        })),
      });

      groupElapsedMs += coordResult.elapsedMs;
      busyList.push(coordResult.cpuBusyPercent);

      const cellArms = {};
      for (let slot = 0; slot < armDefs.length; slot += 1) {
        const arm = armDefs[slot];
        assert.equal(sha256File(arm.spec.command), preHashes[slot]);
        const logText = `${coordResult.workers[slot].stdout || ""}\n${coordResult.workers[slot].stderr || ""}`;
        fs.writeFileSync(`${outFiles[slot]}.log`, logText, "utf8");
        assertCleanFrameLog(logText, `${arm.armId} ${cell.cellId}`);
        const parsed = JSON.parse(fs.readFileSync(outFiles[slot], "utf8"));
        assert.equal(parsed.debugBuild, false);
        assert.equal(parsed.cdpActive, false);
        assert.equal(parsed.debugHook, false);
        assert.equal(parsed.verifiedNodes, cell.nodeCount);
        assert.equal(parsed.discardedChunkLeadFrames, WARMUP_CHUNKS + MEASURED_CHUNKS);
        cellArms[arm.armId] = {
          ...parsed,
          metrics: summarizeFrameSamples(parsed.callbackUsec, cell.nodeCount),
        };
      }
      cellsById[cell.cellId] = {
        elapsedMs: coordResult.elapsedMs,
        cpuBusyPercent: coordResult.cpuBusyPercent,
        maxConcurrentActiveSlots: coordResult.maxConcurrentActiveSlots,
        arms: cellArms,
      };
    }

    groupRecords.push({
      groupIndex: g + 1,
      elapsedMs: Number(groupElapsedMs.toFixed(2)),
      meanCpuBusyPercent: Number((busyList.reduce((a, b) => a + b, 0) / busyList.length).toFixed(2)),
      cells: cellsById,
    });
  }

  const comparisonArms = armDefs.slice(1).map((a) => a.armId);
  const cellSummaries = FRAME_CELLS.map((cell) => {
    const comparisons = {};
    for (const armId of comparisonArms) {
      const groupRatios = groupRecords.map((grp) => {
        const num = grp.cells[cell.cellId].arms[armId].metrics.meanUsec;
        const den = grp.cells[cell.cellId].arms[baseArmA].metrics.meanUsec;
        return num / den;
      });
      const gm = geometricMean(groupRatios);
      const upper = groupRatios.length >= 2 ? bootstrapGeometricMeanUpperBound(groupRatios).upperBound : gm;
      const budgeted = mode === "formal" && hostId === "host-a" && armId === "godottsx";
      comparisons[armId] = {
        denominator: baseArmA,
        groupRatios,
        geometricMean: gm,
        bootstrapUpper95: upper,
        ...(budgeted
          ? {
              budget: { geomeanMax: 1.05, upper95Max: 1.1 },
              passed: gm <= 1.05 && upper <= 1.1,
            }
          : {}),
        ...(armId === baseArmB ? { outsideSingleCell095To105: gm < 0.95 || gm > 1.05 } : {}),
      };
    }
    const perArmMetricsByGroup = Object.fromEntries(
      armDefs.map((arm) => [
        arm.armId,
        groupRecords.map((grp) => grp.cells[cell.cellId].arms[arm.armId].metrics),
      ]),
    );
    return {
      cellId: cell.cellId,
      variant: cell.variant,
      nodeCount: cell.nodeCount,
      perArmMetricsByGroup,
      comparisons,
    };
  });

  const controlCellGeomeans = cellSummaries.map((c) => c.comparisons[baseArmB].geometricMean);
  const controlOverallGeomean = geometricMean(controlCellGeomeans);
  const controlFlaggedCells = cellSummaries
    .filter((c) => c.comparisons[baseArmB].outsideSingleCell095To105)
    .map((c) => ({
      cellId: c.cellId,
      bOverAGeomean: c.comparisons[baseArmB].geometricMean,
      groupRatios: c.comparisons[baseArmB].groupRatios,
    }));
  const measurementValid = controlOverallGeomean >= 0.98 && controlOverallGeomean <= 1.02;

  const summary = {
    schema: "godottsx-section17-per-frame-group-report-v1",
    generatedAt: new Date().toISOString(),
    mode,
    formalSamples: mode === "formal" ? groupCount : 0,
    countedInFormalResult: mode === "formal",
    hostId,
    hostExpectedSha256: hostTargets.expectedHostSha256,
    runtimeSha256: staged.runtime.sha256,
    groupCount,
    chunkProtocol: {
      warmupValidFrames: WARMUP_VALID_FRAMES,
      measuredValidFrames: MEASURED_VALID_FRAMES,
      chunkValidFrames: CHUNK_VALID_FRAMES,
      discardedLeadFramesPerChunk: 1,
      totalChunksPerCell: WARMUP_CHUNKS + MEASURED_CHUNKS,
    },
    baselineDenominator: baseArmA,
    duplicateControlArm: baseArmB,
    validityRule: `6-cell overall geometric mean of (${baseArmB} / ${baseArmA}) in [0.98, 1.02]`,
    controlOverallGeomean,
    measurementValid,
    controlFlaggedCellsOutside095To105: controlFlaggedCells,
    ...(mode === "formal" && hostId === "host-a"
      ? {
          budgetAllPassed: cellSummaries.every((c) => c.comparisons.godottsx.passed === true),
        }
      : {}),
    groups: groupRecords.map((g) => ({
      groupIndex: g.groupIndex,
      elapsedMs: g.elapsedMs,
      meanCpuBusyPercent: g.meanCpuBusyPercent,
    })),
    cells: cellSummaries,
  };
  const reportPath = path.join(outDir, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        reportPath,
        mode,
        hostId,
        formalSamples: summary.formalSamples,
        baselineDenominator: baseArmA,
        controlOverallGeomean: Number(controlOverallGeomean.toFixed(6)),
        measurementValid,
        flaggedCellsCount: controlFlaggedCells.length,
        elapsedMsTotal: Number(groupRecords.reduce((acc, g) => acc + g.elapsedMs, 0).toFixed(2)),
      },
      null,
      2,
    ),
  );
  return { reportPath, summary };
}

function parseCliArgs(argv) {
  const opts = { mode: null, hostId: null, runId: null };
  for (const arg of argv) {
    if (arg === "--admission") opts.mode = "admission";
    else if (arg === "--pilot") opts.mode = "pilot";
    else if (arg === "--formal") opts.mode = "formal";
    else if (arg.startsWith("--host=")) opts.hostId = arg.slice("--host=".length);
    else if (arg.startsWith("--run-id=")) opts.runId = arg.slice("--run-id=".length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

module.exports = {
  CHUNK_VALID_FRAMES,
  FRAME_CELLS,
  FRAME_NODE_COUNTS,
  FRAME_VARIANTS,
  MEASURED_VALID_FRAMES,
  WARMUP_VALID_FRAMES,
  executeInterleavedPerFrameGroups,
  runPerFrameAdmission,
};

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  (async () => {
    if (opts.mode === "admission") {
      await runPerFrameAdmission();
      return;
    }
    assert.ok(opts.mode === "pilot" || opts.mode === "formal", "Specify --admission, --pilot or --formal");
    assert.ok(opts.hostId === "host-a" || opts.hostId === "host-b", "Specify --host=host-a|host-b");
    await executeInterleavedPerFrameGroups({
      hostId: opts.hostId,
      mode: opts.mode,
      runId: opts.runId,
    });
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
