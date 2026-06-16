#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const { createPackagedExecutableEvidence } = require(path.join(root, "tools", "packaged-executable-evidence.cjs"));
const {
  EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
  EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE,
  EXPECTED_PAPI_DISPATCH_SMOKE_OP,
  EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
  EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
} = require(path.join(root, "tools", "commercial-final-acceptance-report", "papi-dispatch-smoke-contract.cjs"));
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const reportJsonPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";
const reportMarkdownPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md";
const currentHead = gitHead();

assert.equal(
  packageJson.scripts["test:commercial-final-acceptance-report"],
  "npm run build && node tests/commercial-final-acceptance-report-regression.cjs",
);

const result = runGenerator();
assert.equal(result.status, 0, "最终商业验收报告必须能重新生成。");
const generatorOutput = `${result.stdout}\n${result.stderr}`;
assert.doesNotMatch(
  generatorOutput,
  /Native V8 target evidence report is not closed|final report will include native-v8-target-evidence as a blocker/i,
  "最终商业验收报告生成器的未闭合提示必须使用中文。",
);
const generatorSource = fs.readFileSync(generator, "utf8");
const selfSource = fs.readFileSync(__filename, "utf8");
assert.doesNotMatch(
  generatorSource,
  /Unsupported commercial boundary schema version|Final full-platform commercial closure must remain false|Commercial boundary must include sourceEvidence|Missing native export gate script|Native .* must|Web\/WASM .* must|Missing JSON evidence|report generation failed|check failed|target evidence report is not closed|Android V8 staging closes target launch only when/i,
  "最终商业验收报告生成器的用户可见诊断必须使用中文。",
);
assert.doesNotMatch(
  generatorSource,
  /Commercial final acceptance report is up to date|dist\/js-core\/js-runtime-backend\.js must export getNativeRuntimeBackendCapabilities/i,
  "最终商业验收报告生成器的检查输出和模块导出诊断必须使用中文。",
);
const englishCompletionPattern = new RegExp(["Commercial final acceptance report", "regression passed"].join("\\s+"), "i");
assert.doesNotMatch(
  selfSource,
  englishCompletionPattern,
  "最终商业验收报告回归门禁的完成输出必须使用中文。",
);

const report = readJson(reportJsonPath);
const markdown = fs.readFileSync(path.join(root, reportMarkdownPath), "utf8");
const finalReportText = `${JSON.stringify(report)}\n${markdown}`;
const mojibakePattern = createVisibleMojibakePattern();
const nativeV8TargetEvidenceClosed = report.nativeV8TargetEvidenceReport?.finalV8TargetEvidenceClosed === true;
const webWasmPapiRuntimeEvidenceClosed =
  report.computedFinalClosureReadiness?.gates?.webWasmPapiRuntimeEvidence?.closed === true;
const expectedFinalEvidenceBlockers = [
  ...(webWasmPapiRuntimeEvidenceClosed ? [] : ["web-wasm-papi-runtime-evidence"]),
  ...(nativeV8TargetEvidenceClosed ? [] : ["native-v8-target-evidence"]),
];
const expectedFinalBlockers = [...expectedFinalEvidenceBlockers];
const expectedCurrentScopeFinalClosed = expectedFinalBlockers.length === 0;
assert.doesNotMatch(finalReportText, mojibakePattern, "最终商业验收报告必须是可读中文，不能包含乱码。");
assert.doesNotMatch(finalReportText, /。；/, "最终商业验收报告不能出现中文句号后再接分号的拼接问题。");

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs");
assert.equal(report.boundarySource, "docs/project/commercial-acceptance-boundary.json");
assert.match(report.git.commit, /^[0-9a-f]{7,40}$/);
assert.equal(report.conclusion.currentBaselineReadyForManualAcceptance, true);
assert.equal(report.conclusion.finalFullPlatformCommercialClosed, expectedCurrentScopeFinalClosed);
assert.equal(report.conclusion.finalBlocker, expectedCurrentScopeFinalClosed ? "none" : "final-evidence-validation-required");
assert.deepEqual(report.conclusion.finalBlockers, expectedFinalBlockers);
assert.deepEqual(report.conclusion.finalEvidenceBlockers, expectedFinalEvidenceBlockers);
assert.deepEqual(report.conclusion.closedBaselinePlatforms, [
  "godot-editor",
  "wechat",
  "douyin",
  "windows",
  "android",
]);
assert.ok(report.computedFinalClosureReadiness, "final report must include computedFinalClosureReadiness.");
assert.equal(report.computedFinalClosureReadiness.finalCommercialEvidenceReady, expectedFinalEvidenceBlockers.length === 0);
assert.deepEqual(report.computedFinalClosureReadiness.blockingEvidence, expectedFinalEvidenceBlockers);
assert.equal(report.computedFinalClosureReadiness.gates.nativeRuntimeBackendDependencies.closed, true);
assert.equal(report.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed, nativeV8TargetEvidenceClosed);
assert.equal(report.computedFinalClosureReadiness.gates.nativeJscTargetEvidence.closed, false);
assert.equal(report.computedFinalClosureReadiness.gates.nativeRuntimeBackendImplementation.closed, true);
assert.equal(report.computedFinalClosureReadiness.gates.nativeGodotPapiDispatcher.closed, true);
const scriptLanguageReadinessGate = report.computedFinalClosureReadiness.gates.nativeScriptLanguageCommercialReport;
assert.ok(scriptLanguageReadinessGate, "final closure readiness must include native ScriptLanguage commercial report gate.");
assert.equal(scriptLanguageReadinessGate.id, "native-script-language-commercial-report");
assert.equal(scriptLanguageReadinessGate.closed, true);
assert.deepEqual(scriptLanguageReadinessGate.blocking, []);
const nativeRuntimeBuildToolchainGate = report.computedFinalClosureReadiness.gates.nativeRuntimeBuildToolchain;
assert.ok(nativeRuntimeBuildToolchainGate, "final closure readiness must include native runtime build toolchain gate.");
assert.equal(nativeRuntimeBuildToolchainGate.id, "native-runtime-build-toolchain");
assert.equal(nativeRuntimeBuildToolchainGate.closed, true);
assert.deepEqual(nativeRuntimeBuildToolchainGate.blocking, []);
const nativeRuntimeVariantStagingGate = report.computedFinalClosureReadiness.gates.nativeRuntimeVariantStaging;
assert.ok(nativeRuntimeVariantStagingGate, "final closure readiness must include native runtime variant staging gate.");
assert.equal(nativeRuntimeVariantStagingGate.id, "native-runtime-variant-staging");
assert.equal(nativeRuntimeVariantStagingGate.closed, true);
assert.deepEqual(nativeRuntimeVariantStagingGate.blocking, []);
assert.equal(report.computedFinalClosureReadiness.gates.webWasmCppDispatcher.closed, true);
assert.equal(report.computedFinalClosureReadiness.gates.nativeTargetPlatformEvidence.closed, false);
assert.deepEqual(report.computedFinalClosureReadiness.claimConsistency, {
  finalClaimAllowed: expectedCurrentScopeFinalClosed,
  evidenceReady: expectedFinalEvidenceBlockers.length === 0,
  consistent: true,
  reason: expectedCurrentScopeFinalClosed
    ? "evidence-ready-final-claim-enabled"
    : "evidence-not-ready-final-claim-disabled",
});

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
  "test:native-godot-papi-dispatcher",
  "test:godot-native-papi-dispatcher",
  "test:native-godot-papi-conformance",
  "test:web-wasm-cpp-dispatcher",
  "test:native-runtime-backend-dependencies",
  "test:native-runtime-variant-staging-report",
  "test:native-script-language-commercial-report",
  "test:native-v8-target-evidence",
  "test:native-jsc-target-evidence",
  "test:commercial-final-evidence-package",
  "test:commercial-final-closure-strict",
  "test:commercial-final-current-state",
  "test:commercial-final-android-v8-evidence-transfer",
  "test:commercial-final-apple-evidence-transfer",
  "validate:commercial-final-closure",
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
for (const artifactId of ["windows-executable", "windows-runtime", "android-apk"]) {
  const artifactEvidence = report.sourceEvidenceChecks.find(item => item.id === artifactId);
  assert.ok(artifactEvidence, `final report must include ${artifactId} evidence.`);
  assert.equal(artifactEvidence.details.kind, "native-artifact");
  assert.equal(typeof artifactEvidence.details.sizeBytes, "number");
  assert.match(artifactEvidence.details.sha256, /^[0-9a-f]{64}$/, `${artifactId} must include artifact SHA256.`);
}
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

