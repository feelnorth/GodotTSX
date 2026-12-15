#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  bootstrapGeometricMeanUpperBound,
  geometricMean,
} = require("../windows-v8-benchmark-core/statistics.cjs");
const {
  isAllowedConcurrentWorktreePath,
} = require("../windows-v8-benchmark-core/report-writer.cjs");
const {
  readCanonicalCommercialContract,
  readCanonicalContractForMode,
} = require("./mechanism-family-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const DEFAULT_OUTPUT_PATH = path.join(
  root,
  ".generated-checks",
  "windows-v8-canonical-commercial",
  "latest.json",
);
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const EVIDENCE_TOOL_IDS = Object.freeze([
  "canonicalRunner",
  "canonicalReportWriter",
  "canonicalContractValidator",
  "workloadSourceGenerator",
  "benchmarkOrchestrator",
  "benchmarkReportWriter",
  "benchmarkScenarioContract",
  "godotJsRunner",
  "godottsxRunner",
  "statistics",
]);

function createCanonicalCommercialReport(input, options = {}) {
  const contractEvidence = options.contractEvidence || readCanonicalContractForMode(input?.artifacts?.godottsxRuntime?.typedHostMode);
  validateInputEnvelope(input, contractEvidence);
  const contract = contractEvidence.contract;
  const blockers = [];
  const processPairs = Array.isArray(input.processPairs) ? input.processPairs : [];
  const comparisonQualification = hasProfileEvidence(input)
    ? createComparisonQualification(input, contract.sampling.processPairs) : null;
  if (comparisonQualification) blockers.push(...comparisonQualification.blockers);
  const interleavedControl = Object.hasOwn(input, "interleavedControl") && input.interleavedControl !== null && input.interleavedControl !== undefined
    ? createInterleavedControlEvidence(input.interleavedControl, blockers)
    : null;
  const allowedWorktreeChanges = Object.hasOwn(input, "allowedWorktreeChanges") && input.allowedWorktreeChanges !== null && input.allowedWorktreeChanges !== undefined
    ? validateAllowedWorktreeChanges(input.allowedWorktreeChanges, "input.allowedWorktreeChanges")
    : null;
  if (processPairs.length !== contract.sampling.processPairs) {
    blockers.push(`process-pair-count:${processPairs.length}-required-${contract.sampling.processPairs}`);
  }
  const completePairs = processPairs.length === contract.sampling.processPairs
    ? processPairs
    : [];
  const scenarioEvidence = createScenarioEvidence(completePairs, contract, blockers);
  const mechanismFamilies = createMechanismFamilyEvidence(
    completePairs,
    scenarioEvidence,
    contract,
    blockers,
  );
  const commercialWorkloads = createCommercialWorkloadEvidence(
    completePairs,
    contract,
    blockers,
  );
  const longSession = createLongSessionEvidence(input.longSession, input, contract, blockers);
  const report = {
    schema: "godottsx-windows-v8-canonical-commercial-report-v1",
    generatedAt: options.generatedAt || new Date().toISOString(),
    generatedBy: "tools/windows-v8-canonical-commercial/report-writer.cjs",
    contract: {
      path: contractEvidence.relativePath,
      sha256: contractEvidence.sha256,
      version: contract.contractVersion,
    },
    inputSha256: sha256Json(input),
    evidenceTooling: structuredClone(input.evidenceTooling),
    samplingProtocol: structuredClone(input.samplingProtocol),
    artifacts: structuredClone(input.artifacts),
    ...(comparisonQualification ? { comparisonQualification } : {}),
    ...(interleavedControl ? { measurementValid: interleavedControl.valid, interleavedControl } : {}),
    ...(allowedWorktreeChanges !== null ? { allowedWorktreeChanges } : {}),
    requiredProcessPairCount: contract.sampling.processPairs,
    processPairCount: processPairs.length,
    processPairs: processPairs.map(summarizePair),
    scenarios: scenarioEvidence,
    mechanismFamilies,
    commercialWorkloads,
    longSession,
    blockers: unique(blockers),
    canonicalMechanismMatrixClosed: false,
    commercialWorkloadsClosed: false,
    windowsCanonicalPerformanceClosed: false,
    longSessionAbsoluteMemoryClosed: false,
    windowsCanonicalCommercialClosed: false,
    runtimeModificationAllowed: false,
    finalCommercialClaimAllowed: false,
    crossPlatformSynchronizationAllowed: false,
  };
  report.canonicalMechanismMatrixClosed =
    (!comparisonQualification || comparisonQualification.passed) &&
    (!interleavedControl || interleavedControl.valid === true) &&
    completePairs.length === contract.sampling.processPairs &&
    scenarioEvidence.length > 0 &&
    mechanismFamilies.every(item => item.passed === true) &&
    !report.blockers.some(item => item.startsWith("scenario:") || item.startsWith("family:"));
  report.commercialWorkloadsClosed =
    (!comparisonQualification || comparisonQualification.passed) &&
    (!interleavedControl || interleavedControl.valid === true) &&
    completePairs.length === contract.sampling.processPairs &&
    commercialWorkloads.length === contract.commercialWorkloads.length &&
    commercialWorkloads.every(item => item.passed === true);
  report.windowsCanonicalPerformanceClosed =
    (!interleavedControl || interleavedControl.valid === true) &&
    report.canonicalMechanismMatrixClosed &&
    report.commercialWorkloadsClosed &&
    report.blockers.every(item => item.startsWith("long-session:"));
  report.longSessionAbsoluteMemoryClosed = longSession?.passed === true;
  report.windowsCanonicalCommercialClosed =
    report.windowsCanonicalPerformanceClosed &&
    report.longSessionAbsoluteMemoryClosed &&
    report.blockers.length === 0;
  report.reportIntegrity = createIntegrity(report);
  validateCanonicalCommercialReport(report, { contractEvidence });
  return report;
}

