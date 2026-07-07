#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..", "..");
const SOURCE_PROJECT_DIR = path.join(root, "godot-js-bridge-demo");
const DEFAULT_ROOT_DIR = path.join(root, ".generated", "jsbradge-direct-benchmark");
const DEFAULT_PROJECT_DIR = path.join(DEFAULT_ROOT_DIR, "godot-js-bridge-demo");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated-checks", "godotjs-direct-benchmark", "jsbradge-sample.json");
const DEFAULT_GODOT_BIN = "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe";
const DEFAULT_JSBRADGE_BENCHMARK_TIMEOUT_MS = 600000;

const JSBRADGE_RUNNER_SCENARIOS = Object.freeze([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);
const JSBRADGE_DIAGNOSTIC_SCENARIOS = Object.freeze([
  "diagnostic_property_name_alias",
  "diagnostic_property_name_direct",
  "diagnostic_object_construct_only",
  "diagnostic_object_construct_add_remove",
  "diagnostic_object_construct_add_remove_queue_free",
]);

function createJsBradgeBenchmarkProject(options = {}) {
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const rootDir = path.resolve(projectDir, "..");
  const sampleDir = path.join(rootDir, "sample-game", "jsbradge-direct-benchmark");

  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(sampleDir, { recursive: true });
  copyRequiredProjectFiles(projectDir);

  writeFile(path.join(projectDir, "project.godot"), projectGodotSource());
  writeFile(path.join(projectDir, "scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"), benchmarkSceneSource());
  writeFile(path.join(projectDir, "scripts/ts/JsBradgeDirectBenchmark.ts"), benchmarkTsSource());
  writeFile(path.join(projectDir, "tests/headless_jsbradge_direct_benchmark_validation.gd"), benchmarkValidationSource());
  const buildResult = writeBenchmarkSampleBundle(sampleDir);

  return {
    rootDir,
    projectDir,
    scenePath: path.join(projectDir, "scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"),
    runnerScript: path.join(projectDir, "tests/headless_jsbradge_direct_benchmark_validation.gd"),
    manifestPath: path.join(sampleDir, "jsbradge.bundle.json"),
    entryPath: path.join(sampleDir, "entry.js"),
    resources: buildResult.resources,
  };
}

function createJsBradgeSampleFromRaw(raw) {
  assert.equal(raw.engine, "jsbradge");
  assert.ok(Array.isArray(raw.scenarios), "jsbradge raw scenarios missing");
  const scenarios = raw.scenarios.map(scenario => {
    if (Number.isFinite(Number(scenario.avgNs))) {
      return {
        name: scenario.name,
        iterations: Number(scenario.iterations),
        avgNs: round(Number(scenario.avgNs)),
        p50Ns: round(Number(scenario.p50Ns)),
        p95Ns: round(Number(scenario.p95Ns)),
        p99Ns: round(Number(scenario.p99Ns)),
        maxNs: round(Number(scenario.maxNs)),
        allocBytesPerOp: Number(scenario.allocBytesPerOp || 0),
        peakMemoryBytes: Number(scenario.peakMemoryBytes || 0),
        comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
        comparabilityNote: String(scenario.comparabilityNote || ""),
      };
    }
    const samples = normalizeSamples(scenario.samplesNs, scenario.name);
    return {
      name: scenario.name,
      iterations: Number(scenario.iterations),
      avgNs: round(avg(samples)),
      p50Ns: round(percentile(samples, 0.5)),
      p95Ns: round(percentile(samples, 0.95)),
      p99Ns: round(percentile(samples, 0.99)),
      maxNs: round(Math.max(...samples)),
      allocBytesPerOp: Number(scenario.allocBytesPerOp || 0),
      peakMemoryBytes: Number(scenario.peakMemoryBytes || 0),
      comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
      comparabilityNote: String(scenario.comparabilityNote || ""),
    };
  });
  for (const name of JSBRADGE_RUNNER_SCENARIOS) {
    assert.ok(scenarios.some(item => item.name === name), `jsbradge scenario missing: ${name}`);
  }
  return {
    schemaVersion: 1,
    engine: "jsbradge",
    sampleSource: "measured-same-device-benchmark",
    platform: raw.platform || "windows-x64",
    godotVersion: raw.godotVersion,
    jsEngine: raw.jsEngine || "v8",
    buildType: raw.buildType || "release",
    device: {
      os: raw.device?.os || os.type(),
      cpu: raw.device?.cpu || os.cpus()[0]?.model || "unknown-cpu",
      gpu: raw.device?.gpu || "headless-or-unreported-gpu",
      runtimeClass: raw.device?.runtimeClass || "godot-v8-native",
    },
    scenarios,
  };
}

function resolveJsBradgeGodotExecutable(options = {}) {
  const env = options.env || process.env;
  const fileExists = options.fileExists || fs.existsSync;
  const candidates = [
    env.JSBRADGE_GODOT_BIN,
    env.GODOT_BIN,
    env.GODOT4_BIN,
    DEFAULT_GODOT_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
    "godot",
    "godot4",
  ].filter(Boolean);
  const found = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fileExists(candidate));
  if (!found) {
    throw new Error(`未找到 JsBradge/Godot 可执行文件。请设置 JSBRADGE_GODOT_BIN、GODOTJS_BIN 或 GODOT_BIN。默认路径：${DEFAULT_GODOT_BIN}`);
  }
  return found;
}

