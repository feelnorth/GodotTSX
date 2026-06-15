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
const webWasmPapiRuntimeEvidenceClosed =
  finalAcceptanceReport.computedFinalClosureReadiness?.gates?.webWasmPapiRuntimeEvidence?.closed === true;
assert.doesNotMatch(reportText, createVisibleMojibakePattern(), "阻断诊断必须保持可读中文，不能包含可见乱码。");
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs");
assert.equal(report.finalFullPlatformCommercialClosed, false);
assert.equal(report.canNotifyFinalAcceptance, false);
assert.deepEqual(report.blockerIds, [
  ...(webWasmPapiRuntimeEvidenceClosed ? [] : ["web-wasm-papi-runtime-evidence"]),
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

assertBlocker(report, "native-jsc-target-evidence", [
  "iOS JavaScriptCore 目标启动日志",
  "macOS JavaScriptCore 目标启动日志",
  "runtimeBackend=javascriptcore",
  "dispatcherBackend=native-cpp",
  "PAPI dispatch smoke",
  "papi.node.get",
  "sourceAudit.collectedBy",
  "sourceAudit.artifactSha256",
  "sourceAudit.startupLogSha256",
  "sourceAudit.sourceCommit",
], [
  "npm run collect:native-jsc-ios-target-evidence",
  "npm run collect:native-jsc-macos-target-evidence",
]);
assertBlocker(report, "native-target-platform-evidence", [
  "iOS 真机目标证据",
  "macOS 目标机器证据",
  "runtimeBackend=quickjs-ng",
  "runtimeKind=embedded-js",
  "dispatcherBackend=native-cpp",
  "PAPI dispatch smoke",
  "papi.node.get",
  "sourceAudit.collectedBy",
  "sourceAudit.artifactSha256",
  "sourceAudit.startupLogSha256",
  "sourceAudit.sourceCommit",
], [
  "npm run collect:native-target-ios-evidence",
  "npm run collect:native-target-macos-evidence",
]);

assertBlocker(report, "native-v8-target-evidence", [
  "Android V8 目标启动日志",
  "dispatcherBackend=native-cpp",
  "PAPI dispatch smoke",
  "papi.node.get",
  "arm64-v8a",
  "ro.product.cpu.abi",
  "ro.dalvik.vm.native.bridge",
  "native bridge",
  "targetDevice.serial",
  "targetDevice.primaryAbi",
  "targetDevice.abiList",
  "targetDevice.nativeBridge",
], [
  "npm run collect:native-v8-android-device-evidence",
  "npm run validate:native-v8-target-evidence-closed",
]);
const v8Blocker = report.blockers.find(item => item.id === "native-v8-target-evidence");
assert.ok(v8Blocker.androidDeviceDiagnostics, "V8 blocker must expose Android device diagnostics.");
if (v8Blocker.androidDeviceDiagnostics.reason === "android_v8_target_requires_real_arm64_device") {
  assert.equal(v8Blocker.androidDeviceDiagnostics.requiredPrimaryAbi, "arm64-v8a");
  assert.equal(v8Blocker.androidDeviceDiagnostics.deviceAbi.primaryAbi, "x86_64");
  assert.equal(v8Blocker.androidDeviceDiagnostics.deviceAbi.nativeBridge, "libnb.so");
}

if (!webWasmPapiRuntimeEvidenceClosed) {
assertBlocker(report, "web-wasm-papi-runtime-evidence", [
  "小游戏 runtime 热路径样本",
  "papi-smoke-passed",
  "elapsedMs",
  "papi.node.get",
  "BasketballController",
  "dispatcherBackend=web-wasm-cpp",
  "静态包检查",
], [
  "npm run test:wechat-devtools-runtime-log",
  "npm run test:douyin-renderer-runtime-evidence-final",
  "npm run test:web-wasm-papi-performance-report",
]);
}

assert.match(markdown, /# 最终商业级阻断诊断/);
assert.match(markdown, /不能通知最终验收/);
assert.doesNotMatch(markdown, /native-runtime-backend-dependencies/);
if (!webWasmPapiRuntimeEvidenceClosed) {
assert.match(markdown, /web-wasm-papi-runtime-evidence/);
assert.match(markdown, /papi-smoke-passed/);
assert.match(markdown, /dispatcherBackend=web-wasm-cpp/);
} else {
  assert.doesNotMatch(markdown, /web-wasm-papi-runtime-evidence/);
}
assert.match(markdown, /native-v8-target-evidence/);
assert.match(markdown, /ro\.product\.cpu\.abi/);
assert.match(markdown, /ro\.dalvik\.vm\.native\.bridge/);
assert.match(markdown, /native bridge/);
assert.match(markdown, /targetDevice\.serial/);
assert.match(markdown, /targetDevice\.primaryAbi/);
assert.match(markdown, /targetDevice\.abiList/);
assert.match(markdown, /targetDevice\.nativeBridge/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /runtimeBackend=javascriptcore/);
assert.match(markdown, /runtimeBackend=quickjs-ng/);
assert.match(markdown, /runtimeKind=embedded-js/);
assert.match(markdown, /dispatcherBackend=native-cpp/);
assert.match(markdown, /PAPI dispatch smoke/);
assert.match(markdown, /papi\.node\.get/);
assert.match(markdown, /sourceAudit\.collectedBy/);
assert.match(markdown, /sourceAudit\.artifactSha256/);
assert.match(markdown, /sourceAudit\.startupLogSha256/);
assert.match(markdown, /sourceAudit\.sourceCommit/);
assert.match(markdown, /npm run collect:native-jsc-ios-target-evidence/);
assert.doesNotMatch(markdown, /\| \|$/m, "blocker diagnostics markdown tables must not render trailing empty columns.");
assert.doesNotMatch(markdown, /可以最终验收|完整商业级已闭合|demo|MVP/i);

const checkResult = childProcess.spawnSync(process.execPath, [reporter, "--check"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);
assert.match(checkResult.stdout, /最终商业阻断诊断已是最新。/);
assert.doesNotMatch(checkResult.stdout, /Commercial final blocker diagnostics/i);

console.log("最终商业阻断诊断回归门禁通过。");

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

function readJson(relativePath) {
  return readJsonFrom(path.join(root, relativePath));
}

function readJsonFrom(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
