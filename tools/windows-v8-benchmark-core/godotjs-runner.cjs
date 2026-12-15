#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildStartupEnvironment, prepareStartupEnvironment, startupEnvironmentEvidence } = require("./startup-environment.cjs");
const {
  assertStrictJsonDomain,
  deriveBenchmarkArtifactPaths,
  finalizeBenchmarkRunEvidence,
  prepareBenchmarkRunEvidence,
  writeBenchmarkProvenance,
} = require("./report-writer.cjs");
const {
  runWindowsScheduledProcessSync,
  windowsNativeProcessEvidencePowerShellSource,
} = require("./windows-process-scheduling.cjs");
const {
  stageBenchmarkEvidenceExtension,
} = require("./benchmark-evidence-extension.cjs");
const {
  WORKLOAD_SCENARIO_NAMES,
  createWorkloadFunctionsSource,
  createWorkloadRuntimeConstantsSource,
  createWorkloadScenarioDefinitionsSource,
} = require("../windows-v8-canonical-commercial/workload-runtime-source.cjs");
const { createJsInterleaveClientSource } = require("./interleaved-coordinator.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_PROJECT_DIR = path.join(root, ".generated", "windows-v8-benchmark-core", "godotjs-project");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated-checks", "windows-v8-benchmark-core", "godotjs-sample.json");
const DEFAULT_GODOTJS_BIN = "D:\\godot-v8\\godot.windows.editor.x86_64.exe";

function executeWithGuaranteedCleanup(operation, cleanup, label) {
  let result;
  let primaryError = null;
  try {
    result = operation();
  } catch (error) {
    primaryError = error;
  }
  let cleanupError = null;
  try {
    cleanup();
  } catch (error) {
    cleanupError = error;
  }
  if (primaryError && cleanupError) {
    throw new AggregateError([primaryError, cleanupError], label + " failed and cleanup also failed");
  }
  if (primaryError) throw primaryError;
  if (cleanupError) throw cleanupError;
  return result;
}

function executeCleanupSteps(steps, label) {
  const errors = [];
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, label + " cleanup failed");
}

function splitSignedSafeIntegerWords(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError("Observable sink value must be a safe integer");
  }
  const high = Math.floor(value / 0x100000000);
  const low = value - high * 0x100000000;
  return { lowWord: low | 0, highWord: high | 0 };
}

function foldObservableSinkValue(currentSink, value) {
  const words = splitSignedSafeIntegerWords(value);
  let sink = Math.imul((currentSink | 0) ^ words.lowWord, 1664525) + 1013904223 | 0;
  sink = Math.imul(sink ^ words.highWord, 1664525) + 1013904223 | 0;
  return sink;
}

const GODOTJS_RUNNER_SCENARIOS = Object.freeze([
  "object_create_free",
  "object_return_first_materialization",
  "object_identity_cache_hit",
  "object_explicit_free",
  "node_parent_destroy",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
  "array_create_push_get_mutate",
  "dictionary_create_set_get_mutate",
  "packed_byte_array_create_index_read_write",
  "packed_int32_array_create_index_read_write",
  "packed_int64_array_create_index_read_write",
  "packed_float32_array_create_index_read_write",
  "packed_float64_array_create_index_read_write",
  "packed_string_array_create_index_read_write",
  "packed_vector2_array_create_index_read_write",
  "packed_vector3_array_create_index_read_write",
  "packed_vector4_array_create_index_read_write",
  "packed_color_array_create_index_read_write",
]);
const GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS = WORKLOAD_SCENARIO_NAMES;

function createGodotJsBenchmarkProject(options = {}) {
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const layout = resolveGodotJsProjectLayout(projectDir, options.buildType);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "project.godot"), projectGodotSource(), "utf8");
  fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, ".godot", "global_script_class_cache.cfg"),
    "list=[]\n",
    "utf8",
  );
  fs.writeFileSync(path.join(projectDir, "main.tscn"), mainSceneSource(layout.resourcePath), "utf8");
  fs.mkdirSync(path.dirname(layout.runnerScript), { recursive: true });
  fs.writeFileSync(layout.runnerScript, benchmarkRunnerSource(), "utf8");
  if (layout.compiledRunnerScript) {
    fs.mkdirSync(path.dirname(layout.compiledRunnerScript), { recursive: true });
    fs.writeFileSync(layout.compiledRunnerScript, benchmarkRunnerSource(), "utf8");
  }
  const evidenceExtension = stageBenchmarkEvidenceExtension(projectDir);
  return {
    projectDir,
    mainScene: path.join(projectDir, "main.tscn"),
    runnerScript: layout.runnerScript,
    compiledRunnerScript: layout.compiledRunnerScript,
    resourcePath: layout.resourcePath,
    layoutMode: layout.mode,
    evidenceExtension,
  };
}

function resolveGodotJsProjectLayout(projectDir, buildType) {
  if (buildType === "template-release-headless") {
    return {
      mode: "template-release-javascript-export-layout",
      resourcePath: "res://.godot/GodotJS/benchmark_runner.js",
      runnerScript: path.join(projectDir, "benchmark_runner.ts"),
      compiledRunnerScript: path.join(projectDir, ".godot", "GodotJS", "benchmark_runner.js"),
    };
  }
  return {
    mode: "tools-direct-javascript-layout",
    resourcePath: "res://benchmark_runner.js",
    runnerScript: path.join(projectDir, "benchmark_runner.js"),
    compiledRunnerScript: null,
  };
}

