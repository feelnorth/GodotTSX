#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { runStartupPreflight } = require("./startup-preflight.cjs");
const { runGodotJsBenchmark } = require("../windows-v8-benchmark-core/godotjs-runner.cjs");
const { runJsBradgeBenchmark } = require("../windows-v8-benchmark-core/jsbradge-runner.cjs");
const {
  PROCESS_SAMPLE_COUNT,
  createBenchmarkRunPlan,
  runWindowsBenchmark,
} = require("../windows-v8-benchmark-core/run-windows-benchmark.cjs");
const {
  CORE_SCENARIOS,
  deriveBenchmarkArtifactPaths,
  validateBenchmarkProvenanceArtifact,
  serializeBenchmarkFailure,
} = require("../windows-v8-benchmark-core/report-writer.cjs");
const {
  EVIDENCE_TOOL_IDS,
  createCanonicalCommercialReport,
  normalizeV8VersionTag,
} = require("./report-writer.cjs");
const {
  readCanonicalCommercialContract,
  readCanonicalContractForMode,
  PUBLIC_TYPED_HOST_MODE,
} = require("./mechanism-family-contract.cjs");
const {
  WORKLOAD_SCENARIO_NAMES,
} = require("./workload-runtime-source.cjs");
const {
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_COMMON_HOST = path.join(
  root,
  ".tools",
  "godot-4.6.2-src",
  "bin",
  "godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe",
);
const DEFAULT_COMMON_HOST_PROVENANCE = path.join(
  root,
  ".generated-checks",
  "windows-v8-canonical-commercial",
  "common-host-shared-v8.provenance.json",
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
  const contractEvidence = readCanonicalContractForMode(options.typedHostMode);
  const typedHostMode = contractEvidence.contract.runtime.typedHostMode;
  assert.deepEqual(
    [...CORE_SCENARIOS].sort(),
    contractEvidence.contract.mechanismFamilies.flatMap(item => item.coreScenarios).sort(),
  );
  const admission = inspectCanonicalAdmission(options);
  const { commonHost, commonHostProvenance, runtime, bindingProfile, directEngineCalls, buildVersions } = admission;
  assertComparisonBuildQualified(admission);
  const samplingProtocol = createSamplingProtocol({ commonHost, runtime, contractEvidence });
  const outputRoot = path.resolve(options.outputRoot || DEFAULT_OUTPUT_ROOT);
  const runId = validateRunId(options.runId || createRunId());
  const runRoot = path.join(outputRoot, runId);
  const startupPreflight = runStartupPreflight({ godotBin: commonHost.realPath,
    expectedHostSha256: commonHost.sha256, bindingProfile, runtimeSha256: runtime.sha256,
    plan: createBenchmarkRunPlan({ outputRoot, runId }) });
  const written = runWindowsBenchmark({
    platform: "win32",
    outputRoot,
    runId,
    runGodotJsBenchmark(attemptOptions) {
      const result = runGodotJsBenchmark({
        ...attemptOptions,
        godotBin: commonHost.realPath,
        buildType: COMMON_HOST_BUILD_TYPE,
        env: {
          ...(attemptOptions.env || {}),
        },
      });
      assertObservedV8Version(result.sample.jsEngineVersion, buildVersions.godotjs.version, "godotjs");
      return result;
    },
    runJsBradgeBenchmark(attemptOptions) {
      const result = runJsBradgeBenchmark({
        ...attemptOptions,
        godotBin: commonHost.realPath,
        buildType: COMMON_HOST_BUILD_TYPE,
        typedHostMode,
        runtimeArtifactPath: runtime.realPath,
        expectedRuntimeArtifactSha256: runtime.sha256,
        expectedTestProbes: false,
        bindingProfile,
        directEngineCalls,
        env: {
          ...(attemptOptions.env || {}),
          JSBRADGE_ENGINE_TYPED_HOST_MODE: typedHostMode,
        },
      });
      assertObservedV8Version(result.sample.jsEngineVersion, buildVersions.jsbradge.version, "jsbradge");
      return result;
    },
  });

  assert.deepEqual(
    regularFileEvidence(commonHost.realPath, "采样后 canonical 共同宿主"),
    commonHost,
    "共同宿主在采样期间变化",
  );
  assert.deepEqual(
    captureRuntime(runtime.realPath, commonHostProvenance, bindingProfile, directEngineCalls, typedHostMode),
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
    buildVersions,
  });
  input.startupPreflight = startupPreflight;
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
  buildVersions,
}) {
  const profiled = Object.hasOwn(runtime.provenance.build, "bindingProfile");
  if (profiled) assert.ok(buildVersions, "Profiled canonical input requires recorded V8 build versions");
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
      if (engine === "jsbradge") {
        assert.equal(samples[engine].runtimeMetrics?.engineTypedHostMode, contractEvidence.contract.runtime.typedHostMode,
          "Sample deployment mode differs from the selected contract");
      }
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
      contractEvidence.workloadContractSha256,
      true,
    ));
    return {
      processIndex,
      schedulingVerified: true,
      singleFormalProcessPerEngine: true,
      processLineageVerified: baseReport.processLineage?.verified === true,
      provenanceVerified: true,
      commonHostVerified: true,
      ...(profiled ? { bindingProfile: runtime.provenance.build.bindingProfile, runtimeArtifactSha256: runtime.sha256,
        jsEngineVersions: { godotjs: samples.godotjs.jsEngineVersion, jsbradge: samples.jsbradge.jsEngineVersion } } : {}),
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
        ...(profiled ? { bindingProfile: runtime.provenance.build.bindingProfile, v8BuildVersion: buildVersions.jsbradge.version,
          v8VersionHeaderSha256: buildVersions.jsbradge.sha256 } : {}),
        typedHostMode: contractEvidence.contract.runtime.typedHostMode,
        provenanceVerified: true,
      },
      godotjs: {
        sourceCommit: commonHostProvenance.godotJsSourceCommit,
        ...(profiled ? { v8BuildVersion: buildVersions.godotjs.version, v8VersionHeaderSha256: buildVersions.godotjs.sha256 } : {}),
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

function validateCommonHostFreshness(skip, provenance) {
  if (skip) return;
  const selected = provenance || readJson(DEFAULT_COMMON_HOST_PROVENANCE);
  const dependencyKind = selected.v8Dependency?.kind;
  assert.ok(dependencyKind === undefined || dependencyKind === "shared-jsbradge-v8", "Unrecognized common host dependency kind");
  const shared = dependencyKind === "shared-jsbradge-v8";
  const command = [path.join(__dirname, shared ? "build-common-host-shared-v8.cjs" : "build-common-host.cjs"), "--check"];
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
  const sealedPath = path.join(root, ".generated-checks/windows-v8-canonical-commercial",
    shared ? "common-host-shared-v8.provenance.json" : "common-host.provenance.json");
  assert.deepEqual(selected, readJson(sealedPath), "selected provenance differs from checked host");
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
    ...(Object.hasOwn(runtime.provenance.build, "bindingProfile") ? {
      bindingProfile: runtime.provenance.build.bindingProfile,
      sameV8VersionRequired: true,
    } : {}),
  };
}