assert.ok(Array.isArray(report.manualAcceptanceChecklist), "final report must include manualAcceptanceChecklist.");
assert.deepEqual(
  report.manualAcceptanceChecklist.map(item => `${item.id}:${item.platform}:${item.status}`),
  [
    "wechat-basketball:wechat:ready-for-recheck",
    "douyin-basketball:douyin:ready-for-recheck",
    "windows-basketball:windows:ready-for-recheck",
    "android-device-apk:android:ready-for-recheck",
  ],
);
for (const item of report.manualAcceptanceChecklist) {
  assert.ok(item.packageOrArtifact, `${item.id} must identify package or artifact.`);
  assert.ok(Array.isArray(item.steps) && item.steps.length >= 3, `${item.id} must include concrete manual steps.`);
  assert.ok(Array.isArray(item.expectedSignals) && item.expectedSignals.length >= 2, `${item.id} must include expected signals.`);
  assert.ok(Array.isArray(item.rejectIf) && item.rejectIf.length >= 1, `${item.id} must include rejection criteria.`);
}

for (const pendingId of ["ios-device", "macos-runner", "jsc-target-validation"]) {
  assert.ok(report.remainingWork.some(item => item.id === pendingId), `最终报告必须保留未闭合项：${pendingId}`);
}
assert.ok(
  report.remainingWork.some(item => item.id === "v8-target-validation") !== nativeV8TargetEvidenceClosed,
  "Windows/Android V8 目标证据闭合后，最终报告 remainingWork 不能继续保留 v8-target-validation。",
);
assert.ok(
  !report.remainingWork.some(item => item.id === "quickjs-vm-step-debugger"),
  "原生 locals 快照可用后，最终报告 remainingWork 不能继续保留 quickjs-vm-step-debugger。",
);
assert.ok(report.closedEvidence.quickjsVmStepDebugger, "最终报告必须包含 quickjsVmStepDebugger 已闭合证据。");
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
    ["v8", true, nativeV8TargetEvidenceClosed, "no-fallback", false, "present"],
    ["javascriptcore", true, false, "no-fallback", false, "present"],
  ],
);
const v8Capability = report.nativeRuntimeBackendCapabilities.find(item => item.engine === "v8");
assert.ok(v8Capability, "最终报告必须包含 V8 能力项。");
assert.match(v8Capability.reason, /Windows\/Android/);
assert.equal(v8Capability.commercialSelectable, nativeV8TargetEvidenceClosed);

assert.equal(report.nativeRuntimeBackendDependencyReport.finalCommercialDependencyClosed, true);
assert.deepEqual(report.nativeRuntimeBackendDependencyReport.blockingMissingEngines, []);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines["quickjs-ng"].commercialDependencyReady, true);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines.v8.commercialDependencyReady, true);
assert.equal(report.nativeRuntimeBackendDependencyReport.engines.javascriptcore.commercialDependencyReady, true);

