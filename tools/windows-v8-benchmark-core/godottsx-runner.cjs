#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildStartupEnvironment, prepareStartupEnvironment, startupEnvironmentEvidence } = require("./startup-environment.cjs");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  assertStrictJsonDomain,
  deriveBenchmarkArtifactPaths,
  finalizeBenchmarkRunEvidence,
  prepareBenchmarkRunEvidence,
  writeBenchmarkProvenance,
} = require("./report-writer.cjs");
const { normalizeNativeContainerConstructors } = require("./native-container-constructor-contract.cjs");
const {
  runWindowsScheduledProcessSync,
  windowsNativeProcessEvidencePowerShellSource,
} = require("./windows-process-scheduling.cjs");
const {
  stageBenchmarkEvidenceExtension,
} = require("./benchmark-evidence-extension.cjs");
const {
  assertArtifactsIdentical,
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  WORKLOAD_SCENARIO_NAMES,
  createWorkloadFunctionsSource,
  createWorkloadRuntimeConstantsSource,
  createWorkloadScenarioDefinitionsSource,
} = require("../windows-v8-canonical-commercial/workload-runtime-source.cjs");
const { createJsInterleaveClientSource } = require("./interleaved-coordinator.cjs");

const root = path.resolve(__dirname, "..", "..");
const SOURCE_PROJECT_DIR = path.join(root, "godot-js-bridge-demo");
const DEFAULT_ROOT_DIR = path.join(root, ".generated", "windows-v8-benchmark");
const DEFAULT_PROJECT_DIR = path.join(DEFAULT_ROOT_DIR, "godot-js-bridge-demo");
const DEFAULT_OUTPUT_PATH = path.join(root, ".generated-checks", "windows-v8-benchmark-core", "godottsx-sample.json");
const DEFAULT_GODOT_BIN = "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe";
const VALID_TYPED_HOST_MODES = new Set([
  "engine-typed-host-required",
  "public-gdextension",
]);
const USE_TEST_PROBE_RUNTIME = process.env.GODOTTSX_WINDOWS_V8_BENCHMARK_TEST_PROBES === "1";
const SOURCE_V8_RUNTIME_ARTIFACT = USE_TEST_PROBE_RUNTIME
  ? path.join(
    root,
    ".generated-checks",
    "native-runtime-test-probes",
    "windows",
    "release-v8-test-probes",
    "godottsx_runtime.dll",
  )
  : path.join(
    SOURCE_PROJECT_DIR,
    "addons",
    "godottsx_runtime",
    "bin",
    "windows",
    "release-v8",
    "godottsx_runtime.dll",
  );
const WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES = 128 * 1024 * 1024;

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
const DEFAULT_GODOTTSX_BENCHMARK_TIMEOUT_MS = 600000;

const GODOTTSX_RUNNER_SCENARIOS = Object.freeze([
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
const GODOTTSX_BLOCKED_SCENARIOS = Object.freeze({});
const GODOTTSX_COMMERCIAL_WORKLOAD_SCENARIOS = WORKLOAD_SCENARIO_NAMES;

function createGodotTSXBenchmarkProject(options = {}) {
  const typedHostMode = resolveTypedHostMode(options);
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const rootDir = path.resolve(projectDir, "..");
  const sampleDir = path.join(rootDir, "sample-game", "windows-v8-benchmark");

  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(sampleDir, { recursive: true });
  const runtimeArtifactEvidence = copyRequiredProjectFiles(projectDir, {
    typedHostMode,
    runtimeArtifactPath: options.runtimeArtifactPath,
    expectedRuntimeArtifactSha256: options.expectedRuntimeArtifactSha256,
    runtimeArtifactValidation: options.runtimeArtifactValidation,
    runtimeArtifactEvidence: options.runtimeArtifactEvidence,
    expectedTestProbes: options.expectedTestProbes,
    bindingProfile: options.bindingProfile,
    directEngineCalls: options.directEngineCalls === true,
  });
  const evidenceExtension = stageBenchmarkEvidenceExtension(projectDir);

  writeFile(path.join(projectDir, "project.godot"), projectGodotSource());
  writeFile(path.join(projectDir, "scenes/windows_v8_benchmark/windows_v8_benchmark.tscn"), benchmarkSceneSource());
  writeFile(path.join(projectDir, "scripts/ts/WindowsV8Benchmark.ts"), benchmarkTsSource());
  writeFile(path.join(projectDir, "tests/headless_windows_v8_benchmark_validation.gd"), benchmarkValidationSource());
  const buildResult = writeBenchmarkSampleBundle(sampleDir, options.bindingProfile);
  const stagingManifestPath = path.join(projectDir, "godottsx-windows-benchmark-staging.json");
  fs.rmSync(stagingManifestPath, { force: true });
  const stagingBeforeManifest = inspectWindowsBenchmarkProjectStaging(rootDir, projectDir);
  writeFile(
    stagingManifestPath,
    JSON.stringify({
      schema: "godottsx-windows-benchmark-minimal-staging-v1",
      platform: "windows",
      bindingProfile: buildResult.bindingProfile,
      measuredScope: "all-required-project-and-sample-files-excluding-this-manifest",
      measuredFileCount: stagingBeforeManifest.fileCount,
      measuredTotalBytes: stagingBeforeManifest.totalBytes,
      runtimeArtifact: normalizePath(path.relative(
        rootDir,
        path.join(projectDir, "addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"),
      )),
      runtimeDescriptor: normalizePath(path.relative(
        rootDir,
        path.join(projectDir, "addons/godottsx_runtime/godottsx_runtime.gdextension"),
      )),
      inputBudgetBytes: WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES,
      forbiddenArtifactFamilies: [
        "android",
        "web",
        "linux",
        "macos",
        "ios",
        "windows-debug-v8",
        "windows-release-copy",
        "windows-debug-copy",
        "linker-lib-exp",
        "editor-plugin",
      ],
    }, null, 2),
  );
  const stagingEvidence = inspectWindowsBenchmarkProjectStaging(rootDir, projectDir);
  assert.equal(stagingEvidence.fileCount, stagingBeforeManifest.fileCount + 1);
  assert.equal(
    stagingEvidence.totalBytes,
    stagingBeforeManifest.totalBytes + fs.statSync(stagingManifestPath).size,
  );

  return {
    rootDir,
    projectDir,
    scenePath: path.join(projectDir, "scenes/windows_v8_benchmark/windows_v8_benchmark.tscn"),
    runnerScript: path.join(projectDir, "tests/headless_windows_v8_benchmark_validation.gd"),
    manifestPath: path.join(sampleDir, "godottsx.bundle.json"),
    entryPath: path.join(sampleDir, "entry.js"),
    resources: buildResult.resources,
    bindingProfile: buildResult.bindingProfile,
    evidenceExtension,
    runtimeArtifactEvidence,
    stagingEvidence,
  };
}

function createGodotTSXSampleFromRaw(raw, options = {}) {
  assert.equal(raw.engine, "godottsx");
  assert.match(
    raw.jsEngineVersion,
    /^v8\s+\d+(?:\.\d+)+$/i,
    "godottsx jsEngineVersion must contain the full V8 version returned by native runtime health",
  );
  assert.ok(Array.isArray(raw.scenarios), "godottsx raw scenarios missing");
  const measurementProtocol = normalizeMeasurementProtocol(raw.measurementProtocol);
  const coldStartMetrics = normalizeColdStartMetrics(raw.coldStartMetrics);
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
      comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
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
  const expectedScenarios = options.expectedScenarios || GODOTTSX_RUNNER_SCENARIOS;
  assert.deepEqual(
    scenarios.map(item => item.name),
    expectedScenarios.filter(name => !(name in GODOTTSX_BLOCKED_SCENARIOS)),
    "GodotTSX raw benchmark scenarios must exactly match the selected scenario contract",
  );
  const coreScenarioCount = scenarios.filter(scenario => GODOTTSX_RUNNER_SCENARIOS.includes(scenario.name)).length;
  return {
    schemaVersion: 1,
    engine: "godottsx",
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
    blockedScenarios: { ...GODOTTSX_BLOCKED_SCENARIOS },
    nativeContainerConstructors: normalizeNativeContainerConstructors(raw.nativeContainerConstructors),
    coldStartMetrics,
    observableSink: normalizeObservableSink(raw.observableSink, scenarios.length, measurementProtocol),
    coreObservableSink: normalizeObservableSink(
      raw.coreObservableSink,
      coreScenarioCount,
      measurementProtocol,
      "coreObservableSink",
    ),
    runtimeMetrics: raw.runtimeMetrics || null,
    device: {
      os: raw.device?.os || os.type(),
      cpu: raw.device?.cpu || os.cpus()[0]?.model || "unknown-cpu",
      gpu: raw.device?.gpu || "headless-or-unreported-gpu",
      runtimeClass: raw.device?.runtimeClass || "godot-v8-native",
    },
    scenarios,
  };
}

function normalizeColdStartMetrics(value) {
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value),
    "coldStartMetrics must be an object",
  );
  assert.equal(
    value.protocol,
    "first-generated-class-construction-v1",
    "coldStartMetrics.protocol mismatch",
  );
  assert.equal(value.className, "Node3D", "coldStartMetrics.className mismatch");
  assert.equal(
    value.boundary,
    "immediately-before-new-through-constructor-return",
    "coldStartMetrics.boundary mismatch",
  );
  const elapsedNs = Number(value.elapsedNs);
  assert.ok(Number.isFinite(elapsedNs) && elapsedNs > 0, "coldStartMetrics.elapsedNs invalid");
  return {
    protocol: value.protocol,
    className: value.className,
    elapsedNs,
    boundary: value.boundary,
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

function resolveGodotTSXGodotExecutable(options = {}) {
  const env = options.env || process.env;
  const fileExists = options.fileExists || fs.existsSync;
  const candidates = [
    env.GODOTTSX_GODOT_BIN,
    env.GODOT_BIN,
    env.GODOT4_BIN,
    DEFAULT_GODOT_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    "godot",
    "godot4",
  ].filter(Boolean);
  const found = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fileExists(candidate));
  if (!found) {
    throw new Error(`未找到 GodotTSX/Godot 可执行文件。请设置 GODOTTSX_GODOT_BIN、GODOTJS_BIN 或 GODOT_BIN。默认路径：${DEFAULT_GODOT_BIN}`);
  }
  return found;
}

function buildGodotTSXRunnerCommand(options = {}) {
  const typedHostMode = resolveTypedHostMode(options);
  const godotBin = path.resolve(options.godotBin || resolveGodotTSXGodotExecutable(options));
  const projectDir = path.resolve(root, options.projectDir || DEFAULT_PROJECT_DIR);
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_OUTPUT_PATH);
  return {
    command: godotBin,
    cwd: root,
    args: [
      "--headless",
      "--path",
      projectDir,
      "--script",
      "res://tests/headless_windows_v8_benchmark_validation.gd",
    ],
    env: {
      ...buildStartupEnvironment("godottsx", outputPath, options.inheritProcessEnv === false ? {} : process.env, options.env),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: typedHostMode,
      GODOTTSX_JS_SAMPLE_OUTPUT: outputPath,
      GODOTTSX_BENCHMARK_BUILD_TYPE: options.buildType || "editor-headless",
    },
  };
}

