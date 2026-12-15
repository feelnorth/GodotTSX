#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  createCanonicalCommercialReport,
  validateCanonicalCommercialReport,
} = require("../tools/windows-v8-canonical-commercial/report-writer.cjs");
const {
  loadReleaseReferences,
} = require("../tools/windows-v8-canonical-commercial/shipping-comparison.cjs");
const {
  readCanonicalCommercialContract,
  readCanonicalContractForMode,
} = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");

const contractEvidence = readCanonicalCommercialContract();
// fixture 的 godottsx/godotjs 比值必须按 family 门禁类型构造：持平带门禁只要求不劣，
// 结构性优势门禁要求 95% 单侧下界达标。五个进程取相同比值，因此下界等于点估计。
const scenarioRatioByName = new Map();
for (const family of contractEvidence.contract.mechanismFamilies) {
  const ratio = {
    objectDomainParity: 0.8,
    structuralAdvantage: 0.75,
    containerAdvantage: 0.9,
  }[family.budget] ?? 1;
  for (const scenario of family.coreScenarios) scenarioRatioByName.set(scenario, ratio);
}
const lifecycleScenarioNames = new Set(
  contractEvidence.contract.mechanismFamilies.find(item => item.id === "object_lifecycle").coreScenarios,
);
const input = createInput();
const report = createCanonicalCommercialReport(input, {
  contractEvidence,
  generatedAt: "2026-08-20T00:00:00.000Z",
});

assert.equal(report.blockers.length, 0);
assert.equal(report.processPairCount, 5);
assert.equal(report.requiredProcessPairCount, 5);
assert.equal(report.scenarios.length, 22);
assert.equal(report.mechanismFamilies.length, 7);
assert.equal(report.commercialWorkloads.length, 3);
assert.equal(report.canonicalMechanismMatrixClosed, true);
assert.equal(report.commercialWorkloadsClosed, true);
assert.equal(report.windowsCanonicalPerformanceClosed, true);
assert.equal(report.longSessionAbsoluteMemoryClosed, true);
assert.equal(report.windowsCanonicalCommercialClosed, true);
assert.equal(report.runtimeModificationAllowed, false);
assert.equal(report.finalCommercialClaimAllowed, false);
assert.equal(report.crossPlatformSynchronizationAllowed, false);
assert.equal(report.evidenceTooling.canonicalRunner.sha256, "1".repeat(64));
assert.equal(report.scenarios[0].processRatios[0].godottsx.p50Ns, 80);
assert.equal(report.mechanismFamilies.find(item => item.id === "packed_array").processRatios[0].units.length, 3);
assert.equal(report.mechanismFamilies.find(item => item.id === "object_lifecycle").statistics.speedupBootstrapLower, 1.25);
assert.equal(report.commercialWorkloads.find(item => item.id === "frame_mixed").absolutePassed, true);
validateCanonicalCommercialReport(report, { contractEvidence });

// Public deployment changes identity only; the same synthetic measurements give
// identical statistics. This is a report fixture, never a performance claim.
const publicEvidence = readCanonicalContractForMode("public-gdextension");
const publicInput = structuredClone(input);
publicInput.contractSha256 = publicEvidence.sha256;
publicInput.samplingProtocol.contractSha256 = publicEvidence.sha256;
publicInput.artifacts.godottsxRuntime.typedHostMode = "public-gdextension";
publicInput.artifacts.godottsxRuntime.lifetimeBackend = "public-gdextension-v1";
publicInput.longSession = null;
const publicReport = createCanonicalCommercialReport(publicInput);
validateCanonicalCommercialReport(publicReport);
assert.equal(publicReport.contract.version, 3);
assert.equal(publicReport.contract.sha256, publicEvidence.sha256);
assert.deepEqual(publicReport.scenarios, report.scenarios);
assert.deepEqual(publicReport.mechanismFamilies, report.mechanismFamilies);
assert.deepEqual(publicReport.commercialWorkloads, report.commercialWorkloads);
assert.equal(publicReport.longSessionAbsoluteMemoryClosed, false);
assert.throws(() => createCanonicalCommercialReport(publicInput, { contractEvidence }), /contract/);
const wrongPublic = structuredClone(publicInput);
wrongPublic.artifacts.godottsxRuntime.lifetimeBackend = "engine-object-host-v1";
assert.throws(() => createCanonicalCommercialReport(wrongPublic));
wrongPublic.artifacts.godottsxRuntime.typedHostMode = "disabled";
assert.throws(() => createCanonicalCommercialReport(wrongPublic), /Unknown canonical/);