function captureRuntime(value, commonHostProvenance, bindingProfile = "compact", directEngineCalls = false, typedHostMode = TYPED_HOST_MODE) {
  const contract = readCanonicalContractForMode(typedHostMode).contract;
  assert.ok(typedHostMode !== PUBLIC_TYPED_HOST_MODE || !directEngineCalls, "Public GDExtension cannot claim direct engine calls");
  const expectedBuild = { ...createWindowsV8BuildDescriptor({ bindingProfile, directEngineCalls }),
    lifetimeBackend: contract.runtime.lifetimeBackend };
  const artifact = regularFileEvidence(value, "Windows V8 release Runtime");
  const provenancePath = `${artifact.realPath}.provenance.json`;
  const provenance = readJson(provenancePath);
  assert.equal(provenance.schemaVersion, 2);
  assert.equal(provenance.artifactSha256, artifact.sha256);
  assert.equal(provenance.build?.platform, FORMAL_RUNTIME_BUILD.platform);
  assert.equal(provenance.build?.arch, FORMAL_RUNTIME_BUILD.arch);
  assert.equal(provenance.build?.target, FORMAL_RUNTIME_BUILD.target);
  assert.equal(provenance.build?.runtimeVariant, FORMAL_RUNTIME_BUILD.runtimeVariant);
  assert.equal(provenance.build?.lifetimeBackend, expectedBuild.lifetimeBackend);
  assert.equal(provenance.build?.testProbes, FORMAL_RUNTIME_BUILD.testProbes);
  assert.equal(provenance.build?.bindingProfile, expectedBuild.bindingProfile, "canonical Runtime binding profile mismatch");
  assert.equal(provenance.engineTypedHostAbiSha256, commonHostProvenance.engineTypedHostAbiSha256);
  assert.equal(provenance.engineObjectHostAbiSha256, commonHostProvenance.engineObjectHostAbiSha256);
  assertNativeRuntimeArtifactFresh({ root, artifactPath: artifact.realPath,
    artifactLabel: `windows-release-v8-${bindingProfile}${directEngineCalls ? "-direct" : ""}`, requireProvenance: true, expectedBuild,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
  return {
    ...artifact,
    provenancePath: normalizePath(provenancePath),
    provenanceSha256: sha256File(provenancePath),
    provenance,
  };
}

// Read-only prerequisite inspection. It never calls a benchmark runner.
function inspectCanonicalAdmission(options = {}) {
  try {
    const contractEvidence = readCanonicalContractForMode(options.typedHostMode);
    const typedHostMode = contractEvidence.contract.runtime.typedHostMode;
    const bindingProfile = Object.hasOwn(options, "bindingProfile") ? options.bindingProfile : "compact";
    const directEngineCalls = options.directEngineCalls === true;
    assert.ok(typedHostMode !== PUBLIC_TYPED_HOST_MODE || !directEngineCalls, "Public GDExtension cannot claim direct engine calls");
    createWindowsV8BuildDescriptor({ bindingProfile, directEngineCalls });
    const stageCommand = [path.join(root, "tools/engine-typed-host-build/validate-windows-stage.cjs"),
      `--binding-profile=${bindingProfile}`,
      ...(typedHostMode === PUBLIC_TYPED_HOST_MODE ? ["--runtime-only"] : []),
      ...(directEngineCalls ? ["--direct-engine-calls"] : [])];
    const stage = childProcess.spawnSync(process.execPath, stageCommand,
      { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (stage.error) throw stage.error;
    if (stage.status !== 0) {
      const error = new Error(`windows_v8_selected_artifacts_invalid:${stage.stderr || stage.stdout}`);
      error.childCommand = [process.execPath, ...stageCommand];
      error.childExitCode = stage.status;
      error.childStdout = String(stage.stdout || "");
      error.childStderr = String(stage.stderr || "");
      throw error;
    }
    const commonHostProvenance = readJson(options.commonHostProvenance || DEFAULT_COMMON_HOST_PROVENANCE);
    validateCommonHostFreshness(options.skipHostFreshnessCheck === true, commonHostProvenance);
    const commonHost = regularFileEvidence(options.godotBin || DEFAULT_COMMON_HOST, "canonical 共同宿主");
    validateCommonHostProvenance(commonHostProvenance, commonHost, contractEvidence.contract);
    const selected = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, directEngineCalls });
    const runtime = captureRuntime(options.runtimeDll || selected.artifactPath, commonHostProvenance, bindingProfile, directEngineCalls, typedHostMode);
    const probe = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: true, directEngineCalls });
    const probeProvenance = readJson(`${probe.artifactPath}.provenance.json`);
    assert.equal(runtime.provenance.sourceFingerprint, probeProvenance.sourceFingerprint,
      "Selected release override and selected probes must have the same source fingerprint");
    const buildVersions = captureV8BuildVersions(runtime.provenance, commonHostProvenance);
    const sameV8BuildVersion = buildVersions.jsbradge.version === buildVersions.godotjs.version;
    return { bindingProfile, directEngineCalls, typedHostMode, commonHost, commonHostProvenance, runtime, buildVersions,
      sameV8BuildVersion, artifactsValid: true,
      preSamplingVersionQualified: sameV8BuildVersion,
      runtimeVersionsVerified: false,
      blockers: sameV8BuildVersion ? [] : ["comparison:v8-build-version-mismatch"] };
  } catch (error) {
    if (!error.canonicalStage) error.canonicalStage = "canonical-admission";
    throw error;
  }
}