function buildJsBradgeRunnerCommand(options = {}) {
  const godotBin = path.resolve(options.godotBin || resolveJsBradgeGodotExecutable(options));
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  return {
    command: godotBin,
    args: [
      "--headless",
      "--path",
      projectDir,
      "--script",
      "res://tests/headless_jsbradge_direct_benchmark_validation.gd",
    ],
    env: {
      ...process.env,
      ...(options.env || {}),
      JSBRADGE_JS_SAMPLE_OUTPUT: outputPath,
      JSBRADGE_BENCHMARK_BUILD_TYPE: options.buildType || "editor-headless",
    },
  };
}

function runJsBradgeBenchmark(options = {}) {
  const project = createJsBradgeBenchmarkProject(options);
  const command = buildJsBradgeRunnerCommand({
    ...options,
    projectDir: project.projectDir,
  });
  fs.mkdirSync(path.dirname(command.env.JSBRADGE_JS_SAMPLE_OUTPUT), { recursive: true });
  if (fs.existsSync(command.env.JSBRADGE_JS_SAMPLE_OUTPUT)) {
    fs.rmSync(command.env.JSBRADGE_JS_SAMPLE_OUTPUT, { force: true });
  }
  const result = childProcess.spawnSync(command.command, command.args, {
    cwd: root,
    env: command.env,
    encoding: "utf8",
    timeout: Number(options.timeoutMs || DEFAULT_JSBRADGE_BENCHMARK_TIMEOUT_MS),
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`JsBradge benchmark runner failed with code ${result.status}.`);
  }
  const outputPath = command.env.JSBRADGE_JS_SAMPLE_OUTPUT;
  assert.ok(fs.existsSync(outputPath), `JsBradge benchmark sample missing: ${outputPath}`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8").replace(/^\uFEFF/, ""));
  const normalized = createJsBradgeSampleFromRaw(sample);
  fs.writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return {
    project,
    outputPath,
    sample: normalized,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function writeBenchmarkSampleBundle(sampleDir) {
  const tempSourceDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-direct-benchmark-src-"));
  try {
    writeFile(path.join(tempSourceDir, "entry.js"), benchmarkEntrySource());
    writeFile(path.join(tempSourceDir, "jsbradge.bundle.json"), benchmarkSourceManifest());
    const buildResult = buildMiniGameJsResources({
      root,
      sourceDir: tempSourceDir,
      outputDir: sampleDir,
      commercial: true,
    });
    writeFile(path.join(sampleDir, "jsbradge.bundle.json"), benchmarkManifestSource(buildResult.resources));
    return buildResult;
  } finally {
    fs.rmSync(tempSourceDir, { recursive: true, force: true });
  }
}

function copyRequiredProjectFiles(projectDir) {
  copyDirectory(path.join(SOURCE_PROJECT_DIR, "addons"), path.join(projectDir, "addons"));
  const v8Dir = path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "release-v8");
  const releaseDir = path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "release");
  const debugDir = path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "debug");
  if (fs.existsSync(v8Dir)) {
    fs.mkdirSync(releaseDir, { recursive: true });
    fs.mkdirSync(debugDir, { recursive: true });
    for (const entry of fs.readdirSync(v8Dir, { withFileTypes: true })) {
      if (entry.isFile()) {
        fs.copyFileSync(path.join(v8Dir, entry.name), path.join(releaseDir, entry.name));
        fs.copyFileSync(path.join(v8Dir, entry.name), path.join(debugDir, entry.name));
      }
    }
  }
  writeFile(
    path.join(projectDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"),
    JSON.stringify({
      engine: "v8",
      platform: "windows",
      commercialSelectable: true,
      dependencyStatus: "closed",
      targetEvidenceRequired: true,
      targetEvidenceClosed: true,
      targetEvidenceGate: "test:native-v8-target-evidence",
      targetEvidenceStatus: "closed",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
        targetEvidenceClosed: true,
      },
    }, null, 2),
  );
  writeFile(
    path.join(projectDir, ".godot", "extension_list.cfg"),
    "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension",
  );
  writeFile(path.join(projectDir, ".godot", ".gdignore"), "");
  for (const file of ["icon.svg", "icon.svg.import"]) {
    const source = path.join(SOURCE_PROJECT_DIR, file);
    if (fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(projectDir, file));
    }
  }
}