const missingPair = structuredClone(input);
missingPair.processPairs.pop();
const missingPairReport = createCanonicalCommercialReport(missingPair, { contractEvidence });
assert.equal(missingPairReport.windowsCanonicalPerformanceClosed, false);
assert.equal(missingPairReport.windowsCanonicalCommercialClosed, false);
assert.ok(missingPairReport.blockers.includes("process-pair-count:4-required-5"));

const appendedPairInput = structuredClone(input);
const appendedPair = structuredClone(appendedPairInput.processPairs[4]);
appendedPair.processIndex = 6;
appendedPairInput.processPairs.push(appendedPair);
assert.throws(
  () => createCanonicalCommercialReport(appendedPairInput, { contractEvidence }),
  /不得通过追加采样超过固定五对正式 slot/u,
);

const missingLongSession = structuredClone(input);
missingLongSession.longSession = null;
const missingLongSessionReport = createCanonicalCommercialReport(missingLongSession, { contractEvidence });
assert.equal(missingLongSessionReport.windowsCanonicalPerformanceClosed, true);
assert.equal(missingLongSessionReport.longSessionAbsoluteMemoryClosed, false);
assert.equal(missingLongSessionReport.windowsCanonicalCommercialClosed, false);
assert.ok(missingLongSessionReport.blockers.includes("long-session:evidence-missing"));

const missingWorkloads = structuredClone(input);
for (const pair of missingWorkloads.processPairs) pair.workloads = [];
const missingWorkloadsReport = createCanonicalCommercialReport(missingWorkloads, { contractEvidence });
assert.equal(missingWorkloadsReport.canonicalMechanismMatrixClosed, true);
assert.equal(missingWorkloadsReport.commercialWorkloadsClosed, false);
for (const workload of contractEvidence.contract.commercialWorkloads) {
  assert.ok(missingWorkloadsReport.blockers.includes(`workload:${workload.id}:evidence-missing`));
}

// 对象域门禁改为持平带：整族退化到慢 10% 必须被拒绝，且不得再产生"领先不足"的措辞。
const lifecycleParityBand = structuredClone(input);
for (const scenario of lifecycleScenarioNames) {
  mutateAllMeasurements(lifecycleParityBand, "scenarios", scenario, item => {
    item.godottsx.avgNs = 110;
    item.godottsx.p50Ns = 110;
    item.godottsx.p95Ns = 110;
  });
}
const lifecycleParityBandReport = createCanonicalCommercialReport(
  lifecycleParityBand,
  { contractEvidence },
);
assert.equal(lifecycleParityBandReport.canonicalMechanismMatrixClosed, false);
assert.ok(lifecycleParityBandReport.blockers.includes("family:object_lifecycle:budget-exceeded"));
assert.equal(
  lifecycleParityBandReport.blockers.includes("family:object_lifecycle:speedup-below-minimum"),
  false,
  "对象域不再按领先幅度判定，不得复活 speedup-below-minimum 措辞。",
);

// 结构性优势门禁：direct 族只做到持平必须被拒绝。
const structuralAdvantageAtParity = structuredClone(input);
mutateAllMeasurements(structuralAdvantageAtParity, "scenarios", "builtin_vector_method", item => {
  item.godottsx.avgNs = 100;
  item.godottsx.p50Ns = 100;
  item.godottsx.p95Ns = 100;
});
const structuralAdvantageReport = createCanonicalCommercialReport(
  structuralAdvantageAtParity,
  { contractEvidence },
);
assert.equal(structuralAdvantageReport.canonicalMechanismMatrixClosed, false);
assert.ok(structuralAdvantageReport.blockers.includes("family:builtin_utility:speedup-below-minimum"));

const hotFamilyGate = structuredClone(input);
mutateAllMeasurements(hotFamilyGate, "scenarios", "method_call", item => {
  item.godottsx.avgNs = 106;
});
const hotFamilyReport = createCanonicalCommercialReport(hotFamilyGate, { contractEvidence });
assert.ok(hotFamilyReport.blockers.includes("family:receiver_method_signature:budget-exceeded"));

const catastrophic = structuredClone(input);
mutateAllMeasurements(catastrophic, "scenarios", "packed_byte_array_create_index_read_write", item => {
  item.godottsx.avgNs = 130;
});
const catastrophicReport = createCanonicalCommercialReport(catastrophic, { contractEvidence });
assert.ok(catastrophicReport.blockers.includes("scenario:packed_byte_array_create_index_read_write:catastrophic-regression"));