function validateInputEnvelope(input, contractEvidence) {
  assertPlainObject(input, "input");
  assert.equal(input.schema, "godottsx-windows-v8-canonical-commercial-input-v1");
  assert.equal(input.contractSha256, contractEvidence.sha256, "input contract SHA mismatch");
  validateEvidenceTooling(input.evidenceTooling);
  validateSamplingProtocol(input.samplingProtocol, input, contractEvidence);
  assertPlainObject(input.artifacts, "input.artifacts");
  validateArtifacts(input.artifacts, contractEvidence.contract);
  assert.ok(Array.isArray(input.processPairs), "input.processPairs must be an array");
  assert.ok(
    input.processPairs.length <= contractEvidence.contract.sampling.processPairs,
    "input.processPairs 不得通过追加采样超过固定五对正式 slot",
  );
  const seen = new Set();
  for (const pair of input.processPairs) {
    validateProcessPair(pair, contractEvidence.contract);
    assert.equal(seen.has(pair.processIndex), false, `duplicate processIndex: ${pair.processIndex}`);
    seen.add(pair.processIndex);
  }
  assert.deepEqual([...seen].sort((left, right) => left - right), Array.from({ length: seen.size }, (_unused, index) => index + 1));
  if (input.longSession !== null && input.longSession !== undefined) {
    assertPlainObject(input.longSession, "input.longSession");
  }
  if (Object.hasOwn(input, "interleavedControl") && input.interleavedControl !== null && input.interleavedControl !== undefined) {
    validateInterleavedControl(input.interleavedControl, "input.interleavedControl");
  }
  if (Object.hasOwn(input, "allowedWorktreeChanges") && input.allowedWorktreeChanges !== null && input.allowedWorktreeChanges !== undefined) {
    validateAllowedWorktreeChanges(input.allowedWorktreeChanges, "input.allowedWorktreeChanges");
  }
  if (hasProfileEvidence(input)) validateProfileEvidence(input);
}

function validateAllowedWorktreeChanges(value, label) {
  assert.ok(Array.isArray(value), `${label} must be an array`);
  const normalized = value.map((item, idx) => {
    assert.equal(typeof item, "string", `${label}[${idx}] must be a string`);
    const clean = item.replace(/\\/gu, "/");
    assert.ok(clean.length > 0 && !path.posix.isAbsolute(clean), `${label}[${idx}] must be relative`);
    assert.equal(
      isAllowedConcurrentWorktreePath(clean),
      true,
      `${label}[${idx}] contains a non-exempt worktree path: ${clean}`,
    );
    return clean;
  });
  assert.equal(new Set(normalized).size, normalized.length, `${label} must not contain duplicates`);
  return normalized;
}

function validateInterleavedControl(value, label) {
  assertPlainObject(value, label);
  assertPositiveFinite(value.overallGeomeanBOverA, `${label}.overallGeomeanBOverA`);
  assert.equal(typeof value.valid, "boolean", `${label}.valid`);
  const inValidBand = value.overallGeomeanBOverA >= 0.99 && value.overallGeomeanBOverA <= 1.01;
  assert.equal(value.valid, inValidBand, `${label}.valid must match [0.99, 1.01] band`);
  assert.ok(
    Number.isSafeInteger(value.flaggedScenarioCount) && value.flaggedScenarioCount >= 0 && value.flaggedScenarioCount <= 25,
    `${label}.flaggedScenarioCount`,
  );
  assert.equal(typeof value.reportPath, "string", `${label}.reportPath`);
  assert.ok(
    value.reportPath.trim().length > 0 && !path.isAbsolute(value.reportPath),
    `${label}.reportPath must be a non-empty relative path`,
  );
}