function copyDirectory(source, target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

function writeFile(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text.endsWith("\n") ? text : `${text}\n`, "utf8");
}

function projectGodotSource() {
  return [
    "config_version=5",
    "",
    "[application]",
    "",
    'config/name="JsBradge Direct Benchmark"',
    'run/main_scene="res://scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"',
    'config/features=PackedStringArray("4.6")',
    "",
    "[display]",
    "",
    "window/size/viewport_width=320",
    "window/size/viewport_height=180",
    "",
    "[rendering]",
    "",
    'renderer/rendering_method="gl_compatibility"',
    "",
  ].join("\n");
}

function benchmarkSceneSource() {
  return [
    '[gd_scene load_steps=2 format=3 uid="uid://jsbradge_direct_benchmark"]',
    "",
    '[ext_resource type="Script" path="res://scripts/ts/JsBradgeDirectBenchmark.ts" id="1_bench"]',
    "",
    '[node name="JsBradgeDirectBenchmark" type="Node3D"]',
    "",
    '[node name="JsBradgeRuntime" type="JsBradgeRuntime" parent="."]',
    "",
    '[node name="BenchmarkScriptedNode" type="Node3D" parent="."]',
    'script = ExtResource("1_bench")',
    "",
  ].join("\n");
}

function benchmarkTsSource() {
  return [
    "// @jsbradge class JsBradgeDirectBenchmark",
    "// @jsbradge manifest res://../sample-game/jsbradge-direct-benchmark/jsbradge.bundle.json",
    "// @jsbradge runtime ../JsBradgeRuntime",
    "// @jsbradge owner typescript",
    "// @jsbradge lifecycle start,update,dispose",
    "// Godot base: Node3D",
    "",
    "export class JsBradgeDirectBenchmark {",
    "  start(_context: unknown): void {}",
    "  update(_context: unknown): void {}",
    "  dispose(_context: unknown): void {}",
    "}",
    "",
  ].join("\n");
}

function benchmarkSourceManifest() {
  return JSON.stringify({
    name: "jsbradge-direct-benchmark",
    entry: "entry.js",
    modules: ["entry.js"],
  }, null, 2);
}

function benchmarkManifestSource(resources = ["entry.js"]) {
  return JSON.stringify({
    name: "jsbradge-direct-benchmark",
    entry: "entry.js",
    modules: Array.from(new Set(resources)).sort(),
    owner: "typescript",
    requestedEngine: "v8",
    runtimePlatform: "windows",
    targetEvidenceClosed: true,
    runtimeBackend: {
      engine: "v8",
      runtimeKind: "embedded-js",
      dispatcherBackend: "native-typed-binding",
      targetEvidenceClosed: true,
    },
    scripts: [
      {
        className: "JsBradgeDirectBenchmark",
        source: "res://scripts/ts/JsBradgeDirectBenchmark.ts",
      },
    ],
    platforms: ["editor", "windows"],
  }, null, 2);
}

