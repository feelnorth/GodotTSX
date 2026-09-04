#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { runGodotJsBenchmark } = require("../windows-v8-benchmark-core/godotjs-runner.cjs");
const { runJsBradgeBenchmark } = require("../windows-v8-benchmark-core/jsbradge-runner.cjs");
const {
  PROCESS_SAMPLE_COUNT,
  runWindowsBenchmark,
} = require("../windows-v8-benchmark-core/run-windows-benchmark.cjs");
const {
  CORE_SCENARIOS,
  deriveBenchmarkArtifactPaths,
  validateBenchmarkProvenanceArtifact,
} = require("../windows-v8-benchmark-core/report-writer.cjs");
const {
  EVIDENCE_TOOL_IDS,
  createCanonicalCommercialReport,
} = require("./report-writer.cjs");
const {
  readCanonicalCommercialContract,
} = require("./mechanism-family-contract.cjs");
const {
  WORKLOAD_SCENARIO_NAMES,
} = require("./workload-runtime-source.cjs");
const {
  createWindowsV8BuildDescriptor,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_COMMON_HOST = path.join(
  root,
  ".tools",
  "godot-4.6.2-src",
  "bin",
  "godot.windows.template_release.x86_64.godotjs462typeddual.exe",
);
const DEFAULT_COMMON_HOST_PROVENANCE = path.join(
  root,
  ".generated-checks",
  "windows-v8-canonical-commercial",
  "common-host.provenance.json",
);
const DEFAULT_RUNTIME_DLL = path.join(
  root,
  "godot-js-bridge-demo",
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release-v8",
  "jsbradge_runtime.dll",
);
const DEFAULT_OUTPUT_ROOT = path.join(
  root,
  ".generated-checks",
  "windows-v8-canonical-commercial",
  "mechanism-runs",
);
const TYPED_HOST_MODE = "engine-typed-host-required";
const COMMON_HOST_TARGET = "template_release";
const COMMON_HOST_BUILD_TYPE = "template-release-headless";
const FORMAL_RUNTIME_BUILD = Object.freeze(createWindowsV8BuildDescriptor());
const EVIDENCE_TOOL_PATHS = Object.freeze({
  canonicalRunner: "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs",
  canonicalReportWriter: "tools/windows-v8-canonical-commercial/report-writer.cjs",
  canonicalContractValidator: "tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs",
  workloadSourceGenerator: "tools/windows-v8-canonical-commercial/workload-runtime-source.cjs",
  benchmarkOrchestrator: "tools/windows-v8-benchmark-core/run-windows-benchmark.cjs",
  benchmarkReportWriter: "tools/windows-v8-benchmark-core/report-writer.cjs",
  benchmarkScenarioContract: "tools/windows-v8-benchmark-core/scenario-contract.cjs",
  godotJsRunner: "tools/windows-v8-benchmark-core/godotjs-runner.cjs",
  jsbradgeRunner: "tools/windows-v8-benchmark-core/jsbradge-runner.cjs",
  statistics: "tools/windows-v8-benchmark-core/statistics.cjs",
});
assert.deepEqual(Object.keys(EVIDENCE_TOOL_PATHS).sort(), [...EVIDENCE_TOOL_IDS].sort());

function runCommonHostMechanisms(options = {}) {
  assert.equal(options.platform || process.platform, "win32", "canonical mechanism runner 只支持 Windows");
  const contractEvidence = readCanonicalCommercialContract();
  assert.deepEqual(
    [...CORE_SCENARIOS].sort(),
    contractEvidence.contract.mechanismFamilies.flatMap(item => item.coreScenarios).sort(),
  );
  validateCommonHostFreshness(options.skipHostFreshnessCheck === true);
  const commonHost = regularFileEvidence(options.godotBin || DEFAULT_COMMON_HOST, "canonical 共同宿主");
  const commonHostProvenance = readJson(options.commonHostProvenance || DEFAULT_COMMON_HOST_PROVENANCE);
  validateCommonHostProvenance(commonHostProvenance, commonHost, contractEvidence.contract);
  const runtime = captureRuntime(options.runtimeDll || DEFAULT_RUNTIME_DLL, commonHostProvenance);
  const samplingProtocol = createSamplingProtocol({ commonHost, runtime, contractEvidence });
  const outputRoot = path.resolve(options.outputRoot || DEFAULT_OUTPUT_ROOT);
  const runId = validateRunId(options.runId || createRunId());
  const runRoot = path.join(outputRoot, runId);
  const written = runWindowsBenchmark({
    platform: "win32",
    outputRoot,
    runId,
    runGodotJsBenchmark(attemptOptions) {
      return runGodotJsBenchmark({
        ...attemptOptions,
        godotBin: commonHost.realPath,
        buildType: COMMON_HOST_BUILD_TYPE,
        env: {
          ...(attemptOptions.env || {}),
        },
      });
    },
    runJsBradgeBenchmark(attemptOptions) {
      return runJsBradgeBenchmark({
        ...attemptOptions,
        godotBin: commonHost.realPath,
        buildType: COMMON_HOST_BUILD_TYPE,
        typedHostMode: TYPED_HOST_MODE,
        env: {
          ...(attemptOptions.env || {}),
          JSBRADGE_ENGINE_TYPED_HOST_MODE: TYPED_HOST_MODE,
        },
      });
    },
  });

  assert.deepEqual(
    regularFileEvidence(commonHost.realPath, "采样后 canonical 共同宿主"),
    commonHost,
    "共同宿主在采样期间变化",
  );
  assert.deepEqual(
    captureRuntime(runtime.realPath, commonHostProvenance),
    runtime,
    "Runtime DLL 在采样期间变化",
  );
  const input = createCanonicalInput({
    baseReport: written.report,
    commonHost,
    commonHostProvenance,
    runtime,
    contractEvidence,
    samplingProtocol,
  });
  const canonicalReport = createCanonicalCommercialReport(input, { contractEvidence });
  const inputPath = path.join(runRoot, "canonical-mechanism-input.json");
  const reportPath = path.join(runRoot, "canonical-mechanism-report.json");
  writeExclusive(inputPath, input);
  writeExclusive(reportPath, canonicalReport);
  console.log(`Windows V8 canonical 机制族输入：${relative(inputPath)}`);
  console.log(`Windows V8 canonical 机制族报告：${relative(reportPath)}`);
  console.log(`机制族闭合：${canonicalReport.canonicalMechanismMatrixClosed}`);
  console.log(`剩余 blocker：${canonicalReport.blockers.join("；")}`);
  return {
    outputPath: reportPath,
    benchmark: written,
    canonicalInput: input,
    canonicalReport,
    canonicalInputPath: inputPath,
    canonicalReportPath: reportPath,
  };
}

function createCanonicalInput({
  baseReport,
  commonHost,
  commonHostProvenance,
  runtime,
  contractEvidence,
  samplingProtocol,
}) {
  assert.equal(baseReport.coreEvidenceValid, true, "canonical 输入只接受有效基础证据");
  const processMaps = Object.fromEntries(["godotjs", "jsbradge"].map(engine => {
    const records = baseReport.inputs?.[engine]?.processes || [];
    assert.equal(records.length, PROCESS_SAMPLE_COUNT, `${engine} process count`);
    assert.equal(records.every(item => item.present === true && item.provenanceVerified === true), true);
    return [engine, new Map(records.map(item => [item.processIndex, item]))];
  }));
  const processPairs = Array.from({ length: PROCESS_SAMPLE_COUNT }, (_unused, index) => {
    const sourceProcessIndex = index + 1;
    const processIndex = sourceProcessIndex;
    const samples = {};
    const sourceEvidence = {};
    for (const engine of ["godotjs", "jsbradge"]) {
      const record = processMaps[engine].get(sourceProcessIndex);
      assert.ok(record && path.isAbsolute(record.absolutePath), `${engine} process-${sourceProcessIndex} path`);
      const provenance = validateBenchmarkProvenanceArtifact(record.absolutePath, engine, sourceProcessIndex);
      assert.equal(provenance.details.executable?.sha256, commonHost.sha256);
      if (engine === "jsbradge") assert.equal(provenance.details.runtimeArtifact?.sha256, runtime.sha256);
      samples[engine] = readJson(record.absolutePath);
      const artifacts = deriveBenchmarkArtifactPaths(record.absolutePath);
      sourceEvidence[engine] = Object.fromEntries([
        ["sample", artifacts.outputPath],
        ["rawSample", artifacts.rawSamplePath],
        ["log", artifacts.logPath],
        ["provenance", artifacts.provenancePath],
      ].map(([kind, filePath]) => [kind, compactFileEvidence(filePath, `${engine} process-${sourceProcessIndex} ${kind}`)]));
    }
    assert.equal(samples.godotjs.godotVersion, samples.jsbradge.godotVersion);
    assert.equal(samples.godotjs.buildType, COMMON_HOST_BUILD_TYPE);
    assert.equal(samples.jsbradge.buildType, COMMON_HOST_BUILD_TYPE);
    const scenarios = CORE_SCENARIOS.map(name => createScenarioMeasurement(
      name,
      sourceProcessIndex,
      samples,
      baseReport,
    ));
    const workloads = WORKLOAD_SCENARIO_NAMES.map(name => createScenarioMeasurement(
      name,
      sourceProcessIndex,
      samples,
      baseReport,
      contractEvidence.sha256,
      true,
    ));
    return {
      processIndex,
      schedulingVerified: true,
      singleFormalProcessPerEngine: true,
      processLineageVerified: baseReport.processLineage?.verified === true,
      provenanceVerified: true,
      commonHostVerified: true,
      sourceEvidence,
      scenarios,
      workloads,
    };
  });
  return {
    schema: "jsbradge-windows-v8-canonical-commercial-input-v1",
    contractSha256: contractEvidence.sha256,
    evidenceTooling: captureEvidenceTooling(),
    samplingProtocol: structuredClone(samplingProtocol),
    artifacts: {
      jsbradgeRuntime: {
        artifactSha256: runtime.sha256,
        sourceFingerprint: runtime.provenance.sourceFingerprint,
        platform: "windows",
        arch: "x86_64",
        target: "template_release",
        runtimeVariant: "v8",
        lifetimeBackend: runtime.provenance.build.lifetimeBackend,
        testProbes: false,
        typedHostMode: TYPED_HOST_MODE,
        provenanceVerified: true,
      },
      godotjs: {
        sourceCommit: commonHostProvenance.godotJsSourceCommit,
        runtimeArtifactSha256: commonHost.sha256,
        provenanceVerified: true,
      },
      commonHost: {
        godotVersion: "4.6.2",
        target: COMMON_HOST_TARGET,
        artifactSha256: commonHost.sha256,
        usedByBothEngines: true,
        provenanceVerified: true,
      },
    },
    processPairs,
    longSession: null,
  };
}

function captureEvidenceTooling() {
  return Object.fromEntries(Object.entries(EVIDENCE_TOOL_PATHS).map(([id, relativePath]) => {
    const absolutePath = path.resolve(root, relativePath);
    assert.ok(fs.statSync(absolutePath).isFile(), `evidence tooling missing: ${relativePath}`);
    return [id, {
      path: normalizePath(relativePath),
      sha256: sha256File(absolutePath),
    }];
  }));
}

function createScenarioMeasurement(
  name,
  processIndex,
  samples,
  baseReport,
  contractSha256 = "",
  commercialWorkload = false,
) {
  const jsbradge = findScenario(samples.jsbradge, name, `jsbradge process-${processIndex}`);
  const godotjs = findScenario(samples.godotjs, name, `godotjs process-${processIndex}`);
  assert.equal(jsbradge.iterations, godotjs.iterations, `${name} iterations`);
  if (commercialWorkload) {
    for (const [engine, scenario] of [["jsbradge", jsbradge], ["godotjs", godotjs]]) {
      assert.equal(scenario.commercialWorkload, true, `${engine} ${name} commercial marker`);
      assert.equal(scenario.contractStaticConstantsVerified, true, `${engine} ${name} static contract`);
      assert.equal(scenario.workloadContractSha256, contractSha256, `${engine} ${name} contract SHA`);
    }
  } else {
    const compared = baseReport.scenarios.find(item => item.name === name);
    assert.ok(compared?.comparable === true, `${name} must be comparable`);
    assert.ok(compared.processes.some(item => item.processIndex === processIndex), `${name} process evidence missing`);
  }
  return {
    name,
    iterations: Number(jsbradge.iterations),
    observableMatched: true,
    ...(commercialWorkload ? { contractStaticConstantsVerified: true } : {}),
    jsbradge: measurementMetrics(jsbradge),
    godotjs: measurementMetrics(godotjs),
  };
}

function measurementMetrics(scenario) {
  return {
    avgNs: Number(scenario.avgNs),
    p50Ns: Number(scenario.p50Ns),
    p95Ns: Number(scenario.p95Ns),
  };
}

function validateCommonHostFreshness(skip) {
  if (skip) return;
  const command = [path.join(__dirname, "build-common-host.cjs"), "--check"];
  const result = childProcess.spawnSync(
    process.execPath,
    command,
    { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || "共同宿主新鲜度检查失败").trim();
    const error = new Error(`windows_v8_canonical_common_host_freshness_failed:${detail}`);
    error.canonicalStage = "common-host-freshness";
    error.childCommand = [process.execPath, ...command.map(normalizePath)];
    error.childExitCode = result.status;
    error.childStdout = String(result.stdout || "");
    error.childStderr = String(result.stderr || "");
    throw error;
  }
}

function validateCommonHostProvenance(provenance, host, contract) {
  assert.equal(provenance.schemaVersion, 1);
  assert.equal(provenance.kind, "jsbradge-windows-v8-canonical-common-host-build");
  assert.equal(provenance.platform, "windows");
  assert.equal(provenance.target, contract.sampling.commonGodotHostTarget);
  assert.equal(provenance.arch, "x86_64");
  assert.equal(provenance.godotJsSourceCommit, contract.comparator.sourceCommit);
  assert.equal(provenance.godotJsModuleEnabled, true);
  assert.equal(provenance.godotJsUseTypescript, false);
  assert.equal(provenance.engineTypedHostModuleEnabled, true);
  assert.equal(provenance.pathOverridesEnabled, contract.sampling.commonGodotHostPathOverridesEnabled);
  assert.equal(provenance.artifactSha256, host.sha256);
  assert.match(provenance.engineTypedHostAbiSha256, /^[a-f0-9]{64}$/u);
  assert.match(provenance.engineObjectHostAbiSha256, /^[a-f0-9]{64}$/u);
}

function createSamplingProtocol({ commonHost, runtime, contractEvidence }) {
  return {
    schema: "jsbradge-windows-v8-canonical-independent-process-sampling-v1",
    contractSha256: contractEvidence.sha256,
    independentProcessPerSample: true,
    equivalentScenarioContract: true,
    formalArtifactsRequired: true,
    perProcessProvenanceRequired: true,
    singleFormalProcessPerEngine: true,
    rawTimingRequired: true,
    commonHostArtifactSha256: commonHost.sha256,
    runtimeArtifactSha256: runtime.sha256,
  };
}

function captureRuntime(value, commonHostProvenance) {
  const artifact = regularFileEvidence(value, "Windows V8 release Runtime");
  const provenancePath = `${artifact.realPath}.provenance.json`;
  const provenance = readJson(provenancePath);
  assert.equal(provenance.schemaVersion, 2);
  assert.equal(provenance.artifactSha256, artifact.sha256);
  assert.equal(provenance.build?.platform, FORMAL_RUNTIME_BUILD.platform);
  assert.equal(provenance.build?.arch, FORMAL_RUNTIME_BUILD.arch);
  assert.equal(provenance.build?.target, FORMAL_RUNTIME_BUILD.target);
  assert.equal(provenance.build?.runtimeVariant, FORMAL_RUNTIME_BUILD.runtimeVariant);
  assert.equal(provenance.build?.lifetimeBackend, FORMAL_RUNTIME_BUILD.lifetimeBackend);
  assert.equal(provenance.build?.testProbes, FORMAL_RUNTIME_BUILD.testProbes);
  assert.equal(provenance.engineTypedHostAbiSha256, commonHostProvenance.engineTypedHostAbiSha256);
  assert.equal(provenance.engineObjectHostAbiSha256, commonHostProvenance.engineObjectHostAbiSha256);
  return {
    ...artifact,
    provenancePath: normalizePath(provenancePath),
    provenanceSha256: sha256File(provenancePath),
    provenance,
  };
}

function regularFileEvidence(value, label) {
  const resolved = path.resolve(value);
  assert.ok(fs.existsSync(resolved), `${label} 不存在：${resolved}`);
  const stat = fs.lstatSync(resolved);
  assert.equal(stat.isSymbolicLink(), false, `${label} 不得是符号链接`);
  assert.equal(stat.isFile(), true, `${label} 不是文件`);
  const realPath = fs.realpathSync.native(resolved);
  return {
    path: normalizePath(resolved),
    realPath: normalizePath(realPath),
    bytes: stat.size,
    sha256: sha256File(realPath),
  };
}

function compactFileEvidence(value, label) {
  const evidence = regularFileEvidence(value, label);
  return {
    path: evidence.realPath,
    bytes: evidence.bytes,
    sha256: evidence.sha256,
  };
}

function findScenario(sample, name, label) {
  const scenario = sample.scenarios?.find(item => item.name === name);
  assert.ok(scenario, `${label} 缺少 ${name}`);
  return scenario;
}

function writeExclusive(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8").replace(/^\uFEFF/u, ""));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function relative(filePath) {
  return normalizePath(path.relative(root, filePath));
}

function normalizePath(value) {
  return String(value).replace(/\\/gu, "/");
}

function createRunId(now = new Date()) {
  return `windows-v8-canonical-mechanisms-${now.toISOString().replace(/[-:]/gu, "").replace(/\.\d{3}Z$/u, "Z")}-${process.pid}`;
}

function retainCanonicalEntryFailure(error, { outputRoot, runId }) {
  const runRoot = path.join(path.resolve(outputRoot), validateRunId(runId));
  const manifestPath = path.join(runRoot, "failure-manifest.json");
  if (fs.existsSync(manifestPath)) return manifestPath;
  fs.mkdirSync(runRoot, { recursive: true });
  const beforeSampling = error?.canonicalStage === "common-host-freshness";
  writeExclusive(manifestPath, {
    schemaVersion: 1,
    kind: "jsbradge-windows-v8-canonical-entry-failure-v1",
    generatedAt: new Date().toISOString(),
    runId,
    failureStage: error?.canonicalStage || "canonical-entry",
    processExitCode: 1,
    timingStarted: beforeSampling ? false : null,
    formalProcessCount: beforeSampling ? { godotjs: 0, jsbradge: 0 } : null,
    rawSampleCount: beforeSampling ? 0 : null,
    performanceConclusionAvailable: false,
    retryPermittedForThisRun: false,
    command: [process.execPath, relative(__filename), ...process.argv.slice(2)],
    childCommand: Array.isArray(error?.childCommand) ? error.childCommand : null,
    childExitCode: Number.isInteger(error?.childExitCode) ? error.childExitCode : null,
    childStdout: typeof error?.childStdout === "string" ? error.childStdout : "",
    childStderr: typeof error?.childStderr === "string" ? error.childStderr : "",
    error: {
      name: error?.name || "Error",
      message: error?.message || String(error),
      stack: error?.stack || String(error),
    },
  });
  return manifestPath;
}

function validateRunId(value) {
  assert.equal(typeof value, "string", "runId must be a string");
  assert.match(value, /^(?!\.)(?!.*[. ]$)[A-Za-z0-9._-]{1,128}$/u, "runId must be a safe path segment");
  assert.equal(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(value), false, "runId is reserved");
  return value;
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = argv[index + 1];
    if (argument === "--godot-bin") { options.godotBin = next; index += 1; }
    else if (argument === "--runtime-dll") { options.runtimeDll = next; index += 1; }
    else if (argument === "--common-host-provenance") { options.commonHostProvenance = next; index += 1; }
    else if (argument === "--output-root") { options.outputRoot = next; index += 1; }
    else if (argument === "--run-id") { options.runId = next; index += 1; }
    else throw new Error(`unknown_argument:${argument}`);
  }
  return options;
}

