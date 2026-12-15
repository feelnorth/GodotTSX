#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { TextDecoder, types: utilTypes } = require("node:util");
const {
  NATIVE_CONTAINER_CONSTRUCTOR_NAMES,
  normalizeNativeContainerConstructors,
} = require("./native-container-constructor-contract.cjs");
const {
  BOOTSTRAP_CONFIDENCE,
  BOOTSTRAP_RESAMPLES,
  BOOTSTRAP_SEED,
  evaluateProcessRatios,
} = require("./statistics.cjs");
const { parseStrictJson } = require("./strict-json.cjs");
const {
  captureWindowsProcessScheduling,
  LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
  validateWindowsResourceEvidence,
} = require("./windows-process-scheduling.cjs");
const {
  ALLOWED_SAMPLE_SCENARIOS,
  COMMERCIAL_WORKLOAD_SCENARIOS,
  CORE_SCENARIOS,
} = require("./scenario-contract.cjs");

const root = path.resolve(__dirname, "..", "..");
const COMMERCIAL_MEASUREMENT_PROTOCOL = Object.freeze({
  name: "round-robin-rotating-start-v1",
  warmupRounds: 20,
  sampleRounds: 20,
  iterationMultiplier: 1,
  cleanupBoundary: "outside-timed-scenario-run",
});
const OUTPUT_DIR = path.join(root, ".generated-checks", "windows-v8-benchmark-core");
const OUTPUT_JSON = path.join(OUTPUT_DIR, "godotjs-core-comparison.json");
const OUTPUT_MARKDOWN = path.join(OUTPUT_DIR, "godotjs-core-comparison.md");
const utf8Bom = "\ufeff";

const PROCESS_SAMPLE_COUNT = 5;
const ENGINE_TYPED_HOST_REQUIRED_MODE = "engine-typed-host-required";
const ENGINE_TYPED_HOST_REQUIRED_CAPABILITIES = 0x1ff;
const STRICT_JSON_CANONICALIZATION = "strict-json-canonical-v2-sort-keys-negative-zero-as-zero";
const STRICT_JSON_MAX_DEPTH = 128;
const STRICT_JSON_MAX_NODES = 250000;
const STRICT_JSON_MAX_ARRAY_LENGTH = 1000000;
const STRICT_JSON_MAX_STRING_LENGTH = 8 * 1024 * 1024;
const LINEAGE_MAX_DEPTH = 64;
const LINEAGE_MAX_NODES = 50000;
const LINEAGE_MAX_ARRAY_LENGTH = 4096;
const LINEAGE_MAX_STRING_LENGTH = 32767;
const WINDOWS_STATUS_DLL_INIT_FAILED = 0xc0000142;
const WINDOWS_TRANSIENT_GIT_SPAWN_ATTEMPTS = 3;
const FAILURE_SEMANTIC_FILE_MAX_BYTES = 16 * 1024 * 1024;
const FAILURE_TEXT_CHUNK_LENGTH = 16384;
// Only a rejected report owns these already-created strings. Never serialize
// them into the error/manifest or rebuild evidence during failure retention.
const rejectedReportPayloads = new WeakMap();
const NODE_NATIVE_ERROR_STACK_GETTER = Object.getOwnPropertyDescriptor(new Error(), "stack")?.get;
const NODE_STARTUP_STACK_FORMATTER = Object.getOwnPropertyDescriptor(Error, "prepareStackTrace")?.value;
// Node's bundled default may be installed lazily by module loading. An Error
// cannot nominate a formatter; accept only this startup intrinsic identity
// with the inspected Node default body, never a subsequently installed hook.
const NODE_DEFAULT_STACK_FORMATTER = typeof NODE_STARTUP_STACK_FORMATTER === "function"
  && /^function ErrorPrepareStackTrace\(error, trace\) \{\s+return internalPrepareStackTrace\(error, trace\);\s+\}$/u.test(Function.prototype.toString.call(NODE_STARTUP_STACK_FORMATTER))
  ? NODE_STARTUP_STACK_FORMATTER : undefined;
const CORE_OBSERVATION_POSITIVE_TEXT = "基础样本未观察到 GodotTSX 慢于 GodotJS；正式准入只由 canonical 报告判定。";
const CORE_OBSERVATION_INCOMPLETE_TEXT = "基础样本不完整或存在较慢场景；正式准入只由 canonical 报告判定。";
const BENCHMARK_SLOT_PLAN = Object.freeze([
  Object.freeze(["godotjs", "godottsx"]),
  Object.freeze(["godottsx", "godotjs"]),
  Object.freeze(["godotjs", "godottsx"]),
  Object.freeze(["godottsx", "godotjs"]),
  Object.freeze(["godotjs", "godottsx"]),
]);

function deriveBenchmarkArtifactPaths(outputPath) {
  const samplePath = path.resolve(outputPath);
  return Object.freeze({
    outputPath: samplePath,
    rawSamplePath: `${samplePath}.raw.json`,
    logPath: `${samplePath}.log`,
    provenancePath: `${samplePath}.provenance.json`,
  });
}

function createGodotJsCoreComparison(options = {}) {
  const godottsxSamples = resolveSampleSet(options, "godottsx");
  const godotjsSamples = resolveSampleSet(options, "godotjs");
  const blockers = [];

  collectSampleSetBlockers(godottsxSamples, blockers);
  collectSampleSetBlockers(godotjsSamples, blockers);
  collectNativeContainerConstructorIdentityBlockers(godottsxSamples, blockers);

  const inputs = {
    godottsx: sampleSetInputSummary(godottsxSamples),
    godotjs: sampleSetInputSummary(godotjsSamples),
  };
  const godottsxValidRecords = validRecords(godottsxSamples);
  const godotjsValidRecords = validRecords(godotjsSamples);
  const processLineage = createProcessLineage(options.processLineage, godottsxSamples, godotjsSamples);
  blockers.push(...processLineage.blockers);
  const artifactMetadata = deriveArtifactReportMetadata(
    godottsxSamples,
    godotjsSamples,
    processLineage,
    options,
    blockers,
  );
  const primaryGodotTSX = godottsxValidRecords[0]?.sample || null;
  const primaryGodotJs = godotjsValidRecords[0]?.sample || null;
  const runtimeMetricsReliable = godottsxValidRecords.length > 0 && godottsxValidRecords.every(record => hasReliableRuntimeMetrics(record.sample));
  const engineTypedHostEvidence = createEngineTypedHostEvidence(godottsxValidRecords);
  if (primaryGodotTSX && !runtimeMetricsReliable) blockers.push("godottsx-runtime-counters-missing-or-unreliable");
  blockers.push(...engineTypedHostEvidence.blockers);
  for (const record of godottsxValidRecords) {
    const count = record.sample.runtimeMetrics?.nativeCellCreateCount;
    if (Number.isInteger(count) && count !== 0) {
      blockers.push(`godottsx-variant-cell-create-count-nonzero:process-${record.processIndex}:${count}`);
    }
  }

  const environment = compareEnvironmentSets(godottsxSamples, godotjsSamples);
  blockers.push(...environment.blockers);
  const warnings = [...environment.warnings];
  for (const record of godottsxValidRecords) {
    for (const [name, reason] of Object.entries(record.sample.blockedScenarios || {})) {
      if (CORE_SCENARIOS.includes(name)) blockers.push(`blocked-core-scenario:godottsx:process-${record.processIndex}:${name}:${reason}`);
    }
  }

  const missingCoreScenarios = collectMissingCoreScenariosForSets(godottsxSamples, godotjsSamples);
  blockers.push(...missingCoreScenarios.map(item => `missing-core-scenario:${item}`));
  const nonEquivalentCoreScenarios = collectNonEquivalentCoreScenariosForSets(godottsxSamples, godotjsSamples);
  blockers.push(...nonEquivalentCoreScenarios.map(item => `non-equivalent-core-scenario:${item}`));
  const observableEvidence = createObservableComparisonEvidence(godottsxSamples, godotjsSamples, blockers);

  const scenarios = CORE_SCENARIOS.map(name =>
    compareScenario(name, godottsxSamples, godotjsSamples),
  );
  for (const scenario of scenarios) {
    if (scenario.processes.length > 1 && new Set(scenario.processes.map(item => item.iterations)).size !== 1) {
      blockers.push(`observable-iterations-inconsistent-across-processes:${scenario.name}`);
    }
    if (scenario.comparable === true && scenario.godottsxNotSlower === false) {
      blockers.push(`slower-than-godotjs:${scenario.name}`);
      for (const processComparison of scenario.processes) {
        if (processComparison.averageRatioRaw > 1) {
          blockers.push(`slower-than-godotjs:${scenario.name}:process-${processComparison.processIndex}:average`);
        }
      }
      if (scenario.processRatiosRaw.length !== PROCESS_SAMPLE_COUNT) {
        blockers.push(`process-ratio-count:${scenario.name}:${scenario.processRatiosRaw.length}-of-${PROCESS_SAMPLE_COUNT}`);
      }
      if (scenario.statistics.geometricMeanRaw !== null && scenario.statistics.geometricMeanRaw > 1) {
        blockers.push(`slower-than-godotjs:${scenario.name}:geometric-mean`);
      }
      if (scenario.statistics.bootstrap?.upperBoundRaw > 1) {
        blockers.push(`slower-than-godotjs:${scenario.name}:bootstrap-upper-bound`);
      }
      if (scenario.statistics.signTest?.pValue > 0.05) {
        blockers.push(`slower-than-godotjs:${scenario.name}:sign-test`);
      }
    }
  }

  const report = {
    schemaVersion: 1,
    kind: "windows-v8-benchmark-core",
    generatedBy: "tools/windows-v8-benchmark-core/report-writer.cjs",
    generatedAt: artifactMetadata.generatedAt,
    sourceCommit: artifactMetadata.sourceCommit,
    comparisonBoundary: {
      comparator: "GodotJS",
      puertsExcluded: true,
      reason: "GodotJS 与 GodotTSX 同属 Godot 原生 JS 绑定问题域，Puerts/Unity 跨引擎变量不进入本报告性能判定。",
      measuredSameDeviceRequired: true,
      fixtureAcceptanceAllowed: false,
    },
    coreScenarios: [...CORE_SCENARIOS],
    inputs,
    processLineage,
    runtimeMetrics: primaryGodotTSX?.runtimeMetrics || { reliable: false },
    runtimeMetricsByProcess: godottsxValidRecords.map(record => ({
      processIndex: record.processIndex,
      processId: record.sample.processId ?? null,
      ...record.sample.runtimeMetrics,
    })),
    engineTypedHostEvidence,
    nativeContainerConstructorIdentityByProcess: godottsxSamples.records.map(
      nativeContainerConstructorIdentityProcessSummary,
    ),
    environment,
    observableEvidence,
    scenarios,
    statisticalMethod: createStatisticalMethodMetadata(),
    summary: {
      totalCoreScenarios: CORE_SCENARIOS.length,
      comparableScenarios: scenarios.filter(item => item.comparable === true).length,
      godottsxNotSlowerScenarios: scenarios.filter(item => item.godottsxNotSlower === true).length,
      slowerScenarios: scenarios
        .filter(item => item.comparable === true && item.godottsxNotSlower === false)
        .map(item => item.name),
    },
    warnings: Array.from(new Set(warnings)),
    blockers: Array.from(new Set(blockers)),
    requiresRealSamples: true,
  };
  Object.assign(report, deriveCoreComparisonState(report));
  report.reportIntegrity = createReportIntegrity(report);

  const snapshot = structuredClone(report);
  validateGodotJsCoreComparisonInternal(snapshot, { skipArtifactRebuild: true });
  return snapshot;
}

function writeGodotJsCoreComparison(options = {}) {
  const outputPath = path.resolve(root, options.output || OUTPUT_JSON);
  const report = createGodotJsCoreComparison(options);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const markdownPath = outputPath === OUTPUT_JSON
    ? OUTPUT_MARKDOWN
    : outputPath.replace(/\.json$/i, ".md");
  fs.writeFileSync(markdownPath, `${utf8Bom}${renderMarkdown(report)}\n`, "utf8");
  return { report, outputPath, markdownPath };
}

function createStatisticalMethodMetadata() {
  return {
    processRatios: "GodotTSX process avgNs / GodotJS process avgNs; raw values gate",
    geometricMean: "log-domain geometric mean of five process ratios",
    bootstrap: {
      method: "fixed-seed-one-sided-bootstrap-geometric-mean-log-domain",
      seed: BOOTSTRAP_SEED,
      resamples: BOOTSTRAP_RESAMPLES,
      confidence: BOOTSTRAP_CONFIDENCE,
      quantileRule: "nearest-rank:ceil(confidence*resamples)-1",
    },
    signTest: {
      method: "one-sided-binomial-sign-test",
      requiredSuccesses: PROCESS_SAMPLE_COUNT,
      trials: PROCESS_SAMPLE_COUNT,
      nullSuccessProbability: 0.5,
      pValue: 1 / 32,
      formula: "P(X >= 5 | X ~ Binomial(5, 0.5)) = 1/32",
    },
  };
}

function deriveArtifactReportMetadata(godottsxSet, godotjsSet, processLineage, options, blockers) {
  const artifactRecords = [...godottsxSet.records, ...godotjsSet.records]
    .filter(record => typeof record.absolutePath === "string" && record.absolutePath.length > 0);
  const artifactBacked = artifactRecords.length > 0;
  if (!artifactBacked) {
    const generatedAt = options.generatedAt === undefined ? new Date().toISOString() : options.generatedAt;
    assertStrictIsoTimestamp(generatedAt, "inline report generatedAt");
    return {
      generatedAt,
      sourceCommit: options.sourceCommit || gitHead(),
    };
  }

  const evidence = [];
  for (const record of artifactRecords) {
    if (record.provenanceVerified === true && record.provenance) {
      evidence.push({
        label: `${record.sample?.engine || "sample"}:process-${record.processIndex}:input`,
        details: record.provenance,
      });
    }
  }
  for (const slot of processLineage.slots || []) {
    for (const engine of ["godotjs", "godottsx"]) {
      const processEntry = slot?.[engine];
      if (processEntry?.provenanceVerification?.verified === true && processEntry.provenanceEvidence) {
        evidence.push({
          label: `${engine}:process-${slot.processIndex}`,
          details: processEntry.provenanceEvidence,
        });
      }
    }
  }

  const heads = [];
  const finishedTimes = [];
  for (const item of evidence) {
    const head = item.details?.worktree?.head;
    if (typeof head !== "string" || !/^[a-f0-9]{40,64}$/i.test(head)) {
      blockers.push(`source-commit-head-missing-or-invalid:${item.label}`);
    } else {
      heads.push(head.toLowerCase());
    }
    try {
      assertStrictIsoTimestamp(item.details?.finishedAt, `${item.label}.finishedAt`);
      finishedTimes.push(item.details.finishedAt);
    } catch (_error) {
      blockers.push(`evidence-finished-at-invalid:${item.label}`);
    }
  }
  if (evidence.length === 0) blockers.push("artifact-report-evidence-missing");
  const uniqueHeads = [...new Set(heads)];
  if (uniqueHeads.length !== 1 || heads.length !== evidence.length) {
    blockers.push(`source-commit-head-mismatch:${uniqueHeads.length}-unique-of-${evidence.length}-evidence`);
  }
  const sourceCommit = uniqueHeads.length > 0 ? uniqueHeads[0] : "";
  if (options.sourceCommit !== undefined && String(options.sourceCommit).toLowerCase() !== sourceCommit) {
    blockers.push("source-commit-option-mismatch");
  }
  if (finishedTimes.length !== evidence.length || finishedTimes.length === 0) {
    blockers.push(`evidence-finished-at-incomplete:${finishedTimes.length}-of-${evidence.length}`);
  }
  const generatedAt = finishedTimes.length > 0
    ? [...finishedTimes].sort(compareOrdinal).at(-1)
    : new Date(0).toISOString();
  return { generatedAt, sourceCommit };
}

function reportWithoutIntegrity(report) {
  const descriptors = Object.getOwnPropertyDescriptors(report);
  const copy = {};
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (key === "reportIntegrity") continue;
    assert.equal(Object.hasOwn(descriptor, "value"), true, `report.${key} must be a data property`);
    copy[key] = descriptor.value;
  }
  return copy;
}

function createReportIntegrity(report) {
  return {
    algorithm: "sha256",
    canonicalization: STRICT_JSON_CANONICALIZATION,
    scope: "complete-report-excluding-reportIntegrity",
    security: "integrity-seal-not-a-signature",
    sha256: sha256(Buffer.from(canonicalJson(reportWithoutIntegrity(report), "report integrity payload"), "utf8")),
  };
}

function validateReportIntegrity(report) {
  try {
    assert.ok(report && typeof report === "object" && !Array.isArray(report), "report must be an object");
    const descriptor = Object.getOwnPropertyDescriptor(report, "reportIntegrity");
    assert.ok(descriptor && Object.hasOwn(descriptor, "value"), "reportIntegrity data property missing");
    const integrity = descriptor.value;
    assert.deepEqual(integrity, createReportIntegrity(report), "report integrity seal mismatch");
  } catch (cause) {
    throw reportValidationError(
      "REPORT_INTEGRITY_MISMATCH",
      "integrity-seal",
      `GodotJS core report integrity validation failed: ${cause.message}`,
      cause,
    );
  }
}

function validateArtifactBackedReportRebuild(report) {
  let expected;
  try {
    const samplePaths = {};
    for (const engine of ["godottsx", "godotjs"]) {
      const processes = report.inputs?.[engine]?.processes;
      assert.ok(Array.isArray(processes) && processes.length > 0, `${engine} input processes missing`);
      samplePaths[engine] = processes.map((item, index) => {
        assert.ok(typeof item.absolutePath === "string" && path.isAbsolute(item.absolutePath), `${engine} process-${index + 1} absolutePath missing`);
        assert.equal(fs.existsSync(item.absolutePath), true, `${engine} process-${index + 1} sample artifact missing`);
        return item.absolutePath;
      });
    }
    expected = createGodotJsCoreComparison({
      godottsxSamplePaths: samplePaths.godottsx,
      godotjsSamplePaths: samplePaths.godotjs,
      processLineage: {
        schemaVersion: report.processLineage.schemaVersion,
        runRoot: report.processLineage.runRoot,
        slots: structuredClone(report.processLineage.slots),
      },
    });
  } catch (cause) {
    throw reportValidationError(
      "REPORT_ARTIFACT_REBUILD_FAILED",
      "artifact-rebuild",
      `GodotJS core report artifact-backed rebuild failed: ${cause.message}`,
      cause,
    );
  }
  const actualCanonical = canonicalJson(reportWithoutIntegrity(report), "persisted report semantic payload");
  const expectedCanonical = canonicalJson(reportWithoutIntegrity(expected), "rebuilt report semantic payload");
  if (actualCanonical !== expectedCanonical) {
    const error = reportValidationError(
      "REPORT_ARTIFACT_REBUILD_MISMATCH",
      "artifact-rebuild",
      "GodotJS core report differs from the artifact-backed rebuilt report",
    );
    rejectedReportPayloads.set(error, { actualCanonical, expectedCanonical });
    try {
      error.reportRebuildDiagnostics = {
        schemaVersion: 1,
        canonicalization: STRICT_JSON_CANONICALIZATION,
        actual: semanticPayloadSummary(actualCanonical),
        expected: semanticPayloadSummary(expectedCanonical),
        firstDifference: firstReportSemanticDifference(reportWithoutIntegrity(report), reportWithoutIntegrity(expected)),
        actualVerificationFailures: reportVerificationFailures(report),
        expectedVerificationFailures: reportVerificationFailures(expected),
      };
    } catch (diagnosticError) {
      error.reportRebuildDiagnostics = { unavailable: true, error: serializeBenchmarkFailure(diagnosticError) };
    }
    throw error;
  }
}

function reportValidationError(code, stage, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.name = "WindowsV8BenchmarkCoreReportValidationError";
  error.code = code;
  error.stage = stage;
  return error;
}

// Error evidence is untrusted diagnostic data, not a second validation input.
// Do not invoke accessors/toJSON or enumerate arbitrary Error properties.
function diagnosticDataProperty(value, key) {
  for (let object = value, depth = 0; object && depth < 6; depth += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor) return Object.hasOwn(descriptor, "value") ? descriptor.value : "[accessor not evaluated]";
    object = Object.getPrototypeOf(object);
  }
  return undefined;
}

function diagnosticErrorStack(error) {
  const stack = Object.getOwnPropertyDescriptor(error, "stack");
  if (!stack || Object.hasOwn(stack, "value")) return diagnosticDataProperty(error, "stack");
  // Node 24 lazily formats native Error stacks through a shared intrinsic
  // getter. Preserve that normal stack, but never run a replaced getter,
  // custom prepareStackTrace, or accessor-based error name/message.
  const formatter = diagnosticDataProperty(Error, "prepareStackTrace");
  if (!NODE_NATIVE_ERROR_STACK_GETTER || stack.get !== NODE_NATIVE_ERROR_STACK_GETTER || !utilTypes.isNativeError(error)
      || (formatter !== undefined && formatter !== NODE_DEFAULT_STACK_FORMATTER)
      || ["name", "message"].some(key => {
        const value = diagnosticDataProperty(error, key);
        return typeof value !== "string" || value === "[accessor not evaluated]";
      })) return "[accessor not evaluated]";
  try { return Reflect.apply(NODE_NATIVE_ERROR_STACK_GETTER, error, []); }
  catch (_stackError) { return "[native stack unavailable]"; }
}

function boundedFailureValue(value, budget = { nodes: 0, characters: 0 }, depth = 0, active = new Set()) {
  if (++budget.nodes > 512 || depth > 8) return { truncated: true, reason: "diagnostic-node-or-depth-limit" };
  if (typeof value === "string") {
    const length = Math.max(0, Math.min(4096, 32768 - budget.characters));
    const preview = value.slice(0, length);
    budget.characters += preview.length;
    return value.length <= length ? value : { truncated: true, originalLength: value.length, preview };
  }
  if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
  if (typeof value !== "object") return `[${typeof value} omitted]`;
  if (active.has(value)) return { truncated: true, reason: "diagnostic-cycle" };
  active.add(value);
  try {
    if (Array.isArray(value)) {
      const result = [];
      for (let index = 0; index < Math.min(value.length, 32); index += 1) {
        result.push(boundedFailureValue(diagnosticDataProperty(value, String(index)), budget, depth + 1, active));
      }
      if (value.length > 32) result.push({ truncated: true, omittedItems: value.length - 32 });
      return result;
    }
    const result = Object.create(null);
    let count = 0;
    // for-in avoids allocating a full descriptors/key array for an error with
    // excessive properties; only own data properties enter the bounded copy.
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      if (++count > 32 || budget.nodes >= 512 || budget.characters >= 32768) {
        result.$diagnosticTruncated = true;
        break;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      const safeKey = key.length <= 256 ? key : `${key.slice(0, 240)}[key truncated]`;
      budget.characters += safeKey.length;
      result[safeKey] = Object.hasOwn(descriptor, "value")
        ? boundedFailureValue(descriptor.value, budget, depth + 1, active)
        : "[accessor not evaluated]";
    }
    return result;
  } finally {
    active.delete(value);
  }
}

function serializeBenchmarkFailure(error) {
  try {
    const budget = { nodes: 0, characters: 0 }, seen = new Set();
    const visit = (value, depth) => {
      if (depth >= 6 || seen.has(value)) return { truncated: true, reason: "error-cause-depth-or-cycle" };
      if (!value || (typeof value !== "object" && typeof value !== "function")) {
        return { name: "NonErrorThrown", message: boundedFailureValue(value, budget) };
      }
      seen.add(value);
      const result = {};
      for (const key of ["name", "message", "stack", "code", "stage", "canonicalStage", "syscall", "errno", "status", "signal", "failureDiagnostics", "reportFailureDiagnostics"]) {
        const field = key === "stack" ? diagnosticErrorStack(value) : diagnosticDataProperty(value, key);
        if (field !== undefined) result[key] = boundedFailureValue(field, budget);
      }
      if (!Object.hasOwn(result, "name")) result.name = "Error";
      if (!Object.hasOwn(result, "message")) result.message = "[error message unavailable]";
      const cause = diagnosticDataProperty(value, "cause");
      if (cause !== undefined) result.cause = visit(cause, depth + 1);
      return result;
    };
    return visit(error, 0);
  } catch (_diagnosticError) {
    return { name: "Error", message: "[error serialization failed]", diagnosticUnavailable: true };
  }
}

function diagnosticPreview(value, present = true) {
  if (!present) return { present: false };
  const type = value === null ? "null" : (Array.isArray(value) ? "array" : typeof value);
  if (type === "string") return { present: true, type, length: value.length, preview: value.slice(0, 256), truncated: value.length > 256 };
  if (type === "object" || type === "array") return { present: true, type };
  return { present: true, type, value };
}

function firstReportSemanticDifference(actual, expected) {
  let nodes = 0;
  const visit = (left, right, pointer, depth) => {
    if (++nodes > STRICT_JSON_MAX_NODES || depth > STRICT_JSON_MAX_DEPTH) return { truncated: true, reason: "strict-json-scan-budget" };
    if (left === right) return null; // Same normalization of -0 and 0 as canonicalJson.
    if (left === null || right === null || typeof left !== typeof right || typeof left !== "object" || Array.isArray(left) !== Array.isArray(right)) {
      return { pointer: pointer.slice(0, 4096), pointerTruncated: pointer.length > 4096, actual: diagnosticPreview(left), expected: diagnosticPreview(right) };
    }
    const leftKeys = Object.keys(left).sort(compareOrdinal), rightKeys = Object.keys(right).sort(compareOrdinal);
    const keys = [...new Set([...leftKeys, ...rightKeys])].sort(Array.isArray(left)
      ? (a, b) => Number(a) - Number(b)
      : compareOrdinal);
    for (const key of keys) {
      const lp = Object.hasOwn(left, key), rp = Object.hasOwn(right, key);
      const next = `${pointer}/${key.replace(/~/gu, "~0").replace(/\//gu, "~1")}`;
      if (!lp || !rp) return { pointer: next.slice(0, 4096), pointerTruncated: next.length > 4096, actual: diagnosticPreview(lp ? left[key] : null, lp), expected: diagnosticPreview(rp ? right[key] : null, rp) };
      const difference = visit(left[key], right[key], next, depth + 1);
      if (difference) return difference;
    }
    return null;
  };
  return visit(actual, expected, "", 0);
}

function reportVerificationFailures(report) {
  const failures = [];
  for (const engine of ["godottsx", "godotjs"]) {
    for (const record of (report.inputs?.[engine]?.processes || []).slice(0, PROCESS_SAMPLE_COUNT)) {
      if (record.provenanceVerified !== true) failures.push({ location: `inputs.${engine}`, processIndex: record.processIndex, error: record.provenanceFailure || record.error || "unverified" });
    }
    for (const slot of (report.processLineage?.slots || []).slice(0, PROCESS_SAMPLE_COUNT)) {
      const verification = slot?.[engine]?.provenanceVerification;
      if (verification && verification.verified !== true) failures.push({ location: `processLineage.${engine}`, processIndex: slot.processIndex, error: verification.errorDetails || verification.error || "unverified" });
    }
  }
  return boundedFailureValue(failures);
}

function forEachFailureTextChunk(text, consume) {
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + FAILURE_TEXT_CHUNK_LENGTH, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    consume(text.slice(start, end));
    start = end;
  }
}

function semanticPayloadSummary(text) {
  const hash = crypto.createHash("sha256");
  forEachFailureTextChunk(text, chunk => hash.update(chunk, "utf8"));
  return { bytes: Buffer.byteLength(text, "utf8"), sha256: hash.digest("hex") };
}

function captureReportFailureResources(hooks = {}) {
  const observation = { generatedAt: new Date().toISOString(), phase: "post-report-failure-diagnostic-only", processId: process.pid, nodeMemoryUsage: process.memoryUsage(), windows: null };
  if ((hooks.platform || process.platform) !== "win32") {
    observation.windows = { status: "not-applicable" };
    return observation;
  }
  try {
    const capture = hooks.captureWindowsProcessScheduling || captureWindowsProcessScheduling;
    observation.windows = { status: "captured", observation: capture(process.pid, null, { includeAncestry: false, includeResources: true }) };
  } catch (error) {
    observation.windows = { status: "failed", error: serializeBenchmarkFailure(error) };
  }
  return observation;
}

