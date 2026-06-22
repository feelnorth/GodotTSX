#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-acceptance-boundary", "generate-commercial-acceptance-boundary.cjs");
const jsonPath = "docs/project/commercial-acceptance-boundary.json";
const markdownPath = "docs/project/commercial-acceptance-boundary.md";
const mojibakePattern = createVisibleMojibakePattern();

assert.equal(
  packageJson.scripts["test:commercial-acceptance-boundary"],
  "npm run test:wechat-minigame-package && npm run test:douyin-minigame-package && node tests/commercial-acceptance-boundary-regression.cjs",
);

const result = childProcess.spawnSync(process.execPath, [generator, "--check"], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, "商业验收边界清单必须是最新生成结果。");

const boundary = readJson(jsonPath);
const boundaryJsonText = fs.readFileSync(path.join(root, jsonPath), "utf8");
const markdown = fs.readFileSync(path.join(root, markdownPath), "utf8");
const v8TargetEvidenceReport = readJson(".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json");
const finalAcceptanceReport = readJson(".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");
const minigameTypedAbiRuntimeEvidenceClosed =
  finalAcceptanceReport.computedFinalClosureReadiness?.gates?.minigameTypedAbiPerformanceReport?.closed === true;
const expectedEvidenceBlockers = [
  ...(minigameTypedAbiRuntimeEvidenceClosed ? [] : ["minigame-typed-abi-performance-report"]),
  ...(v8TargetEvidenceReport.finalV8TargetEvidenceClosed ? [] : ["native-v8-target-evidence"]),
];
const expectedFinalCommercialClosed = expectedEvidenceBlockers.length === 0 && FINAL_COMMERCIAL_BLOCKERS.length === 0;

assert.doesNotMatch(boundaryJsonText, mojibakePattern, "商业验收边界 JSON 不能包含乱码中文。");
assert.doesNotMatch(markdown, mojibakePattern, "商业验收边界 Markdown 不能包含乱码中文。");

assert.equal(boundary.schemaVersion, 1);
assert.equal(boundary.finalCommercialClosed, expectedFinalCommercialClosed);
assert.equal(boundary.finalCommercialBlocker, expectedFinalCommercialClosed ? "none" : "final-evidence-validation-required");
assert.deepEqual(boundary.finalCommercialEvidenceBlockers, expectedEvidenceBlockers);
assert.deepEqual(boundary.finalCommercialEvidenceBlockers, finalAcceptanceReport.conclusion.finalEvidenceBlockers);
assert.deepEqual(boundary.finalCommercialPlatformBlockers, FINAL_COMMERCIAL_BLOCKERS);
const expectedFinalCommercialBlockers = uniqueList([
  ...expectedEvidenceBlockers,
  ...FINAL_COMMERCIAL_BLOCKERS,
]);
assert.deepEqual(boundary.finalCommercialBlockers, expectedFinalCommercialBlockers);
assert.deepEqual(boundary.finalCommercialBlockers, finalAcceptanceReport.conclusion.finalBlockers);
assert.equal(
  boundary.finalCommercialBlockers.length,
  new Set(boundary.finalCommercialBlockers).size,
  "最终商业阻断项必须去重，不能把证据阻断和平台阻断重复展示。",
);
assert.deepEqual(boundary.currentCommercialBaselineClosedPlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);
assert.deepEqual(
  boundary.excludedFromCurrentFinalValidation.map(item => item.id),
  ["ios", "macos", "javascriptcore"],
);