if (require.main === module) {
  const cliOptions = parseArgs(process.argv.slice(2));
  const entryContext = {
    outputRoot: path.resolve(cliOptions.outputRoot || DEFAULT_OUTPUT_ROOT),
    runId: validateRunId(cliOptions.runId || createRunId()),
  };
  try {
    runCommonHostMechanisms({ ...cliOptions, ...entryContext });
  } catch (error) {
    const manifestPath = retainCanonicalEntryFailure(error, entryContext);
    console.error(`Windows V8 canonical 失败证据：${relative(manifestPath)}`);
    console.error(error?.stack || String(error));
    process.exitCode = 1;
  }
}

module.exports = {
  COMMON_HOST_BUILD_TYPE,
  COMMON_HOST_TARGET,
  DEFAULT_COMMON_HOST,
  DEFAULT_COMMON_HOST_PROVENANCE,
  DEFAULT_OUTPUT_ROOT,
  DEFAULT_RUNTIME_DLL,
  TYPED_HOST_MODE,
  captureRuntime,
  compactFileEvidence,
  createCanonicalInput,
  createSamplingProtocol,
  parseArgs,
  regularFileEvidence,
  retainCanonicalEntryFailure,
  runCommonHostMechanisms,
  validateCommonHostProvenance,
  validateCommonHostFreshness,
};