function retainBenchmarkReportFailure(error, runRoot, hooks = {}) {
  const receipt = { schemaVersion: 1, diagnosticOnly: true, formalAcceptanceRestored: false, status: "failed", files: [], errors: [] };
  let directory;
  try {
    const trustedRoot = trustedDirectoryRealPath(runRoot, "report failure run root");
    directory = path.join(trustedRoot, "report-failure-diagnostics");
    fs.mkdirSync(directory); // Exclusive: never replace evidence from an earlier failure.
    assertNoReparsePath(directory, "report failure diagnostic directory");
    const writeSummary = (name, value) => {
      const output = path.join(directory, name);
      hooks.onBeforeWrite?.(output);
      fs.writeFileSync(output, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      receipt.files.push({ path: output, kind: name, status: "written" });
    };
    // Preserve the primary error before launching any resource query or writing
    // larger payloads; OOM/disk/query failures must not turn a rejection into success.
    writeSummary("failure.json", { schemaVersion: 1, diagnosticOnly: true, formalAcceptanceRestored: false, generatedAt: new Date().toISOString(), error: serializeBenchmarkFailure(error), rebuild: boundedFailureValue(diagnosticDataProperty(error, "reportRebuildDiagnostics") || null), nodeMemoryUsage: process.memoryUsage() });
    const payloads = rejectedReportPayloads.get(error);
    if (payloads) for (const side of ["actual", "expected"]) {
      const text = payloads[`${side}Canonical`], summary = semanticPayloadSummary(text);
      if (summary.bytes > FAILURE_SEMANTIC_FILE_MAX_BYTES) {
        receipt.files.push({ kind: `${side}-semantic-report.json`, status: "omitted", reason: "semantic-file-size-limit", ...summary });
        continue;
      }
      const output = path.join(directory, `${side}-semantic-report.json`);
      try {
        hooks.onBeforeWrite?.(output);
        const fd = fs.openSync(output, "wx");
        try {
          forEachFailureTextChunk(text, chunk => {
            const buffer = Buffer.from(chunk, "utf8");
            for (let offset = 0; offset < buffer.length;) {
              const count = fs.writeSync(fd, buffer, offset, buffer.length - offset);
              if (count <= 0) throw new Error("zero-byte diagnostic write");
              offset += count;
            }
          });
        } finally { fs.closeSync(fd); }
        receipt.files.push({ path: output, kind: `${side}-semantic-report.json`, status: "written", ...summary });
      } catch (writeError) {
        receipt.errors.push({ stage: `write-${side}`, error: serializeBenchmarkFailure(writeError), partialPath: output });
      }
    }
    const resources = captureReportFailureResources(hooks);
    writeSummary("resources.json", resources);
    receipt.resourceCaptureStatus = resources.windows.status;
    receipt.status = receipt.errors.length || receipt.files.some(file => file.status !== "written") || resources.windows.status === "failed" ? "partial" : "retained";
    writeSummary("receipt.json", { ...receipt, files: receipt.files.slice() });
  } catch (retentionError) {
    receipt.errors.push({ stage: "report-failure-retention", error: serializeBenchmarkFailure(retentionError) });
    receipt.status = receipt.files.length ? "partial" : "failed";
  }
  return receipt;
}

function assertStrictIsoTimestamp(value, label) {
  assert.ok(
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value),
    `${label} must be an ISO-8601 UTC timestamp with milliseconds`,
  );
  const time = Date.parse(value);
  assert.equal(Number.isFinite(time), true, `${label} is not a valid timestamp`);
  assert.equal(new Date(time).toISOString(), value, `${label} is not canonical ISO-8601 UTC`);
  return time;
}

function deriveScenarioObservationState(scenario) {
  const gate = evaluateProcessRatios(scenario.processRatiosRaw);
  const validatedNotSlower = scenario.comparable === true && gate.allowed === true;
  return {
    validatedNotSlower,
    reason: validatedNotSlower
      ? ""
      : (scenario.comparable !== true
        ? (scenario.comparabilityNote || "scenario-not-comparable")
        : (gate.blockers[0] || "scenario-statistics-gate-failed")),
  };
}

function deriveCoreComparisonState(report, options = {}) {
  const inputsPresent = ["godottsx", "godotjs"].every(engine =>
    Array.isArray(report.inputs?.[engine]?.processes) &&
    report.inputs[engine].processes.some(item => item.present === true),
  );
  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  const blockers = Array.isArray(report.blockers) ? report.blockers : [];
  const artifactBackedInputs = ["godottsx", "godotjs"].every(engine => {
    const processes = report.inputs?.[engine]?.processes;
    return Array.isArray(processes) && processes.length > 0 &&
      processes.every(item => typeof item.absolutePath === "string" && path.isAbsolute(item.absolutePath));
  });
  const comparisonClosed =
    inputsPresent &&
    artifactBackedInputs &&
    report.environment?.comparable === true &&
    hasReliableRuntimeMetrics({ runtimeMetrics: report.runtimeMetrics }) &&
    report.engineTypedHostEvidence?.allSatisfied === true &&
    report.observableEvidence?.allMatched === true &&
    scenarios.length === CORE_SCENARIOS.length &&
    scenarios.every(item => item.comparable === true) &&
    !blockers.some(item => item.startsWith("missing-core-scenario:") || item.startsWith("non-equivalent-core-scenario:"));
  const formalInputsReady = ["godottsx", "godotjs"].every(engine => {
    const processes = report.inputs?.[engine]?.processes;
    return Array.isArray(processes) && processes.length === PROCESS_SAMPLE_COUNT &&
      processes.every(item => item.present === true && item.provenanceVerified === true);
  });
  const lineageReady = report.processLineage?.verified === true &&
    Array.isArray(report.processLineage.slots) &&
    report.processLineage.slots.length === PROCESS_SAMPLE_COUNT &&
    report.processLineage.slots.every(slot => ["godotjs", "godottsx"].every(engine =>
      slot?.[engine]?.provenanceVerification?.verified === true,
    ));
  const environmentReady = report.environment?.comparable === true &&
    report.environment.processPairs?.length === PROCESS_SAMPLE_COUNT &&
    report.environment.processPairs.every(pair => pair.comparable === true) &&
    report.environment.withinEngine?.godottsx?.length === PROCESS_SAMPLE_COUNT &&
    report.environment.withinEngine?.godotjs?.length === PROCESS_SAMPLE_COUNT &&
    [...report.environment.withinEngine.godottsx, ...report.environment.withinEngine.godotjs]
      .every(item => Array.isArray(item.mismatches) && item.mismatches.length === 0);
  const runtimeReady = Array.isArray(report.runtimeMetricsByProcess) &&
    report.runtimeMetricsByProcess.length === PROCESS_SAMPLE_COUNT &&
    report.runtimeMetricsByProcess.every(item => item.nativeCellCreateCount === 0) &&
    report.engineTypedHostEvidence?.allSatisfied === true &&
    report.engineTypedHostEvidence?.processes?.length === PROCESS_SAMPLE_COUNT;
  const nativeIdentityReady = Array.isArray(report.nativeContainerConstructorIdentityByProcess) &&
    report.nativeContainerConstructorIdentityByProcess.length === PROCESS_SAMPLE_COUNT &&
    report.nativeContainerConstructorIdentityByProcess.every(item => inspectNativeContainerConstructorIdentity(item).valid);
  const coreEvidenceValid = comparisonClosed && formalInputsReady && lineageReady &&
    environmentReady && runtimeReady && nativeIdentityReady &&
    blockers.every(item => item.startsWith("slower-than-godotjs:"));
  const scenarioObservationsReady = scenarios.length === CORE_SCENARIOS.length &&
    scenarios.every(item => {
      const derived = deriveScenarioObservationState(item);
      return item.godottsxNotSlower === true && derived.validatedNotSlower === true;
    });
  const coreNoSlowerObserved = coreEvidenceValid && scenarioObservationsReady && blockers.length === 0;
  const hasAttemptedInputArtifacts = ["godottsx", "godotjs"].some(engine =>
    Array.isArray(report.inputs?.[engine]?.processes) &&
    report.inputs[engine].processes.length > 0,
  );
  const missingRealSamples = options.missingRealSamples === undefined
    ? !hasAttemptedInputArtifacts
    : options.missingRealSamples;
  return {
    coreEvidenceValid,
    coreComparisonClosed: comparisonClosed,
    coreComparisonNoSlowerObserved: coreNoSlowerObserved,
    observation: coreNoSlowerObserved ? CORE_OBSERVATION_POSITIVE_TEXT : CORE_OBSERVATION_INCOMPLETE_TEXT,
    reason: missingRealSamples ? "missing-real-samples" : (coreNoSlowerObserved ? "" : (blockers[0] || "comparison-not-closed")),
  };
}

function deriveReportWarnings(report) {
  return Array.from(new Set(report.environment?.warnings || []));
}

function validateScenarioDerivedState(scenario) {
  const expectedComparable = scenario.processes.length > 0 &&
    new Set(scenario.processes.map(item => item.iterations)).size === 1;
  assert.equal(scenario.comparable, expectedComparable, `${scenario.name} comparable mismatch`);
  assert.equal(scenario.iterations, expectedComparable ? scenario.processes[0].iterations : 0, `${scenario.name} iterations mismatch`);
  assert.equal(
    scenario.comparabilityNote,
    expectedComparable ? "" : "missing-or-non-equivalent-process-sample",
    `${scenario.name} comparabilityNote mismatch`,
  );
  const expectedProcessRatiosRaw = scenario.processes.map(process => {
    validateMetricFromRoundSamples(process.godottsx, `${scenario.name} GodotTSX process-${process.processIndex}`);
    validateMetricFromRoundSamples(process.godotjs, `${scenario.name} GodotJS process-${process.processIndex}`);
    const expectedRatio = process.godottsx.avgNs / process.godotjs.avgNs;
    assert.equal(process.averageRatioRaw, expectedRatio, `${scenario.name} process-${process.processIndex} raw ratio mismatch`);
    assert.equal(process.averageRatio, round(expectedRatio), `${scenario.name} process-${process.processIndex} displayed ratio mismatch`);
    assert.equal(process.godottsxNotSlower, expectedRatio <= 1, `${scenario.name} process-${process.processIndex} gate mismatch`);
    return expectedRatio;
  });
  assert.deepEqual(scenario.processRatiosRaw, expectedProcessRatiosRaw, `${scenario.name} raw process ratios mismatch`);
  assert.deepEqual(scenario.processRatios, expectedProcessRatiosRaw.map(round), `${scenario.name} displayed process ratios mismatch`);
  assert.deepEqual(scenario.godottsx, aggregateProcessMetrics(scenario.processes.map(item => item.godottsx)), `${scenario.name} GodotTSX aggregate mismatch`);
  assert.deepEqual(scenario.godotjs, aggregateProcessMetrics(scenario.processes.map(item => item.godotjs)), `${scenario.name} GodotJS aggregate mismatch`);
  const expectedAggregateRatioRaw = expectedComparable
    ? avg(scenario.processes.map(item => item.godottsx.avgNs)) / avg(scenario.processes.map(item => item.godotjs.avgNs))
    : null;
  assert.equal(scenario.ratio.godottsxToGodotJsAvgRaw, expectedAggregateRatioRaw, `${scenario.name} aggregate raw ratio mismatch`);
  assert.equal(
    scenario.ratio.godottsxToGodotJsAvg,
    expectedAggregateRatioRaw === null ? null : round(expectedAggregateRatioRaw),
    `${scenario.name} aggregate displayed ratio mismatch`,
  );
  const expectedWorstRatioRaw = expectedProcessRatiosRaw.length === 0 && expectedAggregateRatioRaw === null
    ? null
    : Math.max(...(expectedAggregateRatioRaw === null
      ? expectedProcessRatiosRaw
      : [expectedAggregateRatioRaw, ...expectedProcessRatiosRaw]));
  assert.equal(scenario.worstRatioRaw, expectedWorstRatioRaw, `${scenario.name} worst raw ratio mismatch`);
  assert.equal(scenario.worstRatio, expectedWorstRatioRaw === null ? null : round(expectedWorstRatioRaw), `${scenario.name} worst ratio mismatch`);
  const gate = evaluateProcessRatios(expectedProcessRatiosRaw);
  assert.equal(scenario.statistics.processCountRequired, PROCESS_SAMPLE_COUNT);
  assert.equal(scenario.statistics.rawTimingGate, true);
  assert.equal(scenario.statistics.allProcessRatiosNotSlower, gate.allRatiosNotSlower);
  assert.equal(scenario.statistics.geometricMeanRaw, gate.geometricMean);
  assert.equal(scenario.statistics.geometricMean, gate.geometricMean === null ? null : round(gate.geometricMean));
  assert.deepEqual(scenario.statistics.signTest, gate.signTest);
  const expectedBootstrap = gate.bootstrap ? {
    ...gate.bootstrap,
    upperBoundRaw: gate.bootstrap.upperBound,
    upperBound: round(gate.bootstrap.upperBound),
  } : null;
  assert.deepEqual(scenario.statistics.bootstrap, expectedBootstrap);
  assert.equal(scenario.godottsxNotSlower, scenario.comparable === true && gate.allowed === true);
  const observation = deriveScenarioObservationState(scenario);
  assert.equal(
    scenario.validatedNotSlower,
    observation.validatedNotSlower,
    `${scenario.name} validatedNotSlower mismatch`,
  );
  assert.equal(scenario.reason, observation.reason, `${scenario.name} reason mismatch`);
}

function validateGodotJsCoreComparison(report) {
  return validateGodotJsCoreComparisonInternal(report, { skipArtifactRebuild: false });
}

function validateGodotJsCoreComparisonInternal(report, options) {
  validateReportIntegrity(report);
  try {
    assertStrictIsoTimestamp(report.generatedAt, "report.generatedAt");
  } catch (cause) {
    throw reportValidationError(
      "REPORT_TIMESTAMP_INVALID",
      "report-schema",
      `GodotJS core report generatedAt is invalid: ${cause.message}`,
      cause,
    );
  }
  assertStrictJsonDomain(report, "GodotJS core comparison report");
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "windows-v8-benchmark-core");
  assert.deepEqual(report.coreScenarios, [...CORE_SCENARIOS]);
  assert.equal(typeof report.coreEvidenceValid, "boolean");
  assert.equal(typeof report.coreComparisonClosed, "boolean");
  assert.equal(typeof report.coreComparisonNoSlowerObserved, "boolean");
  if (!options.skipArtifactRebuild &&
      report.coreEvidenceValid === true) {
    validateArtifactBackedReportRebuild(report);
  }
  assert.ok(Array.isArray(report.warnings));
  assert.ok(Array.isArray(report.blockers));
  assert.ok(report.processLineage && typeof report.processLineage === "object");
  assert.equal(typeof report.processLineage.verified, "boolean");
  assert.ok(Array.isArray(report.processLineage.blockers));
  assert.ok(Array.isArray(report.processLineage.slots));
  assert.equal(
    report.processLineage.verified,
    report.processLineage.blockers.length === 0,
    "processLineage verified/blockers mismatch",
  );
  for (const blocker of report.processLineage.blockers) {
    assert.equal(report.blockers.includes(blocker), true, `processLineage blocker missing from report: ${blocker}`);
  }
  assert.ok(Array.isArray(report.nativeContainerConstructorIdentityByProcess));
  assert.ok(report.environment && typeof report.environment === "object");
  assert.ok(Array.isArray(report.environment.processPairs));
  assert.ok(report.environment.withinEngine && typeof report.environment.withinEngine === "object");
  assert.ok(Array.isArray(report.environment.withinEngine.godottsx));
  assert.ok(Array.isArray(report.environment.withinEngine.godotjs));
  assert.equal(
    report.environment.comparable,
    report.environment.processPairs.length > 0 &&
      report.environment.processPairs.every(pair => pair.comparable === true) &&
      report.environment.withinEngine.godottsx.every(item => item.mismatches.length === 0) &&
      report.environment.withinEngine.godotjs.every(item => item.mismatches.length === 0),
    "environment comparable mismatch",
  );
  for (const blocker of report.environment.blockers || []) {
    assert.equal(report.blockers.includes(blocker), true, `environment blocker missing from report: ${blocker}`);
  }
  assert.ok(report.observableEvidence && typeof report.observableEvidence === "object");
  assert.equal(typeof report.observableEvidence.allMatched, "boolean");
  assert.ok(Array.isArray(report.observableEvidence.processPairs));
  for (const pair of report.observableEvidence.processPairs) {
    assert.ok(Number.isInteger(pair.processIndex) && pair.processIndex > 0);
    assert.equal(typeof pair.matched, "boolean");
    assert.ok(pair.scenarioOrder && typeof pair.scenarioOrder === "object");
    assert.equal(typeof pair.scenarioOrder.matched, "boolean");
    assert.ok(Array.isArray(pair.scenarioOrder.godottsx));
    assert.ok(Array.isArray(pair.scenarioOrder.godotjs));
    assert.equal(pair.scenarioOrder.matched, arraysEqual(pair.scenarioOrder.godottsx, pair.scenarioOrder.godotjs));
    assert.ok(pair.observableSink && typeof pair.observableSink === "object");
    assert.equal(typeof pair.observableSink.matched, "boolean");
    validateObservableSink(
      pair.observableSink.godottsx,
      pair.scenarioOrder.godottsx.length,
      COMMERCIAL_MEASUREMENT_PROTOCOL,
    );
    validateObservableSink(
      pair.observableSink.godotjs,
      pair.scenarioOrder.godotjs.length,
      COMMERCIAL_MEASUREMENT_PROTOCOL,
    );
    assert.equal(
      pair.observableSink.matched,
      observableSinksEqual(pair.observableSink.godottsx, pair.observableSink.godotjs),
    );
    if (pair.observableSink.matched) {
      validateObservableSinkShape(pair.observableSink.agreed);
      assert.deepEqual(pair.observableSink.agreed, pair.observableSink.godottsx);
      assert.deepEqual(pair.observableSink.agreed, pair.observableSink.godotjs);
    } else {
      assert.equal(pair.observableSink.agreed, null);
    }
    assert.ok(pair.sampleScenarioOrder && typeof pair.sampleScenarioOrder === "object");
    assert.ok(Array.isArray(pair.sampleScenarioOrder.godottsx));
    assert.ok(Array.isArray(pair.sampleScenarioOrder.godotjs));
    assert.equal(
      pair.sampleScenarioOrder.matched,
      arraysEqual(pair.sampleScenarioOrder.godottsx, pair.sampleScenarioOrder.godotjs),
    );
    assert.ok(pair.sampleObservableSink && typeof pair.sampleObservableSink === "object");
    validateObservableSink(
      pair.sampleObservableSink.godottsx,
      pair.sampleScenarioOrder.godottsx.length,
      COMMERCIAL_MEASUREMENT_PROTOCOL,
      "sampleObservableSink.godottsx",
    );
    validateObservableSink(
      pair.sampleObservableSink.godotjs,
      pair.sampleScenarioOrder.godotjs.length,
      COMMERCIAL_MEASUREMENT_PROTOCOL,
      "sampleObservableSink.godotjs",
    );
    assert.equal(
      pair.sampleObservableSink.matched,
      observableSinksEqual(
        pair.sampleObservableSink.godottsx,
        pair.sampleObservableSink.godotjs,
      ),
    );
    if (pair.sampleObservableSink.matched) {
      assert.deepEqual(pair.sampleObservableSink.agreed, pair.sampleObservableSink.godottsx);
      assert.deepEqual(pair.sampleObservableSink.agreed, pair.sampleObservableSink.godotjs);
    } else {
      assert.equal(pair.sampleObservableSink.agreed, null);
    }
    assert.ok(Array.isArray(pair.scenarios));
    for (const scenarioEvidence of pair.scenarios) {
      assert.ok(CORE_SCENARIOS.includes(scenarioEvidence.name));
      assert.equal(typeof scenarioEvidence.comparable, "boolean");
      assert.equal(typeof scenarioEvidence.matched, "boolean");
      validatePairValueEvidence(scenarioEvidence.iterations, `${scenarioEvidence.name}.iterations`);
      validatePairValueEvidence(scenarioEvidence.observableResult, `${scenarioEvidence.name}.observableResult`);
      assert.ok(scenarioEvidence.invariants && typeof scenarioEvidence.invariants === "object");
      assert.equal(typeof scenarioEvidence.invariants.godottsx, "boolean");
      assert.equal(typeof scenarioEvidence.invariants.godotjs, "boolean");
      let semanticMatch = scenarioEvidence.iterations.matched && scenarioEvidence.observableResult.matched;
      if (scenarioEvidence.name === "method_call") {
        validatePairValueEvidence(scenarioEvidence.methodChildCount, "method_call.methodChildCount");
        semanticMatch = semanticMatch && scenarioEvidence.methodChildCount.matched;
      } else if (scenarioEvidence.name === "property_get_set") {
        validatePairValueEvidence(scenarioEvidence.finalProcessMode, "property_get_set.finalProcessMode");
        semanticMatch = semanticMatch && scenarioEvidence.finalProcessMode.matched;
      } else if (scenarioEvidence.name === "signal_callback") {
        validatePairValueEvidence(
          scenarioEvidence.signalCallbackInvocationCount,
          "signal_callback.signalCallbackInvocationCount",
        );
        validatePairValueEvidence(
          scenarioEvidence.nativeSignalConnectionCount,
          "signal_callback.nativeSignalConnectionCount",
        );
        validatePairValueEvidence(
          scenarioEvidence.signalConnectedQueryCount,
          "signal_callback.signalConnectedQueryCount",
        );
        validatePairValueEvidence(
          scenarioEvidence.signalConnectAttemptCount,
          "signal_callback.signalConnectAttemptCount",
        );
        validatePairValueEvidence(
          scenarioEvidence.nativeSignalConnectionCreateCount,
          "signal_callback.nativeSignalConnectionCreateCount",
        );
        semanticMatch = semanticMatch &&
          scenarioEvidence.signalCallbackInvocationCount.matched &&
          scenarioEvidence.nativeSignalConnectionCount.matched &&
          scenarioEvidence.signalConnectedQueryCount.matched &&
          scenarioEvidence.signalConnectAttemptCount.matched &&
          scenarioEvidence.nativeSignalConnectionCreateCount.matched;
      }
      assert.equal(
        scenarioEvidence.matched,
        !scenarioEvidence.comparable || (
          semanticMatch &&
          scenarioEvidence.invariants.godottsx &&
          scenarioEvidence.invariants.godotjs
        ),
      );
    }
    assert.equal(
      pair.matched,
      pair.scenarioOrder.matched &&
        pair.observableSink.matched &&
        pair.scenarios.every(item => item.matched === true) &&
        pair.sampleScenarioOrder.matched &&
        pair.sampleObservableSink.matched,
    );
  }
  assert.equal(
    report.observableEvidence.allMatched,
    report.observableEvidence.processPairs.length > 0 &&
      report.observableEvidence.processPairs.every(item => item.matched === true),
  );
  assert.ok(Array.isArray(report.scenarios));
  assert.deepEqual(report.statisticalMethod, createStatisticalMethodMetadata(), "statisticalMethod metadata mismatch");
  assert.equal(report.scenarios.length, CORE_SCENARIOS.length);
  for (const scenario of report.scenarios) {
    assert.ok(CORE_SCENARIOS.includes(scenario.name), `unknown scenario: ${scenario.name}`);
    assert.equal(typeof scenario.comparable, "boolean");
    assert.ok(Array.isArray(scenario.excludedProcesses), `${scenario.name} excludedProcesses missing`);
    for (const excluded of scenario.excludedProcesses) {
      assert.ok(Number.isInteger(excluded.processIndex) && excluded.processIndex > 0);
      assert.ok(Array.isArray(excluded.reasons) && excluded.reasons.length > 0);
    }
    if (scenario.comparable) {
      assert.ok(Number.isFinite(scenario.godottsx.avgNs), `${scenario.name} godottsx avgNs missing`);
      assert.ok(Number.isFinite(scenario.godotjs.avgNs), `${scenario.name} godotjs avgNs missing`);
      assert.ok(Number.isFinite(scenario.ratio.godottsxToGodotJsAvg), `${scenario.name} ratio missing`);
      assert.ok(Array.isArray(scenario.processes) && scenario.processes.length > 0, `${scenario.name} process comparisons missing`);
      assert.ok(Array.isArray(scenario.processRatios), `${scenario.name} process ratios missing`);
      assert.ok(Number.isFinite(scenario.worstRatio), `${scenario.name} worst ratio missing`);
      assert.ok(Array.isArray(scenario.processRatiosRaw), `${scenario.name} raw process ratios missing`);
      assert.ok(Number.isFinite(scenario.worstRatioRaw), `${scenario.name} raw worst ratio missing`);
      assert.ok(Number.isFinite(scenario.ratio.godottsxToGodotJsAvgRaw), `${scenario.name} raw aggregate ratio missing`);
      for (const process of scenario.processes) {
        assert.ok(Number.isInteger(process.iterations), `${scenario.name} process iterations missing`);
        assert.ok(process.observableEvidence && typeof process.observableEvidence === "object", `${scenario.name} observable evidence missing`);
        assert.ok(Number.isSafeInteger(process.observableEvidence.observableResult), `${scenario.name} observableResult missing`);
        assert.ok(Number.isFinite(process.averageRatioRaw), `${scenario.name} process raw average ratio missing`);
        validateObservableSinkShape(process.observableEvidence.observableSink);
        const pair = report.observableEvidence.processPairs.find(item => item.processIndex === process.processIndex);
        assert.ok(pair, `${scenario.name} process-pair evidence missing`);
        assert.equal(pair.scenarioOrder.matched, true, `${scenario.name} scenario-order evidence mismatch`);
        assert.equal(pair.observableSink.matched, true, `${scenario.name} observable-sink evidence mismatch`);
        const pairScenario = pair.scenarios.find(item => item.name === scenario.name);
        assert.ok(pairScenario && pairScenario.matched, `${scenario.name} matched scenario evidence missing`);
        assert.equal(process.iterations, pairScenario.iterations.agreed);
        assert.equal(process.observableEvidence.observableResult, pairScenario.observableResult.agreed);
        assert.deepEqual(process.observableEvidence.observableSink, pair.observableSink.agreed);
        if (scenario.name === "method_call") {
          assert.equal(process.observableEvidence.methodChildCount, pairScenario.methodChildCount.agreed);
        } else if (scenario.name === "property_get_set") {
          assert.equal(process.observableEvidence.finalProcessMode, pairScenario.finalProcessMode.agreed);
        } else if (scenario.name === "signal_callback") {
          assert.equal(
            process.observableEvidence.signalCallbackInvocationCount,
            pairScenario.signalCallbackInvocationCount.agreed,
          );
          assert.equal(
            process.observableEvidence.nativeSignalConnectionCount,
            pairScenario.nativeSignalConnectionCount.agreed,
          );
          assert.equal(process.observableEvidence.signalConnectedQueryCount, pairScenario.signalConnectedQueryCount.agreed);
          assert.equal(process.observableEvidence.signalConnectAttemptCount, pairScenario.signalConnectAttemptCount.agreed);
          assert.equal(
            process.observableEvidence.nativeSignalConnectionCreateCount,
            pairScenario.nativeSignalConnectionCreateCount.agreed,
          );
        }
      }
      assert.ok(scenario.statistics && typeof scenario.statistics === "object", `${scenario.name} statistics missing`);
    }
    validateScenarioDerivedState(scenario);
  }
  const expectedSummary = {
    totalCoreScenarios: CORE_SCENARIOS.length,
    comparableScenarios: report.scenarios.filter(item => item.comparable === true).length,
    godottsxNotSlowerScenarios: report.scenarios.filter(item => item.godottsxNotSlower === true).length,
    slowerScenarios: report.scenarios
      .filter(item => item.comparable === true && item.godottsxNotSlower === false)
      .map(item => item.name),
  };
  assert.deepEqual(report.summary, expectedSummary, "report summary mismatch");
  const expectedWarnings = deriveReportWarnings(report);
  assert.deepEqual(report.warnings, expectedWarnings, "report warnings mismatch");
  if (report.coreComparisonClosed) {
    assert.equal(report.observableEvidence.allMatched, true, "closed report observable evidence mismatch");
    assert.equal(hasReliableRuntimeMetrics({ runtimeMetrics: report.runtimeMetrics }), true, "closed report runtime metrics invalid");
    assert.equal(report.engineTypedHostEvidence?.allSatisfied, true, "closed report engine typed Host evidence invalid");
  }
  const expectedFinalState = deriveCoreComparisonState(report);
  assert.deepEqual(
    {
      coreEvidenceValid: report.coreEvidenceValid,
      coreComparisonClosed: report.coreComparisonClosed,
      coreComparisonNoSlowerObserved: report.coreComparisonNoSlowerObserved,
      observation: report.observation,
      reason: report.reason,
    },
    expectedFinalState,
    "core comparison state mismatch",
  );
  if (report.coreEvidenceValid) {
    assert.equal(report.coreComparisonClosed, true);
  }
  if (report.coreComparisonNoSlowerObserved) {
    assert.deepEqual(report.blockers, [], "positive core observation must have no blockers");
    assert.equal(report.coreComparisonClosed, true);
    assert.equal(report.summary.slowerScenarios.length, 0);
    assert.equal(report.summary.godottsxNotSlowerScenarios, CORE_SCENARIOS.length);
    assert.equal(report.inputs.godottsx.processes.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.inputs.godotjs.processes.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.processLineage.verified, true);
    assert.equal(report.processLineage.slots.length, PROCESS_SAMPLE_COUNT);
    assert.equal(
      report.processLineage.slots.every(slot => ["godotjs", "godottsx"].every(engine =>
        slot[engine].provenanceVerification?.verified === true,
      )),
      true,
    );
    assert.equal(report.inputs.godottsx.processes.every(item => item.provenanceVerified === true), true);
    assert.equal(report.inputs.godotjs.processes.every(item => item.provenanceVerified === true), true);
    assert.equal(report.environment.processPairs.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.environment.processPairs.every(item => item.comparable === true), true);
    assert.equal(report.environment.withinEngine.godottsx.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.environment.withinEngine.godotjs.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.environment.withinEngine.godottsx.every(item => item.mismatches.length === 0), true);
    assert.equal(report.environment.withinEngine.godotjs.every(item => item.mismatches.length === 0), true);
    assert.equal(report.runtimeMetricsByProcess.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.runtimeMetricsByProcess.every(item => item.nativeCellCreateCount === 0), true);
    assert.equal(report.engineTypedHostEvidence.allSatisfied, true);
    assert.equal(report.engineTypedHostEvidence.processes.length, PROCESS_SAMPLE_COUNT);
    assert.equal(report.nativeContainerConstructorIdentityByProcess.length, PROCESS_SAMPLE_COUNT);
    assert.equal(
      report.nativeContainerConstructorIdentityByProcess.every(
        item => inspectNativeContainerConstructorIdentity(item).valid,
      ),
      true,
    );
    for (const scenario of report.scenarios) {
      assert.equal(scenario.processes.length, PROCESS_SAMPLE_COUNT);
      assert.equal(scenario.processRatios.length, PROCESS_SAMPLE_COUNT);
      assert.equal(scenario.worstRatioRaw <= 1, true);
      assert.equal(scenario.processRatiosRaw.every(value => value <= 1), true);
      assert.equal(scenario.statistics.geometricMeanRaw <= 1, true);
      assert.equal(scenario.statistics.bootstrap.upperBoundRaw <= 1, true);
      assert.equal(scenario.statistics.signTest.pValue <= 0.05, true);
    }
  }
  return true;
}