assert.ok(report.nativeV8TargetEvidenceReport, "final report must include nativeV8TargetEvidenceReport.");
assert.equal(report.nativeV8TargetEvidenceReport.schemaVersion, 1);
assert.equal(
  report.nativeV8TargetEvidenceReport.generatedBy,
  "tools/native-v8-target-evidence/validate-evidence.cjs",
);
assert.equal(report.nativeV8TargetEvidenceReport.finalV8TargetEvidenceClosed, nativeV8TargetEvidenceClosed);
if (nativeV8TargetEvidenceClosed) {
  assert.equal(report.nativeV8TargetEvidenceReport.templateCheckOnly, false);
  assert.deepEqual(report.nativeV8TargetEvidenceReport.evidenceInputs, [
    ".generated-checks/native-v8-target-evidence/input/android.json",
    ".generated-checks/native-v8-target-evidence/input/windows.json",
  ]);
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.windows.closed, true);
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.windows.v8Sdk.provider, "puerts-backend-v8");
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.android.closed, true);
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.android.startupDiagnostics.runtimeBackend.engine, "v8");
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.android.tsDispatchSmoke.ok, true);
  assert.equal(
    report.nativeV8TargetEvidenceReport.platforms.android.tsDispatchSmoke.observedTsHandler,
    "BasketballController.onPointerPressed",
  );
} else {
  const v8FailureReasons = [
    report.nativeV8TargetEvidenceReport.error,
    report.nativeV8TargetEvidenceReport.platforms.windows.reason,
    report.nativeV8TargetEvidenceReport.platforms.android.reason,
    ...(Array.isArray(report.nativeV8TargetEvidenceReport.validationErrors)
      ? report.nativeV8TargetEvidenceReport.validationErrors.map(item => item.error)
      : []),
  ].filter(item => typeof item === "string" && item.length > 0);
  assert.ok(
    v8FailureReasons.length > 0 ||
      typeof report.nativeV8TargetEvidenceReport.error === "string" ||
      Array.isArray(report.nativeV8TargetEvidenceReport.validationErrors),
    "V8 未闭合报告必须保留可定位的失败原因。",
  );
  if (report.nativeV8TargetEvidenceReport.platforms.windows.closed === true) {
    assert.equal(report.nativeV8TargetEvidenceReport.platforms.windows.startupDiagnostics.runtimeBackend.engine, "v8");
    assert.equal(report.nativeV8TargetEvidenceReport.platforms.windows.tsDispatchSmoke.ok, true);
  } else {
    assert.equal(typeof report.nativeV8TargetEvidenceReport.platforms.windows.reason, "string");
  }
  assert.equal(report.nativeV8TargetEvidenceReport.platforms.android.closed, false);
  const androidV8Reason = String(report.nativeV8TargetEvidenceReport.platforms.android.reason || "");
  assert.ok(
    androidV8Reason.length > 0,
    "Android V8 未闭合时必须保留可定位的失败原因。",
  );
  if (Array.isArray(report.nativeV8TargetEvidenceReport.validationErrors)) {
    const androidValidationErrors = report.nativeV8TargetEvidenceReport.validationErrors.filter(item => item.platform === "android");
    if (androidValidationErrors.length > 0) {
      assert.ok(androidValidationErrors.some(item =>
        /apkRuntimeEntry\.apkSha256|sourceAudit\.sourceCommit|runtimeBackend|tsDispatchSmoke/.test(item.error),
      ));
    } else {
      assert.match(androidV8Reason, /Android V8|android/i);
    }
  }
}
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "native-v8-target-evidence" &&
  item.details.kind === "native-v8-target-evidence" &&
  item.details.gate === "test:native-v8-target-evidence" &&
  item.details.finalV8TargetEvidenceClosed === nativeV8TargetEvidenceClosed,
));

assert.ok(report.nativeJscTargetEvidenceReport, "final report must include nativeJscTargetEvidenceReport.");
assert.equal(report.nativeJscTargetEvidenceReport.schemaVersion, 1);
assert.equal(
  report.nativeJscTargetEvidenceReport.generatedBy,
  "tools/native-jsc-target-evidence/validate-evidence.cjs",
);
assert.equal(report.nativeJscTargetEvidenceReport.finalJscTargetEvidenceClosed, false);
assert.equal(report.nativeJscTargetEvidenceReport.platforms.ios.closed, false);
assert.equal(report.nativeJscTargetEvidenceReport.platforms.macos.closed, false);
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "native-jsc-target-evidence" &&
  item.details.kind === "native-jsc-target-evidence" &&
  item.details.gate === "test:native-jsc-target-evidence" &&
  item.details.finalJscTargetEvidenceClosed === false,
));

assert.ok(report.nativeRuntimeVariantStagingReport, "final report must include nativeRuntimeVariantStagingReport.");
assert.equal(report.nativeRuntimeVariantStagingReport.schemaVersion, 1);
assert.equal(
  report.nativeRuntimeVariantStagingReport.generatedBy,
  "tools/native-runtime-variant/generate-staging-report.cjs",
);
assert.equal(report.nativeRuntimeVariantStagingReport.finalTargetLaunchClosed, nativeV8TargetEvidenceClosed);
assert.deepEqual(
  report.nativeRuntimeVariantStagingReport.blockingEvidence,
  nativeV8TargetEvidenceClosed ? [] : ["v8-target-evidence-closed"],
);
assert.equal(report.nativeRuntimeVariantStagingReport.platforms.android.engine, "v8");
assert.equal(report.nativeRuntimeVariantStagingReport.platforms.android.stagingProjectReady, true);
assert.equal(report.nativeRuntimeVariantStagingReport.platforms.android.targetLaunchClosed, nativeV8TargetEvidenceClosed);
assert.equal(report.nativeRuntimeVariantStagingReport.platforms.android.targetEvidence.closed, nativeV8TargetEvidenceClosed);
const nativeRuntimeVariantStagingEvidence = report.sourceEvidenceChecks.find(item => item.id === "native-runtime-variant-staging");
assert.ok(nativeRuntimeVariantStagingEvidence, "final report must include native-runtime-variant-staging source evidence.");
assert.equal(nativeRuntimeVariantStagingEvidence.details.kind, "native-runtime-variant-staging");
assert.equal(nativeRuntimeVariantStagingEvidence.details.gate, "test:native-runtime-variant-staging-report");
assert.equal(nativeRuntimeVariantStagingEvidence.details.finalTargetLaunchClosed, nativeV8TargetEvidenceClosed);
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidEngine, "v8");
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidStagingProjectReady, true);
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidSelectionPolicy, "no-fallback");
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidFallbackAllowed, false);
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidFallbackApplied, false);
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidApkRuntimeEntryMatchesRuntimeArtifact, true);
assert.equal(nativeRuntimeVariantStagingEvidence.details.androidTargetLaunchClosed, nativeV8TargetEvidenceClosed);
assert.ok(report.automaticGatePlan.some(item => item.script === "test:native-runtime-variant-staging-report"));