function createInterleavedControlEvidence(value, blockers) {
  validateInterleavedControl(value, "input.interleavedControl");
  if (!value.valid) {
    blockers.push(`interleaved-control:invalid:b_over_a=${value.overallGeomeanBOverA.toFixed(6)}`);
  }
  return {
    overallGeomeanBOverA: value.overallGeomeanBOverA,
    valid: value.valid,
    flaggedScenarioCount: value.flaggedScenarioCount,
    reportPath: value.reportPath.replace(/\\/gu, "/"),
  };
}

// Legacy unlabelled inputs remain historical evidence, never an inferred profile.
function hasProfileEvidence(value) {
  return Object.hasOwn(value.samplingProtocol || {}, "bindingProfile") ||
    Object.hasOwn(value.samplingProtocol || {}, "sameV8VersionRequired") ||
    Object.hasOwn(value.artifacts?.godottsxRuntime || {}, "bindingProfile") ||
    Object.hasOwn(value.artifacts?.godottsxRuntime || {}, "v8BuildVersion") ||
    Object.hasOwn(value.artifacts?.godotjs || {}, "v8BuildVersion") ||
    (value.processPairs || []).some(pair => Object.hasOwn(pair, "bindingProfile") || Object.hasOwn(pair, "jsEngineVersions"));
}

function normalizeV8VersionTag(value) {
  assert.equal(typeof value, "string", "V8 runtime tag must be a string");
  const match = /^v8(?:-|\s+)(\d+\.\d+\.\d+\.\d+)$/i.exec(value.trim());
  assert.ok(match, `Invalid complete V8 runtime tag: ${value}`);
  return match[1];
}

function validateProfileEvidence(value) {
  const profile = value.artifacts.godottsxRuntime.bindingProfile;
  assert.ok(profile === "compact" || profile === "speed", "Canonical binding profile must be explicit");
  assert.equal(value.samplingProtocol.bindingProfile, profile, "Canonical sampling/profile mismatch");
  assert.equal(value.samplingProtocol.sameV8VersionRequired, true, "Same V8 version qualification cannot be disabled");
  for (const engine of ["godottsxRuntime", "godotjs"]) {
    assert.match(value.artifacts[engine].v8BuildVersion, /^\d+\.\d+\.\d+\.\d+$/, `${engine} V8 build version missing`);
    assertSha(value.artifacts[engine].v8VersionHeaderSha256, `${engine} V8 header evidence missing`);
  }
  for (const pair of value.processPairs) {
    assert.equal(pair.bindingProfile, profile, `Mixed binding profile in process ${pair.processIndex}`);
    assert.equal(pair.runtimeArtifactSha256, value.artifacts.godottsxRuntime.artifactSha256,
      `Selected/observed Runtime artifact mismatch in process ${pair.processIndex}`);
    assertPlainObject(pair.jsEngineVersions, "Actual V8 version pair missing");
    normalizeV8VersionTag(pair.jsEngineVersions.godotjs);
    normalizeV8VersionTag(pair.jsEngineVersions.godottsx);
  }
}

function createComparisonQualification(value, expectedProcessPairs) {
  validateProfileEvidence(value);
  const expected = { godottsx: value.artifacts.godottsxRuntime.v8BuildVersion, godotjs: value.artifacts.godotjs.v8BuildVersion };
  const blockers = [];
  if (expected.godottsx !== expected.godotjs) blockers.push("comparison:v8-build-version-mismatch");
  if (value.processPairs.length !== expectedProcessPairs) blockers.push("comparison:actual-version-evidence-incomplete");
  const observed = value.processPairs.map(pair => {
    const versions = { godottsx: normalizeV8VersionTag(pair.jsEngineVersions.godottsx),
      godotjs: normalizeV8VersionTag(pair.jsEngineVersions.godotjs) };
    if (versions.godottsx !== versions.godotjs) blockers.push(`comparison:actual-v8-version-mismatch:process-${pair.processIndex}`);
    for (const engine of ["godottsx", "godotjs"]) {
      if (versions[engine] !== expected[engine]) blockers.push(`comparison:v8-build-runtime-mismatch:${engine}:process-${pair.processIndex}`);
    }
    return { processIndex: pair.processIndex, ...versions };
  });
  return { scope: "same-version-and-selected-artifact", bindingProfile: value.artifacts.godottsxRuntime.bindingProfile,
    buildVersions: expected, actualVersions: observed, passed: blockers.length === 0, blockers };
}

