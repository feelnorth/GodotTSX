#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const reportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

const preStatus = git(["status", "--short"]);
assert.equal(preStatus, "", `commercial_final_current_state_requires_clean_worktree:\n${preStatus}`);

const generate = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
});
if (generate.stdout) process.stdout.write(generate.stdout);
if (generate.stderr) process.stderr.write(generate.stderr);
if (generate.error) throw generate.error;
assert.equal(generate.status, 0, generate.stderr || generate.stdout);

const head = git(["rev-parse", "HEAD"]);
const report = JSON.parse(fs.readFileSync(reportJsonPath, "utf8"));
assert.equal(report.git.commit, head, "commercial_final_current_state_report_commit_stale");
assert.equal(report.git.workingTreeClean, true, "commercial_final_current_state_report_must_be_clean");
assert.equal(report.conclusion.currentBaselineReadyForManualAcceptance, true);
assert.equal(report.conclusion.finalFullPlatformCommercialClosed === false, true);
assert.deepEqual(report.conclusion.finalBlockers, [
  "ios-device-validation-required",
  "macos-runner-validation-required",
  "v8-backend-implementation-required",
  "jsc-backend-implementation-required",
]);
assert.equal(report.computedFinalClosureReadiness.finalCommercialEvidenceReady, false);
assert.deepEqual(report.computedFinalClosureReadiness.blockingEvidence, [
  "native-runtime-backend-dependencies",
  "native-runtime-backend-implementation",
  "native-target-platform-evidence",
]);
assert.deepEqual(report.computedFinalClosureReadiness.claimConsistency, {
  finalClaimAllowed: false,
  evidenceReady: false,
  consistent: true,
  reason: "evidence-not-ready-final-claim-disabled",
});

const postStatus = git(["status", "--short"]);
assert.equal(postStatus, "", `commercial_final_current_state_must_not_modify_tracked_files:\n${postStatus}`);

console.log("Commercial final current state gate passed.");

function git(args) {
  const result = childProcess.spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