assert.ok(report.nativeRuntimeBackendImplementationReport, "final report must include nativeRuntimeBackendImplementationReport.");
assert.equal(report.nativeRuntimeBackendImplementationReport.schemaVersion, 1);
assert.equal(
  report.nativeRuntimeBackendImplementationReport.generatedBy,
  "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs",
);
assert.equal(report.nativeRuntimeBackendImplementationReport.finalCommercialImplementationClosed, true);
assert.deepEqual(report.nativeRuntimeBackendImplementationReport.blockingMissingEngines, []);
assert.equal(report.nativeRuntimeBackendImplementationReport.engines["quickjs-ng"].commercialImplementationReady, true);
assert.equal(report.nativeRuntimeBackendImplementationReport.engines.v8.commercialImplementationReady, true);
assert.equal(report.nativeRuntimeBackendImplementationReport.engines.v8.implementationStatus, "implemented");
assert.deepEqual(report.nativeRuntimeBackendImplementationReport.engines.v8.missingEvidence, []);
assert.equal(report.nativeRuntimeBackendImplementationReport.engines.javascriptcore.commercialImplementationReady, true);
assert.equal(report.nativeRuntimeBackendImplementationReport.engines.javascriptcore.implementationStatus, "implemented");
assert.deepEqual(report.nativeRuntimeBackendImplementationReport.engines.javascriptcore.missingEvidence, []);
assert.ok(report.automaticGatePlan.some(item => item.script === "test:native-runtime-backend-implementation"));
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "native-runtime-backend-implementation" &&
  item.details.kind === "native-runtime-backend-implementation" &&
  item.details.gate === "test:native-runtime-backend-implementation" &&
  item.details.finalCommercialImplementationClosed === true,
));

assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "native-godot-papi-dispatcher" &&
  item.details.kind === "native-godot-papi-dispatcher" &&
  item.details.gate === "test:native-godot-papi-dispatcher" &&
  item.details.dispatcherBackend === "native-cpp" &&
  item.details.gdReferenceOnly === true &&
  item.details.commercialMainPathClosed === true,
));
assert.ok(report.sourceEvidenceChecks.some(item =>
  item.id === "web-wasm-cpp-dispatcher" &&
  item.details.kind === "web-wasm-cpp-dispatcher" &&
  item.details.gate === "test:web-wasm-cpp-dispatcher" &&
  item.details.dispatcherBackend === "web-wasm-cpp" &&
  item.details.embeddedJsEngineStarted === false &&
  item.details.commercialMainPathClosed === true,
));
assert.ok(report.automaticGatePlan.some(item => item.script === "test:native-papi-performance-report"));
assert.ok(report.automaticGatePlan.some(item => item.script === "test:web-wasm-papi-performance-report"));
const nativePapiPerformanceEvidence = report.sourceEvidenceChecks.find(item => item.id === "native-papi-performance-report");
assert.ok(nativePapiPerformanceEvidence, "final report must include native PAPI performance report evidence.");
assert.equal(nativePapiPerformanceEvidence.path, ".generated-checks/native-papi-performance/native-papi-performance-report.json");
assert.equal(nativePapiPerformanceEvidence.details.kind, "native-papi-performance-report");
assert.equal(nativePapiPerformanceEvidence.details.gate, "test:native-papi-performance-report");
assert.equal(nativePapiPerformanceEvidence.details.runtimeKind, "embedded-js");
assert.equal(nativePapiPerformanceEvidence.details.runtimeBackend, "quickjs-ng");
assert.equal(nativePapiPerformanceEvidence.details.dispatcherBackend, "native-cpp");
assert.equal(nativePapiPerformanceEvidence.details.finalCommercialClaimAllowed, false);
assert.equal(nativePapiPerformanceEvidence.details.sourceCommit, currentHead);
assert.equal(typeof nativePapiPerformanceEvidence.details.avgDispatchMs, "number");
assert.equal(typeof nativePapiPerformanceEvidence.details.peakMemory, "number");
assert.ok(nativePapiPerformanceEvidence.details.dispatchCount >= 2000);
const webWasmPapiPerformanceEvidence = report.sourceEvidenceChecks.find(item => item.id === "web-wasm-papi-performance-report");
assert.ok(webWasmPapiPerformanceEvidence, "final report must include web-wasm PAPI performance report evidence.");
assert.equal(webWasmPapiPerformanceEvidence.path, ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json");
assert.equal(webWasmPapiPerformanceEvidence.details.kind, "web-wasm-papi-performance-report");
assert.equal(webWasmPapiPerformanceEvidence.details.gate, "test:web-wasm-papi-performance-report");
assert.equal(webWasmPapiPerformanceEvidence.details.runtimeKind, "minigame-host");
assert.equal(webWasmPapiPerformanceEvidence.details.dispatcherBackend, "web-wasm-cpp");
assert.equal(webWasmPapiPerformanceEvidence.details.finalCommercialClaimAllowed, false);
assert.equal(webWasmPapiPerformanceEvidence.details.sourceCommit, currentHead);
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.wechat.runtimeBackend, "wechat-jsvm");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.wechat.requiredSmoke.op, "papi.node.get");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.wechat.requiredSmoke.target, "BasketballController");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.wechat.metrics.elapsedMsFieldInstrumented, true);
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.wechat.metrics.elapsedMsObserved, true);
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.douyin.runtimeBackend, "douyin-jsvm");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.douyin.requiredSmoke.op, "papi.node.get");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.douyin.requiredSmoke.target, "BasketballController");
assert.equal(webWasmPapiPerformanceEvidence.details.platforms.douyin.metrics.elapsedMsFieldInstrumented, true);
assert.equal(
  typeof webWasmPapiPerformanceEvidence.details.runtimeObservationClosed,
  "boolean",
  "final report must expose whether both mini-game web-wasm-cpp runtime samples were observed.",
);
assert.ok(
  report.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence,
  "final closure readiness must contain a dedicated web-wasm-cpp runtime evidence gate.",
);
assert.equal(
  report.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence.id,
  "web-wasm-papi-runtime-evidence",
);
assert.equal(
  report.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence.closed,
  webWasmPapiRuntimeEvidenceClosed,
);
if (webWasmPapiRuntimeEvidenceClosed) {
  assert.deepEqual(report.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence.blocking, []);
  assert.equal(report.computedFinalClosureReadiness.blockingEvidence.includes("web-wasm-papi-runtime-evidence"), false);
  assert.equal(report.conclusion.finalEvidenceBlockers.includes("web-wasm-papi-runtime-evidence"), false);
  assert.equal(report.conclusion.finalBlockers.includes("web-wasm-papi-runtime-evidence"), false);
} else {
  assert.deepEqual(report.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence.blocking, ["douyin"]);
  assert.ok(report.computedFinalClosureReadiness.blockingEvidence.includes("web-wasm-papi-runtime-evidence"));
  assert.ok(report.conclusion.finalEvidenceBlockers.includes("web-wasm-papi-runtime-evidence"));
  assert.ok(report.conclusion.finalBlockers.includes("web-wasm-papi-runtime-evidence"));
}

