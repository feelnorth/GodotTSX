#!/usr/bin/env node
"use strict";

// 官方原版 Godot 4.6.2-stable 下 Windows V8 多脚本类单态派发表（64 类容量）
// 与动态扩容热槽位表（256 -> 1024）的端到端非计时正确性、热重载及零泄漏验证。
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.ok(
  args.length <= 1 && args.every(item => /^--runtime=(?:release|test-probes)$/u.test(item)),
  "仅支持 --runtime=release 或 --runtime=test-probes。",
);
const runtimeMode = args[0]?.slice("--runtime=".length) || "release";

const artifact = windowsV8RuntimeArtifactDefinition(root, {
  bindingProfile: "speed",
  testProbes: runtimeMode === "test-probes",
});
const fresh = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: artifact.artifactPath,
  artifactLabel: artifact.artifactLabel,
  requireProvenance: true,
  expectedBuild: artifact.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.equal(fresh.fresh, true);
assert.equal(fresh.provenanceValid, true);

const defaultOfficialBin = [
  process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
  path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
  path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
].find(candidate => candidate && fs.existsSync(candidate));
const hostAdmission = inspectCurrentValidationHost(defaultOfficialBin);
const host = hostAdmission.commonHost.realPath;
const sha256 = filePath => crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
assert.equal(sha256(host), hostAdmission.commonHost.sha256);
const runtimeSha256 = sha256(artifact.artifactPath);

const runRoot = path.join(
  root,
  ".generated-checks/v8-multiclass-dynamic-slots",
  `${Date.now()}-${runtimeMode}-${process.pid}`,
);
const projectDir = path.join(runRoot, "project");

function writeProjectFile(relative, content) {
  const fullPath = path.join(projectDir, relative);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, { encoding: "utf8", flag: "wx" });
}

const sdkModules = [
  "godottsx/async-module-loader.js",
  "godottsx/behaviour-runtime.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/generated/godot.full.public.js",
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-variant-types.js",
  "godottsx/index.js",
  "godottsx/worker-runtime.js",
];

const classes = [
  { name: "SyncUpdaterA", lifecycle: "start,update,dispose", autoProcess: true },
  { name: "SyncUpdaterB", lifecycle: "start,update,dispose", autoProcess: true },
  { name: "AsyncUpdaterC", lifecycle: "start,update,dispose", autoProcess: true },
  { name: "ProcessNodeD", lifecycle: "start,update,dispose", autoProcess: true },
  { name: "HooklessNodeE", lifecycle: "start,dispose", autoProcess: false },
  { name: "HooklessNodeF", lifecycle: "start,dispose", autoProcess: false },
  { name: "DumpReporter", lifecycle: "start,dispose", autoProcess: false },
];