function resolveSampleSet(options, expectedEngine) {
  const pluralSamples = options[`${expectedEngine}Samples`];
  const pluralPaths = options[`${expectedEngine}SamplePaths`];
  let inputs = [];
  let sourceKind = "missing";
  if (Array.isArray(pluralPaths)) {
    inputs = pluralPaths.map(samplePath => ({ samplePath }));
    sourceKind = "paths";
  } else if (Array.isArray(pluralSamples)) {
    inputs = pluralSamples.map(sample => ({ sample }));
    sourceKind = "inline-array";
  } else if (options[`${expectedEngine}SamplePath`]) {
    inputs = [{ samplePath: options[`${expectedEngine}SamplePath`] }];
    sourceKind = "path";
  } else if (options[`${expectedEngine}Sample`]) {
    inputs = [{ sample: options[`${expectedEngine}Sample`] }];
    sourceKind = "inline";
  }
  return {
    engine: expectedEngine,
    sourceKind,
    records: inputs.map((input, index) => resolveSample(
      input.sample,
      input.samplePath,
      expectedEngine,
      index + 1,
      sourceKind === "paths" || sourceKind === "inline-array",
    )),
  };
}

function resolveSample(sample, samplePath, expectedEngine, processIndex, requireFormalSample, hooks = {}) {
  if (sample) {
    try {
      assertStrictJsonDomain(sample, `${expectedEngine} inline sample`);
      validateSample(sample, expectedEngine, requireFormalSample);
      return { sample, source: "inline", processIndex, provenanceVerified: false };
    } catch (error) {
      return { sample: null, source: "inline", processIndex, provenanceVerified: false, error: error.message };
    }
  }
  if (!samplePath) return { sample: null, source: "", processIndex, provenanceVerified: false, error: "sample path missing" };
  const resolved = path.resolve(root, samplePath);
  let parsed = null;
  try {
    const sampleCapture = captureTrustedArtifact(
      resolved,
      path.dirname(resolved),
      "benchmark sample",
      { json: true, kind: "sample", hooks },
    );
    parsed = sampleCapture.value;
    validateSample(parsed, expectedEngine, requireFormalSample);
    const provenance = verifyBenchmarkProvenance(resolved, expectedEngine, sampleCapture, processIndex, hooks);
    if (expectedEngine === "godottsx" && provenance.verified) {
      const raw = provenance.rawSample;
      const normalizedRawIdentity = normalizeNativeContainerConstructors(raw.nativeContainerConstructors);
      assert.deepEqual(
        parsed.nativeContainerConstructors,
        normalizedRawIdentity,
        "nativeContainerConstructors normalized sample does not match provenance raw sample",
      );
    }
    return {
      sample: parsed,
      source: path.relative(root, resolved).replace(/\\/g, "/"),
      absolutePath: resolved,
      processIndex,
      provenanceVerified: provenance.verified,
      provenance: provenance.details,
      provenancePath: provenance.provenancePath,
      provenanceFile: provenance.provenanceFile,
      ...(provenance.verified ? {} : { provenanceFailure: provenance.errorDetails || { message: provenance.error || "unknown provenance failure" } }),
      sampleCapture,
    };
  } catch (error) {
    return {
      sample: null,
      source: path.relative(root, resolved).replace(/\\/g, "/"),
      absolutePath: resolved,
      processIndex,
      provenanceVerified: false,
      error: error.message,
      errorDetails: serializeBenchmarkFailure(error),
    };
  }
}

function validRecords(sampleSet) {
  return sampleSet.records.filter(record => record.sample && !record.error);
}

// A Windows PID is only unique while its process instance is alive. The
// benchmark drains each Job before launching the next slot, so the OS may
// legally reuse a PID in a later slot. The supervisor's Job-root creation
// FILETIME is already authenticated by provenance validation and identifies
// the actual process instance. If it is absent, retain the PID-only fallback
// so incomplete evidence fails closed instead of accepting a collision.
function processIdentityKey(record) {
  const processId = record?.sample?.processId;
  if (!Number.isInteger(processId) || processId <= 0) return null;
  const root = record?.provenance?.scheduling?.job?.root;
  const rootProcessId = root?.processId;
  const creationTimeFileTime = root?.creationTimeFileTime;
  if (
    rootProcessId === processId &&
    typeof creationTimeFileTime === "string" &&
    /^\d+$/u.test(creationTimeFileTime)
  ) {
    return `${processId}:${creationTimeFileTime}`;
  }
  return `pid:${processId}`;
}

function collectSampleSetBlockers(sampleSet, blockers) {
  const records = sampleSet.records;
  const valid = validRecords(sampleSet);
  if (valid.length === 0) blockers.push(`${sampleSet.engine}-measured-sample-missing`);
  if (records.length !== PROCESS_SAMPLE_COUNT) {
    blockers.push(`process-sample-count:${sampleSet.engine}:${records.length}-of-${PROCESS_SAMPLE_COUNT}`);
  }
  for (const record of records) {
    if (!record.sample || record.error) {
      blockers.push(`invalid-sample:${sampleSet.engine}:process-${record.processIndex}:${record.error || "unknown"}`);
      continue;
    }
    if (record.provenanceVerified !== true) {
      blockers.push(records.length === 1
        ? `unverified-provenance:${sampleSet.engine}`
        : `unverified-provenance:${sampleSet.engine}:process-${record.processIndex}`);
    }
  }
  if (valid.length !== records.length && valid.length !== 0) {
    blockers.push(`process-sample-count:${sampleSet.engine}:${valid.length}-of-${PROCESS_SAMPLE_COUNT}`);
  }
  const processIdentities = valid.map(processIdentityKey).filter(Boolean);
  if (processIdentities.length === PROCESS_SAMPLE_COUNT && new Set(processIdentities).size !== PROCESS_SAMPLE_COUNT) {
    blockers.push(`process-id-duplicate:${sampleSet.engine}`);
  }
  collectArtifactIdentityBlockers(sampleSet, blockers);
}

function collectNativeContainerConstructorIdentityBlockers(sampleSet, blockers) {
  for (const record of sampleSet.records) {
    const inspection = inspectNativeContainerConstructorIdentity(
      record.sample?.nativeContainerConstructors,
    );
    const prefix = inspection.missing
      ? "missing-native-container-constructor-identity"
      : "invalid-native-container-constructor-identity";
    if (inspection.missing) {
      blockers.push(`${prefix}:process-${record.processIndex}`);
      continue;
    }
    for (const detail of inspection.invalidDetails) {
      blockers.push(
        `${prefix}:process-${record.processIndex}${detail ? `:${detail}` : ""}`,
      );
    }
  }
}

function inspectNativeContainerConstructorIdentity(value) {
  if (value === undefined || value === null) {
    return { missing: true, valid: false, invalidDetails: [] };
  }
  const invalidDetails = [];
  if (typeof value !== "object" || Array.isArray(value)) {
    return { missing: false, valid: false, invalidDetails: [""] };
  }

  if (!Array.isArray(value.names)) {
    invalidDetails.push("");
  } else {
    if (value.names.length !== NATIVE_CONTAINER_CONSTRUCTOR_NAMES.length) {
      invalidDetails.push("");
    }
    for (let index = 0; index < NATIVE_CONTAINER_CONSTRUCTOR_NAMES.length; index += 1) {
      const expected = NATIVE_CONTAINER_CONSTRUCTOR_NAMES[index];
      if (!value.names.includes(expected)) invalidDetails.push(expected);
      else if (value.names[index] !== expected) invalidDetails.push("");
    }
    for (const name of value.names) {
      if (!NATIVE_CONTAINER_CONSTRUCTOR_NAMES.includes(name)) invalidDetails.push(String(name));
    }
  }

  const identities = value.identityByName;
  if (!identities || typeof identities !== "object" || Array.isArray(identities)) {
    invalidDetails.push("");
  } else {
    for (const name of NATIVE_CONTAINER_CONSTRUCTOR_NAMES) {
      if (!Object.hasOwn(identities, name) || identities[name] !== true) {
        invalidDetails.push(name);
      }
    }
    for (const name of Object.keys(identities)) {
      if (!NATIVE_CONTAINER_CONSTRUCTOR_NAMES.includes(name)) invalidDetails.push(name);
    }
  }
  if (value.allRawFactoryIdentity !== true) invalidDetails.push("");

  return {
    missing: false,
    valid: invalidDetails.length === 0,
    invalidDetails: [...new Set(invalidDetails)],
  };
}

function nativeContainerConstructorIdentityProcessSummary(record) {
  const identity = record.sample?.nativeContainerConstructors;
  return {
    processIndex: record.processIndex,
    processId: record.sample?.processId ?? null,
    names: Array.isArray(identity?.names) ? [...identity.names] : [],
    identityByName: identity?.identityByName && typeof identity.identityByName === "object" && !Array.isArray(identity.identityByName)
      ? { ...identity.identityByName }
      : {},
    allRawFactoryIdentity: identity?.allRawFactoryIdentity === true,
  };
}

function collectArtifactIdentityBlockers(sampleSet, blockers) {
  const verified = sampleSet.records.filter(record => record.provenanceVerified === true);
  if (verified.length !== PROCESS_SAMPLE_COUNT) return;
  for (const key of ["sample", "rawSample", "log"]) {
    const hashes = verified.map(record => record.provenance[key]?.sha256).filter(Boolean);
    if (hashes.length === PROCESS_SAMPLE_COUNT && new Set(hashes).size !== PROCESS_SAMPLE_COUNT) {
      blockers.push(`duplicate-artifact-sha:${sampleSet.engine}:${key}:process-set`);
    }
  }
  const provenanceHashes = verified.map(record => record.provenanceFile?.sha256).filter(Boolean);
  if (provenanceHashes.length === PROCESS_SAMPLE_COUNT && new Set(provenanceHashes).size !== PROCESS_SAMPLE_COUNT) {
    blockers.push(`duplicate-artifact-sha:${sampleSet.engine}:provenance:process-set`);
  }
  for (const key of ["executable", "runner", "source"]) {
    const hashes = verified.map(record => record.provenance[key]?.sha256).filter(Boolean);
    if (hashes.length !== PROCESS_SAMPLE_COUNT || new Set(hashes).size !== 1) {
      blockers.push(`inconsistent-artifact-sha:${sampleSet.engine}:${key}`);
    }
  }
  if (sampleSet.engine === "godottsx") {
    const runtimeHashes = verified
      .map(record => record.provenance.runtimeArtifact?.sha256)
      .filter(Boolean);
    if (runtimeHashes.length !== PROCESS_SAMPLE_COUNT || new Set(runtimeHashes).size !== 1) {
      blockers.push("inconsistent-artifact-sha:godottsx:runtimeArtifact");
    }
  }
}

function sampleSetInputSummary(sampleSet) {
  const processSummaries = sampleSet.records.map(sampleInputSummary);
  const first = processSummaries.find(item => item.present) || {
    present: false,
    processIndex: null,
    processId: null,
    source: "",
    absolutePath: "",
    engine: null,
    sampleSource: null,
    platform: null,
    godotVersion: null,
    jsEngine: null,
    jsEngineVersion: null,
    buildType: null,
    clockSource: null,
    timingBoundary: null,
    provenanceVerified: false,
    provenance: null,
    provenancePath: "",
    provenanceFile: null,
    device: null,
  };
  return {
    ...first,
    expectedProcessCount: PROCESS_SAMPLE_COUNT,
    processCount: sampleSet.records.length,
    processes: processSummaries,
  };
}

function createProcessLineage(provided, godottsxSet, godotjsSet, hooks = {}) {
  if (provided === undefined || provided === null) {
    return {
      schemaVersion: 1,
      source: "synthetic-inline",
      runRoot: "",
      verified: false,
      blockers: ["process-lineage-missing"],
      slots: createSyntheticProcessSlots(godottsxSet, godotjsSet),
    };
  }
  const blockers = [];
  if (!provided || typeof provided !== "object" || Array.isArray(provided)) {
    return {
      schemaVersion: 1,
      source: "provided-invalid",
      runRoot: "",
      verified: false,
      blockers: ["process-lineage-invalid-schema"],
      slots: [],
    };
  }
  const preflight = preflightProcessLineage(provided);
  if (preflight) {
    return {
      schemaVersion: 1,
      source: "provided-invalid",
      runRoot: "",
      verified: false,
      blockers: [preflight],
      slots: [],
    };
  }
  if (provided.schemaVersion !== 1) blockers.push("process-lineage-invalid-schema-version");
  const runRoot = typeof provided.runRoot === "string" ? path.resolve(provided.runRoot) : "";
  if (!runRoot || !path.isAbsolute(provided.runRoot) || runRoot !== provided.runRoot) {
    blockers.push("process-lineage-run-root-invalid");
  } else {
    try {
      trustedDirectoryRealPath(runRoot, "benchmark process lineage run root");
    } catch (_error) {
      blockers.push("process-lineage-run-root-verification");
    }
  }
  const slots = Array.isArray(provided.slots) ? structuredClone(provided.slots) : [];
  if (!Array.isArray(provided.slots)) blockers.push("process-lineage-slots-missing");
  if (slots.length !== PROCESS_SAMPLE_COUNT) {
    blockers.push(`process-lineage-slot-count:${slots.length}-of-${PROCESS_SAMPLE_COUNT}`);
  }
  const processIndexes = slots.map(slot => slot?.processIndex);
  if (new Set(processIndexes).size !== processIndexes.length) blockers.push("process-lineage-duplicate-process-index");
  const artifactPaths = new Set();
  for (let slotOffset = 0; slotOffset < slots.length; slotOffset += 1) {
    const slot = slots[slotOffset];
    const expectedProcessIndex = slotOffset + 1;
    if (!slot || typeof slot !== "object" || Array.isArray(slot)) {
      blockers.push(`process-lineage-slot-invalid:process-${expectedProcessIndex}`);
      continue;
    }
    if (slot.processIndex !== expectedProcessIndex) {
      blockers.push(`process-lineage-process-order:slot-${expectedProcessIndex}`);
    }
    const expectedLaunchOrder = BENCHMARK_SLOT_PLAN[expectedProcessIndex - 1];
    if (!expectedLaunchOrder || !Array.isArray(slot.launchOrder) || !arraysEqual(slot.launchOrder, expectedLaunchOrder)) {
      blockers.push(`process-lineage-launch-order:process-${expectedProcessIndex}`);
    }
    for (const engine of ["godotjs", "godottsx"]) {
      validateProcessLineageEntry({
        engine,
        processIndex: expectedProcessIndex,
        entry: slot[engine],
        sampleSet: engine === "godotjs" ? godotjsSet : godottsxSet,
        runRoot,
        artifactPaths,
        blockers,
        hooks,
      });
    }
  }
  return {
    schemaVersion: 1,
    source: "provided",
    runRoot,
    verified: blockers.length === 0,
    blockers: Array.from(new Set(blockers)),
    slots,
  };
}

function validateProcessLineageEntry({ engine, processIndex, entry, sampleSet, runRoot, artifactPaths, blockers, hooks }) {
  const prefix = `${engine}:process-${processIndex}`;
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    blockers.push(`process-lineage-engine-missing:${prefix}`);
    return;
  }
  if (entry.engine !== engine || entry.processIndex !== processIndex) {
    blockers.push(`process-lineage-binding:${prefix}`);
  }
  const artifactsVerified = validateProcessArtifactPaths(
    entry,
    prefix,
    runRoot,
    artifactPaths,
    blockers,
    hooks,
  );
  if (!Number.isInteger(entry.processId) || entry.processId <= 0) {
    blockers.push(`process-lineage-process-id-invalid:${prefix}`);
  }
  if (!isValidBenchmarkSampleIdentity(entry.sampleIdentity)) {
    blockers.push(`process-lineage-sample-identity-invalid:${prefix}`);
  }
  if (artifactsVerified) {
    verifyProcessDiskEvidence(entry, engine, processIndex, blockers);
  } else {
    entry.provenanceVerification = { verified: false, error: "artifact paths not verified" };
  }
  const record = sampleSet.records[processIndex - 1];
  if (!record || record.error || !record.sample) {
    blockers.push(`process-lineage-sample-binding:${prefix}`);
    return;
  }
  if (!record.absolutePath || path.resolve(entry.outputPath || "") !== path.resolve(record.absolutePath)) {
    blockers.push(`process-lineage-output-binding:${prefix}`);
  }
  if (entry.processId !== record.sample.processId) {
    blockers.push(`process-lineage-process-id-binding:${prefix}`);
  }
  const expectedIdentity = createBenchmarkSampleIdentity(record.sample);
  if (!isValidBenchmarkSampleIdentity(entry.sampleIdentity) ||
      entry.sampleIdentity.algorithm !== expectedIdentity.algorithm ||
      entry.sampleIdentity.canonicalization !== expectedIdentity.canonicalization ||
      entry.sampleIdentity.sha256 !== expectedIdentity.sha256) {
    blockers.push(`process-lineage-sample-identity:${prefix}`);
  }
}

function validateProcessArtifactPaths(entry, prefix, runRoot, artifactPaths, blockers, hooks = {}) {
  if (typeof hooks.onProcessArtifactValidation === "function") hooks.onProcessArtifactValidation({ label: prefix });
  const keys = ["outputPath", "rawSamplePath", "logPath", "provenancePath"];
  let pathsValid = true;
  for (const key of keys) {
    const value = entry[key];
    if (typeof value !== "string" || value.length === 0 || !path.isAbsolute(value) || path.resolve(value) !== value) {
      blockers.push(`process-lineage-artifact-path-invalid:${prefix}:${key}`);
      pathsValid = false;
      continue;
    }
    const identity = process.platform === "win32" ? value.toLowerCase() : value;
    if (artifactPaths.has(identity)) blockers.push(`process-lineage-duplicate-artifact-path:${prefix}:${key}`);
    artifactPaths.add(identity);
  }
  if (!pathsValid) return false;
  const expected = deriveBenchmarkArtifactPaths(entry.outputPath);
  for (const key of ["rawSamplePath", "logPath", "provenancePath"]) {
    if (entry[key] !== expected[key]) {
      blockers.push(`process-lineage-noncanonical-artifact-path:${prefix}:${key}`);
      pathsValid = false;
    }
  }
  const expectedOutputPath = runRoot
    ? path.join(runRoot, `slot-${entry.processIndex}`, entry.engine, "sample.json")
    : "";
  if (!expectedOutputPath || entry.outputPath !== expectedOutputPath) {
    blockers.push(`process-lineage-canonical-layout:${prefix}`);
    pathsValid = false;
  }
  let filesVerified = true;
  try {
    for (const key of keys) {
      trustedFileRealPath(entry[key], runRoot, `benchmark process ${prefix} ${key}`);
    }
  } catch (_error) {
    blockers.push(`process-lineage-artifact-verification:${prefix}`);
    filesVerified = false;
  }
  return pathsValid && filesVerified;
}

function preflightProcessLineage(provided) {
  try {
    assertPlainLineageObject(provided, "processLineage");
    assertExactLineageKeys(provided, ["schemaVersion", "runRoot", "slots"], "processLineage");
  } catch (error) {
    return `process-lineage-schema:${error.message}`;
  }
  const slotsDescriptor = Object.getOwnPropertyDescriptor(provided, "slots");
  if (!slotsDescriptor || !Object.hasOwn(slotsDescriptor, "value") || !Array.isArray(slotsDescriptor.value)) {
    return "process-lineage-slots-missing";
  }
  const slots = slotsDescriptor.value;
  if (slots.length !== PROCESS_SAMPLE_COUNT) {
    return `process-lineage-slot-count:${slots.length}-of-${PROCESS_SAMPLE_COUNT}`;
  }
  for (let slotIndex = 0; slotIndex < PROCESS_SAMPLE_COUNT; slotIndex += 1) {
    const slotDescriptor = Object.getOwnPropertyDescriptor(slots, String(slotIndex));
    if (!slotDescriptor || !Object.hasOwn(slotDescriptor, "value")) {
      return `process-lineage-slot-invalid:process-${slotIndex + 1}`;
    }
    const slot = slotDescriptor.value;
    if (!slot || typeof slot !== "object" || Array.isArray(slot)) {
      return `process-lineage-slot-invalid:process-${slotIndex + 1}`;
    }
    try {
      assertPlainLineageObject(slot, `processLineage.slots[${slotIndex}]`);
      assertExactLineageKeys(
        slot,
        ["processIndex", "launchOrder", "godotjs", "godottsx"],
        `processLineage.slots[${slotIndex}]`,
      );
    } catch (error) {
      return `process-lineage-schema:${error.message}`;
    }
    for (const engine of ["godotjs", "godottsx"]) {
      const engineDescriptor = Object.getOwnPropertyDescriptor(slot, engine);
      const entry = engineDescriptor && Object.hasOwn(engineDescriptor, "value")
        ? engineDescriptor.value
        : null;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return `process-lineage-engine-missing:${engine}:process-${slotIndex + 1}`;
      }
      try {
        assertPlainLineageObject(entry, `processLineage.slots[${slotIndex}].${engine}`);
        assertExactLineageKeys(entry, [
          "engine",
          "processIndex",
          "outputPath",
          "rawSamplePath",
          "logPath",
          "provenancePath",
          "processId",
          "sampleIdentity",
          "provenanceVerification",
          "provenanceEvidence",
        ], `processLineage.slots[${slotIndex}].${engine}`);
      } catch (error) {
        return `process-lineage-schema:${error.message}`;
      }
    }
  }
  try {
    assertLineageJsonDomain(provided);
  } catch (error) {
    return `process-lineage-budget:${error.message}`;
  }
  return null;
}