function createGodotJsSampleFromRaw(raw, options = {}) {
  assert.equal(raw.engine, "godotjs");
  assert.match(
    raw.jsEngineVersion,
    /v8/i,
    "godotjs jsEngineVersion must come from godot-jsb.impl and identify V8",
  );
  const measurementProtocol = normalizeMeasurementProtocol(raw.measurementProtocol);
  assert.ok(Array.isArray(raw.scenarios), "godotjs raw scenarios missing");
  const scenarios = raw.scenarios.map(scenario => {
    const samples = normalizeSamples(scenario.samplesNs, scenario.name);
    assert.equal(
      samples.length,
      measurementProtocol.sampleRounds,
      `${scenario.name}.samplesNs must match measurementProtocol.sampleRounds`,
    );
    return {
      name: scenario.name,
      iterations: Number(scenario.iterations),
      avgNs: avg(samples),
      p50Ns: percentile(samples, 0.5),
      p95Ns: percentile(samples, 0.95),
      sampleRounds: samples.length,
      maxNs: Math.max(...samples),
      allocBytesPerOp: nullableNumber(scenario.allocBytesPerOp),
      peakMemoryBytes: nullableNumber(scenario.peakMemoryBytes),
      comparableWithGodotTSX: scenario.comparableWithGodotTSX !== false,
      comparabilityNote: String(scenario.comparabilityNote || ""),
      ...(scenario.commercialWorkload === true ? {
        commercialWorkload: true,
        contractStaticConstantsVerified: scenario.contractStaticConstantsVerified === true,
        workloadContractSha256: String(scenario.workloadContractSha256 || ""),
      } : {}),
      ...normalizeScenarioObservableEvidence(scenario, measurementProtocol),
      samplesNs: [...samples],
    };
  });
  const expectedScenarios = options.expectedScenarios || GODOTJS_RUNNER_SCENARIOS;
  assert.deepEqual(
    scenarios.map(item => item.name),
    expectedScenarios,
    "GodotJS raw benchmark scenarios must exactly match the selected scenario contract",
  );
  const coreScenarioCount = scenarios.filter(scenario => GODOTJS_RUNNER_SCENARIOS.includes(scenario.name)).length;
  return {
    schemaVersion: 1,
    engine: "godotjs",
    sampleSource: "measured-same-device-benchmark",
    platform: raw.platform || "windows-x64",
    godotVersion: raw.godotVersion,
    jsEngine: raw.jsEngine || "v8",
    jsEngineVersion: raw.jsEngineVersion,
    buildType: raw.buildType || "release",
    clockSource: raw.clockSource,
    timingBoundary: raw.timingBoundary,
    measurementOrder: measurementProtocol.name,
    measurementProtocol,
    processId: Number(raw.processId),
    processScheduling: raw.processScheduling,
    observableSink: normalizeObservableSink(raw.observableSink, scenarios.length, measurementProtocol),
    coreObservableSink: normalizeObservableSink(
      raw.coreObservableSink,
      coreScenarioCount,
      measurementProtocol,
      "coreObservableSink",
    ),
    device: {
      os: raw.device?.os || os.type(),
      cpu: raw.device?.cpu || os.cpus()[0]?.model || "unknown-cpu",
      gpu: raw.device?.gpu || "headless-or-unreported-gpu",
      runtimeClass: raw.device?.runtimeClass || "godot-v8-native",
    },
    scenarios,
  };
}

function normalizeScenarioObservableEvidence(scenario, measurementProtocol) {
  assert.ok(Number.isSafeInteger(scenario.observableResult), `${scenario.name}.observableResult must be a safe integer`);
  const iterations = Number(scenario.iterations);
  const evidence = { observableResult: Number(scenario.observableResult) };
  if (scenario.name === "method_call") {
    assert.equal(scenario.methodChildCount, 1, "method_call.methodChildCount must equal 1");
    assert.equal(evidence.observableResult, iterations, "method_call.observableResult mismatch");
    evidence.methodChildCount = 1;
  } else if (scenario.name === "property_get_set") {
    assert.equal(scenario.finalProcessMode, 3, "property_get_set.finalProcessMode must equal 3");
    assert.equal(evidence.observableResult, Math.floor(iterations / 2) * 3, "property_get_set.observableResult mismatch");
    evidence.finalProcessMode = 3;
  } else if (scenario.name === "signal_callback") {
    assert.equal(scenario.signalCallbackInvocationCount, iterations, "signal_callback.signalCallbackInvocationCount mismatch");
    assert.equal(scenario.nativeSignalConnectionCount, 1, "signal_callback.nativeSignalConnectionCount must equal 1");
    assert.equal(
      scenario.signalConnectedQueryCount,
      measurementProtocol.warmupRounds + measurementProtocol.sampleRounds,
      "signal_callback.signalConnectedQueryCount must match all warmup and sample rounds",
    );
    assert.equal(scenario.signalConnectAttemptCount, 1, "signal_callback.signalConnectAttemptCount must equal 1");
    assert.equal(scenario.nativeSignalConnectionCreateCount, 1, "signal_callback.nativeSignalConnectionCreateCount must equal 1");
    assert.equal(evidence.observableResult, iterations, "signal_callback.observableResult mismatch");
    evidence.signalCallbackInvocationCount = iterations;
    evidence.nativeSignalConnectionCount = 1;
    evidence.signalConnectedQueryCount = Number(scenario.signalConnectedQueryCount);
    evidence.signalConnectAttemptCount = 1;
    evidence.nativeSignalConnectionCreateCount = 1;
  }
  return evidence;
}

function normalizeMeasurementProtocol(value) {
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value),
    "measurementProtocol must be an object",
  );
  assert.equal(value.name, "round-robin-rotating-start-v1", "measurementProtocol.name mismatch");
  const warmupRounds = Number(value.warmupRounds);
  const sampleRounds = Number(value.sampleRounds);
  const iterationMultiplier = Number(value.iterationMultiplier ?? 1);
  assert.equal(warmupRounds, 20, "measurementProtocol.warmupRounds must equal the formal contract");
  assert.equal(sampleRounds, 20, "measurementProtocol.sampleRounds must equal the formal contract");
  assert.equal(iterationMultiplier, 1, "measurementProtocol.iterationMultiplier must equal the formal contract");
  assert.equal(value.cleanupBoundary, "outside-timed-scenario-run", "measurementProtocol.cleanupBoundary mismatch");
  return {
    name: value.name,
    warmupRounds,
    sampleRounds,
    iterationMultiplier,
    cleanupBoundary: value.cleanupBoundary,
  };
}

