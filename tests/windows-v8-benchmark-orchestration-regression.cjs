#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  BENCHMARK_SLOT_PLAN,
  PROCESS_SAMPLE_COUNT,
  createBenchmarkRunPlan,
  resolveBenchmarkSlotPlan,
  runWindowsBenchmark,
} = require("../tools/windows-v8-benchmark-core/run-windows-benchmark.cjs");
const reportWriter = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const {
  CORE_SCENARIOS,
  createBenchmarkSampleIdentity,
  finalizeBenchmarkRunEvidence,
  prepareBenchmarkRunEvidence,
  writeBenchmarkProvenance,
} = reportWriter;
const {
  NATIVE_CONTAINER_CONSTRUCTOR_NAMES,
} = require("../tools/windows-v8-benchmark-core/native-container-constructor-contract.cjs");
const verifyProcessLineageWithBindings = reportWriter.__testOnly?.verifyProcessLineageWithBindings;
assert.equal(typeof createBenchmarkSampleIdentity, "function");
assert.equal(typeof verifyProcessLineageWithBindings, "function");

assert.equal(PROCESS_SAMPLE_COUNT, 5);
assert.deepEqual(BENCHMARK_SLOT_PLAN, [
  ["godotjs", "godottsx"],
  ["godottsx", "godotjs"],
  ["godotjs", "godottsx"],
  ["godottsx", "godotjs"],
  ["godotjs", "godottsx"],
]);
assert.deepEqual(resolveBenchmarkSlotPlan([["godottsx", "godotjs"]]), [["godottsx", "godotjs"]]);
assert.throws(() => resolveBenchmarkSlotPlan([]), /slotPlan length/u);
assert.throws(() => resolveBenchmarkSlotPlan([["godotjs", "godotjs"]]), /slotPlan/u);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-benchmark-orchestration-"));
for (const unsafeRunId of [
  "",
  ".",
  "..",
  "..\\escape",
  "../escape",
  "C:\\absolute-run",
  "\\\\server\\share\\run",
  "CON",
  "nul.json",
  "trailing-dot.",
  "trailing-space ",
]) {
  assert.throws(
    () => createBenchmarkRunPlan({ outputRoot: tempRoot, runId: unsafeRunId }),
    /runId|safe segment|reserved|traversal|absolute/i,
    `unsafe runId must fail closed: ${JSON.stringify(unsafeRunId)}`,
  );
}
const legalRunIdPlan = createBenchmarkRunPlan({ outputRoot: tempRoot, runId: "fixture.Run_2026-07-25" });
assert.equal(legalRunIdPlan.runId, "fixture.Run_2026-07-25");
assert.equal(path.dirname(legalRunIdPlan.runRoot), fs.realpathSync.native(tempRoot));
const realOutputRoot = path.join(tempRoot, "real-output-root");
const reparseOutputRoot = path.join(tempRoot, "reparse-output-root");
fs.mkdirSync(realOutputRoot);
fs.symlinkSync(realOutputRoot, reparseOutputRoot, process.platform === "win32" ? "junction" : "dir");
assert.throws(
  () => createBenchmarkRunPlan({ outputRoot: reparseOutputRoot, runId: "safe-id" }),
  /symlink|reparse/i,
  "outputRoot must reject symlink/reparse aliases before creating runRoot",
);
const plan = createBenchmarkRunPlan({ outputRoot: tempRoot, runId: "20260717-120000-1234" });
assert.equal(plan.slots.length, 5);
assert.equal(plan.godotjs.length, 5);
assert.equal(plan.godottsx.length, 5);
assert.deepEqual(plan.slots.map(slot => slot.launchOrder), BENCHMARK_SLOT_PLAN);
const oneSlotPlan = createBenchmarkRunPlan({
  outputRoot: tempRoot,
  runId: "20260717-one-slot",
  slotPlan: [["godottsx", "godotjs"]],
});
assert.equal(oneSlotPlan.processSampleCount, 1);
assert.deepEqual(oneSlotPlan.slots.map(slot => slot.launchOrder), [["godottsx", "godotjs"]]);
const allProcesses = plan.slots.flatMap(slot => Object.values(slot.engineProcesses));
assert.equal(allProcesses.length, PROCESS_SAMPLE_COUNT * 2);
assert.equal(new Set(allProcesses.map(item => item.outputPath)).size, allProcesses.length);
assert.equal(
  new Set(allProcesses.map(item => item.projectDir)).size,
  allProcesses.length,
  "every benchmark process must own an immutable project directory",
);
for (const slot of plan.slots) {
  for (const engine of ["godotjs", "godottsx"]) {
    const item = slot.engineProcesses[engine];
    assert.equal(item.processIndex, slot.processIndex);
    assert.equal(item.slotIndex, slot.processIndex);
    assert.deepEqual(item.launchOrder, slot.launchOrder);
    assert.match(item.outputPath, new RegExp(`slot-${slot.processIndex}[\\\\/]${engine}[\\\\/]sample\\.json$`));
    assert.equal(item.rawSamplePath, `${item.outputPath}.raw.json`);
    assert.equal(item.logPath, `${item.outputPath}.log`);
    assert.equal(item.provenancePath, `${item.outputPath}.provenance.json`);
    assert.equal(item.projectDir, path.join(item.processDir, "project", "benchmark"));
    assert.equal(path.relative(item.projectDir, item.outputPath).startsWith(`..${path.sep}`), true);
  }
}