function assertPlainLineageObject(value, label) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${label} must be a plain object`);
  const prototype = Object.getPrototypeOf(value);
  assert.equal(prototype === Object.prototype || prototype === null, true, `${label} must be a plain object`);
}

function assertExactLineageKeys(value, allowedKeys, label) {
  assert.equal(Object.getOwnPropertySymbols(value).length, 0, `${label} symbol keys are forbidden`);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const [key, descriptor] of Object.entries(descriptors)) {
    assert.equal(Object.hasOwn(descriptor, "value"), true, `${label}.${key} accessors are forbidden`);
    assert.equal(allowedKeys.includes(key), true, `${label}.${key} is not allowed`);
  }
  for (const key of allowedKeys) {
    assert.equal(Object.hasOwn(descriptors, key), true, `${label}.${key} is required`);
  }
}

function assertLineageJsonDomain(rootValue) {
  const active = new Set();
  let nodes = 0;
  const visit = (value, depth) => {
    nodes += 1;
    assert.ok(nodes <= LINEAGE_MAX_NODES, "node limit exceeded");
    assert.ok(depth <= LINEAGE_MAX_DEPTH, "depth limit exceeded");
    if (value === null || typeof value === "boolean") return;
    if (typeof value === "string") {
      assert.ok(value.length <= LINEAGE_MAX_STRING_LENGTH, "string or path length limit exceeded");
      return;
    }
    if (typeof value === "number") {
      assert.ok(Number.isFinite(value), "non-finite numbers are forbidden");
      return;
    }
    assert.equal(typeof value, "object", `non-JSON ${typeof value} value is forbidden`);
    assert.equal(active.has(value), false, "cycle detected");
    active.add(value);
    try {
      if (Array.isArray(value)) {
        assert.equal(Object.getPrototypeOf(value), Array.prototype, "array prototype must be plain");
        assert.ok(value.length <= LINEAGE_MAX_ARRAY_LENGTH, "array length limit exceeded");
        const descriptors = Object.getOwnPropertyDescriptors(value);
        const ownNames = Object.keys(descriptors).filter(key => key !== "length");
        assert.equal(ownNames.length, value.length, "dense array indices required");
        for (let index = 0; index < value.length; index += 1) {
          const descriptor = descriptors[String(index)];
          assert.ok(descriptor && Object.hasOwn(descriptor, "value"), `dense array index ${index} required`);
          assert.equal(descriptor.enumerable, true, `array index ${index} must be enumerable`);
          visit(descriptor.value, depth + 1);
        }
        return;
      }
      assertPlainLineageObject(value, "lineage value");
      const descriptors = Object.getOwnPropertyDescriptors(value);
      assert.equal(Object.getOwnPropertySymbols(value).length, 0, "symbol key is forbidden");
      for (const [key, descriptor] of Object.entries(descriptors)) {
        assert.equal(Object.hasOwn(descriptor, "value"), true, "accessor is forbidden");
        assert.equal(descriptor.enumerable, true, `${key} must be enumerable`);
        visit(descriptor.value, depth + 1);
      }
    } finally {
      active.delete(value);
    }
  };
  visit(rootValue, 0);
}

function verifyProcessDiskEvidence(entry, engine, processIndex, blockers) {
  const label = `${engine}:process-${processIndex}`;
  try {
    const provenance = validateBenchmarkProvenanceArtifact(entry.outputPath, engine, processIndex);
    const diskSample = provenance.sample;
    assert.deepEqual(entry.sampleIdentity, createBenchmarkSampleIdentity(diskSample), "sample identity mismatch");
    assert.equal(entry.processId, diskSample.processId, "processId mismatch");
    if (entry.provenanceVerification !== undefined) {
      assert.equal(entry.provenanceVerification?.verified, true, "declared provenance verification mismatch");
      assert.equal(
        path.resolve(entry.provenanceVerification.provenancePath || ""),
        path.resolve(provenance.provenancePath),
        "declared provenance path mismatch",
      );
      assert.deepEqual(
        entry.provenanceVerification.provenanceFile,
        provenance.provenanceFile,
        "declared provenance sidecar mismatch",
      );
    }
    if (entry.provenanceEvidence !== undefined) {
      assert.equal(
        canonicalJson(entry.provenanceEvidence),
        canonicalJson(provenance.details),
        "declared provenance evidence mismatch",
      );
    }
    entry.provenanceVerification = {
      verified: true,
      provenancePath: provenance.provenancePath,
      provenanceFile: structuredClone(provenance.provenanceFile),
    };
    entry.provenanceEvidence = structuredClone(provenance.details);
  } catch (error) {
    entry.provenanceVerification = {
      verified: false,
      error: error && error.message ? error.message : String(error),
      errorDetails: serializeBenchmarkFailure(error),
    };
    blockers.push(`process-lineage-provenance-verification:${label}`);
  }
}

function createSyntheticProcessSlots(godottsxSet, godotjsSet) {
  const count = Math.max(godottsxSet.records.length, godotjsSet.records.length);
  return Array.from({ length: count }, (_unused, index) => {
    const processIndex = index + 1;
    const launchOrder = index % 2 === 0 ? ["godotjs", "godottsx"] : ["godottsx", "godotjs"];
    const processEntry = (engine, sampleSet) => {
      const record = sampleSet.records[index];
      if (!record) return null;
      const outputPath = record.absolutePath || record.source || "inline";
      const artifacts = record.absolutePath
        ? deriveBenchmarkArtifactPaths(record.absolutePath)
        : { outputPath, rawSamplePath: "", logPath: "", provenancePath: "" };
      return {
        engine,
        processIndex,
        ...artifacts,
        processId: record.sample?.processId ?? null,
        sampleIdentity: record.sample ? createBenchmarkSampleIdentity(record.sample) : null,
        provenanceVerification: { verified: false, error: "inline input has no process lineage" },
        provenanceEvidence: null,
      };
    };
    return {
      processIndex,
      launchOrder,
      godotjs: processEntry("godotjs", godotjsSet),
      godottsx: processEntry("godottsx", godottsxSet),
    };
  });
}

function createBenchmarkSampleIdentity(sample) {
  return {
    algorithm: "sha256",
    canonicalization: STRICT_JSON_CANONICALIZATION,
    sha256: sha256(Buffer.from(canonicalJson(sample), "utf8")),
  };
}

function isValidBenchmarkSampleIdentity(value) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    value.algorithm === "sha256" &&
    value.canonicalization === STRICT_JSON_CANONICALIZATION &&
    typeof value.sha256 === "string" && /^[a-f0-9]{64}$/.test(value.sha256);
}

function assertStrictJsonDomain(value, label = "value") {
  canonicalJson(value, label);
  return value;
}

function canonicalJson(value, label = "value") {
  const active = new Set();
  const budget = { nodes: 0 };
  return canonicalizeStrictJson(value, label, 0, active, budget);
}

function canonicalizeStrictJson(value, label, depth, active, budget) {
  budget.nodes += 1;
  assert.ok(budget.nodes <= STRICT_JSON_MAX_NODES, `${label} exceeds the strict JSON node budget`);
  assert.ok(depth <= STRICT_JSON_MAX_DEPTH, `${label} exceeds the strict JSON depth limit`);
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      assert.ok(value.length <= STRICT_JSON_MAX_STRING_LENGTH, `${label} exceeds the strict JSON string limit`);
      return JSON.stringify(value);
    case "number":
      assert.ok(Number.isFinite(value), `${label} must be a finite strict JSON number`);
      return Object.is(value, -0) ? "0" : JSON.stringify(value);
    case "undefined":
    case "function":
    case "symbol":
    case "bigint":
      throw new TypeError(`${label} contains an unsupported strict JSON ${typeof value}`);
    case "object":
      break;
    default:
      throw new TypeError(`${label} is outside the strict JSON domain`);
  }

  assert.equal(active.has(value), false, `${label} contains a strict JSON cycle`);
  active.add(value);
  try {
    if (Array.isArray(value)) {
      assert.equal(Object.getPrototypeOf(value), Array.prototype, `${label} must be a plain Array`);
      assert.ok(value.length <= STRICT_JSON_MAX_ARRAY_LENGTH, `${label} exceeds the strict JSON array limit`);
      const ownNames = Object.getOwnPropertyNames(value);
      const expectedNames = Array.from({ length: value.length }, (_unused, index) => String(index));
      expectedNames.push("length");
      assert.deepEqual(ownNames.sort(compareOrdinal), expectedNames.sort(compareOrdinal), `${label} must not contain sparse holes or extra properties`);
      const parts = [];
      for (let index = 0; index < value.length; index += 1) {
        assert.equal(Object.hasOwn(value, index), true, `${label}[${index}] is a sparse array hole`);
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        assert.ok(descriptor && Object.hasOwn(descriptor, "value"), `${label}[${index}] must be a data property`);
        parts.push(canonicalizeStrictJson(descriptor.value, `${label}[${index}]`, depth + 1, active, budget));
      }
      return `[${parts.join(",")}]`;
    }

    const prototype = Object.getPrototypeOf(value);
    assert.equal(
      prototype === Object.prototype || prototype === null,
      true,
      `${label} must be a plain object or Array`,
    );
    assert.equal(Object.getOwnPropertySymbols(value).length, 0, `${label} must not contain symbol keys`);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(descriptors).sort(compareOrdinal);
    const parts = [];
    for (const key of keys) {
      assert.ok(key.length <= STRICT_JSON_MAX_STRING_LENGTH, `${label} contains an oversized strict JSON key`);
      const descriptor = descriptors[key];
      assert.equal(descriptor.enumerable, true, `${label}.${key} must be an enumerable strict JSON property`);
      assert.equal(Object.hasOwn(descriptor, "value"), true, `${label}.${key} must be a data property`);
      parts.push(`${JSON.stringify(key)}:${canonicalizeStrictJson(descriptor.value, `${label}.${key}`, depth + 1, active, budget)}`);
    }
    return `{${parts.join(",")}}`;
  } finally {
    active.delete(value);
  }
}

function validateSample(sample, expectedEngine, requireRawSamples = false) {
  assert.equal(sample.schemaVersion, 1);
  assert.equal(sample.engine, expectedEngine);
  assert.equal(sample.sampleSource, "measured-same-device-benchmark");
  assert.ok(typeof sample.buildType === "string" && sample.buildType.length > 0, "buildType missing");
  assert.ok(typeof sample.platform === "string" && sample.platform.length > 0);
  assert.ok(typeof sample.godotVersion === "string" && sample.godotVersion.length > 0);
  assert.ok(typeof sample.jsEngine === "string" && sample.jsEngine.length > 0);
  assert.match(sample.jsEngineVersion, /v8/i, "jsEngineVersion must identify the measured V8 implementation");
  if (expectedEngine === "godottsx") {
    assert.match(
      sample.jsEngineVersion,
      /^v8\s+\d+(?:\.\d+)+$/i,
      "GodotTSX jsEngineVersion must contain the full native V8 version",
    );
  }
  assert.equal(sample.clockSource, "godot.Time.get_ticks_usec");
  assert.equal(sample.timingBoundary, "scenario-run-only-cleanup-outside");
  const measurementProtocol = validateMeasurementProtocol(sample.measurementProtocol);
  assert.equal(sample.measurementOrder, measurementProtocol.name, "measurementOrder mismatch");
  if (requireRawSamples) assert.ok(Number.isInteger(sample.processId) && sample.processId > 0, "processId missing");
  assert.ok(sample.device && typeof sample.device === "object");
  for (const key of ["os", "cpu", "gpu", "runtimeClass"]) {
    assert.ok(typeof sample.device[key] === "string" && sample.device[key].length > 0, `device.${key} missing`);
  }
  assert.ok(Array.isArray(sample.scenarios), "scenarios missing");
  const scenarioNames = sample.scenarios.map((scenario, index) => {
    assert.ok(
      scenario && typeof scenario.name === "string" && scenario.name.length > 0,
      `scenarios[${index}].name missing`,
    );
    return scenario.name;
  });
  assert.equal(
    new Set(scenarioNames).size,
    scenarioNames.length,
    "sample contains a duplicate scenario name",
  );
  for (const name of scenarioNames) {
    assert.ok(ALLOWED_SAMPLE_SCENARIOS.includes(name), `unsupported benchmark scenario: ${name}`);
  }
  validateObservableSink(sample.observableSink, sample.scenarios.length, measurementProtocol);
  validateObservableSink(
    sample.coreObservableSink,
    sample.scenarios.filter(scenario => CORE_SCENARIOS.includes(scenario.name)).length,
    measurementProtocol,
    "coreObservableSink",
  );
  for (const scenario of sample.scenarios) {
    if (CORE_SCENARIOS.includes(scenario.name)) {
      assert.ok(Number(scenario.iterations) >= 10000, `${scenario.name} iterations must be >= 10000`);
    } else {
      assert.ok(
        COMMERCIAL_WORKLOAD_SCENARIOS.includes(scenario.name) && Number(scenario.iterations) >= 1,
        `${scenario.name} canonical workload iterations must be positive`,
      );
    }
    assert.equal(
      Number(scenario.sampleRounds),
      measurementProtocol.sampleRounds,
      `${scenario.name}.sampleRounds must match measurementProtocol.sampleRounds`,
    );
    assert.equal(Object.hasOwn(scenario, "p99Ns"), false, `${scenario.name}.p99Ns is not a supported commercial metric`);
    for (const key of ["avgNs", "p50Ns", "p95Ns", "maxNs"]) {
      assert.ok(Number.isFinite(Number(scenario[key])), `${scenario.name}.${key} must be numeric`);
    }
    for (const key of ["allocBytesPerOp", "peakMemoryBytes"]) {
      assert.ok(Object.hasOwn(scenario, key), `${scenario.name}.${key} missing`);
      assert.ok(scenario[key] === null || Number.isFinite(Number(scenario[key])), `${scenario.name}.${key} must be numeric or null`);
    }
    assert.ok(Number.isSafeInteger(scenario.observableResult), `${scenario.name}.observableResult must be a safe integer`);
    if (scenario.name === "method_call") {
      assert.ok(Number.isSafeInteger(scenario.methodChildCount), "method_call.methodChildCount must be a safe integer");
    } else if (scenario.name === "property_get_set") {
      assert.ok(Number.isSafeInteger(scenario.finalProcessMode), "property_get_set.finalProcessMode must be a safe integer");
    } else if (scenario.name === "signal_callback") {
      assert.ok(
        Number.isSafeInteger(scenario.signalCallbackInvocationCount),
        "signal_callback.signalCallbackInvocationCount must be a safe integer",
      );
      assert.ok(
        Number.isSafeInteger(scenario.nativeSignalConnectionCount),
        "signal_callback.nativeSignalConnectionCount must be a safe integer",
      );
      for (const field of [
        "signalConnectedQueryCount",
        "signalConnectAttemptCount",
        "nativeSignalConnectionCreateCount",
      ]) {
        assert.ok(Number.isSafeInteger(scenario[field]), `signal_callback.${field} must be a safe integer`);
      }
    }
    if (requireRawSamples) {
      assert.ok(Array.isArray(scenario.samplesNs), `${scenario.name}.samplesNs missing`);
      assert.equal(scenario.samplesNs.length, 20, `${scenario.name}.samplesNs must contain 20 rounds`);
      assert.equal(scenario.samplesNs.every(value => Number.isFinite(value) && value > 0), true, `${scenario.name}.samplesNs invalid`);
      const roundStatistics = summarizeRoundSamples(scenario.samplesNs, scenario.name);
      assert.ok(
        Math.abs(Number(scenario.avgNs) - roundStatistics.avgNs) <= 1e-9,
        `${scenario.name}.avgNs does not match samplesNs`,
      );
      for (const key of ["sampleRounds", "p50Ns", "p95Ns", "maxNs"]) {
        assert.equal(Number(scenario[key]), roundStatistics[key], `${scenario.name}.${key} does not match samplesNs`);
      }
    }
  }
}

function validateMeasurementProtocol(value) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), "measurementProtocol missing");
  assert.deepEqual(value, COMMERCIAL_MEASUREMENT_PROTOCOL, "measurementProtocol mismatch");
  return value;
}

function validateObservableSink(
  value,
  scenarioCount,
  measurementProtocol = COMMERCIAL_MEASUREMENT_PROTOCOL,
  label = "observableSink",
) {
  validateObservableSinkShape(value, label);
  assert.equal(
    value.foldCount,
    scenarioCount * (measurementProtocol.warmupRounds + measurementProtocol.sampleRounds),
    `${label}.foldCount mismatch`,
  );
}

function validateObservableSinkShape(value, label = "observableSink") {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${label} missing`);
  assert.equal(value.type, "int32", `${label}.type mismatch`);
  assert.equal(value.algorithm, "imul-xor-signed-safe-integer-v2", `${label}.algorithm mismatch`);
  assert.ok(Number.isInteger(value.value) && value.value >= -2147483648 && value.value <= 2147483647, `${label}.value must be int32`);
  assert.ok(Number.isSafeInteger(value.foldCount) && value.foldCount >= 0, `${label}.foldCount must be a non-negative safe integer`);
}

function validatePairValueEvidence(value, label) {
  assert.ok(value && typeof value === "object", `${label} pair evidence missing`);
  assert.equal(typeof value.matched, "boolean", `${label}.matched missing`);
  assert.equal(value.matched, value.godottsx === value.godotjs, `${label}.matched mismatch`);
  assert.equal(value.agreed, value.matched ? value.godottsx : null, `${label}.agreed mismatch`);
}

function hasReliableRuntimeMetrics(sample) {
  if (!sample || !sample.runtimeMetrics || sample.runtimeMetrics.reliable !== true) return false;
  const metrics = sample.runtimeMetrics;
  return typeof metrics.source === "string" && metrics.source.length > 0 &&
    [
      "wrapperAllocationCount",
      "nativeCellCreateCount",
      "releaseQueueDrainCount",
      "reservedRecordCount",
      "awaitingGcReleaseCount",
      "recordAllocationCount",
      "recordReuseCount",
      "gcEnqueueCount",
      "drainedRecordCount",
    ]
      .every(key => isNonnegativeInteger(metrics[key]));
}

function createEngineTypedHostEvidence(records) {
  // A batch has one explicit deployment identity; mixed/unknown modes fail below.
  const requiredMode = records[0]?.sample?.runtimeMetrics?.engineTypedHostMode === "public-gdextension"
    ? "public-gdextension" : ENGINE_TYPED_HOST_REQUIRED_MODE;
  const processes = records.map(record => {
    const metrics = record.sample?.runtimeMetrics || {};
    const capabilities = metrics.engineTypedHostCapabilities;
    const processEvidence = {
      processIndex: record.processIndex,
      processId: record.sample?.processId ?? null,
      mode: metrics.engineTypedHostMode ?? null,
      required: metrics.engineTypedHostRequired ?? null,
      probeEnabled: metrics.engineTypedHostProbeEnabled ?? null,
      available: metrics.engineTypedHostAvailable ?? null,
      abiValid: metrics.engineTypedHostAbiValid ?? null,
      satisfied: metrics.engineTypedHostSatisfied ?? null,
      capabilities: Number.isSafeInteger(capabilities) ? capabilities : null,
      callSuccessCounterEnabled: metrics.engineTypedHostCallSuccessCounterEnabled ?? null,
      resolveSuccessCount: metrics.engineTypedHostResolveSuccessCount ?? null,
      resolveRejectCount: metrics.engineTypedHostResolveRejectCount ?? null,
      callSuccessCount: metrics.engineTypedHostCallSuccessCount ?? null,
      callRejectCount: metrics.engineTypedHostCallRejectCount ?? null,
      generatedMethodDispatchCount: metrics.generatedMethodDispatchCount ?? null,
      generatedPropertyDispatchCount: metrics.generatedPropertyDispatchCount ?? null,
    };
    const failures = [];
    if (processEvidence.mode !== requiredMode) failures.push("mode");
    if (processEvidence.required !== true) failures.push("required");
    if (processEvidence.probeEnabled !== true) failures.push("probe-enabled");
    if (processEvidence.available !== true) failures.push("available");
    if (processEvidence.abiValid !== true) failures.push("abi-valid");
    if (processEvidence.satisfied !== true) failures.push("satisfied");
    if (!Number.isSafeInteger(processEvidence.capabilities) ||
        (processEvidence.capabilities & ENGINE_TYPED_HOST_REQUIRED_CAPABILITIES) !== ENGINE_TYPED_HOST_REQUIRED_CAPABILITIES) {
      failures.push("capabilities");
    }
    if (!isNonnegativeInteger(processEvidence.resolveSuccessCount)) failures.push("resolve-success");
    if (processEvidence.resolveRejectCount !== 0) failures.push("resolve-reject");
    if (processEvidence.callSuccessCounterEnabled === true) {
      if (!isNonnegativeInteger(processEvidence.callSuccessCount) || processEvidence.callSuccessCount === 0) failures.push("call-success");
    } else if (processEvidence.callSuccessCounterEnabled === false) {
      if (processEvidence.callSuccessCount !== 0) failures.push("call-success-counter-disabled-nonzero");
      const generatedDispatchCount =
        processEvidence.generatedMethodDispatchCount + processEvidence.generatedPropertyDispatchCount;
      if (!isNonnegativeInteger(processEvidence.generatedMethodDispatchCount) ||
          !isNonnegativeInteger(processEvidence.generatedPropertyDispatchCount) ||
          generatedDispatchCount === 0) {
        failures.push("generated-dispatch-evidence");
      }
    } else if (!isNonnegativeInteger(processEvidence.callSuccessCount) || processEvidence.callSuccessCount === 0) {
      // Historical samples predate the explicit counter-mode field.
      failures.push("call-success");
    }
    if (processEvidence.callRejectCount !== 0) failures.push("call-reject");
    return { ...processEvidence, satisfiedForEvidence: failures.length === 0, failures };
  });
  const blockers = processes.flatMap(process => process.failures.map(
    failure => `godottsx-engine-typed-host:${failure}:process-${process.processIndex}`,
  ));
  return {
    requiredMode,
    requiredCapabilityMask: ENGINE_TYPED_HOST_REQUIRED_CAPABILITIES,
    allSatisfied: processes.length > 0 && processes.every(process => process.satisfiedForEvidence),
    processes,
    blockers,
  };
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonnegativeFiniteNumber(value) {
  return isFiniteNumber(value) && value >= 0;
}

function isNonnegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function sampleInputSummary(resolvedSample) {
  const sample = resolvedSample.sample;
  if (!sample) {
    return {
      present: false,
      source: resolvedSample.source || "",
      absolutePath: resolvedSample.absolutePath || "",
      processIndex: resolvedSample.processIndex,
      provenanceVerified: false,
      error: resolvedSample.error || "",
      ...(resolvedSample.errorDetails ? { provenanceFailure: resolvedSample.errorDetails } : {}),
    };
  }
  return {
    present: true,
    processIndex: resolvedSample.processIndex,
    processId: sample.processId ?? null,
    source: resolvedSample.source,
    absolutePath: resolvedSample.absolutePath || "",
    engine: sample.engine ?? null,
    sampleSource: sample.sampleSource ?? null,
    platform: sample.platform ?? null,
    godotVersion: sample.godotVersion ?? null,
    jsEngine: sample.jsEngine ?? null,
    jsEngineVersion: sample.jsEngineVersion ?? null,
    buildType: sample.buildType ?? null,
    clockSource: sample.clockSource ?? null,
    timingBoundary: sample.timingBoundary ?? null,
    provenanceVerified: resolvedSample.provenanceVerified === true,
    provenance: resolvedSample.provenance || null,
    provenancePath: resolvedSample.provenancePath || "",
    provenanceFile: resolvedSample.provenanceFile || null,
    ...(resolvedSample.provenanceFailure ? { provenanceFailure: resolvedSample.provenanceFailure } : {}),
    device: sample.device ?? null,
  };
}

function compareEnvironment(godottsx, godotjs) {
  const blockers = [];
  const warnings = [];
  if (!godottsx || !godotjs) {
    return {
      comparable: false,
      sameDevice: false,
      samePlatform: false,
      sameGodotVersion: false,
      sameGodotMajorMinor: false,
      godotVersionCompatibility: "missing",
      sameJsEngine: false,
      sameBuildType: false,
      blockers,
      warnings,
    };
  }
  const sameDevice = ["os", "cpu", "gpu", "runtimeClass"]
    .every(key => String(godottsx.device?.[key] || "") === String(godotjs.device?.[key] || ""));
  const samePlatform = godottsx.platform === godotjs.platform;
  const sameGodotVersion = godottsx.godotVersion === godotjs.godotVersion;
  const godottsxGodotMajorMinor = godotMajorMinor(godottsx.godotVersion);
  const godotjsGodotMajorMinor = godotMajorMinor(godotjs.godotVersion);
  const sameGodotMajorMinor =
    godottsxGodotMajorMinor.length > 0 &&
    godotjsGodotMajorMinor.length > 0 &&
    godottsxGodotMajorMinor === godotjsGodotMajorMinor;
  const godotVersionCompatibility = !godottsxGodotMajorMinor || !godotjsGodotMajorMinor
    ? "mismatch"
    : (sameGodotVersion ? "exact" : (sameGodotMajorMinor ? "same-major-minor" : "mismatch"));
  const sameJsEngine = godottsx.jsEngine === godotjs.jsEngine;
  const sameBuildType = godottsx.buildType === godotjs.buildType;
  if (!sameDevice) blockers.push("device-mismatch");
  if (!samePlatform) blockers.push("platform-mismatch");
  if (godotVersionCompatibility === "mismatch") blockers.push("godot-version-mismatch");
  else if (godotVersionCompatibility === "same-major-minor") warnings.push("godot-patch-version-mismatch");
  if (!sameJsEngine) blockers.push("js-engine-mismatch");
  if (!sameBuildType) blockers.push("build-type-mismatch");
  return {
    comparable: sameDevice && samePlatform && sameGodotMajorMinor && sameJsEngine && sameBuildType,
    sameDevice,
    samePlatform,
    sameGodotVersion,
    sameGodotMajorMinor,
    godotVersionCompatibility,
    sameJsEngine,
    sameBuildType,
    godottsx: {
      platform: godottsx.platform,
      godotVersion: godottsx.godotVersion,
      jsEngine: godottsx.jsEngine,
      buildType: godottsx.buildType,
      device: godottsx.device,
    },
    godotjs: {
      platform: godotjs.platform,
      godotVersion: godotjs.godotVersion,
      jsEngine: godotjs.jsEngine,
      buildType: godotjs.buildType,
      device: godotjs.device,
    },
    blockers,
    warnings,
  };
}

function compareEnvironmentSets(godottsxSet, godotjsSet) {
  const godottsxRecords = validRecords(godottsxSet);
  const godotjsRecords = validRecords(godotjsSet);
  const godottsxByProcess = new Map(godottsxRecords.map(record => [record.processIndex, record]));
  const godotjsByProcess = new Map(godotjsRecords.map(record => [record.processIndex, record]));
  const commonProcessIndexes = [...godottsxByProcess.keys()]
    .filter(processIndex => godotjsByProcess.has(processIndex))
    .sort((left, right) => left - right);
  const processPairs = commonProcessIndexes.map(processIndex => {
    const comparison = compareEnvironment(
      godottsxByProcess.get(processIndex).sample,
      godotjsByProcess.get(processIndex).sample,
    );
    return { processIndex, ...comparison };
  });
  const withinEngine = {
    godottsx: compareWithinEngineEnvironment("godottsx", godottsxRecords),
    godotjs: compareWithinEngineEnvironment("godotjs", godotjsRecords),
  };
  const blockers = [];
  const warnings = [];
  for (const pair of processPairs) {
    blockers.push(...pair.blockers);
    for (const warning of pair.warnings) {
      warnings.push(warning === "godot-patch-version-mismatch"
        ? `godot-patch-version-mismatch:godottsx-vs-godotjs:process-${pair.processIndex}`
        : warning);
    }
    for (const field of environmentMismatchFields(pair)) {
      blockers.push(`environment-pair-mismatch:godottsx-vs-godotjs:process-${pair.processIndex}:${field}`);
    }
  }
  for (const [engine, comparisons] of Object.entries(withinEngine)) {
    for (const comparison of comparisons) {
      blockers.push(...comparison.comparison.blockers);
      if (comparison.comparison.warnings.includes("godot-patch-version-mismatch")) {
        warnings.push(`godot-patch-version-mismatch:${engine}:process-${comparison.processIndex}`);
      }
      for (const field of comparison.mismatches) {
        blockers.push(`environment-inconsistent:${engine}:process-${comparison.processIndex}:${field}`);
      }
    }
  }
  const allComparisons = [
    ...processPairs,
    ...withinEngine.godottsx.map(item => item.comparison),
    ...withinEngine.godotjs.map(item => item.comparison),
  ];
  const primary = processPairs[0] || compareEnvironment(null, null);
  const all = key => processPairs.length > 0 && allComparisons.every(item => item[key] === true);
  return {
    ...primary,
    comparable:
      processPairs.length > 0 &&
      processPairs.every(item => item.comparable === true) &&
      withinEngine.godottsx.every(item => item.mismatches.length === 0) &&
      withinEngine.godotjs.every(item => item.mismatches.length === 0),
    sameDevice: all("sameDevice"),
    samePlatform: all("samePlatform"),
    sameGodotVersion: all("sameGodotVersion"),
    sameGodotMajorMinor: all("sameGodotMajorMinor"),
    godotVersionCompatibility: all("sameGodotVersion")
      ? "exact"
      : (all("sameGodotMajorMinor") ? "same-major-minor" : "mismatch"),
    sameJsEngine: all("sameJsEngine"),
    sameBuildType: all("sameBuildType"),
    processPairs,
    withinEngine,
    blockers: Array.from(new Set(blockers)),
    warnings: Array.from(new Set(warnings)),
  };
}

function compareWithinEngineEnvironment(engine, records) {
  if (records.length === 0) return [];
  const baseline = records[0].sample;
  return records.map(record => {
    const comparison = compareEnvironment(baseline, record.sample);
    return {
      engine,
      baselineProcessIndex: records[0].processIndex,
      processIndex: record.processIndex,
      mismatches: environmentMismatchFields(comparison),
      comparison,
    };
  });
}

function environmentMismatchFields(comparison) {
  return [
    ["device", comparison.sameDevice],
    ["platform", comparison.samePlatform],
    ["godotVersion", comparison.sameGodotMajorMinor],
    ["jsEngine", comparison.sameJsEngine],
    ["buildType", comparison.sameBuildType],
  ].filter(([_field, matches]) => !matches).map(([field]) => field);
}

function godotMajorMinor(version) {
  const match = String(version || "").match(/(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}` : "";
}

function collectMissingCoreScenarios(godottsx, godotjs) {
  const missing = [];
  for (const name of CORE_SCENARIOS) {
    if (godottsx && !findScenario(godottsx, name)) {
      missing.push(`godottsx:${name}`);
    }
    if (godotjs && !findScenario(godotjs, name)) {
      missing.push(`godotjs:${name}`);
    }
  }
  return missing;
}

function collectNonEquivalentCoreScenarios(godottsx, godotjs) {
  const nonEquivalent = [];
  if (!godottsx || !godotjs) {
    return nonEquivalent;
  }
  for (const name of CORE_SCENARIOS) {
    const godottsxScenario = findScenario(godottsx, name);
    const godotjsScenario = findScenario(godotjs, name);
    if (!godottsxScenario || !godotjsScenario) {
      continue;
    }
    if (godottsxScenario.comparableWithGodotJS === false || godotjsScenario.comparableWithGodotTSX === false) {
      nonEquivalent.push(name);
    }
  }
  return nonEquivalent;
}

function collectMissingCoreScenariosForSets(godottsxSet, godotjsSet) {
  const missing = [];
  for (const [engine, sampleSet] of [["godottsx", godottsxSet], ["godotjs", godotjsSet]]) {
    for (const record of validRecords(sampleSet)) {
      for (const name of CORE_SCENARIOS) {
        if (!findScenario(record.sample, name)) missing.push(`${engine}:process-${record.processIndex}:${name}`);
      }
    }
  }
  return missing;
}

function collectNonEquivalentCoreScenariosForSets(godottsxSet, godotjsSet) {
  const nonEquivalent = [];
  const pairCount = Math.min(godottsxSet.records.length, godotjsSet.records.length);
  for (let index = 0; index < pairCount; index += 1) {
    const godottsxRecord = godottsxSet.records[index];
    const godotjsRecord = godotjsSet.records[index];
    const godottsx = godottsxRecord?.error ? null : godottsxRecord?.sample;
    const godotjs = godotjsRecord?.error ? null : godotjsRecord?.sample;
    if (!godottsx || !godotjs) continue;
    for (const name of collectNonEquivalentCoreScenarios(godottsx, godotjs)) {
      nonEquivalent.push(pairCount === 1 ? name : `process-${index + 1}:${name}`);
    }
  }
  return nonEquivalent;
}

function createObservableComparisonEvidence(godottsxSet, godotjsSet, blockers) {
  const processPairs = [];
  const pairCount = Math.min(godottsxSet.records.length, godotjsSet.records.length);
  for (let index = 0; index < pairCount; index += 1) {
    const godottsxRecord = godottsxSet.records[index];
    const godotjsRecord = godotjsSet.records[index];
    const godottsx = godottsxRecord?.error ? null : godottsxRecord?.sample;
    const godotjs = godotjsRecord?.error ? null : godotjsRecord?.sample;
    if (!godottsx || !godotjs) continue;
    const processIndex = index + 1;
    const godottsxFullOrder = godottsx.scenarios.map(item => item.name);
    const godotjsFullOrder = godotjs.scenarios.map(item => item.name);
    const godottsxOrder = coreScenarioOrder(godottsx);
    const godotjsOrder = coreScenarioOrder(godotjs);
    const orderMatched = arraysEqual(godottsxOrder, godotjsOrder);
    if (!orderMatched) blockers.push(`observable-scenario-order-mismatch:process-${processIndex}`);

    const sinkFields = ["type", "algorithm", "value", "foldCount"];
    const sinkMismatches = sinkFields.filter(field => godottsx.coreObservableSink[field] !== godotjs.coreObservableSink[field]);
    for (const field of sinkMismatches) {
      blockers.push(`core-observable-sink-mismatch:process-${processIndex}:${field}`);
    }
    const sinkMatched = sinkMismatches.length === 0;
    const sampleOrderMatched = arraysEqual(godottsxFullOrder, godotjsFullOrder);
    if (!sampleOrderMatched) blockers.push(`sample-scenario-order-mismatch:process-${processIndex}`);
    const sampleSinkMismatches = sinkFields.filter(field => godottsx.observableSink[field] !== godotjs.observableSink[field]);
    for (const field of sampleSinkMismatches) {
      blockers.push(`sample-observable-sink-mismatch:process-${processIndex}:${field}`);
    }
    const sampleSinkMatched = sampleSinkMismatches.length === 0;
    const scenarioEvidence = [];
    for (const name of CORE_SCENARIOS) {
      const godottsxScenario = findScenario(godottsx, name);
      const godotjsScenario = findScenario(godotjs, name);
      if (!godottsxScenario || !godotjsScenario) continue;
      const comparable = godottsxScenario.comparableWithGodotJS !== false && godotjsScenario.comparableWithGodotTSX !== false;
      const iterationsMatched = godottsxScenario.iterations === godotjsScenario.iterations;
      const resultMatched = godottsxScenario.observableResult === godotjsScenario.observableResult;
      const evidence = {
        name,
        comparable,
        iterations: pairValueEvidence(godottsxScenario.iterations, godotjsScenario.iterations),
        observableResult: pairValueEvidence(godottsxScenario.observableResult, godotjsScenario.observableResult),
        invariants: {
          godottsx: scenarioObservableInvariantValid(godottsxScenario),
          godotjs: scenarioObservableInvariantValid(godotjsScenario),
        },
      };
      if (name === "method_call") {
        evidence.methodChildCount = pairValueEvidence(godottsxScenario.methodChildCount, godotjsScenario.methodChildCount);
      } else if (name === "property_get_set") {
        evidence.finalProcessMode = pairValueEvidence(godottsxScenario.finalProcessMode, godotjsScenario.finalProcessMode);
      } else if (name === "signal_callback") {
        evidence.signalCallbackInvocationCount = pairValueEvidence(
          godottsxScenario.signalCallbackInvocationCount,
          godotjsScenario.signalCallbackInvocationCount,
        );
        evidence.nativeSignalConnectionCount = pairValueEvidence(
          godottsxScenario.nativeSignalConnectionCount,
          godotjsScenario.nativeSignalConnectionCount,
        );
        evidence.signalConnectedQueryCount = pairValueEvidence(
          godottsxScenario.signalConnectedQueryCount,
          godotjsScenario.signalConnectedQueryCount,
        );
        evidence.signalConnectAttemptCount = pairValueEvidence(
          godottsxScenario.signalConnectAttemptCount,
          godotjsScenario.signalConnectAttemptCount,
        );
        evidence.nativeSignalConnectionCreateCount = pairValueEvidence(
          godottsxScenario.nativeSignalConnectionCreateCount,
          godotjsScenario.nativeSignalConnectionCreateCount,
        );
      }

      if (comparable) {
        if (!iterationsMatched) blockers.push(`observable-iterations-mismatch:process-${processIndex}:${name}`);
        if (!resultMatched) blockers.push(`observable-result-mismatch:process-${processIndex}:${name}`);
        if (name === "method_call" && !evidence.methodChildCount.matched) {
          blockers.push(`observable-method-child-count-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "property_get_set" && !evidence.finalProcessMode.matched) {
          blockers.push(`observable-final-process-mode-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "signal_callback" && !evidence.signalCallbackInvocationCount.matched) {
          blockers.push(`observable-signal-callback-count-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "signal_callback" && !evidence.nativeSignalConnectionCount.matched) {
          blockers.push(`observable-native-signal-connection-count-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "signal_callback" && !evidence.signalConnectedQueryCount.matched) {
          blockers.push(`observable-signal-connected-query-count-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "signal_callback" && !evidence.signalConnectAttemptCount.matched) {
          blockers.push(`observable-signal-connect-attempt-count-mismatch:process-${processIndex}:${name}`);
        }
        if (name === "signal_callback" && !evidence.nativeSignalConnectionCreateCount.matched) {
          blockers.push(`observable-native-signal-connection-create-count-mismatch:process-${processIndex}:${name}`);
        }
      }

      collectObservableInvariantBlockers("godottsx", processIndex, godottsxScenario, blockers);
      collectObservableInvariantBlockers("godotjs", processIndex, godotjsScenario, blockers);
      evidence.matched = !comparable || (
        scenarioObservableEvidenceMatches(godottsxScenario, godotjsScenario) &&
        evidence.invariants.godottsx &&
        evidence.invariants.godotjs
      );
      scenarioEvidence.push(evidence);
    }

    const matched =
      orderMatched &&
      sinkMatched &&
      scenarioEvidence.every(item => item.matched === true) &&
      sampleOrderMatched &&
      sampleSinkMatched;
    processPairs.push({
      processIndex,
      matched,
      scenarioOrder: {
        matched: orderMatched,
        godottsx: godottsxOrder,
        godotjs: godotjsOrder,
      },
      observableSink: {
        matched: sinkMatched,
        agreed: sinkMatched ? { ...godottsx.coreObservableSink } : null,
        godottsx: { ...godottsx.coreObservableSink },
        godotjs: { ...godotjs.coreObservableSink },
      },
      sampleScenarioOrder: {
        matched: sampleOrderMatched,
        godottsx: godottsxFullOrder,
        godotjs: godotjsFullOrder,
      },
      sampleObservableSink: {
        matched: sampleSinkMatched,
        agreed: sampleSinkMatched ? { ...godottsx.observableSink } : null,
        godottsx: { ...godottsx.observableSink },
        godotjs: { ...godotjs.observableSink },
      },
      scenarios: scenarioEvidence,
    });
  }
  return {
    allMatched: processPairs.length > 0 && processPairs.every(item => item.matched === true),
    processPairs,
  };
}