function runGodotTSXBenchmark(options = {}) {
  const typedHostMode = resolveTypedHostMode(options);
  const normalizedOptions = {
    ...options,
    typedHostMode,
    env: {
      ...(options.env || {}),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: typedHostMode,
    },
  };
  const project = createGodotTSXBenchmarkProject(normalizedOptions);
  const command = buildGodotTSXRunnerCommand({
    ...normalizedOptions,
    projectDir: project.projectDir,
  });
  const outputPath = command.env.GODOTTSX_JS_SAMPLE_OUTPUT;
  const canonicalArtifacts = deriveBenchmarkArtifactPaths(outputPath);
  const rawSamplePath = path.resolve(options.rawSamplePath || canonicalArtifacts.rawSamplePath);
  const logPath = path.resolve(options.logPath || canonicalArtifacts.logPath);
  const provenancePath = path.resolve(options.provenancePath || canonicalArtifacts.provenancePath);
  command.env.GODOTTSX_JS_SAMPLE_OUTPUT = rawSamplePath;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  for (const filePath of [outputPath, rawSamplePath, logPath, provenancePath]) {
    assert.equal(fs.existsSync(filePath), false, `Refusing to overwrite benchmark artifact: ${filePath}`);
  }
  const evidenceOptions = {
    engine: "godottsx",
    command,
    projectDir: project.projectDir,
    sourcePath: project.entryPath,
    projectSourceRoot: project.rootDir,
    runnerPath: __filename,
    runnerTrustedRoot: root,
    worktreeRoot: root,
    outputPath,
    rawSamplePath,
    logPath,
    provenancePath,
    runtimeLibraryKey: "windows.debug.x86_64",
  };
  prepareStartupEnvironment(command.env, "godottsx");
  const preRunEvidence = prepareBenchmarkRunEvidence(evidenceOptions);
  const startedAt = new Date().toISOString();
  const result = runWindowsScheduledProcessSync({
    command: command.command,
    args: command.args,
    cwd: command.cwd,
    env: command.env,
    encoding: "utf8",
    timeoutMs: Number(options.timeoutMs || DEFAULT_GODOTTSX_BENCHMARK_TIMEOUT_MS),
    windowsHide: true,
    rawSamplePath,
  });
  const pendingLogDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-benchmark-log-"));
  const pendingLogPath = path.join(pendingLogDirectory, "run.log");
  fs.writeFileSync(
    pendingLogPath,
    benchmarkLog(command, result, startedAt),
    { encoding: "utf8", flag: "wx" },
  );
  const runtimeOutput = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (hasGodotRuntimeFailure(runtimeOutput)) {
    throw new Error(
      `GodotTSX benchmark emitted a Godot runtime failure. Pending benchmark log: ${pendingLogPath}`,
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
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`GodotTSX benchmark runner failed with code ${result.status}.`);
  }
  assert.ok(fs.existsSync(rawSamplePath), `GodotTSX benchmark raw sample missing: ${rawSamplePath}`);
  const sample = JSON.parse(fs.readFileSync(rawSamplePath, "utf8").replace(/^\uFEFF/, ""));
  assertStrictJsonDomain(sample, "GodotTSX raw benchmark sample");
  const normalized = createGodotTSXSampleFromRaw(sample, {
    expectedScenarios: [...GODOTTSX_RUNNER_SCENARIOS, ...GODOTTSX_COMMERCIAL_WORKLOAD_SCENARIOS],
  });
  assertStrictJsonDomain(normalized, "GodotTSX normalized benchmark sample");
  fs.writeFileSync(outputPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  const provenance = writeBenchmarkProvenance({
    engine: "godottsx", samplePath: outputPath, rawSamplePath,
    logPath, provenancePath, sourcePath: project.entryPath,
    executablePath: command.command, runnerPath: __filename,
    runtimeArtifactPath: resolveStagedRuntimeArtifactPath(project.projectDir),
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

function resolveTypedHostMode(options = {}) {
  const candidates = [
    ["typedHostMode", options.typedHostMode],
    ["env.GODOTTSX_ENGINE_TYPED_HOST_MODE", options.env?.GODOTTSX_ENGINE_TYPED_HOST_MODE],
    ["process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE", process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE],
  ]
    .map(([source, value]) => [source, String(value || "").trim()])
    .filter(([, value]) => value.length > 0);
  const distinctModes = new Set(candidates.map(([, value]) => value));
  if (distinctModes.size > 1) {
    throw new Error(
      `godottsx_typed_host_mode_conflict:${candidates.map(([source, value]) => `${source}=${value}`).join(",")}`,
    );
  }
  const mode = candidates[0]?.[1] || "engine-typed-host-required";
  if (!VALID_TYPED_HOST_MODES.has(mode)) {
    throw new Error(`godottsx_typed_host_mode_invalid:${mode}`);
  }
  return mode;
}

function resolveStagedRuntimeArtifactPath(projectDir) {
  const runtimeArtifactPath = path.resolve(
    projectDir,
    "addons",
    "godottsx_runtime",
    "bin",
    "windows",
    "release-v8",
    "godottsx_runtime.dll",
  );
  const stat = fs.statSync(runtimeArtifactPath);
  assert.equal(stat.isFile(), true, `Staged GodotTSX runtime artifact is not a file: ${runtimeArtifactPath}`);
  return runtimeArtifactPath;
}

function writeBenchmarkSampleBundle(sampleDir, bindingProfile = "compact") {
  const tempSourceDir = fs.mkdtempSync(path.join(os.tmpdir(), "windows-v8-benchmark-src-"));
  try {
    writeFile(path.join(tempSourceDir, "entry.js"), benchmarkEntrySource());
    writeFile(path.join(tempSourceDir, "godottsx.bundle.json"), benchmarkSourceManifest());
    const buildResult = buildMiniGameJsResources({
      root,
      sourceDir: tempSourceDir,
      outputDir: sampleDir,
      commercial: true,
      bindingProfile,
    });
    writeFile(path.join(sampleDir, "godottsx.bundle.json"), benchmarkManifestSource(buildResult.resources, buildResult.bindingProfile));
    return buildResult;
  } finally {
    fs.rmSync(tempSourceDir, { recursive: true, force: true });
  }
}

function copyRequiredProjectFiles(projectDir, options = {}) {
  const selected = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: options.bindingProfile === undefined ? "compact" : options.bindingProfile,
    testProbes: options.expectedTestProbes ?? USE_TEST_PROBE_RUNTIME,
    directEngineCalls: options.directEngineCalls === true,
  });
  const sourceRuntimeArtifact = path.resolve(
    options.runtimeArtifactPath || selected.artifactPath,
  );
  const sourceRuntimeEvidence = assertBenchmarkRuntimeArtifactReady({
    artifactPath: sourceRuntimeArtifact,
    validation: options.runtimeArtifactValidation,
    verifiedEvidence: options.runtimeArtifactEvidence,
    expectedTestProbes: options.expectedTestProbes,
    bindingProfile: options.bindingProfile,
    directEngineCalls: options.directEngineCalls === true,
  });
  const addonDir = path.join(projectDir, "addons", "godottsx_runtime");
  const v8Dir = path.join(projectDir, "addons", "godottsx_runtime", "bin", "windows", "release-v8");
  fs.mkdirSync(v8Dir, { recursive: true });
  fs.copyFileSync(sourceRuntimeArtifact, path.join(v8Dir, "godottsx_runtime.dll"));
  const sourceProvenancePath = `${sourceRuntimeArtifact}.provenance.json`;
  if (fs.existsSync(sourceProvenancePath)) {
    fs.copyFileSync(sourceProvenancePath, path.join(v8Dir, "godottsx_runtime.dll.provenance.json"));
  }
  const stagedArtifactEvidence = [assertArtifactsIdentical({
    root,
    sourcePath: sourceRuntimeArtifact,
    artifactPath: path.join(v8Dir, "godottsx_runtime.dll"),
    artifactLabel: "windows-v8-benchmark-core-release-v8",
  })];
  if (options.expectedRuntimeArtifactSha256 !== undefined) {
    assert.match(options.expectedRuntimeArtifactSha256, /^[a-f0-9]{64}$/u, "Admitted Runtime SHA must be explicit");
    assert.equal(stagedArtifactEvidence[0].sha256, options.expectedRuntimeArtifactSha256,
      "Staged Runtime changed from the artifact admitted before sampling");
  }
  writeFile(
    path.join(addonDir, "godottsx_runtime.gdextension"),
    windowsBenchmarkRuntimeDescriptorSource(),
  );
  writeFile(
    path.join(projectDir, "addons", "godottsx_runtime", "native-runtime-selection.json"),
    JSON.stringify({
      engine: "v8",
      platform: "windows",
      commercialSelectable: true,
      dependencyStatus: "closed",
      targetEvidenceRequired: true,
      targetEvidenceClosed: true,
      targetEvidenceGate: "benchmark:windows-v8-canonical-mechanisms",
      targetEvidenceStatus: "closed",
      typedHostMode: options.typedHostMode || "engine-typed-host-required",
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
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension",
  );
  writeFile(path.join(projectDir, ".godot", ".gdignore"), "");
  writeFile(
    path.join(projectDir, ".godot", "global_script_class_cache.cfg"),
    "list=[]\n",
  );
  return {
    source: sourceRuntimeEvidence,
    stagedArtifacts: stagedArtifactEvidence,
  };
}

function assertBenchmarkRuntimeArtifactReady(options = {}) {
  const expectedTestProbes = options.expectedTestProbes ?? USE_TEST_PROBE_RUNTIME;
  const expectedBuild = createWindowsV8BuildDescriptor({
    testProbes: expectedTestProbes,
    bindingProfile: options.bindingProfile === undefined ? "compact" : options.bindingProfile,
    directEngineCalls: options.directEngineCalls === true,
  });
  const selected = windowsV8RuntimeArtifactDefinition(root, {
    testProbes: expectedTestProbes, bindingProfile: expectedBuild.bindingProfile,
    directEngineCalls: expectedBuild.directEngineCalls,
  });
  const artifactPath = path.resolve(options.artifactPath || selected.artifactPath);
  if (options.validation === "provenance-snapshot") {
    const provenance = options.verifiedEvidence?.provenanceValidation;
    assert.ok(provenance && typeof provenance === "object", "Historical benchmark Runtime requires orchestrator-verified provenance evidence");
    assert.equal(provenance.artifactSha256, options.verifiedEvidence.sha256, "Historical benchmark Runtime evidence hash mismatch");
    if (Object.hasOwn(provenance.build, "bindingProfile")) {
      assert.deepEqual(provenance.build, expectedBuild, "Historical benchmark Runtime build evidence mismatch");
    } else {
      assert.equal(options.bindingProfile, undefined, "Unlabelled historical Runtime cannot be assigned a profile");
      const { bindingProfile: _notInHistoricalEvidence, ...legacyExpectedBuild } = expectedBuild;
      assert.deepEqual(provenance.build, legacyExpectedBuild, "Historical benchmark Runtime build evidence mismatch");
    }
    return {
      fresh: null,
      currentWorktreeFresh: false,
      freshnessBasis: "embedded-content-manifest",
      provenanceValid: true,
      provenance,
      artifactPath,
    };
  }
  assert.ok(
    options.validation === undefined || options.validation === "current-worktree",
    `Unsupported benchmark Runtime validation mode: ${options.validation}`,
  );
  return assertNativeRuntimeArtifactFresh({
    root,
    artifactPath,
    artifactLabel: `windows-v8-benchmark-core-windows-release-v8${expectedBuild.directEngineCalls ? "-direct" : ""}${expectedTestProbes ? "-test-probes" : ""}`,
    requireProvenance: true,
    expectedBuild,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root, {
      target: "template_release",
    }),
  });
}

function windowsBenchmarkRuntimeDescriptorSource() {
  return [
    "[configuration]",
    'entry_symbol = "godottsx_runtime_library_init"',
    'compatibility_minimum = "4.3"',
    "reloadable = true",
    "",
    "[libraries]",
    'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"',
    'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"',
    "",
  ].join("\n");
}

function inspectWindowsBenchmarkProjectStaging(rootDir, projectDir) {
  const sampleDir = path.join(rootDir, "sample-game", "windows-v8-benchmark");
  const files = [
    ...listRegularFiles(projectDir),
    ...listRegularFiles(sampleDir),
  ].sort((left, right) => left.localeCompare(right, "en"));
  const relativePaths = files.map(filePath => normalizePath(path.relative(rootDir, filePath)));
  for (const forbidden of [
    /\/addons\/godottsx_runtime\/bin\/(?:android|web|linux|macos|ios)\//u,
    /\/addons\/godottsx_runtime\/bin\/windows\/(?:debug-v8|debug|release)\//u,
    /\.(?:lib|exp)$/u,
    /\/addons\/godottsx_editor\//u,
  ]) {
    assert.equal(
      relativePaths.some(relativePath => forbidden.test(`/${relativePath}`)),
      false,
      `Windows benchmark staging contains a forbidden artifact family: ${forbidden}`,
    );
  }
  const totalBytes = files.reduce((sum, filePath) => sum + fs.statSync(filePath).size, 0);
  assert.ok(
    totalBytes <= WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES,
    `Windows benchmark staging exceeds ${WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES} bytes: ${totalBytes}`,
  );
  const runtimeRelativePath = normalizePath(path.relative(
    rootDir,
    path.join(projectDir, "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll"),
  ));
  assert.equal(relativePaths.filter(relativePath => relativePath.endsWith("/godottsx_runtime.dll")).length, 1);
  assert.ok(relativePaths.includes(runtimeRelativePath));
  return {
    schema: "godottsx-windows-benchmark-staging-evidence-v1",
    fileCount: files.length,
    totalBytes,
    inputBudgetBytes: WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES,
    runtimeRelativePath,
  };
}

function listRegularFiles(directory) {
  const result = [];
  const pending = [path.resolve(directory)];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const candidate = path.join(current, entry.name);
      const stat = fs.lstatSync(candidate);
      assert.equal(stat.isSymbolicLink(), false, `Benchmark staging cannot contain symlinks: ${candidate}`);
      if (entry.isDirectory()) pending.push(candidate);
      else if (entry.isFile()) result.push(candidate);
      else throw new Error(`Benchmark staging contains a non-regular entry: ${candidate}`);
    }
  }
  return result.sort((left, right) => left.localeCompare(right, "en"));
}

function normalizePath(value) {
  return String(value).replace(/\\/gu, "/");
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
    'config/name="GodotTSX Benchmark Core"',
    'run/main_scene="res://scenes/windows_v8_benchmark/windows_v8_benchmark.tscn"',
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
    '[gd_scene load_steps=2 format=3 uid="uid://windows_v8_benchmark"]',
    "",
    '[ext_resource type="Script" path="res://scripts/ts/WindowsV8Benchmark.ts" id="1_bench"]',
    "",
    '[node name="WindowsV8Benchmark" type="Node3D"]',
    "",
    '[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]',
    "",
    '[node name="BenchmarkScriptedNode" type="Node3D" parent="."]',
    'script = ExtResource("1_bench")',
    "",
  ].join("\n");
}