const workloadRelative = structuredClone(input);
mutateAllMeasurements(workloadRelative, "workloads", "data_pipeline", item => {
  item.godottsx.avgNs = 106;
});
const workloadRelativeReport = createCanonicalCommercialReport(workloadRelative, { contractEvidence });
assert.ok(workloadRelativeReport.blockers.includes("workload:data_pipeline:relative-budget-exceeded"));

const frameAbsolute = structuredClone(input);
mutateAllMeasurements(frameAbsolute, "workloads", "frame_mixed", item => {
  item.godottsx.p95Ns = 1600000;
});
const frameAbsoluteReport = createCanonicalCommercialReport(frameAbsolute, { contractEvidence });
assert.ok(frameAbsoluteReport.blockers.includes("workload:frame_mixed:absolute-frame-budget-exceeded"));

const longSessionMemory = structuredClone(input);
longSessionMemory.longSession.workers[0].maximumPrivateBytesPeakBytes = 385 * 1024 * 1024;
const longSessionMemoryReport = createCanonicalCommercialReport(longSessionMemory, { contractEvidence });
assert.ok(longSessionMemoryReport.blockers.includes("long-session:absolute-memory-or-teardown-budget-exceeded"));

const invalidBackend = structuredClone(input);
invalidBackend.artifacts.godottsxRuntime.lifetimeBackend = "direct";
assert.throws(
  () => createCanonicalCommercialReport(invalidBackend, { contractEvidence }),
  /lifetimeBackend/u,
);

const tamperedReport = structuredClone(report);
tamperedReport.mechanismFamilies[0].passed = false;
assert.throws(
  () => validateCanonicalCommercialReport(tamperedReport, { contractEvidence }),
  /sha256/u,
);

const profiledInput = createInput();
profiledInput.artifacts.godottsxRuntime.bindingProfile = "speed";
profiledInput.artifacts.godottsxRuntime.v8BuildVersion = "13.6.233.17";
profiledInput.artifacts.godottsxRuntime.v8VersionHeaderSha256 = "a".repeat(64);
profiledInput.artifacts.godotjs.v8BuildVersion = "13.6.233.17";
profiledInput.artifacts.godotjs.v8VersionHeaderSha256 = "b".repeat(64);
profiledInput.samplingProtocol.bindingProfile = "speed";
profiledInput.samplingProtocol.sameV8VersionRequired = true;
for (const pair of profiledInput.processPairs) {
  pair.bindingProfile = "speed";
  pair.runtimeArtifactSha256 = profiledInput.artifacts.godottsxRuntime.artifactSha256;
  pair.jsEngineVersions = { godotjs: "v8-13.6.233.17", godottsx: "v8 13.6.233.17" };
}
const qualified = createCanonicalCommercialReport(profiledInput, { contractEvidence });
assert.equal(qualified.comparisonQualification.passed, true);
assert.equal(qualified.windowsCanonicalPerformanceClosed, true);
assert.equal(Object.hasOwn(report, "comparisonQualification"), false, "Legacy result must not be assigned a new qualification");
for (const mutation of [
  value => { value.processPairs[2].bindingProfile = "compact"; },
  value => { value.processPairs[1].runtimeArtifactSha256 = "f".repeat(64); },
  value => { delete value.samplingProtocol.bindingProfile; },
  value => { value.samplingProtocol.sameV8VersionRequired = false; },
  value => { delete value.processPairs[3].jsEngineVersions; },
]) {
  const value = structuredClone(profiledInput);
  mutation(value);
  assert.throws(() => createCanonicalCommercialReport(value, { contractEvidence }));
}
const buildMismatch = structuredClone(profiledInput);
buildMismatch.artifacts.godotjs.v8BuildVersion = "12.4.254.21";
for (const pair of buildMismatch.processPairs) pair.jsEngineVersions.godotjs = "v8-12.4.254.21";
const unqualified = createCanonicalCommercialReport(buildMismatch, { contractEvidence });
assert.ok(unqualified.blockers.includes("comparison:v8-build-version-mismatch"));
assert.equal(unqualified.processPairCount, 5, "Qualification failure must not delete valid samples");
for (const flag of ["canonicalMechanismMatrixClosed", "commercialWorkloadsClosed", "windowsCanonicalPerformanceClosed", "windowsCanonicalCommercialClosed"]) {
  assert.equal(unqualified[flag], false, flag);
}
const actualMismatch = structuredClone(profiledInput);
actualMismatch.processPairs[4].jsEngineVersions.godottsx = "v8 12.4.254.21";
const actualMismatchReport = createCanonicalCommercialReport(actualMismatch, { contractEvidence });
assert.equal(actualMismatchReport.windowsCanonicalPerformanceClosed, false);
assert.ok(actualMismatchReport.blockers.includes("comparison:v8-build-runtime-mismatch:godottsx:process-5"));
const forgedQualification = structuredClone(actualMismatchReport);
forgedQualification.comparisonQualification.passed = true;
assert.throws(() => validateCanonicalCommercialReport(forgedQualification, { contractEvidence }), /qualification/);