function collectObservableInvariantBlockers(engine, processIndex, scenario, blockers) {
  if (scenario.name === "method_call") {
    if (scenario.methodChildCount !== 1) {
      blockers.push(`observable-method-child-count-invalid:${engine}:process-${processIndex}:method_call`);
    }
    if (scenario.observableResult !== scenario.iterations) {
      blockers.push(`observable-result-invalid:${engine}:process-${processIndex}:method_call`);
    }
  } else if (scenario.name === "property_get_set") {
    if (scenario.finalProcessMode !== 3) {
      blockers.push(`observable-final-process-mode-invalid:${engine}:process-${processIndex}:property_get_set`);
    }
    if (scenario.observableResult !== Math.floor(scenario.iterations / 2) * 3) {
      blockers.push(`observable-result-invalid:${engine}:process-${processIndex}:property_get_set`);
    }
  } else if (scenario.name === "signal_callback") {
    if (scenario.signalCallbackInvocationCount !== scenario.iterations ||
        scenario.observableResult !== scenario.iterations) {
      blockers.push(`observable-signal-callback-count-invalid:${engine}:process-${processIndex}:signal_callback`);
    }
    if (scenario.nativeSignalConnectionCount !== 1) {
      blockers.push(`observable-native-signal-connection-count-invalid:${engine}:process-${processIndex}:signal_callback`);
    }
    if (scenario.signalConnectedQueryCount !==
        COMMERCIAL_MEASUREMENT_PROTOCOL.warmupRounds + COMMERCIAL_MEASUREMENT_PROTOCOL.sampleRounds) {
      blockers.push(`observable-signal-connected-query-count-invalid:${engine}:process-${processIndex}:signal_callback`);
    }
    if (scenario.signalConnectAttemptCount !== 1) {
      blockers.push(`observable-signal-connect-attempt-count-invalid:${engine}:process-${processIndex}:signal_callback`);
    }
    if (scenario.nativeSignalConnectionCreateCount !== 1) {
      blockers.push(`observable-native-signal-connection-create-count-invalid:${engine}:process-${processIndex}:signal_callback`);
    }
  }
}

function scenarioObservableInvariantValid(scenario) {
  if (scenario.name === "method_call") {
    return scenario.methodChildCount === 1 && scenario.observableResult === scenario.iterations;
  }
  if (scenario.name === "property_get_set") {
    return scenario.finalProcessMode === 3 &&
      scenario.observableResult === Math.floor(scenario.iterations / 2) * 3;
  }
  if (scenario.name === "signal_callback") {
    return scenario.signalCallbackInvocationCount === scenario.iterations &&
      scenario.nativeSignalConnectionCount === 1 &&
      scenario.signalConnectedQueryCount ===
        COMMERCIAL_MEASUREMENT_PROTOCOL.warmupRounds + COMMERCIAL_MEASUREMENT_PROTOCOL.sampleRounds &&
      scenario.signalConnectAttemptCount === 1 &&
      scenario.nativeSignalConnectionCreateCount === 1 &&
      scenario.observableResult === scenario.iterations;
  }
  return true;
}

function pairValueEvidence(godottsx, godotjs) {
  return {
    matched: godottsx === godotjs,
    agreed: godottsx === godotjs ? godottsx : null,
    godottsx,
    godotjs,
  };
}

function scenarioObservableEvidenceMatches(godottsx, godotjs) {
  if (godottsx.iterations !== godotjs.iterations || godottsx.observableResult !== godotjs.observableResult) return false;
  if (godottsx.name === "method_call" && godottsx.methodChildCount !== godotjs.methodChildCount) return false;
  if (godottsx.name === "property_get_set" && godottsx.finalProcessMode !== godotjs.finalProcessMode) return false;
  if (godottsx.name === "signal_callback" &&
      (godottsx.signalCallbackInvocationCount !== godotjs.signalCallbackInvocationCount ||
       godottsx.nativeSignalConnectionCount !== godotjs.nativeSignalConnectionCount ||
       godottsx.signalConnectedQueryCount !== godotjs.signalConnectedQueryCount ||
       godottsx.signalConnectAttemptCount !== godotjs.signalConnectAttemptCount ||
       godottsx.nativeSignalConnectionCreateCount !== godotjs.nativeSignalConnectionCreateCount)) return false;
  return true;
}

function observableSinksEqual(godottsx, godotjs) {
  return ["type", "algorithm", "value", "foldCount"]
    .every(field => godottsx?.[field] === godotjs?.[field]);
}

function arraysEqual(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function coreScenarioOrder(sample) {
  return sample.scenarios
    .filter(scenario => CORE_SCENARIOS.includes(scenario.name))
    .map(scenario => scenario.name);
}

function compareScenario(name, godottsxSet, godotjsSet) {
  const processes = [];
  const excludedProcesses = [];
  const pairCount = Math.max(godottsxSet.records.length, godotjsSet.records.length);
  for (let index = 0; index < pairCount; index += 1) {
    const godottsxRecord = godottsxSet.records[index];
    const godotjsRecord = godotjsSet.records[index];
    const godottsxSample = godottsxRecord?.error ? null : godottsxRecord?.sample;
    const godotjsSample = godotjsRecord?.error ? null : godotjsRecord?.sample;
    const exclusionReasons = [];
    if (!godottsxSample) exclusionReasons.push(`invalid-or-missing-sample:godottsx`);
    if (!godotjsSample) exclusionReasons.push(`invalid-or-missing-sample:godotjs`);
    if (exclusionReasons.length > 0) {
      excludedProcesses.push({ processIndex: index + 1, reasons: exclusionReasons });
      continue;
    }
    const godottsxScenario = godottsxSample
      ? findScenario(godottsxSample, name)
      : null;
    const godotjsScenario = godotjsSample
      ? findScenario(godotjsSample, name)
      : null;
    const equivalent = Boolean(
      godottsxScenario &&
      godotjsScenario &&
      arraysEqual(coreScenarioOrder(godottsxSample), coreScenarioOrder(godotjsSample)) &&
      observableSinksEqual(godottsxSample.coreObservableSink, godotjsSample.coreObservableSink) &&
      godottsxScenario.comparableWithGodotJS !== false &&
      godotjsScenario.comparableWithGodotTSX !== false &&
      scenarioObservableEvidenceMatches(godottsxScenario, godotjsScenario) &&
      scenarioObservableInvariantValid(godottsxScenario) &&
      scenarioObservableInvariantValid(godotjsScenario),
    );
    if (!equivalent) {
      excludedProcesses.push({ processIndex: index + 1, reasons: ["non-equivalent-scenario-evidence"] });
      continue;
    }
    const godottsxMetric = metric(godottsxScenario);
    const godotjsMetric = metric(godotjsScenario);
    const averageRatioRaw = godottsxMetric.avgNs / godotjsMetric.avgNs;
    const averageRatio = round(averageRatioRaw);
    processes.push({
      processIndex: index + 1,
      godottsxProcessId: godottsxSample.processId ?? null,
      godotjsProcessId: godotjsSample.processId ?? null,
      iterations: Number(godottsxScenario.iterations),
      observableEvidence: {
        observableResult: Number(godottsxScenario.observableResult),
        observableSink: { ...godottsxSample.coreObservableSink },
        ...(name === "method_call" ? { methodChildCount: Number(godottsxScenario.methodChildCount) } : {}),
        ...(name === "property_get_set" ? { finalProcessMode: Number(godottsxScenario.finalProcessMode) } : {}),
        ...(name === "signal_callback" ? {
          signalCallbackInvocationCount: Number(godottsxScenario.signalCallbackInvocationCount),
          nativeSignalConnectionCount: Number(godottsxScenario.nativeSignalConnectionCount),
          signalConnectedQueryCount: Number(godottsxScenario.signalConnectedQueryCount),
          signalConnectAttemptCount: Number(godottsxScenario.signalConnectAttemptCount),
          nativeSignalConnectionCreateCount: Number(godottsxScenario.nativeSignalConnectionCreateCount),
        } : {}),
      },
      godottsx: godottsxMetric,
      godotjs: godotjsMetric,
      averageRatioRaw,
      averageRatio,
      godottsxNotSlower: averageRatioRaw <= 1,
    });
  }
  const comparable = processes.length > 0 && new Set(processes.map(item => item.iterations)).size === 1;
  const processRatiosRaw = processes.map(item => item.averageRatioRaw);
  const processRatioGate = evaluateProcessRatios(processRatiosRaw);
  const godottsxMetric = aggregateProcessMetrics(processes.map(item => item.godottsx));
  const godotjsMetric = aggregateProcessMetrics(processes.map(item => item.godotjs));
  const ratioRaw = comparable
    ? avg(processes.map(item => item.godottsx.avgNs)) / avg(processes.map(item => item.godotjs.avgNs))
    : null;
  const ratio = comparable ? round(ratioRaw) : null;
  const allRatiosRaw = [
    ...(ratioRaw === null ? [] : [ratioRaw]),
    ...processRatiosRaw,
  ];
  const worstRatioRaw = allRatiosRaw.length > 0 ? Math.max(...allRatiosRaw) : null;
  const worstRatio = worstRatioRaw === null ? null : round(worstRatioRaw);
  const scenario = {
    name,
    comparable,
    iterations: comparable ? processes[0].iterations : 0,
    godottsx: godottsxMetric,
    godotjs: godotjsMetric,
    processes,
    excludedProcesses,
    processRatios: processes.map(item => item.averageRatio),
    processRatiosRaw,
    worstRatioRaw,
    worstRatio,
    ratio: {
      godottsxToGodotJsAvgRaw: ratioRaw,
      godottsxToGodotJsAvg: ratio,
    },
    statistics: {
      processCountRequired: PROCESS_SAMPLE_COUNT,
      rawTimingGate: true,
      allProcessRatiosNotSlower: processRatioGate.allRatiosNotSlower,
      geometricMeanRaw: processRatioGate.geometricMean,
      geometricMean: processRatioGate.geometricMean === null ? null : round(processRatioGate.geometricMean),
      signTest: processRatioGate.signTest ? { ...processRatioGate.signTest } : null,
      bootstrap: processRatioGate.bootstrap ? {
        ...processRatioGate.bootstrap,
        upperBoundRaw: processRatioGate.bootstrap.upperBound,
        upperBound: round(processRatioGate.bootstrap.upperBound),
      } : null,
    },
    comparabilityNote: comparable ? "" : "missing-or-non-equivalent-process-sample",
    godottsxNotSlower: comparable && processRatioGate.allowed,
  };
  Object.assign(scenario, deriveScenarioObservationState(scenario));
  return scenario;
}

function aggregateProcessMetrics(metrics) {
  if (metrics.length === 0) return { present: false };
  return {
    present: true,
    avgNs: round(avg(metrics.map(item => item.avgNs))),
    p50Ns: round(avg(metrics.map(item => item.p50Ns))),
    p95Ns: round(avg(metrics.map(item => item.p95Ns))),
    sampleRounds: metrics.reduce((sum, item) => sum + item.sampleRounds, 0),
    maxNs: round(Math.max(...metrics.map(item => item.maxNs))),
    allocBytesPerOp: null,
    peakMemoryBytes: null,
  };
}

function findScenario(sample, name) {
  return sample.scenarios.find(item => item.name === name) || null;
}

function metric(scenario) {
  if (!scenario) {
    return {
      present: false,
    };
  }
  const roundStatistics = Array.isArray(scenario.samplesNs) && scenario.samplesNs.length > 0
    ? summarizeRoundSamples(scenario.samplesNs, scenario.name)
    : null;
  return {
    present: true,
    avgNs: roundStatistics?.avgNs ?? Number(scenario.avgNs),
    p50Ns: roundStatistics?.p50Ns ?? Number(scenario.p50Ns),
    p95Ns: roundStatistics?.p95Ns ?? Number(scenario.p95Ns),
    sampleRounds: roundStatistics?.sampleRounds ?? Number(scenario.sampleRounds),
    maxNs: roundStatistics?.maxNs ?? Number(scenario.maxNs),
    allocBytesPerOp: nullableNumber(scenario.allocBytesPerOp),
    peakMemoryBytes: nullableNumber(scenario.peakMemoryBytes),
    samplesNs: Array.isArray(scenario.samplesNs) ? scenario.samplesNs.map(Number) : [],
  };
}

function summarizeRoundSamples(values, label) {
  assert.ok(Array.isArray(values) && values.length > 0, `${label}.samplesNs must be non-empty`);
  const samples = values.map(Number);
  assert.equal(samples.every(value => Number.isFinite(value) && value > 0), true, `${label}.samplesNs invalid`);
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    sampleRounds: samples.length,
    avgNs: avg(samples),
    p50Ns: sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.5))],
    p95Ns: sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95))],
    maxNs: sorted[sorted.length - 1],
  };
}

function validateMetricFromRoundSamples(metricValue, label) {
  const expected = summarizeRoundSamples(metricValue.samplesNs, label);
  for (const key of ["sampleRounds", "avgNs", "p50Ns", "p95Ns", "maxNs"]) {
    assert.equal(metricValue[key], expected[key], `${label}.${key} does not match samplesNs`);
  }
}

function renderMarkdown(report) {
  return [
    "# Windows V8 基础样本对比报告",
    "",
    `- 生成时间：${report.generatedAt}`,
    `- 提交：${report.sourceCommit}`,
    `- 对照对象：${report.comparisonBoundary.comparator}`,
    `- 基础证据有效：${report.coreEvidenceValid ? "是" : "否"}`,
    `- 当前闭合：${report.coreComparisonClosed ? "是" : "否"}`,
    `- 基础样本未观察到慢于对照：${report.coreComparisonNoSlowerObserved ? "是" : "否"}`,
    "- 正式准入：不在本报告判定，只以 canonical 报告为准",
    `- 阻断项：${report.blockers.length > 0 ? report.blockers.join("；") : "无"}`,
    `- 警告项：${report.warnings.length > 0 ? report.warnings.join("；") : "无"}`,
    "",
    "## 环境",
    "",
    `- sameDevice=${report.environment.sameDevice}`,
    `- samePlatform=${report.environment.samePlatform}`,
    `- sameGodotVersion=${report.environment.sameGodotVersion}`,
    `- sameGodotMajorMinor=${report.environment.sameGodotMajorMinor}`,
    `- godotVersionCompatibility=${report.environment.godotVersionCompatibility}`,
    `- sameJsEngine=${report.environment.sameJsEngine}`,
    `- sameBuildType=${report.environment.sameBuildType}`,
    "",
    "## GodotTSX native wrapper counters",
    "",
    `- reliable=${report.runtimeMetrics.reliable === true}`,
    `- source=${report.runtimeMetrics.source || ""}`,
    `- wrapperAllocationCount=${displayMetric(report.runtimeMetrics.wrapperAllocationCount)}`,
    `- nativeCellCreateCount=${displayMetric(report.runtimeMetrics.nativeCellCreateCount)}`,
    `- releaseQueueDrainCount=${displayMetric(report.runtimeMetrics.releaseQueueDrainCount)}`,
    `- reservedRecordCount=${displayMetric(report.runtimeMetrics.reservedRecordCount)}`,
    `- awaitingGcReleaseCount=${displayMetric(report.runtimeMetrics.awaitingGcReleaseCount)}`,
    `- recordAllocationCount=${displayMetric(report.runtimeMetrics.recordAllocationCount)}`,
    `- recordReuseCount=${displayMetric(report.runtimeMetrics.recordReuseCount)}`,
    `- gcEnqueueCount=${displayMetric(report.runtimeMetrics.gcEnqueueCount)}`,
    `- drainedRecordCount=${displayMetric(report.runtimeMetrics.drainedRecordCount)}`,
    "",
    "## GodotTSX runtime metrics by process",
    "",
    "| process | wrapperAllocationCount | nativeCellCreateCount | releaseQueueDrainCount | reservedRecordCount | awaitingGcReleaseCount | recordAllocationCount | recordReuseCount | gcEnqueueCount | drainedRecordCount |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.runtimeMetricsByProcess.map(item => `| process-${item.processIndex} | ${displayMetric(item.wrapperAllocationCount)} | ${displayMetric(item.nativeCellCreateCount)} | ${displayMetric(item.releaseQueueDrainCount)} | ${displayMetric(item.reservedRecordCount)} | ${displayMetric(item.awaitingGcReleaseCount)} | ${displayMetric(item.recordAllocationCount)} | ${displayMetric(item.recordReuseCount)} | ${displayMetric(item.gcEnqueueCount)} | ${displayMetric(item.drainedRecordCount)} |`),
    "",
    "## GodotTSX Engine Typed Host evidence",
    "",
    `- requiredMode=${report.engineTypedHostEvidence.requiredMode}`,
    `- requiredCapabilityMask=${report.engineTypedHostEvidence.requiredCapabilityMask}`,
    `- allSatisfied=${report.engineTypedHostEvidence.allSatisfied}`,
    "",
    "| process | mode | required | probeEnabled | available | abiValid | satisfied | capabilities | callSuccessCounter | resolveSuccess | resolveReject | callSuccess | callReject | generatedDispatch | evidenceReady |",
    "| --- | --- | --- | --- | --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ...report.engineTypedHostEvidence.processes.map(item => `| process-${item.processIndex} | ${item.mode} | ${item.required} | ${item.probeEnabled} | ${item.available} | ${item.abiValid} | ${item.satisfied} | ${displayMetric(item.capabilities)} | ${item.callSuccessCounterEnabled} | ${displayMetric(item.resolveSuccessCount)} | ${displayMetric(item.resolveRejectCount)} | ${displayMetric(item.callSuccessCount)} | ${displayMetric(item.callRejectCount)} | ${displayMetric(item.generatedMethodDispatchCount)}+${displayMetric(item.generatedPropertyDispatchCount)} | ${item.satisfiedForEvidence} |`),
    "",
    "## 正式进程执行链",
    "",
    `- lineageVerified=${report.processLineage.verified}`,
    `- lineageSource=${report.processLineage.source}`,
    `- lineageBlockers=${report.processLineage.blockers.join(",") || "none"}`,
    `- Bootstrap seed=${BOOTSTRAP_SEED}, resamples=${BOOTSTRAP_RESAMPLES}, confidence=${BOOTSTRAP_CONFIDENCE}`,
    "",
    "| slot | launch order | engine | processId | output | raw | log | provenance | identity algorithm | identity canonicalization | identity sha256 | provenance verified | provenance sidecar | provenance SHA-256 | error |",
    "| ---: | --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.processLineage.slots.flatMap(slot => ["godotjs", "godottsx"].map(engine => {
      const entry = slot[engine] || {};
      return `| slot-${slot.processIndex} | ${(slot.launchOrder || []).join(" then ")} | ${engine} | ${displayMetric(entry.processId)} | ${entry.outputPath || ""} | ${entry.rawSamplePath || ""} | ${entry.logPath || ""} | ${entry.provenancePath || ""} | ${entry.sampleIdentity?.algorithm || ""} | ${entry.sampleIdentity?.canonicalization || ""} | ${entry.sampleIdentity?.sha256 || ""} | ${entry.provenanceVerification?.verified === true} | ${entry.provenanceVerification?.provenancePath || ""} | ${entry.provenanceVerification?.provenanceFile?.sha256 || ""} | ${entry.provenanceVerification?.error || ""} |`;
    })),
    "",
    "## Observable semantic evidence",
    "",
    `- allMatched=${report.observableEvidence.allMatched}`,
    "",
    "| process | matched | coreScenarioOrderMatched | coreObservableSinkMatched | sink type (GodotTSX/GodotJS) | sink algorithm (GodotTSX/GodotJS) | sink value (GodotTSX/GodotJS) | sink foldCount (GodotTSX/GodotJS) |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- |",
    ...report.observableEvidence.processPairs.map(observableSinkMarkdownRow),
    "",
    "| process | sampleScenarioOrderMatched | sampleObservableSinkMatched | sample sink value (GodotTSX/GodotJS) | sample sink foldCount (GodotTSX/GodotJS) |",
    "| ---: | --- | --- | --- | --- |",
    ...report.observableEvidence.processPairs.map(sampleObservableSinkMarkdownRow),
    "",
    "| process | scenario | comparable | matched | iterations (GodotTSX/GodotJS) | observableResult (GodotTSX/GodotJS) | methodChildCount (GodotTSX/GodotJS) | finalProcessMode (GodotTSX/GodotJS) | signalCallbackInvocationCount (GodotTSX/GodotJS) | nativeSignalConnectionCount (GodotTSX/GodotJS) | signalConnectedQueryCount (GodotTSX/GodotJS) | signalConnectAttemptCount (GodotTSX/GodotJS) | nativeSignalConnectionCreateCount (GodotTSX/GodotJS) |",
    "| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.observableEvidence.processPairs.flatMap(pair =>
      pair.scenarios.map(scenario => observableScenarioMarkdownRow(pair.processIndex, scenario)),
    ),
    "",
    "## Case 对比",
    "",
    "| case | engine | iterations | sampleRounds | avgNs | p50Ns | p95Ns | maxNs | allocBytesPerOp | peakMemoryBytes |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.scenarios.flatMap(item => [
      metricMarkdownRow(item.name, "GodotTSX", item.iterations, item.godottsx),
      metricMarkdownRow(item.name, "GodotJS", item.iterations, item.godotjs),
    ]),
    "",
    "| case | comparable | process ratios (GodotTSX/GodotJS avg) | worst process ratio | geometric mean | bootstrap upper | sign-test p | aggregate ratio (informational) | GodotTSX 不慢于 GodotJS |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ...report.scenarios.map(item => `| \`${item.name}\` | ${item.comparable} | ${(item.processRatios || []).map(displayMetric).join(", ")} | ${displayMetric(item.worstRatio)} | ${displayMetric(item.statistics.geometricMean)} | ${displayMetric(item.statistics.bootstrap?.upperBound)} | ${displayMetric(item.statistics.signTest?.pValue)} | ${displayMetric(item.ratio.godottsxToGodotJsAvg)} | ${item.godottsxNotSlower} |`),
    "",
    "## 基础报告边界",
    "",
    "- 没有 `measured-same-device-benchmark` GodotJS 输入时，基础对比不成立。",
    "- Puerts/Unity 不参与本报告性能判定。",
    "- `coreComparisonNoSlowerObserved` 只记录基础样本观察，不作正式性能准入判定。",
  ].join("\n");
}

function observableSinkMarkdownRow(pair) {
  const godottsx = pair.observableSink.godottsx;
  const godotjs = pair.observableSink.godotjs;
  return `| ${pair.processIndex} | ${pair.matched} | ${pair.scenarioOrder.matched} | ${pair.observableSink.matched} | ${displayPair(godottsx.type, godotjs.type)} | ${displayPair(godottsx.algorithm, godotjs.algorithm)} | ${displayPair(godottsx.value, godotjs.value)} | ${displayPair(godottsx.foldCount, godotjs.foldCount)} |`;
}

function sampleObservableSinkMarkdownRow(pair) {
  const godottsx = pair.sampleObservableSink.godottsx;
  const godotjs = pair.sampleObservableSink.godotjs;
  return `| ${pair.processIndex} | ${pair.sampleScenarioOrder.matched} | ${pair.sampleObservableSink.matched} | ${displayPair(godottsx.value, godotjs.value)} | ${displayPair(godottsx.foldCount, godotjs.foldCount)} |`;
}

