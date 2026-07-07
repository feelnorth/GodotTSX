#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_PROJECT_DIR = path.join(root, ".generated", "godotjs-direct-benchmark", "godotjs-project");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated-checks", "godotjs-direct-benchmark", "godotjs-sample.json");
const DEFAULT_GODOTJS_BIN = "D:\\godot-v8\\godot.windows.editor.x86_64.exe";

const GODOTJS_RUNNER_SCENARIOS = Object.freeze([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);
const GODOTJS_DIAGNOSTIC_SCENARIOS = Object.freeze([
  "diagnostic_property_name_alias",
  "diagnostic_property_name_direct",
  "diagnostic_object_construct_only",
  "diagnostic_object_construct_add_remove",
  "diagnostic_object_construct_add_remove_queue_free",
]);

function createGodotJsBenchmarkProject(options = {}) {
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "project.godot"), projectGodotSource(), "utf8");
  fs.writeFileSync(path.join(projectDir, "main.tscn"), mainSceneSource(), "utf8");
  fs.writeFileSync(path.join(projectDir, "benchmark_runner.js"), benchmarkRunnerSource(), "utf8");
  return {
    projectDir,
    mainScene: path.join(projectDir, "main.tscn"),
    runnerScript: path.join(projectDir, "benchmark_runner.js"),
  };
}