try {
  writeProjectFile(
    "project.godot",
    'config_version=5\n\n[application]\nconfig/name="v8-multiclass-dynamic-slots"\n',
  );
  writeProjectFile(
    "addons/godottsx_runtime/runtime.gdextension",
    [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.4"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      "",
    ].join("\n"),
  );
  writeProjectFile(
    "addons/godottsx_runtime/native-runtime-selection.json",
    `${JSON.stringify({
      engine: "v8",
      platform: "windows",
      typedHostMode: "public-gdextension",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    }, null, 2)}\n`,
  );
  writeProjectFile(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
  writeProjectFile(".godot/global_script_class_cache.cfg", "list=[]\n");

  const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
  fs.copyFileSync(artifact.artifactPath, stagedDll);
  assert.equal(sha256(stagedDll), runtimeSha256);

  const bundleDir = path.join(projectDir, "bundle");
  const sdkSourceManifest = writeCurrentV8Sdk(root, bundleDir, sdkModules, "speed");
  writeProjectFile("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
  writeProjectFile("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
  writeProjectFile("bundle/behaviours.js", buildBehavioursJsSource());
  writeProjectFile("bundle/entry.js", buildEntryJsSource());
  writeProjectFile(
    "bundle/godottsx.bundle.json",
    `${JSON.stringify({
      name: "multiclass-dynamic-slots",
      entry: "entry.js",
      modules: [
        "behaviours.js",
        "entry.js",
        ...sdkModules,
        "godottsx/godot.js",
        "node_modules/godottsx/godot.js",
      ],
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
      businessLogicOwner: "typescript",
      moduleFormat: "commonjs",
    }, null, 2)}\n`,
  );

  for (const cls of classes) {
    writeProjectFile(
      `scripts/ts/${cls.name}.ts`,
      [
        `import { gdclass } from "godottsx/godot";`,
        `import { ${cls.name} as Base } from "../../bundle/behaviours";`,
        "",
        `@gdclass({ name: "${cls.name}", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: ${cls.autoProcess ? "true" : "false"}, lifecycle: ${JSON.stringify(cls.lifecycle.split(","))} })`,
        `export class ${cls.name} extends Base {`,
        ...(cls.autoProcess ? ["  _notification(what: number) { super._notification(what); }"] : []),
        "}",
        "",
      ].join("\n"),
    );
  }

  writeProjectFile("run.gd", buildGdScriptDriver());

  const userHome = path.join(projectDir, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const command = prepareValidationLaunch({
    executable: host,
    args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "600"],
    cwd: root,
  });
  const run = spawnSync(command.executable, command.args, {
    cwd: command.cwd,
    windowsHide: true,
    encoding: "utf8",
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
      GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
    },
  });

  const output = `${run.stdout || ""}${run.stderr || ""}`;
  fs.writeFileSync(path.join(runRoot, "output.log"), output, { encoding: "utf8", flag: "wx" });
  const markerLine = output.split(/\r?\n/u).find(line => line.startsWith("v8_multiclass_dynamic_slots_report:"));
  const report = markerLine ? JSON.parse(markerLine.slice("v8_multiclass_dynamic_slots_report:".length)) : null;

  const evidence = {
    schema: "godottsx-v8-multiclass-dynamic-slots-validation-v1",
    generatedAt: new Date().toISOString(),
    formalBenchmark: false,
    timingCollected: false,
    runtimeMode,
    bindingProfile: "speed",
    runtimeSha256,
    hostSha256: sha256(host),
    sdkSourceManifest,
    exitStatus: run.status,
    signal: run.signal,
    error: run.error?.message || null,
    report,
  };
  const reportPath = path.join(runRoot, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`, { encoding: "utf8", flag: "wx" });

  assert.equal(run.status, 0, output.slice(-3000));
  assert.doesNotMatch(
    output,
    /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Leaked instance:|Resources still in use|Fatal error|Check failed:/u,
    `发现引擎错误或泄漏告警：\n${output.slice(-2000)}`,
  );
  assert.ok(report && report.ok === true, `未收到成功验证报告：${JSON.stringify(report)}`);

  // Wave 1: 6 业务类 × 70 实例 = 420 并发槽位（触发 256 -> 1024 动态扩容）
  assert.equal(report.wave1.instanceCount, 420);
  assert.equal(report.wave1.recordCount, 420);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.wave1.js.classes[name].constructed, 70, `wave1 constructed ${name}`);
    assert.equal(report.wave1.js.classes[name].start, 70, `wave1 start ${name}`);
    assert.ok(report.wave1.js.classes[name].update >= 210, `wave1 update ${name}`);
    assert.equal(report.wave1.js.classes[name].destroy, 0, `wave1 destroy ${name}`);
  }
  assert.equal(report.wave1.js.classes.SyncUpdaterA.nodeRefValid, 70);
  assert.equal(report.wave1.js.classes.SyncUpdaterB.awake, 70);
  assert.equal(report.wave1.js.classes.HooklessNodeE.constructed, 70);
  assert.equal(report.wave1.js.classes.HooklessNodeF.constructed, 70);

  // Wave 2: 销毁半数（210 个，含 70 个 hookless 延迟回收槽位）再新增 240 个 -> 450 并发实例
  assert.equal(report.wave2.instanceCount, 450);
  assert.equal(report.wave2.recordCount, 450);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.wave2.js.classes[name].constructed, 110, `wave2 constructed ${name}`);
    assert.equal(report.wave2.js.classes[name].start, 110, `wave2 start ${name}`);
    assert.equal(report.wave2.js.classes[name].destroy, 35, `wave2 destroy ${name}`);
  }
  assert.equal(report.wave2.js.classes.SyncUpdaterA.exitTree, 35);
  assert.equal(report.wave2.js.classes.SyncUpdaterB.exitTree, 0);
  assert.equal(report.wave2.js.classes.AsyncUpdaterC.exitTree, 35);
  assert.equal(report.wave2.js.classes.ProcessNodeD.exitTree, 35);
  assert.equal(report.wave2.js.classes.HooklessNodeE.constructed, 110);
  assert.equal(report.wave2.js.classes.HooklessNodeF.constructed, 110);

  // Wave 3: 450 个在树多类实例执行 reload_bundle 热重载恢复（resumeTypedInstance 重建实例并恢复每帧 Update，不重跑一次性 Start）
  assert.equal(report.reload.ok, true);
  assert.equal(report.reload.restoredInstanceCount, 450);
  assert.equal(report.postReload.instanceCount, 450);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.postReload.js.classes[name].constructed, 75, `postReload constructed ${name}`);
    assert.equal(report.postReload.js.classes[name].start, 0, `postReload start ${name}`);
    assert.ok(report.postReload.js.classes[name].update >= 225, `postReload update ${name}`);
  }
  assert.equal(report.postReload.js.classes.HooklessNodeE.constructed, 75);
  assert.equal(report.postReload.js.classes.HooklessNodeF.constructed, 75);

  // Wave 4: 全部 450 实例销毁与 Runtime 归零清理
  assert.equal(report.final.instanceCount, 0);
  assert.equal(report.final.recordCount, 0);
  assert.equal(report.final.diagnosticCount, 0);
  for (const name of ["SyncUpdaterA", "SyncUpdaterB", "AsyncUpdaterC", "ProcessNodeD"]) {
    assert.equal(report.final.js.classes[name].destroy, 75, `final destroy ${name}`);
  }
  assert.equal(report.final.teardownOk, true);

  console.log(`Windows V8 ${runtimeMode} 多脚本类单态派发与 450 槽动态扩容验证通过（无计时）：${path.relative(root, reportPath)}`);
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true });
}

function buildBehavioursJsSource() {
  return `"use strict";
const { GodotBehaviour } = require("godottsx/godot");

function makeBucket() {
  return { constructed: 0, awake: 0, start: 0, update: 0, exitTree: 0, destroy: 0, nodeRefValid: 0 };
}

const stats = {
  classes: {
    SyncUpdaterA: makeBucket(),
    SyncUpdaterB: makeBucket(),
    AsyncUpdaterC: makeBucket(),
    ProcessNodeD: makeBucket(),
    HooklessNodeE: makeBucket(),
    HooklessNodeF: makeBucket(),
  },
};

class SyncUpdaterA extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.SyncUpdaterA.constructed += 1;
  }
  _ready() {
    stats.classes.SyncUpdaterA.start += 1;
    if (this.node && typeof this.node === "object") {
      stats.classes.SyncUpdaterA.nodeRefValid += 1;
    }
  }
  _process(_delta) {
    stats.classes.SyncUpdaterA.update += 1;
  }
  _exit_tree() {
    stats.classes.SyncUpdaterA.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.SyncUpdaterA.destroy += 1;
  }
}

class SyncUpdaterB extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.SyncUpdaterB.constructed += 1;
  }
  _ready() {
    stats.classes.SyncUpdaterB.awake += 1;
    stats.classes.SyncUpdaterB.start += 1;
  }
  _process(_delta) {
    stats.classes.SyncUpdaterB.update += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.SyncUpdaterB.destroy += 1;
  }
}

