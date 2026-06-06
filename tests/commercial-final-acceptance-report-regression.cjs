#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const reportJsonPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";
const reportMarkdownPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md";

assert.equal(
  packageJson.scripts["test:commercial-final-acceptance-report"],
  "npm run build && node tests/commercial-final-acceptance-report-regression.cjs",
);

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, "最终商业验收报告必须能重新生成。");

const report = readJson(reportJsonPath);
const markdown = fs.readFileSync(path.join(root, reportMarkdownPath), "utf8");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs");
assert.equal(report.boundarySource, "docs/project/commercial-acceptance-boundary.json");
assert.match(report.git.commit, /^[0-9a-f]{7,40}$/);
assert.equal(report.conclusion.currentBaselineReadyForManualAcceptance, true);
assert.equal(report.conclusion.finalFullPlatformCommercialClosed, false);
assert.equal(report.conclusion.finalBlocker, "ios-macos-validation-required");
assert.deepEqual(report.conclusion.finalBlockers, [
  "ios-device-validation-required",
  "macos-runner-validation-required",
  "v8-backend-implementation-required",
  "jsc-backend-implementation-required",
]);
assert.deepEqual(report.conclusion.closedBaselinePlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);

assert.deepEqual(report.closedEvidence.manifestFullMatrix, {
  status: "closed-current-platform-baseline",
  gate: "test:minigame-commercial-manifest-contract",
  wechat: "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json#/commercialManifest",
  douyin: "godot-js-bridge-demo/build/douyingame/jsbradge.package.json#/commercialManifest",
});
assert.ok(packageJson.scripts[report.closedEvidence.manifestFullMatrix.gate]);

for (const gate of [
  "test:commercial-acceptance-boundary",
  "test:commercial",
  "test:cross-platform-commercial-acceptance-regression",
  "test:cross-platform-commercial-acceptance",
  "test:js-runtime-backend-contract",
  "test:godot-ts-commercial-dev-workflow",
  "test:godot-ts-editor-debugger-commercial",
  "test:godot-ts-debugger-editor-panel",
  "test:native-runtime-backend-dependencies",
  "test:native-runtime-build-toolchain",
  "test:godot-native-runtime-stability",
  "test:godot-native-runtime-soak",
]) {
  assert.ok(report.automaticGatePlan.some(item => item.script === gate), `最终报告必须列出自动门禁：${gate}`);
  assert.ok(packageJson.scripts[gate], `package.json 必须存在自动门禁：${gate}`);
}

for (const evidence of report.sourceEvidenceChecks) {
  assert.equal(evidence.exists, true, `证据文件必须存在：${evidence.path}`);
}

assert.ok(report.sourceEvidenceChecks.some(item => item.id === "wechat-package-manifest" && item.details.runtimeEngine === "wechat-jsvm"));
assert.ok(report.sourceEvidenceChecks.some(item => item.id === "douyin-package-manifest" && item.details.runtimeEngine === "douyin-jsvm"));
assert.ok(report.sourceEvidenceChecks.some(item => item.id === "wechat-package-manifest" && item.details.commercialManifest === "closed-current-platform-baseline"));
assert.ok(report.sourceEvidenceChecks.some(item => item.id === "douyin-package-manifest" && item.details.commercialManifest === "closed-current-platform-baseline"));
assert.ok(report.sourceEvidenceChecks.some(item => item.id === "windows-runtime" && item.details.kind === "native-artifact"));
assert.ok(report.sourceEvidenceChecks.some(item => item.id === "android-apk" && item.details.kind === "native-artifact"));
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "macos-static-export-gate" &&
  item.details.kind === "native-export-gate" &&
  item.details.command === "npm run test:macos-embedded-runtime",
));
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "macos-target-export-gate" &&
  item.details.kind === "native-export-gate" &&
  item.details.command === "npm run test:godot-macos-embedded-export",
));

assert.deepEqual(
  report.manualAcceptance.map(item => `${item.id}:${item.status}`),
  [
    "wechat-basketball:passed",
    "douyin-basketball:passed",
    "windows-basketball:passed",
    "android-device-apk:passed",
  ],
);