function validateSamplingProtocol(value, input, contractEvidence) {
  assertPlainObject(value, "samplingProtocol");
  assert.equal(value.schema, "godottsx-windows-v8-canonical-independent-process-sampling-v1");
  assert.equal(value.contractSha256, contractEvidence.sha256);
  assert.equal(value.commonHostArtifactSha256, input.artifacts.commonHost.artifactSha256);
  assert.equal(value.runtimeArtifactSha256, input.artifacts.godottsxRuntime.artifactSha256);
  for (const key of [
    "independentProcessPerSample",
    "equivalentScenarioContract",
    "formalArtifactsRequired",
    "perProcessProvenanceRequired",
    "singleFormalProcessPerEngine",
    "rawTimingRequired",
  ]) {
    assert.equal(value[key], true, `samplingProtocol.${key}`);
  }
}

function validateEvidenceTooling(value) {
  assertPlainObject(value, "evidenceTooling");
  assert.deepEqual(Object.keys(value).sort(), [...EVIDENCE_TOOL_IDS].sort(), "evidenceTooling ids");
  for (const id of EVIDENCE_TOOL_IDS) {
    const item = value[id];
    assertPlainObject(item, `evidenceTooling.${id}`);
    assert.equal(typeof item.path, "string", `evidenceTooling.${id}.path`);
    assert.ok(item.path.length > 0 && !path.isAbsolute(item.path), `evidenceTooling.${id}.path must be relative`);
    assertSha(item.sha256, `evidenceTooling.${id}.sha256`);
  }
}

function validateArtifacts(artifacts, contract) {
  assertPlainObject(artifacts.godottsxRuntime, "artifacts.godottsxRuntime");
  const runtime = artifacts.godottsxRuntime;
  assertSha(runtime.artifactSha256, "artifacts.godottsxRuntime.artifactSha256");
  assertSha(runtime.sourceFingerprint, "artifacts.godottsxRuntime.sourceFingerprint");
  assert.equal(runtime.platform, "windows", "artifacts.godottsxRuntime.platform");
  assert.equal(runtime.arch, "x86_64", "artifacts.godottsxRuntime.arch");
  assert.equal(runtime.target, contract.runtime.buildTarget, "artifacts.godottsxRuntime.target");
  assert.equal(runtime.runtimeVariant, contract.runtime.runtimeVariant, "artifacts.godottsxRuntime.runtimeVariant");
  assert.equal(runtime.lifetimeBackend, contract.runtime.lifetimeBackend, "artifacts.godottsxRuntime.lifetimeBackend");
  assert.equal(runtime.testProbes, contract.runtime.testProbes, "artifacts.godottsxRuntime.testProbes");
  assert.equal(runtime.typedHostMode, contract.runtime.typedHostMode, "artifacts.godottsxRuntime.typedHostMode");
  assert.equal(runtime.provenanceVerified, true, "artifacts.godottsxRuntime.provenanceVerified");

  assertPlainObject(artifacts.godotjs, "artifacts.godotjs");
  assert.equal(artifacts.godotjs.sourceCommit, contract.comparator.sourceCommit, "artifacts.godotjs.sourceCommit");
  assertSha(artifacts.godotjs.runtimeArtifactSha256, "artifacts.godotjs.runtimeArtifactSha256");
  assert.equal(artifacts.godotjs.provenanceVerified, true, "artifacts.godotjs.provenanceVerified");

  assertPlainObject(artifacts.commonHost, "artifacts.commonHost");
  assert.equal(artifacts.commonHost.godotVersion, contract.sampling.commonGodotHostVersion, "artifacts.commonHost.godotVersion");
  assert.equal(artifacts.commonHost.target, contract.sampling.commonGodotHostTarget, "artifacts.commonHost.target");
  assertSha(artifacts.commonHost.artifactSha256, "artifacts.commonHost.artifactSha256");
  assert.equal(artifacts.commonHost.usedByBothEngines, true, "artifacts.commonHost.usedByBothEngines");
  assert.equal(artifacts.commonHost.provenanceVerified, true, "artifacts.commonHost.provenanceVerified");
}