// 交替计时同库对照（b/a）写入 canonical 报告与 shipping 读取校验（不启动 Godot）
const publicSpeedInput = structuredClone(profiledInput);
publicSpeedInput.contractSha256 = publicEvidence.sha256;
publicSpeedInput.samplingProtocol.contractSha256 = publicEvidence.sha256;
publicSpeedInput.artifacts.godottsxRuntime.typedHostMode = "public-gdextension";
publicSpeedInput.artifacts.godottsxRuntime.lifetimeBackend = "public-gdextension-v1";
publicSpeedInput.longSession.contractSha256 = publicEvidence.sha256;

const simRoot = path.resolve(__dirname, "..", `.generated-checks/_sim-e1-control-test-${process.pid}-${Date.now()}`);
const relFromRepo = file => path.relative(path.resolve(__dirname, ".."), file).replace(/\\/gu, "/");
try {
  // 1) 对照有效（b/a = 1.0025 位于 [0.99, 1.01]）
  const validRunDir = path.join(simRoot, "release-valid");
  fs.mkdirSync(validRunDir, { recursive: true });
  const validControlPath = path.join(validRunDir, "interleaved-control-report.json");
  const validControlPayload = {
    schema: "godottsx-windows-v8-e1-interleaved-control-v1",
    overallGeomeanBOverA: 1.0025,
    valid: true,
    flaggedScenarioCount: 1,
  };
  fs.writeFileSync(validControlPath, `${JSON.stringify(validControlPayload, null, 2)}\n`, "utf8");

  const validInterleavedInput = structuredClone(publicSpeedInput);
  validInterleavedInput.interleavedControl = {
    overallGeomeanBOverA: 1.0025,
    valid: true,
    flaggedScenarioCount: 1,
    reportPath: relFromRepo(validControlPath),
  };
  const validInterleavedReport = createCanonicalCommercialReport(validInterleavedInput, {
    contractEvidence: publicEvidence,
  });
  validateCanonicalCommercialReport(validInterleavedReport, { contractEvidence: publicEvidence });
  assert.equal(validInterleavedReport.measurementValid, true);
  assert.deepEqual(validInterleavedReport.interleavedControl, {
    overallGeomeanBOverA: 1.0025,
    valid: true,
    flaggedScenarioCount: 1,
    reportPath: relFromRepo(validControlPath),
  });
  assert.equal(validInterleavedReport.blockers.length, 0);
  assert.equal(validInterleavedReport.canonicalMechanismMatrixClosed, true);
  assert.equal(validInterleavedReport.commercialWorkloadsClosed, true);
  assert.equal(validInterleavedReport.windowsCanonicalPerformanceClosed, true);
  assert.equal(validInterleavedReport.windowsCanonicalCommercialClosed, true);
  fs.writeFileSync(
    path.join(validRunDir, "canonical-mechanism-report.json"),
    `${JSON.stringify(validInterleavedReport, null, 2)}\n`,
    "utf8",
  );

  // shipping 正式运行读取有效对照的 release 目录可通过对照校验门
  const loadedFromValid = loadReleaseReferences(
    validRunDir,
    { slots: [] },
    { runtime: { sha256: validInterleavedInput.artifacts.godottsxRuntime.artifactSha256 } },
    validInterleavedInput.artifacts.commonHost.artifactSha256,
  );
  assert.deepEqual(loadedFromValid, []);

  // 2) 对照无效（b/a = 1.0245 超出 [0.99, 1.01]）：写出对照信息、加入 blocker、所有闭合标志为 false，shipping 拒绝读取
  const invalidRunDir = path.join(simRoot, "release-invalid");
  fs.mkdirSync(invalidRunDir, { recursive: true });
  const invalidControlPath = path.join(invalidRunDir, "interleaved-control-report.json");
  const invalidControlPayload = {
    schema: "godottsx-windows-v8-e1-interleaved-control-v1",
    overallGeomeanBOverA: 1.0245,
    valid: false,
    flaggedScenarioCount: 4,
  };
  fs.writeFileSync(invalidControlPath, `${JSON.stringify(invalidControlPayload, null, 2)}\n`, "utf8");

  const invalidInterleavedInput = structuredClone(publicSpeedInput);
  invalidInterleavedInput.interleavedControl = {
    overallGeomeanBOverA: 1.0245,
    valid: false,
    flaggedScenarioCount: 4,
    reportPath: relFromRepo(invalidControlPath),
  };
  const invalidInterleavedReport = createCanonicalCommercialReport(invalidInterleavedInput, {
    contractEvidence: publicEvidence,
  });
  validateCanonicalCommercialReport(invalidInterleavedReport, { contractEvidence: publicEvidence });
  assert.equal(invalidInterleavedReport.measurementValid, false);
  assert.deepEqual(invalidInterleavedReport.interleavedControl, {
    overallGeomeanBOverA: 1.0245,
    valid: false,
    flaggedScenarioCount: 4,
    reportPath: relFromRepo(invalidControlPath),
  });
  assert.ok(
    invalidInterleavedReport.blockers.includes("interleaved-control:invalid:b_over_a=1.024500"),
    "无效同库对照必须写入 interleaved-control blocker",
  );
  for (const flag of [
    "canonicalMechanismMatrixClosed",
    "commercialWorkloadsClosed",
    "windowsCanonicalPerformanceClosed",
    "windowsCanonicalCommercialClosed",
  ]) {
    assert.equal(invalidInterleavedReport[flag], false, `无效对照下 ${flag} 不得为真`);
  }
  fs.writeFileSync(
    path.join(invalidRunDir, "canonical-mechanism-report.json"),
    `${JSON.stringify(invalidInterleavedReport, null, 2)}\n`,
    "utf8",
  );

  // 篡改伪造 valid=true 或删掉 blocker 均必须被拒绝
  const forgedControlInput = structuredClone(invalidInterleavedInput);
  forgedControlInput.interleavedControl.valid = true;
  assert.throws(
    () => createCanonicalCommercialReport(forgedControlInput, { contractEvidence: publicEvidence }),
    /must match \[0\.99, 1\.01\] band/u,
  );

  // shipping 正式运行读取无效对照的 release 目录必须拒绝运行
  assert.throws(
    () =>
      loadReleaseReferences(
        invalidRunDir,
        { slots: [] },
        { runtime: { sha256: invalidInterleavedInput.artifacts.godottsxRuntime.artifactSha256 } },
        invalidInterleavedInput.artifacts.commonHost.artifactSha256,
      ),
    /release run interleaved control is invalid/u,
  );

  // shipping 正式运行读取缺失 interleavedControl 的旧报告也必须拒绝运行
  const missingCtrlDir = path.join(simRoot, "release-missing-control");
  fs.mkdirSync(missingCtrlDir, { recursive: true });
  const noCtrlReport = createCanonicalCommercialReport(publicSpeedInput, { contractEvidence: publicEvidence });
  fs.writeFileSync(
    path.join(missingCtrlDir, "canonical-mechanism-report.json"),
    `${JSON.stringify(noCtrlReport, null, 2)}\n`,
    "utf8",
  );
  assert.throws(
    () =>
      loadReleaseReferences(
        missingCtrlDir,
        { slots: [] },
        { runtime: { sha256: publicSpeedInput.artifacts.godottsxRuntime.artifactSha256 } },
        publicSpeedInput.artifacts.commonHost.artifactSha256,
      ),
    /missing interleavedControl/u,
  );
} finally {
  fs.rmSync(simRoot, { recursive: true, force: true });
}