function createGodotJsSampleFromRaw(raw) {
  assert.equal(raw.engine, "godotjs");
  assert.ok(Array.isArray(raw.scenarios), "godotjs raw scenarios missing");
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
    };
  });
  for (const name of GODOTJS_RUNNER_SCENARIOS) {
    assert.ok(scenarios.some(item => item.name === name), `godotjs scenario missing: ${name}`);
  }
  return {
    schemaVersion: 1,
    engine: "godotjs",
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

function resolveGodotJsExecutable(options = {}) {
  const env = options.env || process.env;
  const fileExists = options.fileExists || fs.existsSync;
  const candidates = [
    env.GODOTJS_BIN,
    env.GODOT_V8_BIN,
    env.GODOT_BIN,
    env.GODOT4_BIN,
    DEFAULT_GODOTJS_BIN,
  ].filter(Boolean);
  const found = candidates.find(candidate => fileExists(candidate));
  if (!found) {
    throw new Error(
      `未找到 GodotJS/Godot V8 可执行文件。请设置 GODOTJS_BIN，或确认默认路径存在：${DEFAULT_GODOTJS_BIN}`,
    );
  }
  return found;
}

function buildGodotJsRunnerCommand(options = {}) {
  const godotBin = path.resolve(options.godotBin || resolveGodotJsExecutable(options));
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  return {
    command: godotBin,
    args: [
      "--headless",
      "--path",
      projectDir,
      "--quit-after",
      "120",
      "--",
      "--jsbradge-godotjs-direct-benchmark",
    ],
    env: {
      ...process.env,
      ...(options.env || {}),
      JSBRADGE_GODOTJS_BENCHMARK_OUTPUT: outputPath,
      JSBRADGE_GODOTJS_BENCHMARK_BUILD_TYPE: options.buildType || "editor-headless",
    },
  };
}

function runGodotJsBenchmark(options = {}) {
  const project = createGodotJsBenchmarkProject(options);
  const command = buildGodotJsRunnerCommand({
    ...options,
    projectDir: project.projectDir,
  });
  fs.mkdirSync(path.dirname(command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT), { recursive: true });
  if (fs.existsSync(command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT)) {
    fs.rmSync(command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT, { force: true });
  }
  const result = childProcess.spawnSync(command.command, command.args, {
    cwd: root,
    env: command.env,
    encoding: "utf8",
    timeout: Number(options.timeoutMs || 120000),
  });
  if (result.status !== 0) {
    throw new Error(
      [
        `GodotJS benchmark runner failed with code ${result.status}.`,
        result.stdout || "",
        result.stderr || "",
      ].join("\n"),
    );
  }
  const outputPath = command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT;
  assert.ok(fs.existsSync(outputPath), `GodotJS benchmark sample missing: ${outputPath}`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8").replace(/^\uFEFF/, ""));
  const normalized = createGodotJsSampleFromRaw(sample);
  fs.writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return {
    project,
    outputPath,
    sample: normalized,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function projectGodotSource() {
  return [
    "config_version=5",
    "",
    "[application]",
    "",
    'config/name="JsBradge GodotJS Direct Benchmark"',
    'run/main_scene="res://main.tscn"',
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

function mainSceneSource() {
  return [
    '[gd_scene load_steps=2 format=3]',
    "",
    '[ext_resource type="Script" path="res://benchmark_runner.js" id="1_bench"]',
    "",
    '[node name="GodotJsBenchmarkRunner" type="Node"]',
    'script = ExtResource("1_bench")',
    "",
  ].join("\n");
}

function benchmarkRunnerSource() {
  return String.raw`"use strict";

const {
  Callable,
  Engine,
  FileAccess,
  Node,
  Node3D,
  OS,
  Time,
  Vector3,
} = require("godot");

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
    comparabilityNote: "diagnostic-only: measures GodotJS set_name/get_name methods",
  },
  {
    name: "diagnostic_property_name_direct",
    iterations: 100000,
    run: runDiagnosticPropertyNameDirect,
    comparableWithGodotJS: false,
    comparabilityNote: "diagnostic-only: measures GodotJS .name property accessor",
  },
  {
    name: "diagnostic_object_construct_only",
    iterations: 10000,
    run: runDiagnosticObjectConstructOnly,
    cleanup: cleanupDiagnosticNodes,
    comparableWithGodotJS: false,
    comparabilityNote: "diagnostic-only: measures direct Node3D construction; cleanup runs outside timing",
  },
  {
    name: "diagnostic_object_construct_add_remove",
    iterations: 10000,
    run: runDiagnosticObjectConstructAddRemove,
    cleanup: cleanupDiagnosticNodes,
    comparableWithGodotJS: false,
    comparabilityNote: "diagnostic-only: measures construction plus add/remove; cleanup runs outside timing",
  },
  {
    name: "diagnostic_object_construct_add_remove_queue_free",
    iterations: 10000,
    run: runDiagnosticObjectConstructAddRemoveQueueFree,
    comparableWithGodotJS: false,
    comparabilityNote: "diagnostic-only: mirrors object_create_free under an explicit diagnostic label",
  },
];
const DEFAULT_SCENARIO_NAMES = new Set([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);

class GodotJsBenchmarkRunner extends Node {
  onTreeExited() {}

  _ready() {
    try {
      const output = OS.get_environment("JSBRADGE_GODOTJS_BENCHMARK_OUTPUT") || "user://godotjs-sample.json";
      const sample = createSample(this);
      writeJson(output, sample);
      console.log("[JsBradge][GodotJSBenchmark] sample written: " + output);
      this.get_tree().quit(0);
    } catch (error) {
      console.error("[JsBradge][GodotJSBenchmark] failed: " + (error && error.stack ? error.stack : String(error)));
      this.get_tree().quit(1);
    }
  }
}

function createSample(owner) {
  const rootNode = new Node3D();
  owner.add_child(rootNode);
  const state = { rootNode, vector: new Vector3(3, 0, 4), signalCallable: new Callable(owner, "onTreeExited"), diagnosticNodes: [] };
  const scenarios = [];
  for (const scenario of selectedScenarios()) {
    scenarios.push(measureScenario(state, scenario));
  }
  owner.remove_child(rootNode);
  rootNode.free();
  return {
    schemaVersion: 1,
    engine: "godotjs",
    sampleSource: "measured-same-device-benchmark",
    platform: platformName(),
    godotVersion: godotVersion(),
    jsEngine: "v8",
    buildType: OS.get_environment("JSBRADGE_GODOTJS_BENCHMARK_BUILD_TYPE") || "release",
    device: {
      os: OS.get_name(),
      cpu: OS.get_processor_name() || "unknown-cpu",
      gpu: videoAdapter(),
      runtimeClass: "godot-v8-native",
    },
    scenarios,
  };
}

function selectedScenarios() {
  const scenarioFilter = String(OS.get_environment("JSBRADGE_GODOTJS_BENCHMARK_SCENARIOS") || "").trim();
  if (!scenarioFilter) {
    return SCENARIOS.filter((scenario) => DEFAULT_SCENARIO_NAMES.has(scenario.name));
  }
  const requested = new Set(scenarioFilter.split(/[,\s]+/).filter(Boolean));
  const selected = SCENARIOS.filter((scenario) => requested.has(scenario.name));
  if (selected.length === 0) {
    throw new Error("No GodotJS benchmark scenarios matched JSBRADGE_GODOTJS_BENCHMARK_SCENARIOS: " + scenarioFilter);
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
    const start = Time.get_ticks_usec();
    scenario.run(state, scenario.iterations);
    const elapsedUsec = Math.max(1, Time.get_ticks_usec() - start);
    samplesNs.push((elapsedUsec * 1000) / scenario.iterations);
    if (typeof scenario.cleanup === "function") {
      scenario.cleanup(state);
    }
  }
  const sorted = samplesNs.slice().sort((a, b) => a - b);
  return {
    name: scenario.name,
    iterations: scenario.iterations,
    avgNs: round(avg(samplesNs)),
    p50Ns: round(percentileSorted(sorted, 0.5)),
    p95Ns: round(percentileSorted(sorted, 0.95)),
    p99Ns: round(percentileSorted(sorted, 0.99)),
    maxNs: round(sorted[sorted.length - 1]),
    allocBytesPerOp: 0,
    peakMemoryBytes: 0,
    comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
    comparabilityNote: scenario.comparabilityNote || "",
    samplesNs: samplesNs.map(round),
  };
}

function runMethodCall(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    sink += Number(state.rootNode.get_instance_id() & 1);
  }
  return sink;
}

function runPropertyGetSet(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    state.rootNode.set_name("JsBradgeBenchmark" + (i & 255));
    sink += String(state.rootNode.get_name() || "").length;
  }
  return sink;
}

function runDiagnosticPropertyNameAlias(state, iterations) {
  return runPropertyGetSet(state, iterations);
}

function runDiagnosticPropertyNameDirect(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    state.rootNode.name = "JsBradgeBenchmark" + (i & 255);
    sink += String(state.rootNode.name || "").length;
  }
  return sink;
}

function runVector3Write(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    state.rootNode.position = new Vector3(i & 255, (i + 1) & 255, (i + 2) & 255);
  }
}

function runBuiltinVectorMethod(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    const normalized = state.vector.normalized();
    sink += state.vector.dot(normalized);
  }
  return sink;
}

function runObjectCreateFree(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const node = new Node3D();
    state.rootNode.add_child(node);
    state.rootNode.remove_child(node);
    node.free();
  }
}

function runDiagnosticObjectConstructOnly(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    state.diagnosticNodes.push(new Node3D());
  }
}

function runDiagnosticObjectConstructAddRemove(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const node = new Node3D();
    state.rootNode.add_child(node);
    state.rootNode.remove_child(node);
    state.diagnosticNodes.push(node);
  }
}

function runDiagnosticObjectConstructAddRemoveQueueFree(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const node = new Node3D();
    state.rootNode.add_child(node);
    state.rootNode.remove_child(node);
    node.queue_free();
  }
}

function cleanupDiagnosticNodes(state) {
  for (let i = 0; i < state.diagnosticNodes.length; i += 1) {
    state.diagnosticNodes[i].queue_free();
  }
  state.diagnosticNodes.length = 0;
}

function runSignalCallback(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    if (!state.rootNode.is_connected("tree_exited", state.signalCallable)) {
      state.rootNode.connect("tree_exited", state.signalCallable);
    }
    sink += 1;
  }
  return sink;
}

function writeJson(filePath, value) {
  const file = FileAccess.open(filePath, FileAccess.ModeFlags.WRITE);
  if (!file) {
    throw new Error("无法打开输出文件: " + filePath);
  }
  file.store_string(JSON.stringify(value, null, 2));
  file.close();
}

function platformName() {
  const name = String(OS.get_name() || "unknown").toLowerCase();
  if (name.includes("windows")) return "windows-x64";
  if (name.includes("android")) return "android";
  if (name.includes("mac")) return "macos";
  if (name.includes("linux")) return "linux";
  return name;
}

function godotVersion() {
  const info = Engine.get_version_info();
  return String(info.string || info.hex || "4.6.1");
}

function videoAdapter() {
  try {
    const info = OS.get_video_adapter_driver_info();
    if (info && typeof info.size === "function" && info.size() > 0) {
      return Array.from(info).join(" ");
    }
  } catch (_error) {
  }
  return "headless-or-unreported-gpu";
}

function avg(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentileSorted(sorted, ratio) {
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function round(value) {
  return Number(Number(value).toFixed(3));
}

exports.default = GodotJsBenchmarkRunner;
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
    const result = runGodotJsBenchmark(options);
    console.log(`GodotJS 实测样本已生成：${path.relative(root, result.outputPath)}`);
  } else {
    const project = createGodotJsBenchmarkProject(options);
    console.log(`GodotJS benchmark 工程已生成：${path.relative(root, project.projectDir)}`);
  }
}

module.exports = {
  GODOTJS_RUNNER_SCENARIOS,
  GODOTJS_DIAGNOSTIC_SCENARIOS,
  createGodotJsBenchmarkProject,
  createGodotJsSampleFromRaw,
  resolveGodotJsExecutable,
  buildGodotJsRunnerCommand,
  runGodotJsBenchmark,
};