function observableScenarioMarkdownRow(processIndex, scenario) {
  return `| ${processIndex} | \`${scenario.name}\` | ${scenario.comparable} | ${scenario.matched} | ${displayPairEvidence(scenario.iterations)} | ${displayPairEvidence(scenario.observableResult)} | ${displayPairEvidence(scenario.methodChildCount)} | ${displayPairEvidence(scenario.finalProcessMode)} | ${displayPairEvidence(scenario.signalCallbackInvocationCount)} | ${displayPairEvidence(scenario.nativeSignalConnectionCount)} | ${displayPairEvidence(scenario.signalConnectedQueryCount)} | ${displayPairEvidence(scenario.signalConnectAttemptCount)} | ${displayPairEvidence(scenario.nativeSignalConnectionCreateCount)} |`;
}

function displayPairEvidence(value) {
  return value ? displayPair(value.godottsx, value.godotjs) : "n/a";
}

function displayPair(godottsx, godotjs) {
  return `${displayMetric(godottsx)} / ${displayMetric(godotjs)}`;
}

function readJson(filePath) {
  return captureTrustedArtifact(filePath, path.dirname(filePath), "JSON artifact", { json: true }).value;
}

function metricMarkdownRow(name, engine, iterations, values) {
  return `| \`${name}\` | ${engine} | ${iterations} | ${values.sampleRounds} | ${displayRoundedMetric(values.avgNs)} | ${displayRoundedMetric(values.p50Ns)} | ${displayRoundedMetric(values.p95Ns)} | ${displayRoundedMetric(values.maxNs)} | ${displayMetric(values.allocBytesPerOp)} | ${displayMetric(values.peakMemoryBytes)} |`;
}

function displayRoundedMetric(value) {
  return value === null || value === undefined ? "null" : String(round(value));
}

function resolveBenchmarkEvidenceExtensionEvidence(generatedInputs) {
  assert.ok(
    generatedInputs && Array.isArray(generatedInputs.files),
    "Benchmark evidence extension generated-input manifest missing",
  );
  const descriptorSuffix = "/addons/godottsx_benchmark_evidence/godottsx_benchmark_evidence.gdextension";
  const librarySuffix = "/addons/godottsx_benchmark_evidence/bin/windows/release/godottsx_benchmark_evidence.dll";
  const normalizedFiles = generatedInputs.files.map(file => ({
    file,
    normalizedPath: `/${String(file?.path || "").replace(/\\/g, "/")}`,
  }));
  const selectUnique = (suffix, label) => {
    const matches = normalizedFiles.filter(entry => entry.normalizedPath.endsWith(suffix));
    assert.equal(matches.length, 1, `Benchmark evidence extension ${label} must appear exactly once`);
    const value = matches[0].file;
    assert.ok(typeof value.path === "string" && value.path.length > 0, `Benchmark evidence extension ${label} path missing`);
    assert.ok(Number.isSafeInteger(value.bytes) && value.bytes > 0, `Benchmark evidence extension ${label} byte length invalid`);
    assert.match(value.sha256, /^[0-9a-f]{64}$/u, `Benchmark evidence extension ${label} SHA-256 invalid`);
    return {
      path: value.path,
      bytes: value.bytes,
      sha256: value.sha256,
    };
  };
  return {
    descriptor: selectUnique(descriptorSuffix, "descriptor"),
    library: selectUnique(librarySuffix, "library"),
  };
}

function prepareBenchmarkRunEvidence(options) {
  const binding = resolveBenchmarkRunBinding(options);
  const generatedInputs = collectGeneratedInputManifest(binding.projectSourceRootRealPath);
  const evidence = {
    schemaVersion: 1,
    engine: binding.engine,
    command: {
      executableRealPath: binding.executableRealPath,
      args: [...binding.commandArgs],
      projectRealPath: binding.projectRealPath,
      projectBindingMode: binding.projectBindingMode,
      workingDirectoryRealPath: binding.workingDirectoryRealPath,
    },
    output: {
      trustedRoot: binding.outputRootRealPath,
      samplePath: binding.outputNames.sample,
      rawSamplePath: binding.outputNames.rawSample,
      logPath: binding.outputNames.log,
      provenancePath: binding.outputNames.provenance,
    },
    worktree: collectWorktreeEvidence(binding.worktreeRootRealPath),
    executable: trustedFileEvidence(binding.executableRealPath, path.dirname(binding.executableRealPath), "benchmark executable"),
    project: {
      realPath: binding.projectRealPath,
      projectFile: trustedFileEvidence(
        path.join(binding.projectRealPath, "project.godot"),
        binding.projectRealPath,
        "benchmark project.godot",
      ),
    },
    runner: trustedFileEvidence(binding.runnerRealPath, binding.runnerTrustedRootRealPath, "benchmark runner"),
    source: trustedFileEvidence(binding.sourceRealPath, binding.projectSourceRootRealPath, "benchmark source"),
    generatedInputs,
    evidenceExtension: resolveBenchmarkEvidenceExtensionEvidence(generatedInputs),
    runtimeDescriptor: null,
    runtimeArtifact: null,
  };
  if (binding.runtime) {
    evidence.runtimeDescriptor = {
      selectedLibraryKey: binding.runtime.selectedLibraryKey,
      selectedResourcePath: binding.runtime.selectedResourcePath,
      file: trustedFileEvidence(
        binding.runtime.descriptorRealPath,
        binding.runtime.addonRootRealPath,
        "GodotTSX runtime descriptor",
      ),
    };
    evidence.runtimeArtifact = trustedFileEvidence(
      binding.runtime.runtimeRealPath,
      binding.runtime.addonRootRealPath,
      "GodotTSX staged runtime DLL",
    );
  }
  return evidence;
}

function isAllowedConcurrentWorktreePath(normalizedPath) {
  const clean = String(normalizedPath || "").replace(/\\/g, "/");
  const lower = clean.toLowerCase();
  return lower.endsWith(".md") || lower.startsWith("doc/") || lower.startsWith(".github/");
}

function coreWorktreeFields(worktree) {
  return {
    rootRealPath: worktree.rootRealPath,
    head: worktree.head,
    dirty: worktree.dirty,
    patchSha256: worktree.patchSha256,
    statusSha256: worktree.statusSha256,
    trackedDiffSha256: worktree.trackedDiffSha256,
    trackedStateAlgorithm: worktree.trackedStateAlgorithm,
    trackedFileCount: worktree.trackedFileCount,
    untrackedPathSetSha256: worktree.untrackedPathSetSha256,
    untrackedFileCount: worktree.untrackedFileCount,
    untrackedManifestSha256: worktree.untrackedManifestSha256,
  };
}

function parseFileStatesMap(fileStates) {
  const map = new Map();
  for (const entry of fileStates) {
    assert.equal(typeof entry, "string", "worktree fileStates entry must be a string");
    const firstSep = entry.indexOf("\t");
    const secondSep = entry.indexOf("\t", firstSep + 1);
    assert.ok(firstSep > 0 && secondSep > firstSep + 1, `Invalid worktree fileStates entry: ${entry}`);
    const filePath = entry.slice(firstSep + 1, secondSep);
    assert.equal(map.has(filePath), false, `Duplicate worktree fileStates path: ${filePath}`);
    map.set(filePath, entry);
  }
  return map;
}

function compareBenchmarkWorktreeSnapshots(preWorktree, postWorktree) {
  assert.ok(preWorktree && typeof preWorktree === "object", "pre worktree snapshot missing");
  assert.ok(postWorktree && typeof postWorktree === "object", "post worktree snapshot missing");
  if (normalizePathForComparison(preWorktree.rootRealPath) !== normalizePathForComparison(postWorktree.rootRealPath)) {
    return {
      compatible: false,
      exactMatch: false,
      allowedChangedPaths: [],
      disallowedChangedPaths: [],
      reason: `worktree rootRealPath changed (${preWorktree.rootRealPath} -> ${postWorktree.rootRealPath})`,
    };
  }
  if (preWorktree.head !== postWorktree.head) {
    return {
      compatible: false,
      exactMatch: false,
      allowedChangedPaths: [],
      disallowedChangedPaths: [],
      reason: `worktree HEAD changed (${preWorktree.head} -> ${postWorktree.head})`,
    };
  }

  let coreIdentical = false;
  try {
    assert.deepEqual(coreWorktreeFields(postWorktree), coreWorktreeFields(preWorktree));
    coreIdentical = true;
  } catch (_err) {
    coreIdentical = false;
  }

  if (!Array.isArray(preWorktree.fileStates) || !Array.isArray(postWorktree.fileStates)) {
    return {
      compatible: coreIdentical,
      exactMatch: coreIdentical,
      allowedChangedPaths: [],
      disallowedChangedPaths: [],
      reason: coreIdentical ? "" : "legacy worktree snapshot without fileStates changed",
    };
  }

  const preMap = parseFileStatesMap(preWorktree.fileStates);
  const postMap = parseFileStatesMap(postWorktree.fileStates);
  const allPaths = [...new Set([...preMap.keys(), ...postMap.keys()])].sort(compareOrdinal);
  const allowedChangedPaths = [];
  const disallowedChangedPaths = [];
  for (const filePath of allPaths) {
    if (preMap.get(filePath) === postMap.get(filePath)) continue;
    if (isAllowedConcurrentWorktreePath(filePath)) {
      allowedChangedPaths.push(filePath);
    } else {
      disallowedChangedPaths.push(filePath);
    }
  }

  if (disallowedChangedPaths.length > 0) {
    return {
      compatible: false,
      exactMatch: false,
      allowedChangedPaths,
      disallowedChangedPaths,
      reason: `disallowed worktree paths changed: ${disallowedChangedPaths.join(", ")}`,
    };
  }

  if (allowedChangedPaths.length === 0 && !coreIdentical) {
    return {
      compatible: false,
      exactMatch: false,
      allowedChangedPaths: [],
      disallowedChangedPaths: [],
      reason: "worktree core hash changed without an attributable exempt path",
    };
  }

  return {
    compatible: true,
    exactMatch: coreIdentical && allowedChangedPaths.length === 0,
    allowedChangedPaths,
    disallowedChangedPaths: [],
    reason: "",
  };
}

function assertCompatibleBenchmarkRunBoundary(preEvidence, postEvidence, contextLabel) {
  assert.ok(preEvidence && typeof preEvidence === "object", "Benchmark pre-run evidence missing");
  assert.ok(postEvidence && typeof postEvidence === "object", "Benchmark post-run evidence missing");
  try {
    assert.deepEqual(
      { ...postEvidence, worktree: null },
      { ...preEvidence, worktree: null },
    );
  } catch (error) {
    throw new Error(`Immutable benchmark evidence changed ${contextLabel}: ${error.message}`);
  }
  const worktreeCmp = compareBenchmarkWorktreeSnapshots(preEvidence.worktree, postEvidence.worktree);
  if (!worktreeCmp.compatible) {
    throw new Error(`Immutable benchmark evidence changed ${contextLabel}: ${worktreeCmp.reason}`);
  }
  return worktreeCmp;
}

function finalizeBenchmarkRunEvidence(options, preEvidence) {
  assert.ok(preEvidence && typeof preEvidence === "object", "Benchmark pre-run evidence missing");
  const postEvidence = prepareBenchmarkRunEvidence(options);
  const worktreeCmp = assertCompatibleBenchmarkRunBoundary(preEvidence, postEvidence, "during benchmark process");
  return {
    pre: preEvidence,
    post: postEvidence,
    ...(worktreeCmp.allowedChangedPaths.length > 0
      ? { allowedWorktreeChanges: worktreeCmp.allowedChangedPaths }
      : {}),
  };
}

function verifyCurrentBenchmarkInputEvidence(preEvidence, options = {}) {
  assert.ok(preEvidence && typeof preEvidence === "object", "Benchmark immutable evidence missing");
  let worktreeCmp = null;
  if (options.requireCurrentWorktree !== false) {
    const currentWorktree = collectWorktreeEvidence(preEvidence.worktree.rootRealPath);
    worktreeCmp = compareBenchmarkWorktreeSnapshots(preEvidence.worktree, currentWorktree);
    if (!worktreeCmp.compatible) {
      throw new Error(`Benchmark worktree changed after run boundary: ${worktreeCmp.reason}`);
    }
  }
  try {
    assert.deepEqual(
      collectGeneratedInputManifest(preEvidence.generatedInputs.rootRealPath),
      preEvidence.generatedInputs,
    );
  } catch (error) {
    throw new Error(`Generated benchmark input manifest changed after run boundary: ${error.message}`);
  }
  assert.deepEqual(
    preEvidence.evidenceExtension,
    resolveBenchmarkEvidenceExtensionEvidence(preEvidence.generatedInputs),
    "Benchmark evidence extension binding mismatch",
  );
  verifyTrustedFileEvidence(
    preEvidence.executable,
    preEvidence.command.executableRealPath,
    path.dirname(preEvidence.command.executableRealPath),
    "benchmark executable",
  );
  verifyTrustedFileEvidence(
    preEvidence.project.projectFile,
    path.join(preEvidence.command.projectRealPath, "project.godot"),
    preEvidence.command.projectRealPath,
    "benchmark project.godot",
  );
  verifyTrustedFileEvidence(
    preEvidence.runner,
    preEvidence.runner.realPath,
    preEvidence.runner.trustedRoot,
    "benchmark runner",
  );
  verifyTrustedFileEvidence(
    preEvidence.source,
    preEvidence.source.realPath,
    preEvidence.source.trustedRoot,
    "benchmark source",
  );
  if (preEvidence.runtimeDescriptor || preEvidence.runtimeArtifact) {
    assert.ok(
      preEvidence.runtimeDescriptor && preEvidence.runtimeArtifact,
      "Benchmark runtime descriptor/artifact evidence is incomplete",
    );
    verifyTrustedFileEvidence(
      preEvidence.runtimeDescriptor.file,
      preEvidence.runtimeDescriptor.file.realPath,
      preEvidence.runtimeDescriptor.file.trustedRoot,
      "GodotTSX runtime descriptor",
    );
    verifyTrustedFileEvidence(
      preEvidence.runtimeArtifact,
      preEvidence.runtimeArtifact.realPath,
      preEvidence.runtimeArtifact.trustedRoot,
      "GodotTSX runtime artifact",
    );
  }
  return worktreeCmp;
}

function captureBenchmarkRunBoundaryWithHook(options, execute) {
  const preEvidence = prepareBenchmarkRunEvidence(options);
  execute();
  return finalizeBenchmarkRunEvidence(options, preEvidence);
}

function resolveBenchmarkRunBinding(options) {
  assert.ok(options && typeof options === "object", "Benchmark run evidence options missing");
  assert.ok(options.command && typeof options.command === "object", "Benchmark command missing");
  const commandArgs = Array.isArray(options.command.args) ? options.command.args.map(String) : [];
  const pathIndexes = commandArgs.flatMap((value, index) => value === "--path" ? [index] : []);
  assert.ok(pathIndexes.length <= 1, "Benchmark command must contain at most one --path");
  const requestedProjectPath = assertCanonicalInputPath(options.projectDir, "benchmark projectDir");
  const projectRealPath = trustedDirectoryRealPath(requestedProjectPath, "benchmark project");
  const requestedWorkingDirectory = assertCanonicalInputPath(
    options.command.cwd || options.worktreeRoot || root,
    "benchmark command cwd",
  );
  const workingDirectoryRealPath = trustedDirectoryRealPath(requestedWorkingDirectory, "benchmark command cwd");
  let projectBindingMode;
  if (pathIndexes.length === 1) {
    const pathIndex = pathIndexes[0];
    assert.ok(pathIndex + 1 < commandArgs.length, "Benchmark command --path value missing");
    const commandProjectPath = assertCanonicalInputPath(commandArgs[pathIndex + 1], "benchmark command --path");
    assert.equal(
      normalizePathForComparison(trustedDirectoryRealPath(commandProjectPath, "benchmark command project")),
      normalizePathForComparison(projectRealPath),
      "Benchmark command --path does not match projectDir",
    );
    commandArgs[pathIndex + 1] = projectRealPath;
    projectBindingMode = "explicit-path-override";
  } else {
    assert.ok(options.command.cwd, "Benchmark command without --path must provide cwd");
    assert.equal(
      normalizePathForComparison(workingDirectoryRealPath),
      normalizePathForComparison(projectRealPath),
      "Benchmark command cwd does not match projectDir",
    );
    projectBindingMode = "project-working-directory";
  }

  const executablePath = assertCanonicalInputPath(options.command.command, "benchmark executable command");
  const executableRealPath = trustedFileRealPath(executablePath, path.dirname(executablePath), "benchmark executable");
  const worktreeRoot = assertCanonicalInputPath(options.worktreeRoot || root, "benchmark worktree root");
  const worktreeRootRealPath = trustedDirectoryRealPath(worktreeRoot, "benchmark worktree root");
  const projectSourceRoot = assertCanonicalInputPath(options.projectSourceRoot || requestedProjectPath, "project source root");
  const projectSourceRootRealPath = trustedDirectoryRealPath(projectSourceRoot, "project source root");
  const sourcePath = assertCanonicalInputPath(options.sourcePath, "benchmark source path");
  const sourceRealPath = trustedFileRealPath(sourcePath, projectSourceRoot, "benchmark source");
  const runnerTrustedRoot = assertCanonicalInputPath(options.runnerTrustedRoot || worktreeRoot, "runner trusted root");
  const runnerTrustedRootRealPath = trustedDirectoryRealPath(runnerTrustedRoot, "runner trusted root");
  const runnerPath = assertCanonicalInputPath(options.runnerPath, "benchmark runner path");
  const runnerRealPath = trustedFileRealPath(runnerPath, runnerTrustedRoot, "benchmark runner");

  const outputPath = assertCanonicalInputPath(options.outputPath, "benchmark sample output");
  const outputRoot = path.dirname(outputPath);
  fs.mkdirSync(outputRoot, { recursive: true });
  const outputRootRealPath = trustedDirectoryRealPath(outputRoot, "benchmark output root");
  const outputNames = {
    sample: path.basename(outputPath),
    rawSample: path.basename(assertCanonicalInputPath(options.rawSamplePath, "benchmark raw sample output")),
    log: path.basename(assertCanonicalInputPath(options.logPath, "benchmark log output")),
    provenance: path.basename(assertCanonicalInputPath(options.provenancePath, "benchmark provenance output")),
  };
  const canonicalArtifacts = deriveBenchmarkArtifactPaths(outputPath);
  assert.equal(path.resolve(options.rawSamplePath), canonicalArtifacts.rawSamplePath, "Raw sample path is not canonical");
  assert.equal(path.resolve(options.logPath), canonicalArtifacts.logPath, "Benchmark log path is not canonical");
  assert.equal(path.resolve(options.provenancePath), canonicalArtifacts.provenancePath, "Provenance path is not canonical");
  for (const candidate of [outputPath, options.rawSamplePath, options.logPath, options.provenancePath]) {
    assertPathWithin(outputRoot, path.resolve(candidate), "benchmark output path");
  }
  assertCanonicalProvenanceSidecarSet(outputPath, false);

  const engine = String(options.engine || "");
  assert.ok(engine === "godottsx" || engine === "godotjs", `Unsupported benchmark engine: ${engine}`);
  const runtime = engine === "godottsx"
    ? resolveGodotTSXRuntimeBinding(projectRealPath, String(options.runtimeLibraryKey || ""))
    : null;
  return {
    engine,
    commandArgs,
    projectBindingMode,
    workingDirectoryRealPath,
    executableRealPath,
    projectRealPath,
    projectSourceRootRealPath,
    sourceRealPath,
    runnerRealPath,
    runnerTrustedRootRealPath,
    worktreeRootRealPath,
    outputRootRealPath,
    outputNames,
    runtime,
  };
}

function resolveGodotTSXRuntimeBinding(projectRealPath, selectedLibraryKey) {
  assert.match(selectedLibraryKey, /^windows\.(?:debug|release)\.x86_64$/, "Invalid Windows runtime library key");
  const addonRoot = path.join(projectRealPath, "addons", "godottsx_runtime");
  const addonRootRealPath = trustedDirectoryRealPath(addonRoot, "GodotTSX addon root");
  const descriptors = listFilesWithExtension(addonRootRealPath, ".gdextension", 1024);
  assert.equal(descriptors.length, 1, `Multiple or missing GodotTSX runtime descriptors: ${descriptors.length}`);
  const descriptorRealPath = trustedFileRealPath(descriptors[0], addonRootRealPath, "GodotTSX runtime descriptor");
  const source = fs.readFileSync(descriptorRealPath, "utf8").replace(/^\uFEFF/u, "");
  const matches = parseDescriptorLibraryValues(source, selectedLibraryKey);
  assert.equal(matches.length, 1, `Multiple or missing descriptor entries for ${selectedLibraryKey}`);
  const selectedResourcePath = matches[0];
  assert.match(selectedResourcePath, /^res:\/\/addons\/godottsx_runtime\//, "Runtime descriptor path escapes trusted addon root");
  const resourceRelativePath = selectedResourcePath.slice("res://".length);
  assert.equal(resourceRelativePath.split("/").includes(".."), false, "Runtime descriptor path traversal is forbidden");
  const runtimePath = path.join(projectRealPath, ...resourceRelativePath.split("/"));
  const runtimeRealPath = trustedFileRealPath(runtimePath, addonRootRealPath, "GodotTSX staged runtime DLL");
  assert.equal(path.basename(runtimeRealPath).toLowerCase(), "godottsx_runtime.dll", "Unexpected staged runtime DLL name");
  return {
    addonRootRealPath,
    descriptorRealPath,
    runtimeRealPath,
    selectedLibraryKey,
    selectedResourcePath,
  };
}

function parseDescriptorLibraryValues(source, selectedLibraryKey) {
  let section = "";
  const values = [];
  for (const rawLine of String(source).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";") || line.startsWith("#")) continue;
    const sectionMatch = line.match(/^\[([^\]]+)\]$/u);
    if (sectionMatch) {
      section = sectionMatch[1];
      continue;
    }
    if (section !== "libraries") continue;
    const entry = line.match(/^([^=]+?)\s*=\s*"([^"]+)"\s*$/u);
    if (entry && entry[1].trim() === selectedLibraryKey) values.push(entry[2]);
  }
  return values;
}

function listFilesWithExtension(directory, extension, limit) {
  const files = [];
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const candidate = path.join(current, entry.name);
      const stat = fs.lstatSync(candidate, { bigint: true });
      if (stat.isSymbolicLink()) throw new Error(`Trusted path contains a symbolic link or reparse point: ${candidate}`);
      if (entry.isDirectory()) pending.push(candidate);
      else if (entry.isFile() && entry.name.endsWith(extension)) files.push(candidate);
      if (files.length + pending.length > limit) throw new Error(`Trusted descriptor scan exceeded ${limit} entries`);
    }
  }
  return files.sort(compareOrdinal);
}

function collectGeneratedInputManifest(inputRoot) {
  const rootRealPath = trustedDirectoryRealPath(inputRoot, "generated benchmark input root");
  const files = [];
  const pending = [{ directory: rootRealPath, relativePath: "" }];
  const allowedGodotMetadataNames = new Set([".gdignore", "extension_list.cfg"]);
  const maximumEntries = 100000;
  let visitedEntries = 0;

  while (pending.length > 0) {
    const current = pending.pop();
    const entries = fs.readdirSync(current.directory, { withFileTypes: true })
      .sort((left, right) => compareOrdinal(left.name, right.name));
    for (const entry of entries) {
      visitedEntries += 1;
      assert.ok(
        visitedEntries <= maximumEntries,
        `Generated benchmark input manifest exceeded ${maximumEntries} entries`,
      );
      const relativePath = current.relativePath
        ? `${current.relativePath}/${entry.name}`
        : entry.name;
      const normalizedPath = relativePath.replace(/\\/g, "/");
      const absolutePath = path.join(current.directory, entry.name);
      const stat = fs.lstatSync(absolutePath, { bigint: true });
      if (stat.isSymbolicLink()) {
        throw new Error(`Generated benchmark input contains a symbolic link or reparse point: ${absolutePath}`);
      }
      const pathSegments = normalizedPath.split("/");
      const comparableSegments = process.platform === "win32"
        ? pathSegments.map(segment => segment.toLowerCase())
        : pathSegments;
      const godotMetadataIndex = comparableSegments.lastIndexOf(".godot");
      if (godotMetadataIndex >= 0) {
        const metadataSegments = pathSegments.slice(godotMetadataIndex + 1);
        if (stat.isDirectory()) {
          if (metadataSegments.length > 0) continue;
        } else if (
          metadataSegments.length !== 1 ||
          !allowedGodotMetadataNames.has(metadataSegments[0].toLowerCase())
        ) {
          continue;
        }
      }
      if (stat.isDirectory()) {
        pending.push({ directory: absolutePath, relativePath: normalizedPath });
      } else {
        assert.equal(stat.isFile(), true, `Generated benchmark input is not a regular file: ${absolutePath}`);
        const hashed = hashRegularFile(absolutePath, "generated benchmark input");
        files.push({
          path: normalizedPath,
          bytes: hashed.bytes,
          sha256: hashed.sha256,
        });
      }
    }
  }
  files.sort((left, right) => compareOrdinal(left.path, right.path));
  return {
    rootRealPath,
    files,
  };
}

function trustedFileEvidence(filePath, trustedRoot, label) {
  const realPath = trustedFileRealPath(filePath, trustedRoot, label);
  const trustedRootRealPath = trustedDirectoryRealPath(trustedRoot, `${label} trusted root`);
  const relativePath = path.relative(trustedRootRealPath, realPath).replace(/\\/g, "/");
  assert.equal(relativePath.split("/").includes(".."), false, `${label} evidence path traversal is forbidden`);
  const hashed = hashRegularFile(realPath, label);
  return {
    trustedRoot: trustedRootRealPath,
    path: relativePath,
    realPath,
    bytes: hashed.bytes,
    sha256: hashed.sha256,
  };
}