console.log("Windows V8 canonical 商业报告回归通过。");

function createInput() {
  const contract = contractEvidence.contract;
  const scenarioNames = contract.mechanismFamilies.flatMap(item => item.coreScenarios);
  const workloadNames = contract.commercialWorkloads.map(item => item.id);
  return {
    schema: "godottsx-windows-v8-canonical-commercial-input-v1",
    contractSha256: contractEvidence.sha256,
    evidenceTooling: {
      canonicalRunner: tool("1"),
      canonicalReportWriter: tool("2"),
      canonicalContractValidator: tool("3"),
      workloadSourceGenerator: tool("4"),
      benchmarkOrchestrator: tool("5"),
      benchmarkReportWriter: tool("6"),
      benchmarkScenarioContract: tool("7"),
      godotJsRunner: tool("8"),
      godottsxRunner: tool("9"),
      statistics: tool("a"),
    },
    samplingProtocol: {
      schema: "godottsx-windows-v8-canonical-independent-process-sampling-v1",
      contractSha256: contractEvidence.sha256,
      commonHostArtifactSha256: "d".repeat(64),
      runtimeArtifactSha256: "a".repeat(64),
      independentProcessPerSample: true,
      equivalentScenarioContract: true,
      formalArtifactsRequired: true,
      perProcessProvenanceRequired: true,
      singleFormalProcessPerEngine: true,
      rawTimingRequired: true,
    },
    artifacts: {
      godottsxRuntime: {
        artifactSha256: "a".repeat(64),
        sourceFingerprint: "b".repeat(64),
        platform: "windows",
        arch: "x86_64",
        target: "template_release",
        runtimeVariant: "v8",
        lifetimeBackend: "engine-object-host-v1",
        testProbes: false,
        typedHostMode: "engine-typed-host-required",
        provenanceVerified: true,
      },
      godotjs: {
        sourceCommit: contract.comparator.sourceCommit,
        runtimeArtifactSha256: "c".repeat(64),
        provenanceVerified: true,
      },
      commonHost: {
        godotVersion: "4.6.2",
        target: "template_release",
        artifactSha256: "d".repeat(64),
        usedByBothEngines: true,
        provenanceVerified: true,
      },
    },
    processPairs: Array.from({ length: 5 }, (_unused, index) => ({
      processIndex: index + 1,
      schedulingVerified: true,
      singleFormalProcessPerEngine: true,
      processLineageVerified: true,
      provenanceVerified: true,
      commonHostVerified: true,
      sourceEvidence: sourceEvidence(index + 1),
      scenarios: scenarioNames.map(name => measurement(name, false)),
      workloads: workloadNames.map(name => measurement(name, true)),
    })),
    longSession: {
      schema: "godottsx-windows-v8-canonical-commercial-long-session-v1",
      contractSha256: contractEvidence.sha256,
      runtimeArtifactSha256: "a".repeat(64),
      processCount: 3,
      cycleCount: 60,
      workers: Array.from({ length: 3 }, (_unused, index) => ({
        processIndex: index + 1,
        durationMinutes: 30,
        maximumWorkingSetPeakBytes: 256 * 1024 * 1024,
        maximumPrivateBytesPeakBytes: 192 * 1024 * 1024,
        workingSetMedianDeltaBytes: 16 * 1024 * 1024,
        privateBytesMedianDeltaBytes: 16 * 1024 * 1024,
        finalActiveRecordCount: 0,
        finalIdentityCount: 0,
        finalHandleCount: 0,
        finalSignalCount: 0,
        finalScriptRecordCount: 0,
        finalObjectStoreCount: 0,
        teardownClosed: true,
        provenanceVerified: true,
      })),
    },
  };
}