function validateProcessPair(pair, contract) {
  assertPlainObject(pair, `processPair.${pair?.processIndex || "unknown"}`);
  assert.ok(Number.isSafeInteger(pair.processIndex) && pair.processIndex > 0, "processIndex must be positive");
  for (const key of [
    "schedulingVerified",
    "singleFormalProcessPerEngine",
    "processLineageVerified",
    "provenanceVerified",
    "commonHostVerified",
  ]) {
    assert.equal(pair[key], true, `processPair.${pair.processIndex}.${key}`);
  }
  validateSourceEvidence(pair.sourceEvidence, pair.processIndex);
  assert.ok(Array.isArray(pair.scenarios), `processPair.${pair.processIndex}.scenarios`);
  assert.ok(Array.isArray(pair.workloads), `processPair.${pair.processIndex}.workloads`);
  validateNamedMeasurements(
    pair.scenarios,
    contract.mechanismFamilies.flatMap(item => item.coreScenarios),
    `processPair.${pair.processIndex}.scenarios`,
  );
  validateNamedMeasurements(
    pair.workloads,
    contract.commercialWorkloads.map(item => item.id),
    `processPair.${pair.processIndex}.workloads`,
    true,
    true,
  );
}

function validateSourceEvidence(value, processIndex) {
  assertPlainObject(value, `processPair.${processIndex}.sourceEvidence`);
  for (const engine of ["godotjs", "godottsx"]) {
    assertPlainObject(value[engine], `processPair.${processIndex}.sourceEvidence.${engine}`);
    for (const kind of ["sample", "rawSample", "log", "provenance"]) {
      const item = value[engine][kind];
      assertPlainObject(item, `processPair.${processIndex}.sourceEvidence.${engine}.${kind}`);
      assert.equal(typeof item.path, "string");
      assert.ok(path.isAbsolute(item.path), `processPair.${processIndex}.${engine}.${kind}.path`);
      assert.ok(Number.isSafeInteger(item.bytes) && item.bytes > 0, `processPair.${processIndex}.${engine}.${kind}.bytes`);
      assertSha(item.sha256, `processPair.${processIndex}.${engine}.${kind}.sha256`);
    }
  }
}

function validateNamedMeasurements(measurements, expectedNames, label, workload = false, allowMissing = false) {
  const actualNames = measurements.map(item => item.name);
  assert.equal(actualNames.length, new Set(actualNames).size, `${label} names must be unique`);
  if (allowMissing) {
    for (const name of actualNames) assert.ok(expectedNames.includes(name), `${label} unexpected name: ${name}`);
  } else {
    assert.deepEqual(actualNames.sort(), [...expectedNames].sort(), `${label} names`);
  }
  for (const item of measurements) {
    assertPlainObject(item, `${label}.${item?.name || "unknown"}`);
    assert.equal(item.observableMatched, true, `${label}.${item.name}.observableMatched`);
    assert.ok(Number.isSafeInteger(item.iterations) && item.iterations > 0, `${label}.${item.name}.iterations`);
    for (const engine of ["godottsx", "godotjs"]) {
      assertPlainObject(item[engine], `${label}.${item.name}.${engine}`);
      for (const key of ["avgNs", "p50Ns", "p95Ns"]) {
        assertPositiveFinite(item[engine][key], `${label}.${item.name}.${engine}.${key}`);
      }
    }
    if (workload) assert.equal(item.contractStaticConstantsVerified, true, `${label}.${item.name}.contractStaticConstantsVerified`);
  }
}

function createScenarioEvidence(pairs, contract, blockers) {
  if (pairs.length === 0) return [];
  const names = contract.mechanismFamilies.flatMap(item => item.coreScenarios);
  return names.map(name => {
    const processRatios = pairs.map(pair => measurementRatio(findMeasurement(pair.scenarios, name)));
    const statistics = ratioStatistics(processRatios.map(item => item.rawRatio));
    const atomicBudget = contract.budgets.atomicCatastrophicRegression;
    const passedAtomic =
      statistics.geometricMean <= atomicBudget.geometricMeanMaximum &&
      statistics.bootstrapUpper <= atomicBudget.bootstrapUpperMaximum;
    if (!passedAtomic) blockers.push(`scenario:${name}:catastrophic-regression`);
    return {
      name,
      processRatios,
      statistics,
      atomicBudget: structuredClone(atomicBudget),
      passedAtomic,
    };
  });
}