const contractFixture = createPrepareEvidenceFixture();
for (const slot of allProcesses) {
  const project = contractFixture.projects[slot.engine];
  const evidence = prepareBenchmarkRunEvidence({
    ...slot,
    command: {
      command: contractFixture.executablePath,
      args: ["--headless", "--path", project.projectDir],
    },
    projectDir: project.projectDir,
    projectSourceRoot: project.projectDir,
    sourcePath: project.sourcePath,
    runnerPath: contractFixture.runnerPath,
    runnerTrustedRoot: contractFixture.root,
    worktreeRoot: contractFixture.root,
    ...(slot.engine === "godottsx" ? { runtimeLibraryKey: "windows.debug.x86_64" } : {}),
  });
  assert.equal(evidence.output.samplePath, "sample.json");
  assert.equal(evidence.output.rawSamplePath, "sample.json.raw.json");
  assert.equal(evidence.output.logPath, "sample.json.log");
  assert.equal(evidence.output.provenancePath, "sample.json.provenance.json");
}

const calls = { godotjs: [], godottsx: [] };
const sampleBindings = { godotjs: [], godottsx: [] };
const callOrder = [];
let comparisonOptions = null;
const written = runWindowsBenchmark({
  platform: "win32",
  outputRoot: tempRoot,
  runId: "20260717-120001-1234",
  runGodotJsBenchmark(options) {
    calls.godotjs.push(options);
    callOrder.push(`godotjs-${options.processIndex}`);
    const result = runFixtureBenchmark("godotjs", options);
    const sample = result.sample;
    sampleBindings.godotjs[options.processIndex - 1] = { sample, absolutePath: options.outputPath };
    return result;
  },
  runGodotTSXBenchmark(options) {
    calls.godottsx.push(options);
    callOrder.push(`godottsx-${options.processIndex}`);
    const result = runFixtureBenchmark("godottsx", options);
    const sample = result.sample;
    sampleBindings.godottsx[options.processIndex - 1] = { sample, absolutePath: options.outputPath };
    return result;
  },
  writeGodotJsCoreComparison(options) {
    comparisonOptions = options;
    return {
      outputPath: options.output,
      report: { coreEvidenceValid: true, coreComparisonNoSlowerObserved: true, blockers: [] },
    };
  },
  validateGodotJsCoreComparison() {
    return true;
  },
});
assert.equal(written.report.coreComparisonNoSlowerObserved, true);
assert.equal(calls.godotjs.length, 5);
assert.equal(calls.godottsx.length, 5);
assert.equal(new Set(calls.godotjs.map(item => item.outputPath)).size, 5);
assert.equal(new Set(calls.godottsx.map(item => item.outputPath)).size, 5);
assert.deepEqual(calls.godotjs.map(item => item.processIndex), [1, 2, 3, 4, 5]);
assert.deepEqual(calls.godottsx.map(item => item.processIndex), [1, 2, 3, 4, 5]);
assert.equal(calls.godottsx.every(item => item.typedHostMode === "public-gdextension"), true);
const officialEditor = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost().commonHost.realPath;
assert.ok(calls.godottsx.every(item => item.godotBin === officialEditor));
assert.deepEqual(callOrder, [
  "godotjs-1",
  "godottsx-1",
  "godottsx-2",
  "godotjs-2",
  "godotjs-3",
  "godottsx-3",
  "godottsx-4",
  "godotjs-4",
  "godotjs-5",
  "godottsx-5",
]);
assert.deepEqual(comparisonOptions.godotjsSamplePaths, calls.godotjs.map(item => item.outputPath));
assert.deepEqual(comparisonOptions.godottsxSamplePaths, calls.godottsx.map(item => item.outputPath));
assert.equal(comparisonOptions.output, written.outputPath);
assert.equal(comparisonOptions.processLineage.schemaVersion, 1);
assert.equal(comparisonOptions.processLineage.slots.length, 5);
assert.deepEqual(comparisonOptions.processLineage.slots.map(slot => slot.launchOrder), BENCHMARK_SLOT_PLAN);
assert.equal(
  comparisonOptions.processLineage.slots.every(slot =>
    Number.isInteger(slot.godotjs.processId) &&
    Number.isInteger(slot.godottsx.processId) &&
    /^[a-f0-9]{64}$/.test(slot.godotjs.sampleIdentity.sha256) &&
    /^[a-f0-9]{64}$/.test(slot.godottsx.sampleIdentity.sha256)
  ),
  true,
);
const verifiedOfficialLineage = verifyProcessLineageWithBindings(
  comparisonOptions.processLineage,
  sampleBindings,
);
assert.equal(verifiedOfficialLineage.verified, true, JSON.stringify(verifiedOfficialLineage.blockers));
assert.deepEqual(verifiedOfficialLineage.blockers, []);