for (const pendingId of ["ios-device", "macos-runner", "v8-backend", "jsc-backend"]) {
  assert.ok(report.remainingWork.some(item => item.id === pendingId), `最终报告必须保留未闭合项：${pendingId}`);
}
assert.ok(
  !report.remainingWork.some(item => item.id === "quickjs-vm-step-debugger"),
  "quickjs-vm-step-debugger must not remain in final report remainingWork after native locals snapshots are available.",
);
assert.ok(report.closedEvidence.quickjsVmStepDebugger, "final report must include quickjsVmStepDebugger closed evidence.");
assert.equal(report.closedEvidence.quickjsVmStepDebugger.nativeLocalsAvailable, true);
assert.equal(report.closedEvidence.quickjsVmStepDebugger.nativeLocalsCompleteness, "args-and-locals-readonly-snapshot");

assert.deepEqual(
  report.nativeRuntimeBackendCapabilities.map(item => [
    item.engine,
    item.implemented,
    item.commercialSelectable,
    item.selectionPolicy,
    item.fallbackAllowed,
    item.dependencyStatus,
  ]),
  [
    ["quickjs-ng", true, true, "default-native-commercial", false, "present"],
    ["v8", false, false, "no-fallback", false, "missing"],
    ["javascriptcore", false, false, "no-fallback", false, "missing"],
  ],
);

assert.equal(report.nativeRuntimeBackendDependencyReport.finalCommercialDependencyClosed, false);
assert.deepEqual(report.nativeRuntimeBackendDependencyReport.blockingMissingEngines, ["v8", "javascriptcore"]);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines["quickjs-ng"].commercialDependencyReady, true);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines.v8.commercialDependencyReady, false);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines.javascriptcore.commercialDependencyReady, false);

assert.ok(report.nativeRuntimeBuildToolchainReport, "final report must include nativeRuntimeBuildToolchainReport.");
assert.equal(report.nativeRuntimeBuildToolchainReport.schemaVersion, 1);
assert.equal(
  report.nativeRuntimeBuildToolchainReport.generatedBy,
  "tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs",
);
assert.equal(typeof report.nativeRuntimeBuildToolchainReport.reproducibleNativeBuildReady, "boolean");
assert.equal(typeof report.nativeRuntimeBuildToolchainReport.toolchainReady, "boolean");
assert.equal(typeof report.nativeRuntimeBuildToolchainReport.artifactsFreshAgainstSources, "boolean");
assert.ok(Array.isArray(report.nativeRuntimeBuildToolchainReport.blockingReasons));
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "native-runtime-build-toolchain" &&
  item.details.kind === "native-runtime-build-toolchain" &&
  item.details.gate === "test:native-runtime-build-toolchain",
));