assert.equal(boundary.sourceEvidence.wechatPackageManifest, "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json");
assert.equal(boundary.sourceEvidence.douyinPackageManifest, "godot-js-bridge-demo/build/douyingame/jsbradge.package.json");
assert.equal(boundary.sourceEvidence.wechatCommercialReleaseSummary, ".generated-checks/wechat-commercial-release/wechat-commercial-release.json");
assert.equal(boundary.sourceEvidence.douyinCommercialReleaseSummary, ".generated-checks/douyin-commercial-release/douyin-commercial-release.json");
assert.deepEqual(boundary.sourceEvidence.nativeArtifacts, {
  windowsExecutable: "godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe",
  windowsRuntime: "godot-js-bridge-demo/build/windows-embedded-js/jsbradge_runtime.dll",
  androidApk: "godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk",
});
assert.deepEqual(boundary.sourceEvidence.nativeExportGates, {
  macosStaticGate: "test:macos-embedded-runtime",
  macosTargetExportGate: "test:godot-macos-embedded-export",
});
assert.deepEqual(boundary.sourceEvidence.nativeRuntimeBuildToolchain, {
  report: ".generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json",
  gate: "test:native-runtime-build-toolchain",
});
assert.deepEqual(boundary.sourceEvidence.nativeRuntimeBackendImplementation, {
  report: ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json",
  gate: "test:native-runtime-backend-implementation",
});
assert.deepEqual(boundary.sourceEvidence.nativeTypedBindingPerformance, {
  report: ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json",
  markdown: ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.md",
  gate: "test:native-typed-binding-performance-report",
});
assert.deepEqual(boundary.sourceEvidence.minigameTypedAbiPerformance, {
  report: ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json",
  markdown: ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.md",
  gate: "test:minigame-typed-abi-performance-report",
});
assert.deepEqual(boundary.sourceEvidence.nativeV8TargetEvidence, {
  template: "docs/project/native-v8-target-evidence-template.json",
  documentation: "docs/project/native-v8-target-evidence.md",
  report: ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json",
  gate: "test:native-v8-target-evidence",
});
assert.deepEqual(boundary.sourceEvidence.nativeJscTargetEvidence, {
  template: "docs/project/native-jsc-target-evidence-template.json",
  documentation: "docs/project/native-jsc-target-evidence.md",
  report: ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json",
  gate: "test:native-jsc-target-evidence",
});

const wechatManifest = readJson(boundary.sourceEvidence.wechatPackageManifest);
const douyinManifest = readJson(boundary.sourceEvidence.douyinPackageManifest);
const wechatReleaseSummary = readJson(boundary.sourceEvidence.wechatCommercialReleaseSummary);
const douyinReleaseSummary = readJson(boundary.sourceEvidence.douyinCommercialReleaseSummary);