function createMechanismFamilyEvidence(pairs, scenarios, contract, blockers) {
  if (pairs.length === 0) return [];
  const scenarioByName = Object.fromEntries(scenarios.map(item => [item.name, item]));
  return contract.mechanismFamilies.map(family => {
    const units = family.id === "packed_array"
      ? Object.entries(family.codecSubfamilies).map(([name, members]) => ({ name, members }))
      : family.coreScenarios.map(name => ({ name, members: [name] }));
    const processRatios = pairs.map((_pair, pairIndex) => {
      const unitRatios = units.map(unit => ({
        name: unit.name,
        rawRatio: geometricMean(unit.members.map(name => scenarioByName[name].processRatios[pairIndex].rawRatio)),
      }));
      return {
        processIndex: pairIndex + 1,
        rawRatio: geometricMean(unitRatios.map(item => item.rawRatio)),
        units: unitRatios,
      };
    });
    const statistics = ratioStatistics(processRatios.map(item => item.rawRatio));
    const budget = contract.budgets[family.budget];
    const speedupLowerBoundGate = typeof budget.bootstrapLowerMinimum === "number";
    const passed = speedupLowerBoundGate
      ? statistics.speedupBootstrapLower >= budget.bootstrapLowerMinimum
      : statistics.geometricMean <= budget.geometricMeanMaximum &&
        statistics.bootstrapUpper <= budget.bootstrapUpperMaximum;
    if (!passed) {
      blockers.push(speedupLowerBoundGate
        ? `family:${family.id}:speedup-below-minimum`
        : `family:${family.id}:budget-exceeded`);
    }
    return {
      id: family.id,
      budgetName: family.budget,
      budget: structuredClone(budget),
      coreScenarios: [...family.coreScenarios],
      aggregation: family.id === "packed_array"
        ? "equal-weight-codec-subfamilies-then-process-bootstrap"
        : "equal-weight-core-scenarios-then-process-bootstrap",
      processRatios,
      statistics,
      passed,
    };
  });
}

function createCommercialWorkloadEvidence(pairs, contract, blockers) {
  if (pairs.length === 0) return [];
  return contract.commercialWorkloads.map(workload => {
    const measurements = pairs.map(pair => pair.workloads.find(item => item.name === workload.id) || null);
    if (measurements.some(item => item === null)) {
      blockers.push(`workload:${workload.id}:evidence-missing`);
      return {
        id: workload.id,
        contract: structuredClone(workload),
        available: false,
        passed: false,
      };
    }
    const processRatios = measurements.map(measurementRatio);
    const statistics = ratioStatistics(processRatios.map(item => item.rawRatio));
    const budget = contract.budgets.commercialWorkload;
    const relativePassed =
      statistics.geometricMean <= budget.geometricMeanMaximum &&
      statistics.bootstrapUpper <= budget.bootstrapUpperMaximum;
    let absolute = null;
    let absolutePassed = true;
    if (workload.id === "frame_mixed") {
      absolute = {
        maximumGodotTSXP50Ns: Math.max(...measurements.map(item => item.godottsx.p50Ns)),
        maximumGodotTSXP95Ns: Math.max(...measurements.map(item => item.godottsx.p95Ns)),
        budget: structuredClone(contract.budgets.frameMixedAbsolute),
      };
      absolutePassed =
        absolute.maximumGodotTSXP50Ns <= absolute.budget.p50NanosecondsMaximum &&
        absolute.maximumGodotTSXP95Ns <= absolute.budget.p95NanosecondsMaximum;
    }
    const passed = relativePassed && absolutePassed;
    if (!relativePassed) blockers.push(`workload:${workload.id}:relative-budget-exceeded`);
    if (!absolutePassed) blockers.push(`workload:${workload.id}:absolute-frame-budget-exceeded`);
    return {
      id: workload.id,
      contract: structuredClone(workload),
      available: true,
      relativeBudget: structuredClone(budget),
      processRatios,
      statistics,
      relativePassed,
      absolute,
      absolutePassed,
      passed,
    };
  });
}