let aaComparisonOptions = null;
runWindowsBenchmark({
  platform: "win32",
  outputRoot: tempRoot,
  runId: "20260717-120002-aa-provenance-mapping",
  provenanceEngineByArm: { godotjs: "godotjs", godottsx: "godotjs" },
  runGodotJsBenchmark(options) {
    return runFixtureBenchmark("godotjs", options);
  },
  runGodotTSXBenchmark(options) {
    const fixtureOptions = { ...options };
    delete fixtureOptions.godotBin;
    delete fixtureOptions.typedHostMode;
    fixtureOptions.engine = "godotjs";
    return runFixtureBenchmark("godotjs", fixtureOptions);
  },
  writeGodotJsCoreComparison(options) {
    aaComparisonOptions = options;
    return { outputPath: options.output, report: { coreEvidenceValid: true, coreComparisonNoSlowerObserved: false, blockers: [] } };
  },
  validateGodotJsCoreComparison() { return true; },
});
assert.equal(aaComparisonOptions.godotjsSamplePaths.length, PROCESS_SAMPLE_COUNT);
assert.equal(aaComparisonOptions.godottsxSamplePaths.length, PROCESS_SAMPLE_COUNT);
assert.equal(
  aaComparisonOptions.processLineage.slots.every(slot =>
    slot.godotjs.provenanceEvidence.engine === "godotjs" &&
    slot.godottsx.provenanceEvidence.engine === "godotjs"
  ),
  true,
);
const oversizedLineage = structuredClone(comparisonOptions.processLineage);
oversizedLineage.slots.push({ ...structuredClone(oversizedLineage.slots[4]), processIndex: 6 });
const oversizedVerification = verifyProcessLineageWithBindings(oversizedLineage, sampleBindings);
assert.equal(oversizedVerification.verified, false);
assert.ok(oversizedVerification.blockers.includes("process-lineage-slot-count:6-of-5"));
const duplicateProcessLineage = structuredClone(comparisonOptions.processLineage);
duplicateProcessLineage.slots[1].processIndex = 1;
const duplicateProcessVerification = verifyProcessLineageWithBindings(duplicateProcessLineage, sampleBindings);
assert.equal(duplicateProcessVerification.verified, false);
assert.ok(duplicateProcessVerification.blockers.includes("process-lineage-duplicate-process-index"));