function captureV8BuildVersions(runtimeProvenance, commonHostProvenance) {
  const runtimeHeaders = (runtimeProvenance.buildInputs || []).filter(item => /(?:^|\/)v8-version\.h$/.test(item.path));
  const hostHeaders = (commonHostProvenance.inputs || []).filter(item => item.path === "godotjs-module/v8/include/v8-version.h");
  assert.equal(runtimeHeaders.length, 1, "Runtime provenance must identify exactly one V8 version header");
  assert.equal(hostHeaders.length, 1, "Common host provenance must identify exactly one GodotJS V8 version header");
  const hostModule = commonHostProvenance.godotJsModule?.realPath;
  assert.equal(typeof hostModule, "string", "Common host module path missing");
  return {
    jsbradge: captureRecordedV8Header(runtimeHeaders[0], runtimeHeaders[0].path),
    godotjs: captureRecordedV8Header(hostHeaders[0], path.join(hostModule, "v8/include/v8-version.h")),
  };
}

function captureRecordedV8Header(record, relativePath) {
  assert.equal(path.isAbsolute(relativePath), false, "Version header path must be repository-relative");
  const absolute = path.resolve(root, relativePath);
  const relativeToRoot = path.relative(root, absolute);
  assert.ok(relativeToRoot && !relativeToRoot.startsWith("..") && !path.isAbsolute(relativeToRoot), "Version header escaped repository");
  const evidence = regularFileEvidence(absolute, "recorded V8 version header");
  const physicalRelative = path.relative(fs.realpathSync.native(root), evidence.realPath);
  assert.ok(physicalRelative && !physicalRelative.startsWith("..") && !path.isAbsolute(physicalRelative), "Version header realpath escaped repository");
  assert.equal(evidence.sha256, record.sha256, "Recorded V8 header SHA does not match current header");
  if (record.bytes !== undefined) assert.equal(evidence.bytes, record.bytes, "Recorded V8 header size mismatch");
  return { version: parseV8VersionHeader(fs.readFileSync(evidence.realPath, "utf8")),
    path: relative(evidence.realPath), sha256: evidence.sha256 };
}

