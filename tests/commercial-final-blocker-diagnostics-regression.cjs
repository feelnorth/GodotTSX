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
const androidDeviceDiagnosticsPath = path.join(root, ".generated-checks", "native-v8-target-evidence", "input", "_diagnostics", "android-device-diagnostics.json");
const androidDeviceDiagnosticsSnapshot = snapshotFile(androidDeviceDiagnosticsPath);
process.on("exit", () => restoreFile(androidDeviceDiagnosticsSnapshot));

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

writeAndroidDeviceDiagnosticsFixture();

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
assert.equal(report.finalFullPlatformCommercialClosed, finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed);
assert.equal(report.finalCommercialEvidenceReady, finalAcceptanceReport.computedFinalClosureReadiness.finalCommercialEvidenceReady);
assert.equal(
  report.canNotifyFinalAcceptance,
  finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed === true &&
    finalAcceptanceReport.conclusion.finalBlockers.length === 0,
);
assert.deepEqual(report.blockerIds, finalAcceptanceReport.conclusion.finalBlockers);
assert.equal(report.blockers.length, finalAcceptanceReport.conclusion.finalBlockers.length);
if (finalAcceptanceReport.conclusion.finalBlockers.includes("native-v8-target-evidence")) {
  assert.equal(report.blockers[0].id, "native-v8-target-evidence");
  assert.equal(report.blockers[0].androidDeviceDiagnostics.mumuDiagnostics.detected, true);
  assert.equal(report.blockers[0].androidDeviceDiagnostics.mumuDiagnostics.adbDebugDisabled, true);
  assert.equal(report.blockers[0].androidDeviceDiagnostics.mumuDiagnostics.configs[0].adbDebugMode, "0");
  assert.equal(report.blockers[0].androidDeviceDiagnostics.mumuDiagnostics.configs[0].adbDebugEnabled, false);
  assert.match(report.blockers[0].androidDeviceDiagnostics.nextAction, /MuMu ADB 调试当前关闭/);
  assert.match(report.blockers[0].androidDeviceDiagnostics.nextAction, /adb_debug\.mode=0/);
  assert.ok(
    report.blockers[0].missingEvidence.some(item => /MuMu ADB 调试当前关闭/.test(item) && /adb_debug\.mode=0/.test(item)),
    "最终阻断缺失证据必须包含 MuMu ADB 关闭的精准下一步，而不是泛泛 offline 提示。",
  );
} else {
  assert.deepEqual(report.blockers, []);
}
assert.deepEqual(report.currentBaselineClosedPlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);

const readiness = finalAcceptanceReport.computedFinalClosureReadiness;
assert.equal(readiness.finalCommercialEvidenceReady, finalAcceptanceReport.computedFinalClosureReadiness.finalCommercialEvidenceReady);
assert.deepEqual(readiness.blockingEvidence, finalAcceptanceReport.computedFinalClosureReadiness.blockingEvidence);
assert.equal(readiness.claimConsistency.finalClaimAllowed, finalAcceptanceReport.computedFinalClosureReadiness.claimConsistency.finalClaimAllowed);
assert.equal(readiness.claimConsistency.consistent, true);
assert.equal(readiness.gates.nativeV8TargetEvidence.closed, finalAcceptanceReport.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed);
assert.equal(readiness.gates.nativeJscTargetEvidence.closed, false);
assert.equal(readiness.gates.nativeJscTargetEvidence.requiredForCurrentFinal, false);
assert.equal(readiness.gates.nativeJscTargetEvidence.scope, "excluded-ios-macos-currently-unavailable");
assert.equal(readiness.gates.nativeTargetPlatformEvidence.closed, false);
assert.equal(readiness.gates.nativeTargetPlatformEvidence.requiredForCurrentFinal, false);
assert.equal(readiness.gates.nativeTargetPlatformEvidence.scope, "excluded-ios-macos-currently-unavailable");
if (finalAcceptanceReport.conclusion.finalBlockers.includes("native-v8-target-evidence")) {
  assert.match(finalAcceptanceReport.conclusion.allowedClaim, /当前范围仍有阻断项时不得通知最终验收/);
  assert.ok(
    finalAcceptanceReport.remainingWork.some(item => item.id === "v8-target-validation" && item.status === "implemented-awaiting-target-validation"),
    "Android V8 target evidence must remain the current final blocker until target evidence is closed.",
  );
} else {
  assert.equal(finalAcceptanceReport.conclusion.finalFullPlatformCommercialClosed, true);
  assert.deepEqual(finalAcceptanceReport.conclusion.finalBlockers, []);
  assert.deepEqual(finalAcceptanceReport.requiredFinalClosureEvidence, []);
  assert.equal(finalAcceptanceReport.remainingWork.some(item => item.id === "v8-target-validation"), false);
}