function sourceEvidence(processIndex) {
  return Object.fromEntries(["godotjs", "godottsx"].map(engine => [engine, Object.fromEntries(
    ["sample", "rawSample", "log", "provenance"].map((kind, index) => [kind, {
      path: `C:/evidence/process-${processIndex}/${engine}/${kind}.json`,
      bytes: 100 + index,
      sha256: String(index + 1).repeat(64),
    }]),
  )]));
}

function tool(seed) {
  return {
    path: `tools/${seed}.cjs`,
    sha256: seed.repeat(64),
  };
}

function measurement(name, workload) {
  const base = workload && name === "frame_mixed" ? 500000 : 100;
  const godottsxBase = workload ? base : base * (scenarioRatioByName.get(name) ?? 1);
  return {
    name,
    iterations: 1000,
    observableMatched: true,
    ...(workload ? { contractStaticConstantsVerified: true } : {}),
    godottsx: {
      avgNs: godottsxBase,
      p50Ns: godottsxBase,
      p95Ns: workload && name === "frame_mixed" ? 750000 : godottsxBase,
    },
    godotjs: {
      avgNs: base,
      p50Ns: base,
      p95Ns: workload && name === "frame_mixed" ? 750000 : base,
    },
  };
}

function mutateAllMeasurements(value, collection, name, mutate) {
  for (const pair of value.processPairs) {
    mutate(pair[collection].find(item => item.name === name));
  }
}
