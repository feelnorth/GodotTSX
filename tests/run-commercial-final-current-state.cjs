#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const blockerDiagnosticsGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-blocker-diagnostics.cjs");
const handoffGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-evidence-handoff.cjs");
const androidV8TargetRunnerGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-android-v8-target-evidence-runner.cjs");
const appleTargetRunnerGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-apple-target-evidence-runner.cjs");
const androidV8TransferGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-android-v8-target-evidence-transfer.cjs");
const appleTransferGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-apple-target-evidence-transfer.cjs");
const reportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");
const blockerDiagnosticsJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-blocker-diagnostics.json");
const handoffJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "final-evidence-handoff.json");
const androidV8TargetRunnerJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-runner.json");
const appleTargetRunnerJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-runner.json");
const androidV8TransferManifestPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "android-v8-target-evidence-transfer", "android-v8-target-evidence-transfer-manifest.json");
const appleTransferManifestPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "apple-target-evidence-transfer", "apple-target-evidence-transfer-manifest.json");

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
const nativeV8TargetEvidenceClosed = report.nativeV8TargetEvidenceReport?.finalV8TargetEvidenceClosed === true;
const minigameTypedAbiPerformanceReportClosed =
  report.computedFinalClosureReadiness?.gates?.minigameTypedAbiPerformanceReport?.closed === true;
const expectedFinalEvidenceBlockers = [
  ...(minigameTypedAbiPerformanceReportClosed ? [] : ["minigame-typed-abi-performance-report"]),
  ...(nativeV8TargetEvidenceClosed ? [] : ["native-v8-target-evidence"]),
];
const expectedFinalBlockers = [...expectedFinalEvidenceBlockers];
const expectedCurrentScopeFinalClosed = expectedFinalBlockers.length === 0;
assert.equal(report.git.commit, head, "commercial_final_current_state_report_commit_stale");
assert.equal(report.git.workingTreeClean, true, "commercial_final_current_state_report_must_be_clean");
assert.equal(report.conclusion.currentBaselineReadyForManualAcceptance, true);
assert.equal(report.conclusion.finalFullPlatformCommercialClosed, expectedCurrentScopeFinalClosed);
assert.deepEqual(report.conclusion.finalBlockers, expectedFinalBlockers);
assert.deepEqual(report.conclusion.finalEvidenceBlockers, expectedFinalEvidenceBlockers);
assert.equal(report.computedFinalClosureReadiness.finalCommercialEvidenceReady, expectedFinalEvidenceBlockers.length === 0);
assert.deepEqual(report.computedFinalClosureReadiness.blockingEvidence, expectedFinalEvidenceBlockers);
assert.equal(report.computedFinalClosureReadiness.gates.nativeRuntimeBackendDependencies.closed, true);
assert.equal(report.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed, nativeV8TargetEvidenceClosed);
assert.deepEqual(report.computedFinalClosureReadiness.claimConsistency, {
  finalClaimAllowed: expectedCurrentScopeFinalClosed,
  evidenceReady: expectedFinalEvidenceBlockers.length === 0,
  consistent: true,
  reason: expectedCurrentScopeFinalClosed
    ? "evidence-ready-final-claim-enabled"
    : "evidence-not-ready-final-claim-disabled",
});