assert.match(markdown, /# 最终商业级阻断诊断/);
assert.match(markdown, new RegExp(`当前范围最终商业级闭合：${report.finalFullPlatformCommercialClosed ? "是" : "否"}`));
assert.match(markdown, new RegExp(`最终证据已就绪：${report.finalCommercialEvidenceReady ? "是" : "否"}`));
assert.match(markdown, new RegExp(`可以通知最终验收：${report.canNotifyFinalAcceptance ? "是" : "否"}`));
if (finalAcceptanceReport.conclusion.finalBlockers.includes("native-v8-target-evidence")) {
  assert.match(markdown, /MuMu ADB 调试当前关闭/);
  assert.match(markdown, /adb_debug\.mode=0/);
  assert.match(markdown, /D:\/soft\/MuMu\/MuMuPlayer\/vms\/MuMuPlayer-12\.0-0\/configs\/shell_config\.json/);
}
assert.doesNotMatch(markdown, /native-runtime-backend-dependencies/);
if (finalAcceptanceReport.conclusion.finalBlockers.includes("native-v8-target-evidence")) {
  assert.match(markdown, /native-v8-target-evidence/);
}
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

function writeAndroidDeviceDiagnosticsFixture() {
  const diagnosticsPath = androidDeviceDiagnosticsPath;
  fs.mkdirSync(path.dirname(diagnosticsPath), { recursive: true });
  fs.writeFileSync(diagnosticsPath, `${JSON.stringify({
    schemaVersion: 1,
    generatedBy: "tools/native-v8-target-evidence/collect-android-device-evidence.cjs",
    ok: false,
    reason: "no_authorized_android_device",
    generatedAt: "2026-06-21T09:06:47.337Z",
    outputDir: ".generated-checks/native-v8-target-evidence/input",
    adbCommand: "D:/soft/MuMu/MuMuPlayer/nx_device/12.0/shell/adb.exe",
    adbArgs: [],
    requestedSerial: "",
    adbDeviceState: {
      adbAvailable: true,
      command: "D:/soft/MuMu/MuMuPlayer/nx_device/12.0/shell/adb.exe",
      status: "offline",
      authorizedDevices: [],
      unauthorizedDevices: [],
      offlineDevices: ["127.0.0.1:16384"],
      otherDevices: [],
      rawOutput: "List of devices attached\\r\\n127.0.0.1:16384\\toffline\\r\\n\\r\\n",
      error: "",
      recommendation: "MuMu ADB 调试当前关闭（adb_debug.mode=0）；请在 MuMu 设置中开启ADB 调试，完全重启模拟器后重新采集Android V8 target evidence。",
    },
    adbConnectAttempts: [],
    mumuDiagnostics: {
      detected: true,
      adbDebugDisabled: true,
      recommendation: "MuMu ADB 调试当前关闭（adb_debug.mode=0）；请在 MuMu 设置中开启ADB 调试，完全重启模拟器后重新采集Android V8 target evidence。",
      configs: [
        {
          path: "D:/soft/MuMu/MuMuPlayer/vms/MuMuPlayer-12.0-0/configs/shell_config.json",
          exists: true,
          adbDebugMode: "0",
          adbDebugEnabled: false,
          error: "",
        },
      ],
    },
    nextCommand: "npm run collect:native-v8-android-device-evidence",
    nextAction: "MuMu ADB 调试当前关闭（adb_debug.mode=0）；请在 MuMu 设置中开启ADB 调试，完全重启模拟器后重新采集Android V8 target evidence。",
  }, null, 2)}\n`, "utf8");
}

function snapshotFile(filePath) {
  return {
    filePath,
    exists: fs.existsSync(filePath),
    content: fs.existsSync(filePath) ? fs.readFileSync(filePath) : null,
  };
}

function restoreFile(snapshot) {
  if (snapshot.exists) {
    fs.mkdirSync(path.dirname(snapshot.filePath), { recursive: true });
    fs.writeFileSync(snapshot.filePath, snapshot.content);
    return;
  }
  fs.rmSync(snapshot.filePath, { force: true });
}