const nativeScriptLanguageCommercialEvidence = report.sourceEvidenceChecks.find(item => item.id === "native-script-language-commercial-report");
assert.ok(nativeScriptLanguageCommercialEvidence, "final report must include native ScriptLanguage commercial evidence.");
assert.equal(
  nativeScriptLanguageCommercialEvidence.path,
  ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json",
);
assert.equal(nativeScriptLanguageCommercialEvidence.details.kind, "native-script-language-commercial-report");
assert.equal(nativeScriptLanguageCommercialEvidence.details.gate, "test:native-script-language-commercial-report");
assert.equal(nativeScriptLanguageCommercialEvidence.details.sourceCommit, currentHead);
assert.equal(nativeScriptLanguageCommercialEvidence.details.finalScriptLanguageCommercialBaselineClosed, true);
assert.equal(nativeScriptLanguageCommercialEvidence.details.finalGodotJsFullParityClosed, false);
assert.equal(
  nativeScriptLanguageCommercialEvidence.details.mainPath,
  "TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> Native Godot PAPI Dispatcher -> Godot",
);
assert.equal(
  nativeScriptLanguageCommercialEvidence.details.scriptResourceSlot.componentFallbackAllowed,
  false,
);
assert.equal(nativeScriptLanguageCommercialEvidence.details.nativePapiMainPath.dispatcherBackend, "native-cpp");
assert.equal(
  nativeScriptLanguageCommercialEvidence.details.remainingGaps.includes("android-v8-target-evidence"),
  !nativeV8TargetEvidenceClosed,
  "Windows/Android V8 target evidence closed 后，ScriptLanguage 商业报告不能继续把 Android V8 列为 GodotJS/Puerts 剩余差距。",
);
assert.ok(
  nativeScriptLanguageCommercialEvidence.details.remainingGaps.includes("ios-macos-jsc-target-evidence"),
  "ScriptLanguage commercial report must keep iOS/macOS JSC target evidence as a remaining GodotJS/Puerts parity gap.",
);
assert.equal(
  nativeScriptLanguageCommercialEvidence.details.remainingGaps.includes("godotjs-editor-repl-runtime"),
  false,
  "Editor REPL runtime has target evidence and must not remain listed as an open GodotJS parity gap.",
);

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

const tmpEvidenceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-final-native-evidence-"));
const iosArtifactPath = path.join(tmpEvidenceRoot, "JsBradge.ipa");
const macosArtifactPath = path.join(tmpEvidenceRoot, "JsBradge.zip");
writeZipFixture(iosArtifactPath, [
  ["Payload/JsBradge.app/JsBradge", machoThin(0x0100000c)],
]);
writeZipFixture(macosArtifactPath, [
  ["JsBradge.app/Contents/MacOS/JsBradge", machoFat([0x01000007, 0x0100000c])],
]);
const iosArtifactSha256 = sha256File(iosArtifactPath);
const macosArtifactSha256 = sha256File(macosArtifactPath);
const startupLogPath = path.join(tmpEvidenceRoot, "jsbradge-startup.log");
const startupSummaryLine = "[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-cpp";
const tsSmokeLine = "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed";
fs.writeFileSync(startupLogPath, `target launch\n${startupSummaryLine}\n${tsSmokeLine}\n${EXPECTED_PAPI_DISPATCH_SMOKE_LOG_LINE}\n`, "utf8");
const evidenceDir = path.join(tmpEvidenceRoot, "evidence");
fs.mkdirSync(evidenceDir);
writeJson(path.join(evidenceDir, "ios.json"), nativeTargetEvidence({
  platform: "ios",
  artifactKind: "ipa",
  exportCommand: "npm run test:godot-ios-embedded-export",
  targetArchitecture: "arm64",
  artifactPath: iosArtifactPath,
  artifactSha256: iosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "physical-device",
  model: "iPhone target fixture",
  osVersion: "iOS 18.0",
  runner: "macOS target runner",
}));
writeJson(path.join(evidenceDir, "macos.json"), nativeTargetEvidence({
  platform: "macos",
  artifactKind: "zip",
  exportCommand: "npm run test:godot-macos-embedded-export",
  targetArchitecture: "universal",
  artifactPath: macosArtifactPath,
  artifactSha256: macosArtifactSha256,
  startupLogPath,
  startupSummaryLine,
  deviceKind: "target-machine",
  model: "Mac target fixture",
  osVersion: "macOS 15.0",
  runner: "macOS target runner",
}));