assert.equal(wechatManifest.runtimeBackend.kind, "minigame-host");
assert.equal(wechatManifest.runtimeBackend.engine, "wechat-jsvm");
assert.equal(wechatManifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(wechatManifest.scriptBusinessOwner, "typescript");
assert.equal(wechatManifest.renderStrategy, "godot-webgl-direct");
assert.equal(wechatManifest.godotSdk.stageE.wxApiSemanticCoverage.commercialClosed, true);
assert.equal(wechatManifest.godotSdk.stageE.matrixCommercialClosed, true);
assert.equal(wechatManifest.commercialManifest.currentPlatformCommercialBaselineClosed, true);
assert.equal(wechatManifest.commercialManifest.finalCommercialClosed, true);

assert.equal(douyinManifest.runtimeBackend.kind, "minigame-host");
assert.equal(douyinManifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(douyinManifest.runtimeBackend.embeddedJsEngineIncluded, false);
assert.equal(douyinManifest.scriptBusinessOwner, "typescript");
assert.equal(douyinManifest.godot.renderStrategy.mode, "godot-webgl-direct");
assert.equal(douyinManifest.godotSdk.stageDouyinE.currentPlatformCommercialBaselineClosed, true);
assert.equal(douyinManifest.godotSdk.stageDouyinE.finalCommercialClosed, true);
assert.equal(douyinManifest.commercialManifest.currentPlatformCommercialBaselineClosed, true);
assert.equal(douyinManifest.commercialManifest.finalCommercialClosed, true);
assert.deepEqual(wechatManifest.tsBundle, douyinManifest.tsBundle);

assert.deepEqual(boundary.closedEvidence.manifestFullMatrix, {
  status: "closed-current-platform-baseline",
  gate: "test:minigame-commercial-manifest-contract",
  wechat: "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json#/commercialManifest",
  douyin: "godot-js-bridge-demo/build/douyingame/jsbradge.package.json#/commercialManifest",
});
assert.ok(packageJson.scripts[boundary.closedEvidence.manifestFullMatrix.gate]);

assert.equal(wechatReleaseSummary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0);
assert.equal(douyinReleaseSummary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0);
assert.deepEqual(wechatReleaseSummary.blockers, FINAL_COMMERCIAL_BLOCKERS);
assert.deepEqual(douyinReleaseSummary.blockers, FINAL_COMMERCIAL_BLOCKERS);

for (const artifactPath of Object.values(boundary.sourceEvidence.nativeArtifacts)) {
  assert.ok(fs.existsSync(path.join(root, artifactPath)), `native artifact should exist: ${artifactPath}`);
}

for (const requiredGate of [
  "test:cross-platform-commercial-acceptance",
  "test:js-runtime-backend-contract",
  "test:godot-ts-commercial-dev-workflow",
  "test:godot-ts-editor-debugger-commercial",
  "test:godot-ts-debugger-editor-panel",
  "test:native-runtime-backend-dependencies",
  "test:godot-export-lock",
  "test:native-typed-binding-runtime",
  "test:minigame-typed-abi",
  "test:native-v8-target-evidence",
  "test:native-jsc-target-evidence",
  "test:native-runtime-build-toolchain",
  "test:commercial-startup-diagnostics",
  "test:native-typed-binding-performance-report",
  "test:minigame-typed-abi-performance-report",
  "test:macos-embedded-runtime",
  "test:godot-native-runtime-stability",
  "test:godot-native-runtime-soak",
  "test:native-runtime-backend-implementation",
]) {
  assert.ok(boundary.automaticGates.some(gate => gate.script === requiredGate), `automatic boundary should include ${requiredGate}`);
  assert.ok(packageJson.scripts[requiredGate], `${requiredGate} must exist in package.json`);
}
for (const legacyPapiGate of [
  "test:native-godot-papi-dispatcher",
  "test:native-godot-papi-conformance",
  "test:web-wasm-cpp-dispatcher",
  "test:native-papi-performance-report",
  "test:web-wasm-papi-performance-report",
]) {
  assert.ok(
    !boundary.automaticGates.some(gate => gate.script === legacyPapiGate),
    `${legacyPapiGate} must not be part of the commercial final boundary hot path.`,
  );
}

for (const manualId of ["wechat-basketball", "douyin-basketball", "windows-basketball", "android-device-apk"]) {
  const item = boundary.manualAcceptance.find(entry => entry.id === manualId);
  assert.ok(item, `manual acceptance should include ${manualId}`);
  assert.equal(item.status, "passed");
}

const expectedPendingIds = [
  ...(v8TargetEvidenceReport.finalV8TargetEvidenceClosed ? [] : ["v8-target-validation"]),
];

for (const pendingId of expectedPendingIds) {
  const item = boundary.notClosed.find(entry => entry.id === pendingId);
  assert.ok(item, `notClosed should include ${pendingId}`);
  assert.notEqual(item.status, "closed");
}
if (v8TargetEvidenceReport.finalV8TargetEvidenceClosed) {
  assert.ok(
    !boundary.notClosed.some(entry => entry.id === "v8-target-validation"),
    "V8 目标证据已闭合时，商业边界不能继续把 v8-target-validation 列为未闭合项。",
  );
}
assert.ok(
  !boundary.notClosed.some(entry => entry.id === "quickjs-vm-step-debugger"),
  "quickjs-vm-step-debugger must be closed for the current platform baseline once native locals snapshots are available.",
);
assert.ok(boundary.closedEvidence.quickjsVmStepDebugger, "quickjsVmStepDebugger closed evidence is required.");
assert.equal(boundary.closedEvidence.quickjsVmStepDebugger.nativeLocalsAvailable, true);
assert.equal(boundary.closedEvidence.quickjsVmStepDebugger.nativeLocalsCompleteness, "args-and-locals-readonly-snapshot");
assert.ok(boundary.closedEvidence.editorPanelWatchSnapshot, "editorPanelWatchSnapshot closed evidence is required.");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.gate, "test:godot-ts-debugger-editor-panel");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.protocolFeature, "editor-panel-watch-expression-snapshot");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.watchResultFeature, "watch-expression-batch-readonly-evaluate");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.profileFileSchema, "jsbradge-debug-profile-file-v1");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.sessionFileSchema, "jsbradge-debug-session-file-v1");
assert.equal(boundary.closedEvidence.editorPanelWatchSnapshot.sessionFileImportRestores, "debugConfig-and-watchResults");
if (minigameTypedAbiRuntimeEvidenceClosed) {
  assert.equal(boundary.closedEvidence.minigameTypedAbiRuntimeEvidence.id, "minigame-typed-abi-performance-report");
  assert.equal(boundary.closedEvidence.minigameTypedAbiRuntimeEvidence.status, "closed-final-evidence");
  assert.equal(boundary.closedEvidence.minigameTypedAbiRuntimeEvidence.gate, "test:minigame-typed-abi-performance-report");
} else {
  assert.equal(boundary.closedEvidence.minigameTypedAbiRuntimeEvidence, undefined);
}