function benchmarkTsSource() {
  return [
    'import { gdclass } from "godottsx/godot";',
    "",
    '@gdclass({ name: "WindowsV8Benchmark", base: "Node3D", manifest: "res://../sample-game/windows-v8-benchmark/godottsx.bundle.json", runtime: "../GodotTSXRuntime", lifecycle: ["start", "update", "dispose"] })',
    "export class WindowsV8Benchmark {",
    "  start(_context: unknown): void {}",
    "  update(_context: unknown): void {}",
    "  dispose(_context: unknown): void {}",
    "}",
    "",
  ].join("\n");
}

function benchmarkSourceManifest() {
  return JSON.stringify({
    name: "windows-v8-benchmark",
    entry: "entry.js",
    modules: ["entry.js"],
  }, null, 2);
}

function benchmarkManifestSource(resources = ["entry.js"], bindingProfile = "compact") {
  return JSON.stringify({
    name: "windows-v8-benchmark",
    entry: "entry.js",
    modules: Array.from(new Set(resources)).sort(),
    owner: "typescript",
    bindingProfile,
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
        className: "WindowsV8Benchmark",
        source: "res://scripts/ts/WindowsV8Benchmark.ts",
      },
    ],
    platforms: ["editor", "windows"],
  }, null, 2);
}