function normalizeObservableSink(
  value,
  scenarioCount,
  measurementProtocol,
  label = "observableSink",
) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${label} must be an object`);
  assert.equal(value.type, "int32", `${label}.type mismatch`);
  assert.equal(value.algorithm, "imul-xor-signed-safe-integer-v2", `${label}.algorithm mismatch`);
  assert.ok(Number.isInteger(value.value) && value.value >= -2147483648 && value.value <= 2147483647, `${label}.value must be int32`);
  assert.equal(
    value.foldCount,
    scenarioCount * (measurementProtocol.warmupRounds + measurementProtocol.sampleRounds),
    `${label}.foldCount mismatch`,
  );
  return {
    type: value.type,
    algorithm: value.algorithm,
    value: Number(value.value),
    foldCount: Number(value.foldCount),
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
  const inheritedEnv = options.inheritProcessEnv === false ? {} : process.env;
  return {
    command: godotBin,
    cwd: options.usePathOverride === false ? projectDir : root,
    args: [
      "--headless",
      ...(options.usePathOverride === false ? [] : ["--path", projectDir]),
      "--quit-after",
      "120",
      "--",
      "--godottsx-windows-v8-benchmark-core",
    ],
    env: {
      ...buildStartupEnvironment("godotjs", outputPath, inheritedEnv, options.env),
      GODOTTSX_GODOTJS_BENCHMARK_OUTPUT: outputPath,
      GODOTTSX_GODOTJS_BENCHMARK_BUILD_TYPE: options.buildType || "editor-headless",
    },
  };
}

function runGodotJsBenchmark(options = {}) {
  const project = createGodotJsBenchmarkProject(options);
  const command = buildGodotJsRunnerCommand({
    ...options,
    projectDir: project.projectDir,
  });
  const outputPath = command.env.GODOTTSX_GODOTJS_BENCHMARK_OUTPUT;
  const canonicalArtifacts = deriveBenchmarkArtifactPaths(outputPath);
  const rawSamplePath = path.resolve(options.rawSamplePath || canonicalArtifacts.rawSamplePath);
  const logPath = path.resolve(options.logPath || canonicalArtifacts.logPath);
  const provenancePath = path.resolve(options.provenancePath || canonicalArtifacts.provenancePath);
  command.env.GODOTTSX_GODOTJS_BENCHMARK_OUTPUT = rawSamplePath;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  for (const filePath of [outputPath, rawSamplePath, logPath, provenancePath]) {
    assert.equal(fs.existsSync(filePath), false, `Refusing to overwrite benchmark artifact: ${filePath}`);
  }
  const evidenceOptions = {
    engine: "godotjs",
    command,
    projectDir: project.projectDir,
    sourcePath: project.runnerScript,
    projectSourceRoot: project.projectDir,
    runnerPath: __filename,
    runnerTrustedRoot: root,
    worktreeRoot: root,
    outputPath,
    rawSamplePath,
    logPath,
    provenancePath,
  };
  prepareStartupEnvironment(command.env, "godotjs");
  const preRunEvidence = prepareBenchmarkRunEvidence(evidenceOptions);
  const startedAt = new Date().toISOString();
  const result = runWindowsScheduledProcessSync({
    command: command.command,
    args: command.args,
    cwd: command.cwd,
    env: command.env,
    encoding: "utf8",
    timeoutMs: Number(options.timeoutMs || 600000),
    windowsHide: true,
    rawSamplePath,
  });
  const pendingLogDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "godotjs-benchmark-log-"));
  const pendingLogPath = path.join(pendingLogDirectory, "run.log");
  fs.writeFileSync(
    pendingLogPath,
    benchmarkLog(command, result, startedAt),
    { encoding: "utf8", flag: "wx" },
  );
  const runtimeOutput = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (hasGodotRuntimeFailure(runtimeOutput)) {
    throw new Error(
      `GodotJS benchmark emitted a Godot runtime failure. Pending benchmark log: ${pendingLogPath}`,
    );
  }
  let runBoundary;
  try {
    runBoundary = finalizeBenchmarkRunEvidence(evidenceOptions, preRunEvidence);
  } catch (error) {
    error.message = `${error.message} Pending benchmark log: ${pendingLogPath}`;
    throw error;
  }
  fs.copyFileSync(pendingLogPath, logPath, fs.constants.COPYFILE_EXCL);
  fs.rmSync(pendingLogDirectory, { recursive: true, force: true });
  if (result.status !== 0) {
    throw new Error(
      [
        `GodotJS benchmark runner failed with code ${result.status}.`,
        result.stdout || "",
        result.stderr || "",
      ].join("\n"),
    );
  }
  assert.ok(fs.existsSync(rawSamplePath), `GodotJS benchmark raw sample missing: ${rawSamplePath}`);
  const sample = JSON.parse(fs.readFileSync(rawSamplePath, "utf8").replace(/^\uFEFF/, ""));
  assertStrictJsonDomain(sample, "GodotJS raw benchmark sample");
  const normalized = createGodotJsSampleFromRaw(sample, {
    expectedScenarios: [...GODOTJS_RUNNER_SCENARIOS, ...GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS],
  });
  assertStrictJsonDomain(normalized, "GodotJS normalized benchmark sample");
  fs.writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  const provenance = writeBenchmarkProvenance({
    engine: "godotjs", samplePath: outputPath, rawSamplePath,
    logPath, provenancePath, sourcePath: project.runnerScript,
    executablePath: command.command, runnerPath: __filename,
    processId: normalized.processId, processIndex: Number(options.processIndex || 1),
    command: [command.command, ...command.args], startedAt,
    finishedAt: new Date().toISOString(), exitCode: result.status,
    scheduling: result.scheduling,
    runBoundary,
  });
  return {
    project,
    outputPath,
    sample: normalized,
    stdout: result.stdout,
    stderr: result.stderr,
    rawSamplePath,
    logPath,
    provenancePath: provenance.provenancePath,
  };
}

function projectGodotSource() {
  return [
    "config_version=5",
    "",
    "[application]",
    "",
    'config/name="GodotTSX GodotJS Benchmark Core"',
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

function mainSceneSource(scriptResourcePath = "res://benchmark_runner.js") {
  return [
    '[gd_scene load_steps=2 format=3]',
    "",
    `[ext_resource type="Script" path="${scriptResourcePath}" id="1_bench"]`,
    "",
    '[node name="GodotJsBenchmarkRunner" type="Node"]',
    'script = ExtResource("1_bench")',
    "",
  ].join("\n");
}

function benchmarkRunnerSource() {
  return String.raw`"use strict";