function captureTrustedArtifact(filePath, trustedRoot, label, options = {}) {
  const resolvedPath = path.resolve(filePath);
  const trustedRootRealPath = trustedDirectoryRealPath(trustedRoot, `${label} trusted root`);
  assertNoReparsePath(resolvedPath, label);
  let fd;
  try {
    const pathBefore = fs.lstatSync(resolvedPath, { bigint: true });
    assertRegularPathStat(pathBefore, resolvedPath, label);
    fd = fs.openSync(resolvedPath, "r");
    const before = fs.fstatSync(fd, { bigint: true });
    assertRegularPathStat(before, resolvedPath, label);
    assertAtomicCaptureIdentity(pathBefore, before, resolvedPath, label, "open-identity");
    assert.ok(before.size <= BigInt(Number.MAX_SAFE_INTEGER), `${label} is too large: ${resolvedPath}`);
    if (typeof options.hooks?.afterOpen === "function") {
      options.hooks.afterOpen({ kind: options.kind || "artifact", filePath: resolvedPath, fd });
    }
    const chunks = [];
    const hash = crypto.createHash("sha256");
    const scratch = Buffer.allocUnsafe(1024 * 1024);
    let byteLength = 0;
    for (;;) {
      const bytesRead = fs.readSync(fd, scratch, 0, scratch.length, null);
      if (bytesRead === 0) break;
      const chunk = Buffer.from(scratch.subarray(0, bytesRead));
      chunks.push(chunk);
      hash.update(chunk);
      byteLength += bytesRead;
    }
    const after = fs.fstatSync(fd, { bigint: true });
    assertRegularPathStat(after, resolvedPath, label);
    assertAtomicCaptureIdentity(before, after, resolvedPath, label, "fd-after-read");
    if (BigInt(byteLength) !== before.size) {
      throw atomicCaptureIdentityError(label, resolvedPath, "fd-after-read", "byte length changed");
    }
    fs.closeSync(fd);
    fd = undefined;
    if (typeof options.hooks?.afterCloseBeforeFinalPathCheck === "function") {
      options.hooks.afterCloseBeforeFinalPathCheck({ kind: options.kind || "artifact", filePath: resolvedPath });
    }
    const pathAfter = fs.lstatSync(resolvedPath, { bigint: true });
    assertRegularPathStat(pathAfter, resolvedPath, label);
    assertAtomicCaptureIdentity(after, pathAfter, resolvedPath, label, "final-path-identity");
    const realPath = fs.realpathSync.native(resolvedPath);
    assertPathWithin(trustedRootRealPath, realPath, label);
    const buffer = Buffer.concat(chunks, byteLength);
    let value;
    if (options.json === true) {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
      value = parseStrictJson(source, label);
      assertStrictJsonDomain(value, label);
      if (typeof options.hooks?.afterJsonParse === "function") {
        options.hooks.afterJsonParse({ kind: options.kind || "artifact", filePath: resolvedPath });
      }
      deepFreezeJson(value);
    } else {
      value = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    }
    const capture = Object.freeze({
      label,
      kind: options.kind || "artifact",
      filePath: resolvedPath,
      trustedRoot: trustedRootRealPath,
      realPath,
      bytes: byteLength,
      sha256: hash.digest("hex"),
      identity: freezeFileIdentity(after),
      value,
    });
    revalidateTrustedCapture(capture, label);
    if (typeof options.hooks?.afterCapture === "function") {
      options.hooks.afterCapture({ kind: capture.kind, filePath: capture.filePath });
    }
    return capture;
  } catch (error) {
    if (error?.code === "BENCHMARK_ATOMIC_CAPTURE_IDENTITY_MISMATCH") throw error;
    throw new Error(`Unable to atomically capture ${label} at ${resolvedPath}: ${error.message}`);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function freezeFileIdentity(stat) {
  return Object.freeze({
    dev: String(stat.dev),
    ino: String(stat.ino),
    size: String(stat.size),
    mtimeNs: String(stat.mtimeNs),
    ctimeNs: String(stat.ctimeNs),
  });
}

function revalidateTrustedCapture(capture, label) {
  const pathStat = fs.lstatSync(capture.filePath, { bigint: true });
  assertRegularPathStat(pathStat, capture.filePath, label);
  if (!frozenFileIdentityEquals(freezeFileIdentity(pathStat), capture.identity)) {
    throw atomicCaptureIdentityError(label, capture.filePath, "final-path-identity", "path identity changed or was replaced");
  }
  assert.equal(normalizePathForComparison(fs.realpathSync.native(capture.filePath)), normalizePathForComparison(capture.realPath));
  assertPathWithin(capture.trustedRoot, capture.realPath, label);
}

function assertAtomicCaptureIdentity(expected, actual, filePath, label, stage) {
  if (
    expected.dev !== actual.dev ||
    expected.ino !== actual.ino ||
    expected.isFile() !== actual.isFile() ||
    expected.size !== actual.size ||
    expected.mtimeNs !== actual.mtimeNs ||
    expected.ctimeNs !== actual.ctimeNs
  ) {
    throw atomicCaptureIdentityError(label, filePath, stage, "file identity changed or was replaced");
  }
}

function frozenFileIdentityEquals(left, right) {
  return ["dev", "ino", "size", "mtimeNs", "ctimeNs"].every(key => left[key] === right[key]);
}

function atomicCaptureIdentityError(label, filePath, stage, detail) {
  const error = new Error(`${label} atomic capture identity mismatch at ${stage}: ${detail}: ${filePath}`);
  error.name = "BenchmarkAtomicCaptureIdentityError";
  error.code = "BENCHMARK_ATOMIC_CAPTURE_IDENTITY_MISMATCH";
  error.stage = stage;
  return error;
}

function evidenceFromCapture(capture, trustedRoot) {
  const trustedRootRealPath = trustedDirectoryRealPath(trustedRoot, `${capture.label} trusted root`);
  assert.equal(normalizePathForComparison(capture.trustedRoot), normalizePathForComparison(trustedRootRealPath));
  return {
    trustedRoot: trustedRootRealPath,
    path: path.relative(trustedRootRealPath, capture.realPath).replace(/\\/g, "/"),
    realPath: capture.realPath,
    bytes: capture.bytes,
    sha256: capture.sha256,
  };
}

function verifyCapturedFileEvidence(evidence, capture, expectedPath, expectedTrustedRoot, label) {
  assert.ok(evidence && typeof evidence === "object", `${label} evidence missing`);
  const trustedRootRealPath = trustedDirectoryRealPath(expectedTrustedRoot, `${label} trusted root`);
  assert.equal(normalizePathForComparison(capture.trustedRoot), normalizePathForComparison(trustedRootRealPath));
  assert.equal(normalizePathForComparison(capture.realPath), normalizePathForComparison(fs.realpathSync.native(expectedPath)));
  assert.equal(normalizePathForComparison(evidence.realPath), normalizePathForComparison(capture.realPath));
  assert.equal(evidence.trustedRoot, trustedRootRealPath);
  assert.equal(evidence.path, path.relative(trustedRootRealPath, capture.realPath).replace(/\\/g, "/"));
  assert.equal(evidence.bytes, capture.bytes);
  assert.equal(evidence.sha256, capture.sha256);
}

function deepFreezeJson(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) deepFreezeJson(value[key]);
  return Object.freeze(value);
}

function trustedFileRealPath(filePath, trustedRoot, label) {
  const resolvedFile = path.resolve(filePath);
  const lexicalRoot = path.resolve(trustedRoot);
  assertPathWithin(lexicalRoot, resolvedFile, label);
  const resolvedRoot = trustedDirectoryRealPath(trustedRoot, `${label} trusted root`);
  assertNoReparsePath(resolvedFile, label);
  const realPath = fs.realpathSync.native(resolvedFile);
  assertPathWithin(resolvedRoot, realPath, label);
  const stat = fs.lstatSync(resolvedFile, { bigint: true });
  assertRegularPathStat(stat, resolvedFile, label);
  return realPath;
}

function trustedDirectoryRealPath(directory, label) {
  const resolved = path.resolve(directory);
  assertNoReparsePath(resolved, label);
  const realPath = fs.realpathSync.native(resolved);
  const stat = fs.lstatSync(resolved, { bigint: true });
  assert.equal(stat.isDirectory(), true, `${label} is not a directory: ${resolved}`);
  return realPath;
}

function assertNoReparsePath(targetPath, label) {
  const resolved = path.resolve(targetPath);
  const parsed = path.parse(resolved);
  let current = parsed.root;
  for (const segment of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = fs.lstatSync(current, { bigint: true });
    if (stat.isSymbolicLink()) throw new Error(`${label} contains a symbolic link or reparse point: ${current}`);
  }
  fs.realpathSync.native(resolved);
}

function assertCanonicalInputPath(value, label) {
  assert.ok(typeof value === "string" && value.length > 0, `${label} missing`);
  const segments = value.replace(/\\/g, "/").split("/");
  assert.equal(segments.includes(".."), false, `${label} path traversal is forbidden`);
  return path.resolve(value);
}

function assertPathWithin(trustedRoot, candidate, label) {
  const relative = path.relative(path.resolve(trustedRoot), path.resolve(candidate));
  assert.equal(
    relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative)),
    true,
    `${label} escapes trusted root`,
  );
}