class AsyncUpdaterC extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.AsyncUpdaterC.constructed += 1;
  }
  async _ready() {
    await Promise.resolve();
    stats.classes.AsyncUpdaterC.start += 1;
  }
  _process(_delta) {
    stats.classes.AsyncUpdaterC.update += 1;
  }
  _exit_tree() {
    stats.classes.AsyncUpdaterC.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.AsyncUpdaterC.destroy += 1;
  }
}

class ProcessNodeD extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.ProcessNodeD.constructed += 1;
  }
  _ready() {
    stats.classes.ProcessNodeD.start += 1;
  }
  _process(_delta) {
    stats.classes.ProcessNodeD.update += 1;
  }
  _exit_tree() {
    stats.classes.ProcessNodeD.exitTree += 1;
  }
  _notification(what) {
    if (what !== 1) return;
    stats.classes.ProcessNodeD.destroy += 1;
  }
}

class HooklessNodeE extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.HooklessNodeE.constructed += 1;
  }
}

class HooklessNodeF extends GodotBehaviour {
  constructor(owner, timers) {
    super(owner, timers);
    stats.classes.HooklessNodeF.constructed += 1;
  }
}

class DumpReporter extends GodotBehaviour {
  _ready() {
    console.log("mc_dump:" + JSON.stringify(stats));
  }
}

