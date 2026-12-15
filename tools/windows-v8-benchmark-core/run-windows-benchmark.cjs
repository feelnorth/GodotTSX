#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { runGodotJsBenchmark } = require("./godotjs-runner.cjs");
const { runGodotTSXBenchmark } = require("./godottsx-runner.cjs");
const {
  evaluateE1InterleavedControl,
  runInterleavedE1GroupSync,
  stageNonGodotHostExecutable,
  verifyHostExecutableUnchanged,
} = require("./interleaved-e1-group-runner.cjs");
const {
  createBenchmarkSampleIdentity,
  assertStrictJsonDomain,
  deriveBenchmarkArtifactPaths,
  validateBenchmarkProvenanceArtifact,
  validateGodotJsCoreComparison,
  writeGodotJsCoreComparison,
  serializeBenchmarkFailure,
  retainBenchmarkReportFailure,
} = require("./report-writer.cjs");

const root = path.resolve(__dirname, "..", "..");
const { inspectCurrentValidationHost } = require("../../tests/helpers/v8-validation-host.cjs");
const PROCESS_SAMPLE_COUNT = 5;
const BENCHMARK_SLOT_PLAN = Object.freeze([
  Object.freeze(["godotjs", "godottsx"]),
  Object.freeze(["godottsx", "godotjs"]),
  Object.freeze(["godotjs", "godottsx"]),
  Object.freeze(["godottsx", "godotjs"]),
  Object.freeze(["godotjs", "godottsx"]),
]);
const DEFAULT_OUTPUT_ROOT = path.join(root, ".generated-checks", "windows-v8-benchmark-core", "runs");
const FAILURE_MANIFEST_NAME = "failure-manifest.json";
const PROCESS_MANIFEST_NAME = "orchestration-processes.json";
const MAX_RUN_ID_LENGTH = 128;
const WINDOWS_RESERVED_SEGMENT = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function createBenchmarkRunPlan(options = {}) {
  const outputRoot = canonicalOutputRoot(options.outputRoot || DEFAULT_OUTPUT_ROOT);
  const runId = options.runId === undefined ? createRunId() : validateRunId(options.runId);
  const runRoot = path.resolve(outputRoot, runId);
  assertPathWithin(outputRoot, runRoot, "benchmark runRoot");
  const slotPlan = resolveBenchmarkSlotPlan(options.slotPlan);
  const slots = slotPlan.map((launchOrder, slotIndex) => {
    const processIndex = slotIndex + 1;
    const engineProcesses = {};
    for (const engine of ["godotjs", "godottsx"]) {
      const processDir = path.join(runRoot, `slot-${processIndex}`, engine);
      const artifacts = deriveBenchmarkArtifactPaths(path.join(processDir, "sample.json"));
      engineProcesses[engine] = {
        engine,
        processIndex,
        slotIndex: processIndex,
        launchOrder: [...launchOrder],
        processDir,
        projectDir: path.join(processDir, "project", "benchmark"),
        ...artifacts,
      };
    }
    return {
      processIndex,
      slotIndex: processIndex,
      launchOrder: [...launchOrder],
      engineProcesses,
    };
  });
  return {
    outputRoot,
    runId,
    runRoot,
    reportPath: path.join(runRoot, "godotjs-core-comparison.json"),
    processManifestPath: path.join(runRoot, PROCESS_MANIFEST_NAME),
    failureManifestPath: path.join(runRoot, FAILURE_MANIFEST_NAME),
    processSampleCount: slots.length,
    slots,
    godotjs: slots.map(slot => slot.engineProcesses.godotjs),
    godottsx: slots.map(slot => slot.engineProcesses.godottsx),
  };
}