function createLongSessionEvidence(value, input, contract, blockers) {
  if (!value) {
    blockers.push("long-session:evidence-missing");
    return null;
  }
  assert.equal(value.schema, "godottsx-windows-v8-canonical-commercial-long-session-v1");
  assert.equal(value.contractSha256, input.contractSha256);
  assert.equal(value.runtimeArtifactSha256, input.artifacts.godottsxRuntime.artifactSha256);
  assert.equal(value.processCount, contract.longSession.processCount);
  assert.equal(value.cycleCount, contract.longSession.cycleCount);
  assert.ok(Array.isArray(value.workers) && value.workers.length === contract.longSession.processCount);
  const checks = [];
  for (const worker of value.workers) {
    assertPlainObject(worker, "longSession.worker");
    checks.push(
      worker.durationMinutes >= contract.longSession.minimumDurationMinutes,
      worker.maximumWorkingSetPeakBytes <= contract.longSession.maximumWorkingSetPeakBytes,
      worker.maximumPrivateBytesPeakBytes <= contract.longSession.maximumPrivateBytesPeakBytes,
      worker.workingSetMedianDeltaBytes <= contract.longSession.maximumWorkingSetMedianDeltaBytes,
      worker.privateBytesMedianDeltaBytes <= contract.longSession.maximumPrivateBytesMedianDeltaBytes,
      worker.finalActiveRecordCount === contract.longSession.finalActiveRecordCount,
      worker.finalIdentityCount === contract.longSession.finalIdentityCount,
      worker.finalHandleCount === contract.longSession.finalHandleCount,
      worker.finalSignalCount === contract.longSession.finalSignalCount,
      worker.finalScriptRecordCount === contract.longSession.finalScriptRecordCount,
      worker.finalObjectStoreCount === contract.longSession.finalObjectStoreCount,
      worker.teardownClosed === contract.longSession.teardownClosed,
      worker.provenanceVerified === true,
    );
  }
  const passed = checks.every(Boolean);
  if (!passed) blockers.push("long-session:absolute-memory-or-teardown-budget-exceeded");
  return {
    schema: value.schema,
    processCount: value.processCount,
    cycleCount: value.cycleCount,
    workers: structuredClone(value.workers),
    budget: structuredClone(contract.longSession),
    passed,
  };
}

function validateCanonicalCommercialReport(report, options = {}) {
  const contractEvidence = options.contractEvidence || readCanonicalContractForMode(report?.artifacts?.godottsxRuntime?.typedHostMode);
  assertPlainObject(report, "report");
  assert.equal(report.schema, "godottsx-windows-v8-canonical-commercial-report-v1");
  assert.equal(report.contract.sha256, contractEvidence.sha256);
  assert.equal(report.contract.version, contractEvidence.contract.contractVersion);
  assert.equal(report.runtimeModificationAllowed, false);
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.crossPlatformSynchronizationAllowed, false);
  assert.equal(report.requiredProcessPairCount, contractEvidence.contract.sampling.processPairs);
  assert.equal(report.processPairCount, report.processPairs.length);
  if (hasProfileEvidence(report)) {
    const qualification = createComparisonQualification(report, report.requiredProcessPairCount);
    assert.deepEqual(report.comparisonQualification, qualification, "Comparison qualification does not match observed evidence");
    for (const blocker of qualification.blockers) assert.ok(report.blockers.includes(blocker), "Comparison blocker was removed");
    if (!qualification.passed) {
      assert.equal(report.canonicalMechanismMatrixClosed, false);
      assert.equal(report.commercialWorkloadsClosed, false);
    }
  } else {
    assert.equal(Object.hasOwn(report, "comparisonQualification"), false, "Unlabelled legacy report cannot claim modern qualification");
  }
  if (Object.hasOwn(report, "interleavedControl") || Object.hasOwn(report, "measurementValid")) {
    validateInterleavedControl(report.interleavedControl, "report.interleavedControl");
    assert.equal(report.measurementValid, report.interleavedControl.valid, "report.measurementValid mismatch");
    const expectedBlocker = `interleaved-control:invalid:b_over_a=${report.interleavedControl.overallGeomeanBOverA.toFixed(6)}`;
    if (!report.interleavedControl.valid) {
      assert.ok(report.blockers.includes(expectedBlocker), "Interleaved control invalid blocker was removed");
      assert.equal(report.canonicalMechanismMatrixClosed, false);
      assert.equal(report.commercialWorkloadsClosed, false);
      assert.equal(report.windowsCanonicalPerformanceClosed, false);
      assert.equal(report.windowsCanonicalCommercialClosed, false);
    } else {
      assert.equal(
        report.blockers.some(item => item.startsWith("interleaved-control:")),
        false,
        "Valid interleaved control must not carry an interleaved-control blocker",
      );
    }
  }
  if (Object.hasOwn(report, "allowedWorktreeChanges")) {
    validateAllowedWorktreeChanges(report.allowedWorktreeChanges, "report.allowedWorktreeChanges");
  }
  const integrity = report.reportIntegrity;
  assertPlainObject(integrity, "report.reportIntegrity");
  assert.equal(integrity.algorithm, "sha256-canonical-json-without-report-integrity-v1");
  assert.equal(integrity.sha256, createIntegrity(report).sha256, "report integrity sha256 mismatch");
  const expectedPerformanceClosed =
    report.canonicalMechanismMatrixClosed === true &&
    report.commercialWorkloadsClosed === true &&
    report.blockers.every(item => item.startsWith("long-session:"));
  assert.equal(report.windowsCanonicalPerformanceClosed, expectedPerformanceClosed);
  const expectedClosed =
    report.windowsCanonicalPerformanceClosed === true &&
    report.longSessionAbsoluteMemoryClosed === true &&
    report.blockers.length === 0;
  assert.equal(report.windowsCanonicalCommercialClosed, expectedClosed);
  return report;
}