module.exports = {
  SyncUpdaterA,
  SyncUpdaterB,
  AsyncUpdaterC,
  ProcessNodeD,
  HooklessNodeE,
  HooklessNodeF,
  DumpReporter,
};
`;
}

function buildEntryJsSource() {
  return `"use strict";
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const b = require("./behaviours");

const registry = new GodotBehaviourRegistry()
  .register("SyncUpdaterA", b.SyncUpdaterA)
  .register("SyncUpdaterB", b.SyncUpdaterB)
  .register("AsyncUpdaterC", b.AsyncUpdaterC)
  .register("ProcessNodeD", b.ProcessNodeD)
  .register("HooklessNodeE", b.HooklessNodeE)
  .register("HooklessNodeF", b.HooklessNodeF)
  .register("DumpReporter", b.DumpReporter);

const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  SyncUpdaterA: factories.SyncUpdaterA,
  SyncUpdaterB: factories.SyncUpdaterB,
  AsyncUpdaterC: factories.AsyncUpdaterC,
  ProcessNodeD: factories.ProcessNodeD,
  HooklessNodeE: factories.HooklessNodeE,
  HooklessNodeF: factories.HooklessNodeF,
  DumpReporter: factories.DumpReporter,
};
`;
}

function buildGdScriptDriver() {
  return `extends SceneTree

const CLASS_NAMES := [
	"SyncUpdaterA",
	"SyncUpdaterB",
	"AsyncUpdaterC",
	"ProcessNodeD",
	"HooklessNodeE",
	"HooklessNodeF",
]

var scripts_by_name: Dictionary = {}
var dump_script: Script = null
var last_dump_index := 0

func _init() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for _i in range(count):
		await process_frame

func _capture_js_stats(main_node: Node, runtime: Node) -> Dictionary:
	var probe := Node.new()
	probe.name = "DumpProbe"
	probe.set_script(dump_script)
	main_node.add_child(probe)
	main_node.remove_child(probe)
	probe.free()
	var entries: Array = runtime.call("get_recent_console_entries")
	for idx in range(entries.size() - 1, -1, -1):
		var item = entries[idx]
		if typeof(item) == TYPE_DICTIONARY:
			var msg := String(item.get("message", ""))
			if msg.begins_with("mc_dump:"):
				return JSON.parse_string(msg.substr("mc_dump:".length()))
	return {}

func _spawn_batch(main_node: Node, per_class: int, prefix: String) -> Array[Node]:
	var created: Array[Node] = []
	for i in range(per_class):
		for cls_name in CLASS_NAMES:
			var n := Node3D.new()
			n.name = "%s_%s_%d" % [prefix, cls_name, i]
			n.set_script(scripts_by_name[cls_name])
			main_node.add_child(n)
			created.append(n)
	return created