${executeWithGuaranteedCleanup.toString()}

${executeCleanupSteps.toString()}

${splitSignedSafeIntegerWords.toString()}

${foldObservableSinkValue.toString()}

${createWorkloadRuntimeConstantsSource()}

const {
  Camera3D,
  Callable,
  Color,
  Control,
  Engine,
  GraphEdit,
  GodotTSXBenchmarkEvidence,
  Node,
  Node3D,
  OS,
  GArray,
  GDictionary,
  PackedByteArray,
  PackedColorArray,
  PackedFloat32Array,
  PackedFloat64Array,
  PackedInt32Array,
  PackedInt64Array,
  PackedStringArray,
  PackedVector2Array,
  PackedVector3Array,
  PackedVector4Array,
  StreamPeerTCP,
  Time,
  Vector2,
  Vector3,
  Vector4,
} = require("godot");
const BENCHMARK_ROUNDS = 20;
const BENCHMARK_WARMUP_ROUNDS = 20;
let benchmarkObservableSink = 0x13579bdf;
let benchmarkObservableFoldCount = 0;
let benchmarkCoreObservableSink = 0x13579bdf;
let benchmarkCoreObservableFoldCount = 0;

const SCENARIOS = [
  { name: "object_create_free", iterations: 10000, run: runObjectCreateFree },
  { name: "object_return_first_materialization", iterations: 10000, run: runObjectReturnFirstMaterialization },
  { name: "object_identity_cache_hit", iterations: 100000, run: runObjectIdentityCacheHit },
  { name: "object_explicit_free", iterations: 10000, run: runObjectExplicitFree },
  { name: "node_parent_destroy", iterations: 10000, run: runNodeParentDestroy },
  { name: "method_call", iterations: 100000, run: runMethodCall },
  { name: "property_get_set", iterations: 100000, run: runPropertyGetSet },
  { name: "vector3_write", iterations: 100000, run: runVector3Write },
  { name: "builtin_vector_method", iterations: 100000, run: runBuiltinVectorMethod },
  {
    name: "signal_callback",
    iterations: 10000,
    run: runSignalCallback,
  },
  { name: "array_create_push_get_mutate", iterations: 10000, run: runArrayCreatePushGetMutate, cleanup: cleanupArrayContainers },
  { name: "dictionary_create_set_get_mutate", iterations: 10000, run: runDictionaryCreateSetGetMutate, cleanup: cleanupDictionaryContainers },
  { name: "packed_byte_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_int32_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_int64_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_float32_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_float64_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_string_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_vector2_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_vector3_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_vector4_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  { name: "packed_color_array_create_index_read_write", iterations: 10000, run: runPackedArrayCreateIndexReadWrite, cleanup: cleanupPackedContainers },
  ${createWorkloadScenarioDefinitionsSource()}
];
const DEFAULT_SCENARIO_NAMES = new Set([
  "object_create_free",
  "object_return_first_materialization",
  "object_identity_cache_hit",
  "object_explicit_free",
  "node_parent_destroy",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
  "array_create_push_get_mutate",
  "dictionary_create_set_get_mutate",
  "packed_byte_array_create_index_read_write",
  "packed_int32_array_create_index_read_write",
  "packed_int64_array_create_index_read_write",
  "packed_float32_array_create_index_read_write",
  "packed_float64_array_create_index_read_write",
  "packed_string_array_create_index_read_write",
  "packed_vector2_array_create_index_read_write",
  "packed_vector3_array_create_index_read_write",
  "packed_vector4_array_create_index_read_write",
  "packed_color_array_create_index_read_write",
]);

${createJsInterleaveClientSource("godotjs")}

class GodotJsBenchmarkRunner extends Node {
  _ready() {
    try {
      const sample = createSample(this);
      const evidence = new GodotTSXBenchmarkEvidence();
      if (!evidence.publish_raw_sample(JSON.stringify(sample, null, 2))) {
        throw new Error("GodotJS raw stream publish failed");
      }
      console.log("[GodotTSX][GodotJSBenchmark] raw sample published");
      this.get_tree().quit(0);
    } catch (error) {
      console.error("[GodotTSX][GodotJSBenchmark] failed: " + (error && error.stack ? error.stack : String(error)));
      this.get_tree().quit(1);
    }
  }
}

function createSample(owner) {
  const resources = {
    owner,
    rootNode: null,
    rootAttached: false,
    methodProbeNode: null,
    methodProbeChild: null,
    methodProbeChildAttached: false,
    propertyProbeNode: null,
    propertyProbeInitialProcessMode: null,
    rootNodeInitialVisible: null,
    cameraProbeNode: null,
    cameraProbeAttached: false,
    cameraProbeInitialFov: null,
    interleave: null,
    readyForInterleaveCleanup: false,
    state: null,
  };
  return executeWithGuaranteedCleanup(() => {
    const schedulingPre = captureWindowsProcessScheduling(true);
    const interleave = openInterleaveClient();
    resources.interleave = interleave;
    if (interleave) interleave.waitToken(0x53, "init-start");
    resources.rootNode = new Node3D();
    owner.add_child(resources.rootNode);
    resources.rootAttached = true;
    resetObservableSink();
    resources.methodProbeNode = new Node3D();
    resources.methodProbeChild = new Node3D();
    resources.methodProbeNode.add_child(resources.methodProbeChild);
    resources.methodProbeChildAttached = true;
    resources.propertyProbeNode = new Node3D();
    resources.propertyProbeInitialProcessMode = Number(resources.propertyProbeNode.process_mode);
    resources.rootNodeInitialVisible = Boolean(resources.rootNode.visible);
    resources.cameraProbeNode = new Camera3D();
    resources.rootNode.add_child(resources.cameraProbeNode);
    resources.cameraProbeAttached = true;
    resources.cameraProbeInitialFov = Number(resources.cameraProbeNode.fov);
    const state = {
      rootNode: resources.rootNode,
      methodProbeNode: resources.methodProbeNode,
      methodProbeChild: resources.methodProbeChild,
      propertyProbeNode: resources.propertyProbeNode,
      propertyProbeInitialProcessMode: resources.propertyProbeInitialProcessMode,
      cameraProbeNode: resources.cameraProbeNode,
      vector: null,
      signalCallable: null,
      signalCallback: null,
      signalCallbackInvocationCount: 0,
      rawFunctionSignalCallable: null,
      rawFunctionSignalCallback: null,
      rawFunctionSignalInvocationCount: 0,
      signalConnectedQueryCount: 0,
      signalConnectAttemptCount: 0,
      nativeSignalConnectionCreateCount: 0,
      arrayContainers: [],
      dictionaryContainers: [],
      packedContainers: [],
      packedDescriptors: null,
      commercialFrameNodes: [],
      commercialFrameArray: null,
      commercialFrameDictionary: null,
      commercialFramePacked: null,
      commercialFrameSignalConnected: false,
      commercialChurnNodes: [],
      commercialChurnPersistentNodes: [],
      commercialDataArrays: [],
      commercialDataDictionaries: [],
      commercialDataPacked: [],
      commercialDataPackedKinds: [],
      commercialTypedPropertyOwner: null,
      commercialTypedSource: null,
    };
    resources.state = state;
    state.vector = new Vector3(3, 0, 4);
    state.signalCallback = function () {
      state.signalCallbackInvocationCount += 1;
    };
    state.signalCallable = Callable.create(state.signalCallback);
    state.rawFunctionSignalCallback = function () {
      state.rawFunctionSignalInvocationCount += 1;
    };
    state.rawFunctionSignalCallable = Callable.create(state.rawFunctionSignalCallback);
    state.packedDescriptors = createPackedDescriptors();
    state.interleave = interleave;
    if (interleave) interleave.sendByte(0x49);
    const measurements = warmupScenariosInterleaved(state, SCENARIOS);
    const scenarios = measureScenariosInterleaved(state, measurements);
    resources.readyForInterleaveCleanup = true;
    const schedulingPost = captureWindowsProcessScheduling(false);
    return {
      schemaVersion: 1,
      engine: "godotjs",
      sampleSource: "measured-same-device-benchmark",
      clockSource: "godot.Time.get_ticks_usec",
      timingBoundary: "scenario-run-only-cleanup-outside",
      measurementOrder: "round-robin-rotating-start-v1",
      measurementProtocol: {
        name: "round-robin-rotating-start-v1",
        warmupRounds: BENCHMARK_WARMUP_ROUNDS,
        sampleRounds: BENCHMARK_ROUNDS,
        iterationMultiplier: 1,
        cleanupBoundary: "outside-timed-scenario-run",
      },
      processId: Number(OS.get_process_id()),
      processScheduling: { pre: schedulingPre, post: schedulingPost },
      platform: platformName(),
      godotVersion: godotVersion(),
      jsEngine: "v8",
      jsEngineVersion: String(require("godot-jsb").impl),
      buildType: OS.get_environment("GODOTTSX_GODOTJS_BENCHMARK_BUILD_TYPE") || "release",
      device: {
        os: OS.get_name(),
        cpu: OS.get_processor_name() || "unknown-cpu",
        gpu: videoAdapter(),
        runtimeClass: "godot-v8-native",
      },
      observableSink: observableSinkSnapshot(),
      coreObservableSink: coreObservableSinkSnapshot(),
      scenarios,
    };
  }, () => cleanupSampleResources(resources), "GodotJS benchmark sample");
}

function cleanupSampleResources(resources) {
  if (resources.interleave) {
    if (resources.readyForInterleaveCleanup) {
      resources.interleave.waitToken(0x43, "cleanup-go");
    } else {
      resources.interleave.abortClose();
    }
  }
  const state = resources.state;
  executeCleanupSteps([
    () => { if (state) cleanupCommercialFrameMixed(state); },
    () => { if (state) cleanupCommercialSceneChurn(state); },
    () => { if (state) cleanupCommercialDataPipeline(state); },
    () => { if (state) cleanupArrayContainers(state); },
    () => { if (state) cleanupDictionaryContainers(state); },
    () => { if (state) cleanupPackedContainers(state); },
    () => {
      if (resources.propertyProbeNode && resources.propertyProbeInitialProcessMode !== null) {
        resources.propertyProbeNode.process_mode = resources.propertyProbeInitialProcessMode;
      }
    },
    () => {
      if (resources.rootNode && resources.rootNodeInitialVisible !== null) {
        resources.rootNode.visible = resources.rootNodeInitialVisible;
      }
    },
    () => {
      if (resources.cameraProbeNode && resources.cameraProbeInitialFov !== null) {
        resources.cameraProbeNode.fov = resources.cameraProbeInitialFov;
      }
    },
    () => {
      if (resources.cameraProbeAttached) {
        resources.rootNode.remove_child(resources.cameraProbeNode);
        resources.cameraProbeAttached = false;
      }
    },
    () => { if (resources.cameraProbeNode) resources.cameraProbeNode.free(); },
    () => {
      if (resources.methodProbeChildAttached) {
        resources.methodProbeNode.remove_child(resources.methodProbeChild);
        resources.methodProbeChildAttached = false;
      }
    },
    () => { if (resources.methodProbeChild) resources.methodProbeChild.free(); },
    () => { if (resources.methodProbeNode) resources.methodProbeNode.free(); },
    () => { if (resources.propertyProbeNode) resources.propertyProbeNode.free(); },
    () => {
      if (resources.rootAttached) {
        resources.owner.remove_child(resources.rootNode);
        resources.rootAttached = false;
      }
    },
    () => { if (resources.rootNode) resources.rootNode.free(); },
  ], "GodotJS benchmark sample");
  if (resources.interleave && resources.readyForInterleaveCleanup) {
    resources.interleave.finishAndClose();
  }
}

function warmupScenariosInterleaved(state, scenarios) {
  const measurements = scenarios.map((scenario) => ({
    scenario,
    samplesNs: [],
    observableResult: null,
  }));
  for (let warmup = 0; warmup < BENCHMARK_WARMUP_ROUNDS; warmup += 1) {
    forEachMeasurementInRotatingOrder(measurements, warmup, (measurement) => {
      if (state.interleave) state.interleave.waitToken(0x47, "warmup-step-go");
      runScenarioWarmup(state, measurement.scenario, warmup);
      if (state.interleave) state.interleave.sendStepDone(scenarios.indexOf(measurement.scenario));
    });
  }
  return measurements;
}

function measureScenariosInterleaved(state, measurements) {
  for (let round = 0; round < BENCHMARK_ROUNDS; round += 1) {
    forEachMeasurementInRotatingOrder(measurements, round, (measurement) => {
      if (state.interleave) state.interleave.waitToken(0x47, "measure-step-go");
      runScenarioMeasurementRound(state, measurement, round);
      if (state.interleave) state.interleave.sendStepDone(SCENARIOS.indexOf(measurement.scenario));
    });
  }
  return measurements.map((measurement) => finalizeScenarioMeasurement(state, measurement));
}

function forEachMeasurementInRotatingOrder(measurements, round, callback) {
  const count = measurements.length;
  for (let offset = 0; offset < count; offset += 1) {
    callback(measurements[(round + offset) % count]);
  }
}

function runScenarioWarmup(state, scenario, warmup) {
  state.activeScenarioName = scenario.name;
  try {
    executeWithGuaranteedCleanup(() => {
      if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
      const warmupResult = requireObservableResult(scenario.run(state, scenario.iterations), scenario.name);
      foldObservableResult(warmupResult, DEFAULT_SCENARIO_NAMES.has(scenario.name));
    }, () => {
      if (typeof scenario.cleanup === "function") scenario.cleanup(state);
    }, scenario.name + " warmup " + warmup);
  } finally {
    state.activeScenarioName = "";
  }
}

function runScenarioMeasurementRound(state, measurement, round) {
  const scenario = measurement.scenario;
  state.activeScenarioName = scenario.name;
  try {
    executeWithGuaranteedCleanup(() => {
      if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
      const startUsec = Number(Time.get_ticks_usec());
      const roundResult = scenario.run(state, scenario.iterations);
      const elapsedUsec = Math.max(Number.EPSILON, Number(Time.get_ticks_usec()) - startUsec);
      const verifiedRoundResult = requireObservableResult(roundResult, scenario.name);
      foldObservableResult(roundResult, DEFAULT_SCENARIO_NAMES.has(scenario.name));
      if (measurement.observableResult === null) {
        measurement.observableResult = verifiedRoundResult;
      } else if (measurement.observableResult !== verifiedRoundResult) {
        throw new Error("Scenario produced an inconsistent observable result: " + scenario.name);
      }
      measurement.samplesNs.push((elapsedUsec * 1000) / scenario.iterations);
    }, () => {
      if (typeof scenario.cleanup === "function") scenario.cleanup(state);
    }, scenario.name + " round " + round);
  } finally {
    state.activeScenarioName = "";
  }
}

function finalizeScenarioMeasurement(state, measurement) {
    const scenario = measurement.scenario;
    const samplesNs = measurement.samplesNs;
    const observableResult = measurement.observableResult;
    const sorted = samplesNs.slice().sort((a, b) => a - b);
    const result = {
      name: scenario.name,
      iterations: scenario.iterations,
      sampleRounds: samplesNs.length,
      avgNs: avg(samplesNs),
      p50Ns: percentileSorted(sorted, 0.5),
      p95Ns: percentileSorted(sorted, 0.95),
      maxNs: sorted[sorted.length - 1],
      allocBytesPerOp: null,
      peakMemoryBytes: null,
      observableResult,
      comparableWithGodotTSX: scenario.comparableWithGodotTSX !== false,
      comparabilityNote: scenario.comparabilityNote || "",
      samplesNs: samplesNs.slice(),
    };
    if (scenario.commercialWorkload === true) {
      result.commercialWorkload = true;
      result.contractStaticConstantsVerified = true;
      result.workloadContractSha256 = CANONICAL_WORKLOAD_CONTRACT_SHA256;
    }
    if (scenario.name === "method_call") {
      result.methodChildCount = Number(state.methodProbeNode.get_child_count());
    } else if (scenario.name === "property_get_set") {
      result.finalProcessMode = Number(state.propertyProbeNode.process_mode);
    } else if (scenario.name === "signal_callback") {
      result.signalCallbackInvocationCount = observableResult;
      result.nativeSignalConnectionCount = readGodotJsSignalConnectionCount(state);
      result.signalConnectedQueryCount = state.signalConnectedQueryCount;
      result.signalConnectAttemptCount = state.signalConnectAttemptCount;
      result.nativeSignalConnectionCreateCount = state.nativeSignalConnectionCreateCount;
    }
    return result;
}

function requireObservableResult(value, scenarioName) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error("Scenario observable result must be a safe integer: " + scenarioName);
  }
  return value;
}