const realEvidenceResult = runGenerator({
  JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR: evidenceDir,
});
assert.equal(realEvidenceResult.status, 0, realEvidenceResult.stderr || realEvidenceResult.stdout);
const realEvidenceReport = readJson(reportJsonPath);
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.templateCheckOnly, false);
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.finalNativeTargetEvidenceClosed, true);
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.ios.closed, true);
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.ios.targetArchitecture, "arm64");
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.ios.papiDispatchSmoke.dispatcherBackend, "native-cpp");
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.ios.papiDispatchSmoke.op, "papi.node.get");
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.macos.closed, true);
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.macos.targetArchitecture, "universal");
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.macos.papiDispatchSmoke.dispatcherBackend, "native-cpp");
assert.equal(realEvidenceReport.nativeTargetPlatformEvidenceReport.platforms.macos.papiDispatchSmoke.op, "papi.node.get");
assert.equal(
  realEvidenceReport.conclusion.finalFullPlatformCommercialClosed,
  expectedCurrentScopeFinalClosed,
  "iOS/macOS 目标证据不纳入本轮最终商业级验证范围；当前范围闭合只由当前范围证据决定。",
);

const fakeDependencyRoot = path.join(tmpEvidenceRoot, "native-dependencies");
fs.mkdirSync(path.join(fakeDependencyRoot, "v8", "include"), { recursive: true });
fs.mkdirSync(path.join(fakeDependencyRoot, "v8", "win64", "lib"), { recursive: true });
fs.mkdirSync(path.join(fakeDependencyRoot, "v8", "android", "arm64-v8a"), { recursive: true });
fs.mkdirSync(path.join(fakeDependencyRoot, "jsc", "JavaScriptCore.framework"), { recursive: true });
fs.writeFileSync(path.join(fakeDependencyRoot, "v8", "include", "v8.h"), "// fixture v8 header\n", "utf8");
fs.writeFileSync(path.join(fakeDependencyRoot, "v8", "include", "libplatform.h"), "// fixture v8 libplatform header\n", "utf8");
fs.writeFileSync(path.join(fakeDependencyRoot, "v8", "include", "v8-inspector.h"), "// fixture v8 inspector header\n", "utf8");
writeCoffArchiveFixture(path.join(fakeDependencyRoot, "v8", "win64", "lib", "v8.dll.lib"), 0x8664);
writeArElfFixture(path.join(fakeDependencyRoot, "v8", "android", "arm64-v8a", "libv8_monolith.a"), 0xb7);
fs.mkdirSync(path.join(fakeDependencyRoot, "jsc", "JavaScriptCore.framework", "Headers"), { recursive: true });
fs.writeFileSync(path.join(fakeDependencyRoot, "jsc", "JavaScriptCore.framework", "Headers", "JavaScriptCore.h"), "// fixture jsc header\n", "utf8");
fs.writeFileSync(path.join(fakeDependencyRoot, "jsc", "JavaScriptCore.framework", "Headers", "JSContextRef.h"), "// fixture jsc context header\n", "utf8");
writeMachOFatFixture(path.join(fakeDependencyRoot, "jsc", "JavaScriptCore.framework", "JavaScriptCore"), [0x01000007, 0x0100000c]);
const dependencyEvidenceResult = runGenerator({
  JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS: fakeDependencyRoot,
});
assert.equal(dependencyEvidenceResult.status, 0, dependencyEvidenceResult.stderr || dependencyEvidenceResult.stdout);
const dependencyEvidenceReport = readJson(reportJsonPath);
assert.equal(dependencyEvidenceReport.nativeRuntimeBackendDependencyReport.engines.v8.dependencyStatus, "present");
assert.equal(dependencyEvidenceReport.nativeRuntimeBackendDependencyReport.engines.v8.requiredTargets.windowsX64.dependencyStatus, "present");
assert.equal(dependencyEvidenceReport.nativeRuntimeBackendDependencyReport.engines.v8.requiredTargets.androidArm64.dependencyStatus, "present");
assert.equal(dependencyEvidenceReport.nativeRuntimeBackendDependencyReport.engines.javascriptcore.dependencyStatus, "present");
assertBackendCapability(dependencyEvidenceReport.nativeRuntimeBackendCapabilities, "v8", {
  dependencyStatus: "present",
  implemented: true,
  commercialSelectable: nativeV8TargetEvidenceClosed,
});
assertBackendCapability(dependencyEvidenceReport.nativeRuntimeBackendCapabilities, "javascriptcore", {
  dependencyStatus: "present",
  implemented: true,
  commercialSelectable: false,
});
assert.ok(
  dependencyEvidenceReport.remainingWork.some(item => item.id === "v8-target-validation") !== nativeV8TargetEvidenceClosed,
  "Windows/Android V8 目标证据闭合后，remainingWork 不能继续保留 V8 目标验证项。",
);
assert.ok(
  dependencyEvidenceReport.remainingWork.some(item => item.id === "jsc-target-validation"),
  "JSC 实现和依赖存在不等于 Apple 目标 runner 验收闭合。",
);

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
  id: "native-cpp-papi-dispatcher-main-path",
  status: "closed-current-platform-baseline",
  gate: "test:native-godot-papi-dispatcher",
  evidenceIncludes: ["TS -> Native JS Runtime -> C++ Godot PAPI Dispatcher -> Godot", "gd-reference"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "web-wasm-cpp-dispatcher-main-path",
  status: "closed-current-platform-baseline",
  gate: "test:web-wasm-cpp-dispatcher",
  evidenceIncludes: ["TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct", "WebPapiDispatcher"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "ios-target-validation",
  status: "not-closed",
  gate: "manual:ios-device",
  evidenceIncludes: ["deferred-out-of-current-final-scope"],
  remainingActionIncludes: ["iOS 目标设备"],
});
assertRequirementAudit(report.requirementAudit, {
  id: "macos-target-validation",
  status: "not-closed",
  gate: "test:godot-macos-embedded-export",
  evidenceIncludes: ["deferred-out-of-current-final-scope"],
  remainingActionIncludes: ["macOS runner"],
});
assert.ok(
  report.requirementAudit.some(item => item.id === "v8-target-validation") !== nativeV8TargetEvidenceClosed,
  "Windows/Android V8 目标证据闭合后，requirementAudit 不能继续保留 v8-target-validation。",
);
if (!nativeV8TargetEvidenceClosed) {
  assertRequirementAudit(report.requirementAudit, {
    id: "v8-target-validation",
    status: "not-closed",
    gate: "test:native-v8-runtime",
    remainingActionIncludes: ["dispatcherBackend=native-cpp", "PAPI dispatch smoke", "papi.node.get"],
  });
}
assertRequirementAudit(report.requirementAudit, {
  id: "jsc-target-validation",
  status: "not-closed",
  gate: "test:native-javascriptcore-runtime",
  evidenceIncludes: ["deferred-out-of-current-final-scope"],
  remainingActionIncludes: ["iOS/macOS runner", "JavaScriptCore"],
});