function benchmarkValidationSource() {
  return String.raw`extends SceneTree

const SAMPLE_PREFIX := "GODOTTSX_WINDOWS_V8_BENCHMARK_SAMPLE:"
const SCENE_PATH := "res://scenes/windows_v8_benchmark/windows_v8_benchmark.tscn"
const BENCHMARK_CLASS_NAME := "WindowsV8Benchmark"
const BENCHMARK_SOURCE_PATH := "res://scripts/ts/WindowsV8Benchmark.ts"
const REGISTRATION_FRAME_LIMIT := 240

func _init() -> void:
	call_deferred("_run")

func _run() -> void:
	var scheduling_pre: Dictionary = _capture_windows_process_scheduling(true)
	if scheduling_pre.is_empty():
		quit(1)
		return
	var packed_scene = load(SCENE_PATH)
	if not packed_scene is PackedScene:
		printerr("windows_v8_benchmark_scene_load_failed:%s" % SCENE_PATH)
		quit(1)
		return
	var scene: Node = packed_scene.instantiate()
	root.add_child(scene)

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	var scripted_node: Node = scene.get_node_or_null("BenchmarkScriptedNode")
	if runtime == null or scripted_node == null:
		printerr("windows_v8_benchmark_scene_invalid")
		quit(1)
		return

	var wait_result := await _wait_for_benchmark_registration(runtime, REGISTRATION_FRAME_LIMIT)
	var snapshot: Dictionary = wait_result.get("snapshot", {})
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	var registration := _registration_for_class(script_records, BENCHMARK_CLASS_NAME)
	var record: Dictionary = registration.get("record", {})
	var handle := String(registration.get("handle", ""))
	var health: Dictionary = runtime.call("get_runtime_health")
	var registration_check := _validate_benchmark_registration(
		runtime,
		scripted_node,
		snapshot,
		health,
		registration,
		int(wait_result.get("framesWaited", REGISTRATION_FRAME_LIMIT))
	)
	if registration_check.get("ok", false) != true:
		printerr("windows_v8_benchmark_registration_validation_failed:%s" % JSON.stringify({
			"registration": registration_check,
			"snapshot": snapshot,
			"health": health,
			"recentDiagnostics": runtime.call("get_recent_diagnostics"),
			"recentConsoleEntries": runtime.call("get_recent_console_entries")
		}))
		quit(1)
		return
	var benchmark_root := Node3D.new()
	benchmark_root.name = "GodotTSXBenchmarkRootNode"
	benchmark_root.set_meta("__godottsx_benchmark_packed_byte_seed", PackedByteArray())
	benchmark_root.set_meta("__godottsx_benchmark_packed_int32_seed", PackedInt32Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_int64_seed", PackedInt64Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_float32_seed", PackedFloat32Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_float64_seed", PackedFloat64Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_string_seed", PackedStringArray())
	benchmark_root.set_meta("__godottsx_benchmark_packed_vector2_seed", PackedVector2Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_vector3_seed", PackedVector3Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_vector4_seed", PackedVector4Array())
	benchmark_root.set_meta("__godottsx_benchmark_packed_color_seed", PackedColorArray())
	scene.add_child(benchmark_root)
	var root_node_registration: Dictionary = runtime.call("register_external_object", "GodotTSXBenchmarkRootNode", benchmark_root, "Node3D")
	if root_node_registration.get("ok", false) != true:
		printerr("windows_v8_benchmark_root_node_register_failed:%s" % JSON.stringify(root_node_registration))
		quit(1)
		return
	var root_node_ref = root_node_registration.get("value", {})
	if typeof(root_node_ref) != TYPE_DICTIONARY or int(root_node_ref.get("typedObjectHandle", 0)) <= 0:
		printerr("windows_v8_benchmark_root_node_ref_missing:%s" % JSON.stringify(root_node_ref))
		quit(1)
		return

	var evidence := GodotTSXBenchmarkEvidence.new()
	var payload := {
		"handle": handle,
		"className": "WindowsV8Benchmark",
		"sourcePath": "res://scripts/ts/WindowsV8Benchmark.ts",
		"nodePath": String(scripted_node.get_path()),
		"object": root_node_ref,
		"runBenchmark": true
	}
	var counter_baseline := _counter_snapshot(runtime)
	var result: Dictionary = runtime.call("call_ts_instance", "godot.behaviour.update", payload)
	if result.get("ok", false) != true:
		printerr("windows_v8_benchmark_dispatch_failed:%s" % JSON.stringify(result))
		quit(1)
		return

	var counter_formal := _counter_snapshot(runtime)

	var sample := {}
	for _index in range(60):
		await process_frame
		sample = _find_sample(runtime)
		if not sample.is_empty():
			break
	if sample.is_empty():
		printerr("windows_v8_benchmark_sample_missing:%s" % JSON.stringify(runtime.call("get_recent_console_entries")))
		quit(1)
		return

	sample["platform"] = _platform_name()
	sample["processId"] = OS.get_process_id()
	sample["processScheduling"] = {
		"pre": scheduling_pre,
		"post": _capture_windows_process_scheduling(false)
	}
	sample["godotVersion"] = String(Engine.get_version_info().get("string", ""))
	sample["jsEngine"] = _runtime_engine(runtime)
	sample["jsEngineVersion"] = _runtime_engine_version(runtime)
	sample["buildType"] = OS.get_environment("GODOTTSX_BENCHMARK_BUILD_TYPE") if OS.get_environment("GODOTTSX_BENCHMARK_BUILD_TYPE") != "" else "release"
	sample["device"] = {
		"os": OS.get_name(),
		"cpu": OS.get_processor_name() if OS.get_processor_name() != "" else "unknown-cpu",
		"gpu": _gpu_name(),
		"runtimeClass": "godot-v8-native"
	}
	var runtime_metrics := _counter_delta(counter_baseline, counter_formal)
	runtime_metrics["reliable"] = _counter_snapshot_reliable(counter_baseline) and _counter_snapshot_reliable(counter_formal)
	runtime_metrics["source"] = "GodotTSXRuntime.get_runtime_health(nativeVariantArena/typedObjectArena)/get_variant_cell_store_report"
	sample["runtimeMetrics"] = runtime_metrics

	if not evidence.publish_raw_sample(JSON.stringify(sample, "\t")):
		printerr("godottsx_raw_stream_publish_failed")
		quit(1)
		return

	print("windows_v8_benchmark_validation_passed")
	quit(0)

func _wait_for_benchmark_registration(runtime: Node, frame_limit: int) -> Dictionary:
	var snapshot: Dictionary = {}
	for frame_index in range(frame_limit):
		await process_frame
		snapshot = runtime.call("get_runtime_snapshot")
		var records: Dictionary = snapshot.get("scriptRecords", {})
		if not _registration_for_class(records, BENCHMARK_CLASS_NAME).is_empty():
			return {
				"snapshot": snapshot,
				"framesWaited": frame_index + 1
			}
	return {
		"snapshot": snapshot,
		"framesWaited": frame_limit
	}

func _registration_for_class(records: Dictionary, requested_class_name: String) -> Dictionary:
	for key in records.keys():
		var record_value = records.get(key, {})
		if not record_value is Dictionary:
			continue
		var record: Dictionary = record_value
		if String(record.get("className", "")) == requested_class_name:
			return {
				"key": String(key),
				"handle": String(record.get("handle", key)),
				"record": record
			}
	return {}

func _validate_benchmark_registration(
	runtime: Node,
	scripted_node: Node,
	snapshot: Dictionary,
	health: Dictionary,
	registration: Dictionary,
	frames_waited: int
) -> Dictionary:
	var record: Dictionary = registration.get("record", {})
	var handle := String(registration.get("handle", ""))
	var object_ref = record.get("object", {})
	var backend: Dictionary = snapshot.get("backend", {})
	var v8_health: Dictionary = health.get("quickjs", {})
	var typed_object_arena: Dictionary = v8_health.get("typedObjectArena", {})
	var typed_host: Dictionary = health.get("engineTypedHost", {})
	var expected_typed_host_mode := OS.get_environment("GODOTTSX_ENGINE_TYPED_HOST_MODE")
	var expected_lifetime_backend := String({
		"engine-typed-host-required": "engine-object-host-v1",
		"public-gdextension": "public-gdextension-v1"
	}.get(expected_typed_host_mode, ""))
	var script_resource = scripted_node.get_script()
	var script_resource_path := ""
	if script_resource is Resource:
		script_resource_path = String(script_resource.resource_path)
	var failures: Array[String] = []
	if not bool(snapshot.get("initialized", false)) or not bool(health.get("initialized", false)):
		failures.push_back("runtime_not_initialized")
	if not bool(health.get("bundleLoaded", false)) or Dictionary(snapshot.get("loadedBundleManifest", {})).is_empty():
		failures.push_back("bundle_not_loaded")
	if String(backend.get("engine", "")) != "v8" or String(v8_health.get("engine", "")) != "v8":
		failures.push_back("v8_backend_missing")
	if int(snapshot.get("instanceCount", 0)) < 1 or Dictionary(snapshot.get("scriptRecords", {})).size() < 1:
		failures.push_back("instance_record_count_invalid")
	if handle.is_empty():
		failures.push_back("authoritative_handle_missing")
	if String(record.get("className", "")) != BENCHMARK_CLASS_NAME:
		failures.push_back("class_record_mismatch")
	if String(record.get("sourcePath", "")) != BENCHMARK_SOURCE_PATH:
		failures.push_back("source_record_mismatch")
	if String(record.get("nodePath", "")) != String(scripted_node.get_path()):
		failures.push_back("node_record_mismatch")
	if not object_ref is Dictionary or int(Dictionary(object_ref).get("typedObjectHandle", 0)) <= 0:
		failures.push_back("object_record_missing")
	if script_resource_path != BENCHMARK_SOURCE_PATH:
		failures.push_back("script_resource_missing")
	if expected_typed_host_mode != "" and String(typed_host.get("mode", "")) != expected_typed_host_mode:
		failures.push_back("typed_host_mode_mismatch")
	if expected_lifetime_backend.is_empty():
		failures.push_back("typed_host_mode_unknown")
	if (
		not bool(typed_host.get("required", false)) or
		not bool(typed_host.get("hostAvailable", false)) or
		not bool(typed_host.get("abiValid", false)) or
		not bool(typed_host.get("satisfied", false))
	):
		failures.push_back("required_typed_host_unavailable")
	if String(typed_object_arena.get("lifetimeBackend", "")) != expected_lifetime_backend or not bool(typed_object_arena.get("engineObjectHostSessionOpen", false)):
		failures.push_back("engine_object_host_unavailable")
	return {
		"ok": failures.is_empty(),
		"failures": failures,
		"className": BENCHMARK_CLASS_NAME,
		"handle": handle,
		"recordKey": String(registration.get("key", "")),
		"sourcePath": String(record.get("sourcePath", "")),
		"nodePath": String(record.get("nodePath", "")),
		"scriptResourcePath": script_resource_path,
		"framesWaited": frames_waited,
		"instanceCount": int(snapshot.get("instanceCount", 0)),
		"scriptRecordCount": Dictionary(snapshot.get("scriptRecords", {})).size(),
		"bundleLoaded": bool(health.get("bundleLoaded", false)),
		"bundleName": String(health.get("bundleName", "")),
		"engine": String(backend.get("engine", "")),
		"typedHostMode": String(typed_host.get("mode", "")),
		"lifetimeBackend": String(typed_object_arena.get("lifetimeBackend", ""))
	}

func _find_sample(runtime: Node) -> Dictionary:
	var entries: Array = runtime.call("get_recent_console_entries")
	for entry in entries:
		var message := String(entry.get("message", ""))
		if message.begins_with(SAMPLE_PREFIX):
			var parsed = JSON.parse_string(message.substr(SAMPLE_PREFIX.length()))
			if typeof(parsed) == TYPE_DICTIONARY:
				return parsed
	return {}

func _counter_snapshot(runtime: Node) -> Dictionary:
	var health: Dictionary = runtime.call("get_runtime_health")
	var backend: Dictionary = health.get("quickjs", {})
	var v8_gc_probe: Dictionary = backend.get("v8GcProbe", {})
	var native_arena: Dictionary = health.get("nativeVariantArena", {})
	var typed_object_arena: Dictionary = backend.get("typedObjectArena", {})
	var engine_typed_host: Dictionary = health.get("engineTypedHost", {})
	var store: Dictionary = runtime.call("get_variant_cell_store_report")
	var ptrcall_report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var native_record_allocations = native_arena.get("recordAllocationCount", null)
	var native_record_reuses = native_arena.get("recordReuseCount", null)
	var wrapper_allocations = null
	if native_record_allocations != null and native_record_reuses != null:
		wrapper_allocations = int(native_record_allocations) + int(native_record_reuses)
	var typed_object_record_allocations = typed_object_arena.get("recordAllocationCount", null)
	var typed_object_record_reuses = typed_object_arena.get("recordReuseCount", null)
	var typed_object_wrapper_allocations = null
	if typed_object_record_allocations != null and typed_object_record_reuses != null:
		typed_object_wrapper_allocations = int(typed_object_record_allocations) + int(typed_object_record_reuses)
	return {
		"wrapperAllocationCount": wrapper_allocations,
		"nativeCellCreateCount": store.get("createCount", null),
		"recordAllocationCount": native_record_allocations,
		"recordReuseCount": native_record_reuses,
		"nativeGcReleaseRequestCount": native_arena.get("gcReleaseRequestCount", null),
		"nativeGcDirectRecycleCount": native_arena.get("gcDirectRecycleCount", null),
		"gcEnqueueCount": native_arena.get("gcEnqueueCount", null),
		"drainedRecordCount": native_arena.get("drainedRecordCount", null),
		"awaitingGcReleaseCount": native_arena.get("awaitingGcReleaseCount", null),
		"reservedRecordCount": native_arena.get("reservedRecordCount", null),
		"nativeExplicitRecycledRecordCount": native_arena.get("explicitRecycledRecordCount", null),
		"typedObjectWrapperAllocationCount": typed_object_wrapper_allocations,
		"typedObjectRecordAllocationCount": typed_object_record_allocations,
		"typedObjectRecordReuseCount": typed_object_record_reuses,
		"typedObjectWrapperBindCount": typed_object_arena.get("wrapperBindCount", null),
		"v8GcPrologueCount": v8_gc_probe.get("prologueCount", null),
		"v8GcEpilogueCount": v8_gc_probe.get("epilogueCount", null),
		"v8GcScavengeCount": v8_gc_probe.get("scavengeCount", null),
		"v8GcMinorMarkSweepCount": v8_gc_probe.get("minorMarkSweepCount", null),
		"v8GcMarkSweepCompactCount": v8_gc_probe.get("markSweepCompactCount", null),
		"v8GcIncrementalMarkingCount": v8_gc_probe.get("incrementalMarkingCount", null),
		"v8GcProcessWeakCallbacksCount": v8_gc_probe.get("processWeakCallbacksCount", null),
		"v8GcTotalPauseNs": v8_gc_probe.get("totalPauseNs", null),
		"v8GcMaxPauseNs": v8_gc_probe.get("maxPauseNs", null),
		"v8GcLastHeapBeforeBytes": v8_gc_probe.get("lastHeapBeforeBytes", null),
		"v8GcLastHeapAfterBytes": v8_gc_probe.get("lastHeapAfterBytes", null),
		"v8GcMaxUsedHeapBytes": v8_gc_probe.get("maxUsedHeapBytes", null),
		"methodPtrcallDispatchCount": ptrcall_report.get("methodPtrcallDispatchCount", null),
		"propertyPtrcallDispatchCount": ptrcall_report.get("propertyPtrcallDispatchCount", null),
		"generatedMethodDispatchCount": ptrcall_report.get("generatedMethodDispatchCount", null),
		"generatedPropertyDispatchCount": ptrcall_report.get("generatedPropertyDispatchCount", null),
		"ptrcallDispatchMissCount": ptrcall_report.get("ptrcallDispatchMissCount", null),
		"engineTypedHostMode": engine_typed_host.get("mode", null),
		"engineTypedHostRequired": engine_typed_host.get("required", null),
		"engineTypedHostProbeEnabled": engine_typed_host.get("probeEnabled", null),
		"engineTypedHostAvailable": engine_typed_host.get("hostAvailable", null),
		"engineTypedHostAbiValid": engine_typed_host.get("abiValid", null),
		"engineTypedHostSatisfied": engine_typed_host.get("satisfied", null),
		"engineTypedHostCapabilities": engine_typed_host.get("capabilities", null),
		"engineTypedHostCallSuccessCounterEnabled": engine_typed_host.get("callSuccessCounterEnabled", null),
		"engineTypedHostResolveSuccessCount": engine_typed_host.get("resolveSuccessCount", null),
		"engineTypedHostResolveRejectCount": engine_typed_host.get("resolveRejectCount", null),
		"engineTypedHostCallSuccessCount": engine_typed_host.get("callSuccessCount", null),
		"engineTypedHostCallRejectCount": engine_typed_host.get("callRejectCount", null),
		"typedObjectExplicitDisposeCount": typed_object_arena.get("explicitDisposeCount", null),
		"typedObjectNativeDestroyCount": typed_object_arena.get("nativeDestroyCount", null),
		"directOperationCount": store.get("directOperationCount", null),
		"readCount": store.get("readCount", null),
		"writeCount": store.get("writeCount", null),
		"releaseQueueDrainCount": store.get("releaseQueueDrainCount", null)
	}

func _counter_snapshot_reliable(value: Dictionary) -> bool:
	return value.get("wrapperAllocationCount", null) != null \
		and value.get("nativeCellCreateCount", null) != null \
		and value.get("recordAllocationCount", null) != null \
		and value.get("recordReuseCount", null) != null \
		and value.get("nativeGcReleaseRequestCount", null) != null \
		and value.get("nativeGcDirectRecycleCount", null) != null \
		and value.get("gcEnqueueCount", null) != null \
		and value.get("drainedRecordCount", null) != null \
		and value.get("awaitingGcReleaseCount", null) != null \
		and value.get("reservedRecordCount", null) != null \
		and value.get("nativeExplicitRecycledRecordCount", null) != null \
		and value.get("typedObjectWrapperAllocationCount", null) != null \
		and value.get("typedObjectRecordAllocationCount", null) != null \
		and value.get("typedObjectRecordReuseCount", null) != null \
		and value.get("typedObjectWrapperBindCount", null) != null \
		and value.get("methodPtrcallDispatchCount", null) != null \
		and value.get("propertyPtrcallDispatchCount", null) != null \
		and value.get("generatedMethodDispatchCount", null) != null \
		and value.get("generatedPropertyDispatchCount", null) != null \
		and value.get("ptrcallDispatchMissCount", null) != null \
		and value.get("engineTypedHostMode", null) != null \
		and value.get("engineTypedHostRequired", null) != null \
		and value.get("engineTypedHostProbeEnabled", null) != null \
		and value.get("engineTypedHostAvailable", null) != null \
		and value.get("engineTypedHostAbiValid", null) != null \
		and value.get("engineTypedHostSatisfied", null) != null \
		and value.get("engineTypedHostCapabilities", null) != null \
		and value.get("engineTypedHostCallSuccessCounterEnabled", null) != null \
		and value.get("engineTypedHostResolveSuccessCount", null) != null \
		and value.get("engineTypedHostResolveRejectCount", null) != null \
		and value.get("engineTypedHostCallSuccessCount", null) != null \
		and value.get("engineTypedHostCallRejectCount", null) != null \
		and value.get("typedObjectExplicitDisposeCount", null) != null \
		and value.get("typedObjectNativeDestroyCount", null) != null \
		and value.get("directOperationCount", null) != null \
		and value.get("readCount", null) != null \
		and value.get("writeCount", null) != null \
		and value.get("releaseQueueDrainCount", null) != null

func _optional_counter_delta(before: Dictionary, after: Dictionary, key: String):
	var before_value = before.get(key, null)
	var after_value = after.get(key, null)
	if before_value == null or after_value == null:
		return null
	return int(after_value) - int(before_value)

func _counter_delta(before: Dictionary, after: Dictionary) -> Dictionary:
	if not _counter_snapshot_reliable(before) or not _counter_snapshot_reliable(after):
		return {
			"wrapperAllocationCount": null,
			"nativeCellCreateCount": null,
			"recordAllocationCount": null,
			"recordReuseCount": null,
			"nativeGcReleaseRequestCount": null,
			"nativeGcDirectRecycleCount": null,
			"gcEnqueueCount": null,
			"drainedRecordCount": null,
			"awaitingGcReleaseCount": null,
			"reservedRecordCount": null,
			"nativeExplicitRecycledRecordCount": null,
			"typedObjectWrapperAllocationCount": null,
			"typedObjectRecordAllocationCount": null,
			"typedObjectRecordReuseCount": null,
			"typedObjectWrapperBindCount": null,
			"methodPtrcallDispatchCount": null,
			"propertyPtrcallDispatchCount": null,
			"generatedMethodDispatchCount": null,
			"generatedPropertyDispatchCount": null,
			"ptrcallDispatchMissCount": null,
			"engineTypedHostMode": null,
			"engineTypedHostRequired": null,
			"engineTypedHostProbeEnabled": null,
			"engineTypedHostAvailable": null,
			"engineTypedHostAbiValid": null,
			"engineTypedHostSatisfied": null,
			"engineTypedHostCapabilities": null,
			"engineTypedHostCallSuccessCounterEnabled": null,
			"engineTypedHostResolveSuccessCount": null,
			"engineTypedHostResolveRejectCount": null,
			"engineTypedHostCallSuccessCount": null,
			"engineTypedHostCallRejectCount": null,
			"typedObjectExplicitDisposeCount": null,
			"typedObjectNativeDestroyCount": null,
			"directOperationCount": null,
			"readCount": null,
			"writeCount": null,
			"releaseQueueDrainCount": null
		}
	var native_cell_delta := int(after.get("nativeCellCreateCount", 0)) - int(before.get("nativeCellCreateCount", 0))
	var native_allocation_delta := int(after.get("recordAllocationCount", 0)) - int(before.get("recordAllocationCount", 0))
	return {
		"wrapperAllocationCount": int(after.get("wrapperAllocationCount", 0)) - int(before.get("wrapperAllocationCount", 0)),
		"nativeCellCreateCount": native_cell_delta,
		"recordAllocationCount": native_allocation_delta,
		"recordReuseCount": int(after.get("recordReuseCount", 0)) - int(before.get("recordReuseCount", 0)),
		"nativeGcReleaseRequestCount": int(after.get("nativeGcReleaseRequestCount", 0)) - int(before.get("nativeGcReleaseRequestCount", 0)),
		"nativeGcDirectRecycleCount": int(after.get("nativeGcDirectRecycleCount", 0)) - int(before.get("nativeGcDirectRecycleCount", 0)),
		"gcEnqueueCount": int(after.get("gcEnqueueCount", 0)) - int(before.get("gcEnqueueCount", 0)),
		"drainedRecordCount": int(after.get("drainedRecordCount", 0)) - int(before.get("drainedRecordCount", 0)),
		"awaitingGcReleaseCount": int(after.get("awaitingGcReleaseCount", 0)),
		"reservedRecordCount": int(after.get("reservedRecordCount", 0)),
		"nativeExplicitRecycledRecordCount": int(after.get("nativeExplicitRecycledRecordCount", 0)) - int(before.get("nativeExplicitRecycledRecordCount", 0)),
		"typedObjectWrapperAllocationCount": int(after.get("typedObjectWrapperAllocationCount", 0)) - int(before.get("typedObjectWrapperAllocationCount", 0)),
		"typedObjectRecordAllocationCount": int(after.get("typedObjectRecordAllocationCount", 0)) - int(before.get("typedObjectRecordAllocationCount", 0)),
		"typedObjectRecordReuseCount": int(after.get("typedObjectRecordReuseCount", 0)) - int(before.get("typedObjectRecordReuseCount", 0)),
		"typedObjectWrapperBindCount": int(after.get("typedObjectWrapperBindCount", 0)) - int(before.get("typedObjectWrapperBindCount", 0)),
		"methodPtrcallDispatchCount": int(after.get("methodPtrcallDispatchCount", 0)) - int(before.get("methodPtrcallDispatchCount", 0)),
		"propertyPtrcallDispatchCount": int(after.get("propertyPtrcallDispatchCount", 0)) - int(before.get("propertyPtrcallDispatchCount", 0)),
		"generatedMethodDispatchCount": int(after.get("generatedMethodDispatchCount", 0)) - int(before.get("generatedMethodDispatchCount", 0)),
		"generatedPropertyDispatchCount": int(after.get("generatedPropertyDispatchCount", 0)) - int(before.get("generatedPropertyDispatchCount", 0)),
		"ptrcallDispatchMissCount": int(after.get("ptrcallDispatchMissCount", 0)) - int(before.get("ptrcallDispatchMissCount", 0)),
		"engineTypedHostMode": String(after.get("engineTypedHostMode", "")),
		"engineTypedHostRequired": bool(after.get("engineTypedHostRequired", false)),
		"engineTypedHostProbeEnabled": bool(after.get("engineTypedHostProbeEnabled", false)),
		"engineTypedHostAvailable": bool(after.get("engineTypedHostAvailable", false)),
		"engineTypedHostAbiValid": bool(after.get("engineTypedHostAbiValid", false)),
		"engineTypedHostSatisfied": bool(after.get("engineTypedHostSatisfied", false)),
		"engineTypedHostCapabilities": int(after.get("engineTypedHostCapabilities", 0)),
		"engineTypedHostCallSuccessCounterEnabled": bool(after.get("engineTypedHostCallSuccessCounterEnabled", false)),
		"engineTypedHostResolveSuccessCount": int(after.get("engineTypedHostResolveSuccessCount", 0)) - int(before.get("engineTypedHostResolveSuccessCount", 0)),
		"engineTypedHostResolveRejectCount": int(after.get("engineTypedHostResolveRejectCount", 0)) - int(before.get("engineTypedHostResolveRejectCount", 0)),
		"engineTypedHostCallSuccessCount": int(after.get("engineTypedHostCallSuccessCount", 0)) - int(before.get("engineTypedHostCallSuccessCount", 0)),
		"engineTypedHostCallRejectCount": int(after.get("engineTypedHostCallRejectCount", 0)) - int(before.get("engineTypedHostCallRejectCount", 0)),
		"v8GcPrologueCount": _optional_counter_delta(before, after, "v8GcPrologueCount"),
		"v8GcEpilogueCount": _optional_counter_delta(before, after, "v8GcEpilogueCount"),
		"v8GcScavengeCount": _optional_counter_delta(before, after, "v8GcScavengeCount"),
		"v8GcMinorMarkSweepCount": _optional_counter_delta(before, after, "v8GcMinorMarkSweepCount"),
		"v8GcMarkSweepCompactCount": _optional_counter_delta(before, after, "v8GcMarkSweepCompactCount"),
		"v8GcIncrementalMarkingCount": _optional_counter_delta(before, after, "v8GcIncrementalMarkingCount"),
		"v8GcProcessWeakCallbacksCount": _optional_counter_delta(before, after, "v8GcProcessWeakCallbacksCount"),
		"v8GcTotalPauseNs": _optional_counter_delta(before, after, "v8GcTotalPauseNs"),
		"v8GcMaxPauseNs": after.get("v8GcMaxPauseNs", null),
		"v8GcLastHeapBeforeBytes": after.get("v8GcLastHeapBeforeBytes", null),
		"v8GcLastHeapAfterBytes": after.get("v8GcLastHeapAfterBytes", null),
		"v8GcMaxUsedHeapBytes": after.get("v8GcMaxUsedHeapBytes", null),
		"typedObjectExplicitDisposeCount": int(after.get("typedObjectExplicitDisposeCount", 0)) - int(before.get("typedObjectExplicitDisposeCount", 0)),
		"typedObjectNativeDestroyCount": int(after.get("typedObjectNativeDestroyCount", 0)) - int(before.get("typedObjectNativeDestroyCount", 0)),
		"directOperationCount": int(after.get("directOperationCount", 0)) - int(before.get("directOperationCount", 0)),
		"readCount": int(after.get("readCount", 0)) - int(before.get("readCount", 0)),
		"writeCount": int(after.get("writeCount", 0)) - int(before.get("writeCount", 0)),
		"releaseQueueDrainCount": int(after.get("releaseQueueDrainCount", 0)) - int(before.get("releaseQueueDrainCount", 0))
	}

func _runtime_engine(runtime: Node) -> String:
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var backend: Dictionary = snapshot.get("backend", {})
	return String(backend.get("engine", "v8"))

func _runtime_engine_version(runtime: Node) -> String:
	var health: Dictionary = runtime.call("get_runtime_health")
	var backend: Dictionary = health.get("quickjs", {})
	return String(backend.get("version", ""))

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

${benchmarkSchedulingGdscript()}

func _gpu_name() -> String:
	var adapters := OS.get_video_adapter_driver_info()
	if adapters.size() > 0:
		return String(adapters[0])
	return "headless-or-unreported-gpu"
`;
}