let runnerFailureCalls = 0;
let runnerFailureError = null;
assert.throws(
  () => runWindowsBenchmark({
    platform: "win32",
    outputRoot: tempRoot,
    runId: "20260717-120005-1234",
    runGodotJsBenchmark() {
      runnerFailureCalls += 1;
      const error = new Error("runner-crashed-before-sample");
      error.failureDiagnostics = {
        schemaVersion: 1,
        kind: "windows-process-scheduling-capture-failure",
        code: "ETIMEDOUT",
        command: "powershell.exe",
        causeMessage: "spawnSync powershell.exe ETIMEDOUT",
        processId: 1234,
        timeoutMs: 10_000,
        policyMode: "apply-and-observe",
        includeAncestry: false,
        includeResources: true,
        providers: ["psapi-get-performance-info"],
      };
      throw error;
    },
    runGodotTSXBenchmark() { throw new Error("must not run after first-engine failure"); },
  }),
  error => {
    runnerFailureError = error;
    return /runner-crashed-before-sample/.test(error.message);
  },
);
assert.equal(runnerFailureCalls, 1, "runner failures must fail immediately");
assert.equal(runnerFailureError.processLineage.slots[0].godotjs, null);
assert.equal(fs.existsSync(runnerFailureError.failureManifestPath), true, "pre-artifact failures must persist an audit manifest");
const failureManifest = JSON.parse(fs.readFileSync(runnerFailureError.failureManifestPath, "utf8"));
assert.equal(path.basename(runnerFailureError.failureManifestPath), "failure-manifest.json");
assert.equal(failureManifest.schemaVersion, 1);
assert.equal(failureManifest.failure.processIndex, 1);
assert.equal(failureManifest.failure.engine, "godotjs");
assert.equal(failureManifest.failure.stage, "runner");
assert.match(failureManifest.failure.error, /runner-crashed-before-sample/);
assert.equal(failureManifest.failure.errorDetails.message, "runner-crashed-before-sample");
assert.match(failureManifest.failure.time, /^\d{4}-\d{2}-\d{2}T/);
assert.deepEqual(failureManifest.failure.diagnostics, runnerFailureError.failureDiagnostics);
assert.deepEqual(
  Object.keys(failureManifest.failure.expectedArtifacts).sort(),
  ["logPath", "outputPath", "provenancePath", "rawSamplePath"],
);
assert.ok(Array.isArray(failureManifest.failure.partialArtifacts));
assert.equal(fs.existsSync(path.join(path.dirname(runnerFailureError.failureManifestPath), "godotjs-core-comparison.json")), false);

assert.throws(
  () => runWindowsBenchmark({
    platform: "win32",
    outputRoot: tempRoot,
    runId: "20260717-120005-json-domain",
    runGodotJsBenchmark(options) {
      const result = runFixtureBenchmark("godotjs", options);
      result.sample.invalidUndefined = undefined;
      return result;
    },
    runGodotTSXBenchmark() { throw new Error("strict JSON-domain rejection must stop the slot"); },
  }),
  /strict json|json domain|undefined/i,
  "runner-returned samples must enter the strict JSON domain before identity or retention",
);

let successfulReportRetentionCalls = 0;
const productionWritten = runWindowsBenchmark({
  platform: "win32",
  outputRoot: tempRoot,
  runId: "20260717-120006-1234",
  retainBenchmarkReportFailure() { successfulReportRetentionCalls += 1; throw new Error("successful reports must not capture failure diagnostics"); },
  runGodotJsBenchmark(options) {
    return runFixtureBenchmark("godotjs", options);
  },
  runGodotTSXBenchmark(options) {
    return runFixtureBenchmark("godottsx", options);
  },
});
assert.equal(productionWritten.report.coreComparisonNoSlowerObserved, true, JSON.stringify(productionWritten.report.blockers));
assert.equal(productionWritten.report.processLineage.verified, true);
assert.equal(productionWritten.report.processLineage.slots.length, 5);
assert.equal(productionWritten.report.reportIntegrity.security, "integrity-seal-not-a-signature");
assert.match(productionWritten.report.reportIntegrity.sha256, /^[a-f0-9]{64}$/);
assert.equal(
  productionWritten.report.inputs.godottsx.processes.every(item => path.isAbsolute(item.absolutePath)),
  true,
);
assert.equal(fs.existsSync(productionWritten.outputPath), true);
assert.equal(fs.existsSync(productionWritten.markdownPath), true);
assert.equal(successfulReportRetentionCalls, 0);