assert.match(markdown, /# 商业验收边界清单/);
assert.match(markdown, /最终阻断项列表/);
const finalBlockerListLine = markdown
  .split(/\r?\n/)
  .find(line => line.startsWith("最终阻断项列表："));
assert.ok(finalBlockerListLine, "Markdown 必须包含最终阻断项列表。");
assert.deepEqual(
  finalBlockerListLine.replace("最终阻断项列表：", "").split("、").filter(Boolean),
  expectedFinalCommercialBlockers,
  "Markdown 最终阻断项列表必须与 JSON 去重后的阻断项一致。",
);
assert.doesNotMatch(markdown, /ios-device-validation-required/);
assert.doesNotMatch(markdown, /macos-runner-validation-required/);
assert.match(markdown, /minigame-typed-abi-performance-report/);
assert.match(markdown, /typed-abi-smoke-passed/);
assert.match(markdown, /dispatcherBackend=web-wasm-typed-abi/);
assert.doesNotMatch(markdown, /web-wasm-papi-runtime-evidence/);
assert.doesNotMatch(markdown, /papi-smoke-passed/);
assert.doesNotMatch(markdown, /dispatcherBackend=web-wasm-cpp/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.doesNotMatch(markdown, /v8-backend-implementation-required/);
if (v8TargetEvidenceReport.finalV8TargetEvidenceClosed) {
  assert.doesNotMatch(markdown, /v8-target-validation/);
  assert.doesNotMatch(markdown, /V8\/JSC 的商业可选闭合仍需/);
  assert.match(markdown, /V8 Windows\/Android 目标证据已闭合/);
  assert.match(markdown, /JavaScriptCore.*仍需 iOS\/macOS 目标运行证据/);
} else {
  assert.match(markdown, /native-v8-target-evidence/);
  assert.match(markdown, /v8-target-validation/);
}
assert.match(markdown, /自动门禁/);
assert.match(markdown, /当前商业基线证据范围/);
assert.doesNotMatch(markdown, /当前可声明范围|当前商业基线可验收/);
assert.match(markdown, /test:js-runtime-backend-contract/);
assert.match(markdown, /test:native-runtime-build-toolchain/);
assert.match(markdown, /test:native-v8-target-evidence/);
assert.match(markdown, /test:native-jsc-target-evidence/);
assert.match(markdown, /dispatcherBackend=native-typed-binding/);
const nativeV8Gate = boundary.automaticGates.find(gate => gate.script === "test:native-v8-target-evidence");
assert.ok(nativeV8Gate, "automatic boundary must include native V8 target evidence gate.");
assert.match(nativeV8Gate.scope, /typed binding smoke/);
assert.match(nativeV8Gate.evidence, /dispatcherBackend=native-typed-binding/);
assert.match(nativeV8Gate.evidence, /typed binding smoke/);
assert.match(nativeV8Gate.evidence, /native-typed-binding/);
if (!v8TargetEvidenceReport.finalV8TargetEvidenceClosed) {
  assert.match(nativeV8Gate.evidence, /primaryAbi=x86_64/);
  assert.match(nativeV8Gate.evidence, /native bridge .*x86_64 runtime/);
  assert.doesNotMatch(nativeV8Gate.evidence, /abiList .*arm64-v8a|arm64-v8a .*模拟器/);
  const nativeRuntimeImplementationGate = boundary.automaticGates.find(gate => gate.script === "test:native-runtime-backend-implementation");
  assert.ok(nativeRuntimeImplementationGate, "automatic boundary must include native runtime implementation gate.");
  assert.match(nativeRuntimeImplementationGate.evidence, /primaryAbi=x86_64/);
  assert.doesNotMatch(nativeRuntimeImplementationGate.evidence, /abiList .*arm64-v8a|arm64-v8a .*模拟器/);
}
assert.match(markdown, /原生 runtime 构建工具链/);
assert.match(markdown, /原生 JS 后端能力矩阵/);
assert.match(markdown, /JavaScriptCore 目标运行证据/);
assert.doesNotMatch(markdown, /V8\/JavaScriptCore 未具备真实适配类/);
assert.match(markdown, /人工验收/);
assert.match(markdown, /manifestFullMatrix/);
assert.match(markdown, /macOS 导出静态门禁/);
assert.match(markdown, /原生 QuickJS-ng 稳定性压力门禁/);
assert.match(markdown, /QuickJS-ng 内存采样/);
assert.match(markdown, /原生 QuickJS-ng soak 与内存趋势门禁/);
assert.match(markdown, /后续扩展|JavaScriptCore|iOS\/macOS/);
if (expectedFinalCommercialClosed) {
  assert.doesNotMatch(markdown, /不得声明完整最终商业级全平台闭合/);
} else {
  assert.match(markdown, /不得声明完整最终商业级全平台闭合/);
}
assert.match(markdown, /localVariables/);
assert.match(markdown, /nativeLocalsAvailable=true/);
assert.match(markdown, /args-and-locals-readonly-snapshot/);
assert.match(markdown, /editorPanelWatchSnapshot/);
assert.match(markdown, /watchExpressions/);
assert.match(markdown, /watchResults/);
assert.match(markdown, /editor-panel-watch-expression-snapshot/);
assert.match(markdown, /jsbradge-debug-profile-file-v1/);
assert.match(markdown, /jsbradge-debug-session-file-v1/);
assert.match(markdown, /debugConfig-and-watchResults/);
assert.ok(
  !boundary.claimPolicy.requiredFinalClosureEvidence.some(item => /manifest/i.test(item)),
  "manifest full matrix evidence is closed and must not remain in requiredFinalClosureEvidence.",
);
for (const blocker of expectedEvidenceBlockers) {
  assert.ok(
    boundary.claimPolicy.requiredFinalClosureEvidence.some(item => item.includes(blocker)),
    `required final closure evidence must name ${blocker}.`,
  );
}
const minigameTypedAbiRuntimeEvidenceRequirement = boundary.claimPolicy.requiredFinalClosureEvidence.find(
  item => item.includes("minigame-typed-abi-performance-report"),
);
if (minigameTypedAbiRuntimeEvidenceClosed) {
  assert.equal(
    minigameTypedAbiRuntimeEvidenceRequirement,
    undefined,
    "minigame typed ABI runtime evidence is closed and must not remain in requiredFinalClosureEvidence.",
  );
} else {
  assert.ok(minigameTypedAbiRuntimeEvidenceRequirement, "required final closure evidence must include minigame typed ABI runtime observation.");
  assert.match(minigameTypedAbiRuntimeEvidenceRequirement, /runtime-observed/);
  assert.match(minigameTypedAbiRuntimeEvidenceRequirement, /typed-abi-smoke-passed/);
  assert.match(minigameTypedAbiRuntimeEvidenceRequirement, /dispatcherBackend=web-wasm-typed-abi/);
}
const nativeV8TargetEvidenceRequirement = boundary.claimPolicy.requiredFinalClosureEvidence.find(
  item => item.includes("native-v8-target-evidence"),
);
if (v8TargetEvidenceReport.finalV8TargetEvidenceClosed) {
  assert.equal(nativeV8TargetEvidenceRequirement, undefined);
} else {
  assert.ok(nativeV8TargetEvidenceRequirement, "required final closure evidence must include native V8 target evidence.");
  assert.match(nativeV8TargetEvidenceRequirement, /dispatcherBackend=native-typed-binding/);
  assert.match(nativeV8TargetEvidenceRequirement, /typed binding smoke/);
}
if (v8TargetEvidenceReport.finalV8TargetEvidenceClosed) {
  assert.ok(
    !boundary.claimPolicy.requiredFinalClosureEvidence.some(item => item.includes("native-v8-target-evidence")),
    "V8 目标证据已闭合时，最终闭合必需证据不能继续要求 native-v8-target-evidence。",
  );
}
assert.doesNotMatch(markdown, /MVP|样板链路/);

console.log("商业验收边界清单回归门禁通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function uniqueList(items) {
  return Array.from(new Set(items.filter(Boolean)));
}
