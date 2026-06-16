#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const reporter = path.join(root, "tools", "commercial-final-acceptance-report", "generate-final-blocker-diagnostics.cjs");
const reportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-blocker-diagnostics.json");
const reportMarkdownPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-blocker-diagnostics.md");

assert.equal(
  packageJson.scripts["report:commercial-final-blockers"],
  "node tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs",
);
assert.equal(
  packageJson.scripts["test:commercial-final-blocker-diagnostics"],
  "node tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs && node tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs --check && node tests/commercial-final-blocker-diagnostics-regression.cjs",
);
assert.ok(fs.existsSync(reporter), "commercial final blocker diagnostics reporter must exist.");
const reporterSource = fs.readFileSync(reporter, "utf8");
assert.match(reporterSource, /最终商业阻断诊断已是最新/);
assert.match(reporterSource, /已生成最终商业阻断诊断/);
assert.match(reporterSource, /缺少最终商业阻断诊断/);
assert.match(reporterSource, /最终商业阻断诊断不是最新/);
assert.match(reporterSource, /最终商业验收报告生成失败/);
assert.doesNotMatch(reporterSource, /Commercial final blocker diagnostics/i);
assert.doesNotMatch(reporterSource, /Commercial final acceptance report generation failed/i);

const result = childProcess.spawnSync(process.execPath, [reporter], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, result.stderr || result.stdout);
assert.ok(fs.existsSync(reportJsonPath), "blocker diagnostics JSON must be generated.");
assert.ok(fs.existsSync(reportMarkdownPath), "blocker diagnostics Markdown must be generated.");

const report = readJsonFrom(reportJsonPath);
const markdown = fs.readFileSync(reportMarkdownPath, "utf8");
const reportText = `${JSON.stringify(report)}\n${markdown}`;
const finalAcceptanceReport = readJson(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");
assert.doesNotMatch(reportText, createVisibleMojibakePattern(), "阻断诊断必须保持可读中文，不能包含可见乱码。");
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs");
assert.equal(report.finalFullPlatformCommercialClosed, true);
assert.equal(report.finalCommercialEvidenceReady, true);
assert.equal(report.canNotifyFinalAcceptance, true);
assert.deepEqual(report.blockerIds, []);
assert.deepEqual(report.blockers, []);
assert.deepEqual(report.currentBaselineClosedPlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);

const readiness = finalAcceptanceReport.computedFinalClosureReadiness;
assert.equal(readiness.finalCommercialEvidenceReady, true);
assert.deepEqual(readiness.blockingEvidence, []);
assert.equal(readiness.claimConsistency.finalClaimAllowed, true);
assert.equal(readiness.claimConsistency.consistent, true);
assert.equal(readiness.gates.nativeV8TargetEvidence.closed, true);
assert.equal(readiness.gates.nativeJscTargetEvidence.closed, false);
assert.equal(readiness.gates.nativeJscTargetEvidence.requiredForCurrentFinal, false);
assert.equal(readiness.gates.nativeJscTargetEvidence.scope, "excluded-ios-macos-currently-unavailable");
assert.equal(readiness.gates.nativeTargetPlatformEvidence.closed, false);
assert.equal(readiness.gates.nativeTargetPlatformEvidence.requiredForCurrentFinal, false);
assert.equal(readiness.gates.nativeTargetPlatformEvidence.scope, "excluded-ios-macos-currently-unavailable");
assert.equal(finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed, true);
assert.deepEqual(finalAcceptanceReport.conclusion.finalBlockers, []);
assert.deepEqual(finalAcceptanceReport.requiredFinalClosureEvidence, []);
assert.match(finalAcceptanceReport.conclusion.allowedClaim, /iOS\/macOS 与 JavaScriptCore 作为后续扩展/);
assert.ok(
  finalAcceptanceReport.remainingWork.every(item => item.status === "deferred-out-of-current-final-scope"),
  "iOS/macOS/JSC remaining work must be deferred instead of blocking current final closure.",
);

assert.match(markdown, /# 最终商业级阻断诊断/);
assert.match(markdown, /当前范围最终商业级闭合：是/);
assert.match(markdown, /最终证据已就绪：是/);
assert.match(markdown, /可以通知最终验收：是/);
assert.doesNotMatch(markdown, /native-runtime-backend-dependencies/);
assert.doesNotMatch(markdown, /native-v8-target-evidence/);
assert.doesNotMatch(markdown, /native-jsc-target-evidence/);
assert.doesNotMatch(markdown, /native-target-platform-evidence/);
assert.doesNotMatch(markdown, /\| \|$/m, "blocker diagnostics markdown tables must not render trailing empty columns.");
assert.doesNotMatch(markdown, /demo|MVP/i);

const checkResult = childProcess.spawnSync(process.execPath, [reporter, "--check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);
assert.match(checkResult.stdout, /最终商业阻断诊断已是最新。/);
assert.doesNotMatch(checkResult.stdout, /Commercial final blocker diagnostics/i);

console.log("最终商业阻断诊断回归门禁通过。");

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