for (const mode of ["write", "validate", "retention-failure", "frozen-error"]) {
  let launches = 0, retentions = 0;
  const primary = Object.assign(new Error(`fixture-${mode}-primary`), { code: "REPORT_ARTIFACT_REBUILD_MISMATCH", stage: "artifact-rebuild" });
  if (mode === "frozen-error") Object.freeze(primary);
  const runId = `fixture-report-failure-${mode}`;
  assert.throws(() => runWindowsBenchmark({
    platform: "win32", outputRoot: tempRoot, runId,
    slotPlan: [["godotjs", "godottsx"]],
    runGodotJsBenchmark(options) { launches += 1; return runFixtureBenchmark("godotjs", options); },
    runGodotTSXBenchmark(options) { launches += 1; return runFixtureBenchmark("godottsx", options); },
    writeGodotJsCoreComparison(options) {
      if (mode === "write") throw primary;
      fs.writeFileSync(options.output, "fixture persisted report, never rewritten");
      return { report: {}, outputPath: options.output };
    },
    validateGodotJsCoreComparison() { throw primary; },
    retainBenchmarkReportFailure(error, runRoot) {
      retentions += 1; assert.equal(error, primary); assert.equal(launches, 2);
      if (mode === "retention-failure") throw Object.assign(new Error("disk full during retention"), { code: "ENOSPC" });
      return reportWriter.__testOnly.retainBenchmarkReportFailureWithHooks(error, runRoot, { platform: "linux" });
    },
  }), error => {
    assert.equal(error, primary, "diagnostic failures must not replace the primary error");
    if (mode === "retention-failure") assert.equal(error.reportFailureDiagnostics.error.code, "ENOSPC");
    return true;
  });
  assert.equal(launches, 2, "a reporting failure cannot replay any mocked runner");
  assert.equal(retentions, 1);
  const runRoot = path.join(tempRoot, runId);
  if (mode !== "write") assert.equal(fs.readFileSync(path.join(runRoot, "godotjs-core-comparison.json"), "utf8"), "fixture persisted report, never rewritten");
  assert.equal(fs.existsSync(path.join(runRoot, "canonical-mechanism-report.json")), false);
}

const divergentHeadFixture = createPrepareEvidenceFixture();
fs.writeFileSync(path.join(divergentHeadFixture.root, "different-head.txt"), "different formal process head\n", "utf8");
runGit(divergentHeadFixture.root, ["add", "different-head.txt"]);
runGit(divergentHeadFixture.root, ["commit", "--quiet", "-m", "different-head"]);
assert.throws(
  () => runWindowsBenchmark({
    platform: "win32",
    outputRoot: tempRoot,
    runId: "20260717-120007-divergent-head",
    runGodotJsBenchmark(options) {
      if (options.processIndex === 1) {
        return runFixtureBenchmark("godotjs", options, divergentHeadFixture);
      }
      return runFixtureBenchmark("godotjs", options, contractFixture);
    },
    runGodotTSXBenchmark(options) {
      return runFixtureBenchmark("godottsx", options, contractFixture);
    },
  }),
  /source-commit|worktree.*head|head.*mismatch/i,
  "formal processes from different verified worktree HEADs must block the final report",
);

const occupiedRunId = "20260717-120002-1234";
fs.mkdirSync(path.join(tempRoot, occupiedRunId), { recursive: true });
assert.throws(
  () => runWindowsBenchmark({
    platform: "win32",
    outputRoot: tempRoot,
    runId: occupiedRunId,
    runGodotJsBenchmark() { throw new Error("must not run"); },
    runGodotTSXBenchmark() { throw new Error("must not run"); },
  }),
  /already exists|refus.*overwrit/i,
);

console.log("Windows V8 benchmark core orchestration regression passed.");

