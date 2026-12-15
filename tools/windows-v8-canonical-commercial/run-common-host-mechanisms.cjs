#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { runStartupPreflight } = require("./startup-preflight.cjs");
const { runGodotJsBenchmark } = require("../windows-v8-benchmark-core/godotjs-runner.cjs");
const { runGodotTSXBenchmark } = require("../windows-v8-benchmark-core/godottsx-runner.cjs");
const {
  PROCESS_SAMPLE_COUNT,
  createBenchmarkRunPlan,
  runWindowsBenchmark,
} = require("../windows-v8-benchmark-core/run-windows-benchmark.cjs");
const {
  evaluateE1InterleavedControl,
  runInterleavedE1GroupSync,
  stageNonGodotHostExecutable,
  verifyHostExecutableUnchanged,
} = require("../windows-v8-benchmark-core/interleaved-e1-group-runner.cjs");
const {
  CORE_SCENARIOS,
  collectWorktreeEvidence,
  compareBenchmarkWorktreeSnapshots,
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
const { artifactPath: DEFAULT_COMMON_HOST, provenancePath: DEFAULT_COMMON_HOST_PROVENANCE } =
  require("./build-common-host-shared-v8.cjs");
const DEFAULT_RUNTIME_DLL = path.join(
  root,
  "godot-js-bridge-demo",
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release-v8",
  "godottsx_runtime.dll",
);
const DEFAULT_OUTPUT_ROOT = path.join(
  root,
  ".generated-checks",
  "windows-v8-canonical-commercial",
  "mechanism-runs",
);
const TYPED_HOST_MODE = PUBLIC_TYPED_HOST_MODE;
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
  godottsxRunner: "tools/windows-v8-benchmark-core/godottsx-runner.cjs",
  statistics: "tools/windows-v8-benchmark-core/statistics.cjs",
});
assert.deepEqual(Object.keys(EVIDENCE_TOOL_PATHS).sort(), [...EVIDENCE_TOOL_IDS].sort());