function benchmarkValidationSource() {
  return String.raw`extends SceneTree

const SAMPLE_PREFIX := "JSBRADGE_DIRECT_BENCHMARK_SAMPLE:"
const SCENE_PATH := "res://scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"


func _init() -> void:
	var scene: Node = load(SCENE_PATH).instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	var scripted_node: Node = scene.get_node_or_null("BenchmarkScriptedNode")
	if runtime == null or scripted_node == null:
		printerr("jsbradge_direct_benchmark_scene_invalid")
		quit(1)
		return

	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	var handle := ""
	var object_ref := {}
	for key in script_records.keys():
		var record: Dictionary = script_records.get(key, {})
		if String(record.get("className", "")) == "JsBradgeDirectBenchmark":
			handle = String(key)
			object_ref = record.get("object", {})
			break
	if handle.is_empty():
		printerr("jsbradge_direct_benchmark_handle_missing")
		quit(1)
		return
	if typeof(object_ref) != TYPE_DICTIONARY or int(object_ref.get("typedObjectHandle", 0)) <= 0:
		printerr("jsbradge_direct_benchmark_typed_object_missing:%s" % JSON.stringify(object_ref))
		quit(1)
		return

	var benchmark_root := Node3D.new()
	benchmark_root.name = "JsBradgeBenchmarkRootNode"
	scene.add_child(benchmark_root)
	var root_node_registration: Dictionary = runtime.call("register_external_object", "JsBradgeBenchmarkRootNode", benchmark_root, "Node3D")
	if root_node_registration.get("ok", false) != true:
		printerr("jsbradge_direct_benchmark_root_node_register_failed:%s" % JSON.stringify(root_node_registration))
		quit(1)
		return
	var root_node_ref = root_node_registration.get("value", {})
	if typeof(root_node_ref) != TYPE_DICTIONARY or int(root_node_ref.get("typedObjectHandle", 0)) <= 0:
		printerr("jsbradge_direct_benchmark_root_node_ref_missing:%s" % JSON.stringify(root_node_ref))
		quit(1)
		return

	var scenario_filter_env := OS.get_environment("JSBRADGE_DIRECT_BENCHMARK_SCENARIOS")
	var packed_scene_ref := _register_packed_scene(runtime)
	var batch_nodes := _register_batch_nodes(runtime, scene, 10000)
	var payload := {
		"handle": handle,
		"className": "JsBradgeDirectBenchmark",
		"sourcePath": "res://scripts/ts/JsBradgeDirectBenchmark.ts",
		"nodePath": String(scripted_node.get_path()),
		"object": root_node_ref,
		"scriptObject": object_ref,
		"packedScene": packed_scene_ref,
		"batchNodes": batch_nodes,
		"scenarioFilter": scenario_filter_env,
		"runBenchmark": true
	}
	var result: Dictionary = runtime.call("call_ts_instance", "godot.behaviour.update", payload)
	if result.get("ok", false) != true:
		printerr("jsbradge_direct_benchmark_dispatch_failed:%s" % JSON.stringify(result))
		quit(1)
		return

	var sample := {}
	for _index in range(60):
		await process_frame
		sample = _find_sample(runtime)
		if not sample.is_empty():
			break
	if sample.is_empty():
		printerr("jsbradge_direct_benchmark_sample_missing:%s" % JSON.stringify(runtime.call("get_recent_console_entries")))
		quit(1)
		return

	sample["platform"] = _platform_name()
	sample["godotVersion"] = String(Engine.get_version_info().get("string", ""))
	sample["jsEngine"] = _runtime_engine(runtime)
	sample["buildType"] = OS.get_environment("JSBRADGE_BENCHMARK_BUILD_TYPE") if OS.get_environment("JSBRADGE_BENCHMARK_BUILD_TYPE") != "" else "release"
	sample["device"] = {
		"os": OS.get_name(),
		"cpu": OS.get_processor_name() if OS.get_processor_name() != "" else "unknown-cpu",
		"gpu": _gpu_name(),
		"runtimeClass": "godot-v8-native"
	}

	var output_path := OS.get_environment("JSBRADGE_JS_SAMPLE_OUTPUT")
	if output_path.is_empty():
		printerr("jsbradge_direct_benchmark_output_missing")
		quit(1)
		return
	var file := FileAccess.open(output_path, FileAccess.WRITE)
	if file == null:
		printerr("jsbradge_direct_benchmark_output_open_failed:%s" % output_path)
		quit(1)
		return
	file.store_string(JSON.stringify(sample, "\t"))
	file.close()

	print("jsbradge_direct_benchmark_validation_passed")
	quit(0)


func _register_packed_scene(runtime: Node) -> Dictionary:
	var template := Node.new()
	template.name = "JsBradgeBenchmarkPackedTemplate"
	var packed := PackedScene.new()
	var pack_result := packed.pack(template)
	template.free()
	if pack_result != OK:
		return {}
	var registration: Dictionary = runtime.call("register_external_object", "JsBradgeBenchmarkPackedScene", packed, "PackedScene")
	return registration.get("value", {}) if registration.get("ok", false) == true else {}


func _register_batch_nodes(runtime: Node, parent: Node, count: int) -> Array:
	var nodes := []
	for index in range(count):
		var child := Node3D.new()
		child.name = "JsBradgeBatchNode%d" % index
		parent.add_child(child)
		var registration: Dictionary = runtime.call("register_external_object", "JsBradgeBatchNode%d" % index, child, "Node3D")
		if registration.get("ok", false) == true:
			nodes.push_back(registration.get("value", {}))
	return nodes


func _find_sample(runtime: Node) -> Dictionary:
	var entries: Array = runtime.call("get_recent_console_entries")
	for entry in entries:
		var message := String(entry.get("message", ""))
		if message.begins_with(SAMPLE_PREFIX):
			var parsed = JSON.parse_string(message.substr(SAMPLE_PREFIX.length()))
			if typeof(parsed) == TYPE_DICTIONARY:
				return parsed
	return {}


func _runtime_engine(runtime: Node) -> String:
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var backend: Dictionary = snapshot.get("backend", {})
	return String(backend.get("engine", "v8"))


func _platform_name() -> String:
	var name := OS.get_name().to_lower()
	if name.contains("windows"):
		return "windows-x64"
	if name.contains("android"):
		return "android"
	if name.contains("mac"):
		return "macos"
	if name.contains("linux"):
		return "linux"
	return name


func _gpu_name() -> String:
	var adapters := OS.get_video_adapter_driver_info()
	if adapters.size() > 0:
		return String(adapters[0])
	return "headless-or-unreported-gpu"
`;
}