function benchmarkSample(engine, options) {
  const scenarios = CORE_SCENARIOS.map((name, index) => benchmarkScenario(
    name,
    engine === "godottsx" ? 4000 + index * 10 : 5000 + index * 10,
  ));
  return {
    schemaVersion: 1,
    engine,
    processId: (engine === "godotjs" ? 100000 : 200000) + options.processIndex,
    sampleSource: "measured-same-device-benchmark",
    platform: "windows-x64",
    godotVersion: "4.6.2",
    jsEngine: "v8",
    jsEngineVersion: "v8 12.4.254.21",
    buildType: "release",
    clockSource: "godot.Time.get_ticks_usec",
    timingBoundary: "scenario-run-only-cleanup-outside",
    measurementOrder: "round-robin-rotating-start-v1",
    measurementProtocol: {
      name: "round-robin-rotating-start-v1",
      warmupRounds: 20,
      sampleRounds: 20,
      iterationMultiplier: 1,
      cleanupBoundary: "outside-timed-scenario-run",
    },
    observableSink: benchmarkObservableSink(CORE_SCENARIOS.length),
    coreObservableSink: benchmarkObservableSink(CORE_SCENARIOS.length),
    device: {
      os: "Windows 11",
      cpu: "fixture-cpu",
      gpu: "fixture-gpu",
      runtimeClass: "godot-v8-native",
    },
    ...(engine === "godottsx" ? {
      nativeContainerConstructors: normalizedNativeContainerIdentity(),
      runtimeMetrics: benchmarkRuntimeMetrics(),
    } : {}),
    scenarios,
    payload: `${engine}:process-${options.processIndex}`,
  };
}