function runWindowsBenchmark(options = {}) {
  if ((options.platform || process.platform) !== "win32") {
    throw new Error("Windows benchmark orchestration only supports Windows.");
  }

  const plan = createBenchmarkRunPlan(options);
  if (fs.existsSync(plan.runRoot)) {
    throw new Error(`Benchmark run directory already exists; refusing to overwrite: ${plan.runRoot}`);
  }
  fs.mkdirSync(plan.runRoot, { recursive: true });
  verifyCreatedRunRoot(plan);
  const runners = {
    godotjs: options.runGodotJsBenchmark || runGodotJsBenchmark,
    godottsx: options.runGodotTSXBenchmark || runGodotTSXBenchmark,
  };
  const writeComparison = options.writeGodotJsCoreComparison || writeGodotJsCoreComparison;
  const validateComparison = options.validateGodotJsCoreComparison || validateGodotJsCoreComparison;
  const processLineage = plan.slots.map(slot => ({
    processIndex: slot.processIndex,
    launchOrder: [...slot.launchOrder],
    godotjs: null,
    godottsx: null,
  }));
  const results = { godotjs: [], godottsx: [] };
  let interleavedControl = null;
  let interleavedControlPath = null;

  let godottsxHost = options.godottsxEngineTypedHostGodotBin;
  if (options.interleavedGroupOptions?.enabled === true) {
    const interleavedOpts = options.interleavedGroupOptions;
    const hostStageDir = path.resolve(interleavedOpts.hostStageDir || path.join(plan.outputRoot, "..", "hosts"));
    const stagedHost = stageNonGodotHostExecutable(
      interleavedOpts.commonHostPath,
      interleavedOpts.expectedHostSha256,
      hostStageDir,
      "e1_common_host_v8136shared.exe",
    );
    const controlPairs = [];
    for (const slot of plan.slots) {
      const lineage = processLineage[slot.processIndex - 1];
      const slotDir = path.join(plan.runRoot, `slot-${slot.processIndex}`);
      const controlDir = path.join(slotDir, "godotjs-control");
      const controlArtifacts = deriveBenchmarkArtifactPaths(path.join(controlDir, "sample.json"));
      const controlPlan = {
        engine: "godotjs",
        processIndex: slot.processIndex,
        slotIndex: slot.processIndex,
        launchOrder: [...slot.launchOrder],
        processDir: controlDir,
        projectDir: path.join(controlDir, "project", "benchmark"),
        ...controlArtifacts,
      };
      for (const dir of [
        slot.engineProcesses.godotjs.processDir,
        controlPlan.processDir,
        slot.engineProcesses.godottsx.processDir,
      ]) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let failureStage = "runner";
      let failingPlan = slot.engineProcesses.godotjs;
      try {
        verifyHostExecutableUnchanged(stagedHost, "e1-common-host pre-slot");
        const groupOutcome = runInterleavedE1GroupSync({
          groupIndex: slot.processIndex - 1,
          coordinationDir: path.join(slotDir, "interleave-coordination"),
          hostChecks: [{ label: "e1-common-host", ...stagedHost }],
          arms: [
            {
              id: "godotjs-a",
              kind: "godotjs",
              runnerOptions: {
                ...slot.engineProcesses.godotjs,
                godotBin: stagedHost.executablePath,
                buildType: interleavedOpts.buildType,
              },
            },
            {
              id: "godotjs-b",
              kind: "godotjs",
              runnerOptions: {
                ...controlPlan,
                godotBin: stagedHost.executablePath,
                buildType: interleavedOpts.buildType,
              },
            },
            {
              id: "godottsx",
              kind: "godottsx",
              runnerOptions: {
                ...slot.engineProcesses.godottsx,
                godotBin: stagedHost.executablePath,
                buildType: interleavedOpts.buildType,
                typedHostMode: interleavedOpts.typedHostMode || "public-gdextension",
                runtimeArtifactPath: interleavedOpts.runtimeArtifactPath,
                expectedRuntimeArtifactSha256: interleavedOpts.expectedRuntimeArtifactSha256,
                expectedTestProbes: false,
                bindingProfile: interleavedOpts.bindingProfile,
                directEngineCalls: interleavedOpts.directEngineCalls === true,
                env: {
                  GODOTTSX_ENGINE_TYPED_HOST_MODE: interleavedOpts.typedHostMode || "public-gdextension",
                },
              },
            },
          ],
        });
        verifyHostExecutableUnchanged(stagedHost, "e1-common-host post-slot");

        const armChecks = [
          { armId: "godotjs-a", engine: "godotjs", processPlan: slot.engineProcesses.godotjs, recordInLineage: true },
          { armId: "godotjs-b", engine: "godotjs", processPlan: controlPlan, recordInLineage: false },
          { armId: "godottsx", engine: "godottsx", processPlan: slot.engineProcesses.godottsx, recordInLineage: true },
        ];
        const loadedSamples = {};
        for (const check of armChecks) {
          failingPlan = check.processPlan;
          const armSummary = groupOutcome.arms[check.armId];
          failureStage = "runner-result-path-binding";
          if (!armSummary || path.resolve(armSummary.outputPath) !== check.processPlan.outputPath) {
            throw new Error(
              `Benchmark runner returned a non-canonical output path for ${check.armId} process-${slot.processIndex}`,
            );
          }
          const sample = JSON.parse(fs.readFileSync(check.processPlan.outputPath, "utf8"));
          failureStage = "runner-result-json-domain";
          assertStrictJsonDomain(sample, `${check.armId} process-${slot.processIndex} runner sample`);
          if (typeof interleavedOpts.onArmSample === "function") {
            interleavedOpts.onArmSample(check.engine, sample, check.armId);
          }
          failureStage = "provenance";
          const provenance = validateBenchmarkProvenanceArtifact(
            check.processPlan.outputPath,
            resolveProvenanceEngine(options.provenanceEngineByArm, check.engine),
            slot.processIndex,
          );
          assert.equal(provenance.details.executable?.sha256, interleavedOpts.expectedHostSha256);
          loadedSamples[check.armId] = sample;
          if (check.recordInLineage) {
            lineage[check.engine] = {
              engine: check.engine,
              processIndex: slot.processIndex,
              outputPath: check.processPlan.outputPath,
              rawSamplePath: check.processPlan.rawSamplePath,
              logPath: check.processPlan.logPath,
              provenancePath: check.processPlan.provenancePath,
              processId: sample.processId,
              sampleIdentity: createBenchmarkSampleIdentity(sample),
              provenanceVerification: {
                verified: true,
                provenancePath: provenance.provenancePath,
                provenanceFile: structuredClone(provenance.provenanceFile),
              },
              provenanceEvidence: structuredClone(provenance.details),
            };
            results[check.engine][slot.processIndex - 1] = {
              outputPath: check.processPlan.outputPath,
              rawSamplePath: check.processPlan.rawSamplePath,
              logPath: check.processPlan.logPath,
              provenancePath: check.processPlan.provenancePath,
              sample,
            };
          }
        }
        controlPairs.push({
          processIndex: slot.processIndex,
          cpuBusyPercent: groupOutcome.cpuBusyPercent,
          elapsedMs: groupOutcome.elapsedMs,
          maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
          aSample: loadedSamples["godotjs-a"],
          bSample: loadedSamples["godotjs-b"],
          aPath: slot.engineProcesses.godotjs.outputPath,
          bPath: controlPlan.outputPath,
        });
      } catch (error) {
        const failureManifestPath = writeFailureManifest(plan, failingPlan, {
          stage: failureStage,
          error,
          includeStack: options.includeFailureStack === true,
        });
        writeProcessManifest(plan, processLineage);
        error.processFailure = {
          engine: failingPlan.engine,
          processIndex: slot.processIndex,
          outputPath: failingPlan.outputPath,
          error: error && error.message ? error.message : String(error),
        };
        error.processLineage = createProcessLineageEnvelope(processLineage, plan.runRoot);
        error.processManifestPath = plan.processManifestPath;
        error.failureManifestPath = failureManifestPath;
        throw error;
      }
      writeProcessManifest(plan, processLineage);
    }
    interleavedControl = evaluateE1InterleavedControl(controlPairs);
    interleavedControlPath = path.join(plan.runRoot, "interleaved-control-report.json");
    atomicWriteJson(interleavedControlPath, interleavedControl);
  } else for (const slot of plan.slots) {
    const lineage = processLineage[slot.processIndex - 1];
    for (const engine of slot.launchOrder) {
      const processPlan = slot.engineProcesses[engine];
      fs.mkdirSync(processPlan.processDir, { recursive: true });
      let failureStage = "runner";
      try {
        const runnerOptions = engine === "godottsx"
          ? {
              ...processPlan,
              godotBin: path.resolve(
                godottsxHost ??= inspectCurrentValidationHost().commonHost.realPath,
              ),
              typedHostMode: options.typedHostMode || "public-gdextension",
            }
          : processPlan;
        const result = runners[engine](runnerOptions);
        failureStage = "runner-result-json-domain";
        assertStrictJsonDomain(result?.sample, `${engine} process-${slot.processIndex} runner sample`);
        failureStage = "runner-result-path-binding";
        if (!result || path.resolve(result.outputPath) !== processPlan.outputPath) {
          throw new Error(`Benchmark runner returned a non-canonical output path for ${engine} process-${slot.processIndex}`);
        }
        failureStage = "provenance";
        const provenance = validateBenchmarkProvenanceArtifact(
          processPlan.outputPath,
          resolveProvenanceEngine(options.provenanceEngineByArm, engine),
          slot.processIndex,
        );
        lineage[engine] = {
          engine,
          processIndex: slot.processIndex,
          outputPath: processPlan.outputPath,
          rawSamplePath: processPlan.rawSamplePath,
          logPath: processPlan.logPath,
          provenancePath: processPlan.provenancePath,
          processId: result.sample.processId,
          sampleIdentity: createBenchmarkSampleIdentity(result.sample),
          provenanceVerification: {
            verified: true,
            provenancePath: provenance.provenancePath,
            provenanceFile: structuredClone(provenance.provenanceFile),
          },
          provenanceEvidence: structuredClone(provenance.details),
        };
        results[engine][slot.processIndex - 1] = result;
      } catch (error) {
        const failureManifestPath = writeFailureManifest(plan, processPlan, {
          stage: failureStage,
          error,
          includeStack: options.includeFailureStack === true,
        });
        writeProcessManifest(plan, processLineage);
        error.processFailure = {
          engine,
          processIndex: slot.processIndex,
          outputPath: processPlan.outputPath,
          error: error && error.message ? error.message : String(error),
        };
        error.processLineage = createProcessLineageEnvelope(processLineage, plan.runRoot);
        error.processManifestPath = plan.processManifestPath;
        error.failureManifestPath = failureManifestPath;
        throw error;
      }
      writeProcessManifest(plan, processLineage);
    }
  }

  let written;
  try {
    written = writeComparison({
      godotjsSamplePaths: results.godotjs.map(item => item.outputPath),
      godottsxSamplePaths: results.godottsx.map(item => item.outputPath),
      processLineage: createProcessLineageEnvelope(processLineage, plan.runRoot),
      output: plan.reportPath,
    });
    validateComparison(written.report);
    if (written.report.coreEvidenceValid !== true) {
      throw new Error(`Windows V8 benchmark core evidence invalid: ${(written.report.blockers || []).join(", ")}`);
    }
  } catch (error) {
    // All runners have already finished. This records failure only, without
    // replaying a process, rebuilding samples or relaxing any report check.
    let diagnostic;
    try {
      diagnostic = (options.retainBenchmarkReportFailure || retainBenchmarkReportFailure)(error, plan.runRoot);
    } catch (retentionError) {
      diagnostic = { status: "failed", diagnosticOnly: true, formalAcceptanceRestored: false, error: serializeBenchmarkFailure(retentionError) };
    }
    // A frozen/non-Error rejection still has to remain the primary failure.
    try { if (error && typeof error === "object") error.reportFailureDiagnostics = diagnostic; } catch (_attachmentError) { /* retain the original rejection */ }
    throw error;
  }

  if (interleavedControl) {
    written.interleavedControl = interleavedControl;
    written.interleavedControlPath = interleavedControlPath;
  }
  console.log(`Windows V8 基础样本报告：${path.relative(root, written.outputPath)}`);
  return written;
}