function runCommonHostMechanisms(options = {}) {
  assert.equal(options.platform || process.platform, "win32", "canonical mechanism runner 只支持 Windows");
  const contractEvidence = readCanonicalContractForMode(options.typedHostMode ?? TYPED_HOST_MODE);
  const typedHostMode = contractEvidence.contract.runtime.typedHostMode;
  assert.deepEqual(
    [...CORE_SCENARIOS].sort(),
    contractEvidence.contract.mechanismFamilies.flatMap(item => item.coreScenarios).sort(),
  );
  const admission = inspectCanonicalAdmission(options);
  const { commonHost, commonHostProvenance, runtime, bindingProfile, directEngineCalls, buildVersions } = admission;
  assertComparisonBuildQualified(admission);
  if (options.pilot === true) {
    return runCommonHostInterleavedPilot(options, admission);
  }
  const samplingProtocol = createSamplingProtocol({ commonHost, runtime, contractEvidence });
  const outputRoot = path.resolve(options.outputRoot || DEFAULT_OUTPUT_ROOT);
  const runId = validateRunId(options.runId || createRunId());
  const runRoot = path.join(outputRoot, runId);
  const startupPreflight = runStartupPreflight({ godotBin: commonHost.realPath,
    expectedHostSha256: commonHost.sha256, bindingProfile, runtimeSha256: runtime.sha256,
    plan: createBenchmarkRunPlan({ outputRoot, runId }) });
  const preRunWorktree = collectWorktreeEvidence(root);
  const written = runWindowsBenchmark({
    platform: "win32",
    outputRoot,
    runId,
    interleavedGroupOptions: {
      enabled: true,
      commonHostPath: commonHost.realPath,
      expectedHostSha256: commonHost.sha256,
      buildType: COMMON_HOST_BUILD_TYPE,
      typedHostMode,
      runtimeArtifactPath: runtime.realPath,
      expectedRuntimeArtifactSha256: runtime.sha256,
      bindingProfile,
      directEngineCalls,
      onArmSample(engine, sample) {
        assertObservedV8Version(sample.jsEngineVersion, buildVersions[engine].version, engine);
      },
    },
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
    runGodotTSXBenchmark(attemptOptions) {
      const result = runGodotTSXBenchmark({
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
          GODOTTSX_ENGINE_TYPED_HOST_MODE: typedHostMode,
        },
      });
      assertObservedV8Version(result.sample.jsEngineVersion, buildVersions.godottsx.version, "godottsx");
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
  const postRunWorktree = collectWorktreeEvidence(root);
  const fullRunWorktreeCmp = compareBenchmarkWorktreeSnapshots(preRunWorktree, postRunWorktree);
  if (!fullRunWorktreeCmp.compatible) {
    throw new Error(`Immutable benchmark worktree changed across E1 slots: ${fullRunWorktreeCmp.reason}`);
  }
  const allowedWorktreeChangesSet = new Set(fullRunWorktreeCmp.allowedChangedPaths);
  for (const slot of written.report?.processLineage?.slots || []) {
    for (const eng of ["godotjs", "godottsx"]) {
      const perProc = slot?.[eng]?.provenanceEvidence?.runBoundary?.allowedWorktreeChanges;
      if (Array.isArray(perProc)) {
        for (const p of perProc) allowedWorktreeChangesSet.add(p);
      }
    }
  }
  const allowedWorktreeChanges = [...allowedWorktreeChangesSet].sort();
  const input = createCanonicalInput({
    baseReport: written.report,
    commonHost,
    commonHostProvenance,
    runtime,
    contractEvidence,
    samplingProtocol,
    buildVersions,
    interleavedControl: written.interleavedControl || null,
    interleavedControlPath: written.interleavedControlPath || null,
    allowedWorktreeChanges,
  });
  input.startupPreflight = startupPreflight;
  const canonicalReport = createCanonicalCommercialReport(input, { contractEvidence });
  const inputPath = path.join(runRoot, "canonical-mechanism-input.json");
  const reportPath = path.join(runRoot, "canonical-mechanism-report.json");
  writeExclusive(inputPath, input);
  writeExclusive(reportPath, canonicalReport);
  console.log(`Windows V8 canonical 机制族输入：${relative(inputPath)}`);
  console.log(`Windows V8 canonical 机制族报告：${relative(reportPath)}`);
  if (written.interleavedControl) {
    console.log(
      `交替计时同库对照 b/a：${written.interleavedControl.overallGeomeanBOverA.toFixed(6)} (valid=${written.interleavedControl.valid})`,
    );
    if (written.interleavedControl.valid !== true) {
      const invalidError = new Error(
        `windows_v8_interleaved_control_invalid:b_over_a=${written.interleavedControl.overallGeomeanBOverA.toFixed(6)}`,
      );
      invalidError.canonicalStage = "interleaved-control-validity";
      throw invalidError;
    }
  }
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
  interleavedControl = null,
  interleavedControlPath = null,
  allowedWorktreeChanges = null,
}) {
  const profiled = Object.hasOwn(runtime.provenance.build, "bindingProfile");
  if (profiled) assert.ok(buildVersions, "Profiled canonical input requires recorded V8 build versions");
  assert.equal(baseReport.coreEvidenceValid, true, "canonical 输入只接受有效基础证据");
  const processMaps = Object.fromEntries(["godotjs", "godottsx"].map(engine => {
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
    for (const engine of ["godotjs", "godottsx"]) {
      const record = processMaps[engine].get(sourceProcessIndex);
      assert.ok(record && path.isAbsolute(record.absolutePath), `${engine} process-${sourceProcessIndex} path`);
      const provenance = validateBenchmarkProvenanceArtifact(record.absolutePath, engine, sourceProcessIndex);
      assert.equal(provenance.details.executable?.sha256, commonHost.sha256);
      if (engine === "godottsx") assert.equal(provenance.details.runtimeArtifact?.sha256, runtime.sha256);
      samples[engine] = readJson(record.absolutePath);
      if (engine === "godottsx") {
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
    assert.equal(samples.godotjs.godotVersion, samples.godottsx.godotVersion);
    assert.equal(samples.godotjs.buildType, COMMON_HOST_BUILD_TYPE);
    assert.equal(samples.godottsx.buildType, COMMON_HOST_BUILD_TYPE);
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
        jsEngineVersions: { godotjs: samples.godotjs.jsEngineVersion, godottsx: samples.godottsx.jsEngineVersion } } : {}),
      sourceEvidence,
      scenarios,
      workloads,
    };
  });
  return {
    schema: "godottsx-windows-v8-canonical-commercial-input-v1",
    contractSha256: contractEvidence.sha256,
    evidenceTooling: captureEvidenceTooling(),
    samplingProtocol: structuredClone(samplingProtocol),
    artifacts: {
      godottsxRuntime: {
        artifactSha256: runtime.sha256,
        sourceFingerprint: runtime.provenance.sourceFingerprint,
        platform: "windows",
        arch: "x86_64",
        target: "template_release",
        runtimeVariant: "v8",
        lifetimeBackend: runtime.provenance.build.lifetimeBackend,
        testProbes: false,
        ...(profiled ? { bindingProfile: runtime.provenance.build.bindingProfile, v8BuildVersion: buildVersions.godottsx.version,
          v8VersionHeaderSha256: buildVersions.godottsx.sha256 } : {}),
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
    ...(interleavedControl
      ? {
          interleavedControl: {
            overallGeomeanBOverA: Number(interleavedControl.overallGeomeanBOverA),
            valid: interleavedControl.valid === true,
            flaggedScenarioCount: Number(interleavedControl.flaggedScenarioCount),
            reportPath: interleavedControlPath
              ? relative(interleavedControlPath)
              : "interleaved-control-report.json",
          },
        }
      : {}),
    ...(Array.isArray(allowedWorktreeChanges) ? { allowedWorktreeChanges: [...allowedWorktreeChanges] } : {}),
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
  const godottsx = findScenario(samples.godottsx, name, `godottsx process-${processIndex}`);
  const godotjs = findScenario(samples.godotjs, name, `godotjs process-${processIndex}`);
  assert.equal(godottsx.iterations, godotjs.iterations, `${name} iterations`);
  if (commercialWorkload) {
    for (const [engine, scenario] of [["godottsx", godottsx], ["godotjs", godotjs]]) {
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
    iterations: Number(godottsx.iterations),
    observableMatched: true,
    ...(commercialWorkload ? { contractStaticConstantsVerified: true } : {}),
    godottsx: measurementMetrics(godottsx),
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
  assert.equal(selected.v8Dependency?.kind, "shared-godottsx-v8", "Comparison requires the shared V8 build");
  const command = [path.join(__dirname, "build-common-host-shared-v8.cjs"), "--check"];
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
  assert.deepEqual(selected, readJson(DEFAULT_COMMON_HOST_PROVENANCE), "selected provenance differs from checked host");
}

function validateCommonHostProvenance(provenance, host, contract) {
  assert.equal(provenance.schemaVersion, 1);
  assert.equal(provenance.kind, "godottsx-windows-v8-canonical-common-host-build");
  assert.equal(provenance.platform, "windows");
  assert.equal(provenance.target, contract.sampling.commonGodotHostTarget);
  assert.equal(provenance.arch, "x86_64");
  assert.equal(provenance.godotJsSourceCommit, contract.comparator.sourceCommit);
  assert.equal(provenance.godotJsModuleEnabled, true);
  assert.equal(provenance.godotJsUseTypescript, false);
  assert.equal(provenance.engineTypedHostModuleEnabled, false, "Comparison host must contain only the GodotJS custom module");
  assert.deepEqual(provenance.customModules, [provenance.godotJsModule.realPath]);
  assert.equal(provenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
  assert.equal(provenance.v8Dependency.version, "13.6.233.17");
  assert.equal(provenance.pathOverridesEnabled, contract.sampling.commonGodotHostPathOverridesEnabled);
  assert.equal(provenance.artifactSha256, host.sha256);

}

function createSamplingProtocol({ commonHost, runtime, contractEvidence }) {
  return {
    schema: "godottsx-windows-v8-canonical-independent-process-sampling-v1",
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

function captureRuntime(value, _commonHostProvenance, bindingProfile = "compact", directEngineCalls = false, typedHostMode = TYPED_HOST_MODE) {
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
  // These ABI headers are product inputs. The comparison executable contains no product module.
  for (const [key, file] of [["engineTypedHostAbiSha256", "godottsx_engine_typed_host_abi.h"],
    ["engineObjectHostAbiSha256", "godottsx_engine_object_host_abi.h"]]) {
    assert.equal(provenance[key], sha256File(path.join(root, "native/godottsx_runtime/core", file)), key);
  }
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
    const contractEvidence = readCanonicalContractForMode(options.typedHostMode ?? TYPED_HOST_MODE);
    const typedHostMode = contractEvidence.contract.runtime.typedHostMode;
    const bindingProfile = Object.hasOwn(options, "bindingProfile") ? options.bindingProfile : "compact";
    const directEngineCalls = options.directEngineCalls === true;
    assert.ok(typedHostMode !== PUBLIC_TYPED_HOST_MODE || !directEngineCalls, "Public GDExtension cannot claim direct engine calls");
    createWindowsV8BuildDescriptor({ bindingProfile, directEngineCalls });
    assert.equal(typedHostMode, PUBLIC_TYPED_HOST_MODE, "Comparison host requires public-gdextension");
    const selected = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, directEngineCalls });
    const runtime = captureRuntime(options.runtimeDll || selected.artifactPath, null, bindingProfile, directEngineCalls, typedHostMode);
    const probe = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: true, directEngineCalls });
    assertNativeRuntimeArtifactFresh({ root, ...probe, requireProvenance: true, expectedBuild: probe.build,
      buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
    const probeProvenance = readJson(probe.artifactPath + ".provenance.json");
    assert.equal(runtime.provenance.sourceFingerprint, probeProvenance.sourceFingerprint,
      "Selected release override and selected probes must have the same source fingerprint");
    const commonHostProvenance = readJson(options.commonHostProvenance || DEFAULT_COMMON_HOST_PROVENANCE);
    validateCommonHostFreshness(options.skipHostFreshnessCheck === true, commonHostProvenance);
    const commonHost = regularFileEvidence(options.godotBin || DEFAULT_COMMON_HOST, "canonical 共同宿主");
    validateCommonHostProvenance(commonHostProvenance, commonHost, contractEvidence.contract);
    const buildVersions = captureV8BuildVersions(runtime.provenance, commonHostProvenance);
    const sameV8BuildVersion = buildVersions.godottsx.version === buildVersions.godotjs.version;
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
    godottsx: captureRecordedV8Header(runtimeHeaders[0], runtimeHeaders[0].path),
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
  const error = new Error(`windows_v8_comparison_not_qualified:godottsx=${admission.buildVersions.godottsx.version};godotjs=${admission.buildVersions.godotjs.version}`);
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
    kind: "godottsx-windows-v8-canonical-entry-failure-v1",
    generatedAt: new Date().toISOString(),
    runId,
    failureStage: error?.canonicalStage || "canonical-entry",
    processExitCode: 1,
    timingStarted: beforeSampling ? false : null,
    formalProcessCount: beforeSampling ? { godotjs: 0, godottsx: 0 } : null,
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
      readCanonicalContractForMode(options.typedHostMode ?? TYPED_HOST_MODE);
      continue;
    }
    if (argument === "--direct-engine-calls") {
      options.directEngineCalls = true;
      continue;
    }
    if (argument === "--pilot") {
      options.pilot = true;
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

function runCommonHostInterleavedPilot(options, admission) {
  const { commonHost, buildVersions, bindingProfile, typedHostMode } = admission;
  const pilotOutputRoot = path.resolve(
    options.outputRoot || path.join(root, ".generated-checks", "windows-v8-canonical-commercial", "pilots"),
  );
  const runId = validateRunId(options.runId || `pilot-e1-speed-release-${Date.now()}-${process.pid}`);
  const pilotRoot = path.join(pilotOutputRoot, runId);
  assert.equal(fs.existsSync(pilotRoot), false, `Pilot directory already exists: ${pilotRoot}`);
  fs.mkdirSync(pilotRoot, { recursive: true });
  const stagedHost = stageNonGodotHostExecutable(
    commonHost.realPath,
    commonHost.sha256,
    path.join(root, ".generated-checks", "windows-v8-canonical-commercial", "hosts"),
    "e1_common_host_v8136shared.exe",
  );
  const armPlans = Object.fromEntries(
    ["godotjs-a", "godotjs-b"].map((armId) => {
      const processDir = path.join(pilotRoot, "group-1", armId);
      const artifacts = deriveBenchmarkArtifactPaths(path.join(processDir, "sample.json"));
      fs.mkdirSync(processDir, { recursive: true });
      return [
        armId,
        {
          engine: "godotjs",
          processIndex: 1,
          slotIndex: 1,
          processDir,
          projectDir: path.join(processDir, "project", "benchmark"),
          ...artifacts,
        },
      ];
    }),
  );

  verifyHostExecutableUnchanged(stagedHost, "e1-common-host pre-pilot");
  const groupOutcome = runInterleavedE1GroupSync({
    groupIndex: 0,
    coordinationDir: path.join(pilotRoot, "group-1", "interleave-coordination"),
    hostChecks: [{ label: "e1-common-host", ...stagedHost }],
    arms: ["godotjs-a", "godotjs-b"].map((armId) => ({
      id: armId,
      kind: "godotjs",
      runnerOptions: {
        ...armPlans[armId],
        godotBin: stagedHost.executablePath,
        buildType: COMMON_HOST_BUILD_TYPE,
      },
    })),
  });
  verifyHostExecutableUnchanged(stagedHost, "e1-common-host post-pilot");
  assert.deepEqual(regularFileEvidence(commonHost.realPath, "试跑后 canonical 共同宿主"), commonHost);

  const loaded = {};
  for (const armId of ["godotjs-a", "godotjs-b"]) {
    const planItem = armPlans[armId];
    const provenance = validateBenchmarkProvenanceArtifact(planItem.outputPath, "godotjs", 1);
    assert.equal(provenance.details.executable?.sha256, commonHost.sha256);
    const sample = readJson(planItem.outputPath);
    assertObservedV8Version(sample.jsEngineVersion, buildVersions.godotjs.version, armId);
    loaded[armId] = sample;
  }

  const controlValidity = evaluateE1InterleavedControl([
    {
      processIndex: 1,
      cpuBusyPercent: groupOutcome.cpuBusyPercent,
      elapsedMs: groupOutcome.elapsedMs,
      maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
      aSample: loaded["godotjs-a"],
      bSample: loaded["godotjs-b"],
      aPath: relative(armPlans["godotjs-a"].outputPath),
      bPath: relative(armPlans["godotjs-b"].outputPath),
    },
  ]);

  const pilotReport = {
    schema: "godottsx-windows-v8-e1-interleaved-pilot-v1",
    groupKind: "e1-speed-release",
    generatedAt: new Date().toISOString(),
    bindingProfile,
    typedHostMode,
    baselineEngine: "godotjs",
    otherEnginesIncluded: false,
    formalProcesses: 0,
    formalSamples: 0,
    hostExecutable: {
      stagedPath: relative(stagedHost.executablePath),
      sha256: stagedHost.expectedSha256,
      nonGodotNameVerified: true,
      preAndPostSha256Verified: true,
    },
    coordination: {
      protocol: groupOutcome.protocol,
      elapsedMs: groupOutcome.elapsedMs,
      cpuBusyPercent: groupOutcome.cpuBusyPercent,
      totalStepGrants: groupOutcome.totalStepGrants,
      maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
    },
    controlValidity,
  };
  const pilotReportPath = path.join(pilotRoot, "pilot-report.json");
  writeExclusive(pilotReportPath, pilotReport);
  console.log(`E1 speed release 交替试跑报告：${relative(pilotReportPath)}`);
  console.log(
    `试跑同库对照 b/a：${controlValidity.overallGeomeanBOverA.toFixed(6)} (valid=${controlValidity.valid}, formalSamples=0)`,
  );
  assert.equal(controlValidity.valid, true, `E1 speed release pilot b/a out of [0.99, 1.01]: ${controlValidity.overallGeomeanBOverA}`);
  return { outputPath: pilotReportPath, pilotReportPath, pilotReport };
}

if (require.main === module) {
  const cliOptions = parseArgs(process.argv.slice(2));
  const defaultCliOutputRoot = cliOptions.pilot
    ? path.join(root, ".generated-checks", "windows-v8-canonical-commercial", "pilots")
    : DEFAULT_OUTPUT_ROOT;
  const entryContext = {
    outputRoot: path.resolve(cliOptions.outputRoot || defaultCliOutputRoot),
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