function benchmarkEntrySource() {
  return String.raw`(function installJsBradgeDirectBenchmark(root) {
  const {
    Node3D,
    Vector3,
    createGlobalTypedBindingBridge,
    setGodotRuntimeBridge,
  } = require("jsbradge/godot");
  const SAMPLE_PREFIX = "JSBRADGE_DIRECT_BENCHMARK_SAMPLE:";

  const SCENARIOS = [
    { name: "object_create_free", iterations: 10000, run: runObjectCreateFree },
    { name: "method_call", iterations: 100000, run: runMethodCall },
    { name: "property_get_set", iterations: 100000, run: runPropertyGetSet },
    { name: "vector3_write", iterations: 100000, run: runVector3Write },
    { name: "builtin_vector_method", iterations: 100000, run: runBuiltinVectorMethod },
    { name: "signal_callback", iterations: 10000, run: runSignalCallback },
    {
      name: "diagnostic_property_name_alias",
      iterations: 100000,
      run: runDiagnosticPropertyNameAlias,
      comparableWithGodotJS: false,
      comparabilityNote: "diagnostic-only: measures JsBradge TS setName/getName facade plus native property alias"
    },
    {
      name: "diagnostic_property_name_direct",
      iterations: 100000,
      run: runDiagnosticPropertyNameDirect,
      comparableWithGodotJS: false,
      comparabilityNote: "diagnostic-only: measures direct native .name property accessor"
    },
    {
      name: "diagnostic_object_construct_only",
      iterations: 10000,
      run: runDiagnosticObjectConstructOnly,
      cleanup: cleanupDiagnosticNodes,
      comparableWithGodotJS: false,
      comparabilityNote: "diagnostic-only: measures direct Node3D construction; cleanup runs outside timing"
    },
    {
      name: "diagnostic_object_construct_add_remove",
      iterations: 10000,
      run: runDiagnosticObjectConstructAddRemove,
      cleanup: cleanupDiagnosticNodes,
      comparableWithGodotJS: false,
      comparabilityNote: "diagnostic-only: measures construction plus add/remove; cleanup runs outside timing"
    },
    {
      name: "diagnostic_object_construct_add_remove_queue_free",
      iterations: 10000,
      run: runDiagnosticObjectConstructAddRemoveQueueFree,
      comparableWithGodotJS: false,
      comparabilityNote: "diagnostic-only: mirrors object_create_free under an explicit diagnostic label"
    }
  ];
  const DEFAULT_SCENARIO_NAMES = new Set([
    "object_create_free",
    "method_call",
    "property_get_set",
    "vector3_write",
    "builtin_vector_method",
    "signal_callback"
  ]);

  class JsBradgeDirectBenchmark {
    constructor() {
      this.completed = false;
    }

    start(_context) {}

    update(context) {
      if (!context || context.runBenchmark !== true || this.completed) {
        return { event: "update", skipped: true };
      }
      this.completed = true;
      const sample = createSample(context);
      console.log(SAMPLE_PREFIX + JSON.stringify(sample));
      return { event: "benchmark", scenarios: sample.scenarios.length };
    }

    dispose() {}
  }

  function createSample(context) {
    setGodotRuntimeBridge(createGlobalTypedBindingBridge(root));
    const object = context.object || {};
    const typedObjectHandle = Number(object.typedObjectHandle || object.objectHandle || object.handle || 0);
    if (!typedObjectHandle) {
      throw new Error("typedObjectHandle is missing.");
    }
    const rootNode = new Node3D(typedObjectHandle);
    const state = {
      rootNode,
      vector: new Vector3(3, 0, 4),
      diagnosticNodes: []
    };
    return {
      schemaVersion: 1,
      engine: "jsbradge",
      sampleSource: "measured-same-device-benchmark",
      scenarios: selectedScenarios(context).map(function (scenario) {
        return measureScenario(state, scenario);
      })
    };
  }

  function selectedScenarios(context) {
    const scenarioFilter = String(context && context.scenarioFilter || "").trim();
    if (!scenarioFilter) {
      return SCENARIOS.filter(function (scenario) {
        return DEFAULT_SCENARIO_NAMES.has(scenario.name);
      });
    }
    const requested = new Set(scenarioFilter.split(/[,\s]+/).filter(Boolean));
    const selected = SCENARIOS.filter(function (scenario) {
      return requested.has(scenario.name);
    });
    if (selected.length === 0) {
      throw new Error("No JsBradge benchmark scenarios matched scenarioFilter: " + scenarioFilter);
    }
    return selected;
  }

  function measureScenario(state, scenario) {
    scenario.run(state, Math.min(1000, scenario.iterations));
    if (typeof scenario.cleanup === "function") {
      scenario.cleanup(state);
    }
    const samplesNs = [];
    for (let round = 0; round < 9; round += 1) {
      const started = nowMs();
      scenario.run(state, scenario.iterations);
      const elapsedMs = Math.max(1, nowMs() - started);
      samplesNs.push((elapsedMs * 1000000) / scenario.iterations);
      if (typeof scenario.cleanup === "function") {
        scenario.cleanup(state);
      }
    }
    const sorted = samplesNs.slice().sort(function (a, b) { return a - b; });
    return {
      name: scenario.name,
      iterations: scenario.iterations,
      avgNs: roundNumber(avg(samplesNs)),
      p50Ns: roundNumber(percentileSorted(sorted, 0.5)),
      p95Ns: roundNumber(percentileSorted(sorted, 0.95)),
      p99Ns: roundNumber(percentileSorted(sorted, 0.99)),
      maxNs: roundNumber(sorted[sorted.length - 1]),
      allocBytesPerOp: 0,
      peakMemoryBytes: 0,
      comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
      comparabilityNote: scenario.comparabilityNote || "",
      samplesNs: samplesNs.map(roundNumber)
    };
  }

  function runObjectCreateFree(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const node = new Node3D();
      state.rootNode.addChild(node);
      state.rootNode.removeChild(node);
      node.free();
    }
  }

  function runMethodCall(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      sink += Number(state.rootNode.getInstanceId() & 1);
    }
    return sink;
  }

  function runPropertyGetSet(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.setName("JsBradgeBenchmark" + (index & 255));
      sink += String(state.rootNode.getName() || "").length;
    }
    return sink;
  }

  function runDiagnosticPropertyNameAlias(state, iterations) {
    return runPropertyGetSet(state, iterations);
  }

  function runDiagnosticPropertyNameDirect(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.name = "JsBradgeBenchmark" + (index & 255);
      sink += String(state.rootNode.name || "").length;
    }
    return sink;
  }

  function runDiagnosticObjectConstructOnly(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      state.diagnosticNodes.push(new Node3D());
    }
  }

  function runDiagnosticObjectConstructAddRemove(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const node = new Node3D();
      state.rootNode.addChild(node);
      state.rootNode.removeChild(node);
      state.diagnosticNodes.push(node);
    }
  }

  function runDiagnosticObjectConstructAddRemoveQueueFree(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const node = new Node3D();
      state.rootNode.addChild(node);
      state.rootNode.removeChild(node);
      node.queueFree();
    }
  }

  function cleanupDiagnosticNodes(state) {
    for (let index = 0; index < state.diagnosticNodes.length; index += 1) {
      const node = state.diagnosticNodes[index];
      if (node && typeof node.free === "function") {
        node.free();
      } else if (node && typeof node.queueFree === "function") {
        node.queueFree();
      }
    }
    state.diagnosticNodes.length = 0;
  }

  function runVector3Write(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.position = new Vector3(index & 255, (index + 1) & 255, (index + 2) & 255);
    }
  }

  function runBuiltinVectorMethod(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      const normalized = state.vector.normalized();
      sink += state.vector.dot(normalized);
    }
    return sink;
  }

  function runSignalCallback(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.connectTreeExited("jsbradge_direct_benchmark_tree_exited");
      sink += 1;
    }
    return sink;
  }

  function nowMs() {
    if (root.performance && typeof root.performance.now === "function") {
      return root.performance.now();
    }
    return Date.now();
  }

  function avg(values) {
    return values.reduce(function (total, value) { return total + value; }, 0) / values.length;
  }

  function percentileSorted(sorted, ratio) {
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
  }

  function roundNumber(value) {
    return Number(Number(value).toFixed(3));
  }

  root.JsBradgeDirectBenchmark = JsBradgeDirectBenchmark;
})(globalThis);
`;
}