function resetObservableSink() {
  benchmarkObservableSink = 0x13579bdf;
  benchmarkObservableFoldCount = 0;
  benchmarkCoreObservableSink = 0x13579bdf;
  benchmarkCoreObservableFoldCount = 0;
}

function foldObservableResult(value, includeInCore) {
  const normalized = requireObservableResult(value, "observable-sink");
  benchmarkObservableSink = foldObservableSinkValue(benchmarkObservableSink, normalized);
  benchmarkObservableFoldCount += 1;
  if (includeInCore) {
    benchmarkCoreObservableSink = foldObservableSinkValue(benchmarkCoreObservableSink, normalized);
    benchmarkCoreObservableFoldCount += 1;
  }
}

function observableSinkSnapshot() {
  return {
    type: "int32",
    algorithm: "imul-xor-signed-safe-integer-v2",
    value: benchmarkObservableSink | 0,
    foldCount: benchmarkObservableFoldCount,
  };
}

function coreObservableSinkSnapshot() {
  return {
    type: "int32",
    algorithm: "imul-xor-signed-safe-integer-v2",
    value: benchmarkCoreObservableSink | 0,
    foldCount: benchmarkCoreObservableFoldCount,
  };
}

function runMethodCall(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    sink += Number(state.methodProbeNode.get_child_count());
  }
  return sink;
}