func _run() -> void:
	var main_node := Node.new()
	main_node.name = "Main"
	root.add_child(main_node)

	var runtime: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime.name = "GodotTSXRuntime"
	main_node.add_child(runtime)
	await _frames(2)

	for cls_name in CLASS_NAMES:
		var s: Script = ResourceLoader.load("res://scripts/ts/%s.ts" % cls_name)
		if s == null:
			push_error("missing script: " + cls_name)
			quit(1)
			return
		scripts_by_name[cls_name] = s
	dump_script = ResourceLoader.load("res://scripts/ts/DumpReporter.ts")
	if dump_script == null:
		push_error("missing DumpReporter.ts")
		quit(1)
		return

	# Wave 1: 70 * 6 = 420 instances (> 256 initial slot capacity)
	var wave1_nodes := _spawn_batch(main_node, 70, "W1")
	await _frames(6)
	var snap1: Dictionary = runtime.call("get_runtime_snapshot")
	var js1 := _capture_js_stats(main_node, runtime)
	await _frames(1)

	# Wave 2: Destroy first half of Wave 1 (35 * 6 = 210), then spawn 40 * 6 = 240 -> 450 live
	var surviving_nodes: Array[Node] = []
	for idx in range(wave1_nodes.size()):
		var n := wave1_nodes[idx]
		var batch_idx := int(idx / 6)
		if batch_idx < 35:
			main_node.remove_child(n)
			n.free()
		else:
			surviving_nodes.append(n)
	await _frames(3)

	var wave2_nodes := _spawn_batch(main_node, 40, "W2")
	for n in wave2_nodes:
		surviving_nodes.append(n)
	await _frames(6)
	var snap2: Dictionary = runtime.call("get_runtime_snapshot")
	var js2 := _capture_js_stats(main_node, runtime)
	await _frames(1)

	# Wave 3: Hot reload_bundle across all 450 live multi-class instances
	var reload_res: Dictionary = runtime.call("reload_bundle")
	await _frames(6)
	var snap_reload: Dictionary = runtime.call("get_runtime_snapshot")
	var js_reload := _capture_js_stats(main_node, runtime)
	await _frames(1)

	# Wave 4: Destroy all 450 live instances and verify zero leaks
	for n in surviving_nodes:
		main_node.remove_child(n)
		n.free()
	surviving_nodes.clear()
	await _frames(4)
	var snap_after_free: Dictionary = runtime.call("get_runtime_snapshot")
	var diags: Array = runtime.call("get_recent_diagnostics")
	var js_final := _capture_js_stats(main_node, runtime)
	await _frames(2)

	runtime.call("dispose_runtime")
	var health_after: Dictionary = runtime.call("get_runtime_health")
	var teardown_info: Dictionary = health_after.get("lastBackendSessionTeardown", {})
	var report := {
		"ok": true,
		"wave1": {
			"instanceCount": int(snap1.get("instanceCount", -1)),
			"recordCount": (snap1.get("scriptRecords", {}) as Dictionary).size(),
			"js": js1,
		},
		"wave2": {
			"instanceCount": int(snap2.get("instanceCount", -1)),
			"recordCount": (snap2.get("scriptRecords", {}) as Dictionary).size(),
			"js": js2,
		},
		"reload": {
			"ok": bool(reload_res.get("ok", false)),
			"restoredInstanceCount": int(reload_res.get("restoredInstanceCount", -1)),
		},
		"postReload": {
			"instanceCount": int(snap_reload.get("instanceCount", -1)),
			"recordCount": (snap_reload.get("scriptRecords", {}) as Dictionary).size(),
			"js": js_reload,
		},
		"final": {
			"instanceCount": int(snap_after_free.get("instanceCount", -1)),
			"recordCount": (snap_after_free.get("scriptRecords", {}) as Dictionary).size(),
			"diagnosticCount": diags.size(),
			"js": js_final,
			"teardownOk": bool(teardown_info.get("ok", false)),
		},
	}
	print("v8_multiclass_dynamic_slots_report:" + JSON.stringify(report))
	main_node.free()
	await _frames(2)
	quit(0)
`;
}