function measurementRatio(item) {
  const rawRatio = item.godottsx.avgNs / item.godotjs.avgNs;
  return {
    godottsx: structuredClone(item.godottsx),
    godotjs: structuredClone(item.godotjs),
    rawRatio,
  };
}

function ratioStatistics(values) {
  assert.ok(values.length >= 5, "ratio statistics require at least five process pairs");
  const geometricMeanRatio = geometricMean(values);
  const bootstrapUpper = bootstrapGeometricMeanUpperBound(values).upperBound;
  return {
    processCount: values.length,
    geometricMean: geometricMeanRatio,
    bootstrapUpper,
    speedupGeometricMean: 1 / geometricMeanRatio,
    speedupBootstrapLower: 1 / bootstrapUpper,
  };
}

function summarizePair(pair) {
  return {
    processIndex: pair.processIndex,
    schedulingVerified: pair.schedulingVerified,
    singleFormalProcessPerEngine: pair.singleFormalProcessPerEngine,
    processLineageVerified: pair.processLineageVerified,
    provenanceVerified: pair.provenanceVerified,
    commonHostVerified: pair.commonHostVerified,
    sourceEvidence: structuredClone(pair.sourceEvidence),
    ...(Object.hasOwn(pair, "bindingProfile") ? { bindingProfile: pair.bindingProfile,
      runtimeArtifactSha256: pair.runtimeArtifactSha256, jsEngineVersions: structuredClone(pair.jsEngineVersions) } : {}),
    scenarioCount: pair.scenarios.length,
    workloadCount: pair.workloads.length,
  };
}

function findMeasurement(items, name) {
  const item = items.find(candidate => candidate.name === name);
  assert.ok(item, `measurement missing: ${name}`);
  return item;
}

function createIntegrity(report) {
  const copy = structuredClone(report);
  delete copy.reportIntegrity;
  return {
    algorithm: "sha256-canonical-json-without-report-integrity-v1",
    sha256: sha256Json(copy),
  };
}

function sha256Json(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

function assertPlainObject(value, label) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${label} must be an object`);
}

function assertPositiveFinite(value, label) {
  assert.ok(typeof value === "number" && Number.isFinite(value) && value > 0, `${label} must be positive`);
}

function assertSha(value, label) {
  assert.match(String(value || ""), SHA256_PATTERN, label);
}

function unique(values) {
  return [...new Set(values)];
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeCanonicalCommercialReport(inputPath, outputPath = DEFAULT_OUTPUT_PATH) {
  const input = readJson(path.resolve(inputPath));
  const report = createCanonicalCommercialReport(input);
  const absoluteOutput = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(absoluteOutput), { recursive: true });
  fs.writeFileSync(absoluteOutput, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { outputPath: absoluteOutput, report };
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--input") options.input = argv[++index];
    else if (argument === "--output") options.output = argv[++index];
    else if (argument === "--validate") options.validate = argv[++index];
    else throw new Error(`unknown_argument:${argument}`);
  }
  return options;
}

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.validate) {
      validateCanonicalCommercialReport(readJson(path.resolve(options.validate)));
      console.log(`Windows V8 canonical 商业报告校验通过：${options.validate}`);
    } else {
      assert.ok(options.input, "--input is required");
      const result = writeCanonicalCommercialReport(options.input, options.output || DEFAULT_OUTPUT_PATH);
      console.log(`Windows V8 canonical 性能/商业分层报告已生成：${path.relative(root, result.outputPath)}`);
      console.log(`Windows V8 canonical 性能准入：${result.report.windowsCanonicalPerformanceClosed ? "闭合" : "未闭合"}`);
      if (!result.report.windowsCanonicalCommercialClosed) {
        console.log(`当前仍阻断：${result.report.blockers.join("；")}`);
      }
    }
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
}

module.exports = {
  EVIDENCE_TOOL_IDS,
  DEFAULT_OUTPUT_PATH,
  createCanonicalCommercialReport,
  normalizeV8VersionTag,
  validateCanonicalCommercialReport,
  writeCanonicalCommercialReport,
};
