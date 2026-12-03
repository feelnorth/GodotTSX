#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./windows-v8-benchmark-failure-diagnostics-regression.cjs");

const root = path.resolve(__dirname, "..");
const godotJsRunner = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const jsBradgeRunner = require("../tools/windows-v8-benchmark-core/jsbradge-runner.cjs");
const {
  createWindowsV8BuildDescriptor,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const reportWriterSource = fs.readFileSync(path.join(root, "tools/windows-v8-benchmark-core/report-writer.cjs"), "utf8");
const jsBradgeRunnerSource = fs.readFileSync(path.join(root, "tools/windows-v8-benchmark-core/jsbradge-runner.cjs"), "utf8");
const godotJsRunnerSource = fs.readFileSync(path.join(root, "tools/windows-v8-benchmark-core/godotjs-runner.cjs"), "utf8");
assert.match(jsBradgeRunnerSource, /isTreeExitedConnected\s*\(/);
assert.match(jsBradgeRunnerSource, /emitSignal|emit_signal/);
assert.match(godotJsRunnerSource, /is_connected\s*\(/);
assert.match(godotJsRunnerSource, /emit_signal\s*\(/);
assert.match(jsBradgeRunnerSource, /signalCallbackInvocationCount/);
assert.match(godotJsRunnerSource, /signalCallbackInvocationCount/);
assert.match(jsBradgeRunnerSource, /nativeSignalConnectionCount/);
assert.match(godotJsRunnerSource, /nativeSignalConnectionCount/);
assert.doesNotMatch(jsBradgeRunnerSource, /container_?dispose|["']diagnostic_/i);
assert.doesNotMatch(jsBradgeRunnerSource, /(?:array|dictionary|packed_[a-z0-9_]+)_create_[a-z0-9_]*_free"/);
assert.doesNotMatch(godotJsRunnerSource, /(?:array|dictionary|packed_[a-z0-9_]+)_create_[a-z0-9_]*_free"/);
for (const scenarioName of [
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
]) {
  const registration = new RegExp(`name: ["']${scenarioName}["']`, "u");
  assert.match(jsBradgeRunnerSource, registration, `JsBradge runner missing CORE registration: ${scenarioName}`);
  assert.match(godotJsRunnerSource, registration, `GodotJS runner missing CORE registration: ${scenarioName}`);
}
assert.doesNotMatch(jsBradgeRunnerSource, /selected\.length !== requested\.size|scenarioFilter|selectedScenarioNames/u);
assert.doesNotMatch(godotJsRunnerSource, /selected\.length !== requested\.size|scenarioFilter|selectedScenarioNames/u);
assert.match(reportWriterSource, /signalCallbackInvocationCount/);
assert.match(reportWriterSource, /nativeSignalConnectionCount/);
for (const field of [
  "signalConnectedQueryCount",
  "signalConnectAttemptCount",
  "nativeSignalConnectionCreateCount",
]) {
  assert.match(jsBradgeRunnerSource, new RegExp(field));
  assert.match(godotJsRunnerSource, new RegExp(field));
  assert.match(reportWriterSource, new RegExp(field));
}
assert.doesNotMatch(reportWriterSource, /iterations:\s*Math\.min/, "Report must not hide cross-engine iteration mismatches with Math.min");
assert.doesNotMatch(
  reportWriterSource,
  /slower-than-godotjs:[^`\n]*round-|roundRatiosRaw|roundRatios/,
  "Independent process samples must never be paired by round index.",
);
const reportWriter = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const statistics = require("../tools/windows-v8-benchmark-core/statistics.cjs");
const {
  CORE_SCENARIOS,
  PROCESS_SAMPLE_COUNT,
  createBenchmarkSampleIdentity,
  createGodotJsCoreComparison,
  deriveBenchmarkArtifactPaths,
  collectWorktreeEvidence,
  prepareBenchmarkRunEvidence,
  finalizeBenchmarkRunEvidence,
  validateBenchmarkProvenanceArtifact,
  writeBenchmarkProvenance,
  writeGodotJsCoreComparison,
  validateGodotJsCoreComparison,
} = reportWriter;
assert.equal(typeof createBenchmarkSampleIdentity, "function");
const {
  BOOTSTRAP_CONFIDENCE,
  BOOTSTRAP_RESAMPLES,
  BOOTSTRAP_SEED,
  bootstrapGeometricMeanUpperBound,
  evaluateProcessRatios,
  geometricMean,
  oneSidedSignTest,
  oneSidedQuantile,
} = statistics;
const collectWorktreeEvidenceWithHooks = reportWriter.__testOnly?.collectWorktreeEvidenceWithHooks;
const captureBenchmarkRunBoundaryWithHook = reportWriter.__testOnly?.captureBenchmarkRunBoundaryWithHook;
const decodeNulSeparatedUtf8 = reportWriter.__testOnly?.decodeNulSeparatedUtf8;
const validateBenchmarkProvenanceArtifactWithHooks = reportWriter.__testOnly?.validateBenchmarkProvenanceArtifactWithHooks;
const verifyProcessLineageWithBindingsAndHooks = reportWriter.__testOnly?.verifyProcessLineageWithBindingsAndHooks;
const resealReportIntegrity = reportWriter.__testOnly?.resealReportIntegrity;
assert.equal(typeof collectWorktreeEvidenceWithHooks, "function");
assert.equal(typeof validateBenchmarkProvenanceArtifactWithHooks, "function");
assert.equal(typeof verifyProcessLineageWithBindingsAndHooks, "function");
assert.equal(typeof resealReportIntegrity, "function");
assert.equal(
  Object.keys(reportWriter).includes("__testOnly"),
  false,
  "Race hooks must remain outside the enumerable commercial report-writer API.",
);

assert.equal(PROCESS_SAMPLE_COUNT, 5);
assert.equal(BOOTSTRAP_SEED, 0x5eedc0de);
assert.equal(BOOTSTRAP_RESAMPLES, 20000);
assert.equal(BOOTSTRAP_CONFIDENCE, 0.95);
const canonicalIdentity = createBenchmarkSampleIdentity({
  zebra: "原样 Unicode",
  alpha: [0, { beta: true }],
});
assert.match(canonicalIdentity.canonicalization, /strict.*negative-zero.*zero|strict.*-0.*0/i);
assert.deepEqual(
  createBenchmarkSampleIdentity({ alpha: [0, { beta: true }], zebra: "原样 Unicode" }),
  canonicalIdentity,
  "canonical identity must sort object keys without changing Unicode bytes",
);
assert.deepEqual(
  createBenchmarkSampleIdentity({ value: -0 }),
  createBenchmarkSampleIdentity({ value: 0 }),
  "negative zero must be normalized to zero",
);
const sparseIdentityArray = [];
sparseIdentityArray.length = 1;
const cyclicIdentityValue = {};
cyclicIdentityValue.self = cyclicIdentityValue;
let tooDeepIdentityValue = 0;
for (let depth = 0; depth < 140; depth += 1) tooDeepIdentityValue = { child: tooDeepIdentityValue };
for (const [label, value] of [
  ["top-level undefined", undefined],
  ["function", { value() {} }],
  ["symbol value", { value: Symbol("identity") }],
  ["symbol key", Object.assign({ value: 1 }, { [Symbol("hidden")]: 2 })],
  ["BigInt", { value: 1n }],
  ["NaN", { value: Number.NaN }],
  ["Infinity", { value: Number.POSITIVE_INFINITY }],
  ["negative Infinity", { value: Number.NEGATIVE_INFINITY }],
  ["sparse array hole", sparseIdentityArray],
  ["object undefined property", { value: undefined }],
  ["non-plain object", { value: new Date(0) }],
  ["cycle", cyclicIdentityValue],
  ["excessive depth", tooDeepIdentityValue],
]) {
  assert.throws(
    () => createBenchmarkSampleIdentity(value),
    /strict json|json domain|unsupported|finite|sparse|plain|cycle|depth|symbol|array|limit/i,
    `${label} must fail closed instead of colliding with a legal JSON value`,
  );
}
assert.equal(geometricMean([0.8, 0.9, 1, 0.95, 0.85]), 0.897211859415669);
assert.throws(() => geometricMean([1, 0, 1]), /positive finite/i);
assert.throws(() => geometricMean([1, Number.NaN, 1]), /positive finite/i);
assert.equal(oneSidedQuantile([4, 1, 3, 2], 0.25), 1);
assert.equal(oneSidedQuantile([4, 1, 3, 2], 0.75), 3);
assert.equal(oneSidedQuantile([4, 1, 3, 2], 1), 4);
const bootstrapFixtureRatios = [0.8, 0.9, 1, 0.95, 0.85];
const firstBootstrap = bootstrapGeometricMeanUpperBound(bootstrapFixtureRatios);
const secondBootstrap = bootstrapGeometricMeanUpperBound(bootstrapFixtureRatios);
assert.equal(firstBootstrap.upperBound, 0.9489464923632805);
assert.deepEqual(secondBootstrap, firstBootstrap, "fixed-seed bootstrap must be deterministic");
assert.deepEqual(
  {
    seed: firstBootstrap.seed,
    resamples: firstBootstrap.resamples,
    confidence: firstBootstrap.confidence,
    quantileIndex: firstBootstrap.quantileIndex,
  },
  { seed: BOOTSTRAP_SEED, resamples: BOOTSTRAP_RESAMPLES, confidence: BOOTSTRAP_CONFIDENCE, quantileIndex: 18999 },
);
assert.deepEqual(oneSidedSignTest([0.8, 0.9, 1, 0.95, 0.85]), {
  successes: 5,
  trials: 5,
  nullSuccessProbability: 0.5,
  pValue: 0.03125,
  formula: "P(X >= 5 | X ~ Binomial(5, 0.5)) = 1/32",
});
assert.ok(evaluateProcessRatios([0.8, 0.9, 1, 0.95]).blockers.includes("process-ratio-count:4-of-5"));
const oneSlowRatioGate = evaluateProcessRatios([1.01, 0.5, 0.5, 0.5, 0.5]);
assert.ok(oneSlowRatioGate.blockers.includes("process-ratio-exceeds-one:process-1"));
assert.equal(oneSlowRatioGate.blockers.some(item => item.startsWith("geometric-mean-exceeds-one")), false);
const geometricMeanGate = evaluateProcessRatios([1.1, 1.1, 1.1, 1.1, 1.1]);
assert.ok(geometricMeanGate.blockers.some(item => item.startsWith("geometric-mean-exceeds-one")));
const bootstrapGate = evaluateProcessRatios([0.8, 0.8, 0.8, 0.8, 2]);
assert.equal(bootstrapGate.geometricMean <= 1, true);
assert.ok(bootstrapGate.blockers.some(item => item.startsWith("bootstrap-upper-bound-exceeds-one")));

assert.deepEqual(CORE_SCENARIOS, [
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

const NATIVE_CONTAINER_CONSTRUCTOR_NAMES = Object.freeze([
  "GodotArray",
  "GodotDictionary",
  "PackedByteArray",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
]);

const pending = createGodotJsCoreComparison();
assert.equal(pending.coreComparisonClosed, false);
assert.equal(pending.coreComparisonNoSlowerObserved, false);
assert.equal(pending.requiresRealSamples, true);
assert.equal(pending.reason, "missing-real-samples");
assert.ok(pending.blockers.includes("godotjs-measured-sample-missing"));
validateGodotJsCoreComparison(pending);

const worktreeFixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-worktree-evidence-"));
runGit(worktreeFixtureRoot, ["init", "--quiet"]);
runGit(worktreeFixtureRoot, ["config", "user.email", "jsbradge-test@example.invalid"]);
runGit(worktreeFixtureRoot, ["config", "user.name", "JsBradge Test"]);
const trackedFixturePath = path.join(worktreeFixtureRoot, "tracked.txt");
fs.writeFileSync(trackedFixturePath, "tracked-clean\n", "utf8");
runGit(worktreeFixtureRoot, ["add", "tracked.txt"]);
runGit(worktreeFixtureRoot, ["commit", "--quiet", "-m", "fixture"]);

const cleanWorktreeEvidence = collectWorktreeEvidence(worktreeFixtureRoot);
assert.equal(cleanWorktreeEvidence.dirty, false);
assert.match(cleanWorktreeEvidence.patchSha256, /^[0-9a-f]{64}$/u);
assert.equal(
  cleanWorktreeEvidence.trackedStateAlgorithm,
  "git-status-v2-plus-file-content-sha256-v1",
);
assert.equal(cleanWorktreeEvidence.trackedFileCount, 0);
assert.equal(cleanWorktreeEvidence.untrackedFileCount, 0);

fs.writeFileSync(trackedFixturePath, "tracked-dirty\n", "utf8");
const trackedDirtyEvidence = collectWorktreeEvidence(worktreeFixtureRoot);
assert.equal(trackedDirtyEvidence.dirty, true);
assert.equal(trackedDirtyEvidence.trackedFileCount, 1);
assert.notEqual(trackedDirtyEvidence.patchSha256, cleanWorktreeEvidence.patchSha256);
fs.writeFileSync(trackedFixturePath, "tracked-clean\n", "utf8");

const trackedBinaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-worktree-binary-evidence-"));
runGit(trackedBinaryRoot, ["init", "--quiet"]);
runGit(trackedBinaryRoot, ["config", "user.email", "jsbradge-test@example.invalid"]);
runGit(trackedBinaryRoot, ["config", "user.name", "JsBradge Test"]);
const trackedBinaryFixturePath = path.join(trackedBinaryRoot, "tracked.bin");
fs.writeFileSync(trackedBinaryFixturePath, Buffer.from([0, 1, 2, 3, 255]));
runGit(trackedBinaryRoot, ["add", "tracked.bin"]);
runGit(trackedBinaryRoot, ["commit", "--quiet", "-m", "binary fixture"]);
fs.writeFileSync(trackedBinaryFixturePath, Buffer.from([0, 1, 2, 4, 255]));
const firstBinaryEvidence = collectWorktreeEvidence(trackedBinaryRoot);
assert.equal(firstBinaryEvidence.trackedFileCount, 1);
fs.writeFileSync(trackedBinaryFixturePath, Buffer.from([0, 1, 2, 5, 255]));
const changedBinaryEvidence = collectWorktreeEvidence(trackedBinaryRoot);
assert.notEqual(
  changedBinaryEvidence.patchSha256,
  firstBinaryEvidence.patchSha256,
  "Binary tracked content changes must change patchSha256.",
);
fs.writeFileSync(trackedBinaryFixturePath, Buffer.from([0, 1, 2, 3, 255]));

fs.rmSync(trackedBinaryFixturePath);
const deletedTrackedEvidence = collectWorktreeEvidence(trackedBinaryRoot);
assert.equal(deletedTrackedEvidence.trackedFileCount, 1);
assert.notEqual(
  deletedTrackedEvidence.patchSha256,
  firstBinaryEvidence.patchSha256,
  "Deleted tracked files must remain represented in worktree evidence.",
);

const deletedTrackedParentRoot = createCleanWorktreeFixture("jsbradge-worktree-deleted-parent-");
const deletedTrackedParentDirectory = path.join(deletedTrackedParentRoot, "docs", "obsolete", "history");
fs.mkdirSync(deletedTrackedParentDirectory, { recursive: true });
fs.writeFileSync(path.join(deletedTrackedParentDirectory, "snapshot.md"), "obsolete\n", "utf8");
runGit(deletedTrackedParentRoot, ["add", "docs/obsolete/history/snapshot.md"]);
runGit(deletedTrackedParentRoot, ["commit", "--quiet", "-m", "nested tracked fixture"]);
fs.rmSync(path.join(deletedTrackedParentRoot, "docs"), { recursive: true });
const deletedTrackedParentEvidence = collectWorktreeEvidence(deletedTrackedParentRoot);
assert.equal(deletedTrackedParentEvidence.dirty, true);
assert.equal(deletedTrackedParentEvidence.trackedFileCount, 1);
assert.notEqual(
  deletedTrackedParentEvidence.patchSha256,
  cleanWorktreeEvidence.patchSha256,
  "Deleted tracked files must remain representable when their parent directory is also deleted.",
);

fs.writeFileSync(trackedFixturePath, "tracked-clean\n", "utf8");
assert.deepEqual(collectWorktreeEvidence(worktreeFixtureRoot), cleanWorktreeEvidence);

const untrackedFixturePath = path.join(worktreeFixtureRoot, "untracked.txt");
fs.writeFileSync(untrackedFixturePath, "alpha", "utf8");
const firstUntrackedEvidence = collectWorktreeEvidence(worktreeFixtureRoot);
assert.equal(firstUntrackedEvidence.dirty, true);
assert.equal(firstUntrackedEvidence.untrackedFileCount, 1);
assert.equal(
  firstUntrackedEvidence.untrackedManifestSha256,
  sha256Text(JSON.stringify([{
    path: "untracked.txt",
    bytes: 5,
    sha256: sha256Text("alpha"),
  }])),
  "Untracked manifest must hash the canonical path, byte size, and content SHA-256.",
);
fs.writeFileSync(untrackedFixturePath, "bravo", "utf8");
const changedUntrackedEvidence = collectWorktreeEvidence(worktreeFixtureRoot);
assert.equal(changedUntrackedEvidence.dirty, true);
assert.equal(changedUntrackedEvidence.untrackedFileCount, 1);
assert.equal(
  changedUntrackedEvidence.untrackedManifestSha256,
  sha256Text(JSON.stringify([{
    path: "untracked.txt",
    bytes: 5,
    sha256: sha256Text("bravo"),
  }])),
);
assert.notEqual(
  changedUntrackedEvidence.patchSha256,
  firstUntrackedEvidence.patchSha256,
  "Changing an untracked file at the same path must change patchSha256.",
);
fs.rmSync(untrackedFixturePath);

const junctionTarget = path.join(worktreeFixtureRoot, "..", `${path.basename(worktreeFixtureRoot)}-junction-target`);
fs.mkdirSync(junctionTarget, { recursive: true });
fs.writeFileSync(path.join(junctionTarget, "outside.txt"), "outside", "utf8");
const junctionPath = path.join(worktreeFixtureRoot, "untracked-junction");
fs.symlinkSync(junctionTarget, junctionPath, "junction");
assert.throws(
  () => collectWorktreeEvidence(worktreeFixtureRoot),
  /symbolic link|reparse/i,
  "Untracked junctions/reparse points must fail closed instead of being traversed.",
);
fs.rmSync(junctionPath);
fs.rmSync(junctionTarget, { recursive: true, force: true });

const pathReplacementRaceRoot = createCleanWorktreeFixture("jsbradge-worktree-path-race-");
const pathReplacementTarget = path.join(pathReplacementRaceRoot, "untracked.txt");
const pathReplacementOriginal = path.join(pathReplacementRaceRoot, "untracked-original.txt");
fs.writeFileSync(pathReplacementTarget, "alpha", "utf8");
let pathReplacementInjected = false;
assert.throws(
  () => collectWorktreeEvidenceWithHooks(pathReplacementRaceRoot, {
    afterUntrackedFileOpen({ filePath }) {
      if (pathReplacementInjected || path.resolve(filePath) !== path.resolve(pathReplacementTarget)) return;
      pathReplacementInjected = true;
      fs.renameSync(pathReplacementTarget, pathReplacementOriginal);
      fs.writeFileSync(pathReplacementTarget, "bravo", "utf8");
    },
  }),
  /changed|identity|replaced|worktree/i,
  "Replacing an untracked path after its fd opens must fail closed.",
);
assert.equal(pathReplacementInjected, true);

const trackedRaceRoot = createCleanWorktreeFixture("jsbradge-worktree-tracked-race-");
let trackedRaceInjected = false;
assert.throws(
  () => collectWorktreeEvidenceWithHooks(trackedRaceRoot, {
    afterFirstCapture() {
      trackedRaceInjected = true;
      fs.writeFileSync(path.join(trackedRaceRoot, "tracked.txt"), "changed-during-capture\n", "utf8");
    },
  }),
  /worktree changed during evidence collection/i,
  "A tracked content change after the first capture must fail closed.",
);
assert.equal(trackedRaceInjected, true);

const headRaceRoot = createCleanWorktreeFixture("jsbradge-worktree-head-race-");
let headRaceInjected = false;
assert.throws(
  () => collectWorktreeEvidenceWithHooks(headRaceRoot, {
    afterFirstCapture() {
      headRaceInjected = true;
      fs.writeFileSync(path.join(headRaceRoot, "head-change.txt"), "new-head\n", "utf8");
      runGit(headRaceRoot, ["add", "head-change.txt"]);
      runGit(headRaceRoot, ["commit", "--quiet", "-m", "head changed during capture"]);
    },
  }),
  /worktree changed during evidence collection/i,
  "A HEAD change after the first capture must fail closed.",
);
assert.equal(headRaceInjected, true);

assert.throws(
  () => decodeNulSeparatedUtf8(Buffer.from([0x66, 0x6f, 0x80, 0x00]), "invalid fixture"),
  /UTF-8|encoded data/i,
  "Git -z evidence must reject invalid UTF-8 instead of replacement-decoding it.",
);

const stableRunFixture = createBenchmarkRunFixture("jsbradge-run-boundary-stable-");
const stableRunBoundary = captureBenchmarkRunBoundaryWithHook(stableRunFixture.captureOptions, () => {});
assert.deepEqual(stableRunBoundary.pre, stableRunBoundary.post);
assert.equal(stableRunBoundary.pre.command.executableRealPath, fs.realpathSync.native(stableRunFixture.executablePath));
assert.equal(stableRunBoundary.pre.command.projectRealPath, fs.realpathSync.native(stableRunFixture.projectDir));
assert.equal(stableRunBoundary.pre.command.projectBindingMode, "explicit-path-override");
assert.equal(stableRunBoundary.pre.runtimeArtifact.realPath, fs.realpathSync.native(stableRunFixture.runtimeArtifactPath));
assert.equal(stableRunBoundary.pre.runtimeDescriptor.selectedLibraryKey, "windows.debug.x86_64");

const cwdRunFixture = createBenchmarkRunFixture("jsbradge-run-boundary-cwd-");
const cwdPathIndex = cwdRunFixture.captureOptions.command.args.indexOf("--path");
cwdRunFixture.captureOptions.command.args.splice(cwdPathIndex, 2);
cwdRunFixture.captureOptions.command.cwd = cwdRunFixture.projectDir;
const cwdRunEvidence = prepareBenchmarkRunEvidence(cwdRunFixture.captureOptions);
assert.equal(cwdRunEvidence.command.projectBindingMode, "project-working-directory");
assert.equal(cwdRunEvidence.command.workingDirectoryRealPath, fs.realpathSync.native(cwdRunFixture.projectDir));

for (const { label, mutate } of [
  {
    label: "runtime DLL",
    mutate(fixture) { fs.writeFileSync(fixture.runtimeArtifactPath, "runtime-mutated", "utf8"); },
  },
  {
    label: "project source",
    mutate(fixture) { fs.appendFileSync(fixture.sourcePath, "\n// mutated", "utf8"); },
  },
  {
    label: "tracked worktree",
    mutate(fixture) { fs.writeFileSync(path.join(fixture.worktreeRoot, "tracked.txt"), "tracked-mutated\n", "utf8"); },
  },
  {
    label: "ignored generated scene",
    mutate(fixture) { fs.appendFileSync(fixture.scenePath, "\n[node name=\"Mutated\" type=\"Node\"]\n", "utf8"); },
  },
]) {
  const fixture = createBenchmarkRunFixture(`jsbradge-run-boundary-${label.replace(/\s+/g, "-")}-`);
  assert.throws(
    () => captureBenchmarkRunBoundaryWithHook(fixture.captureOptions, () => mutate(fixture)),
    /changed during benchmark process|run boundary|immutable/i,
    `${label} changes between pre/post capture must fail closed.`,
  );
}

const generatedManifestFixture = createBenchmarkRunFixture("jsbradge-generated-manifest-");
const generatedManifestEvidence = prepareBenchmarkRunEvidence(generatedManifestFixture.captureOptions);
const generatedManifestPaths = generatedManifestEvidence.generatedInputs.files.map(file => file.path);
assert.ok(
  generatedManifestPaths.includes("godot-project/.godot/extension_list.cfg"),
  "Nested project extension_list.cfg must remain in immutable generated input evidence.",
);
assert.equal(
  generatedManifestPaths.includes("godot-project/.godot/editor/filesystem_cache8"),
  false,
  "Nested project dynamic .godot cache must not enter immutable generated input evidence.",
);

const changedBeforeWriteFixture = createBenchmarkRunFixture("jsbradge-generated-change-before-write-");
const changedBeforeWriteBoundary = captureBenchmarkRunBoundaryWithHook(
  changedBeforeWriteFixture.captureOptions,
  () => {},
);
writeBenchmarkOutputArtifacts(changedBeforeWriteFixture, 32991);
fs.appendFileSync(changedBeforeWriteFixture.scenePath, "\n[node name=\"LateMutation\" type=\"Node\"]\n", "utf8");
assert.throws(
  () => writeBenchmarkProvenance(provenanceOptionsForFixture(
    changedBeforeWriteFixture,
    changedBeforeWriteBoundary,
    32991,
  )),
  /generated|immutable|manifest|changed/i,
  "Generated inputs changed after finalize must fail before provenance is written.",
);

const changedAfterWriteFixture = createBenchmarkRunFixture("jsbradge-generated-change-after-write-");
const changedAfterWriteBoundary = captureBenchmarkRunBoundaryWithHook(
  changedAfterWriteFixture.captureOptions,
  () => {},
);
writeBenchmarkOutputArtifacts(changedAfterWriteFixture, 32992);
writeBenchmarkProvenance(provenanceOptionsForFixture(
  changedAfterWriteFixture,
  changedAfterWriteBoundary,
  32992,
));
fs.appendFileSync(changedAfterWriteFixture.scenePath, "\n[node name=\"StaleMutation\" type=\"Node\"]\n", "utf8");
assert.throws(
  () => validateBenchmarkProvenanceArtifact(changedAfterWriteFixture.samplePath, "jsbradge", 1),
  /generated|immutable|manifest|changed|validation failed/i,
  "Provenance validation must rehash generated inputs and reject stale manifests.",
);
assert.throws(
  () => validateBenchmarkProvenanceArtifact(
    changedAfterWriteFixture.samplePath,
    "jsbradge",
    1,
    { requireCurrentWorktree: false },
  ),
  /generated|immutable|manifest|changed|validation failed/i,
  "Historical-worktree validation must still reject changed staged inputs.",
);

const uncachedFixture = createBenchmarkRunFixture("jsbradge-provenance-no-cache-");
const firstRunBoundary = captureBenchmarkRunBoundaryWithHook(uncachedFixture.captureOptions, () => {});
writeBenchmarkOutputArtifacts(uncachedFixture, 33001);
const firstProvenance = writeBenchmarkProvenance(provenanceOptionsForFixture(
  uncachedFixture,
  firstRunBoundary,
  33001,
));
assert.deepEqual(
  firstProvenance.provenance.scheduling,
  createSyntheticSchedulingEvidence(
    33001,
    "2026-07-24T00:00:00.000Z",
    "2026-07-24T00:00:01.000Z",
    {
      rawSamplePath: uncachedFixture.rawSamplePath,
      executableRealPath: firstRunBoundary.pre.command.executableRealPath,
      executableSha256: firstRunBoundary.pre.executable.sha256,
    },
  ),
  "Benchmark provenance must preserve controller and Godot process scheduling evidence.",
);
fs.writeFileSync(path.join(uncachedFixture.worktreeRoot, "tracked.txt"), "changed-between-processes\n", "utf8");
assert.throws(
  () => validateBenchmarkProvenanceArtifact(uncachedFixture.samplePath, "jsbradge", 1),
  /worktree changed|validation failed/i,
  "Default provenance validation must still bind the current worktree.",
);
assert.doesNotThrow(
  () => validateBenchmarkProvenanceArtifact(
    uncachedFixture.samplePath,
    "jsbradge",
    1,
    { requireCurrentWorktree: false },
  ),
  "Historical-worktree validation may skip only the current worktree equality check.",
);
const secondOutputFixture = benchmarkFixtureWithOutput(uncachedFixture, "sample-2.json");
const secondRunBoundary = captureBenchmarkRunBoundaryWithHook(secondOutputFixture.captureOptions, () => {});
writeBenchmarkOutputArtifacts(secondOutputFixture, 33002);
const secondProvenance = writeBenchmarkProvenance(provenanceOptionsForFixture(
  secondOutputFixture,
  secondRunBoundary,
  33002,
));
assert.notEqual(
  firstProvenance.provenance.worktree.patchSha256,
  secondProvenance.provenance.worktree.patchSha256,
  "Two process runs in one Node process must never reuse the first worktree evidence.",
);

const legacyConflictFixture = createBenchmarkRunFixture("jsbradge-provenance-legacy-conflict-");
const legacyConflictBoundary = captureBenchmarkRunBoundaryWithHook(legacyConflictFixture.captureOptions, () => {});
writeBenchmarkOutputArtifacts(legacyConflictFixture, 33101);
fs.writeFileSync(path.join(legacyConflictFixture.outputDir, "provenance.json"), "{}\n", "utf8");
assert.throws(
  () => writeBenchmarkProvenance(provenanceOptionsForFixture(
    legacyConflictFixture,
    legacyConflictBoundary,
    33101,
  )),
  /legacy|canonical|provenance.*conflict/i,
  "Legacy provenance.json must conflict with the canonical sidecar.",
);

const sidecarConflictPath = path.join(
  path.dirname(firstProvenance.provenancePath),
  `${path.basename(uncachedFixture.samplePath)}.provenance.backup.json`,
);
fs.writeFileSync(sidecarConflictPath, "{}\n", "utf8");
assert.throws(
  () => validateBenchmarkProvenanceArtifact(uncachedFixture.samplePath, "jsbradge", 1),
  /multiple|canonical|provenance.*conflict/i,
  "Multiple provenance sidecars must fail closed.",
);
fs.rmSync(sidecarConflictPath);

for (const { label, mutateOptions } of [
  {
    label: "command --path mismatch",
    mutateOptions(options, fixture) {
      return {
        ...options,
        command: { ...options.command, args: options.command.args.map(value => value === fixture.projectDir ? fixture.projectDir + "-other" : value) },
      };
    },
  },
  {
    label: "source outside trusted project source root",
    mutateOptions(options, fixture) {
      const outside = path.join(fixture.worktreeRoot, "outside-source.js");
      fs.writeFileSync(outside, "outside", "utf8");
      return { ...options, sourcePath: outside };
    },
  },
  {
    label: "raw output path traversal",
    mutateOptions(options, fixture) {
      return { ...options, rawSamplePath: path.join(fixture.worktreeRoot, "outside.raw.json") };
    },
  },
]) {
  const fixture = createBenchmarkRunFixture(`jsbradge-trusted-path-${label.replace(/\W+/g, "-")}-`);
  assert.throws(
    () => prepareBenchmarkRunEvidence(mutateOptions(fixture.captureOptions, fixture)),
    /trusted|command.*--path|canonical|outside|escape/i,
    `${label} must fail closed.`,
  );
}

const wrongDescriptorFixture = createBenchmarkRunFixture("jsbradge-descriptor-wrong-");
fs.writeFileSync(
  wrongDescriptorFixture.descriptorPath,
  descriptorSource("res://../outside/jsbradge_runtime.dll"),
  "utf8",
);
assert.throws(
  () => prepareBenchmarkRunEvidence(wrongDescriptorFixture.captureOptions),
  /descriptor|trusted|escape/i,
  "A descriptor path outside the project addon root must fail closed.",
);

const duplicateDescriptorFixture = createBenchmarkRunFixture("jsbradge-descriptor-duplicate-");
fs.writeFileSync(
  path.join(path.dirname(duplicateDescriptorFixture.descriptorPath), "duplicate.gdextension"),
  descriptorSource("res://addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll"),
  "utf8",
);
assert.throws(
  () => prepareBenchmarkRunEvidence(duplicateDescriptorFixture.captureOptions),
  /multiple|descriptor|ambiguous/i,
  "Multiple .gdextension descriptors under the addon root must fail closed.",
);

const duplicateLibraryFixture = createBenchmarkRunFixture("jsbradge-descriptor-library-duplicate-");
fs.appendFileSync(
  duplicateLibraryFixture.descriptorPath,
  '\nwindows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/debug/other.dll"\n',
  "utf8",
);
fs.writeFileSync(
  path.join(path.dirname(duplicateLibraryFixture.runtimeArtifactPath), "other.dll"),
  "other-runtime",
  "utf8",
);
assert.throws(
  () => prepareBenchmarkRunEvidence(duplicateLibraryFixture.captureOptions),
  /multiple|descriptor|ambiguous/i,
  "Duplicate descriptor keys/DLL candidates must fail closed.",
);

const device = {
  os: "Windows 11",
  cpu: "same-cpu",
  gpu: "same-gpu",
  runtimeClass: "godot-v8-native",
};
const common = {
  schemaVersion: 1,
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
  observableSink: observableSink(CORE_SCENARIOS.length),
  coreObservableSink: observableSink(CORE_SCENARIOS.length),
  device,
};
const DIRECT_RECORD_RUNTIME_METRICS = Object.freeze({
  reservedRecordCount: 37,
  awaitingGcReleaseCount: 5,
  recordAllocationCount: 11,
  recordReuseCount: 11090,
  gcEnqueueCount: 40,
  drainedRecordCount: 35,
});
const ENGINE_TYPED_HOST_RUNTIME_METRICS = Object.freeze({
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
});
const directRecordRegressionFailures = [];

const jsbradgeFast = {
  ...common,
  engine: "jsbradge",
  nativeContainerConstructors: nativeContainerConstructorIdentity(),
  runtimeMetrics: runtimeMetrics(),
  scenarios: CORE_SCENARIOS.map((name, index) => scenario(name, 4000 + index * 10)),
};
const godotjsSlow = {
  ...common,
  engine: "godotjs",
  scenarios: CORE_SCENARIOS.map((name, index) => scenario(name, 5000 + index * 10)),
};

const unavailableHostSample = structuredClone(jsbradgeFast);
Object.assign(unavailableHostSample.runtimeMetrics, {
  engineTypedHostMode: "typed-host-disabled",
  engineTypedHostRequired: false,
  engineTypedHostProbeEnabled: false,
  engineTypedHostAvailable: false,
  engineTypedHostAbiValid: false,
  engineTypedHostSatisfied: false,
  engineTypedHostCapabilities: 0,
  engineTypedHostResolveSuccessCount: 0,
  engineTypedHostCallSuccessCount: 0,
});
const unavailableHostReport = createGodotJsCoreComparison({
  jsbradgeSample: unavailableHostSample,
  godotjsSample: godotjsSlow,
});
assert.equal(unavailableHostReport.coreComparisonClosed, false);
assert.equal(unavailableHostReport.coreComparisonNoSlowerObserved, false);
assert.ok(unavailableHostReport.blockers.includes("jsbradge-engine-typed-host:mode:process-1"));
assert.ok(unavailableHostReport.blockers.includes("jsbradge-engine-typed-host:available:process-1"));

const duplicateScenarioNameSample = structuredClone(jsbradgeFast);
duplicateScenarioNameSample.scenarios.push(structuredClone(duplicateScenarioNameSample.scenarios[0]));
const duplicateScenarioNameReport = createGodotJsCoreComparison({
  jsbradgeSample: duplicateScenarioNameSample,
  godotjsSample: godotjsSlow,
});
assert.ok(
  duplicateScenarioNameReport.blockers.some(item =>
    item.startsWith("invalid-sample:jsbradge:process-1:") &&
    item.includes("duplicate scenario name")),
  "Duplicate scenario names must invalidate the entire process sample",
);
assert.equal(
  duplicateScenarioNameReport.inputs.jsbradge.processes[0].present,
  false,
  "An invalid duplicate-name sample must not enter process evidence",
);
assert.equal(
  duplicateScenarioNameReport.observableEvidence.processPairs.length,
  0,
  "An invalid duplicate-name sample must not enter observable evidence",
);
assert.equal(
  duplicateScenarioNameReport.scenarios.every(item => item.processes.length === 0),
  true,
  "An invalid duplicate-name sample must not enter scenario or ratio evidence",
);
const closed = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: godotjsSlow,
});
assert.equal(closed.coreComparisonClosed, false, "inline samples must not claim artifact-backed closure");
assert.equal(closed.coreComparisonNoSlowerObserved, false);
assert.ok(closed.blockers.includes("unverified-provenance:jsbradge"));
assert.ok(closed.blockers.includes("unverified-provenance:godotjs"));
assert.equal(closed.summary.totalCoreScenarios, CORE_SCENARIOS.length);
assert.equal(closed.summary.jsbradgeNotSlowerScenarios, 0);
assert.equal(closed.scenarios.every(item => item.jsbradgeNotSlower === false), true);
assert.ok(closed.blockers.includes("process-ratio-count:method_call:1-of-5"));
assert.equal(closed.scenarios.every(item => item.jsbradge.allocBytesPerOp === null), true);
assert.equal(closed.scenarios.every(item => item.godotjs.peakMemoryBytes === null), true);
assert.equal(closed.runtimeMetrics.reliable, true);
assert.deepEqual(closed.nativeContainerConstructorIdentityByProcess, [{
  processIndex: 1,
  processId: null,
  ...nativeContainerConstructorIdentity(),
}]);
assert.equal(Object.hasOwn(godotjsSlow, "nativeContainerConstructors"), false, "GodotJS must not fabricate JsBradge constructor identity.");
assert.equal(closed.observableEvidence.allMatched, true);
assert.equal(closed.observableEvidence.processPairs.length, 1);
assert.deepEqual(closed.observableEvidence.processPairs[0].observableSink.agreed, jsbradgeFast.observableSink);
assert.deepEqual(closed.observableEvidence.processPairs[0].scenarioOrder.jsbradge, CORE_SCENARIOS);
assert.deepEqual(closed.observableEvidence.processPairs[0].scenarioOrder.godotjs, CORE_SCENARIOS);
for (const evidence of closed.observableEvidence.processPairs[0].scenarios) {
  assert.equal(evidence.iterations.matched, true);
  assert.equal(evidence.observableResult.matched, true);
}
for (const compared of closed.scenarios) {
  assert.equal(compared.processes[0].iterations, jsbradgeFast.scenarios.find(item => item.name === compared.name).iterations);
  assert.equal(compared.processes[0].observableEvidence.observableResult, jsbradgeFast.scenarios.find(item => item.name === compared.name).observableResult);
  assert.deepEqual(compared.processes[0].observableEvidence.observableSink, jsbradgeFast.observableSink);
}
validateGodotJsCoreComparison(closed);

const mutableJsBradgeSample = structuredClone(jsbradgeFast);
const mutableGodotJsSample = structuredClone(godotjsSlow);
const mutationIsolatedReport = createGodotJsCoreComparison({
  jsbradgeSample: mutableJsBradgeSample,
  godotjsSample: mutableGodotJsSample,
});
const immutableRuntimeMetrics = structuredClone(mutationIsolatedReport.runtimeMetrics);
const immutableObservableEvidence = structuredClone(mutationIsolatedReport.observableEvidence);
mutableJsBradgeSample.runtimeMetrics.wrapperAllocationCount += 1;
mutableJsBradgeSample.coreObservableSink.value += 1;
mutableJsBradgeSample.observableSink.value += 1;
mutableGodotJsSample.scenarios[0].observableResult += 1;
assert.deepEqual(mutationIsolatedReport.runtimeMetrics, immutableRuntimeMetrics);
assert.deepEqual(mutationIsolatedReport.observableEvidence, immutableObservableEvidence);

const unknownScenarioSample = structuredClone(jsbradgeFast);
unknownScenarioSample.scenarios.push({
  ...scenario("extra_jsbradge_only", 9000),
  comparableWithGodotJS: false,
  comparabilityNote: "unsupported-extra-scenario",
});
unknownScenarioSample.observableSink = {
  ...observableSink(unknownScenarioSample.scenarios.length),
  value: 987654321,
};
const unknownScenarioReport = createGodotJsCoreComparison({
  jsbradgeSample: unknownScenarioSample,
  godotjsSample: godotjsSlow,
});
assert.equal(unknownScenarioReport.coreComparisonClosed, false);
assert.ok(unknownScenarioReport.blockers.some(item =>
  item.startsWith("invalid-sample:jsbradge:process-1:") && item.includes("unsupported benchmark scenario")));
assert.equal(unknownScenarioReport.observableEvidence.processPairs.length, 0);

const coreSinkMismatchSample = structuredClone(godotjsSlow);
coreSinkMismatchSample.coreObservableSink.value += 1;
const coreSinkMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: coreSinkMismatchSample,
});
assert.equal(coreSinkMismatchReport.coreComparisonClosed, false);
assert.equal(coreSinkMismatchReport.coreComparisonNoSlowerObserved, false);
assert.ok(coreSinkMismatchReport.blockers.includes("core-observable-sink-mismatch:process-1:value"));

const sinkMismatchSample = structuredClone(godotjsSlow);
sinkMismatchSample.observableSink.value += 1;
const sinkMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: sinkMismatchSample,
});
assert.equal(sinkMismatchReport.coreComparisonClosed, false);
assert.equal(sinkMismatchReport.coreComparisonNoSlowerObserved, false);
assert.ok(sinkMismatchReport.blockers.includes("sample-observable-sink-mismatch:process-1:value"));

const iterationMismatchSample = structuredClone(godotjsSlow);
const iterationMismatchMethod = iterationMismatchSample.scenarios.find(item => item.name === "method_call");
iterationMismatchMethod.iterations += 2;
iterationMismatchMethod.observableResult = iterationMismatchMethod.iterations;
const iterationMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: iterationMismatchSample,
});
assert.equal(iterationMismatchReport.coreComparisonClosed, false);
assert.equal(iterationMismatchReport.coreComparisonNoSlowerObserved, false);
assert.ok(iterationMismatchReport.blockers.includes("observable-iterations-mismatch:process-1:method_call"));
assert.equal(iterationMismatchReport.scenarios.find(item => item.name === "method_call").comparable, false);

const resultMismatchSample = structuredClone(godotjsSlow);
resultMismatchSample.scenarios.find(item => item.name === "object_create_free").observableResult += 1;
const resultMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: resultMismatchSample,
});
assert.equal(resultMismatchReport.coreComparisonNoSlowerObserved, false);
assert.equal(resultMismatchReport.coreComparisonClosed, false);
assert.ok(resultMismatchReport.blockers.includes("observable-result-mismatch:process-1:object_create_free"));

const methodEvidenceMismatchSample = structuredClone(godotjsSlow);
methodEvidenceMismatchSample.scenarios.find(item => item.name === "method_call").methodChildCount = 2;
const methodEvidenceMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: methodEvidenceMismatchSample,
});
assert.equal(methodEvidenceMismatchReport.coreComparisonNoSlowerObserved, false);
assert.equal(methodEvidenceMismatchReport.coreComparisonClosed, false);
assert.ok(methodEvidenceMismatchReport.blockers.includes("observable-method-child-count-mismatch:process-1:method_call"));
assert.ok(methodEvidenceMismatchReport.blockers.includes("observable-method-child-count-invalid:godotjs:process-1:method_call"));

const propertyEvidenceMismatchSample = structuredClone(godotjsSlow);
propertyEvidenceMismatchSample.scenarios.find(item => item.name === "property_get_set").finalProcessMode = 0;
const propertyEvidenceMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: propertyEvidenceMismatchSample,
});
assert.equal(propertyEvidenceMismatchReport.coreComparisonNoSlowerObserved, false);
assert.equal(propertyEvidenceMismatchReport.coreComparisonClosed, false);
assert.ok(propertyEvidenceMismatchReport.blockers.includes("observable-final-process-mode-mismatch:process-1:property_get_set"));
assert.ok(propertyEvidenceMismatchReport.blockers.includes("observable-final-process-mode-invalid:godotjs:process-1:property_get_set"));

const signalWorkloadMismatchSample = structuredClone(godotjsSlow);
signalWorkloadMismatchSample.scenarios.find(item => item.name === "signal_callback").signalConnectedQueryCount = 24;
const signalWorkloadMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: signalWorkloadMismatchSample,
});
assert.equal(signalWorkloadMismatchReport.coreComparisonNoSlowerObserved, false);
assert.equal(signalWorkloadMismatchReport.coreComparisonClosed, false);
assert.ok(signalWorkloadMismatchReport.blockers.includes(
  "observable-signal-connected-query-count-mismatch:process-1:signal_callback",
));
assert.ok(signalWorkloadMismatchReport.blockers.includes(
  "observable-signal-connected-query-count-invalid:godotjs:process-1:signal_callback",
));

const scenarioOrderMismatchSample = structuredClone(godotjsSlow);
[scenarioOrderMismatchSample.scenarios[0], scenarioOrderMismatchSample.scenarios[1]] =
  [scenarioOrderMismatchSample.scenarios[1], scenarioOrderMismatchSample.scenarios[0]];
const scenarioOrderMismatchReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: scenarioOrderMismatchSample,
});
assert.equal(scenarioOrderMismatchReport.coreComparisonNoSlowerObserved, false);
assert.ok(scenarioOrderMismatchReport.blockers.includes("observable-scenario-order-mismatch:process-1"));

for (const boundary of [
  { label: "exact", jsbradgeNs: 1000, expectedNotSlower: true },
  { label: "slightly-above", jsbradgeNs: 1000.0004, expectedNotSlower: false },
  { label: "slightly-below", jsbradgeNs: 999.9996, expectedNotSlower: true },
]) {
  const jsbradgeBoundarySample = structuredClone(jsbradgeFast);
  const godotjsBoundarySample = structuredClone(godotjsSlow);
  setScenarioTiming(jsbradgeBoundarySample, "method_call", boundary.jsbradgeNs);
  setScenarioTiming(godotjsBoundarySample, "method_call", 1000);
  const report = createGodotJsCoreComparison({
    jsbradgeSample: jsbradgeBoundarySample,
    godotjsSample: godotjsBoundarySample,
  });
  const methodComparison = report.scenarios.find(item => item.name === "method_call");
  const processComparison = methodComparison.processes[0];
  assert.equal(processComparison.averageRatio, 1, `${boundary.label} display ratio`);
  assert.equal(processComparison.jsbradgeNotSlower, boundary.expectedNotSlower, boundary.label);
  assert.equal(methodComparison.jsbradgeNotSlower, false, `${boundary.label} requires five process ratios`);
  assert.ok(report.blockers.includes("process-ratio-count:method_call:1-of-5"));
  assert.equal(
    report.blockers.includes("slower-than-godotjs:method_call:process-1:average"),
    !boundary.expectedNotSlower,
    boundary.label,
  );
  if (boundary.label === "exact") assert.equal(processComparison.averageRatioRaw, 1);
  if (boundary.label === "slightly-above") assert.ok(processComparison.averageRatioRaw > 1);
  if (boundary.label === "slightly-below") assert.ok(processComparison.averageRatioRaw < 1);
  assert.equal(methodComparison.ratio.jsbradgeToGodotJsAvgRaw, processComparison.averageRatioRaw);
}

const missingObservableSinkSample = structuredClone(jsbradgeFast);
delete missingObservableSinkSample.observableSink;
const missingObservableSinkReport = createGodotJsCoreComparison({
  jsbradgeSample: missingObservableSinkSample,
  godotjsSample: godotjsSlow,
});
assert.equal(missingObservableSinkReport.coreComparisonClosed, false);
assert.ok(missingObservableSinkReport.blockers.some(item => item.startsWith("invalid-sample:jsbradge")));

const missingCoreObservableSinkSample = structuredClone(jsbradgeFast);
delete missingCoreObservableSinkSample.coreObservableSink;
const missingCoreObservableSinkReport = createGodotJsCoreComparison({
  jsbradgeSample: missingCoreObservableSinkSample,
  godotjsSample: godotjsSlow,
});
assert.equal(missingCoreObservableSinkReport.coreComparisonClosed, false);
assert.ok(missingCoreObservableSinkReport.blockers.some(item => item.includes("coreObservableSink")));

const invalidMethodEvidenceSample = structuredClone(jsbradgeFast);
invalidMethodEvidenceSample.scenarios.find(item => item.name === "method_call").methodChildCount = 0;
const invalidMethodEvidenceReport = createGodotJsCoreComparison({
  jsbradgeSample: invalidMethodEvidenceSample,
  godotjsSample: godotjsSlow,
});
assert.equal(invalidMethodEvidenceReport.coreComparisonClosed, false);
assert.ok(invalidMethodEvidenceReport.blockers.includes("observable-method-child-count-mismatch:process-1:method_call"));
assert.ok(invalidMethodEvidenceReport.blockers.includes("observable-method-child-count-invalid:jsbradge:process-1:method_call"));

const invalidPropertyEvidenceSample = structuredClone(godotjsSlow);
invalidPropertyEvidenceSample.scenarios.find(item => item.name === "property_get_set").finalProcessMode = 0;
const invalidPropertyEvidenceReport = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: invalidPropertyEvidenceSample,
});
assert.equal(invalidPropertyEvidenceReport.coreComparisonClosed, false);
assert.ok(invalidPropertyEvidenceReport.blockers.includes("observable-final-process-mode-mismatch:process-1:property_get_set"));
assert.ok(invalidPropertyEvidenceReport.blockers.includes("observable-final-process-mode-invalid:godotjs:process-1:property_get_set"));

const missingConstructorIdentitySample = structuredClone(jsbradgeFast);
delete missingConstructorIdentitySample.nativeContainerConstructors;
const missingConstructorIdentityReport = createGodotJsCoreComparison({
  jsbradgeSample: missingConstructorIdentitySample,
  godotjsSample: godotjsSlow,
});
assert.ok(missingConstructorIdentityReport.blockers.includes("missing-native-container-constructor-identity:process-1"));
assert.equal(missingConstructorIdentityReport.coreComparisonNoSlowerObserved, false);

const invalidConstructorIdentitySample = structuredClone(jsbradgeFast);
invalidConstructorIdentitySample.nativeContainerConstructors.identityByName.PackedByteArray = false;
invalidConstructorIdentitySample.nativeContainerConstructors.allRawFactoryIdentity = false;
const invalidConstructorIdentityReport = createGodotJsCoreComparison({
  jsbradgeSample: invalidConstructorIdentitySample,
  godotjsSample: godotjsSlow,
});
assert.ok(invalidConstructorIdentityReport.blockers.includes("invalid-native-container-constructor-identity:process-1:PackedByteArray"));
assert.equal(invalidConstructorIdentityReport.coreComparisonNoSlowerObserved, false);

const tamperedClosed = structuredClone(closed);
tamperedClosed.runtimeMetrics.wrapperAllocationCount += 1;
assert.throws(
  () => validateGodotJsCoreComparison(tamperedClosed),
  error => error?.code === "REPORT_INTEGRITY_MISMATCH",
);

const missingRuntimeCounterSample = structuredClone(jsbradgeFast);
delete missingRuntimeCounterSample.runtimeMetrics;
const missingRuntimeCounters = createGodotJsCoreComparison({
  jsbradgeSample: missingRuntimeCounterSample,
  godotjsSample: godotjsSlow,
});
assert.equal(missingRuntimeCounters.coreComparisonNoSlowerObserved, false);
assert.ok(missingRuntimeCounters.blockers.includes("jsbradge-runtime-counters-missing-or-unreliable"));
validateGodotJsCoreComparison(missingRuntimeCounters);

for (const counter of Object.keys(DIRECT_RECORD_RUNTIME_METRICS)) {
  const invalidRuntimeMetrics = runtimeMetrics();
  delete invalidRuntimeMetrics[counter];
  const report = createGodotJsCoreComparison({
    jsbradgeSample: { ...jsbradgeFast, runtimeMetrics: invalidRuntimeMetrics },
    godotjsSample: godotjsSlow,
  });
  if (report.coreComparisonNoSlowerObserved !== false) {
    directRecordRegressionFailures.push(`${counter} missing must invalidate the core observation`);
  }
  if (!report.blockers.includes("jsbradge-runtime-counters-missing-or-unreliable")) {
    directRecordRegressionFailures.push(`${counter} missing must add the runtime counters blocker`);
  }
}

const patchVersionDifference = createGodotJsCoreComparison({
  jsbradgeSample: {
    ...jsbradgeFast,
    godotVersion: "4.6.2-stable (official)",
  },
  godotjsSample: {
    ...godotjsSlow,
    godotVersion: "4.6.1",
  },
});
assert.equal(patchVersionDifference.coreComparisonClosed, false);
assert.equal(patchVersionDifference.coreComparisonNoSlowerObserved, false);
assert.equal(patchVersionDifference.environment.sameGodotVersion, false);
assert.equal(patchVersionDifference.environment.sameGodotMajorMinor, true);
assert.equal(patchVersionDifference.environment.godotVersionCompatibility, "same-major-minor");
assert.ok(patchVersionDifference.warnings.includes("godot-patch-version-mismatch:jsbradge-vs-godotjs:process-1"));
assert.equal(patchVersionDifference.blockers.includes("godot-version-mismatch"), false);
assert.equal(patchVersionDifference.blockers.includes("environment-pair-mismatch:jsbradge-vs-godotjs:process-1:godotVersion"), false);
validateGodotJsCoreComparison(patchVersionDifference);

for (const incompatibleVersion of ["4.7.0", "unparseable-version"]) {
  const majorMinorMismatch = createGodotJsCoreComparison({
    jsbradgeSample: { ...jsbradgeFast, godotVersion: "4.6.2" },
    godotjsSample: { ...godotjsSlow, godotVersion: incompatibleVersion },
  });
  assert.equal(majorMinorMismatch.environment.comparable, false);
  assert.equal(majorMinorMismatch.environment.sameGodotMajorMinor, false);
  assert.equal(majorMinorMismatch.environment.godotVersionCompatibility, "mismatch");
  assert.ok(majorMinorMismatch.blockers.includes("godot-version-mismatch"));
  assert.ok(majorMinorMismatch.blockers.includes("environment-pair-mismatch:jsbradge-vs-godotjs:process-1:godotVersion"));
}

const allProcessPatchDifference = createGodotJsCoreComparison({
  jsbradgeSamples: formalInlineSamples({ ...jsbradgeFast, godotVersion: "4.6.2.stable.official" }, 7100, 5),
  godotjsSamples: formalInlineSamples({ ...godotjsSlow, godotVersion: "4.6.1" }, 7200, 5),
});
assert.equal(allProcessPatchDifference.environment.comparable, true);
assert.equal(allProcessPatchDifference.environment.godotVersionCompatibility, "same-major-minor");
for (let processIndex = 1; processIndex <= 3; processIndex += 1) {
  assert.ok(allProcessPatchDifference.warnings.includes(`godot-patch-version-mismatch:jsbradge-vs-godotjs:process-${processIndex}`));
  assert.equal(
    allProcessPatchDifference.blockers.includes(`environment-pair-mismatch:jsbradge-vs-godotjs:process-${processIndex}:godotVersion`),
    false,
  );
}

const withinEnginePatchDifferenceSamples = formalInlineSamples(jsbradgeFast, 7300, 5);
withinEnginePatchDifferenceSamples[1].godotVersion = "4.6.1-custom-label";
const withinEnginePatchDifference = createGodotJsCoreComparison({
  jsbradgeSamples: withinEnginePatchDifferenceSamples,
  godotjsSamples: formalInlineSamples(godotjsSlow, 7400, 5),
});
assert.equal(withinEnginePatchDifference.environment.comparable, true);
assert.ok(withinEnginePatchDifference.warnings.includes("godot-patch-version-mismatch:jsbradge:process-2"));
assert.equal(withinEnginePatchDifference.blockers.includes("environment-inconsistent:jsbradge:process-2:godotVersion"), false);

const editorHeadlessClosed = createGodotJsCoreComparison({
  jsbradgeSample: {
    ...jsbradgeFast,
    buildType: "editor-headless",
  },
  godotjsSample: {
    ...godotjsSlow,
    buildType: "editor-headless",
  },
});
assert.equal(editorHeadlessClosed.coreComparisonClosed, false);
assert.equal(editorHeadlessClosed.coreComparisonNoSlowerObserved, false);
assert.equal(editorHeadlessClosed.environment.sameBuildType, true);
validateGodotJsCoreComparison(editorHeadlessClosed);

for (const [caseIndex, environmentCase] of [
  { field: "device", engine: "jsbradge", processIndex: 2, mutate(sample) { sample.device.gpu = "different-gpu"; } },
  { field: "platform", engine: "godotjs", processIndex: 3, mutate(sample) { sample.platform = "different-platform"; } },
  { field: "godotVersion", engine: "jsbradge", processIndex: 3, mutate(sample) { sample.godotVersion = "4.7.0"; } },
  { field: "jsEngine", engine: "godotjs", processIndex: 2, mutate(sample) { sample.jsEngine = "different-js-engine"; } },
  { field: "buildType", engine: "jsbradge", processIndex: 2, mutate(sample) { sample.buildType = "different-build-type"; } },
].entries()) {
  const jsbradgeProcesses = formalInlineSamples(jsbradgeFast, 8100 + caseIndex * 10, 5);
  const godotjsProcesses = formalInlineSamples(godotjsSlow, 9100 + caseIndex * 10, 5);
  const target = environmentCase.engine === "jsbradge" ? jsbradgeProcesses : godotjsProcesses;
  environmentCase.mutate(target[environmentCase.processIndex - 1]);
  const report = createGodotJsCoreComparison({
    jsbradgeSamples: jsbradgeProcesses,
    godotjsSamples: godotjsProcesses,
  });
  assert.equal(report.environment.comparable, false, environmentCase.field);
  assert.equal(report.coreComparisonNoSlowerObserved, false, environmentCase.field);
  assert.ok(
    report.blockers.includes(`environment-inconsistent:${environmentCase.engine}:process-${environmentCase.processIndex}:${environmentCase.field}`),
    `${environmentCase.field} mismatch must identify engine and process index: ${JSON.stringify(report.blockers)}`,
  );
}

const fivePairEnvironmentReport = createGodotJsCoreComparison({
  jsbradgeSamples: formalInlineSamples(jsbradgeFast, 10100, 5),
  godotjsSamples: formalInlineSamples(godotjsSlow, 11100, 5),
});
assert.equal(fivePairEnvironmentReport.environment.processPairs.length, 5);
assert.equal(fivePairEnvironmentReport.environment.comparable, true);
assert.equal(fivePairEnvironmentReport.environment.withinEngine.jsbradge.length, 5);
assert.equal(fivePairEnvironmentReport.environment.withinEngine.godotjs.length, 5);

const jsbradgeNotEquivalent = {
  ...common,
  engine: "jsbradge",
  runtimeMetrics: runtimeMetrics(),
  scenarios: CORE_SCENARIOS.map((name, index) => ({
    ...scenario(name, 3000 + index * 10),
    comparableWithGodotJS: name !== "object_create_free",
    comparabilityNote: name === "object_create_free" ? "not equivalent with GodotJS new/free" : "",
  })),
};
const notEquivalent = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeNotEquivalent,
  godotjsSample: godotjsSlow,
});
assert.equal(notEquivalent.coreComparisonClosed, false);
assert.equal(notEquivalent.coreComparisonNoSlowerObserved, false);
assert.ok(notEquivalent.blockers.includes("non-equivalent-core-scenario:object_create_free"));
assert.equal(notEquivalent.scenarios.find(item => item.name === "object_create_free").comparable, false);
validateGodotJsCoreComparison(notEquivalent);

const jsbradgeSlow = {
  ...common,
  engine: "jsbradge",
  runtimeMetrics: runtimeMetrics(),
  scenarios: CORE_SCENARIOS.map((name, index) =>
    scenario(name, name === "vector3_write" ? 9000 : 4000 + index * 10),
  ),
};
const blocked = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeSlow,
  godotjsSample: godotjsSlow,
});
assert.equal(blocked.coreComparisonClosed, false);
assert.equal(blocked.coreComparisonNoSlowerObserved, false);
assert.ok(blocked.blockers.includes("slower-than-godotjs:vector3_write"));
validateGodotJsCoreComparison(blocked);

const mismatch = createGodotJsCoreComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: {
    ...godotjsSlow,
    jsEngine: "quickjs",
  },
});
assert.equal(mismatch.coreComparisonClosed, false);
assert.equal(mismatch.coreComparisonNoSlowerObserved, false);
assert.ok(mismatch.blockers.includes("js-engine-mismatch"));
validateGodotJsCoreComparison(mismatch);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-godotjs-benchmark-"));
const fixtureRuntimePath = path.join(tmp, "fixture-jsbradge-runtime.dll");
fs.writeFileSync(fixtureRuntimePath, "fixture runtime artifact\n", "utf8");
const fixtureRuntimeSha256 = crypto.createHash("sha256")
  .update(fs.readFileSync(fixtureRuntimePath))
  .digest("hex");
const fixtureRuntimeOptions = {
  runtimeArtifactPath: fixtureRuntimePath,
  runtimeArtifactValidation: "provenance-snapshot",
  runtimeArtifactEvidence: {
    sha256: fixtureRuntimeSha256,
    provenanceValidation: {
      artifactSha256: fixtureRuntimeSha256,
      build: createWindowsV8BuildDescriptor(),
    },
  },
};
const generatedGodotJsProject = godotJsRunner.createGodotJsBenchmarkProject({
  projectDir: path.join(tmp, "generated-godotjs-project"),
});
const generatedJsBradgeProject = jsBradgeRunner.createJsBradgeBenchmarkProject({
  projectDir: path.join(tmp, "generated-jsbradge-project"),
  ...fixtureRuntimeOptions,
});
const firstJsBradgeStagingManifest = JSON.parse(fs.readFileSync(
  path.join(generatedJsBradgeProject.projectDir, "jsbradge-windows-benchmark-staging.json"),
  "utf8",
));
const regeneratedJsBradgeProject = jsBradgeRunner.createJsBradgeBenchmarkProject({
  projectDir: generatedJsBradgeProject.projectDir,
  ...fixtureRuntimeOptions,
});
const regeneratedJsBradgeStagingManifest = JSON.parse(fs.readFileSync(
  path.join(regeneratedJsBradgeProject.projectDir, "jsbradge-windows-benchmark-staging.json"),
  "utf8",
));
assert.deepEqual(
  regeneratedJsBradgeProject.stagingEvidence,
  generatedJsBradgeProject.stagingEvidence,
  "JsBradge benchmark project staging must be idempotent in the same directory",
);
assert.deepEqual(
  regeneratedJsBradgeStagingManifest,
  firstJsBradgeStagingManifest,
  "JsBradge benchmark staging manifest must be stable across same-directory regeneration",
);
assert.equal(
  regeneratedJsBradgeStagingManifest.measuredFileCount + 1,
  regeneratedJsBradgeProject.stagingEvidence.fileCount,
);
for (const [engine, generatedSource, warmupMarker, measurementMarker] of [
  [
    "godotjs",
    fs.readFileSync(generatedGodotJsProject.runnerScript, "utf8"),
    "const measurements = warmupScenariosInterleaved(state, SCENARIOS)",
    "const scenarios = measureScenariosInterleaved(state, measurements)",
  ],
  [
    "jsbradge",
    fs.readFileSync(generatedJsBradgeProject.entryPath, "utf8"),
    "const measurements = warmupScenariosInterleaved(state, SCENARIOS)",
    "const scenarios = measureScenariosInterleaved(state, measurements)",
  ],
]) {
  assert.ok(
    generatedSource.indexOf(warmupMarker) >= 0 &&
      generatedSource.indexOf(warmupMarker) < generatedSource.indexOf(measurementMarker),
    `${engine} warmup must precede formal measurement`,
  );
}
const jsbradgePath = path.join(tmp, "jsbradge.json");
const godotjsPath = path.join(tmp, "godotjs.json");
fs.writeFileSync(jsbradgePath, `${JSON.stringify(jsbradgeFast, null, 2)}\n`, "utf8");
fs.writeFileSync(godotjsPath, `${JSON.stringify(godotjsSlow, null, 2)}\n`, "utf8");
const imported = createGodotJsCoreComparison({
  jsbradgeSamplePath: jsbradgePath,
  godotjsSamplePath: godotjsPath,
});
assert.equal(imported.inputs.jsbradge.source.endsWith("jsbradge.json"), true);
assert.equal(imported.inputs.godotjs.source.endsWith("godotjs.json"), true);
assert.equal(imported.coreComparisonNoSlowerObserved, false);
assert.ok(imported.blockers.includes("unverified-provenance:jsbradge"));


const outputPath = path.join(tmp, "comparison.json");
const written = writeGodotJsCoreComparison({
  jsbradgeSamplePath: jsbradgePath,
  godotjsSamplePath: godotjsPath,
  output: outputPath,
  generatedAt: "2026-06-30T00:00:00.000Z",
  sourceCommit: "test-commit",
});
const markdown = fs.readFileSync(written.markdownPath, "utf8");
assert.match(markdown, /Windows V8 基础样本对比报告/);
assert.match(markdown, /基础样本未观察到慢于对照：否/);
assert.match(markdown, /正式准入：不在本报告判定，只以 canonical 报告为准/);
assert.match(markdown, /Observable semantic evidence/);
assert.match(markdown, /observableResult/);
assert.match(markdown, /methodChildCount/);
assert.match(markdown, /finalProcessMode/);
assert.match(markdown, /signalCallbackInvocationCount/);
assert.match(markdown, /nativeSignalConnectionCount/);
for (const metric of ["iterations", "sampleRounds", "avgNs", "p50Ns", "p95Ns", "maxNs", "allocBytesPerOp", "peakMemoryBytes", "wrapperAllocationCount", "nativeCellCreateCount", "releaseQueueDrainCount"]) {
  assert.match(markdown, new RegExp(metric));
}
for (const [counter, value] of Object.entries(DIRECT_RECORD_RUNTIME_METRICS)) {
  if (!markdown.includes(`- ${counter}=${value}`)) {
    directRecordRegressionFailures.push(`Markdown must display ${counter}=${value}`);
  }
}
if (/nativeAllocationCount/.test(markdown)) {
  directRecordRegressionFailures.push("Markdown must not display nativeAllocationCount");
}
assert.deepEqual(directRecordRegressionFailures, [], "direct-record runtime metrics regression failures");
assert.doesNotMatch(markdown, /p99Ns/);
assert.doesNotMatch(markdown, /\{report\./);
assert.doesNotMatch(markdown, new RegExp(["\\u9429", "\\u6fb9", "\\u8930", "\\u951f"].join("|"), "u"));

const multiProcessMarkdownPath = path.join(tmp, "multi-process-comparison.json");
const multiProcessWritten = writeGodotJsCoreComparison({
  jsbradgeSamples: formalInlineSamples(jsbradgeFast, 12100, 5),
  godotjsSamples: formalInlineSamples(godotjsSlow, 13100, 5),
  processLineage: stableProcessLineage(),
  output: multiProcessMarkdownPath,
});
const multiProcessMarkdown = fs.readFileSync(multiProcessWritten.markdownPath, "utf8");
assert.match(multiProcessMarkdown, /JsBradge runtime metrics by process[\s\S]*\| process-2 \|[\s\S]*\| process-5 \|/);
assert.match(multiProcessMarkdown, /正式进程执行链[\s\S]*slot-1/);
assert.match(multiProcessMarkdown, /lineageVerified=false/);
assert.match(multiProcessMarkdown, /lineageBlockers=.*process-lineage-output-binding/);
assert.match(multiProcessMarkdown, /identity algorithm[\s\S]*identity canonicalization[\s\S]*identity sha256/i);
assert.match(multiProcessMarkdown, /provenance verified[\s\S]*provenance sidecar[\s\S]*provenance SHA-256/i);
assert.match(multiProcessMarkdown, /slot-1[\s\S]*godotjs[\s\S]*sample\.json\.raw\.json[\s\S]*sample\.json\.log[\s\S]*sample\.json\.provenance\.json[\s\S]*[a-f0-9]{64}/i);
assert.match(multiProcessMarkdown, /slot-5[\s\S]*jsbradge/);
assert.match(multiProcessMarkdown, /Bootstrap[\s\S]*1592639710[\s\S]*20000[\s\S]*0\.95/i);

const aggregateRoot = path.join(tmp, "aggregate");
const jsbradgeProcessPaths = writeProcessEvidenceSet("jsbradge", aggregateRoot, 6100, 4000);
const godotjsProcessPaths = writeProcessEvidenceSet("godotjs", aggregateRoot, 7100, 5000);
const aggregateProcessLineage = verifiedProcessLineage(jsbradgeProcessPaths, godotjsProcessPaths);
const aggregate = createGodotJsCoreComparison({
  jsbradgeSamplePaths: jsbradgeProcessPaths,
  godotjsSamplePaths: godotjsProcessPaths,
  processLineage: aggregateProcessLineage,
});
assert.equal(
  aggregate.coreComparisonClosed,
  true,
  `aggregate blockers: ${JSON.stringify(aggregate.blockers)}`,
);
assert.equal(
  aggregate.coreComparisonNoSlowerObserved,
  true,
  `performance blockers: ${JSON.stringify(aggregate.blockers)} scenarios=${JSON.stringify(aggregate.scenarios)}`,
);
assert.equal(aggregate.inputs.jsbradge.processes.length, 5);
assert.equal(aggregate.inputs.godotjs.processes.length, 5);
for (const process of aggregate.inputs.jsbradge.processes) {
  assert.match(process.provenance.runtimeArtifact.path, /jsbradge_runtime\.dll$/iu);
  assert.match(process.provenance.runtimeArtifact.sha256, /^[0-9a-f]{64}$/u);
  assert.match(process.provenance.worktree.head, /^[0-9a-f]{40,64}$/u);
  assert.match(process.provenance.worktree.patchSha256, /^[0-9a-f]{64}$/u);
  assert.equal(typeof process.provenance.worktree.dirty, "boolean");
}
assert.equal(aggregate.runtimeMetricsByProcess.length, 5);
assert.equal(aggregate.runtimeMetricsByProcess.every(item => item.nativeCellCreateCount === 0), true);
assert.equal(aggregate.nativeContainerConstructorIdentityByProcess.length, 5);
assert.deepEqual(
  aggregate.nativeContainerConstructorIdentityByProcess.map(item => item.processIndex),
  [1, 2, 3, 4, 5],
);
assert.equal(aggregate.nativeContainerConstructorIdentityByProcess.every(item => item.allRawFactoryIdentity === true), true);
assert.equal(aggregate.observableEvidence.allMatched, true);
assert.equal(aggregate.observableEvidence.processPairs.length, 5);
assert.equal(aggregate.observableEvidence.processPairs.every(item => item.observableSink.matched === true), true);
assert.equal(aggregate.processLineage.verified, true);
assert.deepEqual(aggregate.processLineage.blockers, []);
assert.equal(aggregate.processLineage.slots.length, 5);
assert.deepEqual(aggregate.processLineage.slots.map(slot => slot.processIndex), [1, 2, 3, 4, 5]);
assert.deepEqual(Object.keys(aggregate.reportIntegrity).sort(), [
  "algorithm",
  "canonicalization",
  "scope",
  "security",
  "sha256",
]);
assert.equal(aggregate.reportIntegrity.algorithm, "sha256");
assert.match(aggregate.reportIntegrity.canonicalization, /strict-json-canonical-v2/);
assert.equal(aggregate.reportIntegrity.scope, "complete-report-excluding-reportIntegrity");
assert.equal(aggregate.reportIntegrity.security, "integrity-seal-not-a-signature");
assert.match(aggregate.reportIntegrity.sha256, /^[a-f0-9]{64}$/);
const aggregateEvidenceHeads = [
  ...aggregate.inputs.jsbradge.processes.map(item => item.provenance.worktree.head),
  ...aggregate.inputs.godotjs.processes.map(item => item.provenance.worktree.head),
  ...aggregate.processLineage.slots.flatMap(slot => ["godotjs", "jsbradge"].map(engine =>
    slot[engine].provenanceEvidence.worktree.head)),
];
assert.equal(new Set(aggregateEvidenceHeads).size, 1);
assert.equal(aggregate.sourceCommit, aggregateEvidenceHeads[0]);
const aggregateFinishedTimes = aggregate.processLineage.slots.flatMap(slot =>
  ["godotjs", "jsbradge"].map(engine => slot[engine].provenanceEvidence.finishedAt));
assert.equal(aggregate.generatedAt, aggregateFinishedTimes.sort().at(-1));

const unsealedReportTamper = structuredClone(aggregate);
unsealedReportTamper.runtimeMetricsByProcess[1].recordReuseCount += 1;
assert.throws(
  () => validateGodotJsCoreComparison(unsealedReportTamper),
  error => error?.code === "REPORT_INTEGRITY_MISMATCH",
  "validator must reject any persisted report mutation before trusting verified flags",
);

for (const [label, mutate] of [
  ["lineage launchOrder", report => report.processLineage.slots[0].launchOrder.reverse()],
  ["lineage processId", report => { report.processLineage.slots[0].godotjs.processId += 1; }],
  ["lineage sample identity", report => { report.processLineage.slots[0].godotjs.sampleIdentity.sha256 = "0".repeat(64); }],
  ["lineage output path", report => { report.processLineage.slots[0].godotjs.outputPath = path.join(tmp, "missing-rebuild-sample.json"); }],
  ["lineage provenance engine", report => { report.processLineage.slots[0].godotjs.provenanceEvidence.engine = "jsbradge"; }],
  ["non-primary process counter", report => { report.runtimeMetricsByProcess[3].recordReuseCount += 1; }],
  ["input provenance SHA", report => { report.inputs.jsbradge.processes[2].provenance.sample.sha256 = "f".repeat(64); }],
  ["single raw round", report => { report.scenarios[0].processes[2].jsbradge.samplesNs[0] += 0.0001; }],
  ["statistics constant", report => { report.scenarios[0].statistics.bootstrap.resamples -= 1; }],
  ["sourceCommit", report => { report.sourceCommit = "f".repeat(40); }],
  ["alternate valid generatedAt", report => { report.generatedAt = "2030-01-01T00:00:00.000Z"; }],
]) {
  const tampered = structuredClone(aggregate);
  mutate(tampered);
  resealReportIntegrity(tampered);
  assert.throws(
    () => validateGodotJsCoreComparison(tampered),
    error => {
      assert.equal(error.code, "REPORT_ARTIFACT_REBUILD_MISMATCH");
      assert.equal(error.stage, "artifact-rebuild");
      const diagnostic = error.reportRebuildDiagnostics;
      assert.match(diagnostic.actual.sha256, /^[a-f0-9]{64}$/u);
      assert.match(diagnostic.expected.sha256, /^[a-f0-9]{64}$/u);
      assert.notEqual(diagnostic.actual.sha256, diagnostic.expected.sha256);
      assert.equal(typeof diagnostic.firstDifference.pointer, "string");
      return true;
    },
    `${label} must fail artifact-backed rebuild even after recomputing the integrity seal`,
  );
}

const invalidGeneratedAt = structuredClone(aggregate);
invalidGeneratedAt.generatedAt = "not-a-date";
resealReportIntegrity(invalidGeneratedAt);
assert.throws(
  () => validateGodotJsCoreComparison(invalidGeneratedAt),
  error => error?.code === "REPORT_TIMESTAMP_INVALID",
  "generatedAt must remain strict ISO even when a new integrity seal is supplied",
);

const diagnosticTamper = structuredClone(aggregate);
diagnosticTamper.runtimeMetricsByProcess[3].recordReuseCount += 1;
resealReportIntegrity(diagnosticTamper);
assert.throws(() => validateGodotJsCoreComparison(diagnosticTamper), error => {
  assert.equal(error.reportRebuildDiagnostics.firstDifference.pointer, "/runtimeMetricsByProcess/3/recordReuseCount");
  const run = path.join(tmp, "rebuild-diagnostic-retention"); fs.mkdirSync(run);
  const retained = reportWriter.__testOnly.retainBenchmarkReportFailureWithHooks(error, run, { platform: "linux" });
  assert.equal(retained.status, "retained");
  const expected = JSON.parse(fs.readFileSync(path.join(run, "report-failure-diagnostics/expected-semantic-report.json"), "utf8"));
  const { reportIntegrity: _seal, ...originalSemantic } = aggregate;
  assert.deepEqual(expected, originalSemantic, "retention must use the exact rebuilt payload, not another reconstruction");
  assert.equal(expected.runtimeMetricsByProcess[3].recordReuseCount + 1, diagnosticTamper.runtimeMetricsByProcess[3].recordReuseCount);
  assert.equal(retained.formalAcceptanceRestored, false);
  return true;
});

const changedLogPath = `${jsbradgeProcessPaths[0]}.log`;
const originalDiagnosticLog = fs.readFileSync(changedLogPath);
fs.appendFileSync(changedLogPath, "\nfixture evidence changed after report\n");
try {
  assert.throws(() => validateGodotJsCoreComparison(aggregate), error => {
    assert.equal(error.code, "REPORT_ARTIFACT_REBUILD_MISMATCH");
    const failures = error.reportRebuildDiagnostics.expectedVerificationFailures;
    assert.ok(failures.some(item => item.location === "inputs.jsbradge" && item.processIndex === 1 && item.error.code === "ERR_ASSERTION"));
    assert.ok(failures.some(item => item.location === "processLineage.jsbradge" && item.processIndex === 1 && item.error.cause?.code === "ERR_ASSERTION"));
    return true;
  });
} finally {
  fs.writeFileSync(changedLogPath, originalDiagnosticLog);
}

const missingArtifactPath = jsbradgeProcessPaths[4];
const missingArtifactBackup = `${missingArtifactPath}.temporarily-missing`;
fs.renameSync(missingArtifactPath, missingArtifactBackup);
try {
  assert.throws(
    () => validateGodotJsCoreComparison(aggregate),
    error => {
      assert.equal(error.code, "REPORT_ARTIFACT_REBUILD_FAILED");
      assert.equal(error.stage, "artifact-rebuild");
      assert.equal(error.cause.code, "ERR_ASSERTION");
      assert.match(reportWriter.serializeBenchmarkFailure(error).cause.message, /sample artifact missing/u);
      return true;
    },
    "closed reports must fail validation when an original input artifact disappears",
  );
} finally {
  fs.renameSync(missingArtifactBackup, missingArtifactPath);
}
const verifiedLineageMarkdownWritten = writeGodotJsCoreComparison({
  jsbradgeSamplePaths: jsbradgeProcessPaths,
  godotjsSamplePaths: godotjsProcessPaths,
  processLineage: aggregateProcessLineage,
  output: path.join(tmp, "verified-lineage-markdown.json"),
});
const verifiedLineageMarkdown = fs.readFileSync(verifiedLineageMarkdownWritten.markdownPath, "utf8");
assert.match(verifiedLineageMarkdown, /lineageVerified=true/);
assert.match(verifiedLineageMarkdown, /sha256[\s\S]*strict-json-canonical-v2[\s\S]*[a-f0-9]{64}/i);
assert.match(verifiedLineageMarkdown, /\| true \| [^|]*sample\.json\.provenance\.json \| [a-f0-9]{64} \|/i);

const aggregateBindings = {
  jsbradge: jsbradgeProcessPaths.map(absolutePath => ({
    absolutePath,
    sample: JSON.parse(fs.readFileSync(absolutePath, "utf8")),
  })),
  godotjs: godotjsProcessPaths.map(absolutePath => ({
    absolutePath,
    sample: JSON.parse(fs.readFileSync(absolutePath, "utf8")),
  })),
};
let lineageArtifactVerifications = 0;
const tooManySlots = new Array(6);
Object.defineProperty(tooManySlots, 0, {
  get() { throw new Error("oversized slots must not be traversed"); },
});
const tooManySlotsResult = verifyProcessLineageWithBindingsAndHooks(
  { schemaVersion: 1, runRoot: aggregateRoot, slots: tooManySlots },
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(tooManySlotsResult.verified, false);
assert.ok(tooManySlotsResult.blockers.includes("process-lineage-slot-count:6-of-5"));
assert.equal(lineageArtifactVerifications, 0, "oversized slots must fail before file/provenance verification");

const excessiveLineageString = structuredClone(aggregateProcessLineage);
excessiveLineageString.slots[0].godotjs.outputPath = "x".repeat(40000);
const excessiveLineageStringResult = verifyProcessLineageWithBindingsAndHooks(
  excessiveLineageString,
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(excessiveLineageStringResult.verified, false);
assert.ok(excessiveLineageStringResult.blockers.some(item => /budget|string|path|schema/i.test(item)));
assert.equal(lineageArtifactVerifications, 0, "over-budget strings must fail before file/provenance verification");

for (const [label, replacement] of [
  ["ArrayBuffer", new ArrayBuffer(16)],
  ["TypedArray", new Uint8Array([1, 2, 3])],
  ["Date", new Date(0)],
  ["Map", new Map([["key", "value"]])],
  ["Set", new Set([1])],
  ["class instance", new (class LineageEvidence {})()],
]) {
  const malformed = structuredClone(aggregateProcessLineage);
  malformed.slots[0].godotjs.provenanceEvidence = replacement;
  const result = verifyProcessLineageWithBindingsAndHooks(
    malformed,
    aggregateBindings,
    { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
  );
  assert.equal(result.verified, false, label);
  assert.ok(result.blockers.some(item => /json|schema|budget|plain/i.test(item)), label);
  assert.equal(lineageArtifactVerifications, 0, `${label} must fail before file/provenance verification`);
}

let lineageGetterCalls = 0;
const accessorLineage = structuredClone(aggregateProcessLineage);
Object.defineProperty(accessorLineage.slots[0].godotjs, "processId", {
  enumerable: true,
  get() {
    lineageGetterCalls += 1;
    return 7100;
  },
});
const accessorLineageResult = verifyProcessLineageWithBindingsAndHooks(
  accessorLineage,
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(accessorLineageResult.verified, false);
assert.equal(lineageGetterCalls, 0, "lineage preflight must inspect descriptors without invoking getters");
assert.equal(lineageArtifactVerifications, 0, "accessors must fail before file/provenance verification");

const hugeSparseSlots = new Array(10_000_000);
Object.defineProperty(hugeSparseSlots, 0, {
  get() {
    lineageGetterCalls += 1;
    throw new Error("huge sparse slots must not be traversed");
  },
});
const hugeSparseResult = verifyProcessLineageWithBindingsAndHooks(
  { schemaVersion: 1, runRoot: aggregateRoot, slots: hugeSparseSlots },
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(hugeSparseResult.verified, false);
assert.equal(lineageGetterCalls, 0);
assert.equal(lineageArtifactVerifications, 0);

const deepLineage = structuredClone(aggregateProcessLineage);
let deepEvidence = { value: true };
for (let depth = 0; depth < 80; depth += 1) deepEvidence = { child: deepEvidence };
deepLineage.slots[0].godotjs.provenanceEvidence = deepEvidence;
const deepLineageResult = verifyProcessLineageWithBindingsAndHooks(
  deepLineage,
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(deepLineageResult.verified, false);
assert.equal(lineageArtifactVerifications, 0, "deep lineage evidence must fail before file/provenance verification");

const cyclicLineage = structuredClone(aggregateProcessLineage);
const cyclicEvidence = {};
cyclicEvidence.self = cyclicEvidence;
cyclicLineage.slots[0].godotjs.provenanceEvidence = cyclicEvidence;
const cyclicLineageResult = verifyProcessLineageWithBindingsAndHooks(
  cyclicLineage,
  aggregateBindings,
  { onProcessArtifactValidation() { lineageArtifactVerifications += 1; } },
);
assert.equal(cyclicLineageResult.verified, false);
assert.equal(lineageArtifactVerifications, 0, "cyclic lineage evidence must fail before file/provenance verification");

for (const [label, mutate] of [
  ["added blocker", report => report.blockers.push("forged-reviewer-blocker")],
  ["report observation", report => { report.observation = "forged observation"; }],
  ["reason", report => { report.reason = "forged-reason"; }],
  ["bootstrap seed", report => { report.scenarios[0].statistics.bootstrap.seed += 1; }],
  ["process ratio", report => { report.scenarios[0].processRatiosRaw[0] *= 0.5; }],
  ["aggregate ratio", report => { report.scenarios[0].ratio.jsbradgeToGodotJsAvgRaw *= 0.5; }],
  ["geometric mean", report => { report.scenarios[0].statistics.geometricMeanRaw *= 0.5; }],
  ["bootstrap upper", report => { report.scenarios[0].statistics.bootstrap.upperBoundRaw *= 0.5; }],
  ["sign test", report => { report.scenarios[0].statistics.signTest.pValue = 0.5; }],
  ["lineage", report => { report.processLineage.verified = false; }],
  ["observable", report => { report.observableEvidence.allMatched = false; }],
  ["environment", report => { report.environment.comparable = false; }],
  ["scenario gate", report => { report.scenarios[0].jsbradgeNotSlower = false; }],
  ["scenario observation", report => { report.scenarios[0].validatedNotSlower = false; }],
  ["scenario reason", report => { report.scenarios[0].reason = "forged-scenario-reason"; }],
]) {
  const tampered = structuredClone(aggregate);
  mutate(tampered);
  assert.throws(
    () => validateGodotJsCoreComparison(tampered),
    /integrity|claim|blocker|reason|statistics|ratio|bootstrap|sign|lineage|observable|environment|scenario|expected values/i,
    `${label} tampering must fail report validation`,
  );
}

const missingLineage = createGodotJsCoreComparison({
  jsbradgeSamplePaths: jsbradgeProcessPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(missingLineage.processLineage.verified, false);
assert.ok(missingLineage.blockers.includes("process-lineage-missing"));
assert.equal(missingLineage.coreComparisonNoSlowerObserved, false);

for (const { label, expectedBlocker, mutate } of [
  {
    label: "wrong launch order",
    expectedBlocker: "process-lineage-launch-order:process-1",
    mutate(lineage) { lineage.slots[0].launchOrder.reverse(); },
  },
  {
    label: "wrong output binding",
    expectedBlocker: "process-lineage-output-binding:godotjs:process-1",
    mutate(lineage) { lineage.slots[0].godotjs.outputPath = path.join(tmp, "wrong", "sample.json"); },
  },
  {
    label: "reviewer nonexistent noncanonical artifact",
    expectedBlocker: "process-lineage-artifact-verification:godotjs:process-1",
    mutate(lineage) {
      const fake = deriveBenchmarkArtifactPaths("C:\\does-not-exist\\not-canonical-layout\\fake.json");
      Object.assign(lineage.slots[0].godotjs, fake);
    },
  },
  {
    label: "duplicate canonical path",
    expectedBlocker: "process-lineage-duplicate-artifact-path",
    mutate(lineage) {
      const source = lineage.slots[0].godotjs;
      const target = lineage.slots[1].godotjs;
      for (const key of ["outputPath", "rawSamplePath", "logPath", "provenancePath"]) target[key] = source[key];
    },
  },
  {
    label: "sample digest mismatch",
    expectedBlocker: "process-lineage-sample-identity:godotjs:process-1",
    mutate(lineage) { lineage.slots[0].godotjs.sampleIdentity.sha256 = "0".repeat(64); },
  },
]) {
  const tamperedLineage = structuredClone(aggregateProcessLineage);
  mutate(tamperedLineage);
  const report = createGodotJsCoreComparison({
    jsbradgeSamplePaths: jsbradgeProcessPaths,
    godotjsSamplePaths: godotjsProcessPaths,
    processLineage: tamperedLineage,
  });
  assert.equal(report.processLineage.verified, false, label);
  assert.ok(report.blockers.some(item => item.startsWith(expectedBlocker)), `${label}: ${JSON.stringify(report.blockers)}`);
  assert.equal(report.coreComparisonNoSlowerObserved, false, label);
}
for (const compared of aggregate.scenarios) {
  assert.equal(compared.processes.length, 5, `${compared.name} must retain five process comparisons`);
  assert.equal(compared.processes.every(item => Object.hasOwn(item, "roundRatios") === false), true);
  assert.equal(compared.processes.every(item => Object.hasOwn(item, "roundRatiosRaw") === false), true);
  assert.equal(compared.processes.every(item => item.jsbradge.samplesNs.length === 20), true);
  assert.equal(compared.processes.every(item => item.godotjs.samplesNs.length === 20), true);
  assert.deepEqual(compared.processRatios, [0.8, 0.8, 0.8, 0.8, 0.8]);
  assert.equal(compared.worstRatio, 0.8);
  assert.equal(compared.processRatiosRaw.length, 5);
  assert.equal(compared.statistics.geometricMeanRaw, 0.8);
  assert.equal(compared.statistics.signTest.pValue, 0.03125);
  assert.equal(compared.statistics.bootstrap.seed, BOOTSTRAP_SEED);
  assert.equal(compared.statistics.bootstrap.resamples, BOOTSTRAP_RESAMPLES);
  assert.equal(compared.statistics.bootstrap.confidence, BOOTSTRAP_CONFIDENCE);
  assert.equal(compared.statistics.bootstrap.upperBoundRaw <= 1, true);
}

const rawEngineMismatchRoot = path.join(tmp, "raw-engine-mismatch");
const rawEngineMismatchPaths = writeProcessEvidenceSet("jsbradge", rawEngineMismatchRoot, 7050, 4000);
const mismatchedEngineRawPath = `${rawEngineMismatchPaths[0]}.raw.json`;
const mismatchedEngineRaw = JSON.parse(fs.readFileSync(mismatchedEngineRawPath, "utf8"));
mismatchedEngineRaw.engine = "godotjs";
fs.writeFileSync(mismatchedEngineRawPath, `${JSON.stringify(mismatchedEngineRaw, null, 2)}\n`, "utf8");
rewriteProcessProvenance("jsbradge", rawEngineMismatchRoot, rawEngineMismatchPaths, 7050);
const rawEngineMismatch = createGodotJsCoreComparison({
  jsbradgeSamplePaths: rawEngineMismatchPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(rawEngineMismatch.coreComparisonNoSlowerObserved, false, "raw engine mismatch must block the report");
assert.ok(rawEngineMismatch.blockers.includes("unverified-provenance:jsbradge:process-1"));

const rotatedRawRoot = path.join(tmp, "rotated-raw-processes");
const rotatedRawPaths = writeProcessEvidenceSet("jsbradge", rotatedRawRoot, 7070, 4000);
const rawArtifactPaths = rotatedRawPaths.map(samplePath => `${samplePath}.raw.json`);
const rawArtifactContents = rawArtifactPaths.map(rawPath => fs.readFileSync(rawPath, "utf8"));
for (let index = 0; index < rawArtifactPaths.length; index += 1) {
  fs.writeFileSync(rawArtifactPaths[index], rawArtifactContents[(index + 1) % rawArtifactContents.length], "utf8");
}
assert.throws(
  () => rewriteProcessProvenance("jsbradge", rotatedRawRoot, rotatedRawPaths, 7070),
  /raw\/normalized processId mismatch|raw scheduling mismatch/i,
  "Cross-process raw rotation must be rejected before a new provenance sidecar is written.",
);

const forgedRawIdentityRoot = path.join(tmp, "forged-raw-constructor-identity");
const forgedRawIdentityPaths = writeProcessEvidenceSet("jsbradge", forgedRawIdentityRoot, 7100, 4000, {
  mutateRaw(raw, index) {
    if (index === 0) {
      raw.nativeContainerConstructors.constructors.PackedByteArray = false;
      raw.nativeContainerConstructors.allRawFactoryIdentity = false;
    }
  },
});
const forgedRawIdentity = createGodotJsCoreComparison({
  jsbradgeSamplePaths: forgedRawIdentityPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(forgedRawIdentity.coreComparisonNoSlowerObserved, false);
assert.ok(forgedRawIdentity.blockers.some(item => item.includes("process-1") && item.includes("nativeContainerConstructors")));

for (const { label, registryProperty } of [
  { label: "missing", registryProperty: undefined },
  { label: "unexpected-string", registryProperty: "__jsbradgeNativeContainerFactoriesV1" },
  { label: "forged-object", registryProperty: { value: "__jsbradgeNativeContainerFactoriesV2" } },
]) {
  const invalidRegistryRoot = path.join(tmp, `invalid-constructor-registry-${label}`);
  const invalidRegistryPaths = writeProcessEvidenceSet("jsbradge", invalidRegistryRoot, 7150, 4000, {
    mutateRaw(raw, index) {
      if (index !== 0) return;
      if (registryProperty === undefined) delete raw.nativeContainerConstructors.registryProperty;
      else raw.nativeContainerConstructors.registryProperty = registryProperty;
    },
  });
  const invalidRegistryReport = createGodotJsCoreComparison({
    jsbradgeSamplePaths: invalidRegistryPaths,
    godotjsSamplePaths: godotjsProcessPaths,
  });
  assert.equal(invalidRegistryReport.coreComparisonNoSlowerObserved, false, `${label} registry must block the report`);
  assert.ok(
    invalidRegistryReport.blockers.some(item => item.includes("process-1") && item.includes("registryProperty")),
    `${label} registry must produce a process-scoped registryProperty blocker`,
  );
}

const mixedIdentityRoot = path.join(tmp, "mixed-normalized-constructor-identity");
const mixedIdentityPaths = writeProcessEvidenceSet("jsbradge", mixedIdentityRoot, 7200, 4000, {
  mutate(sample, index) {
    if (index === 1) sample.nativeContainerConstructors.names = [...sample.nativeContainerConstructors.names].reverse();
  },
});
const mixedIdentity = createGodotJsCoreComparison({
  jsbradgeSamplePaths: mixedIdentityPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(mixedIdentity.coreComparisonNoSlowerObserved, false);
assert.ok(mixedIdentity.blockers.some(item => item.includes("process-2") && item.includes("nativeContainerConstructors")));
validateGodotJsCoreComparison(aggregate);

const missingProcess = createGodotJsCoreComparison({
  jsbradgeSamplePaths: jsbradgeProcessPaths.slice(0, 2),
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(missingProcess.coreComparisonNoSlowerObserved, false);
assert.ok(missingProcess.blockers.includes("process-sample-count:jsbradge:2-of-5"));

const duplicateRoot = path.join(tmp, "duplicate");
const duplicateJsbradgePaths = writeProcessEvidenceSet("jsbradge", duplicateRoot, 8100, 4000, {
  processId(index) { return index === 1 ? 8100 : 8100 + index; },
  startedAt(index) { return index === 1 ? "2026-07-17T00:00:00.000Z" : `2026-07-17T00:00:0${index}.000Z`; },
  finishedAt(index) { return index === 1 ? "2026-07-17T00:00:10.000Z" : `2026-07-17T00:00:1${index}.000Z`; },
});
const duplicateSha = createGodotJsCoreComparison({
  jsbradgeSamplePaths: duplicateJsbradgePaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(duplicateSha.coreComparisonNoSlowerObserved, false);
assert.ok(duplicateSha.blockers.some(item => item.startsWith("duplicate-artifact-sha:jsbradge:sample:")));

const invalidProvenanceRoot = path.join(tmp, "invalid-provenance");
const invalidProvenancePaths = writeProcessEvidenceSet("jsbradge", invalidProvenanceRoot, 9100, 4000);
fs.appendFileSync(path.join(invalidProvenanceRoot, "jsbradge", "benchmark-source.js"), "// tampered\n", "utf8");
const invalidProvenance = createGodotJsCoreComparison({
  jsbradgeSamplePaths: invalidProvenancePaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(invalidProvenance.coreComparisonNoSlowerObserved, false);
assert.ok(invalidProvenance.blockers.some(item => item.startsWith("unverified-provenance:jsbradge:process-")));

const inconsistentRuntimeRoot = path.join(tmp, "inconsistent-runtime-artifact");
const inconsistentRuntimePaths = writeProcessEvidenceSet("jsbradge", inconsistentRuntimeRoot, 9150, 4000, {
  runtimeArtifactContent(index) {
    return index === 1 ? "jsbradge-runtime-different" : "jsbradge-runtime";
  },
});
const inconsistentRuntime = createGodotJsCoreComparison({
  jsbradgeSamplePaths: inconsistentRuntimePaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(inconsistentRuntime.coreComparisonNoSlowerObserved, false);
assert.ok(
  inconsistentRuntime.blockers.includes("inconsistent-artifact-sha:jsbradge:runtimeArtifact"),
  "Different staged JsBradge DLL hashes must be a process-set blocker.",
);

const missingRuntimeProvenanceRoot = path.join(tmp, "missing-runtime-provenance");
const missingRuntimeProvenancePaths = writeProcessEvidenceSet("jsbradge", missingRuntimeProvenanceRoot, 9200, 4000);
const missingRuntimeProvenancePath = `${missingRuntimeProvenancePaths[0]}.provenance.json`;
const missingRuntimeProvenance = JSON.parse(fs.readFileSync(missingRuntimeProvenancePath, "utf8"));
delete missingRuntimeProvenance.runtimeArtifact;
fs.writeFileSync(missingRuntimeProvenancePath, `${JSON.stringify(missingRuntimeProvenance, null, 2)}\n`, "utf8");
const missingRuntimeProvenanceReport = createGodotJsCoreComparison({
  jsbradgeSamplePaths: missingRuntimeProvenancePaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.ok(missingRuntimeProvenanceReport.blockers.includes("unverified-provenance:jsbradge:process-1"));

const missingWorktreeRoot = path.join(tmp, "missing-worktree-provenance");
const missingWorktreePaths = writeProcessEvidenceSet("jsbradge", missingWorktreeRoot, 9250, 4000);
const missingWorktreeProvenancePath = `${missingWorktreePaths[0]}.provenance.json`;
const missingWorktreeProvenance = JSON.parse(fs.readFileSync(missingWorktreeProvenancePath, "utf8"));
delete missingWorktreeProvenance.worktree;
fs.writeFileSync(missingWorktreeProvenancePath, `${JSON.stringify(missingWorktreeProvenance, null, 2)}\n`, "utf8");
const missingWorktreeReport = createGodotJsCoreComparison({
  jsbradgeSamplePaths: missingWorktreePaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.ok(missingWorktreeReport.blockers.includes("unverified-provenance:jsbradge:process-1"));

const missingRoundsRoot = path.join(tmp, "missing-rounds");
const missingRoundPaths = writeProcessEvidenceSet("jsbradge", missingRoundsRoot, 10100, 4000, {
  mutate(sample, index) {
    if (index === 1) delete sample.scenarios[0].samplesNs;
  },
});
const missingRounds = createGodotJsCoreComparison({
  jsbradgeSamplePaths: missingRoundPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(missingRounds.coreComparisonNoSlowerObserved, false);
assert.ok(missingRounds.blockers.some(item => item.startsWith("invalid-sample:jsbradge:process-2:")));

const slowRoundRoot = path.join(tmp, "slow-round");
const slowRoundPaths = writeProcessEvidenceSet("jsbradge", slowRoundRoot, 11100, 4000, {
  mutate(sample, index) {
    if (index === 0) setScenarioSamples(sample, "array_create_push_get_mutate", [6000, ...Array(19).fill(4000)]);
  },
});
const slowRoundGodotPaths = writeProcessEvidenceSet("godotjs", slowRoundRoot, 11200, 5000);
const slowRound = createGodotJsCoreComparison({
  jsbradgeSamplePaths: slowRoundPaths,
  godotjsSamplePaths: slowRoundGodotPaths,
  processLineage: verifiedProcessLineage(slowRoundPaths, slowRoundGodotPaths),
});
assert.equal(slowRound.coreComparisonNoSlowerObserved, true);
assert.equal(slowRound.blockers.some(item => /round-\d+/.test(item)), false);

const slowProcessRoot = path.join(tmp, "slow-process");
const slowProcessPaths = writeProcessEvidenceSet("jsbradge", slowProcessRoot, 12100, 4000, {
  mutate(sample, index) {
    if (index === 2) setScenarioSamples(sample, "dictionary_create_set_get_mutate", Array(20).fill(5100));
  },
});
const slowProcess = createGodotJsCoreComparison({
  jsbradgeSamplePaths: slowProcessPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(slowProcess.coreComparisonNoSlowerObserved, false);
assert.ok(slowProcess.blockers.includes("slower-than-godotjs:dictionary_create_set_get_mutate:process-3:average"));

const roundedRawJsBradge = formalInlineSamples(jsbradgeFast, 12500, 5);
const roundedRawGodotJs = formalInlineSamples(godotjsSlow, 12600, 5);
setScenarioTiming(roundedRawJsBradge[0], "method_call", 5000.002);
setScenarioTiming(roundedRawGodotJs[0], "method_call", 5000);
const roundedRawReport = createGodotJsCoreComparison({
  jsbradgeSamples: roundedRawJsBradge,
  godotjsSamples: roundedRawGodotJs,
});
const roundedRawScenario = roundedRawReport.scenarios.find(item => item.name === "method_call");
assert.equal(roundedRawScenario.processes[0].averageRatio, 1);
assert.equal(roundedRawScenario.processes[0].averageRatioRaw > 1, true);
assert.ok(roundedRawReport.blockers.includes("slower-than-godotjs:method_call:process-1:average"));

const variantCellRoot = path.join(tmp, "variant-cell");
const variantCellPaths = writeProcessEvidenceSet("jsbradge", variantCellRoot, 13100, 4000, {
  mutate(sample, index) {
    if (index === 1) sample.runtimeMetrics.nativeCellCreateCount = 1;
  },
});
const variantCellCreated = createGodotJsCoreComparison({
  jsbradgeSamplePaths: variantCellPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(variantCellCreated.coreComparisonNoSlowerObserved, false);
assert.ok(variantCellCreated.blockers.includes("jsbradge-variant-cell-create-count-nonzero:process-2:1"));

const missingIdentityRoot = path.join(tmp, "missing-constructor-identity");
const missingIdentityPaths = writeProcessEvidenceSet("jsbradge", missingIdentityRoot, 14100, 4000, {
  mutate(sample, index) {
    if (index === 1) delete sample.nativeContainerConstructors;
  },
});
const missingIdentityByProcess = createGodotJsCoreComparison({
  jsbradgeSamplePaths: missingIdentityPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(missingIdentityByProcess.coreComparisonNoSlowerObserved, false);
assert.ok(missingIdentityByProcess.blockers.includes("missing-native-container-constructor-identity:process-2"));

const invalidIdentityRoot = path.join(tmp, "invalid-constructor-identity");
const invalidIdentityPaths = writeProcessEvidenceSet("jsbradge", invalidIdentityRoot, 15100, 4000, {
  mutate(sample, index) {
    if (index === 0) {
      sample.nativeContainerConstructors.identityByName.PackedColorArray = false;
      sample.nativeContainerConstructors.allRawFactoryIdentity = false;
    }
  },
});
const invalidIdentityByProcess = createGodotJsCoreComparison({
  jsbradgeSamplePaths: invalidIdentityPaths,
  godotjsSamplePaths: godotjsProcessPaths,
});
assert.equal(invalidIdentityByProcess.coreComparisonNoSlowerObserved, false);
assert.ok(
  invalidIdentityByProcess.blockers.some(item =>
    item.startsWith("invalid-sample:jsbradge:process-1:") &&
    item.includes("nativeContainerConstructors normalized sample does not match provenance raw sample") &&
    item.includes("PackedColorArray")),
  "A normalized/raw constructor identity mismatch must fail closed with process and constructor detail.",
);
assert.ok(
  invalidIdentityByProcess.blockers.includes("missing-native-container-constructor-identity:process-1"),
  "A provenance-rejected sample must not contribute trusted constructor identity evidence.",
);

for (const { label, kind, hookName, expectedStage, mutate } of [
  {
    label: "sample in-place mutation while fd is open",
    kind: "sample",
    hookName: "afterOpen",
    expectedStage: "fd-after-read",
    mutate(context) {
      const before = fs.statSync(context.filePath, { bigint: true });
      fs.appendFileSync(context.filePath, " ", "utf8");
      fs.utimesSync(context.filePath, new Date(), new Date(Date.now() + 2000));
      const after = fs.statSync(context.filePath, { bigint: true });
      assert.notEqual(after.size, before.size, "in-place hook must really change file size");
    },
  },
  {
    label: "sample replacement after close before final path check",
    kind: "sample",
    hookName: "afterCloseBeforeFinalPathCheck",
    expectedStage: "final-path-identity",
    mutate(context) {
      replaceFileAtomically(context.filePath, "sample-replacement-with-different-identity\n");
      assert.equal(fs.readFileSync(context.filePath, "utf8"), "sample-replacement-with-different-identity\n");
    },
  },
  {
    label: "raw replacement after atomic capture",
    kind: "rawSample",
    hookName: "afterCapture",
    expectedStage: "final-path-identity",
    mutate(context) {
      replaceFileAtomically(context.filePath, "raw-replacement-with-different-identity\n");
      assert.equal(fs.readFileSync(context.filePath, "utf8"), "raw-replacement-with-different-identity\n");
    },
  },
  {
    label: "sidecar replacement after sidecar capture",
    kind: "provenance",
    hookName: "afterProvenanceCapture",
    expectedStage: "final-path-identity",
    mutate(context) {
      replaceFileAtomically(context.filePath, "provenance-replacement-with-different-identity\n");
      assert.equal(fs.readFileSync(context.filePath, "utf8"), "provenance-replacement-with-different-identity\n");
    },
  },
]) {
  const raceRoot = path.join(tmp, `atomic-capture-${kind}-${hookName}`);
  const [samplePath] = writeProcessEvidenceSet("godotjs", raceRoot, 19000, 5000, { count: 1 });
  let replaced = false;
  assert.throws(
    () => validateBenchmarkProvenanceArtifactWithHooks(samplePath, "godotjs", 1, {
      [hookName](context) {
        if (replaced || context.kind !== kind) return;
        mutate(context);
        replaced = true;
      },
    }),
    error => error?.code === "BENCHMARK_ATOMIC_CAPTURE_IDENTITY_MISMATCH" && error?.stage === expectedStage,
    `${label} must fail closed`,
  );
  assert.equal(replaced, true, `${label} hook must execute against a real artifact`);
}

console.log("Windows V8 benchmark core regression passed.");

function stableProcessLineage(
  jsbradgeSamples = formalInlineSamples(jsbradgeFast, 30100, 5),
  godotjsSamples = formalInlineSamples(godotjsSlow, 31100, 5),
  jsbradgePaths = null,
  godotjsPaths = null,
) {
  const slots = Array.from({ length: 5 }, (_unused, index) => {
    const processIndex = index + 1;
    const launchOrder = index % 2 === 0 ? ["godotjs", "jsbradge"] : ["jsbradge", "godotjs"];
    const processEntry = (engine, sample, samplePaths) => {
      const outputPath = samplePaths
        ? path.resolve(samplePaths[index])
        : path.join(os.tmpdir(), "synthetic-benchmark-lineage", `slot-${processIndex}`, engine, "sample.json");
      const artifacts = deriveBenchmarkArtifactPaths(outputPath);
      const provenance = samplePaths
        ? validateBenchmarkProvenanceArtifact(outputPath, engine, processIndex)
        : null;
      return {
        engine,
        processIndex,
        ...artifacts,
        processId: sample.processId,
        sampleIdentity: createBenchmarkSampleIdentity(sample),
        provenanceVerification: provenance
          ? {
              verified: true,
              provenancePath: provenance.provenancePath,
              provenanceFile: structuredClone(provenance.provenanceFile),
            }
          : { verified: false, error: "synthetic lineage has no disk provenance" },
        provenanceEvidence: provenance ? structuredClone(provenance.details) : null,
      };
    };
    return {
      processIndex,
      launchOrder,
      godotjs: processEntry("godotjs", godotjsSamples[index], godotjsPaths),
      jsbradge: processEntry("jsbradge", jsbradgeSamples[index], jsbradgePaths),
    };
  });
  const firstOutputPath = godotjsPaths?.[0] || slots[0].godotjs.outputPath;
  const runRoot = path.resolve(path.dirname(firstOutputPath), "..", "..");
  return { schemaVersion: 1, runRoot, slots };
}

function verifiedProcessLineage(jsbradgePaths, godotjsPaths) {
  const jsbradgeSamples = jsbradgePaths.map(samplePath => JSON.parse(fs.readFileSync(samplePath, "utf8")));
  const godotjsSamples = godotjsPaths.map(samplePath => JSON.parse(fs.readFileSync(samplePath, "utf8")));
  return stableProcessLineage(jsbradgeSamples, godotjsSamples, jsbradgePaths, godotjsPaths);
}

function setScenarioTiming(sample, name, avgNs) {
  const target = sample.scenarios.find(item => item.name === name);
  target.avgNs = avgNs;
  target.p50Ns = avgNs;
  target.p95Ns = avgNs;
  target.maxNs = avgNs;
  target.samplesNs = Array(20).fill(avgNs);
}

function formalInlineSamples(base, processIdBase, count) {
  return Array.from({ length: count }, (_unused, index) => ({
    ...structuredClone(base),
    processId: processIdBase + index,
  }));
}

function scenario(name, avgNs) {
  const iterations = name.includes("10k") ? 100000 : 20000;
  return {
    name,
    iterations,
    avgNs,
    p50Ns: avgNs,
    p95Ns: avgNs,
    sampleRounds: 20,
    samplesNs: Array(20).fill(avgNs),
    maxNs: avgNs,
    allocBytesPerOp: null,
    peakMemoryBytes: null,
    ...observableScenarioEvidence(name, iterations),
  };
}

function observableSink(scenarioCount) {
  return {
    type: "int32",
    algorithm: "imul-xor-signed-safe-integer-v2",
    value: 123456789,
    foldCount: scenarioCount * 40,
  };
}

function observableScenarioEvidence(name, iterations) {
  if (name === "method_call") {
    return { observableResult: iterations, methodChildCount: 1 };
  }
  if (name === "property_get_set") {
    return { observableResult: Math.floor(iterations / 2) * 3, finalProcessMode: 3 };
  }
  if (name === "signal_callback") {
    return {
      observableResult: iterations,
      signalCallbackInvocationCount: iterations,
      nativeSignalConnectionCount: 1,
      signalConnectedQueryCount: 40,
      signalConnectAttemptCount: 1,
      nativeSignalConnectionCreateCount: 1,
    };
  }
  return { observableResult: iterations };
}

function runtimeMetrics() {
  return {
    reliable: true,
    source: "JsBradgeRuntime.get_runtime_health/get_variant_cell_store_report",
    wrapperAllocationCount: 11101,
    nativeCellCreateCount: 0,
    releaseQueueDrainCount: 40,
    ...DIRECT_RECORD_RUNTIME_METRICS,
    ...ENGINE_TYPED_HOST_RUNTIME_METRICS,
  };
}

function runGit(cwd, args, extraEnv = {}) {
  const result = childProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...extraEnv },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

function createCleanWorktreeFixture(prefix) {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  runGit(fixtureRoot, ["init", "--quiet"]);
  runGit(fixtureRoot, ["config", "user.email", "jsbradge-test@example.invalid"]);
  runGit(fixtureRoot, ["config", "user.name", "JsBradge Test"]);
  fs.writeFileSync(path.join(fixtureRoot, "tracked.txt"), "tracked-clean\n", "utf8");
  runGit(fixtureRoot, ["add", "tracked.txt"]);
  runGit(fixtureRoot, ["commit", "--quiet", "-m", "fixture"]);
  return fixtureRoot;
}

function createBenchmarkRunFixture(prefix) {
  const worktreeRoot = createCleanWorktreeFixture(prefix);
  fs.writeFileSync(
    path.join(worktreeRoot, ".gitignore"),
    "generated-project-root/\noutput/\n",
    "utf8",
  );
  runGit(worktreeRoot, ["add", ".gitignore"]);
  runGit(worktreeRoot, ["commit", "--quiet", "-m", "ignore generated benchmark inputs"]);
  const executablePath = path.join(worktreeRoot, "tools", "godot.exe");
  const projectSourceRoot = path.join(worktreeRoot, "generated-project-root");
  const projectDir = path.join(projectSourceRoot, "godot-project");
  const addonRoot = path.join(projectDir, "addons", "jsbradge_runtime");
  const descriptorPath = path.join(addonRoot, "jsbradge_runtime.gdextension");
  const runtimeArtifactPath = path.join(addonRoot, "bin", "windows", "debug", "jsbradge_runtime.dll");
  const sourcePath = path.join(projectSourceRoot, "sample-game", "entry.js");
  const scenePath = path.join(projectDir, "main.tscn");
  const validationPath = path.join(projectDir, "tests", "validation.gd");
  const extensionListPath = path.join(projectDir, ".godot", "extension_list.cfg");
  const dynamicGodotCachePath = path.join(projectDir, ".godot", "editor", "filesystem_cache8");
  const runnerPath = path.join(worktreeRoot, "tools", "jsbradge-runner.cjs");
  const outputDir = path.join(worktreeRoot, "output");
  const samplePath = path.join(outputDir, "sample.json");
  for (const directory of [
    path.dirname(executablePath),
    projectDir,
    path.dirname(descriptorPath),
    path.dirname(runtimeArtifactPath),
    path.dirname(sourcePath),
    path.dirname(validationPath),
    path.dirname(extensionListPath),
    path.dirname(dynamicGodotCachePath),
    outputDir,
  ]) {
    fs.mkdirSync(directory, { recursive: true });
  }
  fs.writeFileSync(executablePath, "fake-godot-executable", "utf8");
  fs.writeFileSync(path.join(projectDir, "project.godot"), "config_version=5\n", "utf8");
  fs.writeFileSync(
    descriptorPath,
    descriptorSource("res://addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll"),
    "utf8",
  );
  fs.writeFileSync(runtimeArtifactPath, "runtime-original", "utf8");
  const evidenceExtension = stageSyntheticBenchmarkEvidenceExtension(projectDir);
  fs.writeFileSync(sourcePath, "module.exports = {};\n", "utf8");
  fs.writeFileSync(scenePath, "[gd_scene format=3]\n", "utf8");
  fs.writeFileSync(validationPath, "extends SceneTree\n", "utf8");
  fs.writeFileSync(
    extensionListPath,
    [
      "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension",
      "res://addons/jsbradge_benchmark_evidence/jsbradge_benchmark_evidence.gdextension",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(dynamicGodotCachePath, "volatile-cache\n", "utf8");
  fs.writeFileSync(runnerPath, "module.exports = {};\n", "utf8");
  return benchmarkFixtureWithOutput({
    worktreeRoot,
    executablePath,
    projectSourceRoot,
    projectDir,
    addonRoot,
    descriptorPath,
    runtimeArtifactPath,
    sourcePath,
    scenePath,
    validationPath,
    extensionListPath,
    dynamicGodotCachePath,
    evidenceExtension,
    runnerPath,
    outputDir,
  }, "sample.json");
}

function benchmarkFixtureWithOutput(fixture, outputName) {
  const samplePath = path.join(fixture.outputDir, outputName);
  const rawSamplePath = `${samplePath}.raw.json`;
  const logPath = `${samplePath}.log`;
  const provenancePath = `${samplePath}.provenance.json`;
  const command = {
    command: fixture.executablePath,
    args: ["--headless", "--path", fixture.projectDir, "--script", "res://validation.gd"],
  };
  return {
    ...fixture,
    samplePath,
    rawSamplePath,
    logPath,
    provenancePath,
    captureOptions: {
      engine: "jsbradge",
      command,
      projectDir: fixture.projectDir,
      projectSourceRoot: fixture.projectSourceRoot,
      sourcePath: fixture.sourcePath,
      runnerPath: fixture.runnerPath,
      outputPath: samplePath,
      rawSamplePath,
      logPath,
      provenancePath,
      worktreeRoot: fixture.worktreeRoot,
      runtimeLibraryKey: "windows.debug.x86_64",
    },
  };
}

function descriptorSource(runtimePath) {
  return [
    "[configuration]",
    'entry_symbol = "jsbradge_runtime_library_init"',
    "",
    "[libraries]",
    `windows.debug.x86_64 = "${runtimePath}"`,
    "",
  ].join("\n");
}

function stageSyntheticBenchmarkEvidenceExtension(projectDir) {
  const addonRoot = path.join(projectDir, "addons", "jsbradge_benchmark_evidence");
  const descriptorPath = path.join(addonRoot, "jsbradge_benchmark_evidence.gdextension");
  const libraryPath = path.join(
    addonRoot,
    "bin",
    "windows",
    "release",
    "jsbradge_benchmark_evidence.dll",
  );
  fs.mkdirSync(path.dirname(libraryPath), { recursive: true });
  fs.writeFileSync(
    descriptorPath,
    [
      "[configuration]",
      'entry_symbol = "jsbradge_benchmark_evidence_library_init"',
      "",
      "[libraries]",
      'windows.release.x86_64 = "res://addons/jsbradge_benchmark_evidence/bin/windows/release/jsbradge_benchmark_evidence.dll"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(libraryPath, "synthetic-benchmark-evidence-extension", "utf8");
  return { descriptorPath, libraryPath };
}

function writeBenchmarkOutputArtifacts(fixture, processId) {
  const processScheduling = createSyntheticBenchmarkScheduling(
    processId,
    "2026-07-24T00:00:00.000Z",
    "2026-07-24T00:00:01.000Z",
  );
  fs.writeFileSync(
    fixture.samplePath,
    `${JSON.stringify({ engine: "jsbradge", processId, processScheduling }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    fixture.rawSamplePath,
    `${JSON.stringify({ engine: "jsbradge", processId, processScheduling }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(fixture.logPath, `processId=${processId}\n`, "utf8");
}

function provenanceOptionsForFixture(fixture, runBoundary, processId) {
  return {
    engine: "jsbradge",
    samplePath: fixture.samplePath,
    rawSamplePath: fixture.rawSamplePath,
    logPath: fixture.logPath,
    provenancePath: fixture.provenancePath,
    sourcePath: fixture.sourcePath,
    executablePath: fixture.executablePath,
    runnerPath: fixture.runnerPath,
    runtimeArtifactPath: fixture.runtimeArtifactPath,
    processId,
    processIndex: 1,
    command: [fixture.executablePath, ...fixture.captureOptions.command.args],
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt: "2026-07-24T00:00:01.000Z",
    exitCode: 0,
    runBoundary,
    scheduling: createSyntheticSchedulingEvidence(
      processId,
      "2026-07-24T00:00:00.000Z",
      "2026-07-24T00:00:01.000Z",
      {
        rawSamplePath: fixture.rawSamplePath,
        executableRealPath: runBoundary.pre.command.executableRealPath,
        executableSha256: runBoundary.pre.executable.sha256,
      },
    ),
  };
}

function createSyntheticSchedulingEvidence(
  processId,
  startedAt = "2026-07-24T00:00:00.000Z",
  finishedAt = "2026-07-24T00:00:01.000Z",
  options = {},
) {
  assert.ok(options.rawSamplePath, "Synthetic scheduling raw sample path missing");
  assert.ok(options.executableRealPath, "Synthetic scheduling executable real path missing");
  assert.match(options.executableSha256, /^[0-9a-f]{64}$/u, "Synthetic scheduling executable SHA-256 missing");
  const rawStat = fs.statSync(options.rawSamplePath, { bigint: true });
  const rawSha256 = sha256File(options.rawSamplePath);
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
        imagePath: options.executableRealPath,
        imageSha256: options.executableSha256,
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
        challengeSha256: sha256Text(`${processId}:${rawSha256}`),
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
    benchmarkProcess: {
      pre: observed(processId, startedAt),
      post: observed(processId, finishedAt),
    },
  };
}

function createSyntheticBenchmarkScheduling(processId, startedAt, finishedAt) {
  const supervisorProcessId = processId + 1000000;
  const observed = (observedAt) => ({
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

function sha256Text(value) {
  return crypto.createHash("sha256").update(Buffer.from(value, "utf8")).digest("hex");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeProcessEvidenceSet(engine, parent, processIdBase, sampleNs, options = {}) {
  const engineDir = path.join(parent, engine);
  fs.mkdirSync(engineDir, { recursive: true });
  runGit(engineDir, ["init", "--quiet"]);
  runGit(engineDir, ["config", "user.email", "jsbradge-test@example.invalid"]);
  runGit(engineDir, ["config", "user.name", "JsBradge Test"]);
  fs.writeFileSync(path.join(engineDir, "tracked.txt"), "benchmark-tracked\n", "utf8");
  fs.writeFileSync(path.join(engineDir, ".gitignore"), "process-*/\n", "utf8");
  runGit(engineDir, ["add", "tracked.txt", ".gitignore"]);
  runGit(engineDir, ["commit", "--quiet", "-m", "fixture"], {
    GIT_AUTHOR_DATE: "2026-07-17T00:00:00.000Z",
    GIT_COMMITTER_DATE: "2026-07-17T00:00:00.000Z",
  });
  const executablePath = path.join(engineDir, "benchmark.exe");
  fs.writeFileSync(executablePath, `${engine}-executable`, "utf8");
  const runnerPath = path.join(root, "tools", "windows-v8-benchmark-core", `${engine}-runner.cjs`);
  const outputPaths = [];
  const processCount = options.count === undefined ? PROCESS_SAMPLE_COUNT : options.count;
  for (let index = 0; index < processCount; index += 1) {
    const processId = options.processId ? options.processId(index) : processIdBase + index;
    const startedAt = options.startedAt
      ? options.startedAt(index)
      : `2026-07-17T00:00:0${index}.000Z`;
    const finishedAt = options.finishedAt
      ? options.finishedAt(index)
      : `2026-07-17T00:00:1${index}.000Z`;
    const processDir = path.join(parent, `slot-${index + 1}`, engine);
    fs.mkdirSync(processDir, { recursive: true });
    const samplePath = path.join(processDir, "sample.json");
    const rawSamplePath = `${samplePath}.raw.json`;
    const logPath = `${samplePath}.log`;
    const provenancePath = `${samplePath}.provenance.json`;
    const projectDir = path.join(processDir, "project");
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, "project.godot"), "config_version=5\n", "utf8");
    stageSyntheticBenchmarkEvidenceExtension(projectDir);
    const sourcePath = path.join(projectDir, "benchmark-source.js");
    fs.writeFileSync(sourcePath, `${engine}-source`, "utf8");
    const runtimeArtifactPath = engine === "jsbradge"
      ? path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "debug", "jsbradge_runtime.dll")
      : undefined;
    if (runtimeArtifactPath) {
      fs.mkdirSync(path.dirname(runtimeArtifactPath), { recursive: true });
      fs.writeFileSync(
        runtimeArtifactPath,
        options.runtimeArtifactContent ? options.runtimeArtifactContent(index) : "jsbradge-runtime",
        "utf8",
      );
      fs.writeFileSync(
        path.join(projectDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
        descriptorSource("res://addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll"),
        "utf8",
      );
    }
    const sample = {
      ...common,
      engine,
      processId,
      processScheduling: createSyntheticBenchmarkScheduling(processId, startedAt, finishedAt),
      ...(engine === "jsbradge" ? {
        nativeContainerConstructors: nativeContainerConstructorIdentity(),
        runtimeMetrics: runtimeMetrics(),
      } : {}),
      scenarios: CORE_SCENARIOS.map(name => scenario(name, sampleNs)),
    };
    if (options.mutate) options.mutate(sample, index);
    fs.writeFileSync(samplePath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
    const rawSample = {
      ...sample,
      ...(engine === "jsbradge" ? { nativeContainerConstructors: rawNativeContainerConstructorIdentity() } : {}),
      rawProcessIndex: index + 1,
    };
    if (options.mutateRaw) options.mutateRaw(rawSample, index);
    fs.writeFileSync(rawSamplePath, `${JSON.stringify(rawSample, null, 2)}\n`, "utf8");
    fs.writeFileSync(logPath, `${engine}:process-${index + 1}:pid-${processId}\n`, "utf8");
    const captureOptions = {
      engine,
      command: {
        command: executablePath,
        args: ["--path", projectDir, `--process=${index + 1}`],
      },
      projectDir,
      projectSourceRoot: projectDir,
      sourcePath,
      runnerPath,
      runnerTrustedRoot: root,
      outputPath: samplePath,
      rawSamplePath,
      logPath,
      provenancePath,
      worktreeRoot: engineDir,
      ...(engine === "jsbradge" ? { runtimeLibraryKey: "windows.debug.x86_64" } : {}),
    };
    const runBoundary = captureBenchmarkRunBoundaryWithHook(captureOptions, () => {});
    const scheduling = createSyntheticSchedulingEvidence(processId, startedAt, finishedAt, {
      rawSamplePath,
      executableRealPath: runBoundary.pre.command.executableRealPath,
      executableSha256: runBoundary.pre.executable.sha256,
    });
    writeBenchmarkProvenance({
      engine,
      processId,
      processIndex: index + 1,
      samplePath,
      rawSamplePath,
      logPath,
      executablePath,
      runtimeArtifactPath,
      runnerPath,
      sourcePath,
      command: [executablePath, ...captureOptions.command.args],
      startedAt,
      finishedAt,
      exitCode: 0,
      runBoundary,
      scheduling,
    });
    outputPaths.push(samplePath);
  }
  return outputPaths;
}

function replaceFileAtomically(filePath, contents) {
  const replacementPath = `${filePath}.replacement-${crypto.randomBytes(4).toString("hex")}`;
  fs.writeFileSync(replacementPath, contents, "utf8");
  fs.renameSync(replacementPath, filePath);
}

function rewriteProcessProvenance(engine, parent, outputPaths, processIdBase) {
  const engineDir = path.join(parent, engine);
  const executablePath = path.join(engineDir, "benchmark.exe");
  const runnerPath = path.join(root, "tools", "windows-v8-benchmark-core", `${engine}-runner.cjs`);
  for (let index = 0; index < outputPaths.length; index += 1) {
    const samplePath = outputPaths[index];
    const processId = processIdBase + index;
    const processDir = path.dirname(samplePath);
    const rawSamplePath = `${samplePath}.raw.json`;
    const logPath = `${samplePath}.log`;
    const provenancePath = `${samplePath}.provenance.json`;
    const projectDir = path.join(processDir, "project");
    const sourcePath = path.join(projectDir, "benchmark-source.js");
    const runtimeArtifactPath = engine === "jsbradge"
      ? path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "debug", "jsbradge_runtime.dll")
      : undefined;
    fs.rmSync(provenancePath, { force: true });
    const captureOptions = {
      engine,
      command: {
        command: executablePath,
        args: ["--path", projectDir, `--process=${index + 1}`],
      },
      projectDir,
      projectSourceRoot: projectDir,
      sourcePath,
      runnerPath,
      runnerTrustedRoot: root,
      outputPath: samplePath,
      rawSamplePath,
      logPath,
      provenancePath,
      worktreeRoot: engineDir,
      ...(engine === "jsbradge" ? { runtimeLibraryKey: "windows.debug.x86_64" } : {}),
    };
    const runBoundary = captureBenchmarkRunBoundaryWithHook(captureOptions, () => {});
    writeBenchmarkProvenance({
      engine,
      processId,
      processIndex: index + 1,
      samplePath,
      rawSamplePath,
      logPath,
      provenancePath,
      executablePath,
      runtimeArtifactPath,
      runnerPath,
      sourcePath,
      command: [executablePath, ...captureOptions.command.args],
      startedAt: `2026-07-17T00:00:0${index}.000Z`,
      finishedAt: `2026-07-17T00:00:1${index}.000Z`,
      exitCode: 0,
      runBoundary,
      scheduling: createSyntheticSchedulingEvidence(
        processId,
        `2026-07-17T00:00:0${index}.000Z`,
        `2026-07-17T00:00:1${index}.000Z`,
        {
          rawSamplePath,
          executableRealPath: runBoundary.pre.command.executableRealPath,
          executableSha256: runBoundary.pre.executable.sha256,
        },
      ),
    });
  }
}

function nativeContainerConstructorIdentity() {
  return {
    names: [...NATIVE_CONTAINER_CONSTRUCTOR_NAMES],
    identityByName: Object.fromEntries(NATIVE_CONTAINER_CONSTRUCTOR_NAMES.map(name => [name, true])),
    allRawFactoryIdentity: true,
  };
}

function rawNativeContainerConstructorIdentity() {
  return {
    registryProperty: "__jsbradgeNativeContainerFactoriesV2",
    constructors: Object.fromEntries(NATIVE_CONTAINER_CONSTRUCTOR_NAMES.map(name => [name, true])),
    allRawFactoryIdentity: true,
  };
}

function setScenarioSamples(sample, name, samplesNs) {
  const target = sample.scenarios.find(item => item.name === name);
  assert.ok(target, name);
  target.samplesNs = samplesNs;
  target.sampleRounds = samplesNs.length;
  target.avgNs = samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length;
  const sorted = samplesNs.slice().sort((left, right) => left - right);
  target.p50Ns = sorted[Math.floor((sorted.length - 1) * 0.5)];
  target.p95Ns = sorted[Math.floor((sorted.length - 1) * 0.95)];
  target.maxNs = sorted[sorted.length - 1];
}