assert.ok(Array.isArray(report.requirementAudit), "final report must include requirementAudit.");
assertRequirementAudit(report.requirementAudit, {
  id: "minigame-host-jsvm-runtime",
  status: "closed-current-platform-baseline",
  gate: "test:cross-platform-commercial-acceptance",
  evidenceIncludes: ["wechat-jsvm", "douyin-jsvm", "godot-webgl-direct"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "typescript-business-logic-owner",
  status: "closed-current-platform-baseline",
  gate: "test:godot-ts-commercial-dev-workflow",
  evidenceIncludes: ["scriptBusinessOwner=typescript", "Godot/TS"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "godot-editor-ts-node-attachment",
  status: "closed-current-platform-baseline",
  gate: "test:godot-ts-commercial-dev-workflow",
  evidenceIncludes: ["TS 脚本槽位", "Inspector exports"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "editor-debugger-profile-session",
  status: "closed-current-platform-baseline",
  gate: "test:godot-ts-debugger-editor-panel",
  evidenceIncludes: ["jsbradge-debug-profile-file-v1", "jsbradge-debug-session-file-v1"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "native-quickjs-runtime-windows-android",
  status: "closed-current-platform-baseline",
  gate: "test:godot-native-runtime-soak",
  evidenceIncludes: ["Windows", "Android", "quickjs-ng"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "ios-target-validation",
  status: "not-closed",
  gate: "manual:ios-device",
  evidenceIncludes: ["pending-target-device"],
  remainingActionIncludes: ["iOS 目标设备"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "macos-target-validation",
  status: "not-closed",
  gate: "test:godot-macos-embedded-export",
  evidenceIncludes: ["pending-target-runner"],
  remainingActionIncludes: ["macOS runner"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "v8-backend",
  status: "not-closed",
  gate: "manual:v8-backend-implementation",
  evidenceIncludes: ["not-implemented"],
  remainingActionIncludes: ["V8"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "jsc-backend",
  status: "not-closed",
  gate: "manual:jsc-backend-implementation",
  evidenceIncludes: ["not-implemented"],
  remainingActionIncludes: ["JavaScriptCore"],
});

assert.match(markdown, /# 最终商业验收报告/);
assert.match(markdown, /最终阻断项列表/);
assert.match(markdown, /ios-device-validation-required/);
assert.match(markdown, /macos-runner-validation-required/);
assert.match(markdown, /v8-backend-implementation-required/);
assert.match(markdown, /jsc-backend-implementation-required/);
assert.match(markdown, /## 商业要求逐项审计/);
assert.match(markdown, /minigame-host-jsvm-runtime/);
assert.match(markdown, /typescript-business-logic-owner/);
assert.match(markdown, /editor-debugger-profile-session/);
assert.match(markdown, /native-quickjs-runtime-windows-android/);
assert.match(markdown, /ios-target-validation/);
assert.match(markdown, /macos-target-validation/);
assert.match(markdown, /v8-backend/);
assert.match(markdown, /jsc-backend/);
assert.match(markdown, /当前可通知人工验收范围/);
assert.match(markdown, /已闭合证据/);
assert.match(markdown, /manifestFullMatrix/);
assert.match(markdown, /macos-static-export-gate/);
assert.match(markdown, /test:js-runtime-backend-contract/);
assert.match(markdown, /macOS 导出静态门禁/);
assert.match(markdown, /原生 QuickJS-ng 稳定性压力门禁/);
assert.match(markdown, /QuickJS-ng 内存采样/);
assert.match(markdown, /原生 QuickJS-ng soak 与内存趋势门禁/);
assert.match(markdown, /不得声明完整最终商业级全平台闭合/);
assert.match(markdown, /微信、抖音、Godot 编辑器、Windows、Android/);
assert.match(markdown, /VM pause 调用栈/);
assert.match(markdown, /变量树来源/);
assert.match(markdown, /hitCondition 断点策略矩阵/);
assert.match(markdown, /QuickJS 原生 locals/);
assert.match(markdown, /localVariables/);
assert.match(markdown, /nativeLocalsAvailable=true/);
assert.match(markdown, /args-and-locals-readonly-snapshot/);
assert.match(markdown, /## 原生 JS 后端能力矩阵/);
assert.match(markdown, /quickjs-ng/);
assert.match(markdown, /default-native-commercial/);
assert.match(markdown, /## 原生 JS Runtime 后端依赖探测/);
assert.match(markdown, /test:native-runtime-backend-dependencies/);
assert.match(markdown, /## 原生 runtime 可复现构建工具链/);
assert.match(markdown, /test:native-runtime-build-toolchain/);
assert.match(markdown, /reproducibleNativeBuildReady/);
assert.match(markdown, /artifactsFreshAgainstSources/);
assert.match(markdown, /V8.*missing/);
assert.match(markdown, /JavaScriptCore.*missing/);
assert.match(markdown, /javascriptcore/);
assert.match(markdown, /no-fallback/);
assert.doesNotMatch(markdown, /QuickJS VM 源码行级暂停\/单步和完整局部变量树仍是调试器增强项/);
assert.doesNotMatch(markdown, /MVP|业务.*fallback|渲染.*fallback|validation fallback|�|锟|鍟|妗|璁|楠|闂|乣|乄|涓|寰|鎶|鏈|€/);

console.log("Commercial final acceptance report regression passed.");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function assertRequirementAudit(items, expected) {
  const item = items.find(candidate => candidate.id === expected.id);
  assert.ok(item, `requirementAudit must include ${expected.id}`);
  assert.equal(item.status, expected.status, `${expected.id} status`);
  assert.equal(item.gate, expected.gate, `${expected.id} gate`);
  assert.ok(item.evidence, `${expected.id} evidence`);
  for (const fragment of expected.evidenceIncludes ?? []) {
    assert.match(item.evidence, new RegExp(escapeRegExp(fragment)), `${expected.id} evidence must include ${fragment}`);
  }
  if (expected.remainingActionIncludes) {
    assert.ok(item.remainingAction, `${expected.id} remainingAction`);
    for (const fragment of expected.remainingActionIncludes) {
      assert.match(item.remainingAction, new RegExp(escapeRegExp(fragment)), `${expected.id} remainingAction must include ${fragment}`);
    }
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