assert.match(markdown, /# 最终商业验收报告/);
assert.match(markdown, /最终阻断项列表/);
assert.doesNotMatch(markdown, /ios-device-validation-required/);
assert.doesNotMatch(markdown, /macos-runner-validation-required/);
assert.doesNotMatch(markdown, /v8-backend-implementation-required/);
assert.match(markdown, /## 商业要求逐项审计/);
assert.match(markdown, /minigame-host-jsvm-runtime/);
assert.match(markdown, /typescript-business-logic-owner/);
assert.match(markdown, /editor-debugger-profile-session/);
assert.match(markdown, /native-quickjs-runtime-windows-android/);
assert.match(markdown, /ios-target-validation/);
assert.match(markdown, /macos-target-validation/);
if (nativeV8TargetEvidenceClosed) {
  assert.doesNotMatch(markdown, /v8-target-validation/);
} else {
  assert.match(markdown, /v8-target-validation/);
  assert.match(markdown, /dispatcherBackend=native-cpp/);
  assert.match(markdown, /PAPI dispatch smoke/);
  assert.match(markdown, /papi\.node\.get/);
}
assert.match(markdown, /jsc-target-validation/);
assert.match(markdown, /当前商业基线证据范围/);
assert.match(markdown, /当前基线仅作为证据状态/);
assert.doesNotMatch(markdown, /当前可通知人工验收范围|当前基线可验收/);
assert.match(markdown, /已闭合证据/);
assert.match(markdown, /manifestFullMatrix/);
assert.match(markdown, /macos-static-export-gate/);
assert.match(markdown, /test:js-runtime-backend-contract/);
assert.match(markdown, /macOS 导出静态门禁/);
assert.match(markdown, /原生 QuickJS-ng 稳定性压力门禁/);
assert.match(markdown, /QuickJS-ng 内存采样/);
assert.match(markdown, /原生 QuickJS-ng soak 与内存趋势门禁/);
if (expectedCurrentScopeFinalClosed) {
  assert.match(markdown, /iOS\/macOS/);
} else {
  assert.match(markdown, /不得通知最终验收/);
}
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
assert.match(markdown, /最终证据闭合计算/);
assert.match(markdown, new RegExp(`finalCommercialEvidenceReady=${expectedFinalEvidenceBlockers.length === 0}`));
for (const blocker of expectedFinalEvidenceBlockers) {
  assert.match(markdown, new RegExp(escapeRegExp(blocker)));
}
assert.match(markdown, /native-runtime-backend-dependencies/);
assert.match(markdown, /native-runtime-backend-implementation/);
assert.match(markdown, /native-godot-papi-dispatcher/);
assert.match(markdown, /web-wasm-cpp-dispatcher/);
assert.match(markdown, /native-papi-performance-report/);
assert.match(markdown, /web-wasm-papi-performance-report/);
assert.match(markdown, /native-script-language-commercial-report/);
assert.match(markdown, /Godot ScriptLanguage 商业证据报告/);
assert.match(markdown, /TS -> C\+\+ ScriptLanguage\/ScriptInstance -> Native JS Runtime -> Native Godot PAPI Dispatcher -> Godot/);
assert.match(markdown, /componentFallbackAllowed=false/);
assert.match(markdown, /avgDispatchMs/);
assert.match(markdown, /peakMemory/);
assert.match(markdown, /elapsedMs/);
assert.match(markdown, /不替代真机 FPS/);
assert.match(markdown, /TS -> Native JS Runtime -> C\+\+ Godot PAPI Dispatcher -> Godot/);
assert.match(markdown, /TS -> 宿主 JSVM -> Web\/WASM C\+\+ Dispatcher -> Godot WebGL direct/);
assert.match(markdown, /native-jsc-target-evidence/);
assert.match(markdown, /native-target-platform-evidence/);
assert.match(markdown, /Android V8 装配/);
assert.match(markdown, new RegExp(`finalTargetLaunchClosed=${nativeV8TargetEvidenceClosed}`));
assert.match(markdown, /native-v8-target-evidence 报告/);
assert.doesNotMatch(markdown, /## Native Runtime Variant Staging/);
assert.doesNotMatch(markdown, /Android V8 staging closes target launch only when/);
assert.doesNotMatch(markdown, /target-launch-log and ts-dispatch-smoke remain required/);
assert.match(markdown, /## 原生 runtime 可复现构建工具链/);
assert.match(markdown, /test:native-runtime-build-toolchain/);
assert.match(markdown, /reproducibleNativeBuildReady/);
assert.match(markdown, /artifactsFreshAgainstSources/);
assert.match(markdown, /V8.*present/);
assert.match(markdown, /JavaScriptCore/);
assert.match(markdown, /jsc-target-validation/);
assert.match(markdown, /javascriptcore/);
assert.match(markdown, /no-fallback/);
assert.doesNotMatch(markdown, /QuickJS VM 源码行级暂停\/单步和完整局部变量树仍是调试器增强项/);
assert.doesNotMatch(markdown, /MVP|业务.*fallback|渲染.*fallback|validation fallback/);
assert.doesNotMatch(markdown, mojibakePattern, "最终商业验收 Markdown 不能包含可见乱码。");

const restoreDefaultResult = runGenerator();
assert.equal(restoreDefaultResult.status, 0, restoreDefaultResult.stderr || restoreDefaultResult.stdout);
const restoredDefaultReport = readJson(reportJsonPath);
assert.deepEqual(restoredDefaultReport.computedFinalClosureReadiness.blockingEvidence, expectedFinalEvidenceBlockers);
assert.equal(restoredDefaultReport.nativeRuntimeBackendDependencyReport.finalCommercialDependencyClosed, true);
assert.deepEqual(restoredDefaultReport.nativeRuntimeBackendDependencyReport.blockingMissingEngines, []);

console.log("最终商业验收报告回归门禁通过。");

function runGenerator(env = {}) {
  const result = childProcess.spawnSync(process.execPath, [generator], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  return result;
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function nativeTargetEvidence(options) {
  return {
    schemaVersion: 1,
    templateOnly: false,
    platform: options.platform,
    artifactKind: options.artifactKind,
    exportCommand: options.exportCommand,
    targetArchitecture: options.targetArchitecture,
    artifact: {
      path: options.artifactPath,
      sha256: options.artifactSha256,
    },
    packagedExecutable: createPackagedExecutableEvidence({
      platform: options.platform,
      artifactPath: options.artifactPath,
    }),
    startupDiagnostics: {
      launchMode: "target-launch",
      runtimeBackend: {
        engine: "quickjs-ng",
        runtimeKind: "embedded-js",
      },
      dispatcherBackend: "native-cpp",
    },
    tsDispatchSmoke: {
      ok: true,
      event: "basketball-shoot",
      observedTsHandler: "BasketballController.onPointerPressed",
    },
    papiDispatchSmoke: {
      ok: true,
      dispatcherBackend: EXPECTED_PAPI_DISPATCH_SMOKE_BACKEND,
      op: EXPECTED_PAPI_DISPATCH_SMOKE_OP,
      target: EXPECTED_PAPI_DISPATCH_SMOKE_TARGET,
      result: EXPECTED_PAPI_DISPATCH_SMOKE_RESULT,
    },
    logEvidence: {
      startupLogPath: options.startupLogPath,
      summaryLine: options.startupSummaryLine,
    },
    manualDevice: {
      deviceKind: options.deviceKind,
      model: options.model,
      osVersion: options.osVersion,
      runner: options.runner,
    },
    targetLaunch: {
      command: options.platform === "ios" ? "xcrun" : "/usr/bin/open",
      args: options.platform === "ios"
        ? ["devicectl", "device", "process", "launch", "--device", "fixture-ios-device", "com.jsbradge.fixture"]
        : ["-W", "/tmp/JsBradge.app"],
      cwd: tmpEvidenceRoot,
      timeoutMs: options.platform === "ios" ? 120000 : 60000,
    },
    sourceAudit: {
      schemaVersion: 1,
      collectedBy: "tools/native-target-platform-evidence/collect-evidence.cjs",
      collectedAt: "2026-06-09T00:00:00.000Z",
      collectorCommand: "node tools/native-target-platform-evidence/collect-evidence.cjs",
      artifactSha256: sha256File(options.artifactPath),
      startupLogSha256: sha256File(options.startupLogPath),
      startupLogBytes: fs.statSync(options.startupLogPath).size,
      sourceCommit: currentHead,
    },
  };
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function gitHead() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

function writeZipFixture(filePath, entries) {
  const chunks = [];
  for (const [name, data] of entries) {
    const nameBuffer = Buffer.from(name);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(0, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    header.writeUInt16LE(0, 28);
    chunks.push(header, nameBuffer, data);
  }
  fs.writeFileSync(filePath, Buffer.concat(chunks));
}

function machoThin(cpuType) {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32LE(0xfeedfacf, 0);
  buffer.writeUInt32LE(cpuType, 4);
  return buffer;
}

function machoFat(cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  return header;
}

function assertBackendCapability(capabilities, engine, expected) {
  const capability = capabilities.find(item => item.engine === engine);
  assert.ok(capability, `native runtime backend capabilities must include ${engine}`);
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(capability[key], value, `${engine}.${key}`);
  }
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

function writeArElfFixture(file, machine) {
  const elf = Buffer.alloc(64);
  elf.writeUInt8(0x7f, 0);
  elf.write("ELF", 1, "ascii");
  elf.writeUInt8(2, 4);
  elf.writeUInt8(1, 5);
  elf.writeUInt16LE(machine, 18);
  const name = Buffer.from("v8.o/           ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(elf.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, elf]));
}

function writeCoffArchiveFixture(file, machine) {
  const coff = Buffer.alloc(20);
  coff.writeUInt16LE(machine, 0);
  coff.writeUInt16LE(1, 2);
  const name = Buffer.from("v8.obj/         ");
  const header = Buffer.alloc(60, " ");
  name.copy(header, 0);
  Buffer.from("0           ").copy(header, 16);
  Buffer.from("0     ").copy(header, 28);
  Buffer.from("0     ").copy(header, 34);
  Buffer.from("100644  ").copy(header, 40);
  Buffer.from(String(coff.length).padEnd(10, " ")).copy(header, 48);
  Buffer.from("`\n").copy(header, 58);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("!<arch>\n"), header, coff]));
}

function writeMachOFatFixture(file, cpuTypes) {
  const header = Buffer.alloc(8 + cpuTypes.length * 20);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(cpuTypes.length, 4);
  for (let index = 0; index < cpuTypes.length; index += 1) {
    const offset = 8 + index * 20;
    header.writeUInt32BE(cpuTypes[index], offset);
    header.writeUInt32BE(0, offset + 4);
    header.writeUInt32BE(0, offset + 8);
    header.writeUInt32BE(0, offset + 12);
    header.writeUInt32BE(0, offset + 16);
  }
  fs.writeFileSync(file, header);
}