function resolveProvenanceEngine(mapping, arm) {
  if (mapping === undefined) return arm;
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    throw new TypeError("provenanceEngineByArm must be an object");
  }
  const engine = mapping[arm];
  if (!["godotjs", "godottsx"].includes(engine)) {
    throw new Error(`invalid provenance engine mapping for ${arm}: ${engine}`);
  }
  return engine;
}

function writeProcessManifest(plan, processLineage) {
  atomicWriteJson(plan.processManifestPath, {
    schemaVersion: 1,
    runId: plan.runId,
    processSampleCount: plan.processSampleCount,
    processLineage: createProcessLineageEnvelope(processLineage, plan.runRoot),
  });
}

function resolveBenchmarkSlotPlan(value) {
  if (value === undefined) return BENCHMARK_SLOT_PLAN.map(order => [...order]);
  assert.ok(Array.isArray(value) && value.length >= 1 && value.length <= 16, "benchmark slotPlan length");
  return value.map((order, index) => {
    assert.ok(Array.isArray(order), `benchmark slotPlan ${index + 1}`);
    assert.deepEqual(new Set(order), new Set(["godotjs", "godottsx"]), `benchmark slotPlan ${index + 1} arms`);
    assert.equal(order.length, 2, `benchmark slotPlan ${index + 1} length`);
    return [...order];
  });
}