function benchmarkSchedulingGdscript() {
  return String.raw`func _capture_windows_process_scheduling(apply_policy: bool) -> Dictionary:
	var process_id := OS.get_process_id()
	var affinity_mask := OS.get_environment("GODOTTSX_BENCHMARK_AFFINITY_MASK")
	var priority_class := OS.get_environment("GODOTTSX_BENCHMARK_PRIORITY_CLASS")
	var affinity_hex := affinity_mask.trim_prefix("0x")
	if not affinity_mask.begins_with("0x") or affinity_hex.begins_with("0") or not _is_lower_hex(affinity_hex):
		push_error("godottsx_benchmark_affinity_policy_invalid")
		return {}
	if priority_class not in ["Idle", "BelowNormal", "Normal", "AboveNormal", "High", "RealTime"]:
		push_error("godottsx_benchmark_priority_policy_invalid")
		return {}
	var script := "$ErrorActionPreference='Stop';$p=Get-Process -Id %d;" % process_id
	if apply_policy:
		script += "$p.ProcessorAffinity=[IntPtr]([Convert]::ToInt64('%s',16));$p.PriorityClass=[System.Diagnostics.ProcessPriorityClass]::%s;$p.Refresh();" % [affinity_hex, priority_class]
	script += ${JSON.stringify(`${windowsNativeProcessEvidencePowerShellSource({ includeAncestry: true, includeResources: true })};`)}
	script += "$value=[ordered]@{processId=[int]$p.Id;processorAffinityMask=('0x'+$p.ProcessorAffinity.ToInt64().ToString('x'));priorityClass=$p.PriorityClass.ToString();observedAt=[DateTime]::UtcNow.ToString('yyyy-MM-dd''T''HH:mm:ss.fff''Z''');source='windows-get-process';ancestorProcessIds=@($ancestorIds);resourceEvidence=$resourceEvidence};$value|ConvertTo-Json -Compress -Depth 6"
	var output: Array = []
	var exit_code := OS.execute("powershell.exe", PackedStringArray(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]), output, true, false)
	if exit_code != 0:
		push_error("godottsx_benchmark_scheduling_query_failed:%d:%s" % [exit_code, "\n".join(output)])
		return {}
	var parsed = JSON.parse_string("\n".join(output).strip_edges())
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("godottsx_benchmark_scheduling_json_invalid")
		return {}
	return parsed

func _is_lower_hex(value: String) -> bool:
	if value.is_empty():
		return false
	for index in range(value.length()):
		var code := value.unicode_at(index)
		if not ((code >= 48 and code <= 57) or (code >= 97 and code <= 102)):
			return false
	return true`;
}