function runPropertyGetSet(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    state.propertyProbeNode.process_mode = (i & 1) === 0 ? 0 : 3;
    sink += Number(state.propertyProbeNode.process_mode);
  }
  return sink;
}

function runVector3Write(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    state.rootNode.position = new Vector3(i & 255, (i + 1) & 255, (i + 2) & 255);
  }
  return iterations;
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
  return iterations;
}

function runObjectReturnFirstMaterialization(state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const duplicate = state.methodProbeNode.duplicate();
    if (!duplicate) throw new Error("object_return_first_materialization returned null");
    duplicate.free();
  }
  return iterations;
}

function runObjectIdentityCacheHit(state, iterations) {
  let hits = 0;
  for (let i = 0; i < iterations; i += 1) {
    if (state.methodProbeNode.get_child(0) === state.methodProbeChild) hits += 1;
  }
  return hits;
}

function runObjectExplicitFree(_state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const node = new Node3D();
    node.free();
  }
  return iterations;
}

function runNodeParentDestroy(_state, iterations) {
  for (let i = 0; i < iterations; i += 1) {
    const parent = new Node3D();
    const child = new Node3D();
    parent.add_child(child);
    parent.free();
  }
  return iterations;
}

function runSignalCallback(state, iterations) {
  state.signalConnectedQueryCount += 1;
  if (!state.rootNode.is_connected("tree_exited", state.signalCallable)) {
    state.signalConnectAttemptCount += 1;
    state.rootNode.connect("tree_exited", state.signalCallable);
    state.nativeSignalConnectionCreateCount += 1;
  }
  const before = state.signalCallbackInvocationCount;
  for (let i = 0; i < iterations; i += 1) {
    state.rootNode.emit_signal("tree_exited");
  }
  return state.signalCallbackInvocationCount - before;
}

