#!/usr/bin/env node
"use strict";

// Non-timing admission only. No orchestrator/process-sampling entry is invoked.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createBenchmarkRunPlan } = require("../windows-v8-benchmark-core/run-windows-benchmark.cjs");
const { runStartupPreflight } = require("./startup-preflight.cjs");
const {
  inspectCanonicalAdmission,
  parseArgs,
} = require("./run-common-host-mechanisms.cjs");

const root = path.resolve(__dirname, "../..");
function validateAdmission(options = {}) {
  const admission = inspectCanonicalAdmission(options);
  const report = {
    schema: "godottsx-windows-v8-canonical-admission-v1",
    generatedAt: new Date().toISOString(),
    bindingProfile: admission.bindingProfile,
    artifactsValid: admission.artifactsValid,
    preSamplingVersionQualified: admission.preSamplingVersionQualified,
    runtimeVersionsVerified: false,
    qualificationScope: "build-input-versions and isolated Godot startup; actual Runtime tags/workloads remain unverified here",
    blockers: [...admission.blockers],
    startupPreflightQualified: false,
    startupPreflight: null,
    buildVersions: admission.buildVersions,
    selectedRuntime: { path: admission.runtime.realPath, sha256: admission.runtime.sha256,
      provenanceSha256: admission.runtime.provenanceSha256,
      sourceFingerprint: admission.runtime.provenance.sourceFingerprint,
      inputFingerprint: admission.runtime.provenance.inputFingerprint },
    commonHost: admission.commonHost,
    timingStarted: false,
    formalProcessCount: { godotjs: 0, godottsx: 0 },
    rawSampleCount: 0,
    performanceConclusionAvailable: false,
  };
  if (admission.preSamplingVersionQualified) {
    try {
      report.startupPreflight = runStartupPreflight({ godotBin: admission.commonHost.realPath,
        expectedHostSha256: admission.commonHost.sha256, bindingProfile: admission.bindingProfile,
        runtimeSha256: admission.runtime.sha256,
        plan: createBenchmarkRunPlan({ outputRoot: path.join(root, ".generated-checks/windows-v8-canonical-commercial/startup-plans"),
          runId: "admission-" + Date.now() + "-" + process.pid + "-" + admission.bindingProfile }) });
      report.startupPreflightQualified = report.startupPreflight.qualified;
    } catch (error) {
      report.failureStage = "startup-preflight";
      report.startupPreflight = error.startupPreflight || null;
      report.error = { name: error.name, message: error.message, stack: error.stack };
      report.blockers.push("startup_preflight_failed");
    }
  }
  return report;
}
if (require.main === module) {
  let options;
  let report;
  try {
    options = parseArgs(process.argv.slice(2));
    assert.ok(Object.keys(options).every(key => ["bindingProfile", "typedHostMode"].includes(key)),
      "Admission accepts --binding-profile=compact|speed and --typed-host-mode=public-gdextension.");
    report = validateAdmission(options);
    process.exitCode = report.preSamplingVersionQualified && report.startupPreflightQualified ? 0 : 2;
  } catch (error) {
    report = { schema: "godottsx-windows-v8-canonical-admission-v1",
      generatedAt: new Date().toISOString(), bindingProfile: options ? (options.bindingProfile ?? "compact") : null,
      artifactsValid: false, preSamplingVersionQualified: false, runtimeVersionsVerified: false,
      startupPreflightQualified: false, startupPreflight: null,
      timingStarted: false, formalProcessCount: { godotjs: 0, godottsx: 0 }, rawSampleCount: 0,
      performanceConclusionAvailable: false,
      failureStage: error.canonicalStage || "arguments",
      error: { name: error.name, message: error.message, stack: error.stack },
      childCommand: error.childCommand || null, childExitCode: error.childExitCode ?? null,
      childStdout: error.childStdout || "", childStderr: error.childStderr || "" };
    process.exitCode = 1;
  }
  const outputRoot = path.join(root, ".generated-checks/windows-v8-canonical-commercial/admission");
  fs.mkdirSync(outputRoot, { recursive: true });
  const outputPath = path.join(outputRoot, Date.now() + "-" + process.pid + ".json");
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  console.log(JSON.stringify({ bindingProfile: report.bindingProfile,
    artifactsValid: report.artifactsValid, preSamplingVersionQualified: report.preSamplingVersionQualified,
    startupPreflightQualified: report.startupPreflightQualified, startupPreflight: report.startupPreflight,
    buildVersions: report.buildVersions, blockers: report.blockers,
    error: report.error?.message, timingStarted: false, outputPath }, null, 2));
}
module.exports = { validateAdmission };