function normalizeSamples(values, scenarioName) {
  assert.ok(Array.isArray(values), `${scenarioName}.samplesNs missing`);
  const samples = values.map(Number).filter(Number.isFinite);
  assert.ok(samples.length > 0, `${scenarioName}.samplesNs empty`);
  return samples;
}

function avg(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function round(value) {
  return Number(Number(value).toFixed(3));
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    switch (arg) {
      case "--write-project":
        options.writeProject = true;
        break;
      case "--run":
        options.run = true;
        break;
      case "--godot-bin":
        options.godotBin = next;
        index += 1;
        break;
      case "--project-dir":
        options.projectDir = next;
        index += 1;
        break;
      case "--output":
        options.outputPath = next;
        index += 1;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2));
  if (options.run) {
    const result = runJsBradgeBenchmark(options);
    console.log(`JsBradge 实测样本已生成：${path.relative(root, result.outputPath)}`);
  } else {
    const project = createJsBradgeBenchmarkProject(options);
    console.log(`JsBradge benchmark 工程已生成：${path.relative(root, project.projectDir)}`);
  }
}

module.exports = {
  JSBRADGE_RUNNER_SCENARIOS,
  JSBRADGE_DIAGNOSTIC_SCENARIOS,
  DEFAULT_JSBRADGE_BENCHMARK_TIMEOUT_MS,
  createJsBradgeBenchmarkProject,
  createJsBradgeSampleFromRaw,
  resolveJsBradgeGodotExecutable,
  buildJsBradgeRunnerCommand,
  runJsBradgeBenchmark,
};