function runFixtureBenchmark(engine, options, fixture = contractFixture) {
  const project = fixture.projects[engine];
  const command = {
    command: fixture.executablePath,
    args: ["--headless", "--path", project.projectDir],
  };
  const evidenceOptions = {
    ...options,
    command,
    projectDir: project.projectDir,
    projectSourceRoot: project.projectDir,
    sourcePath: project.sourcePath,
    runnerPath: fixture.runnerPath,
    runnerTrustedRoot: fixture.root,
    worktreeRoot: fixture.root,
    ...(engine === "godottsx" ? { runtimeLibraryKey: "windows.debug.x86_64" } : {}),
  };
  const preRunEvidence = prepareBenchmarkRunEvidence(evidenceOptions);
  const sample = benchmarkSample(engine, options);
  const second = String(options.processIndex).padStart(2, "0");
  const startedAt = `2026-07-17T00:00:${second}.000Z`;
  const finishedAt = `2026-07-17T00:01:${second}.000Z`;
  sample.processScheduling = createSyntheticBenchmarkProcessScheduling(
    sample.processId,
    startedAt,
    finishedAt,
  );
  const rawSample = structuredClone(sample);
  if (engine === "godottsx") rawSample.nativeContainerConstructors = rawNativeContainerIdentity();
  fs.writeFileSync(options.rawSamplePath, `${JSON.stringify(rawSample, null, 2)}\n`, "utf8");
  const runBoundary = finalizeBenchmarkRunEvidence(evidenceOptions, preRunEvidence);
  const scheduling = createSyntheticSchedulingEvidence({
    processId: sample.processId,
    startedAt,
    finishedAt,
    rawSamplePath: options.rawSamplePath,
    runBoundary,
  });
  fs.writeFileSync(options.outputPath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
  fs.writeFileSync(options.logPath, `${engine}:process-${options.processIndex}\n`, "utf8");
  const runtimeArtifactPath = engine === "godottsx"
    ? path.join(project.projectDir, "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll")
    : undefined;
  writeBenchmarkProvenance({
    engine,
    samplePath: options.outputPath,
    rawSamplePath: options.rawSamplePath,
    logPath: options.logPath,
    provenancePath: options.provenancePath,
    sourcePath: project.sourcePath,
    executablePath: fixture.executablePath,
    runnerPath: fixture.runnerPath,
    runtimeArtifactPath,
    processId: sample.processId,
    processIndex: options.processIndex,
    command: [command.command, ...command.args],
    startedAt,
    finishedAt,
    exitCode: 0,
    runBoundary,
    scheduling,
  });
  return {
    outputPath: options.outputPath,
    rawSamplePath: options.rawSamplePath,
    logPath: options.logPath,
    provenancePath: options.provenancePath,
    sample,
  };
}

function createSyntheticBenchmarkProcessScheduling(processId, startedAt, finishedAt) {
  const supervisorProcessId = processId + 1000000;
  const observed = observedAt => ({
    processId,
    processorAffinityMask: "0x8",
    priorityClass: "High",
    observedAt,
    source: "windows-get-process",
    ancestorProcessIds: [supervisorProcessId],
  });
  return {
    pre: observed(startedAt),
    post: observed(finishedAt),
  };
}

function createSyntheticSchedulingEvidence({ processId, startedAt, finishedAt, rawSamplePath, runBoundary }) {
  const rawStat = fs.statSync(rawSamplePath, { bigint: true });
  const rawSha256 = sha256File(rawSamplePath);
  const supervisorProcessId = processId + 1000000;
  const observed = (targetProcessId, observedAt) => ({
    processId: targetProcessId,
    processorAffinityMask: "0x8",
    priorityClass: "High",
    observedAt,
    source: "windows-get-process",
    ancestorProcessIds: targetProcessId === processId ? [supervisorProcessId] : [],
  });
  return {
    schemaVersion: 3,
    platform: "windows",
    policy: {
      processorAffinityMask: "0x8",
      priorityClass: "High",
    },
    spawnProcessId: supervisorProcessId,
    job: {
      root: {
        processId,
        creationTimeFileTime: "134296000000000000",
        imagePath: runBoundary.pre.command.executableRealPath,
        imageSha256: runBoundary.pre.executable.sha256,
      },
      membershipProof: {
        method: "IsProcessInJob(original-process-handle)",
        verified: true,
      },
      drain: {
        method: "QueryInformationJobObject.ActiveProcesses",
        reachedZero: true,
      },
      completionDiagnostics: {
        deliveryGuaranteed: false,
        observedNewProcessIds: [processId],
        observedActiveProcessZero: false,
      },
    },
    rawArtifact: {
      contentProducer: {
        processId,
        equalsJobRoot: true,
      },
      fileWriter: {
        role: "windows-job-supervisor",
      },
      transport: {
        protocol: "named-pipe-raw-stream-v1",
        challengeSha256: crypto.createHash("sha256").update(`${processId}:${rawSha256}`).digest("hex"),
      },
      file: {
        bytes: Number(rawStat.size),
        sha256: rawSha256,
        fileId: `${rawStat.dev.toString(16).padStart(8, "0")}:${rawStat.ino.toString(16).padStart(16, "0")}`,
        flushed: true,
      },
    },
    controller: {
      pre: observed(process.pid, startedAt),
      post: observed(process.pid, finishedAt),
    },
    benchmarkProcess: createSyntheticBenchmarkProcessScheduling(processId, startedAt, finishedAt),
  };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function benchmarkScenario(name, avgNs) {
  const iterations = 20000;
  return {
    name,
    iterations,
    avgNs,
    p50Ns: avgNs,
    p95Ns: avgNs,
    maxNs: avgNs,
    sampleRounds: 20,
    samplesNs: Array(20).fill(avgNs),
    allocBytesPerOp: null,
    peakMemoryBytes: null,
    observableResult: name === "property_get_set" ? Math.floor(iterations / 2) * 3 : iterations,
    ...(name === "method_call" ? { methodChildCount: 1 } : {}),
    ...(name === "property_get_set" ? { finalProcessMode: 3 } : {}),
    ...(name === "signal_callback" ? {
      signalCallbackInvocationCount: iterations,
      nativeSignalConnectionCount: 1,
      signalConnectedQueryCount: 40,
      signalConnectAttemptCount: 1,
      nativeSignalConnectionCreateCount: 1,
    } : {}),
  };
}

function benchmarkObservableSink(scenarioCount) {
  return {
    type: "int32",
    algorithm: "imul-xor-signed-safe-integer-v2",
    value: 123456789,
    foldCount: scenarioCount * 40,
  };
}

function benchmarkRuntimeMetrics() {
  return {
    reliable: true,
    source: "GodotTSXRuntime.get_runtime_health/get_variant_cell_store_report",
    wrapperAllocationCount: 11101,
    nativeCellCreateCount: 0,
    releaseQueueDrainCount: 40,
    reservedRecordCount: 37,
    awaitingGcReleaseCount: 5,
    recordAllocationCount: 11,
    recordReuseCount: 11090,
    gcEnqueueCount: 40,
    drainedRecordCount: 35,
    engineTypedHostMode: "engine-typed-host-required",
    engineTypedHostRequired: true,
    engineTypedHostProbeEnabled: true,
    engineTypedHostAvailable: true,
    engineTypedHostAbiValid: true,
    engineTypedHostSatisfied: true,
    engineTypedHostCapabilities: 511,
    engineTypedHostResolveSuccessCount: 32,
    engineTypedHostResolveRejectCount: 0,
    engineTypedHostCallSuccessCount: 20000,
    engineTypedHostCallRejectCount: 0,
  };
}

function normalizedNativeContainerIdentity() {
  return {
    names: [...NATIVE_CONTAINER_CONSTRUCTOR_NAMES],
    identityByName: Object.fromEntries(NATIVE_CONTAINER_CONSTRUCTOR_NAMES.map(name => [name, true])),
    allRawFactoryIdentity: true,
  };
}

function rawNativeContainerIdentity() {
  return {
    registryProperty: "__godottsxNativeContainerFactoriesV2",
    constructors: Object.fromEntries(NATIVE_CONTAINER_CONSTRUCTOR_NAMES.map(name => [name, true])),
    allRawFactoryIdentity: true,
  };
}

function createPrepareEvidenceFixture() {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-benchmark-output-contract-"));
  runGit(fixtureRoot, ["init", "--quiet"]);
  runGit(fixtureRoot, ["config", "user.email", "godottsx-test@example.invalid"]);
  runGit(fixtureRoot, ["config", "user.name", "GodotTSX Test"]);
  const executablePath = path.join(fixtureRoot, "benchmark.exe");
  const runnerPath = path.join(fixtureRoot, "runner.cjs");
  fs.writeFileSync(executablePath, "benchmark-executable", "utf8");
  fs.writeFileSync(runnerPath, "module.exports = {};\n", "utf8");
  const projects = {};
  for (const engine of ["godotjs", "godottsx"]) {
    const projectDir = path.join(fixtureRoot, `${engine}-project`);
    const sourcePath = path.join(projectDir, "benchmark-source.js");
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, "project.godot"), "config_version=5\n", "utf8");
    fs.writeFileSync(sourcePath, `${engine}-source\n`, "utf8");
    stageSyntheticBenchmarkEvidenceExtension(projectDir);
    if (engine === "godottsx") {
      const addonRoot = path.join(projectDir, "addons", "godottsx_runtime");
      const runtimePath = path.join(addonRoot, "bin", "windows", "debug", "godottsx_runtime.dll");
      fs.mkdirSync(path.dirname(runtimePath), { recursive: true });
      fs.writeFileSync(runtimePath, "godottsx-runtime", "utf8");
      fs.writeFileSync(
        path.join(addonRoot, "godottsx_runtime.gdextension"),
        '[configuration]\nentry_symbol = "godottsx_library_init"\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"\n',
        "utf8",
      );
    }
    projects[engine] = { projectDir, sourcePath };
  }
  runGit(fixtureRoot, ["add", "."]);
  runGit(fixtureRoot, ["commit", "--quiet", "-m", "fixture"]);
  return { root: fixtureRoot, executablePath, runnerPath, projects };
}

function stageSyntheticBenchmarkEvidenceExtension(projectDir) {
  const addonRoot = path.join(projectDir, "addons", "godottsx_benchmark_evidence");
  const descriptorPath = path.join(addonRoot, "godottsx_benchmark_evidence.gdextension");
  const libraryPath = path.join(
    addonRoot,
    "bin",
    "windows",
    "release",
    "godottsx_benchmark_evidence.dll",
  );
  fs.mkdirSync(path.dirname(libraryPath), { recursive: true });
  fs.writeFileSync(
    descriptorPath,
    '[configuration]\nentry_symbol = "godottsx_benchmark_evidence_library_init"\n\n[libraries]\nwindows.release.x86_64 = "res://addons/godottsx_benchmark_evidence/bin/windows/release/godottsx_benchmark_evidence.dll"\n',
    "utf8",
  );
  fs.writeFileSync(libraryPath, "synthetic-benchmark-evidence-extension", "utf8");
}

function runGit(cwd, args) {
  const result = childProcess.spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