// 非计时入口复用场景、业务结果和资源清理，只执行一轮，不进入采样控制器。
function runNonTimingRound(state, round) {
  const results = new Array(SCENARIOS.length);
  for (let step = 0; step < SCENARIOS.length; step++) {
    const index = (round + step) % SCENARIOS.length;
    const scenario = SCENARIOS[index];
    state.activeScenarioName = scenario.name;
    try {
      const observableResult = executeWithGuaranteedCleanup(() => {
        if (scenario.prepare) scenario.prepare(state, scenario.iterations);
        return requireObservableResult(scenario.run(state, scenario.iterations), scenario.name);
      }, () => {
        if (scenario.cleanup) scenario.cleanup(state);
      }, scenario.name);
      results[index] = { name: scenario.name, iterations: scenario.iterations, observableResult };
    } finally {
      state.activeScenarioName = "";
    }
  }
  return results;
}

function installNonTimingDispatch(root) {
  root.__godottsxRoutesReady = () => ({ ok: true });
  root.__godottsxNativeDispatch = event => {
    if (event.type !== "godottsx.test.nonTimingRound") throw new Error("Unexpected non-timing event: " + event.type);
    const pending = createSample(event.payload);
    return executeWithGuaranteedCleanup(() => ({ ok: true, results: pending.results }),
      () => cleanupSampleResources(pending.resources), "non-timing round");
  };
}

