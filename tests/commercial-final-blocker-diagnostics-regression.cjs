#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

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
assert.doesNotMatch(reportText, /锛|銆|鐩|鍟|闂|瀹|涓|乀|乺|乤|€\?/u, "blocker diagnostics must be readable Chinese without mojibake.");
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs");
assert.equal(report.finalFullPlatformCommercialClosed, false);
assert.equal(report.canNotifyFinalAcceptance, false);
assert.deepEqual(report.blockerIds, [
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]);

for (const blocker of report.blockers) {
  assert.ok(blocker.id, "each blocker must have id.");
  assert.equal(blocker.closed, false, `${blocker.id} must remain unclosed in current state.`);
  assert.ok(Array.isArray(blocker.missingEvidence) && blocker.missingEvidence.length > 0, `${blocker.id} must list missing evidence.`);
  assert.ok(Array.isArray(blocker.nextCommands) && blocker.nextCommands.length > 0, `${blocker.id} must list next commands.`);
  assert.ok(blocker.reason, `${blocker.id} must include a concrete reason.`);
}

assertBlocker(report, "native-v8-target-evidence", [
  "Android V8 target launch log",
  "lib/arm64-v8a/libjsbradge_runtime.so",
  "TS dispatch smoke",
  "sourceAudit.collectedBy",
  "sourceAudit.artifactSha256",
  "sourceAudit.startupLogSha256",
], [
  "npm run collect:native-v8-android-device-evidence",
  "npm run validate:native-v8-target-evidence-closed",
]);
assertAndroidV8StagingDiagnostics(report);
assertBlocker(report, "native-jsc-target-evidence", [
  "iOS JavaScriptCore target launch log",
  "macOS JavaScriptCore target launch log",
  "runtimeBackend=javascriptcore",
  "sourceAudit.collectedBy",
  "sourceAudit.artifactSha256",
  "sourceAudit.startupLogSha256",
], [
  "npm run collect:native-jsc-ios-target-evidence",
  "npm run collect:native-jsc-macos-target-evidence",
]);
assertBlocker(report, "native-target-platform-evidence", [
  "iOS physical-device target evidence",
  "macOS target-machine evidence",
  "runtimeBackend=quickjs-ng",
  "runtimeKind=embedded-js",
  "sourceAudit.collectedBy",
  "sourceAudit.artifactSha256",
  "sourceAudit.startupLogSha256",
], [
  "npm run collect:native-target-ios-evidence",
  "npm run collect:native-target-macos-evidence",
]);

assert.match(markdown, /# 最终商业级阻断诊断/);
assert.match(markdown, /不能通知最终验收/);
assert.doesNotMatch(markdown, /native-runtime-backend-dependencies/);
assert.match(markdown, /native-v8-target-evidence/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /runtimeBackend=javascriptcore/);
assert.match(markdown, /runtimeBackend=quickjs-ng/);
assert.match(markdown, /runtimeKind=embedded-js/);
assert.match(markdown, /sourceAudit\.collectedBy/);
assert.match(markdown, /sourceAudit\.artifactSha256/);
assert.match(markdown, /sourceAudit\.startupLogSha256/);
assert.match(markdown, /lib\/arm64-v8a\/libjsbradge_runtime\.so/);
assert.match(markdown, /Android V8 staging ready=true/);
assert.match(markdown, /APK runtime entry/);
assert.match(markdown, /matchesRuntimeArtifact=true/);
assert.match(markdown, /npm run collect:native-jsc-ios-target-evidence/);
assert.doesNotMatch(markdown, /\| \|$/m, "blocker diagnostics markdown tables must not render trailing empty columns.");
assert.doesNotMatch(markdown, /可以最终验收|完整商业级已闭合|demo|MVP/i);

const checkResult = childProcess.spawnSync(process.execPath, [reporter, "--check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

console.log("Commercial final blocker diagnostics regression passed.");

function assertBlocker(report, id, missingFragments, commandFragments) {
  const blocker = report.blockers.find(item => item.id === id);
  assert.ok(blocker, `report must include blocker ${id}`);
  const missingText = blocker.missingEvidence.join("\n");
  const commandText = blocker.nextCommands.join("\n");
  for (const fragment of missingFragments) {
    assert.match(missingText, new RegExp(escapeRegExp(fragment)), `${id} missingEvidence must include ${fragment}`);
  }
  for (const fragment of commandFragments) {
    assert.match(commandText, new RegExp(escapeRegExp(fragment)), `${id} nextCommands must include ${fragment}`);
  }
}

function assertAndroidV8StagingDiagnostics(report) {
  const blocker = report.blockers.find(item => item.id === "native-v8-target-evidence");
  assert.ok(blocker.androidV8Staging, "V8 blocker must include Android V8 staging diagnostics.");
  assert.equal(blocker.androidV8Staging.stagingProjectReady, true);
  assert.equal(blocker.androidV8Staging.apkRuntimeEntry.path, "lib/arm64-v8a/libjsbradge_runtime.so");
  assert.equal(blocker.androidV8Staging.apkRuntimeEntry.exists, true);
  assert.equal(blocker.androidV8Staging.apkRuntimeEntry.matchesRuntimeArtifact, true);
  assert.deepEqual(blocker.androidV8Staging.remainingEvidence, ["target-launch-log", "ts-dispatch-smoke"]);
}

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