function validateRunId(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_RUN_ID_LENGTH) {
    throw new Error("Benchmark runId must be a non-empty safe segment no longer than 128 characters.");
  }
  if (value === "." || value === ".." || !/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new Error(`Benchmark runId must be one safe path segment: ${value}`);
  }
  if (/[. ]$/.test(value) || WINDOWS_RESERVED_SEGMENT.test(value)) {
    throw new Error(`Benchmark runId uses a Windows-reserved or trailing-dot/space segment: ${value}`);
  }
  return value;
}

function canonicalOutputRoot(value) {
  const resolved = path.resolve(value);
  fs.mkdirSync(resolved, { recursive: true });
  assertNoReparsePath(resolved, "benchmark outputRoot");
  const realPath = fs.realpathSync.native(resolved);
  const stat = fs.lstatSync(resolved);
  if (!stat.isDirectory()) throw new Error(`Benchmark outputRoot is not a directory: ${resolved}`);
  return realPath;
}

function verifyCreatedRunRoot(plan) {
  assertPathWithin(plan.outputRoot, plan.runRoot, "benchmark runRoot");
  assertNoReparsePath(plan.runRoot, "benchmark runRoot");
  const realPath = fs.realpathSync.native(plan.runRoot);
  if (normalizePath(realPath) !== normalizePath(plan.runRoot)) {
    throw new Error(`Benchmark runRoot changed identity or traversed a reparse point: ${plan.runRoot}`);
  }
}