function normalizePathForComparison(value) {
  const normalized = path.normalize(value);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function assertCanonicalProvenanceSidecarSet(samplePath, requireCanonical) {
  const resolvedSample = path.resolve(samplePath);
  const directory = path.dirname(resolvedSample);
  const canonicalPath = deriveBenchmarkArtifactPaths(resolvedSample).provenancePath;
  const canonicalName = path.basename(canonicalPath);
  const candidates = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .filter(name => name === "provenance.json" || (
      name.startsWith(`${path.basename(resolvedSample)}.provenance`) && name.endsWith(".json")
    ));
  if (requireCanonical) {
    assert.deepEqual(candidates, [canonicalName], "Canonical provenance sidecar is missing or conflicts with another candidate");
  } else {
    assert.equal(candidates.length, 0, `Provenance sidecar conflict before run: ${candidates.join(", ")}`);
  }
  return canonicalPath;
}

function validateBenchmarkSchedulingEvidence(scheduling, processId, startedAtMillis, finishedAtMillis) {
  assert.ok(scheduling && typeof scheduling === "object", "Benchmark scheduling evidence missing");
  assert.ok(
    scheduling.schemaVersion === 3 ||
      scheduling.schemaVersion === 4 ||
      scheduling.schemaVersion === 5,
    "Benchmark scheduling schemaVersion mismatch",
  );
  assert.equal(scheduling.platform, "windows", "Benchmark scheduling platform mismatch");
  assert.ok(
    Number.isInteger(processId) && processId > 0,
    "Expected benchmark processId must be a positive integer",
  );
  const policy = scheduling.policy;
  assert.ok(policy && typeof policy === "object", "Benchmark scheduling policy missing");
  assert.match(policy.processorAffinityMask, /^0x[1-9a-f][0-9a-f]*$/u, "Benchmark affinity mask is not canonical");
  assert.ok(
    ["Idle", "BelowNormal", "Normal", "AboveNormal", "High", "RealTime"].includes(policy.priorityClass),
    "Benchmark priority class is invalid",
  );
  const spawnProcessId = scheduling.spawnProcessId;
  assert.ok(Number.isInteger(spawnProcessId) && spawnProcessId > 0, "Benchmark spawn processId missing");
  const job = scheduling.job;
  assert.ok(job && typeof job === "object", "Benchmark Job evidence missing");
  const rootProcessId = job.root?.processId;
  assert.ok(
    Number.isInteger(rootProcessId) && rootProcessId > 0,
    "Benchmark Job root processId missing",
  );
  assert.equal(rootProcessId, processId, "Benchmark Job root processId mismatch");
  assert.match(job.root.creationTimeFileTime, /^\d+$/u, "Benchmark Job root creation time invalid");
  assert.ok(typeof job.root.imagePath === "string" && job.root.imagePath.length > 0, "Benchmark Job root image path missing");
  assert.match(job.root.imageSha256, /^[0-9a-f]{64}$/u, "Benchmark Job root image SHA-256 invalid");
  assert.deepEqual(
    job.membershipProof,
    { method: "IsProcessInJob(original-process-handle)", verified: true },
    "Benchmark Job membership proof mismatch",
  );
  assert.deepEqual(
    job.drain,
    { method: "QueryInformationJobObject.ActiveProcesses", reachedZero: true },
    "Benchmark Job drain proof mismatch",
  );
  const completionDiagnostics = job.completionDiagnostics;
  assert.ok(
    completionDiagnostics && typeof completionDiagnostics === "object",
    "Benchmark completion diagnostics missing",
  );
  assert.equal(completionDiagnostics.deliveryGuaranteed, false, "Completion diagnostics must not claim reliable delivery");
  assert.ok(Array.isArray(completionDiagnostics.observedNewProcessIds), "Completion diagnostic processIds missing");
  assert.equal(
    completionDiagnostics.observedNewProcessIds.every(value => Number.isInteger(value) && value > 0),
    true,
    "Completion diagnostic processIds invalid",
  );
  assert.equal(new Set(completionDiagnostics.observedNewProcessIds).size, completionDiagnostics.observedNewProcessIds.length, "Completion diagnostic processIds contain duplicates");
  assert.equal(typeof completionDiagnostics.observedActiveProcessZero, "boolean", "Completion diagnostic ACTIVE_PROCESS_ZERO state missing");
  const rawArtifact = scheduling.rawArtifact;
  assert.ok(rawArtifact && typeof rawArtifact === "object", "Benchmark rawArtifact missing");
  assert.deepEqual(
    rawArtifact.contentProducer,
    { processId, equalsJobRoot: true },
    "Benchmark raw content producer processId mismatch",
  );
  assert.deepEqual(rawArtifact.fileWriter, { role: "windows-job-supervisor" }, "Benchmark raw file writer mismatch");
  assert.equal(rawArtifact.transport?.protocol, "named-pipe-raw-stream-v1", "Benchmark raw transport protocol mismatch");
  assert.match(rawArtifact.transport?.challengeSha256, /^[0-9a-f]{64}$/u, "Benchmark raw challenge SHA-256 invalid");
  assert.ok(Number.isSafeInteger(rawArtifact.file?.bytes) && rawArtifact.file.bytes > 0, "Benchmark raw byte length invalid");
  assert.match(rawArtifact.file?.sha256, /^[0-9a-f]{64}$/u, "Benchmark raw SHA-256 invalid");
  assert.match(rawArtifact.file?.fileId, /^[0-9a-f]{8}:[0-9a-f]{16}$/u, "Benchmark raw fileId invalid");
  assert.equal(rawArtifact.file?.flushed, true, "Benchmark raw artifact was not durably flushed");
  assert.notEqual(
    spawnProcessId,
    processId,
    "Benchmark spawn and benchmark processId must be distinct",
  );
  assert.notEqual(spawnProcessId, rootProcessId, "Benchmark spawn and Job root processId must be distinct");

  const validateObservation = (observation, expectedProcessId, label) => {
    assert.ok(observation && typeof observation === "object", `${label} missing`);
    assert.ok(
      Number.isInteger(observation.processId) && observation.processId > 0,
      `${label} processId must be a positive integer`,
    );
    assert.equal(observation.processId, expectedProcessId, `${label} processId mismatch`);
    assert.equal(observation.processorAffinityMask, policy.processorAffinityMask, `${label} affinity mismatch`);
    assert.equal(observation.priorityClass, policy.priorityClass, `${label} priority mismatch`);
    assert.equal(observation.source, "windows-get-process", `${label} source mismatch`);
    if (scheduling.schemaVersion === 5) {
      validateWindowsResourceEvidence(observation.resourceEvidence, expectedProcessId);
    } else if (scheduling.schemaVersion === 4) {
      validateWindowsResourceEvidence(
        observation.resourceEvidence,
        expectedProcessId,
        LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
      );
    } else {
      assert.equal(observation.resourceEvidence, undefined, `${label} historical schema has resource evidence`);
    }
    const observedAtMillis = assertStrictIsoTimestamp(observation.observedAt, `${label} observedAt`);
    assert.ok(observedAtMillis >= startedAtMillis, `${label} precedes benchmark start`);
    assert.ok(observedAtMillis <= finishedAtMillis, `${label} follows benchmark finish`);
    return observedAtMillis;
  };

  const controllerProcessId = scheduling.controller?.pre?.processId;
  assert.ok(Number.isInteger(controllerProcessId) && controllerProcessId > 0, "Benchmark controller processId missing");
  assert.notEqual(controllerProcessId, processId, "Benchmark controller and Godot process must be distinct");
  const controllerPre = validateObservation(scheduling.controller.pre, controllerProcessId, "Benchmark controller pre scheduling");
  const controllerPost = validateObservation(scheduling.controller.post, controllerProcessId, "Benchmark controller post scheduling");
  const benchmarkPre = validateObservation(scheduling.benchmarkProcess?.pre, processId, "Godot process pre scheduling");
  const benchmarkPost = validateObservation(scheduling.benchmarkProcess?.post, processId, "Godot process post scheduling");
  for (const [observation, label] of [
    [scheduling.benchmarkProcess.pre, "Godot process pre scheduling"],
    [scheduling.benchmarkProcess.post, "Godot process post scheduling"],
  ]) {
    assert.ok(Array.isArray(observation.ancestorProcessIds), `${label} ancestry missing`);
    assert.ok(observation.ancestorProcessIds.length <= 32, `${label} ancestry exceeds limit`);
    assert.equal(
      observation.ancestorProcessIds.every(value => Number.isInteger(value) && value > 0),
      true,
      `${label} ancestry contains invalid processId`,
    );
    assert.equal(
      observation.ancestorProcessIds.includes(observation.processId),
      false,
      `${label} ancestry contains own processId self-cycle`,
    );
    assert.equal(
      new Set(observation.ancestorProcessIds).size,
      observation.ancestorProcessIds.length,
      `${label} ancestry contains a cycle`,
    );
  }
  assert.ok(controllerPost >= controllerPre, "Benchmark controller scheduling observations are reversed");
  assert.ok(benchmarkPost >= benchmarkPre, "Godot process scheduling observations are reversed");
  assert.ok(controllerPre <= benchmarkPre, "Benchmark scheduling is not nested: controller pre follows Godot pre");
  assert.ok(benchmarkPost <= controllerPost, "Benchmark scheduling is not nested: Godot post follows controller post");
  return scheduling;
}

function validateRawBenchmarkSchedulingEvidence(
  rawSample,
  normalizedSample,
  scheduling,
  rawSampleSha256,
) {
  assert.ok(rawSample && typeof rawSample === "object", "Benchmark raw sample missing");
  assert.ok(normalizedSample && typeof normalizedSample === "object", "Benchmark normalized sample missing");
  assert.ok(rawSample.processScheduling && typeof rawSample.processScheduling === "object", "Benchmark raw scheduling missing");
  assert.ok(normalizedSample.processScheduling && typeof normalizedSample.processScheduling === "object", "Benchmark normalized scheduling missing");
  assert.equal(rawSample.processId, normalizedSample.processId, "Benchmark raw/normalized processId mismatch");
  assert.equal(
    rawSample.processId,
    scheduling.rawArtifact.contentProducer.processId,
    "Benchmark raw processId does not match the content producer processId",
  );
  assert.match(rawSampleSha256, /^[0-9a-f]{64}$/u, "Benchmark raw sample SHA-256 missing");
  assert.equal(
    rawSampleSha256,
    scheduling.rawArtifact.file.sha256,
    "Benchmark raw sample SHA-256 does not match the supervisor-produced SHA-256",
  );
  assert.deepEqual(rawSample.processScheduling, scheduling.benchmarkProcess, "Benchmark raw scheduling mismatch");
  assert.deepEqual(normalizedSample.processScheduling, scheduling.benchmarkProcess, "Benchmark normalized scheduling mismatch");
  return true;
}

function validateWindowsSupervisorArtifactBinding(scheduling, rawSampleCapture, runBoundaryPre) {
  assert.equal(
    normalizePathForComparison(scheduling.job.root.imagePath),
    normalizePathForComparison(runBoundaryPre.command.executableRealPath),
    "Benchmark Job root image path does not match the launched executable",
  );
  assert.equal(
    scheduling.job.root.imageSha256,
    runBoundaryPre.executable.sha256,
    "Benchmark Job root image SHA-256 does not match executable evidence",
  );
  assert.equal(
    scheduling.rawArtifact.file.bytes,
    rawSampleCapture.bytes,
    "Benchmark rawArtifact byte length does not match captured raw sample",
  );
  assert.equal(
    scheduling.rawArtifact.file.sha256,
    rawSampleCapture.sha256,
    "Benchmark rawArtifact SHA-256 does not match captured raw sample",
  );
  const capturedFileId = `${BigInt(rawSampleCapture.identity.dev).toString(16).padStart(8, "0")}:${BigInt(rawSampleCapture.identity.ino).toString(16).padStart(16, "0")}`;
  assert.equal(
    scheduling.rawArtifact.file.fileId,
    capturedFileId,
    "Benchmark rawArtifact fileId does not match captured raw sample",
  );
}

function writeBenchmarkProvenance(options) {
  const samplePath = path.resolve(options.samplePath);
  const rawSamplePath = path.resolve(options.rawSamplePath);
  const logPath = path.resolve(options.logPath);
  const runBoundary = options.runBoundary;
  const startedAtMillis = assertStrictIsoTimestamp(options.startedAt, "benchmark provenance startedAt");
  const finishedAtMillis = assertStrictIsoTimestamp(options.finishedAt, "benchmark provenance finishedAt");
  assert.ok(finishedAtMillis >= startedAtMillis, "benchmark provenance finishedAt precedes startedAt");
  const scheduling = validateBenchmarkSchedulingEvidence(
    options.scheduling,
    Number(options.processId),
    startedAtMillis,
    finishedAtMillis,
  );
  assert.ok(runBoundary?.pre && runBoundary?.post, "Benchmark runBoundary pre/post evidence missing");
  const boundaryCmp = assertCompatibleBenchmarkRunBoundary(runBoundary.pre, runBoundary.post, "in Benchmark runBoundary pre/post");
  if (Object.hasOwn(runBoundary, "allowedWorktreeChanges")) {
    assert.deepEqual(runBoundary.allowedWorktreeChanges, boundaryCmp.allowedChangedPaths, "Benchmark runBoundary allowedWorktreeChanges mismatch");
  }
  const pre = runBoundary.pre;
  assert.equal(pre.engine, options.engine, "Benchmark runBoundary engine mismatch");
  verifyCurrentBenchmarkInputEvidence(pre);
  const canonicalProvenancePath = assertCanonicalProvenanceSidecarSet(samplePath, false);
  const provenancePath = path.resolve(options.provenancePath || canonicalProvenancePath);
  assert.equal(provenancePath, canonicalProvenancePath, "Only the canonical <sample>.provenance.json sidecar is allowed");
  assert.equal(path.basename(samplePath), pre.output.samplePath, "Sample output is not bound to the run boundary");
  assert.equal(path.basename(rawSamplePath), pre.output.rawSamplePath, "Raw sample output is not bound to the run boundary");
  assert.equal(path.basename(logPath), pre.output.logPath, "Log output is not bound to the run boundary");
  const sampleCapture = captureTrustedArtifact(samplePath, pre.output.trustedRoot, "benchmark sample", {
    json: true,
    kind: "sample",
  });
  const rawSampleCapture = captureTrustedArtifact(rawSamplePath, pre.output.trustedRoot, "benchmark raw sample", {
    json: true,
    kind: "rawSample",
  });
  const logCapture = captureTrustedArtifact(logPath, pre.output.trustedRoot, "benchmark log", { kind: "log" });
  validateWindowsSupervisorArtifactBinding(scheduling, rawSampleCapture, pre);
  validateRawBenchmarkSchedulingEvidence(
    rawSampleCapture.value,
    sampleCapture.value,
    scheduling,
    rawSampleCapture.sha256,
  );
  const sampleEvidence = evidenceFromCapture(sampleCapture, pre.output.trustedRoot);
  const rawSampleEvidence = evidenceFromCapture(rawSampleCapture, pre.output.trustedRoot);
  const logEvidence = evidenceFromCapture(logCapture, pre.output.trustedRoot);
  if (options.executablePath) {
    assert.equal(
      normalizePathForComparison(fs.realpathSync.native(path.resolve(options.executablePath))),
      normalizePathForComparison(pre.command.executableRealPath),
      "Executable option does not match the actual command executable",
    );
  }
  if (options.runtimeArtifactPath && pre.runtimeArtifact) {
    assert.equal(
      normalizePathForComparison(fs.realpathSync.native(path.resolve(options.runtimeArtifactPath))),
      normalizePathForComparison(pre.runtimeArtifact.realPath),
      "Runtime option does not match the descriptor-selected staged DLL",
    );
  }
  const value = {
    schemaVersion: 1,
    kind: "windows-v8-benchmark-core-provenance",
    engine: options.engine,
    processIndex: Number(options.processIndex),
    processId: Number(options.processId),
    collectedBy: path.basename(pre.runner.realPath),
    startedAt: options.startedAt,
    finishedAt: options.finishedAt,
    exitCode: options.exitCode,
    command: [pre.command.executableRealPath, ...pre.command.args],
    project: pre.project,
    sample: sampleEvidence,
    rawSample: rawSampleEvidence,
    log: logEvidence,
    executable: pre.executable,
    runner: pre.runner,
    source: pre.source,
    generatedInputs: pre.generatedInputs,
    evidenceExtension: pre.evidenceExtension,
    runtimeDescriptor: pre.runtimeDescriptor,
    runtimeArtifact: pre.runtimeArtifact,
    worktree: pre.worktree,
    scheduling,
    runBoundary,
  };
  fs.mkdirSync(path.dirname(provenancePath), { recursive: true });
  assertStrictJsonDomain(value, "benchmark provenance sidecar");
  fs.writeFileSync(provenancePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  for (const capture of [sampleCapture, rawSampleCapture, logCapture]) revalidateTrustedCapture(capture, capture.label);
  return { provenancePath, provenance: value };
}

function verifyBenchmarkProvenance(samplePath, expectedEngine, sampleCapture, expectedProcessIndex, hooks = {}) {
  let provenancePath = deriveBenchmarkArtifactPaths(samplePath).provenancePath;
  try {
    const sample = sampleCapture.value;
    provenancePath = assertCanonicalProvenanceSidecarSet(samplePath, true);
    const provenanceCapture = captureTrustedArtifact(
      provenancePath,
      path.dirname(provenancePath),
      "benchmark provenance sidecar",
      { json: true, kind: "provenance", hooks },
    );
    const value = provenanceCapture.value;
    if (typeof hooks.afterProvenanceCapture === "function") {
      hooks.afterProvenanceCapture({ kind: "provenance", filePath: provenancePath });
    }
    assert.equal(value.schemaVersion, 1);
    assert.equal(value.kind, "windows-v8-benchmark-core-provenance");
    const startedAtMillis = assertStrictIsoTimestamp(value.startedAt, "benchmark provenance startedAt");
    const finishedAtMillis = assertStrictIsoTimestamp(value.finishedAt, "benchmark provenance finishedAt");
    assert.ok(finishedAtMillis >= startedAtMillis, "benchmark provenance finishedAt precedes startedAt");
    assert.equal(value.engine, expectedEngine);
    assert.equal(value.exitCode, 0);
    assert.equal(value.processIndex, expectedProcessIndex);
    assert.ok(Number.isInteger(value.processId) && value.processId > 0);
    assert.equal(value.processId, sample.processId);
    validateBenchmarkSchedulingEvidence(value.scheduling, value.processId, startedAtMillis, finishedAtMillis);
    assert.ok(value.runBoundary?.pre && value.runBoundary?.post, "runBoundary pre/post missing");
    const boundaryCmp = assertCompatibleBenchmarkRunBoundary(value.runBoundary.pre, value.runBoundary.post, "in persisted runBoundary");
    if (Object.hasOwn(value.runBoundary, "allowedWorktreeChanges")) {
      assert.deepEqual(value.runBoundary.allowedWorktreeChanges, boundaryCmp.allowedChangedPaths, "runBoundary allowedWorktreeChanges mismatch");
    }
    const pre = value.runBoundary.pre;
    assert.equal(pre.engine, expectedEngine);
    const currentWorktreeCmp = verifyCurrentBenchmarkInputEvidence(pre, {
      requireCurrentWorktree: hooks.requireCurrentWorktree !== false,
    });
    assert.deepEqual(value.command, [pre.command.executableRealPath, ...pre.command.args]);
    assert.deepEqual(value.project, pre.project);
    assert.deepEqual(value.executable, pre.executable);
    assert.deepEqual(value.runner, pre.runner);
    assert.deepEqual(value.source, pre.source);
    assert.deepEqual(value.generatedInputs, pre.generatedInputs);
    assert.deepEqual(value.evidenceExtension, pre.evidenceExtension);
    assert.deepEqual(value.runtimeDescriptor, pre.runtimeDescriptor);
    assert.deepEqual(value.runtimeArtifact, pre.runtimeArtifact);
    assert.deepEqual(value.worktree, pre.worktree);
    assert.equal(pre.output.samplePath, path.basename(samplePath));
    const rawSamplePath = path.resolve(path.dirname(samplePath), pre.output.rawSamplePath);
    const logPath = path.resolve(path.dirname(samplePath), pre.output.logPath);
    const rawSampleCapture = captureTrustedArtifact(
      rawSamplePath,
      pre.output.trustedRoot,
      "benchmark raw sample",
      { json: true, kind: "rawSample", hooks },
    );
    const logCapture = captureTrustedArtifact(
      logPath,
      pre.output.trustedRoot,
      "benchmark log",
      { kind: "log", hooks },
    );
    validateWindowsSupervisorArtifactBinding(value.scheduling, rawSampleCapture, pre);
    verifyCapturedFileEvidence(value.sample, sampleCapture, samplePath, pre.output.trustedRoot, "benchmark sample");
    verifyCapturedFileEvidence(value.rawSample, rawSampleCapture, rawSamplePath, pre.output.trustedRoot, "benchmark raw sample");
    verifyCapturedFileEvidence(value.log, logCapture, logPath, pre.output.trustedRoot, "benchmark log");
    verifyTrustedFileEvidence(value.executable, pre.command.executableRealPath, path.dirname(pre.command.executableRealPath), "benchmark executable");
    verifyTrustedFileEvidence(value.project.projectFile, path.join(pre.command.projectRealPath, "project.godot"), pre.command.projectRealPath, "benchmark project.godot");
    verifyTrustedFileEvidence(value.runner, pre.runner.realPath, pre.runner.trustedRoot, "benchmark runner");
    verifyTrustedFileEvidence(value.source, pre.source.realPath, pre.source.trustedRoot, "benchmark source");
    const pathIndexes = pre.command.args.flatMap((arg, index) => arg === "--path" ? [index] : []);
    assert.deepEqual(pathIndexes, [pre.command.args.indexOf("--path")]);
    assert.equal(pathIndexes.length, 1);
    assert.equal(pre.command.args[pathIndexes[0] + 1], pre.command.projectRealPath);
    if (expectedEngine === "godottsx") {
      assert.ok(pre.runtimeDescriptor && pre.runtimeArtifact, "GodotTSX runtime binding missing");
      verifyTrustedFileEvidence(
        pre.runtimeDescriptor.file,
        pre.runtimeDescriptor.file.realPath,
        pre.runtimeDescriptor.file.trustedRoot,
        "GodotTSX runtime descriptor",
      );
      verifyTrustedFileEvidence(
        pre.runtimeArtifact,
        pre.runtimeArtifact.realPath,
        pre.runtimeArtifact.trustedRoot,
        "GodotTSX runtime artifact",
      );
      assert.match(pre.runtimeDescriptor.selectedResourcePath, /^res:\/\/addons\/godottsx_runtime\//);
      const selectedRuntimePath = path.join(
        pre.command.projectRealPath,
        ...pre.runtimeDescriptor.selectedResourcePath.slice("res://".length).split("/"),
      );
      assert.equal(
        normalizePathForComparison(fs.realpathSync.native(selectedRuntimePath)),
        normalizePathForComparison(pre.runtimeArtifact.realPath),
      );
    }
    const rawSample = rawSampleCapture.value;
    assert.equal(rawSample.engine, value.engine);
    assert.equal(rawSample.engine, sample.engine);
    assert.ok(Number.isInteger(rawSample.processId) && rawSample.processId > 0);
    assert.equal(rawSample.processId, value.processId);
    assert.equal(rawSample.processId, sample.processId);
    validateRawBenchmarkSchedulingEvidence(
      rawSample,
      sample,
      value.scheduling,
      rawSampleCapture.sha256,
    );
    verifyWorktreeEvidence(value.worktree);
    for (const capture of [sampleCapture, provenanceCapture, rawSampleCapture, logCapture]) {
      revalidateTrustedCapture(capture, capture.label);
    }
    return {
      verified: true,
      details: value,
      provenancePath,
      provenanceFile: evidenceFromCapture(provenanceCapture, path.dirname(provenancePath)),
      rawSamplePath,
      rawSample,
      sample,
      allowedWorktreeChanges: [...new Set([
        ...boundaryCmp.allowedChangedPaths,
        ...(currentWorktreeCmp ? currentWorktreeCmp.allowedChangedPaths : []),
      ])].sort(compareOrdinal),
      captures: Object.freeze({
        sample: sampleCapture,
        provenance: provenanceCapture,
        rawSample: rawSampleCapture,
        log: logCapture,
      }),
    };
  } catch (error) {
    return {
      verified: false,
      details: null,
      provenancePath,
      provenanceFile: null,
      error: error.message,
      errorCode: error.code || "",
      errorStage: error.stage || "",
      errorDetails: serializeBenchmarkFailure(error),
      cause: error,
    };
  }
}

function validateBenchmarkProvenanceArtifact(samplePath, expectedEngine, expectedProcessIndex = 1, hooks = {}) {
  const resolvedSamplePath = path.resolve(samplePath);
  const sampleCapture = captureTrustedArtifact(
    resolvedSamplePath,
    path.dirname(resolvedSamplePath),
    "benchmark sample",
    { json: true, kind: "sample", hooks },
  );
  const result = verifyBenchmarkProvenance(
    resolvedSamplePath,
    expectedEngine,
    sampleCapture,
    expectedProcessIndex,
    hooks,
  );
  if (!result.verified) {
    const error = new Error(`Benchmark provenance validation failed: ${result.error || "unknown error"}`, { cause: result.cause });
    if (result.errorCode) error.code = result.errorCode;
    if (result.errorStage) error.stage = result.errorStage;
    throw error;
  }
  return result;
}

function fileEvidence(filePath, baseDir) {
  const hashed = hashRegularFile(filePath, "benchmark artifact");
  return {
    path: path.relative(baseDir, filePath).replace(/\\/g, "/"),
    bytes: hashed.bytes,
    sha256: hashed.sha256,
  };
}

function verifyFileEvidence(evidence, baseDir, expectedPath) {
  assert.ok(evidence && typeof evidence === "object");
  assert.match(evidence.sha256, /^[a-f0-9]{64}$/);
  const filePath = path.resolve(baseDir, evidence.path);
  if (expectedPath) assert.equal(filePath, path.resolve(expectedPath));
  const hashed = hashRegularFile(filePath, "benchmark artifact verification");
  assert.equal(hashed.bytes, evidence.bytes);
  assert.equal(hashed.sha256, evidence.sha256);
}

function verifyTrustedFileEvidence(evidence, expectedPath, expectedTrustedRoot, label) {
  assert.ok(evidence && typeof evidence === "object", `${label} evidence missing`);
  assert.ok(typeof evidence.path === "string" && evidence.path.length > 0, `${label} evidence path missing`);
  assert.equal(path.isAbsolute(evidence.path), false, `${label} evidence path must be relative`);
  assert.equal(evidence.path.replace(/\\/g, "/").split("/").includes(".."), false, `${label} evidence path traversal is forbidden`);
  const trustedRootRealPath = trustedDirectoryRealPath(expectedTrustedRoot, `${label} trusted root`);
  assert.equal(normalizePathForComparison(evidence.trustedRoot), normalizePathForComparison(trustedRootRealPath));
  const reconstructedPath = path.resolve(trustedRootRealPath, ...evidence.path.replace(/\\/g, "/").split("/"));
  assertPathWithin(trustedRootRealPath, reconstructedPath, label);
  const actualRealPath = trustedFileRealPath(reconstructedPath, trustedRootRealPath, label);
  assert.equal(normalizePathForComparison(actualRealPath), normalizePathForComparison(fs.realpathSync.native(expectedPath)));
  assert.equal(normalizePathForComparison(evidence.realPath), normalizePathForComparison(actualRealPath));
  const hashed = hashRegularFile(actualRealPath, `${label} verification`);
  assert.equal(evidence.bytes, hashed.bytes);
  assert.equal(evidence.sha256, hashed.sha256);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function collectWorktreeEvidence(worktreeRoot) {
  return collectWorktreeEvidenceInternal(worktreeRoot, {});
}

function collectWorktreeEvidenceInternal(worktreeRoot, hooks) {
  const resolvedRoot = path.resolve(worktreeRoot);
  const firstGit = collectGitSnapshot(resolvedRoot, hooks, true);
  const firstUntrackedRecords = collectUntrackedRecords(
    resolvedRoot, firstGit.untrackedPaths, hooks);
  if (typeof hooks.afterFirstCapture === "function") {
    hooks.afterFirstCapture({ worktreeRoot: resolvedRoot });
  }
  const secondGit = collectGitSnapshot(resolvedRoot, hooks, false);
  assertStableGitSnapshot(firstGit, secondGit);
  const firstUntrackedFiles = firstUntrackedRecords.map(record => record.evidence);
  for (const record of firstGit.trackedRecords) {
    revalidateTrackedRecord(resolvedRoot, record);
  }
  for (const record of firstUntrackedRecords) {
    revalidateUntrackedRecord(resolvedRoot, record);
  }
  const trackedManifest = JSON.stringify(firstGit.trackedFiles);
  const untrackedManifest = JSON.stringify(firstUntrackedFiles);
  const fileStates = buildWorktreeFileStates(
    firstGit.trackedFiles,
    firstUntrackedFiles,
    firstGit.statusByPath,
  );
  return {
    rootRealPath: resolvedRoot,
    head: firstGit.head,
    dirty: firstGit.normalizedStatus.length > 0 ||
      firstGit.trackedFiles.length > 0 || firstUntrackedFiles.length > 0,
    patchSha256: benchmarkPatchSha256(
      trackedManifest,
      untrackedManifest,
      firstUntrackedFiles.length,
    ),
    statusSha256: firstGit.statusSha256,
    trackedDiffSha256: firstGit.trackedDiffSha256,
    trackedStateAlgorithm: "git-status-v2-plus-file-content-sha256-v1",
    trackedFileCount: firstGit.trackedFiles.length,
    untrackedPathSetSha256: firstGit.untrackedPathSetSha256,
    untrackedFileCount: firstUntrackedFiles.length,
    untrackedManifestSha256: sha256(Buffer.from(untrackedManifest, "utf8")),
    fileStates,
  };
}

function parsePorcelainV2StatusByPath(rawRecords) {
  const statusByPath = new Map();
  const appendStatus = (rawPath, token) => {
    const normalized = normalizeGitRelativePath(rawPath);
    const prev = statusByPath.get(normalized);
    statusByPath.set(normalized, prev ? `${prev};${token}` : token);
  };
  for (let i = 0; i < rawRecords.length; i += 1) {
    const rec = rawRecords[i].replace(/\r\n/g, "\n").replace(/\\/g, "/");
    if (rec.startsWith("? ")) {
      appendStatus(rec.slice(2), "?");
      continue;
    }
    if (rec.startsWith("1 ")) {
      const m = /^1 (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (.+)$/u.exec(rec);
      if (m) appendStatus(m[8], `1:${m[1]}:${m[4]}:${m[7]}`);
      continue;
    }
    if (rec.startsWith("2 ")) {
      const m = /^2 (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (.+)$/u.exec(rec);
      const origRaw = i + 1 < rawRecords.length ? rawRecords[i + 1].replace(/\r\n/g, "\n").replace(/\\/g, "/") : "";
      if (m) {
        appendStatus(m[9], `2:${m[1]}:${m[4]}:${m[7]}:${m[8]}:${origRaw}`);
        if (origRaw) appendStatus(origRaw, `2orig:${m[1]}:${m[9]}`);
        i += 1;
      }
      continue;
    }
    if (rec.startsWith("u ")) {
      const m = /^u (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (.+)$/u.exec(rec);
      if (m) appendStatus(m[10], `u:${m[1]}:${m[7]}:${m[8]}:${m[9]}`);
    }
  }
  return statusByPath;
}

function buildWorktreeFileStates(trackedFiles, untrackedFiles, statusByPath) {
  const trackedByPath = new Map(trackedFiles.map(item => [item.path, item]));
  const untrackedByPath = new Map(untrackedFiles.map(item => [item.path, item]));
  const allPaths = [...new Set([
    ...trackedByPath.keys(),
    ...untrackedByPath.keys(),
    ...(statusByPath ? statusByPath.keys() : []),
  ])].sort(compareOrdinal);
  return allPaths.map(filePath => {
    const status = (statusByPath && statusByPath.get(filePath)) || "-";
    const tracked = trackedByPath.get(filePath);
    if (tracked) {
      return `T\t${filePath}\t${status}\t${tracked.kind}\t${tracked.bytes}\t${tracked.sha256 || "-"}`;
    }
    const untracked = untrackedByPath.get(filePath);
    if (untracked) {
      return `U\t${filePath}\t${status}\t${untracked.bytes}\t${untracked.sha256}`;
    }
    return `S\t${filePath}\t${status}`;
  });
}

function verifyWorktreeEvidence(evidence) {
  assert.ok(evidence && typeof evidence === "object", "worktree provenance missing");
  assert.ok(path.isAbsolute(evidence.rootRealPath), "worktree rootRealPath must be absolute");
  assert.match(evidence.head, /^[0-9a-f]{40,64}$/);
  assert.equal(typeof evidence.dirty, "boolean");
  assert.match(evidence.patchSha256, /^[0-9a-f]{64}$/);
  assert.match(evidence.statusSha256, /^[0-9a-f]{64}$/);
  assert.match(evidence.trackedDiffSha256, /^[0-9a-f]{64}$/);
  assert.equal(
    evidence.trackedStateAlgorithm,
    "git-status-v2-plus-file-content-sha256-v1",
  );
  assert.ok(
    Number.isSafeInteger(evidence.trackedFileCount) &&
      evidence.trackedFileCount >= 0,
  );
  assert.match(evidence.untrackedPathSetSha256, /^[0-9a-f]{64}$/);
  assert.ok(Number.isSafeInteger(evidence.untrackedFileCount) && evidence.untrackedFileCount >= 0);
  assert.match(evidence.untrackedManifestSha256, /^[0-9a-f]{64}$/);
  if (Object.hasOwn(evidence, "fileStates")) {
    assert.ok(Array.isArray(evidence.fileStates), "worktree fileStates must be an array");
    parseFileStatesMap(evidence.fileStates);
  }
}

function collectGitSnapshot(worktreeRoot, hooks = {}, captureContent = true) {
  const head = gitHead(worktreeRoot);
  const statusResult = runGitCapture(
    worktreeRoot,
    ["status", "--porcelain=v2", "-z", "--untracked-files=all"],
    "worktree status",
    64 * 1024 * 1024,
  );
  const trackedPathResult = runGitCapture(
    worktreeRoot,
    ["diff", "--name-only", "-z", "HEAD", "--", "."],
    "tracked worktree paths",
    64 * 1024 * 1024,
  );
  const untrackedResult = runGitCapture(
    worktreeRoot,
    ["ls-files", "--others", "--exclude-standard", "-z"],
    "untracked worktree paths",
    64 * 1024 * 1024,
  );
  const rawStatusRecords = decodeNulSeparatedUtf8(statusResult.stdout, "git status -z");
  const normalizedStatus = normalizeGitStatus(rawStatusRecords);
  const statusByPath = parsePorcelainV2StatusByPath(rawStatusRecords);
  const trackedPaths = decodeNulSeparatedUtf8(
    trackedPathResult.stdout, "git diff --name-only -z")
    .map(normalizeGitRelativePath)
    .sort(compareOrdinal);
  const untrackedPaths = decodeNulSeparatedUtf8(
    untrackedResult.stdout, "git ls-files -z")
    .map(normalizeGitRelativePath)
    .sort(compareOrdinal);
  assert.equal(
    new Set(trackedPaths).size,
    trackedPaths.length,
    "Git returned duplicate tracked paths",
  );
  assert.equal(
    new Set(untrackedPaths).size,
    untrackedPaths.length,
    "Git returned duplicate untracked paths",
  );
  const trackedRecords = captureContent
    ? trackedPaths.map(trackedPath => trackedFileEvidence(worktreeRoot, trackedPath, hooks))
    : [];
  const trackedFiles = trackedRecords.map(record => record.evidence);
  const trackedManifest = JSON.stringify(trackedFiles);
  return {
    head,
    normalizedStatus,
    statusByPath,
    statusSha256: sha256(Buffer.from(normalizedStatus, "utf8")),
    trackedPaths,
    trackedRecords,
    trackedFiles,
    trackedDiffSha256: captureContent
      ? sha256(Buffer.from(trackedManifest, "utf8"))
      : null,
    untrackedPaths,
    untrackedPathSetSha256: sha256(
      Buffer.from(JSON.stringify(untrackedPaths), "utf8")),
  };
}

function runGitCapture(worktreeRoot, args, label, maxBuffer, hooks = {}) {
  const result = spawnGitCaptureWithTransientWindowsRetry(
    worktreeRoot,
    args,
    { maxBuffer, windowsHide: true },
    hooks,
  );
  if (result.error || result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : String(result.stderr || "");
    const message = result.error ? result.error.message : (stderr || `git exited with ${result.status}`);
    const error = new Error(`Unable to capture ${label}: ${message}`, result.error ? { cause: result.error } : undefined);
    error.code = result.error?.code || "GIT_EVIDENCE_CAPTURE_FAILED";
    error.stage = "worktree-git-capture";
    error.failureDiagnostics = {
      kind: "benchmark-git-evidence-capture-failure",
      label,
      status: result.status ?? null,
      signal: result.signal || null,
      stderr: boundedFailureValue(stderr),
    };
    throw error;
  }
  return result;
}

function spawnGitCaptureWithTransientWindowsRetry(worktreeRoot, args, options = {}, hooks = {}) {
  const spawnSync = hooks.spawnSync || childProcess.spawnSync;
  let result;
  for (let attempt = 1; attempt <= WINDOWS_TRANSIENT_GIT_SPAWN_ATTEMPTS; attempt += 1) {
    result = spawnSync("git", args, {
      cwd: worktreeRoot,
      ...options,
    });
    const status = result?.status === null || result?.status === undefined
      ? null
      : (Number(result.status) >>> 0);
    if (process.platform !== "win32" || status !== WINDOWS_STATUS_DLL_INIT_FAILED || result.error) {
      break;
    }
  }
  return result;
}

function normalizeGitStatus(value) {
  return value
    .map(record => record.replace(/\r\n/g, "\n").replace(/\\/g, "/"))
    .join("\0");
}

function decodeNulSeparatedUtf8(buffer, label) {
  assert.ok(Buffer.isBuffer(buffer), `${label} must be captured as a Buffer`);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const records = [];
  let start = 0;
  for (let index = 0; index <= buffer.length; index += 1) {
    if (index !== buffer.length && buffer[index] !== 0) continue;
    if (index > start) {
      try {
        records.push(decoder.decode(buffer.subarray(start, index)));
      } catch (error) {
        throw new Error(`${label} contains invalid UTF-8 encoded data: ${error.message}`);
      }
    }
    start = index + 1;
  }
  return records;
}

function benchmarkPatchSha256(
  trackedManifest,
  untrackedManifest,
  untrackedFileCount,
) {
  const hash = crypto.createHash("sha256");
  hash.update(Buffer.from("# godottsx-tracked-files-v1\n", "utf8"));
  hash.update(Buffer.from(trackedManifest, "utf8"));
  if (untrackedFileCount > 0) {
    hash.update(Buffer.from("\n# godottsx-untracked-files-v1\n", "utf8"));
    hash.update(Buffer.from(untrackedManifest, "utf8"));
    hash.update(Buffer.from("\n", "utf8"));
  }
  return hash.digest("hex");
}

function normalizeGitRelativePath(gitPath) {
  const normalizedPath = String(gitPath).replace(/\\/g, "/");
  assert.ok(normalizedPath.length > 0, "Git returned an empty untracked path");
  assert.equal(path.posix.isAbsolute(normalizedPath), false, `Untracked path must be relative: ${normalizedPath}`);
  const segments = normalizedPath.split("/");
  assert.equal(
    segments.every(segment => segment.length > 0 && segment !== "." && segment !== ".."),
    true,
    `Untracked path is not canonical: ${normalizedPath}`,
  );
  return normalizedPath;
}

function trackedFileEvidence(worktreeRoot, normalizedPath, hooks = {}) {
  const absolutePath = resolveWorktreeFilePath(
    worktreeRoot, normalizedPath, "Tracked");
  if (!fs.existsSync(absolutePath)) {
    return {
      absolutePath,
      identity: null,
      evidence: { path: normalizedPath, kind: "deleted", bytes: 0, sha256: null },
    };
  }
  const hashed = hashRegularFile(
    absolutePath,
    `tracked file ${normalizedPath}`,
    hooks,
    { worktreeRoot: path.resolve(worktreeRoot), normalizedPath },
  );
  return {
    absolutePath,
    identity: hashed.identity,
    evidence: {
      path: normalizedPath,
      kind: "regular-file",
      bytes: hashed.bytes,
      sha256: hashed.sha256,
    },
  };
}

function revalidateTrackedRecord(worktreeRoot, record) {
  const normalizedPath = record.evidence.path;
  const absolutePath = resolveWorktreeFilePath(
    worktreeRoot, normalizedPath, "Tracked");
  if (record.evidence.kind === "deleted") {
    if (fs.existsSync(absolutePath)) {
      throw new Error(
        `Worktree changed during evidence collection: deleted tracked path reappeared ${normalizedPath}`,
      );
    }
    return;
  }
  if (!fs.existsSync(absolutePath)) {
    throw new Error(
      `Worktree changed during evidence collection: tracked path disappeared ${normalizedPath}`,
    );
  }
  const pathStat = fs.lstatSync(absolutePath, { bigint: true });
  assertRegularPathStat(pathStat, absolutePath, `tracked file ${normalizedPath}`);
  assertSameFileIdentity(
    record.identity,
    pathStat,
    absolutePath,
    "Worktree changed during evidence collection: final tracked path identity mismatch",
  );
}

function resolveWorktreeFilePath(worktreeRoot, normalizedPath, label) {
  const segments = normalizedPath.split("/");
  let currentPath = path.resolve(worktreeRoot);
  for (let index = 0; index < segments.length; index += 1) {
    currentPath = path.join(currentPath, segments[index]);
    if (!fs.existsSync(currentPath)) {
      return path.join(currentPath, ...segments.slice(index + 1));
    }
    const stat = fs.lstatSync(currentPath);
    if (stat.isSymbolicLink()) {
      throw new Error(
        `${label} symbolic link or reparse point is not allowed: ${normalizedPath}`,
      );
    }
    if (index < segments.length - 1 && !stat.isDirectory()) {
      throw new Error(`${label} path parent is not a directory: ${normalizedPath}`);
    }
  }
  return currentPath;
}

function collectUntrackedRecords(worktreeRoot, untrackedPaths, hooks = {}) {
  return untrackedPaths
    .map(untrackedPath => untrackedFileEvidence(worktreeRoot, untrackedPath, hooks))
    .sort((left, right) => compareOrdinal(left.evidence, right.evidence));
}

function untrackedFileEvidence(worktreeRoot, normalizedPath, hooks = {}) {
  const segments = normalizedPath.split("/");
  let currentPath = path.resolve(worktreeRoot);
  for (let index = 0; index < segments.length; index += 1) {
    currentPath = path.join(currentPath, segments[index]);
    let stat;
    try {
      stat = fs.lstatSync(currentPath);
    } catch (error) {
      throw new Error(`Unable to inspect untracked path ${normalizedPath}: ${error.message}`);
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`Untracked symbolic link or reparse point is not allowed: ${normalizedPath}`);
    }
    if (index < segments.length - 1 && !stat.isDirectory()) {
      throw new Error(`Untracked path parent is not a directory: ${normalizedPath}`);
    }
  }
  const absolutePath = path.resolve(worktreeRoot, ...segments);
  const relativePath = path.relative(path.resolve(worktreeRoot), absolutePath);
  assert.equal(
    relativePath === "" || (!relativePath.startsWith(`..${path.sep}`) && relativePath !== ".." && !path.isAbsolute(relativePath)),
    true,
    `Untracked path escapes worktree: ${normalizedPath}`,
  );
  const hashed = hashRegularFile(
    absolutePath,
    `untracked file ${normalizedPath}`,
    hooks,
    { worktreeRoot: path.resolve(worktreeRoot), normalizedPath },
  );
  return {
    absolutePath,
    identity: hashed.identity,
    evidence: {
      path: normalizedPath,
      bytes: hashed.bytes,
      sha256: hashed.sha256,
    },
  };
}

function revalidateUntrackedRecord(worktreeRoot, record) {
  const normalizedPath = record.evidence.path;
  const segments = normalizedPath.split("/");
  let currentPath = path.resolve(worktreeRoot);
  for (let index = 0; index < segments.length; index += 1) {
    currentPath = path.join(currentPath, segments[index]);
    const stat = fs.lstatSync(currentPath, { bigint: true });
    if (stat.isSymbolicLink()) {
      throw new Error(`Worktree changed during evidence collection: reparse path ${normalizedPath}`);
    }
    if (index < segments.length - 1 && !stat.isDirectory()) {
      throw new Error(`Worktree changed during evidence collection: invalid parent ${normalizedPath}`);
    }
  }
  const pathStat = fs.lstatSync(record.absolutePath, { bigint: true });
  assertRegularPathStat(pathStat, record.absolutePath, `untracked file ${normalizedPath}`);
  assertSameFileIdentity(
    record.identity,
    pathStat,
    record.absolutePath,
    "Worktree changed during evidence collection: final untracked path identity mismatch",
  );
}

function assertStableGitSnapshot(expected, actual) {
  if (
    expected.head !== actual.head ||
    expected.normalizedStatus !== actual.normalizedStatus ||
    JSON.stringify(expected.trackedPaths) !== JSON.stringify(actual.trackedPaths) ||
    expected.untrackedPathSetSha256 !== actual.untrackedPathSetSha256
  ) {
    throw new Error("Worktree changed during evidence collection: Git boundary mismatch");
  }
}

function compareOrdinal(left, right) {
  const leftPath = typeof left === "string" ? left : left.path;
  const rightPath = typeof right === "string" ? right : right.path;
  return leftPath < rightPath ? -1 : leftPath > rightPath ? 1 : 0;
}

function hashRegularFile(filePath, label, hooks = {}, hookContext = {}) {
  let fd;
  try {
    const pathBefore = fs.lstatSync(filePath, { bigint: true });
    assertRegularPathStat(pathBefore, filePath, label);
    fd = fs.openSync(filePath, "r");
    const before = fs.fstatSync(fd, { bigint: true });
    assertRegularPathStat(before, filePath, label);
    assertSameFileIdentity(pathBefore, before, filePath, `${label} changed while opening`);
    assert.ok(before.size <= BigInt(Number.MAX_SAFE_INTEGER), `${label} is too large: ${filePath}`);
    if (typeof hooks.afterUntrackedFileOpen === "function") {
      hooks.afterUntrackedFileOpen({ ...hookContext, filePath, fd });
    }
    const hash = crypto.createHash("sha256");
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
    const after = fs.fstatSync(fd, { bigint: true });
    assertRegularPathStat(after, filePath, label);
    assertSameFileIdentity(before, after, filePath, `${label} changed while it was being hashed`);
    const pathAfter = fs.lstatSync(filePath, { bigint: true });
    assertRegularPathStat(pathAfter, filePath, label);
    assertSameFileIdentity(after, pathAfter, filePath, `${label} path identity changed or was replaced`);
    return { bytes: Number(before.size), sha256: hash.digest("hex"), identity: after };
  } catch (error) {
    throw new Error(`Unable to read ${label} at ${filePath}: ${error.message}`);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function assertRegularPathStat(stat, filePath, label) {
  if (stat.isSymbolicLink()) {
    throw new Error(`${label} is a symbolic link or reparse point: ${filePath}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${label} is not a regular file: ${filePath}`);
  }
}

function assertSameFileIdentity(expected, actual, filePath, message) {
  if (
    expected.dev !== actual.dev ||
    expected.ino !== actual.ino ||
    expected.isFile() !== actual.isFile() ||
    expected.size !== actual.size ||
    expected.mtimeNs !== actual.mtimeNs ||
    expected.ctimeNs !== actual.ctimeNs
  ) {
    throw new Error(`${message}: ${filePath}`);
  }
}

function displayMetric(value) {
  return value === null || value === undefined ? "null" : String(value);
}

function round(value) {
  return Number(Number(value).toFixed(6));
}

function avg(values) {
  return values.reduce((sum, value) => sum + Number(value), 0) / values.length;
}

function nullableNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

function gitHead(worktreeRoot = root) {
  const result = spawnGitCaptureWithTransientWindowsRetry(
    worktreeRoot,
    ["rev-parse", "HEAD"],
    { encoding: "utf8", windowsHide: true },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

module.exports = {
  ALLOWED_SAMPLE_SCENARIOS,
  COMMERCIAL_WORKLOAD_SCENARIOS,
  CORE_SCENARIOS,
  PROCESS_SAMPLE_COUNT,
  assertStrictJsonDomain,
  createBenchmarkSampleIdentity,
  deriveBenchmarkArtifactPaths,
  createGodotJsCoreComparison,
  collectWorktreeEvidence,
  compareBenchmarkWorktreeSnapshots,
  isAllowedConcurrentWorktreePath,
  prepareBenchmarkRunEvidence,
  resolveBenchmarkEvidenceExtensionEvidence,
  finalizeBenchmarkRunEvidence,
  validateBenchmarkProvenanceArtifact,
  writeBenchmarkProvenance,
  writeGodotJsCoreComparison,
  validateGodotJsCoreComparison,
  serializeBenchmarkFailure,
  retainBenchmarkReportFailure,
};
Object.defineProperty(module.exports, "__testOnly", {
  enumerable: false,
  value: Object.freeze({
    collectWorktreeEvidenceWithHooks(worktreeRoot, hooks) {
      return collectWorktreeEvidenceInternal(worktreeRoot, hooks || {});
    },
    validateBenchmarkSchedulingEvidence,
    validateRawBenchmarkSchedulingEvidence,
    decodeNulSeparatedUtf8,
    captureBenchmarkRunBoundaryWithHook,
    createEngineTypedHostEvidence,
    spawnGitCaptureWithTransientWindowsRetry,
    runGitCaptureWithHooks: runGitCapture,
    firstReportSemanticDifference,
    captureReportFailureResources,
    semanticPayloadSummary,
    attachRejectedReportPayloads(error, actualCanonical, expectedCanonical) {
      rejectedReportPayloads.set(error, { actualCanonical, expectedCanonical });
    },
    retainBenchmarkReportFailureWithHooks: retainBenchmarkReportFailure,
    resealReportIntegrity(report) {
      report.reportIntegrity = createReportIntegrity(report);
      return report;
    },
    validateBenchmarkProvenanceArtifactWithHooks(samplePath, expectedEngine, expectedProcessIndex, hooks) {
      return validateBenchmarkProvenanceArtifact(samplePath, expectedEngine, expectedProcessIndex, hooks || {});
    },
    processIdentityKey,
    verifyProcessLineageWithBindings(processLineage, bindings) {
      const sampleSet = engine => ({
        engine,
        sourceKind: "test-bindings",
        records: (bindings?.[engine] || []).map((binding, index) => ({
          sample: binding.sample,
          absolutePath: path.resolve(binding.absolutePath),
          source: path.resolve(binding.absolutePath),
          processIndex: index + 1,
          provenanceVerified: false,
        })),
      });
      return createProcessLineage(processLineage, sampleSet("godottsx"), sampleSet("godotjs"));
    },
    verifyProcessLineageWithBindingsAndHooks(processLineage, bindings, hooks) {
      const sampleSet = engine => ({
        engine,
        sourceKind: "test-bindings",
        records: (bindings?.[engine] || []).map((binding, index) => ({
          sample: binding.sample,
          absolutePath: path.resolve(binding.absolutePath),
          source: path.resolve(binding.absolutePath),
          processIndex: index + 1,
          provenanceVerified: false,
        })),
      });
      return createProcessLineage(
        processLineage,
        sampleSet("godottsx"),
        sampleSet("godotjs"),
        hooks || {},
      );
    },
  }),
});