function readGodotJsSignalConnectionCount(state) {
  const connections = state.rootNode.get_signal_connection_list("tree_exited");
  try {
    return Number(connections.size());
  } finally {
    connections.clear();
  }
}

function runArrayCreatePushGetMutate(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    const array = new GArray();
    array.push_back("GodotTSXBenchmarkMeta" + (i & 255));
    const value = String(array.get(0));
    array.set(0, value + "Mutated");
    sink += String(array.get(0)).length;
    state.arrayContainers.push(array);
  }
  return sink;
}

function cleanupArrayContainers(state) {
  for (const array of state.arrayContainers) array.clear();
  state.arrayContainers.length = 0;
}

function runDictionaryCreateSetGetMutate(state, iterations) {
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    const dictionary = new GDictionary();
    dictionary.set("godottsx_benchmark_value", i & 255);
    const value = Number(dictionary.get("godottsx_benchmark_value"));
    dictionary.set("godottsx_benchmark_value", value + 1);
    sink += Number(dictionary.get("godottsx_benchmark_value"));
    dictionary.erase("godottsx_benchmark_value");
    state.dictionaryContainers.push(dictionary);
  }
  return sink;
}

function cleanupDictionaryContainers(state) {
  for (const dictionary of state.dictionaryContainers) dictionary.clear();
  state.dictionaryContainers.length = 0;
}

function runPackedArrayCreateIndexReadWrite(state, iterations) {
  const descriptor = state.packedDescriptors.find((item) => item.name === state.activeScenarioName);
  if (!descriptor) throw new Error("Packed descriptor missing: " + state.activeScenarioName);
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    const packed = descriptor.create();
    packed.push_back(descriptor.value(i));
    packed.set(0, descriptor.mutate(packed.get(0)));
    sink += descriptor.score(packed.get(0));
    state.packedContainers.push(packed);
  }
  return sink;
}

function cleanupPackedContainers(state) {
  for (const packed of state.packedContainers) packed.clear();
  state.packedContainers.length = 0;
}

${createWorkloadFunctionsSource("godotjs")}

function scorePackedColorObservable(value) {
  const redByte = Math.round(Number(value.r) * 255);
  const alphaBit = Math.round(Number(value.a) * 2);
  return redByte * 2 + alphaBit;
}