function assertNoReparsePath(targetPath, label) {
  const resolved = path.resolve(targetPath);
  const parsed = path.parse(resolved);
  let current = parsed.root;
  for (const segment of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error(`${label} contains a symlink or reparse point: ${current}`);
  }
}

function assertPathWithin(trustedRoot, candidate, label) {
  const relative = path.relative(path.resolve(trustedRoot), path.resolve(candidate));
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes the canonical outputRoot`);
  }
}

function normalizePath(value) {
  const normalized = path.normalize(value);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function writeFailureManifest(plan, processPlan, failure) {
  const expectedArtifacts = Object.fromEntries(
    ["outputPath", "rawSamplePath", "logPath", "provenancePath"].map(key => [key, processPlan[key]]),
  );
  const manifest = {
    schemaVersion: 1,
    kind: "windows-v8-benchmark-core-failure",
    runRoot: plan.runRoot,
    failure: {
      processIndex: processPlan.processIndex,
      engine: processPlan.engine,
      stage: failure.stage,
      error: failure.error && failure.error.message ? failure.error.message : String(failure.error),
      errorDetails: serializeBenchmarkFailure(failure.error),
      time: new Date().toISOString(),
      expectedArtifacts,
      partialArtifacts: collectPartialArtifactEvidence(expectedArtifacts, plan.runRoot),
      ...(failure.error?.failureDiagnostics
        ? { diagnostics: structuredClone(failure.error.failureDiagnostics) }
        : {}),
      ...(failure.includeStack && failure.error?.stack ? { stack: String(failure.error.stack) } : {}),
    },
  };
  assertStrictJsonDomain(manifest, "benchmark failure manifest");
  atomicWriteJson(plan.failureManifestPath, manifest);
  return plan.failureManifestPath;
}

function collectPartialArtifactEvidence(expectedArtifacts, runRoot) {
  return Object.entries(expectedArtifacts).flatMap(([kind, filePath]) => {
    if (!fs.existsSync(filePath)) return [];
    try {
      assertPathWithin(runRoot, filePath, `partial ${kind}`);
      const stat = fs.lstatSync(filePath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        return [{ kind, path: filePath, regularFile: false, symlinkOrReparse: stat.isSymbolicLink() }];
      }
      const buffer = fs.readFileSync(filePath);
      return [{
        kind,
        path: filePath,
        regularFile: true,
        bytes: buffer.length,
        sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      }];
    } catch (error) {
      return [{ kind, path: filePath, regularFile: false, error: error.message }];
    }
  });
}

function atomicWriteJson(filePath, value) {
  const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  const bytes = `${JSON.stringify(value, null, 2)}\n`;
  try {
    fs.writeFileSync(tempPath, bytes, { encoding: "utf8", flag: "wx" });
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

function createProcessLineageEnvelope(slots, runRoot) {
  return {
    schemaVersion: 1,
    runRoot: path.resolve(runRoot),
    slots: structuredClone(slots),
  };
}

function createRunId(now = new Date()) {
  return `${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}-${process.pid}`;
}

module.exports = {
  BENCHMARK_SLOT_PLAN,
  PROCESS_SAMPLE_COUNT,
  createBenchmarkRunPlan,
  resolveBenchmarkSlotPlan,
  resolveProvenanceEngine,
  runWindowsBenchmark,
};