const generateBlockerDiagnostics = childProcess.spawnSync(process.execPath, [blockerDiagnosticsGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateBlockerDiagnostics.stdout) process.stdout.write(generateBlockerDiagnostics.stdout);
if (generateBlockerDiagnostics.stderr) process.stderr.write(generateBlockerDiagnostics.stderr);
if (generateBlockerDiagnostics.error) throw generateBlockerDiagnostics.error;
assert.equal(generateBlockerDiagnostics.status, 0, generateBlockerDiagnostics.stderr || generateBlockerDiagnostics.stdout);
const blockerDiagnostics = JSON.parse(fs.readFileSync(blockerDiagnosticsJsonPath, "utf8"));
assert.equal(blockerDiagnostics.git.commit, head, "commercial_final_blocker_diagnostics_commit_stale");
assert.equal(blockerDiagnostics.git.workingTreeClean, true, "commercial_final_blocker_diagnostics_must_be_clean");
assert.equal(blockerDiagnostics.canNotifyFinalAcceptance, expectedCurrentScopeFinalClosed);
assert.deepEqual(blockerDiagnostics.blockerIds, report.computedFinalClosureReadiness.blockingEvidence);

const generateHandoff = childProcess.spawnSync(process.execPath, [handoffGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateHandoff.stdout) process.stdout.write(generateHandoff.stdout);
if (generateHandoff.stderr) process.stderr.write(generateHandoff.stderr);
if (generateHandoff.error) throw generateHandoff.error;
assert.equal(generateHandoff.status, 0, generateHandoff.stderr || generateHandoff.stdout);
const handoff = JSON.parse(fs.readFileSync(handoffJsonPath, "utf8"));
assert.equal(handoff.git.commit, head, "commercial_final_evidence_handoff_commit_stale");
assert.equal(handoff.git.workingTreeClean, true, "commercial_final_evidence_handoff_must_be_clean");
assert.equal(handoff.canNotifyFinalAcceptance, expectedCurrentScopeFinalClosed);
assert.deepEqual(handoff.blockerIds, report.computedFinalClosureReadiness.blockingEvidence);

const generateAndroidV8TargetRunner = childProcess.spawnSync(process.execPath, [androidV8TargetRunnerGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateAndroidV8TargetRunner.stdout) process.stdout.write(generateAndroidV8TargetRunner.stdout);
if (generateAndroidV8TargetRunner.stderr) process.stderr.write(generateAndroidV8TargetRunner.stderr);
if (generateAndroidV8TargetRunner.error) throw generateAndroidV8TargetRunner.error;
assert.equal(generateAndroidV8TargetRunner.status, 0, generateAndroidV8TargetRunner.stderr || generateAndroidV8TargetRunner.stdout);
const androidV8TargetRunner = JSON.parse(fs.readFileSync(androidV8TargetRunnerJsonPath, "utf8"));
assert.equal(androidV8TargetRunner.sourceAudit.sourceCommit, head, "commercial_final_android_v8_target_runner_commit_stale");
assert.equal(androidV8TargetRunner.sourceAudit.reportMustMatchHead, true, "commercial_final_android_v8_target_runner_must_match_head");

const generateAppleTargetRunner = childProcess.spawnSync(process.execPath, [appleTargetRunnerGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateAppleTargetRunner.stdout) process.stdout.write(generateAppleTargetRunner.stdout);
if (generateAppleTargetRunner.stderr) process.stderr.write(generateAppleTargetRunner.stderr);
if (generateAppleTargetRunner.error) throw generateAppleTargetRunner.error;
assert.equal(generateAppleTargetRunner.status, 0, generateAppleTargetRunner.stderr || generateAppleTargetRunner.stdout);
const appleTargetRunner = JSON.parse(fs.readFileSync(appleTargetRunnerJsonPath, "utf8"));
assert.equal(appleTargetRunner.sourceAudit.sourceCommit, head, "commercial_final_apple_target_runner_commit_stale");
assert.equal(appleTargetRunner.sourceAudit.reportMustMatchHead, true, "commercial_final_apple_target_runner_must_match_head");

const generateAndroidV8Transfer = childProcess.spawnSync(process.execPath, [androidV8TransferGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateAndroidV8Transfer.stdout) process.stdout.write(generateAndroidV8Transfer.stdout);
if (generateAndroidV8Transfer.stderr) process.stderr.write(generateAndroidV8Transfer.stderr);
if (generateAndroidV8Transfer.error) throw generateAndroidV8Transfer.error;
assert.equal(generateAndroidV8Transfer.status, 0, generateAndroidV8Transfer.stderr || generateAndroidV8Transfer.stdout);
const androidV8Transfer = JSON.parse(fs.readFileSync(androidV8TransferManifestPath, "utf8"));
assert.equal(androidV8Transfer.sourceAudit.sourceCommit, head, "commercial_final_android_v8_transfer_commit_stale");
assert.equal(androidV8Transfer.sourceAudit.reportCommit, head, "commercial_final_android_v8_transfer_report_commit_stale");
assert.equal(androidV8Transfer.returnInstructions.sourceCommitMustMatch, head, "commercial_final_android_v8_transfer_return_commit_stale");

const generateAppleTransfer = childProcess.spawnSync(process.execPath, [appleTransferGenerator], {
  cwd: root,
  encoding: "utf8",
});
if (generateAppleTransfer.stdout) process.stdout.write(generateAppleTransfer.stdout);
if (generateAppleTransfer.stderr) process.stderr.write(generateAppleTransfer.stderr);
if (generateAppleTransfer.error) throw generateAppleTransfer.error;
assert.equal(generateAppleTransfer.status, 0, generateAppleTransfer.stderr || generateAppleTransfer.stdout);
const appleTransfer = JSON.parse(fs.readFileSync(appleTransferManifestPath, "utf8"));
assert.equal(appleTransfer.sourceAudit.sourceCommit, head, "commercial_final_apple_transfer_commit_stale");
assert.equal(appleTransfer.sourceAudit.reportCommit, head, "commercial_final_apple_transfer_report_commit_stale");
assert.equal(appleTransfer.returnInstructions.sourceCommitMustMatch, head, "commercial_final_apple_transfer_return_commit_stale");

const postStatus = git(["status", "--short"]);
assert.equal(postStatus, "", `commercial_final_current_state_must_not_modify_tracked_files:\n${postStatus}`);

console.log("最终商业当前状态门禁通过。");

function git(args) {
  const result = childProcess.spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
