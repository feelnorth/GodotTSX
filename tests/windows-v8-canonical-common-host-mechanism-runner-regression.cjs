#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  COMMON_HOST_BUILD_TYPE,
  COMMON_HOST_TARGET,
  TYPED_HOST_MODE,
  parseArgs,
  retainCanonicalEntryFailure,
} = require("../tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs"),
  "utf8",
);
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(TYPED_HOST_MODE, "engine-typed-host-required");
assert.equal(COMMON_HOST_TARGET, "template_release");
assert.equal(COMMON_HOST_BUILD_TYPE, "template-release-headless");
assert.deepEqual(parseArgs(["--run-id", "formal-once"]), { runId: "formal-once" });
assert.throws(() => parseArgs(["--batch-count", "2"]), /unknown_argument/u);
assert.throws(() => parseArgs(["--prior-input", "old.json"]), /unknown_argument/u);
assert.deepEqual(parseArgs(["--binding-profile=speed"]), { bindingProfile: "speed" });
assert.deepEqual(parseArgs(["--binding-profile=speed", "--direct-engine-calls"]), {
  bindingProfile: "speed",
  directEngineCalls: true,
});
assert.throws(() => parseArgs(["--binding-profile=invalid"]), /binding profile/u);
assert.throws(() => parseArgs(["--binding-profile="]), /binding profile/u);
assert.throws(() => parseArgs(["--binding-profile=speed", "--binding-profile=compact"]), /duplicate_argument/u);
assert.throws(() => parseArgs(["--runtime-dll"]), /missing_argument_value/u);
assert.equal(
  packageJson.scripts["benchmark:windows-v8-canonical-mechanisms"],
  "node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs",
);
assert.equal(
  packageJson.scripts["validate:windows-v8-canonical-admission"],
  "node tools/windows-v8-canonical-commercial/validate-admission.cjs",
);
for (const marker of [
  "godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe",
  "common-host.provenance.json",
  "jsbradge-windows-v8-canonical-independent-process-sampling-v1",
  "independentProcessPerSample",
  "perProcessProvenanceRequired",
  "engine-typed-host-required",
  "WORKLOAD_SCENARIO_NAMES",
  "runWindowsBenchmark",
  "const written = runWindowsBenchmark",
  "processIndex = sourceProcessIndex",
  "benchmark: written",
  "runGodotJsBenchmark",
  "runJsBradgeBenchmark",
  "validateBenchmarkProvenanceArtifact",
  "singleFormalProcessPerEngine",
  "rawTimingRequired",
  "canonical-mechanism-input.json",
  "canonical-mechanism-report.json",
  "lifetimeBackend: runtime.provenance.build.lifetimeBackend",
  "createWindowsV8BuildDescriptor",
  "testProbes: false",
  "retainCanonicalEntryFailure",
  "common-host-freshness",
  "retryPermittedForThisRun: false",
]) {
  assert.match(source, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.doesNotMatch(
  source,
  /stock-gdextension|godotjs462dual\.exe|batch-count|prior-input|priorInput|combineCanonicalInputs|mechanismSampleDistributionObservations|SAMPLE_P95_P50/u,
);
assert.equal((source.match(/runWindowsBenchmark\s*\(\s*\{/gu) || []).length, 1);

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-canonical-entry-failure-"));
try {
  const fixtureError = new Error("fixture_common_host_stale");
  fixtureError.canonicalStage = "common-host-freshness";
  fixtureError.childExitCode = 1;
  fixtureError.childStdout = "fixture stdout";
  fixtureError.childStderr = "fixture stderr";
  const manifestPath = retainCanonicalEntryFailure(fixtureError, {
    outputRoot: fixtureRoot,
    runId: "fixture-entry-failure",
  });
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.kind, "jsbradge-windows-v8-canonical-entry-failure-v1");
  assert.equal(manifest.failureStage, "common-host-freshness");
  assert.equal(manifest.timingStarted, false);
  assert.deepEqual(manifest.formalProcessCount, { godotjs: 0, jsbradge: 0 });
  assert.equal(manifest.rawSampleCount, 0);
  assert.equal(manifest.performanceConclusionAvailable, false);
  assert.equal(manifest.retryPermittedForThisRun, false);
  assert.equal(manifest.error.message, "fixture_common_host_stale");

  const reportError = Object.assign(new Error("fixture report rejected", {
    cause: Object.assign(new Error("fixture git allocation failed"), { code: "ENOMEM", stage: "worktree-git-capture" }),
  }), {
    code: "REPORT_ARTIFACT_REBUILD_MISMATCH", stage: "artifact-rebuild",
    reportFailureDiagnostics: { status: "partial", diagnosticOnly: true, formalAcceptanceRestored: false, files: [{ kind: "failure.json", path: "fixture diagnostic" }] },
  });
  const reportManifestPath = retainCanonicalEntryFailure(reportError, { outputRoot: fixtureRoot, runId: "fixture-report-failure" });
  const reportManifest = JSON.parse(fs.readFileSync(reportManifestPath, "utf8"));
  assert.equal(reportManifest.error.code, "REPORT_ARTIFACT_REBUILD_MISMATCH");
  assert.equal(reportManifest.error.stage, "artifact-rebuild");
  assert.equal(reportManifest.error.cause.code, "ENOMEM");
  assert.equal(reportManifest.error.cause.stage, "worktree-git-capture");
  assert.equal(reportManifest.reportFailureDiagnostics.status, "partial");
  assert.equal(reportManifest.reportFailureDiagnostics.formalAcceptanceRestored, false);
  assert.equal(reportManifest.timingStarted, null, "unknown counts must not become false or zero");
  assert.equal(reportManifest.formalProcessCount, null);
  assert.equal(reportManifest.rawSampleCount, null);
  assert.equal(reportManifest.performanceConclusionAvailable, false);
  assert.equal(reportManifest.retryPermittedForThisRun, false);
  const originalBytes = fs.readFileSync(reportManifestPath);
  retainCanonicalEntryFailure(new Error("do not replace original failure"), { outputRoot: fixtureRoot, runId: "fixture-report-failure" });
  assert.deepEqual(fs.readFileSync(reportManifestPath), originalBytes);
} finally {
  assert.equal(fixtureRoot.startsWith(path.resolve(os.tmpdir())), true);
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log("Windows V8 canonical 共同宿主机制族 runner 回归通过。");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