function parseV8VersionHeader(source) {
  return ["V8_MAJOR_VERSION", "V8_MINOR_VERSION", "V8_BUILD_NUMBER", "V8_PATCH_LEVEL"].map(name => {
    const matches = [...String(source).matchAll(new RegExp(`^\\s*#define\\s+${name}\\s+(\\d+)\\s*$`, "gm"))];
    assert.equal(matches.length, 1, `V8 version header missing or ambiguous: ${name}`);
    return String(Number(matches[0][1]));
  }).join(".");
}

function assertComparisonBuildQualified(admission) {
  if (admission.sameV8BuildVersion === true) return;
  const error = new Error(`windows_v8_comparison_not_qualified:jsbradge=${admission.buildVersions.jsbradge.version};godotjs=${admission.buildVersions.godotjs.version}`);
  error.canonicalStage = "comparison-qualification";
  throw error;
}

function assertObservedV8Version(tag, expected, engine) {
  assert.equal(normalizeV8VersionTag(tag), expected, `${engine} actual V8 version differs from admitted build inputs`);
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
  const beforeSampling = ["common-host-freshness", "canonical-admission", "comparison-qualification", "startup-preflight"].includes(error?.canonicalStage);
  const errorDetails = serializeBenchmarkFailure(error);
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
    startupPreflight: error?.startupPreflight || null,
    command: [process.execPath, relative(__filename), ...process.argv.slice(2)],
    childCommand: Array.isArray(error?.childCommand) ? error.childCommand : null,
    childExitCode: Number.isInteger(error?.childExitCode) ? error.childExitCode : null,
    childStdout: typeof error?.childStdout === "string" ? error.childStdout : "",
    childStderr: typeof error?.childStderr === "string" ? error.childStderr : "",
    error: errorDetails,
    reportFailureDiagnostics: errorDetails.reportFailureDiagnostics || null,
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
  const seen = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = argv[index + 1];
    const key = argument.split("=")[0];
    assert.equal(seen.has(key), false, `duplicate_argument:${key}`);
    seen.add(key);
    if (argument.startsWith("--binding-profile=")) {
      options.bindingProfile = argument.slice("--binding-profile=".length);
      createWindowsV8BuildDescriptor({ bindingProfile: options.bindingProfile });
      continue;
    }
    if (argument.startsWith("--typed-host-mode=")) {
      options.typedHostMode = argument.slice("--typed-host-mode=".length);
      readCanonicalContractForMode(options.typedHostMode);
      continue;
    }
    if (argument === "--direct-engine-calls") {
      options.directEngineCalls = true;
      continue;
    }
    if (["--godot-bin", "--runtime-dll", "--common-host-provenance", "--output-root", "--run-id"].includes(argument)) {
      assert.ok(typeof next === "string" && next.length > 0 && !next.startsWith("--"), `missing_argument_value:${argument}`);
    }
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
  inspectCanonicalAdmission,
  captureV8BuildVersions,
  parseV8VersionHeader,
  assertComparisonBuildQualified,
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
