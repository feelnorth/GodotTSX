#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const SOURCE_PROJECT_DIR = path.join(root, "godot-js-bridge-demo");
const DEFAULT_ROOT_DIR = path.join(root, ".generated", "jsbradge-direct-benchmark");
const DEFAULT_PROJECT_DIR = path.join(DEFAULT_ROOT_DIR, "godot-js-bridge-demo");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated-checks", "godotjs-direct-benchmark", "jsbradge-sample.json");
const DEFAULT_GODOT_BIN = "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe";

const JSBRADGE_RUNNER_SCENARIOS = Object.freeze([
  "method_call_empty",
  "property_get_set",
  "vector3_set_position",
  "object_create_free",
  "signal_or_callback",
  "batch_transform_1k",
  "batch_transform_10k",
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
  writeFile(path.join(sampleDir, "jsbradge.bundle.json"), benchmarkManifestSource());
  writeFile(path.join(sampleDir, "entry.js"), benchmarkEntrySource());

  return {
    rootDir,
    projectDir,
    scenePath: path.join(projectDir, "scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"),
    runnerScript: path.join(projectDir, "tests/headless_jsbradge_direct_benchmark_validation.gd"),
    manifestPath: path.join(sampleDir, "jsbradge.bundle.json"),
    entryPath: path.join(sampleDir, "entry.js"),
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
      JSBRADGE_BENCHMARK_BUILD_TYPE: options.buildType || "release",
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
    timeout: Number(options.timeoutMs || 180000),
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

function benchmarkManifestSource() {
  return JSON.stringify({
    name: "jsbradge-direct-benchmark",
    entry: "entry.js",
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

	var packed_scene_ref := _register_packed_scene(runtime)
	var batch_nodes := _register_batch_nodes(runtime, scene, 10000)
	var payload := {
		"handle": handle,
		"className": "JsBradgeDirectBenchmark",
		"sourcePath": "res://scripts/ts/JsBradgeDirectBenchmark.ts",
		"nodePath": String(scripted_node.get_path()),
		"object": object_ref,
		"packedScene": packed_scene_ref,
		"batchNodes": batch_nodes,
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
  const CLASS_NODE = 1001;
  const CLASS_NODE3D = 1002;
  const CLASS_PACKED_SCENE = 1005;
  const METHOD_GET_INSTANCE_ID = 3000;
  const METHOD_NODE_ADD_CHILD = 3003;
  const METHOD_NODE_REMOVE_CHILD = 3004;
  const METHOD_NODE_QUEUE_FREE = 3005;
  const METHOD_PACKED_SCENE_INSTANTIATE = 3006;
  const PROPERTY_NODE3D_POSITION = 4001;
  const PROPERTY_NODE_NAME = 4005;
  const SIGNAL_NODE_TREE_EXITED = 5001;
  const SAMPLE_PREFIX = "JSBRADGE_DIRECT_BENCHMARK_SAMPLE:";

  const SCENARIOS = [
    { name: "method_call_empty", iterations: 250000, run: runMethodCallEmpty },
    { name: "property_get_set", iterations: 160000, run: runPropertyGetSet },
    { name: "vector3_set_position", iterations: 160000, run: runVector3SetPosition },
    { name: "object_create_free", iterations: 12000, run: runObjectCreateFree },
    { name: "signal_or_callback", iterations: 120000, run: runSignalOrCallback },
    { name: "batch_transform_1k", iterations: 10000, run: function (state) { return runBatchTransform(state, 1000); } },
    { name: "batch_transform_10k", iterations: 10000, run: function (state) { return runBatchTransform(state, 10000); } }
  ];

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
    const typed = root.__jsbradgeTypedGodot;
    if (!typed || typeof typed.wrap !== "function") {
      throw new Error("__jsbradgeTypedGodot is not installed.");
    }
    const object = context.object || {};
    const typedObjectHandle = Number(object.typedObjectHandle || object.objectHandle || object.handle || 0);
    if (!typedObjectHandle) {
      throw new Error("typedObjectHandle is missing.");
    }
    const rootNode = typed.wrap(CLASS_NODE, typedObjectHandle);
    const rootNode3D = typed.wrap(CLASS_NODE3D, typedObjectHandle);
    const packedSceneRef = context.packedScene || {};
    const packedSceneHandle = Number(packedSceneRef.typedObjectHandle || packedSceneRef.objectHandle || packedSceneRef.handle || 0);
    const packedScene = packedSceneHandle ? typed.wrap(CLASS_PACKED_SCENE, packedSceneHandle) : null;
    const batchNodes = Array.isArray(context.batchNodes)
      ? context.batchNodes.map(function (item) {
          const handle = Number(item && (item.typedObjectHandle || item.objectHandle || item.handle) || 0);
          return handle ? typed.wrap(CLASS_NODE3D, handle) : null;
        }).filter(Boolean)
      : [];
    const state = {
      rootNode,
      rootNode3D,
      packedScene,
      batchNodes
    };
    return {
      schemaVersion: 1,
      engine: "jsbradge",
      sampleSource: "measured-same-device-benchmark",
      scenarios: SCENARIOS.map(function (scenario) {
        return measureScenario(state, scenario);
      })
    };
  }

  function measureScenario(state, scenario) {
    scenario.run(state, Math.min(1000, scenario.iterations));
    const samplesNs = [];
    for (let round = 0; round < 9; round += 1) {
      const started = nowMs();
      scenario.run(state, scenario.iterations);
      const elapsedMs = Math.max(1, nowMs() - started);
      samplesNs.push((elapsedMs * 1000000) / scenario.iterations);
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
      comparableWithGodotJS: scenario.name !== "object_create_free" && scenario.name !== "signal_or_callback",
      comparabilityNote: comparabilityNote(scenario.name),
      samplesNs: samplesNs.map(roundNumber)
    };
  }

  function runMethodCallEmpty(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      sink += Number(state.rootNode.call(METHOD_GET_INSTANCE_ID) & 1);
    }
    return sink;
  }

  function runPropertyGetSet(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.setProperty(PROPERTY_NODE_NAME, "JsBradgeBenchmark" + (index & 255));
      sink += String(state.rootNode.getProperty(PROPERTY_NODE_NAME) || "").length;
    }
    return sink;
  }

  function runVector3SetPosition(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode3D.setProperty(PROPERTY_NODE3D_POSITION, {
        x: index & 255,
        y: (index + 1) & 255,
        z: (index + 2) & 255
      });
    }
  }

  function runObjectCreateFree(state, iterations) {
    if (!state.packedScene) {
      throw new Error("packedScene typed handle is missing.");
    }
    for (let index = 0; index < iterations; index += 1) {
      const node = state.packedScene.call(METHOD_PACKED_SCENE_INSTANTIATE);
      state.rootNode.call(METHOD_NODE_ADD_CHILD, node);
      state.rootNode.call(METHOD_NODE_REMOVE_CHILD, node);
      node.call(METHOD_NODE_QUEUE_FREE);
    }
  }

  function runSignalOrCallback(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.connectSignal(SIGNAL_NODE_TREE_EXITED, "jsbradge_direct_benchmark_" + (index & 255));
      sink += index & 1;
    }
    return sink;
  }

  function runBatchTransform(state, count) {
    if (state.batchNodes.length < count) {
      throw new Error("batchNodes missing: required " + count + ", got " + state.batchNodes.length);
    }
    for (let index = 0; index < count; index += 1) {
      state.batchNodes[index].setProperty(PROPERTY_NODE3D_POSITION, {
        x: index & 255,
        y: (index * 2) & 255,
        z: (index * 3) & 255
      });
    }
  }

  function comparabilityNote(name) {
    if (name === "object_create_free") {
      return "JsBradge has no generic typed JS new/free yet; this case uses PackedScene.instantiate/add/remove/queue_free, not GodotJS new Object/free.";
    }
    if (name === "signal_or_callback") {
      return "JsBradge generated signal fast path validates signal connect only, not GodotJS Callable.callv callback invocation.";
    }
    return "";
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
  createJsBradgeBenchmarkProject,
  createJsBradgeSampleFromRaw,
  resolveJsBradgeGodotExecutable,
  buildJsBradgeRunnerCommand,
  runJsBradgeBenchmark,
};