function benchmarkEntrySource(nonTiming = false, shipping = false) {
  return String.raw`(function installWindowsV8Benchmark(root) {
  ${executeWithGuaranteedCleanup.toString()}

  ${executeCleanupSteps.toString()}

  ${splitSignedSafeIntegerWords.toString()}

  ${foldObservableSinkValue.toString()}

  ${createWorkloadRuntimeConstantsSource()}

  const {
    AABB,
    Animation,
    AudioStreamWAV,
    Basis,
    Camera3D,
    CanvasLayer,
    Color,
    CallableVariant,
    ConcavePolygonShape3D,
    Control,
    Curve,
    Engine,
    FastNoiseLite,
    GLTFAccessor,
    GodotArray,
    GodotDictionary,
    GodotString,
    Gradient,
    GraphEdit,
    ImageTexture,
    LineEdit,
    MultiplayerSpawner,
    NavigationMesh,
    NodePathVariant,
    Node,
    Node2D,
    Node3D,
    OS,
    OggPacketSequence,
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
    PlaceholderCubemap,
    PlaceholderTexture3D,
    Plane,
    Polygon2D,
    Quaternion,
    RandomNumberGenerator,
    RegEx,
    Rect2,
    Resource,
    Projection,
    Sprite2D,
    SystemFont,
    RenderingServer,
    ShaderIncludeDB,
    StreamPeerTCP,
    TileMapLayer,
    Time,
    Transform2D,
    Transform3D,
    Tween,
    Vector2,
    Vector2i,
    Vector3,
    Vector3i,
    Vector4,
    SignalVariant,
    VisualShader,
    VisualShaderNodeColorParameter,
    VisualShaderNodeFrame,
    VisualShaderNodeVec2Parameter,
    VisualShaderNodeVec4Parameter,
    WorldBoundaryShape3D,
    createGlobalTypedBindingBridge,
    inout,
    isCallOutcome,
    setGodotRuntimeBridge,
  } = require("godottsx/godot");
  const SAMPLE_PREFIX = "GODOTTSX_WINDOWS_V8_BENCHMARK_SAMPLE:";
  const BENCHMARK_ROUNDS = 20;
  const BENCHMARK_WARMUP_ROUNDS = 20;
  let benchmarkObservableSink = 0x13579bdf;
  let benchmarkObservableFoldCount = 0;
  let benchmarkCoreObservableSink = 0x13579bdf;
  let benchmarkCoreObservableFoldCount = 0;
  const BLOCKED_SCENARIOS = {};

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
      run: runSignalCallback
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
    "signal_callback"
    ,"array_create_push_get_mutate"
    ,"dictionary_create_set_get_mutate"
    ,"packed_byte_array_create_index_read_write"
    ,"packed_int32_array_create_index_read_write"
    ,"packed_int64_array_create_index_read_write"
    ,"packed_float32_array_create_index_read_write"
    ,"packed_float64_array_create_index_read_write"
    ,"packed_string_array_create_index_read_write"
    ,"packed_vector2_array_create_index_read_write"
    ,"packed_vector3_array_create_index_read_write"
    ,"packed_vector4_array_create_index_read_write"
    ,"packed_color_array_create_index_read_write"
  ]);

${createJsInterleaveClientSource("godottsx").split("\n").map(line => line ? "  " + line : "").join("\n")}

  function runNonTimingInterleavedProtocol(state, scenarios, interleave) {
    let lastResults = null;
    for (let warmup = 0; warmup < BENCHMARK_WARMUP_ROUNDS; warmup += 1) {
      for (let offset = 0; offset < scenarios.length; offset += 1) {
        const idx = (warmup + offset) % scenarios.length;
        const scenario = scenarios[idx];
        interleave.waitToken(0x47, "untimed-warmup-step-go");
        state.activeScenarioName = scenario.name;
        try {
          executeWithGuaranteedCleanup(function () {
            if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
            requireObservableResult(scenario.run(state, scenario.iterations), scenario.name);
          }, function () {
            if (typeof scenario.cleanup === "function") scenario.cleanup(state);
          }, scenario.name + " untimed warmup " + warmup);
        } finally {
          state.activeScenarioName = "";
        }
        interleave.sendStepDone(idx);
      }
    }
    for (let round = 0; round < BENCHMARK_ROUNDS; round += 1) {
      const roundMap = new Map();
      for (let offset = 0; offset < scenarios.length; offset += 1) {
        const idx = (round + offset) % scenarios.length;
        const scenario = scenarios[idx];
        interleave.waitToken(0x47, "untimed-measure-step-go");
        state.activeScenarioName = scenario.name;
        try {
          executeWithGuaranteedCleanup(function () {
            if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
            const observableResult = requireObservableResult(scenario.run(state, scenario.iterations), scenario.name);
            roundMap.set(scenario.name, { name: scenario.name, iterations: scenario.iterations, observableResult });
          }, function () {
            if (typeof scenario.cleanup === "function") scenario.cleanup(state);
          }, scenario.name + " untimed round " + round);
        } finally {
          state.activeScenarioName = "";
        }
        interleave.sendStepDone(idx);
      }
      lastResults = scenarios.map(function (s) { return roundMap.get(s.name); });
    }
    return lastResults;
  }

  class WindowsV8Benchmark {
    constructor() {
      this.completed = false;
    }

    start(_context) {}

    update(context) {
      if (!context || context.runBenchmark !== true || this.completed) {
        return { event: "update", skipped: true };
      }
      this.completed = true;
      const pending = createSample(context);
      const sample = executeWithGuaranteedCleanup(
        function () { return pending.sample; },
        function () {
          if (pending.interleave && pending.readyForInterleaveCleanup) {
            pending.interleave.waitToken(0x43, "cleanup-go");
          }
          cleanupSampleResources(pending.resources);
          if (pending.interleave && pending.readyForInterleaveCleanup) {
            pending.interleave.finishAndClose();
          }
        },
        "GodotTSX benchmark sample"
      );
      console.log(SAMPLE_PREFIX + JSON.stringify(sample));
      return { event: "benchmark", scenarios: sample.scenarios.length };
    }

    dispose() {}
  }

  function nativeContainerConstructorEvidence() {
    const factories = root.__godottsxNativeContainerFactoriesV2;
    const identity = !!factories && {
      GodotArray: GodotArray === factories.Array,
      GodotDictionary: GodotDictionary === factories.Dictionary,
      PackedByteArray: PackedByteArray === factories.PackedByteArray,
      PackedInt32Array: PackedInt32Array === factories.PackedInt32Array,
      PackedInt64Array: PackedInt64Array === factories.PackedInt64Array,
      PackedFloat32Array: PackedFloat32Array === factories.PackedFloat32Array,
      PackedFloat64Array: PackedFloat64Array === factories.PackedFloat64Array,
      PackedStringArray: PackedStringArray === factories.PackedStringArray,
      PackedVector2Array: PackedVector2Array === factories.PackedVector2Array,
      PackedVector3Array: PackedVector3Array === factories.PackedVector3Array,
      PackedVector4Array: PackedVector4Array === factories.PackedVector4Array,
      PackedColorArray: PackedColorArray === factories.PackedColorArray
    };
    return {
      registryProperty: "__godottsxNativeContainerFactoriesV2",
      constructors: identity || {},
      allRawFactoryIdentity: !!identity && Object.values(identity).every(Boolean)
    };
  }

  function createSample(context) {
    const resources = {
      ownerNode: null,
      rootNode: null,
      rootAttached: false,
      methodProbeNode: null,
      methodProbeChild: null,
      methodProbeChildAttached: false,
      propertyProbeNode: null,
      propertyProbeInitialProcessMode: null,
      rootNodeInitialVisible: null,
      rootNodeInitialName: null,
      cameraProbeNode: null,
      cameraProbeAttached: false,
      cameraProbeInitialFov: null,
      interleave: null,
      state: null
    };
    try {
      const bridge = createGlobalTypedBindingBridge(root);
      setGodotRuntimeBridge(bridge);
      const interleave = ${nonTiming ? "null" : "openInterleaveClient()"};
      resources.interleave = interleave;
      if (interleave) interleave.waitToken(0x53, "init-start");
      const ownerNode = context.object;
      if (!ownerNode || typeof ownerNode.addChild !== "function") {
        throw new Error("Engine-returned benchmark owner wrapper is missing.");
      }
      resources.ownerNode = ownerNode;
      ${nonTiming ? "const rootNode = new Node3D();" : `const coldStartStartedUsec = ${shipping ? "context.nonTiming ? 0 : " : ""}Number(Time.getTicksUsec());
      const rootNode = new Node3D();
      const coldStartElapsedUsec = ${shipping ? "context.nonTiming ? 0 : " : ""}Math.max(
        Number.EPSILON,
        Number(Time.getTicksUsec()) - coldStartStartedUsec
      );
      const coldStartMetrics = {
        protocol: "first-generated-class-construction-v1",
        className: "Node3D",
        elapsedNs: coldStartElapsedUsec * 1000,
        boundary: "immediately-before-new-through-constructor-return"
      };`}
      ownerNode.addChild(rootNode);
      resources.rootAttached = true;
      resources.rootNode = rootNode;
      resetObservableSink();
      resources.methodProbeNode = new Node3D();
      resources.methodProbeChild = new Node3D();
      resources.methodProbeNode.addChild(resources.methodProbeChild);
      resources.methodProbeChildAttached = true;
      resources.propertyProbeNode = new Node3D();
      resources.propertyProbeInitialProcessMode = Number(resources.propertyProbeNode.processMode);
      resources.rootNodeInitialVisible = Boolean(rootNode.visible);
      resources.rootNodeInitialName = String(rootNode.getName2());
      resources.cameraProbeNode = new Camera3D();
      rootNode.addChild(resources.cameraProbeNode);
      resources.cameraProbeAttached = true;
      resources.cameraProbeInitialFov = Number(resources.cameraProbeNode.fov);
      const state = {
        rootNode,
        methodProbeNode: resources.methodProbeNode,
        methodProbeChild: resources.methodProbeChild,
        propertyProbeNode: resources.propertyProbeNode,
        propertyProbeInitialProcessMode: resources.propertyProbeInitialProcessMode,
        cameraProbeNode: resources.cameraProbeNode,
        vector: null,
        signalCallback: null,
        signalCallbackInvocationCount: 0,
        signalConnectedQueryCount: 0,
        signalConnectAttemptCount: 0,
        nativeSignalConnectionCreateCount: 0,
        varargSignalCounters: null,
        varargSignalCallbacks: null,
        arrayContainers: [],
        dictionaryContainers: [],
        packedContainers: [],
        packedDescriptors: null,
        disposeContainers: [],
        commercialFrameNodes: [],
        commercialFrameArray: null,
        commercialFrameDictionary: null,
        commercialFramePacked: null,
        commercialFrameSignalConnected: false,
        commercialChurnNodes: [],
        commercialChurnPersistentNodes: [],
        commercialChurnCallable: null,
        commercialDataArrays: [],
        commercialDataDictionaries: [],
        commercialDataPacked: [],
        commercialDataPackedKinds: [],
        commercialTypedPropertyOwner: null,
        commercialTypedSource: null
      };
      resources.state = state;
      state.vector = new Vector3(3, 0, 4);
      state.signalCallback = function () {
        state.signalCallbackInvocationCount += 1;
      };
      state.commercialChurnCallable = CallableVariant.create(state.signalCallback);
      state.packedDescriptors = createPackedDescriptors();
      state.interleave = interleave;
      ${shipping ? `if (context.nonTiming) {
        if (interleave) {
          interleave.sendByte(0x49);
          return { resources, interleave, readyForInterleaveCleanup: true, results: runNonTimingInterleavedProtocol(state, SCENARIOS, interleave) };
        }
        if (Number(context.untimedRounds) > 0) {
          const count = Math.max(1, Number(context.untimedRounds));
          const byScenario = SCENARIOS.map(function (s) { return { name: s.name, iterations: s.iterations, skipped: false, roundResults: [] }; });
          for (let r = 0; r < count; r += 1) {
            const rr = runNonTimingRound(state, r);
            for (let idx = 0; idx < rr.length; idx += 1) byScenario[idx].roundResults.push(rr[idx].observableResult);
          }
          for (const item of byScenario) item.observableResult = item.roundResults[0];
          return { resources, interleave: null, readyForInterleaveCleanup: false, results: byScenario };
        }
        return { resources, interleave: null, readyForInterleaveCleanup: false, results: runNonTimingRound(state, 0) };
      }` : ""}
      ${nonTiming ? "return { resources, results: runNonTimingRound(state, context.round) };" : `if (interleave) interleave.sendByte(0x49);
      const measurements = warmupScenariosInterleaved(state, SCENARIOS);
      const scenarios = measureScenariosInterleaved(state, measurements);
      return {
        resources,
        interleave,
        readyForInterleaveCleanup: true,
        sample: {
          schemaVersion: 1,
          engine: "godottsx",
          sampleSource: "measured-same-device-benchmark",
          clockSource: "godot.Time.get_ticks_usec",
          timingBoundary: "scenario-run-only-cleanup-outside",
          measurementOrder: "round-robin-rotating-start-v1",
          measurementProtocol: {
            name: "round-robin-rotating-start-v1",
            warmupRounds: BENCHMARK_WARMUP_ROUNDS,
            sampleRounds: BENCHMARK_ROUNDS,
            iterationMultiplier: 1,
            cleanupBoundary: "outside-timed-scenario-run"
          },
          blockedScenarios: BLOCKED_SCENARIOS,
          coldStartMetrics,
          nativeContainerConstructors: nativeContainerConstructorEvidence(),
          observableSink: observableSinkSnapshot(),
          coreObservableSink: coreObservableSinkSnapshot(),
          scenarios
        }
      };`}
    } catch (error) {
      if (resources.interleave) {
        resources.interleave.abortClose();
        resources.interleave = null;
      }
      try {
        cleanupSampleResources(resources);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "GodotTSX benchmark sample failed and cleanup also failed");
      }
      throw error;
    }
  }

  function cleanupSampleResources(resources) {
    const state = resources.state;
    executeCleanupSteps([
      function () { if (state) cleanupCommercialFrameMixed(state); },
      function () { if (state) cleanupCommercialSceneChurn(state); },
      function () {
        if (state && state.commercialChurnCallable &&
            typeof state.commercialChurnCallable.dispose === "function") {
          state.commercialChurnCallable.dispose();
          state.commercialChurnCallable = null;
        }
      },
      function () { if (state) cleanupCommercialDataPipeline(state); },
      function () {
        if (state) {
          state.signalCallback = null;
          state.varargSignalCallbacks = null;
        }
      },
      function () { if (state) cleanupArrayContainers(state); },
      function () { if (state) cleanupDictionaryContainers(state); },
      function () { if (state) cleanupPackedContainers(state); },
      function () {
        if (resources.propertyProbeNode && resources.propertyProbeInitialProcessMode !== null) {
          resources.propertyProbeNode.processMode = resources.propertyProbeInitialProcessMode;
        }
      },
      function () {
        if (resources.rootNode && resources.rootNodeInitialVisible !== null) {
          resources.rootNode.visible = resources.rootNodeInitialVisible;
        }
      },
      function () {
        if (resources.rootNode && resources.rootNodeInitialName !== null) {
          resources.rootNode.setName2(resources.rootNodeInitialName);
        }
      },
      function () {
        if (resources.cameraProbeNode && resources.cameraProbeInitialFov !== null) {
          resources.cameraProbeNode.fov = resources.cameraProbeInitialFov;
        }
      },
      function () {
        if (resources.cameraProbeAttached) {
          resources.rootNode.removeChild(resources.cameraProbeNode);
          resources.cameraProbeAttached = false;
        }
      },
      function () { if (resources.cameraProbeNode) resources.cameraProbeNode.free(); },
      function () {
        if (resources.methodProbeChildAttached) {
          resources.methodProbeNode.removeChild(resources.methodProbeChild);
          resources.methodProbeChildAttached = false;
        }
      },
      function () { if (resources.methodProbeChild) resources.methodProbeChild.free(); },
      function () { if (resources.methodProbeNode) resources.methodProbeNode.free(); },
      function () { if (resources.propertyProbeNode) resources.propertyProbeNode.free(); },
      function () {
        if (resources.rootAttached) {
          resources.ownerNode.removeChild(resources.rootNode);
          resources.rootAttached = false;
        }
      },
      function () { if (resources.rootNode) resources.rootNode.free(); }
    ], "GodotTSX benchmark sample");
  }

  function warmupScenariosInterleaved(state, scenarios) {
    const measurements = scenarios.map(function (scenario) {
      return {
        scenario,
        samplesNs: [],
        warmupResults: [],
        measuredResults: [],
        observableResult: null
      };
    });

    for (let warmup = 0; warmup < BENCHMARK_WARMUP_ROUNDS; warmup += 1) {
      forEachMeasurementInRotatingOrder(measurements, warmup, function (measurement) {
        if (state.interleave) state.interleave.waitToken(0x47, "warmup-step-go");
        runScenarioWarmup(state, measurement, warmup);
        if (state.interleave) state.interleave.sendStepDone(scenarios.indexOf(measurement.scenario));
      });
    }
    return measurements;
  }

  function measureScenariosInterleaved(state, measurements) {
    for (let round = 0; round < BENCHMARK_ROUNDS; round += 1) {
      forEachMeasurementInRotatingOrder(measurements, round, function (measurement) {
        if (state.interleave) state.interleave.waitToken(0x47, "measure-step-go");
        runScenarioMeasurementRound(state, measurement, round);
        if (state.interleave) state.interleave.sendStepDone(SCENARIOS.indexOf(measurement.scenario));
      });
    }
    return measurements.map(function (measurement) {
      return finalizeScenarioMeasurement(state, measurement);
    });
  }

  function forEachMeasurementInRotatingOrder(measurements, round, callback) {
    const count = measurements.length;
    for (let offset = 0; offset < count; offset += 1) {
      callback(measurements[(round + offset) % count]);
    }
  }

  function runScenarioWarmup(state, measurement, warmup) {
    const scenario = measurement.scenario;
    state.activeScenarioName = scenario.name;
    try {
      executeWithGuaranteedCleanup(function () {
        if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
        const warmupResult = requireObservableResult(
          scenario.run(state, scenario.iterations),
          scenario.name
        );
        foldObservableResult(warmupResult, DEFAULT_SCENARIO_NAMES.has(scenario.name));
        measurement.warmupResults.push(warmupResult);
      }, function () {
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
      executeWithGuaranteedCleanup(function () {
        if (typeof scenario.prepare === "function") scenario.prepare(state, scenario.iterations);
        const startedUsec = Number(Time.getTicksUsec());
        const roundResult = scenario.run(state, scenario.iterations);
        const elapsedUsec = Math.max(
          Number.EPSILON,
          Number(Time.getTicksUsec()) - startedUsec
        );
        const verifiedRoundResult = requireObservableResult(roundResult, scenario.name);
        measurement.measuredResults.push(verifiedRoundResult);
        foldObservableResult(roundResult, DEFAULT_SCENARIO_NAMES.has(scenario.name));
        if (measurement.observableResult === null) {
          measurement.observableResult = verifiedRoundResult;
        } else if (measurement.observableResult !== verifiedRoundResult) {
          throw new Error("Scenario produced an inconsistent observable result: " + scenario.name);
        }
        measurement.samplesNs.push((elapsedUsec * 1000) / scenario.iterations);
      }, function () {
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
    const sorted = samplesNs.slice().sort(function (a, b) { return a - b; });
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
      warmupResults: measurement.warmupResults,
      measuredResults: measurement.measuredResults,
      comparableWithGodotJS: scenario.comparableWithGodotJS !== false,
      comparabilityNote: scenario.comparabilityNote || "",
      samplesNs: samplesNs.slice()
    };
    if (scenario.commercialWorkload === true) {
      result.commercialWorkload = true;
      result.contractStaticConstantsVerified = true;
      result.workloadContractSha256 = CANONICAL_WORKLOAD_CONTRACT_SHA256;
    }
    if (scenario.name === "method_call") {
      result.methodChildCount = Number(state.methodProbeNode.getChildCount());
    } else if (scenario.name === "property_get_set") {
      result.finalProcessMode = Number(state.propertyProbeNode.processMode);
    } else if (scenario.name === "signal_callback") {
      result.signalCallbackInvocationCount = observableResult;
      result.nativeSignalConnectionCount = readGodotTSXSignalConnectionCount(state);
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
      foldCount: benchmarkObservableFoldCount
    };
  }

  function coreObservableSinkSnapshot() {
    return {
      type: "int32",
      algorithm: "imul-xor-signed-safe-integer-v2",
      value: benchmarkCoreObservableSink | 0,
      foldCount: benchmarkCoreObservableFoldCount
    };
  }

  function runObjectCreateFree(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const node = new Node3D();
      state.rootNode.addChild(node);
      state.rootNode.removeChild(node);
      node.free();
    }
    return iterations;
  }

  function runObjectReturnFirstMaterialization(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const duplicate = state.methodProbeNode.duplicate();
      if (!duplicate) throw new Error("object_return_first_materialization returned null");
      duplicate.free();
    }
    return iterations;
  }

  function runObjectIdentityCacheHit(state, iterations) {
    let hits = 0;
    for (let index = 0; index < iterations; index += 1) {
      if (state.methodProbeNode.getChild(0) === state.methodProbeChild) hits += 1;
    }
    return hits;
  }

  function runObjectExplicitFree(_state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const node = new Node3D();
      node.free();
    }
    return iterations;
  }

  function runNodeParentDestroy(_state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      const parent = new Node3D();
      const child = new Node3D();
      parent.addChild(child);
      parent.free();
    }
    return iterations;
  }

  function runMethodCall(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      sink += Number(state.methodProbeNode.getChildCount());
    }
    return sink;
  }

  function runPropertyGetSet(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      state.propertyProbeNode.processMode = (index & 1) === 0 ? 0 : 3;
      sink += Number(state.propertyProbeNode.processMode);
    }
    return sink;
  }

  function runVector3Write(state, iterations) {
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.position = new Vector3(index & 255, (index + 1) & 255, (index + 2) & 255);
    }
    return iterations;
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
    state.signalConnectedQueryCount += 1;
    if (!state.rootNode.isTreeExitedConnected(state.signalCallback)) {
      state.signalConnectAttemptCount += 1;
      state.rootNode.connectTreeExited(state.signalCallback);
      state.nativeSignalConnectionCreateCount += 1;
    }
    const before = state.signalCallbackInvocationCount;
    for (let index = 0; index < iterations; index += 1) {
      state.rootNode.emitSignal("tree_exited");
    }
    return state.signalCallbackInvocationCount - before;
  }

  function readGodotTSXSignalConnectionCount(state) {
    const connections = state.rootNode.getSignalConnectionList("tree_exited");
    try {
      return Number(connections.length);
    } finally {
      connections.dispose();
    }
  }

  function runArrayCreatePushGetMutate(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      const array = new GodotArray();
      array.push("GodotTSXBenchmarkMeta" + (index & 255));
      const value = String(array.get(0));
      array.set(0, value + "Mutated");
      sink += String(array.get(0)).length;
      state.arrayContainers.push(array);
    }
    return sink;
  }

  function cleanupArrayContainers(state) {
    for (const array of state.arrayContainers) array.dispose();
    state.arrayContainers.length = 0;
  }

  function runDictionaryCreateSetGetMutate(state, iterations) {
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      const dictionary = new GodotDictionary();
      dictionary.set("godottsx_benchmark_value", index & 255);
      const value = Number(dictionary.get("godottsx_benchmark_value"));
      dictionary.set("godottsx_benchmark_value", value + 1);
      sink += Number(dictionary.get("godottsx_benchmark_value"));
      dictionary.erase("godottsx_benchmark_value");
      state.dictionaryContainers.push(dictionary);
    }
    return sink;
  }

  function cleanupDictionaryContainers(state) {
    for (const dictionary of state.dictionaryContainers) {
      dictionary.clear();
      dictionary.dispose();
    }
    state.dictionaryContainers.length = 0;
  }

  function runPackedArrayCreateIndexReadWrite(state, iterations) {
    const descriptor = state.packedDescriptors.find(function (item) { return item.name === state.activeScenarioName; });
    if (!descriptor) throw new Error("Packed descriptor missing: " + state.activeScenarioName);
    let sink = 0;
    for (let index = 0; index < iterations; index += 1) {
      const packed = descriptor.create();
      packed.push(descriptor.value(index));
      packed.set(0, descriptor.mutate(packed.get(0)));
      sink += descriptor.score(packed.get(0));
      state.packedContainers.push(packed);
    }
    return sink;
  }

  function cleanupPackedContainers(state) {
    for (const packed of state.packedContainers) {
      packed.clear();
      packed.dispose();
    }
    state.packedContainers.length = 0;
  }

  ${createWorkloadFunctionsSource("godottsx")}

  function scorePackedColorObservable(value) {
    const redByte = Math.round(Number(value.r) * 255);
    const alphaBit = Math.round(Number(value.a) * 2);
    return redByte * 2 + alphaBit;
  }

  function createPackedDescriptors() {
    return [
      packedDescriptor("packed_byte_array_create_index_read_write", function () { return new PackedByteArray(); }, function (i) { return i & 255; }, function (value) { return (Number(value) + 1) & 255; }, Number),
      packedDescriptor("packed_int32_array_create_index_read_write", function () { return new PackedInt32Array(); }, function (i) { return i | 0; }, function (value) { return Number(value) + 1; }, Number),
      packedDescriptor("packed_int64_array_create_index_read_write", function () { return new PackedInt64Array(); }, function (i) { return BigInt(i); }, function (value) { return BigInt(value) + 1n; }, function (value) { return Number(BigInt(value) & 255n); }),
      packedDescriptor("packed_float32_array_create_index_read_write", function () { return new PackedFloat32Array(); }, function (i) { return i + 0.25; }, function (value) { return Number(value) + 0.5; }, Number),
      packedDescriptor("packed_float64_array_create_index_read_write", function () { return new PackedFloat64Array(); }, function (i) { return i + 0.25; }, function (value) { return Number(value) + 0.5; }, Number),
      packedDescriptor("packed_string_array_create_index_read_write", function () { return new PackedStringArray(); }, function (i) { return "packed" + i; }, function (value) { return String(value) + "x"; }, function (value) { return String(value).length; }),
      packedDescriptor("packed_vector2_array_create_index_read_write", function () { return new PackedVector2Array(); }, function (i) { return new Vector2(i, i + 1); }, function (value) { return new Vector2(value.x + 1, value.y + 1); }, function (value) { return Number(value.x); }),
      packedDescriptor("packed_vector3_array_create_index_read_write", function () { return new PackedVector3Array(); }, function (i) { return new Vector3(i, i + 1, i + 2); }, function (value) { return new Vector3(value.x + 1, value.y + 1, value.z + 1); }, function (value) { return Number(value.x); }),
      packedDescriptor("packed_vector4_array_create_index_read_write", function () { return new PackedVector4Array(); }, function (i) { return new Vector4(i, i + 1, i + 2, i + 3); }, function (value) { return new Vector4(value.x + 1, value.y + 1, value.z + 1, value.w + 1); }, function (value) { return Number(value.x); }),
      packedDescriptor("packed_color_array_create_index_read_write", function () { return new PackedColorArray(); }, function (i) { return new Color((i & 255) / 255, 0.25, 0.5, 1); }, function (value) { return new Color(value.r, value.g, value.b, 0.5); }, scorePackedColorObservable)
    ];
  }

  function packedDescriptor(name, create, value, mutate, score) {
    return { name, create, value, mutate, score };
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

  ${nonTiming ? runNonTimingRound.toString() + "\n  (" + installNonTimingDispatch.toString() + ")(root);" :
    shipping ? runNonTimingRound.toString() + `
  return function (owner, nonTiming) {
    const pending = createSample({object: owner, nonTiming: Boolean(nonTiming), untimedRounds: typeof nonTiming === "number" ? nonTiming : 0});
    return executeWithGuaranteedCleanup(
      () => nonTiming ? {scenarios: pending.results} : pending.sample,
      () => {
        if (pending.interleave && pending.readyForInterleaveCleanup) {
          pending.interleave.waitToken(0x43, "cleanup-go");
        }
        cleanupSampleResources(pending.resources);
        if (pending.interleave && pending.readyForInterleaveCleanup) {
          pending.interleave.finishAndClose();
        }
      }, "shipping workload");
  };` : "root.WindowsV8Benchmark = WindowsV8Benchmark;"}
})(globalThis);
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
    `output=${command.env.GODOTTSX_JS_SAMPLE_OUTPUT}`,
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
  shippingScenarioEntrySource: () => benchmarkEntrySource(false, true),
  nonTimingScenarioEntrySource: () => benchmarkEntrySource(true),
  GODOTTSX_RUNNER_SCENARIOS,
  GODOTTSX_COMMERCIAL_WORKLOAD_SCENARIOS,
  GODOTTSX_BLOCKED_SCENARIOS,
  DEFAULT_GODOTTSX_BENCHMARK_TIMEOUT_MS,
  WINDOWS_BENCHMARK_PROJECT_INPUT_BUDGET_BYTES,
  createGodotTSXBenchmarkProject,
  copyRequiredProjectFiles,
  createGodotTSXSampleFromRaw,
  resolveStagedRuntimeArtifactPath,
  resolveGodotTSXGodotExecutable,
  buildGodotTSXRunnerCommand,
  resolveTypedHostMode,
  executeWithGuaranteedCleanup,
  splitSignedSafeIntegerWords,
  foldObservableSinkValue,
  assertBenchmarkRuntimeArtifactReady,
  inspectWindowsBenchmarkProjectStaging,
  windowsBenchmarkRuntimeDescriptorSource,
  benchmarkValidationSource,
  benchmarkSchedulingGdscript,
  runGodotTSXBenchmark,
};