function createPackedDescriptors() {
  return [
    packedDescriptor("packed_byte_array_create_index_read_write", () => new PackedByteArray(), (i) => i & 255, (value) => (Number(value) + 1) & 255, Number),
    packedDescriptor("packed_int32_array_create_index_read_write", () => new PackedInt32Array(), (i) => i | 0, (value) => Number(value) + 1, Number),
    packedDescriptor("packed_int64_array_create_index_read_write", () => new PackedInt64Array(), (i) => BigInt(i), (value) => BigInt(value) + 1n, (value) => Number(BigInt(value) & 255n)),
    packedDescriptor("packed_float32_array_create_index_read_write", () => new PackedFloat32Array(), (i) => i + 0.25, (value) => Number(value) + 0.5, Number),
    packedDescriptor("packed_float64_array_create_index_read_write", () => new PackedFloat64Array(), (i) => i + 0.25, (value) => Number(value) + 0.5, Number),
    packedDescriptor("packed_string_array_create_index_read_write", () => new PackedStringArray(), (i) => "packed" + i, (value) => String(value) + "x", (value) => String(value).length),
    packedDescriptor("packed_vector2_array_create_index_read_write", () => new PackedVector2Array(), (i) => new Vector2(i, i + 1), (value) => new Vector2(value.x + 1, value.y + 1), (value) => Number(value.x)),
    packedDescriptor("packed_vector3_array_create_index_read_write", () => new PackedVector3Array(), (i) => new Vector3(i, i + 1, i + 2), (value) => new Vector3(value.x + 1, value.y + 1, value.z + 1), (value) => Number(value.x)),
    packedDescriptor("packed_vector4_array_create_index_read_write", () => new PackedVector4Array(), (i) => new Vector4(i, i + 1, i + 2, i + 3), (value) => new Vector4(value.x + 1, value.y + 1, value.z + 1, value.w + 1), (value) => Number(value.x)),
    packedDescriptor("packed_color_array_create_index_read_write", () => new PackedColorArray(), (i) => new Color((i & 255) / 255, 0.25, 0.5, 1), (value) => new Color(value.r, value.g, value.b, 0.5), scorePackedColorObservable),
  ];
}

function packedDescriptor(name, create, value, mutate, score) {
  return { name, create, value, mutate, score };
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
  if (!info || typeof info.get !== "function") {
    throw new Error("GodotJS benchmark Engine.get_version_info did not return Dictionary");
  }
  const version = String(info.get("string") || "").trim();
  if (!version) {
    throw new Error("GodotJS benchmark could not read runtime Godot version");
  }
  return version;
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

function captureWindowsProcessScheduling(applyPolicy) {
  const processId = Number(OS.get_process_id());
  const affinityMask = String(OS.get_environment("GODOTTSX_BENCHMARK_AFFINITY_MASK") || "");
  const priorityClass = String(OS.get_environment("GODOTTSX_BENCHMARK_PRIORITY_CLASS") || "");
  if (!/^0x[1-9a-f][0-9a-f]*$/.test(affinityMask)) throw new Error("GodotJS benchmark affinity policy invalid");
  if (!["Idle", "BelowNormal", "Normal", "AboveNormal", "High", "RealTime"].includes(priorityClass)) {
    throw new Error("GodotJS benchmark priority policy invalid");
  }
  let script = "$ErrorActionPreference='Stop';$p=Get-Process -Id " + processId + ";";
  if (applyPolicy) {
    script += "$p.ProcessorAffinity=[IntPtr]([Convert]::ToInt64('" + affinityMask.slice(2) + "',16));";
    script += "$p.PriorityClass=[System.Diagnostics.ProcessPriorityClass]::" + priorityClass + ";$p.Refresh();";
  }
  script += ${JSON.stringify(`${windowsNativeProcessEvidencePowerShellSource({ includeAncestry: true, includeResources: true })};`)};
  script += "$value=[ordered]@{processId=[int]$p.Id;processorAffinityMask=('0x'+$p.ProcessorAffinity.ToInt64().ToString('x'));priorityClass=$p.PriorityClass.ToString();observedAt=[DateTime]::UtcNow.ToString('yyyy-MM-dd''T''HH:mm:ss.fff''Z''');source='windows-get-process';ancestorProcessIds=@($ancestorIds);resourceEvidence=$resourceEvidence};$value|ConvertTo-Json -Compress -Depth 6";
  const args = new PackedStringArray();
  for (const value of ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]) args.push_back(value);
  const output = new GArray();
  const exitCode = Number(OS.execute("powershell.exe", args, output, true, false));
  if (exitCode !== 0) throw new Error("GodotJS benchmark scheduling query failed: " + exitCode + ":" + Array.from(output).join("\n"));
  return JSON.parse(Array.from(output).join("\n").trim());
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

function benchmarkLog(command, result, startedAt) {
  return [
    `startedAt=${startedAt}`,
    `command=${JSON.stringify([command.command, ...command.args])}`,
    `userEnvironment=${JSON.stringify(startupEnvironmentEvidence(command.env))}`,
    `output=${command.env.GODOTTSX_GODOTJS_BENCHMARK_OUTPUT}`,
    `exitCode=${result.status}`,
    "--- stdout ---",
    result.stdout || "",
    "--- stderr ---",
    result.stderr || "",
    "",
  ].join("\n");
}

function hasGodotRuntimeFailure(output) {
  return /(?:^|\r?\n)(?:SCRIPT ERROR:|Fatal error|Check failed:)/u.test(
    String(output || ""),
  );
}

function nullableNumber(value) {
  return value === null || value === undefined ? null : Number(value);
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

module.exports = {
  GODOTJS_RUNNER_SCENARIOS,
  GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS,
  createGodotJsBenchmarkProject,
  createGodotJsSampleFromRaw,
  resolveGodotJsExecutable,
  buildGodotJsRunnerCommand,
  executeWithGuaranteedCleanup,
  splitSignedSafeIntegerWords,
  foldObservableSinkValue,
  runGodotJsBenchmark,
};
