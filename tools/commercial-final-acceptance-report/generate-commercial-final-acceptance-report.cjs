#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  FINAL_COMMERCIAL_BLOCKERS,
  validateCommercialManifest,
} = require("../../mini-game-host/shared-sdk/commercial-manifest.js");
const { withUtf8Bom } = require("./utf8-bom.cjs");
const {
  COMPARISON_JSON_RELATIVE,
  createPuertsGodotJsComparison,
  writePuertsGodotJsComparison,
} = require("./generate-puerts-godotjs-comparison.cjs");

const root = path.resolve(__dirname, "..", "..");
const boundaryPath = "docs/project/commercial-acceptance-boundary.json";
const outputDir = ".generated-checks/commercial-final-acceptance";
const outputJsonPath = path.join(outputDir, "commercial-final-acceptance-report.json");
const outputMarkdownPath = path.join(outputDir, "commercial-final-acceptance-report.md");
const nativeDependencyReportPath = ".generated-checks/native-runtime-backend-dependencies/native-runtime-backend-dependencies.json";
const nativeImplementationReportPath = ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json";
const nativeBuildToolchainReportPath = ".generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json";
const nativeRuntimeVariantStagingReportPath = ".generated-checks/native-runtime-variant/native-runtime-variant-staging-report.json";
const nativeScriptLanguageCommercialReportPath = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json";
const nativeTypedBindingPerformanceReportPath = ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json";
const minigameTypedAbiPerformanceReportPath = ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json";
const nativeV8TargetEvidenceDefaultReportPath = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";
const nativeV8TargetEvidenceTemplateCheckReportPath = ".generated-checks/native-v8-target-evidence/template-check/native-v8-target-evidence-report.json";
let nativeV8TargetEvidenceReportPath = nativeV8TargetEvidenceDefaultReportPath;
const nativeJscTargetEvidenceDefaultReportPath = ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json";
const nativeJscTargetEvidenceTemplateCheckReportPath = ".generated-checks/native-jsc-target-evidence/template-check/native-jsc-target-evidence-report.json";
let nativeJscTargetEvidenceReportPath = nativeJscTargetEvidenceDefaultReportPath;
const nativeTargetEvidenceDefaultReportPath = ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json";
const nativeTargetEvidenceTemplateCheckReportPath = ".generated-checks/native-target-platform-evidence/template-check/native-target-platform-evidence-report.json";
let nativeTargetEvidenceReportPath = nativeTargetEvidenceDefaultReportPath;
const packageJson = readJson("package.json");
let boundary = readJson(boundaryPath);

main().catch(error => {
  console.error(error);
  process.exit(1);
});

async function main() {
  refreshNativeRuntimeBackendDependencyReport();
  refreshNativeRuntimeBackendImplementationReport();
  refreshNativeRuntimeBuildToolchainReport();
  refreshNativeRuntimeVariantStagingReport();
  refreshNativeScriptLanguageCommercialReport();
  refreshNativeTypedBindingPerformanceReport();
  refreshMinigameTypedAbiPerformanceReport();
  refreshCommercialReleasePackage();
  refreshCommercialPackageSizeReport();
  refreshNativeV8TargetEvidenceReport();
  refreshNativeJscTargetEvidenceReport();
  refreshNativeTargetPlatformEvidenceReport();
  refreshCommercialAcceptanceBoundary();
  boundary = readJson(boundaryPath);
  const nativeRuntimeBackendCapabilities = await loadNativeRuntimeBackendCapabilities();
  const nativeRuntimeBackendDependencyReport = readJson(nativeDependencyReportPath);
  const nativeRuntimeBackendImplementationReport = readJson(nativeImplementationReportPath);
  const nativeRuntimeBuildToolchainReport = readJson(nativeBuildToolchainReportPath);
  const nativeRuntimeVariantStagingReport = readJson(nativeRuntimeVariantStagingReportPath);
  const nativeScriptLanguageCommercialReport = readJson(nativeScriptLanguageCommercialReportPath);
  const nativeTypedBindingPerformanceReport = readJson(nativeTypedBindingPerformanceReportPath);
  const minigameTypedAbiPerformanceReport = readJson(minigameTypedAbiPerformanceReportPath);
  const nativeV8TargetEvidenceReport = readJson(nativeV8TargetEvidenceReportPath);
  const nativeJscTargetEvidenceReport = readJson(nativeJscTargetEvidenceReportPath);
  const nativeTargetPlatformEvidenceReport = readJson(nativeTargetEvidenceReportPath);
  const report = createReport(
    nativeRuntimeBackendCapabilities,
    nativeRuntimeBackendDependencyReport,
    nativeRuntimeBackendImplementationReport,
    nativeRuntimeBuildToolchainReport,
    nativeRuntimeVariantStagingReport,
    nativeScriptLanguageCommercialReport,
    nativeTypedBindingPerformanceReport,
    minigameTypedAbiPerformanceReport,
    nativeV8TargetEvidenceReport,
    nativeJscTargetEvidenceReport,
    nativeTargetPlatformEvidenceReport,
  );
  const comparison = createPuertsGodotJsComparison({
    root,
    finalReport: report,
  });
  report.puertsGodotJsComparison = {
    path: COMPARISON_JSON_RELATIVE,
    closed: comparison.closed,
    finalClaimAllowed: comparison.finalClaimAllowed,
    blockers: comparison.blockers,
  };
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const comparisonJson = `${JSON.stringify(comparison, null, 2)}\n`;
  const markdown = withUtf8Bom(renderMarkdown(report));

  if (process.argv.includes("--check")) {
    assertFresh(outputJsonPath, json);
    assertFresh(outputMarkdownPath, markdown);
    assertFresh(COMPARISON_JSON_RELATIVE, comparisonJson);
    console.log("最终商业验收报告已是最新。");
  } else {
    fs.mkdirSync(path.join(root, outputDir), { recursive: true });
    fs.writeFileSync(path.join(root, outputJsonPath), json, "utf8");
    fs.writeFileSync(path.join(root, outputMarkdownPath), markdown, "utf8");
    writePuertsGodotJsComparison({ root, comparison });
    console.log(`已生成最终商业验收报告：${outputJsonPath}`);
    console.log(`已生成最终商业验收报告：${outputMarkdownPath}`);
  }
}

function createReport(
  nativeRuntimeBackendCapabilities,
  nativeRuntimeBackendDependencyReport,
  nativeRuntimeBackendImplementationReport,
  nativeRuntimeBuildToolchainReport,
  nativeRuntimeVariantStagingReport,
  nativeScriptLanguageCommercialReport,
  nativeTypedBindingPerformanceReport,
  minigameTypedAbiPerformanceReport,
  nativeV8TargetEvidenceReport,
  nativeJscTargetEvidenceReport,
  nativeTargetPlatformEvidenceReport,
) {
  validateBoundary();
  const mergedNativeRuntimeBackendCapabilities = mergeNativeRuntimeBackendEvidenceStatus(
    nativeRuntimeBackendCapabilities,
    nativeRuntimeBackendDependencyReport,
    nativeV8TargetEvidenceReport,
    nativeJscTargetEvidenceReport,
  );

  const sourceEvidenceChecks = [
    inspectWechatManifest(boundary.sourceEvidence.wechatPackageManifest),
    inspectDouyinManifest(boundary.sourceEvidence.douyinPackageManifest),
    inspectReleaseSummary("wechat-commercial-release-summary", boundary.sourceEvidence.wechatCommercialReleaseSummary),
    inspectReleaseSummary("douyin-commercial-release-summary", boundary.sourceEvidence.douyinCommercialReleaseSummary),
    inspectNativeArtifact("windows-executable", boundary.sourceEvidence.nativeArtifacts.windowsExecutable),
    inspectNativeArtifact("windows-runtime", boundary.sourceEvidence.nativeArtifacts.windowsRuntime),
    inspectNativeArtifact("android-apk", boundary.sourceEvidence.nativeArtifacts.androidApk),
    inspectNativeRuntimeBackendImplementationReport(nativeRuntimeBackendImplementationReport),
    inspectNativeScriptLanguageCommercialReport(nativeScriptLanguageCommercialReport),
    inspectNativeTypedBindingPerformanceReport(nativeTypedBindingPerformanceReport),
    inspectMinigameTypedAbiPerformanceReport(minigameTypedAbiPerformanceReport),
    inspectExportGate("macos-static-export-gate", boundary.sourceEvidence.nativeExportGates.macosStaticGate, {
      runner: "current-host",
      status: "static-gate-available",
    }),
    inspectExportGate("macos-target-export-gate", boundary.sourceEvidence.nativeExportGates.macosTargetExportGate, {
      runner: "macos-required",
      status: "pending-target-runner",
    }),
    inspectNativeRuntimeBuildToolchainReport(nativeRuntimeBuildToolchainReport),
    inspectNativeRuntimeVariantStagingReport(nativeRuntimeVariantStagingReport),
    inspectNativeV8TargetEvidenceReport(nativeV8TargetEvidenceReport),
    inspectNativeJscTargetEvidenceReport(nativeJscTargetEvidenceReport),
    inspectNativeTargetEvidenceReport(nativeTargetPlatformEvidenceReport),
  ];
  const computedFinalClosureReadiness = computeFinalClosureReadiness(
    nativeRuntimeBackendDependencyReport,
    nativeRuntimeBackendImplementationReport,
    nativeV8TargetEvidenceReport,
    nativeJscTargetEvidenceReport,
    nativeTargetPlatformEvidenceReport,
    sourceEvidenceChecks,
  );
  const finalEvidenceBlockers = computedFinalClosureReadiness.blockingEvidence;
  const finalBlocker = finalEvidenceBlockers.length > 0
    ? "final-evidence-validation-required"
    : boundary.finalCommercialBlocker;
  const finalBlockers = buildFinalBlockers(boundary, finalEvidenceBlockers);
  const remainingWork = buildRemainingWork(boundary.notClosed, computedFinalClosureReadiness);

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs",
    boundarySource: boundaryPath,
    git: {
      branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
      commit: git(["rev-parse", "HEAD"]),
      workingTreeClean: git(["status", "--short"]) === "",
    },
    conclusion: {
      currentBaselineReadyForManualAcceptance: boundary.claimPolicy.canClaimCurrentCommercialBaseline,
      finalFullPlatformCommercialClosed: boundary.claimPolicy.canClaimFinalFullPlatformCommercialClosure,
      finalBlocker,
      finalBlockers,
      finalEvidenceBlockers,
      closedBaselinePlatforms: boundary.currentCommercialBaselineClosedPlatforms,
      allowedClaim:
        boundary.claimPolicy.canClaimFinalFullPlatformCommercialClosure
          ? "微信、抖音、Godot 编辑器、Windows、Android 当前范围最终商业级闭合可复核；iOS/macOS 和 JavaScriptCore 作为后续扩展，不纳入本轮最终商业级验证范围。"
          : "微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可复核；当前范围仍有阻断项时不得通知最终验收。",
    },
    automaticGatePlan: buildAutomaticGatePlan(),
    closedEvidence: boundary.closedEvidence,
    sourceEvidenceChecks,
    nativeRuntimeBackendCapabilities: mergedNativeRuntimeBackendCapabilities,
    nativeRuntimeBackendDependencyReport,
    nativeRuntimeBackendImplementationReport,
    nativeRuntimeBuildToolchainReport,
    nativeRuntimeVariantStagingReport,
    nativeTypedBindingPerformanceReport,
    minigameTypedAbiPerformanceReport,
    nativeV8TargetEvidenceReport,
    nativeJscTargetEvidenceReport,
    nativeTargetPlatformEvidenceReport,
    computedFinalClosureReadiness,
    requirementAudit: buildRequirementAudit(sourceEvidenceChecks),
    manualAcceptance: boundary.manualAcceptance,
    manualAcceptanceChecklist: buildManualAcceptanceChecklist(sourceEvidenceChecks),
    remainingWork,
    requiredFinalClosureEvidence: boundary.claimPolicy.requiredFinalClosureEvidence,
  };
}

function refreshCommercialAcceptanceBoundary() {
  const result = childProcess.spawnSync(
    process.execPath,
    ["tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs"],
    {
      cwd: root,
      encoding: "utf8",
      env: process.env,
    },
  );
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error("商业验收边界清单生成失败。");
  }
}

function computeFinalClosureReadiness(
  nativeRuntimeBackendDependencyReport,
  nativeRuntimeBackendImplementationReport,
  nativeV8TargetEvidenceReport,
  nativeJscTargetEvidenceReport,
  nativeTargetPlatformEvidenceReport,
  sourceEvidenceChecks,
) {
  const nativeScriptLanguageCommercial = findSourceEvidence(sourceEvidenceChecks, "native-script-language-commercial-report");
  const nativeRuntimeBuildToolchain = findSourceEvidence(sourceEvidenceChecks, "native-runtime-build-toolchain");
  const nativeRuntimeVariantStaging = findSourceEvidence(sourceEvidenceChecks, "native-runtime-variant-staging");
  const nativeTypedBindingPerformance = findSourceEvidence(sourceEvidenceChecks, "native-typed-binding-performance-report");
  const minigameTypedAbiPerformance = findSourceEvidence(sourceEvidenceChecks, "minigame-typed-abi-performance-report");
  const missingMinigameTypedAbiRuntimeObservations =
    minigameTypedAbiPerformance.details.missingRuntimeObservationPlatforms || [];
  const nativeScriptLanguageCommercialClosed = nativeScriptLanguageCommercial.details.finalScriptLanguageCommercialBaselineClosed === true &&
    nativeScriptLanguageCommercial.details.scriptResourceSlot?.componentFallbackAllowed === false &&
    nativeScriptLanguageCommercial.details.nativeTypedBindingMainPath?.dispatcherBackend === "native-typed-binding";
  const nativeRuntimeBuildToolchainClosed = nativeRuntimeBuildToolchain.details.reproducibleNativeBuildReady === true &&
    nativeRuntimeBuildToolchain.details.toolchainReady === true &&
    nativeRuntimeBuildToolchain.details.artifactsFreshAgainstSources === true;
  const nativeRuntimeVariantStagingClosed = nativeRuntimeVariantStaging.details.androidEngine === "v8" &&
    nativeRuntimeVariantStaging.details.androidStagingProjectReady === true &&
    nativeRuntimeVariantStaging.details.androidSelectionPolicy === "no-fallback" &&
    nativeRuntimeVariantStaging.details.androidFallbackAllowed === false &&
    nativeRuntimeVariantStaging.details.androidFallbackApplied === false &&
    nativeRuntimeVariantStaging.details.androidRuntimeArtifactExists === true &&
    nativeRuntimeVariantStaging.details.androidApkExists === true &&
    nativeRuntimeVariantStaging.details.androidApkRuntimeEntryMatchesRuntimeArtifact === true;
  const gates = {
    nativeRuntimeBackendDependencies: {
      id: "native-runtime-backend-dependencies",
      closed: nativeRuntimeBackendDependencyReport.finalCommercialDependencyClosed === true,
      blocking: nativeRuntimeBackendDependencyReport.blockingMissingEngines ?? [],
    },
    nativeRuntimeBackendImplementation: {
      id: "native-runtime-backend-implementation",
      closed: nativeRuntimeBackendImplementationReport.finalCommercialImplementationClosed === true,
      blocking: nativeRuntimeBackendImplementationReport.blockingMissingEngines ?? [],
    },
    nativeScriptLanguageCommercialReport: {
      id: "native-script-language-commercial-report",
      closed: nativeScriptLanguageCommercialClosed,
      blocking: nativeScriptLanguageCommercialClosed ? [] : ["scriptlanguage-commercial-baseline"],
    },
    nativeRuntimeBuildToolchain: {
      id: "native-runtime-build-toolchain",
      closed: nativeRuntimeBuildToolchainClosed,
      blocking: nativeRuntimeBuildToolchainClosed
        ? []
        : nativeRuntimeBuildToolchain.details.blockingReasons ?? ["native-runtime-build-toolchain"],
    },
    nativeRuntimeVariantStaging: {
      id: "native-runtime-variant-staging",
      closed: nativeRuntimeVariantStagingClosed,
      blocking: nativeRuntimeVariantStagingClosed ? [] : ["android-v8-no-fallback-staging"],
    },
    nativeTypedBindingPerformanceReport: {
      id: "native-typed-binding-performance-report",
      closed: nativeTypedBindingPerformance.details.dispatcherBackend === "native-typed-binding" &&
        nativeTypedBindingPerformance.details.typedAvgDispatchMs < nativeTypedBindingPerformance.details.baselinePapiAvgDispatchMs,
      blocking: nativeTypedBindingPerformance.details.dispatcherBackend === "native-typed-binding" &&
        nativeTypedBindingPerformance.details.typedAvgDispatchMs < nativeTypedBindingPerformance.details.baselinePapiAvgDispatchMs
          ? []
          : ["native-typed-binding-performance-report"],
    },
    minigameTypedAbiPerformanceReport: {
      id: "minigame-typed-abi-performance-report",
      closed: minigameTypedAbiPerformance.details.dispatcherBackend === "web-wasm-typed-abi" &&
        minigameTypedAbiPerformance.details.runtimeObservationClosed === true,
      blocking: minigameTypedAbiPerformance.details.dispatcherBackend === "web-wasm-typed-abi" &&
        minigameTypedAbiPerformance.details.runtimeObservationClosed === true
        ? []
        : missingMinigameTypedAbiRuntimeObservations,
    },
    nativeV8TargetEvidence: {
      id: "native-v8-target-evidence",
      closed: nativeV8TargetEvidenceReport.finalV8TargetEvidenceClosed === true,
      blocking: Object.entries(nativeV8TargetEvidenceReport.platforms ?? {})
        .filter(([, platform]) => !platform.closed)
        .map(([platform]) => platform),
    },
    nativeJscTargetEvidence: {
      id: "native-jsc-target-evidence",
      closed: nativeJscTargetEvidenceReport.finalJscTargetEvidenceClosed === true,
      requiredForCurrentFinal: false,
      scope: "excluded-ios-macos-currently-unavailable",
      blocking: Object.entries(nativeJscTargetEvidenceReport.platforms ?? {})
        .filter(([, platform]) => !platform.closed)
        .map(([platform]) => platform),
    },
    nativeTargetPlatformEvidence: {
      id: "native-target-platform-evidence",
      closed: nativeTargetPlatformEvidenceReport.finalNativeTargetEvidenceClosed === true,
      requiredForCurrentFinal: false,
      scope: "excluded-ios-macos-currently-unavailable",
      blocking: Object.entries(nativeTargetPlatformEvidenceReport.platforms ?? {})
        .filter(([, platform]) => !platform.closed)
        .map(([platform]) => platform),
    },
  };
  const blockingEvidence = Object.values(gates)
    .filter(gate => gate.requiredForCurrentFinal !== false && !gate.closed)
    .map(gate => gate.id);
  const evidenceReady = blockingEvidence.length === 0;
  const finalClaimAllowed = boundary.claimPolicy.canClaimFinalFullPlatformCommercialClosure === true;

  return {
    finalCommercialEvidenceReady: evidenceReady,
    blockingEvidence,
    gates,
    claimConsistency: {
      finalClaimAllowed,
      evidenceReady,
      consistent: !(finalClaimAllowed && !evidenceReady),
      reason: describeClaimConsistency(finalClaimAllowed, evidenceReady),
    },
    claimPolicyStillControlsFinalClosure: true,
  };
}

function describeClaimConsistency(finalClaimAllowed, evidenceReady) {
  if (finalClaimAllowed && evidenceReady) return "evidence-ready-final-claim-enabled";
  if (!finalClaimAllowed && !evidenceReady) return "evidence-not-ready-final-claim-disabled";
  if (!finalClaimAllowed && evidenceReady) return "evidence-ready-final-claim-disabled-by-policy";
  return "final-claim-enabled-without-evidence";
}

function buildFinalBlockers(boundaryModel, finalEvidenceBlockers) {
  const staticNonEvidenceBlockers = Array.isArray(boundaryModel.finalCommercialPlatformBlockers)
    ? boundaryModel.finalCommercialPlatformBlockers
    : FINAL_COMMERCIAL_BLOCKERS;
  return uniqueList([
    ...finalEvidenceBlockers,
    ...staticNonEvidenceBlockers,
  ]);
}

function buildRemainingWork(items, computedFinalClosureReadiness) {
  return items.filter(item => {
    if (item.id === "v8-target-validation") {
      return computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed !== true;
    }
    if (item.id === "jsc-target-validation") {
      return computedFinalClosureReadiness.gates.nativeJscTargetEvidence.closed !== true;
    }
    return true;
  });
}

function mergeNativeRuntimeBackendEvidenceStatus(capabilities, dependencyReport, nativeV8TargetEvidenceReport, nativeJscTargetEvidenceReport) {
  return capabilities.map(capability => {
    const dependency = dependencyReport.engines && dependencyReport.engines[capability.engine];
    const dependencyStatus = dependency?.dependencyStatus ?? capability.dependencyStatus;
    const baseCapability = {
      ...capability,
      dependencyStatus,
    };
    if (!dependency || !dependency.dependencyStatus) {
      return baseCapability;
    }
    if (capability.engine === "v8" && nativeV8TargetEvidenceReport.finalV8TargetEvidenceClosed === true) {
      return {
        ...baseCapability,
        commercialSelectable: true,
        reason: "V8 原生运行时后端实现、Puerts backend-v8 依赖证据、Windows/Android V8 目标证据均已闭合；可在 no-fallback 策略下选择。",
      };
    }
    if (capability.engine === "javascriptcore" && nativeJscTargetEvidenceReport.finalJscTargetEvidenceClosed === true) {
      return {
        ...baseCapability,
        commercialSelectable: true,
        reason: "JavaScriptCore 原生运行时后端实现、Apple framework 依赖证据、iOS/macOS 目标证据均已闭合；可在 no-fallback 策略下选择。",
      };
    }
    return baseCapability;
  });
}

function validateBoundary() {
  if (boundary.schemaVersion !== 1) {
    throw new Error("不支持的商业边界 schemaVersion。");
  }
  if (typeof boundary.finalCommercialClosed !== "boolean") {
    throw new Error("商业边界 finalCommercialClosed 必须是布尔值。");
  }
  const blockersClosed = (boundary.finalCommercialBlockers || []).length === 0;
  if (boundary.finalCommercialClosed !== blockersClosed) {
    throw new Error("商业边界 finalCommercialClosed 必须与 finalCommercialBlockers 保持一致。");
  }
  if (!boundary.sourceEvidence) {
    throw new Error("商业边界必须包含 sourceEvidence。");
  }
}

function buildAutomaticGatePlan() {
  const requiredScripts = [
    "test:commercial-acceptance-boundary",
    "test:commercial",
    "test:cross-platform-commercial-acceptance-regression",
    "test:cross-platform-commercial-acceptance",
    "test:js-runtime-backend-contract",
    "test:godot-ts-commercial-dev-workflow",
    "test:godot-ts-editor-debugger-commercial",
    "test:godot-ts-debugger-editor-panel",
    "test:native-script-language-commercial-report",
    "test:native-typed-binding-runtime",
    "test:minigame-typed-abi",
    "test:native-typed-binding-performance-report",
    "test:minigame-typed-abi-performance-report",
    "test:commercial-no-papi-hotpath",
    "test:native-runtime-backend-dependencies",
    "test:native-runtime-backend-implementation",
    "test:native-runtime-build-toolchain",
    "test:native-runtime-variant-staging-report",
    "test:native-v8-target-evidence",
    "test:native-jsc-target-evidence",
    "test:commercial-final-evidence-package",
    "test:commercial-final-closure-strict",
    "test:commercial-final-current-state",
    "test:commercial-final-android-v8-evidence-transfer",
    "test:commercial-final-apple-evidence-transfer",
    "validate:commercial-final-closure",
    "test:macos-embedded-runtime",
    "test:godot-native-runtime-stability",
    "test:godot-native-runtime-soak",
    "test:native-target-platform-evidence",
  ];
  const fromBoundary = new Map(boundary.automaticGates.map(gate => [gate.script, gate]));

  return requiredScripts.map(script => {
    if (!packageJson.scripts[script]) {
      throw new Error(`最终商业验收报告缺少package.json 脚本：${script}`);
    }
    const gate = fromBoundary.get(script);
    return {
      script,
      command: `npm run ${script}`,
      source: gate ? "commercial-acceptance-boundary" : "final-acceptance-report",
      scope: gate?.scope ?? describeSupplementalGate(script),
      evidence: gate?.evidence ?? "最终商业验收报告补充门禁。",
    };
  });
}

function describeSupplementalGate(script) {
  switch (script) {
    case "test:commercial-acceptance-boundary":
      return "商业验收边界清单与真实证据绑。";
    case "test:commercial":
      return "商业包边界、Godot API 边界、项目文档状态和 TypeScript 构建";
    case "test:cross-platform-commercial-acceptance-regression":
      return "跨平台商业总门禁的脚本结构回归";
    case "test:commercial-final-current-state":
      return "干净工作区下的最终商业当前状态门禁，确认最终报告、阻断诊断和证据交接包绑定当前提。";
    case "test:commercial-final-android-v8-evidence-transfer":
      return "Android V8 目标证据交接包门禁，确认 runner、环境模板、执行手册、最终报告和 hash 清单可搬运到 primaryAbi=x86_64 和 Android V8 目标设备或模拟器环境；native bridge 不能替代 x86_64 runtime 证据";
    case "test:commercial-final-apple-evidence-transfer":
      return "Apple 目标证据交接包门禁，确认 runner、环境模板、执行手册、最终报告和 hash 清单可搬运到真实 Apple 目标环境";
    case "validate:commercial-final-closure":
      return "最终商业级闭合声明门禁，只允许在 finalFullPlatformCommercialClosed=true 且 finalBlockers=[] 时通过";
    default:
      return "商业验收补充门禁";
  }
}

async function loadNativeRuntimeBackendCapabilities() {
  const moduleUrl = pathToFileURL(path.join(root, "dist", "js-core", "js-runtime-backend.js")).href;
  const runtimeBackendModule = await import(moduleUrl);
  if (typeof runtimeBackendModule.getNativeRuntimeBackendCapabilities !== "function") {
    throw new Error("dist/js-core/js-runtime-backend.js 必须导出 getNativeRuntimeBackendCapabilities。");
  }
  return runtimeBackendModule.getNativeRuntimeBackendCapabilities().map(capability => ({
    engine: capability.engine,
    implemented: capability.implemented,
    commercialSelectable: capability.commercialSelectable,
    selectionPolicy: capability.selectionPolicy,
    fallbackAllowed: capability.fallbackAllowed,
    defaultEngine: capability.defaultEngine === true,
    dependencyProbe: capability.dependencyProbe ?? "native-runtime-backend-dependencies",
    dependencyGate: capability.dependencyGate ?? "test:native-runtime-backend-dependencies",
    dependencyStatus: capability.dependencyStatus ?? (capability.engine === "quickjs-ng" ? "present" : "missing"),
    reason: capability.reason ?? "",
  }));
}

function buildRequirementAudit(sourceEvidenceChecks) {
  const wechatManifest = findSourceEvidence(sourceEvidenceChecks, "wechat-package-manifest");
  const douyinManifest = findSourceEvidence(sourceEvidenceChecks, "douyin-package-manifest");
  const windowsRuntime = findSourceEvidence(sourceEvidenceChecks, "windows-runtime");
  const androidApk = findSourceEvidence(sourceEvidenceChecks, "android-apk");
  const macosTargetGate = findSourceEvidence(sourceEvidenceChecks, "macos-target-export-gate");
  const nativeTypedBindingPerformance = findSourceEvidence(sourceEvidenceChecks, "native-typed-binding-performance-report");
  const minigameTypedAbiPerformance = findSourceEvidence(sourceEvidenceChecks, "minigame-typed-abi-performance-report");
  const v8TargetEvidence = findSourceEvidence(sourceEvidenceChecks, "native-v8-target-evidence");
  const v8TargetEvidenceClosed = v8TargetEvidence.details.finalV8TargetEvidenceClosed === true;
  const iosPending = findRemainingWork("ios-device");
  const macosPending = findRemainingWork("macos-runner");
  const v8Pending = v8TargetEvidenceClosed ? null : findRemainingWork("v8-target-validation");
  const jscPending = findRemainingWork("jsc-target-validation");

  return [
    {
      id: "minigame-host-jsvm-runtime",
      status: "closed-current-platform-baseline",
      gate: "test:cross-platform-commercial-acceptance",
      evidence: [
        `微信 runtime=${wechatManifest.details.runtimeEngine}`,
        `抖音 runtime=${douyinManifest.details.runtimeEngine}`,
        `微信渲染=${wechatManifest.details.renderStrategy}`,
        `抖音渲染=${douyinManifest.details.renderStrategy}`,
        `主场景=${wechatManifest.details.mainScene}`,
      ].join("。"),
      manualEvidence: joinManualEvidence(["wechat-basketball", "douyin-basketball"]),
      remainingAction: "无，当前微信/抖音商业基线已闭合；完整最终闭合仍受 iOS/macOS 目标证据和 Apple JavaScriptCore 目标证据限制。",
    },
    {
      id: "typescript-business-logic-owner",
      status: "closed-current-platform-baseline",
      gate: "test:godot-ts-commercial-dev-workflow",
      evidence: [
        `微信 ${formatDetails(wechatManifest.details, ["scriptBusinessOwner", "mainScene"])}`,
        `抖音 ${formatDetails(douyinManifest.details, ["scriptBusinessOwner", "mainScene"])}`,
        "篮球人工验收确认点击投篮进入 Godot/TS 链路，无小游戏侧业务重绘。",
      ].join("。"),
      manualEvidence: joinManualEvidence(["wechat-basketball", "douyin-basketball", "windows-basketball", "android-device-apk"]),
      remainingAction: "无，当前基线业务脚本归属为 TypeScript。",
    },
    {
      id: "godot-editor-ts-node-attachment",
      status: "closed-current-platform-baseline",
      gate: "test:godot-ts-commercial-dev-workflow",
      evidence: "真实 Godot API dump、TS 脚本槽位、Inspector exports、原生导出和工具链门禁覆盖编辑器节点挂载链路。",
      manualEvidence: "Godot 编辑器列入当前闭合平台基线。",
      remainingAction: "无，当前编辑器 TS 节点挂载商业基线已闭合。",
    },
    {
      id: "editor-debugger-profile-session",
      status: "closed-current-platform-baseline",
      gate: "test:godot-ts-debugger-editor-panel",
      evidence: [
        trimTerminalChinesePunctuation(boundary.closedEvidence.editorPanelWatchSnapshot.evidence),
        `Profile schema=${boundary.closedEvidence.editorPanelWatchSnapshot.profileFileSchema}`,
        `Session schema=${boundary.closedEvidence.editorPanelWatchSnapshot.sessionFileSchema}`,
      ].join("。"),
      manualEvidence: "调试 Profile/Session 文件能力由自动门禁验证，供团队复现和人工排查使用。",
      remainingAction: "无，当前编辑器调试 Profile/Session 商业基线已闭合；不等同于 V8 inspector 级协议。",
    },
    {
      id: "native-quickjs-runtime-windows-android",
      status: "closed-current-platform-baseline",
      gate: "test:godot-native-runtime-soak",
      evidence: [
        `Windows runtime=${windowsRuntime.path}`,
        `Android APK=${androidApk.path}`,
        "原生 backend 为 quickjs-ng，稳定性与 soak 门禁覆盖 dispatch、异常隔离、GC、reload 和内存趋势。",
      ].join("。"),
      manualEvidence: joinManualEvidence(["windows-basketball", "android-device-apk"]),
      remainingAction: "无，当前 Windows/Android QuickJS-ng 商业基线已闭合。",
    },
    {
      id: "native-typed-binding-main-path",
      status: "closed-current-platform-baseline",
      gate: "test:native-typed-binding-runtime",
      evidence: [
        "TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall",
        `dispatcherBackend=${nativeTypedBindingPerformance.details.dispatcherBackend}`,
        `typedAvgDispatchMs=${nativeTypedBindingPerformance.details.typedAvgDispatchMs}`,
        `baselinePapiAvgDispatchMs=${nativeTypedBindingPerformance.details.baselinePapiAvgDispatchMs}`,
      ].join("。"),
      manualEvidence: "原生/编辑器主路径由自动门禁和 Godot headless runtime snapshot 验证。",
      remainingAction: "无，当前原生/编辑器商业主路径已切到 native-typed-binding；gd-reference 仅用于一致性对照和诊断。",
    },
    {
      id: "minigame-typed-abi-main-path",
      status: "closed-current-platform-baseline",
      gate: "test:minigame-typed-abi",
      evidence: [
        "TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct",
        `dispatcherBackend=${minigameTypedAbiPerformance.details.dispatcherBackend}`,
        `wechatRuntimeObserved=${minigameTypedAbiPerformance.details.platforms.wechat.runtimeObserved}`,
        `douyinRuntimeObserved=${minigameTypedAbiPerformance.details.platforms.douyin.runtimeObserved}`,
      ].join("。"),
      manualEvidence: joinManualEvidence(["wechat-basketball", "douyin-basketball"]),
      remainingAction: "无，当前小游戏热路径进入 web-wasm-typed-abi；平台 adapter 只作为宿主 JSVM 回调薄胶水。",
    },
    {
      id: "ios-target-validation",
      status: "not-closed",
      gate: "manual:ios-device",
      evidence: `${iosPending.status}：${iosPending.reason}`,
      manualEvidence: "尚无 iOS 目标设备验收记录。",
      remainingAction: "需要 iOS 目标设备完成导出、启动、日志诊断和 smoke 验收。",
    },
    {
      id: "macos-target-validation",
      status: "not-closed",
      gate: "test:godot-macos-embedded-export",
      evidence: `${macosTargetGate.details.status}：${macosPending.status}：${macosPending.reason}`,
      manualEvidence: "尚无 macOS 目标机启动验收记录。",
      remainingAction: "需要 macOS runner 或目标机执行导出、启动、日志诊断和 smoke 验收。",
    },
    ...(v8TargetEvidenceClosed ? [] : [{
      id: "v8-target-validation",
      status: "not-closed",
      gate: "test:native-v8-runtime",
      evidence: `${v8Pending.status}：${v8Pending.reason}`,
      manualEvidence: "V8 后端适配类、selector 和 Puerts backend-v8 依赖已有门禁；尚无 Android V8 x86_64 目标运行、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke 验收记录。",
      remainingAction: "需要补齐 Windows/Android V8 目标构建、启动日志、dispatcherBackend=native-typed-binding、TS dispatch smoke、typed binding smoke 和调试一致性证据；当前重点是 Android V8 x86_64 target evidence。",
    }]),
    {
      id: "jsc-target-validation",
      status: "not-closed",
      gate: "test:native-javascriptcore-runtime",
      evidence: `${jscPending.status}：${jscPending.reason}`,
      manualEvidence: "尚无 Apple 目标 runner 上的 JavaScriptCore 后端构建、启动和 TS dispatch smoke 验收记录。",
      remainingAction: "需要在 iOS/macOS runner 上执行 JavaScriptCore 目标构建、启动日志诊断、dispatcherBackend=native-typed-binding 证明和 TS dispatch smoke。",
    },
  ];
}

function inspectWechatManifest(relativePath) {
  const manifest = readJson(relativePath);
  assertEqual(manifest.runtimeBackend?.kind, "minigame-host", "WeChat runtime backend kind");
  assertEqual(manifest.runtimeBackend?.engine, "wechat-jsvm", "WeChat runtime engine");
  assertEqual(manifest.runtimeBackend?.embeddedJsEngineIncluded, false, "WeChat embedded JS engine flag");
  assertEqual(manifest.scriptBusinessOwner, "typescript", "WeChat script business owner");
  assertEqual(manifest.renderStrategy, "godot-webgl-direct", "WeChat render strategy");
  validateCommercialManifest(manifest.commercialManifest);

  return {
    id: "wechat-package-manifest",
    path: relativePath,
    exists: true,
    details: {
      kind: "minigame-package-manifest",
      runtimeKind: manifest.runtimeBackend.kind,
      runtimeEngine: manifest.runtimeBackend.engine,
      scriptBusinessOwner: manifest.scriptBusinessOwner,
      renderStrategy: manifest.renderStrategy,
      mainScene: manifest.godot?.mainScene,
      commercialManifest: manifest.commercialManifest.currentPlatformCommercialBaselineClosed
        ? "closed-current-platform-baseline"
        : "not-closed",
    },
  };
}

function inspectDouyinManifest(relativePath) {
  const manifest = readJson(relativePath);
  assertEqual(manifest.runtimeBackend?.kind, "minigame-host", "Douyin runtime backend kind");
  assertEqual(manifest.runtimeBackend?.engine, "douyin-jsvm", "Douyin runtime engine");
  assertEqual(manifest.runtimeBackend?.embeddedJsEngineIncluded, false, "Douyin embedded JS engine flag");
  assertEqual(manifest.scriptBusinessOwner, "typescript", "Douyin script business owner");
  assertEqual(manifest.godot?.renderStrategy?.mode, "godot-webgl-direct", "Douyin render strategy");
  validateCommercialManifest(manifest.commercialManifest);

  return {
    id: "douyin-package-manifest",
    path: relativePath,
    exists: true,
    details: {
      kind: "minigame-package-manifest",
      runtimeKind: manifest.runtimeBackend.kind,
      runtimeEngine: manifest.runtimeBackend.engine,
      scriptBusinessOwner: manifest.scriptBusinessOwner,
      renderStrategy: manifest.godot.renderStrategy.mode,
      mainScene: manifest.godot?.mainScene,
      commercialManifest: manifest.commercialManifest.currentPlatformCommercialBaselineClosed
        ? "closed-current-platform-baseline"
        : "not-closed",
    },
  };
}

function inspectReleaseSummary(id, relativePath) {
  const summary = readJson(relativePath);
  assertEqual(summary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0, `${id} finalCommercialClosed`);
  assertEqual(JSON.stringify(summary.blockers), JSON.stringify(FINAL_COMMERCIAL_BLOCKERS), `${id} blockers`);

  return {
    id,
    path: relativePath,
    exists: true,
    details: {
      kind: "commercial-release-summary",
      finalCommercialClosed: summary.finalCommercialClosed,
      blockers: summary.blockers,
    },
  };
}

function inspectNativeArtifact(id, relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`缺少原生产物：${relativePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(`原生产物无效：${relativePath}`);
  }

  return {
    id,
    path: relativePath,
    exists: true,
    details: {
      kind: "native-artifact",
      sizeBytes: stat.size,
      sha256: sha256File(absolutePath),
    },
  };
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function inspectExportGate(id, script, details) {
  if (!packageJson.scripts[script]) {
    throw new Error(`缺少原生导出门禁脚本：${script}`);
  }
  return {
    id,
    path: `package.json#/scripts/${script}`,
    exists: true,
    details: {
      kind: "native-export-gate",
      command: `npm run ${script}`,
      ...details,
    },
  };
}

function inspectNativeTargetEvidenceReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生目标平台证据报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-target-platform-evidence/validate-evidence.cjs") {
    throw new Error("原生目标平台证据报告必须由 validate-evidence.cjs 生成。");
  }
  if (!report.platforms || !report.platforms.ios || !report.platforms.macos) {
    throw new Error("原生目标平台证据报告必须包含 ios 和 macos 平台摘要。");
  }

  return {
    id: "native-target-platform-evidence",
    path: nativeTargetEvidenceReportPath,
    exists: true,
    details: {
      kind: "native-target-platform-evidence",
      gate: "test:native-target-platform-evidence",
      finalNativeTargetEvidenceClosed: report.finalNativeTargetEvidenceClosed,
      iosClosed: report.platforms.ios.closed,
      macosClosed: report.platforms.macos.closed,
      templateCheckOnly: report.templateCheckOnly === true,
    },
  };
}

function inspectNativeV8TargetEvidenceReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生 V8 目标证据报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-v8-target-evidence/validate-evidence.cjs") {
    throw new Error("原生 V8 目标证据报告必须由 validate-evidence.cjs 生成。");
  }
  if (!report.platforms || !report.platforms.windows || !report.platforms.android) {
    throw new Error("原生 V8 目标证据报告必须包含 windows 和 android 平台摘要。");
  }

  return {
    id: "native-v8-target-evidence",
    path: nativeV8TargetEvidenceReportPath,
    exists: true,
    details: {
      kind: "native-v8-target-evidence",
      gate: "test:native-v8-target-evidence",
      finalV8TargetEvidenceClosed: report.finalV8TargetEvidenceClosed,
      windowsClosed: report.platforms.windows.closed,
      androidClosed: report.platforms.android.closed,
      templateCheckOnly: report.templateCheckOnly === true,
    },
  };
}

function inspectNativeJscTargetEvidenceReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生 JSC 目标证据报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-jsc-target-evidence/validate-evidence.cjs") {
    throw new Error("原生 JSC 目标证据报告必须由 validate-evidence.cjs 生成。");
  }
  if (!report.platforms || !report.platforms.ios || !report.platforms.macos) {
    throw new Error("原生 JSC 目标证据报告必须包含 ios 和 macos 平台摘要。");
  }

  return {
    id: "native-jsc-target-evidence",
    path: nativeJscTargetEvidenceReportPath,
    exists: true,
    details: {
      kind: "native-jsc-target-evidence",
      gate: "test:native-jsc-target-evidence",
      finalJscTargetEvidenceClosed: report.finalJscTargetEvidenceClosed,
      iosClosed: report.platforms.ios.closed,
      macosClosed: report.platforms.macos.closed,
      templateCheckOnly: report.templateCheckOnly === true,
    },
  };
}

function inspectNativeRuntimeVariantStagingReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生运行时变体装配报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-runtime-variant/generate-staging-report.cjs") {
    throw new Error("原生运行时变体装配报告必须由 generate-staging-report.cjs 生成。");
  }
  if (!report.platforms || !report.platforms.android) {
    throw new Error("原生运行时变体装配报告必须包含android 平台摘要。");
  }

  return {
    id: "native-runtime-variant-staging",
    path: nativeRuntimeVariantStagingReportPath,
    exists: true,
    details: {
      kind: "native-runtime-variant-staging",
      gate: "test:native-runtime-variant-staging-report",
      finalTargetLaunchClosed: report.finalTargetLaunchClosed,
      blockingEvidence: report.blockingEvidence ?? [],
      androidEngine: report.platforms.android.engine,
      androidStagingProjectReady: report.platforms.android.stagingProjectReady === true,
      androidTargetLaunchClosed: report.platforms.android.targetLaunchClosed === true,
      androidSelectionPolicy: report.platforms.android.selectionManifest?.selectionPolicy,
      androidFallbackAllowed: report.platforms.android.selectionManifest?.fallbackAllowed,
      androidFallbackApplied: report.platforms.android.selectionManifest?.fallbackApplied,
      androidRuntimeArtifactExists: report.platforms.android.runtimeArtifact?.exists === true,
      androidApkExists: report.platforms.android.apk?.exists === true,
      androidApkRuntimeEntryMatchesRuntimeArtifact:
        report.platforms.android.apkRuntimeEntry?.matchesRuntimeArtifact === true,
    },
  };
}

function inspectNativeRuntimeBackendImplementationReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生运行时后端实现报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-runtime-backend-implementation/scan-native-runtime-backend-implementation.cjs") {
    throw new Error("原生运行时后端实现报告必须由 scan-native-runtime-backend-implementation.cjs 生成。");
  }
  if (!report.engines || !report.engines["quickjs-ng"] || !report.engines.v8 || !report.engines.javascriptcore) {
    throw new Error("原生运行时后端实现报告必须包含 quickjs-ng、v8 和 javascriptcore。");
  }
  return {
    id: "native-runtime-backend-implementation",
    path: nativeImplementationReportPath,
    exists: true,
    details: {
      kind: "native-runtime-backend-implementation",
      gate: "test:native-runtime-backend-implementation",
      finalCommercialImplementationClosed: report.finalCommercialImplementationClosed,
      blockingMissingEngines: report.blockingMissingEngines,
      quickjsReady: report.engines["quickjs-ng"].commercialImplementationReady,
      v8Ready: report.engines.v8.commercialImplementationReady,
      javascriptcoreReady: report.engines.javascriptcore.commercialImplementationReady,
    },
  };
}

function inspectNativeGodotPapiDispatcher() {
  const runtimePath = "native/jsbradge_runtime/core/jsbradge_runtime.cpp";
  const dispatcherPath = "native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp";
  const runtimeSource = fs.readFileSync(path.join(root, runtimePath), "utf8");
  const dispatcherSource = fs.readFileSync(path.join(root, dispatcherPath), "utf8");
  const nativeDefault = /dispatcher_backend\s*=\s*String\(options\.get\("dispatcherBackend",\s*"native-typed-binding"\)\)/.test(runtimeSource);
  const gdReferenceOnly = /dispatcher_backend\s*==\s*"gd-reference"/.test(runtimeSource) &&
    /BridgeRuntime\.dispatch is unavailable for gd-reference dispatcher mode/.test(runtimeSource);
  const nativeDispatchPath = /return\s+native_papi_dispatcher\.dispatch_api_call\(op,\s*params\)/.test(runtimeSource);
  const nativeStats = /stats\["dispatcherBackend"\]\s*=\s*"native-typed-binding"/.test(dispatcherSource);
  const commercialMainPathClosed = nativeDefault && gdReferenceOnly && nativeDispatchPath && nativeStats;

  return {
    id: "native-godot-papi-dispatcher",
    path: `${runtimePath}; ${dispatcherPath}`,
    exists: true,
    details: {
      kind: "native-godot-papi-dispatcher",
      gate: "test:native-godot-papi-dispatcher",
      dispatcherBackend: "native-typed-binding",
      nativeDefault,
      gdReferenceOnly,
      nativeDispatchPath,
      nativeStats,
      commercialMainPathClosed,
    },
  };
}

function inspectWebWasmCppDispatcher() {
  const webGluePath = "godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd";
  const webScenePath = "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn";
  const webGlue = fs.readFileSync(path.join(root, webGluePath), "utf8");
  const webScene = fs.readFileSync(path.join(root, webScenePath), "utf8");
  const dispatcherBackend = /dispatcher_backend\s*:=\s*"web-wasm-cpp"/.test(webGlue);
  const preparesCppDispatcher = /prepare_papi_dispatcher/.test(webGlue);
  const exposesHostCallback = /__jsbradgeDispatchJson/.test(webGlue);
  const forwardsToCppRuntime = /dispatch_api_call/.test(webGlue);
  const embeddedJsEngineStarted = /initialize_runtime|load_bundle_manifest/.test(webGlue);
  const noGdBridgeRuntime = !/name="BridgeRuntime"|bridge_runtime\.gd/.test(webScene);
  const webSceneUsesGlue = /web_papi_dispatcher\.gd/.test(webScene) &&
    /bridge_runtime_path = NodePath\("\.\.\/WebPapiDispatcher"\)/.test(webScene);
  const commercialMainPathClosed = dispatcherBackend &&
    preparesCppDispatcher &&
    exposesHostCallback &&
    forwardsToCppRuntime &&
    !embeddedJsEngineStarted &&
    noGdBridgeRuntime &&
    webSceneUsesGlue;

  return {
    id: "web-wasm-cpp-dispatcher",
    path: `${webGluePath}; ${webScenePath}`,
    exists: true,
    details: {
      kind: "web-wasm-cpp-dispatcher",
      gate: "test:web-wasm-cpp-dispatcher",
      dispatcherBackend: "web-wasm-cpp",
      glueRole: "WebPapiDispatcher",
      preparesCppDispatcher,
      exposesHostCallback,
      forwardsToCppRuntime,
      embeddedJsEngineStarted,
      noGdBridgeRuntime,
      webSceneUsesGlue,
      commercialMainPathClosed,
    },
  };
}

function inspectNativeScriptLanguageCommercialReport(report) {
  const source = boundary.sourceEvidence.nativeScriptLanguageCommercialReport;
  const currentCommit = git(["rev-parse", "HEAD"]);
  if (!source || source.report !== nativeScriptLanguageCommercialReportPath) {
    throw new Error("商业边界必须登记 Godot ScriptLanguage 商业证据报告。");
  }
  if (source.gate !== "test:native-script-language-commercial-report") {
    throw new Error("Godot ScriptLanguage 商业证据报告门禁必须绑定 test:native-script-language-commercial-report。");
  }
  if (report.schemaVersion !== 1) {
    throw new Error("Godot ScriptLanguage 商业证据报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-script-language-commercial-report/generate-report.cjs") {
    throw new Error("Godot ScriptLanguage 商业证据报告必须由 generate-report.cjs 生成。");
  }
  if (report.sourceAudit?.sourceCommit !== currentCommit) {
    throw new Error("Godot ScriptLanguage 商业证据报告必须匹配当前 HEAD。");
  }
  if (report.finalScriptLanguageCommercialBaselineClosed !== true) {
    throw new Error("Godot ScriptLanguage 商业基线证据必须闭合。");
  }
  if (report.finalGodotJsFullParityClosed !== false) {
    throw new Error("Godot ScriptLanguage 商业证据报告不能声明 GodotJS 完整对标已闭合。");
  }

  const scriptResourceSlot = requireClosedScriptLanguageCapability(report, "scriptResourceSlot");
  const nativeTypedBindingMainPath = requireClosedScriptLanguageCapability(report, "nativeTypedBindingMainPath");
  if (scriptResourceSlot.componentFallbackAllowed !== false) {
    throw new Error("Godot ScriptLanguage 脚本槽位禁止组件 fallback。");
  }
  if (nativeTypedBindingMainPath.dispatcherBackend !== "native-typed-binding") {
    throw new Error("Godot ScriptLanguage 商业主路径必须使用 dispatcherBackend=native-typed-binding。");
  }

  return {
    id: "native-script-language-commercial-report",
    path: nativeScriptLanguageCommercialReportPath,
    exists: true,
    details: {
      kind: "native-script-language-commercial-report",
      gate: source.gate,
      sourceCommit: report.sourceAudit.sourceCommit,
      commercialBoundary: report.commercialBoundary,
      mainPath: report.mainPath,
      finalScriptLanguageCommercialBaselineClosed: report.finalScriptLanguageCommercialBaselineClosed,
      finalGodotJsFullParityClosed: report.finalGodotJsFullParityClosed,
      scriptLanguageRegistration: summarizeScriptLanguageCapability(report, "scriptLanguageRegistration"),
      scriptResourceSlot,
      scriptInstanceLifecycle: summarizeScriptLanguageCapability(report, "scriptInstanceLifecycle"),
      nativeTypedBindingMainPath,
      editorToolingBaseline: summarizeScriptLanguageCapability(report, "editorToolingBaseline"),
      godotJsParity: report.godotJsParity,
      remainingGaps: report.remainingGaps ?? [],
    },
  };
}

function requireClosedScriptLanguageCapability(report, id) {
  const capability = summarizeScriptLanguageCapability(report, id);
  if (capability.closed !== true) {
    throw new Error(`Godot ScriptLanguage 商业证据缺少已闭合能力：${id}`);
  }
  return capability;
}

function summarizeScriptLanguageCapability(report, id) {
  const capability = report.capabilities?.[id];
  if (!capability) {
    throw new Error(`Godot ScriptLanguage 商业证据缺少能力项：${id}`);
  }
  return {
    id: capability.id,
    closed: capability.closed === true,
    ...(capability.componentFallbackAllowed !== undefined ? {
      componentFallbackAllowed: capability.componentFallbackAllowed,
    } : {}),
    ...(capability.dispatcherBackend ? {
      dispatcherBackend: capability.dispatcherBackend,
    } : {}),
    evidence: capability.evidence ?? [],
  };
}

function inspectNativeTypedBindingPerformanceReport(report) {
  const currentCommit = git(["rev-parse", "HEAD"]);
  if (report.schemaVersion !== 1) {
    throw new Error("原生 typed binding 性能报告 schemaVersion 必须为 1。");
  }
  if (report.kind !== "native-typed-binding-performance-report") {
    throw new Error("原生 typed binding 性能报告 kind 必须为 native-typed-binding-performance-report。");
  }
  if (report.generatedBy !== "tools/native-typed-binding-performance/report-writer.cjs") {
    throw new Error("原生 typed binding 性能报告必须由 native-typed-binding-performance/report-writer.cjs 生成。");
  }
  if (report.sourceCommit !== currentCommit) {
    throw new Error("原生 typed binding 性能报告必须匹配当前 HEAD。");
  }
  if (report.runtimeKind !== "embedded-js") {
    throw new Error("原生 typed binding 性能报告必须描述 embedded-js runtime。");
  }
  if (report.dispatcherBackend !== "native-typed-binding") {
    throw new Error("原生 typed binding 性能报告必须使用 dispatcherBackend=native-typed-binding。");
  }
  if (!Number.isFinite(report.typed?.avgDispatchMs) || !Number.isFinite(report.baselinePapi?.avgDispatchMs)) {
    throw new Error("原生 typed binding 性能报告必须包含 typed 和 baselinePapi avgDispatchMs。");
  }
  if (!(report.typed.avgDispatchMs < report.baselinePapi.avgDispatchMs)) {
    throw new Error("原生 typed binding 性能报告必须证明 typed dispatch 快于 PAPI baseline。");
  }

  return {
    id: "native-typed-binding-performance-report",
    path: nativeTypedBindingPerformanceReportPath,
    exists: true,
    details: {
      kind: "native-typed-binding-performance-report",
      gate: "test:native-typed-binding-performance-report",
      runtimeKind: report.runtimeKind,
      runtimeBackend: report.runtimeBackend,
      dispatcherBackend: report.dispatcherBackend,
      sourceCommit: report.sourceCommit,
      sampleSource: report.sampleSource,
      finalExternalPerformanceClaimAllowed: report.finalExternalPerformanceClaimAllowed,
      sampleCount: report.sampleCount,
      typedAvgDispatchMs: report.typed.avgDispatchMs,
      typedP95DispatchMs: report.typed.p95DispatchMs,
      typedPeakMemory: report.typed.peakMemory,
      baselinePapiAvgDispatchMs: report.baselinePapi.avgDispatchMs,
      baselinePapiPeakMemory: report.baselinePapi.peakMemory,
      speedup: report.speedup,
      godotjsComparison: report.godotjsComparison,
      commercialBoundary: report.commercialBoundary,
    },
  };
}

function inspectMinigameTypedAbiPerformanceReport(report) {
  const currentCommit = git(["rev-parse", "HEAD"]);
  if (report.schemaVersion !== 1) {
    throw new Error("小游戏 typed ABI 性能报告 schemaVersion 必须为 1。");
  }
  if (report.kind !== "minigame-typed-abi-performance-report") {
    throw new Error("小游戏 typed ABI 性能报告 kind 必须为 minigame-typed-abi-performance-report。");
  }
  if (report.generatedBy !== "tools/minigame-typed-abi-performance/report-writer.cjs") {
    throw new Error("小游戏 typed ABI 性能报告必须由 minigame-typed-abi-performance/report-writer.cjs 生成。");
  }
  if (report.sourceCommit !== currentCommit) {
    throw new Error("小游戏typed ABI 性能报告必须匹配当前 HEAD。");
  }
  if (report.runtimeKind !== "minigame-host") {
    throw new Error("小游戏typed ABI 性能报告必须描述 minigame-host runtime。");
  }
  if (report.dispatcherBackend !== "web-wasm-typed-abi") {
    throw new Error("小游戏typed ABI 性能报告必须使用 dispatcherBackend=web-wasm-typed-abi。");
  }
  const platforms = {
    wechat: normalizeMinigameTypedAbiPerformancePlatform(report.platforms?.wechat, "wechat-jsvm"),
    douyin: normalizeMinigameTypedAbiPerformancePlatform(report.platforms?.douyin, "douyin-jsvm"),
  };
  const missingRuntimeObservationPlatforms = Object.entries(platforms)
    .filter(([, platform]) => platform.runtimeObserved !== "typed-abi-smoke-passed")
    .map(([platform]) => platform);
  const runtimeObservationClosed = missingRuntimeObservationPlatforms.length === 0;

  return {
    id: "minigame-typed-abi-performance-report",
    path: minigameTypedAbiPerformanceReportPath,
    exists: true,
    details: {
      kind: "minigame-typed-abi-performance-report",
      gate: "test:minigame-typed-abi-performance-report",
      runtimeKind: report.runtimeKind,
      dispatcherBackend: report.dispatcherBackend,
      sourceCommit: report.sourceCommit,
      sampleSource: report.sampleSource,
      finalExternalPerformanceClaimAllowed: report.finalExternalPerformanceClaimAllowed,
      platforms,
      runtimeObservationClosed,
      missingRuntimeObservationPlatforms,
      commercialBoundary: report.commercialBoundary,
    },
  };
}

function normalizeMinigameTypedAbiPerformancePlatform(platform, expectedRuntimeBackend) {
  if (!platform) {
    throw new Error(`缺少 ${expectedRuntimeBackend} typed ABI 性能平台报告。`);
  }
  if (platform.runtimeBackend !== expectedRuntimeBackend) {
    throw new Error(`${platform.platform} typed ABI 性能报告 runtimeBackend 必须为 ${expectedRuntimeBackend}。`);
  }
  if (platform.dispatcherBackend !== "web-wasm-typed-abi") {
    throw new Error(`${platform.platform} typed ABI 性能报告 dispatcherBackend 必须为 web-wasm-typed-abi。`);
  }
  if (platform.runtimeObserved !== "typed-abi-smoke-passed") {
    throw new Error(`${platform.platform} typed ABI 性能报告必须包含 typed-abi-smoke-passed。`);
  }
  if (!Number.isFinite(platform.typed?.avgDispatchMs) || !Number.isFinite(platform.baselinePapi?.avgDispatchMs)) {
    throw new Error(`${platform.platform} typed ABI 性能报告必须包含 typed 和 baselinePapi avgDispatchMs。`);
  }
  if (!(platform.typed.avgDispatchMs < platform.baselinePapi.avgDispatchMs)) {
    throw new Error(`${platform.platform} typed ABI 性能报告必须证明 typed ABI 快于 PAPI baseline。`);
  }
  return {
    platform: platform.platform,
    runtimeBackend: platform.runtimeBackend,
    dispatcherBackend: platform.dispatcherBackend,
    runtimeObserved: platform.runtimeObserved,
    sampleCount: platform.sampleCount,
    typedAvgDispatchMs: platform.typed.avgDispatchMs,
    typedP95DispatchMs: platform.typed.p95DispatchMs,
    typedPeakMemory: platform.typed.peakMemory,
    baselinePapiAvgDispatchMs: platform.baselinePapi.avgDispatchMs,
    baselinePapiPeakMemory: platform.baselinePapi.peakMemory,
    speedup: platform.speedup,
  };
}

function inspectNativeRuntimeBuildToolchainReport(report) {
  if (report.schemaVersion !== 1) {
    throw new Error("原生 runtime 可复现构建工具链报告 schemaVersion 必须为 1。");
  }
  if (report.generatedBy !== "tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs") {
    throw new Error("原生 runtime 可复现构建工具链报告必须由 scan-native-runtime-build-toolchain.cjs 生成。");
  }
  if (!report.tools || !report.tools.python || !report.tools.scons || !report.godotCpp || !report.artifacts) {
    throw new Error("原生 runtime 可复现构建工具链报告必须包含 tools、godotCpp 和 artifacts。");
  }
  return {
    id: "native-runtime-build-toolchain",
    path: nativeBuildToolchainReportPath,
    exists: true,
    details: {
      kind: "native-runtime-build-toolchain",
      gate: "test:native-runtime-build-toolchain",
      reproducibleNativeBuildReady: report.reproducibleNativeBuildReady,
      toolchainReady: report.toolchainReady,
      artifactsFreshAgainstSources: report.artifactsFreshAgainstSources,
      blockingReasons: report.blockingReasons,
    },
  };
}

function renderMarkdown(model) {
  return [
    "# 最终商业验收报告",
    "",
    "> 本报告由 `tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs` 基于商业验收边界清单和真实构建证据生成。",
    "",
    "## 结论",
    "",
    `- 当前商业基线证据范围：${formatPlatformList(model.conclusion.closedBaselinePlatforms)}`,
    `- 当前基线仅作为证据状态：${model.conclusion.currentBaselineReadyForManualAcceptance ? "可复核" : "不可复核"}`,
    `- 当前范围最终商业级闭合：${model.conclusion.finalFullPlatformCommercialClosed ? "是" : "否"}`,
    `- 最终阻断项：${model.conclusion.finalBlocker}`,
    `- 最终阻断项列表：${model.conclusion.finalBlockers.join("。")}`,
    `- 最终证据阻断项列表：${model.conclusion.finalEvidenceBlockers.join("；") || "无"}`,
    model.conclusion.finalFullPlatformCommercialClosed
      ? "- 当前范围可通知最终验收；iOS/macOS 和 JavaScriptCore 作为后续扩展证据，不纳入本轮最终商业级验证范围。"
      : "- 当前范围不得通知最终验收，直到阻断项全部完成并有真实目标证据。",
    "",
    "## 最终证据闭合计算",
    "",
    `- finalCommercialEvidenceReady=${model.computedFinalClosureReadiness.finalCommercialEvidenceReady}`,
    `- claimPolicyStillControlsFinalClosure=${model.computedFinalClosureReadiness.claimPolicyStillControlsFinalClosure}`,
    `- claimConsistency=${model.computedFinalClosureReadiness.claimConsistency.consistent}`,
    `- claimConsistencyReason=${model.computedFinalClosureReadiness.claimConsistency.reason}`,
    `- blockingEvidence=${model.computedFinalClosureReadiness.blockingEvidence.join("；") || "无"}`,
    "",
    "| 证据门禁 | 闭合 | 阻断 |",
    "| --- | --- | --- |",
    ...Object.values(model.computedFinalClosureReadiness.gates).map(gate => `| \`${gate.id}\` | ${gate.closed ? "true" : "false"} | ${(gate.blocking || []).join("；") || "无"} |`),
    "",
    "## Git 状态",
    "",
    `- 分支：\`${model.git.branch}\``,
    `- 提交：\`${model.git.commit}\``,
    `- 工作区干净：${model.git.workingTreeClean ? "是" : "否"}`,
    "",
    "## 自动门禁",
    "",
    "| 命令 | 范围 | 证据 |",
    "| --- | --- | --- |",
    ...model.automaticGatePlan.map(gate => `| \`${gate.command}\` | ${gate.scope} | ${gate.evidence} |`),
    "",
    "## 原生运行时变体装配",
    "",
    `- Android V8 装配 projectReady=${model.nativeRuntimeVariantStagingReport.platforms.android.stagingProjectReady}`,
    `- Android V8 装配 engine=${model.nativeRuntimeVariantStagingReport.platforms.android.engine}`,
    `- Android V8 装配 APK=${model.nativeRuntimeVariantStagingReport.platforms.android.apk.path}`,
    `- Android V8 装配 runtime=${model.nativeRuntimeVariantStagingReport.platforms.android.runtimeArtifact.path}`,
    `- finalTargetLaunchClosed=${model.nativeRuntimeVariantStagingReport.finalTargetLaunchClosed}`,
    `- blockingEvidence=${model.nativeRuntimeVariantStagingReport.blockingEvidence.join(",")}`,
    "- Android V8 装配只有在 staged artifact/APK 与已闭合 native-v8-target-evidence 报告匹配时才闭合目标启动；静态装配本身不能作为验收证据。",
    "",
    "## 商业要求逐项审计",
    "",
    "| ID | 状态 | 门禁 | 证据 | 人工证据 | 剩余动作 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...model.requirementAudit.map(item => `| \`${item.id}\` | ${item.status} | \`${item.gate}\` | ${item.evidence} | ${item.manualEvidence} | ${item.remainingAction} |`),
    "",
    "## 原生 JS 后端能力矩阵",
    "",
    "| Engine | 已实现 | 商业可选 | 选择策略 | 允许 fallback | 默认 | 原因 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...model.nativeRuntimeBackendCapabilities.map(item => `| \`${item.engine}\` | ${item.implemented ? "是" : "否"} | ${item.commercialSelectable ? "是" : "否"} | ${item.selectionPolicy} | ${item.fallbackAllowed ? "是" : "否"} | ${item.defaultEngine ? "是" : "否"} | ${item.reason || "-"} |`),
    "",
    "## 已闭合证据",
    "",
    "| ID | 状态 | 门禁 | 证据 |",
    "| --- | --- | --- | --- |",
    ...renderClosedEvidenceRows(model.closedEvidence),
    "",
    "## 真实证据检查",
    "",
    "| ID | 路径 | 结果 | 关键字段 |",
    "| --- | --- | --- | --- |",
    ...model.sourceEvidenceChecks.map(item => {
      const details = Object.entries(item.details)
        .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : value}`)
        .join("; ");
      return `| \`${item.id}\` | \`${item.path}\` | ${item.exists ? "存在" : "缺失"} | ${details} |`;
    }),
    "",
    "## 人工验收记录",
    "",
    "| ID | 平台 | 状态 | 证据 |",
    "| --- | --- | --- | --- |",
    ...model.manualAcceptance.map(item => `| \`${item.id}\` | ${item.platform} | ${item.status} | ${item.evidence} |`),
    "",
    "## 人工验收复核清单",
    "",
    "| ID | 平台 | 包或产物 | 步骤 | 期望信号 | 拒绝条件 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...model.manualAcceptanceChecklist.map(item => `| \`${item.id}\` | ${item.platform} | \`${item.packageOrArtifact}\` | ${item.steps.join("<br>")} | ${item.expectedSignals.join("<br>")} | ${item.rejectIf.join("<br>")} |`),
    "",
    "## 未闭合项",
    "",
    "| ID | 状态 | 原因 |",
    "| --- | --- | --- |",
    ...model.remainingWork.map(item => `| \`${item.id}\` | ${item.status} | ${item.reason} |`),
    "",
    "## 最终闭合仍需证据",
    "",
    "## 原生 JS Runtime 后端依赖探测",
    "",
    `- 门禁：\`test:native-runtime-backend-dependencies\``,
    `- 完整商业依赖闭合：${model.nativeRuntimeBackendDependencyReport.finalCommercialDependencyClosed ? "是" : "否"}`,
    `- 阻断引擎：${model.nativeRuntimeBackendDependencyReport.blockingMissingEngines.join("；") || "无"}`,
    "",
    "| Engine | dependencyStatus | commercialDependencyReady |",
    "| --- | --- | --- |",
    ...Object.entries(model.nativeRuntimeBackendDependencyReport.engines).map(([engine, item]) => `| ${item.displayName || engine} (\`${engine}\`) | ${item.dependencyStatus} | ${item.commercialDependencyReady ? "true" : "false"} |`),
    "",
    "## 原生 JS Runtime 后端实现证据",
    "",
    `- 门禁：\`test:native-runtime-backend-implementation\``,
    `- 完整商业实现闭合：${model.nativeRuntimeBackendImplementationReport.finalCommercialImplementationClosed ? "是" : "否"}`,
    `- 阻断引擎：${model.nativeRuntimeBackendImplementationReport.blockingMissingEngines.join("；") || "无"}`,
    "",
    "| Engine | implementationStatus | commercialImplementationReady | adapterClass | buildGate |",
    "| --- | --- | --- | --- | --- |",
    ...Object.entries(model.nativeRuntimeBackendImplementationReport.engines).map(([engine, item]) => `| ${item.displayName || engine} (\`${engine}\`) | ${item.implementationStatus} | ${item.commercialImplementationReady ? "true" : "false"} | \`${item.adapterClass}\` | \`${item.buildGate}\` |`),
    "",
    "## 原生 runtime 可复现构建工具链",
    "",
    `- 门禁：\`test:native-runtime-build-toolchain\``,
    `- reproducibleNativeBuildReady：${model.nativeRuntimeBuildToolchainReport.reproducibleNativeBuildReady ? "是" : "否"}`,
    `- toolchainReady：${model.nativeRuntimeBuildToolchainReport.toolchainReady ? "是" : "否"}`,
    `- artifactsFreshAgainstSources：${model.nativeRuntimeBuildToolchainReport.artifactsFreshAgainstSources ? "是" : "否"}`,
    `- blockingReasons：${model.nativeRuntimeBuildToolchainReport.blockingReasons.join("；") || "无"}`,
    "- 若该项为否，不得声明 native runtime 源码变更已通过真实二进制重编译。",
    "",
    "## JavaScriptCore 目标运行证据",
    "",
    "- 门禁：`test:native-jsc-target-evidence`",
    `- iOS JSC 证据闭合：${model.nativeJscTargetEvidenceReport.platforms.ios.closed ? "是" : "否"}`,
    `- macOS JSC 证据闭合：${model.nativeJscTargetEvidenceReport.platforms.macos.closed ? "是" : "否"}`,
    `- JavaScriptCore 目标证据最终闭合：${model.nativeJscTargetEvidenceReport.finalJscTargetEvidenceClosed ? "是" : "否"}`,
    "- 必须包含 runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke。",
    "",
    "## 原生目标平台证据",
    "",
    `- 门禁：\`test:native-target-platform-evidence\``,
    `- iOS 证据闭合：${model.nativeTargetPlatformEvidenceReport.platforms.ios.closed ? "是" : "否"}`,
    `- macOS 证据闭合：${model.nativeTargetPlatformEvidenceReport.platforms.macos.closed ? "是" : "否"}`,
    `- 原生目标平台最终证据闭合：${model.nativeTargetPlatformEvidenceReport.finalNativeTargetEvidenceClosed ? "是" : "否"}`,
    "- 必须包含 runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke。",
    "- 模板、headless、static-only、iOS simulator-only 不能替代真实目标机验收。",
    "",
    ...model.requiredFinalClosureEvidence.map(item => `- ${item}`),
    "- QuickJS VM 调试当前已具备 VM pause 调用栈、源码行 step、TS 源码行 VM breakpoint、变量树来源标注、hitCondition 断点策略矩阵和 QuickJS 原生 locals 只读快照；V8 已接入 inspector enable/breakpoint/step 协议；JavaScriptCore 已接入 Apple Web Inspector inspectable context 并明确 externalInspectorRequired=true；最终仍需 V8/JSC 真实目标启动、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke 证据。",
    "",
  ].join("\n");
}

function readJson(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`缺少 JSON 证据：${relativePath}`);
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

function refreshNativeRuntimeBackendDependencyReport() {
  const scanner = path.join(root, "tools", "native-runtime-backend-dependencies", "scan-native-runtime-backend-dependencies.cjs");
  const result = childProcess.spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生运行时后端依赖报告生成失败。");
  }
}

function refreshNativeRuntimeBackendImplementationReport() {
  const scanner = path.join(root, "tools", "native-runtime-backend-implementation", "scan-native-runtime-backend-implementation.cjs");
  const result = childProcess.spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生运行时后端实现报告生成失败。");
  }
}

function refreshNativeRuntimeBuildToolchainReport() {
  const scanner = path.join(root, "tools", "native-runtime-build-toolchain", "scan-native-runtime-build-toolchain.cjs");
  const result = childProcess.spawnSync(process.execPath, [scanner], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生运行时构建工具链报告生成失败。");
  }
}

function refreshNativeRuntimeVariantStagingReport() {
  const reporter = path.join(root, "tools", "native-runtime-variant", "generate-staging-report.cjs");
  const result = childProcess.spawnSync(process.execPath, [reporter], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生运行时变体装配报告生成失败。");
  }
}

function refreshNativeScriptLanguageCommercialReport() {
  const reporter = path.join(root, "tools", "native-script-language-commercial-report", "generate-report.cjs");
  const result = childProcess.spawnSync(process.execPath, [reporter], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("Godot ScriptLanguage 商业证据报告生成失败。");
  }
}

function refreshNativeTypedBindingPerformanceReport() {
  const checker = path.join(root, "tools", "native-typed-binding-performance", "report-writer.cjs");
  const result = runNode(checker, [], { printOutput: false });
  if (result.status === 0) {
    if (result.stdout) process.stdout.write(result.stdout);
    return;
  }
  console.log("原生 typed binding 性能报告不是最新，正在重新生成。");
  runNpmScript("test:native-typed-binding-performance-report", "原生 typed binding 性能报告重新生成失败。");
  const refreshed = runNode(checker, [], { printOutput: true });
  if (refreshed.status !== 0) {
    throw new Error("原生 typed binding 性能报告检查失败。");
  }
}

function refreshMinigameTypedAbiPerformanceReport() {
  const checker = path.join(root, "tools", "minigame-typed-abi-performance", "report-writer.cjs");
  const result = runNode(checker, [], { printOutput: false });
  if (result.status === 0) {
    if (result.stdout) process.stdout.write(result.stdout);
    return;
  }
  console.log("小游戏typed ABI 性能报告不是最新，正在重新生成。");
  runNpmScript("test:minigame-typed-abi-performance-report", "小游戏typed ABI 性能报告重新生成失败。");
  const refreshed = runNode(checker, [], { printOutput: true });
  if (refreshed.status !== 0) {
    throw new Error("小游戏typed ABI 性能报告检查失败。");
  }
}

function runNode(scriptPath, args, options = {}) {
  const result = childProcess.spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  if (options.printOutput !== false) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
  if (result.error) throw result.error;
  return result;
}

function runNpmScript(scriptName, errorMessage) {
  const command = process.platform === "win32" ? "cmd.exe" : "npm";
  const args = process.platform === "win32"
    ? ["/d", "/s", "/c", `npm.cmd run ${scriptName}`]
    : ["run", scriptName];
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(errorMessage);
  }
}

function refreshCommercialReleasePackage() {
  const builder = path.join(root, "tools", "commercial-release-package", "build-release-package.cjs");
  const result = childProcess.spawnSync(process.execPath, [builder], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("商业发布 manifest 生成失败。");
  }
}

function refreshCommercialPackageSizeReport() {
  const reporter = path.join(root, "tools", "commercial-package-size-report", "generate-report.cjs");
  const result = childProcess.spawnSync(process.execPath, [reporter], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("商业包体积报告生成失败。");
  }
}

function refreshNativeV8TargetEvidenceReport() {
  const validator = path.join(root, "tools", "native-v8-target-evidence", "validate-evidence.cjs");
  const evidenceDir = process.env.JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR ||
    existingDirectory(path.join(root, ".generated-checks", "native-v8-target-evidence", "input"));
  const validatorArgs = evidenceDir ? [validator, evidenceDir] : [validator, "--template-check"];
  nativeV8TargetEvidenceReportPath = evidenceDir ? nativeV8TargetEvidenceDefaultReportPath : nativeV8TargetEvidenceTemplateCheckReportPath;
  const result = childProcess.spawnSync(process.execPath, validatorArgs, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const generatedReportPath = path.join(root, nativeV8TargetEvidenceReportPath);
    if (fs.existsSync(generatedReportPath)) {
      const report = JSON.parse(fs.readFileSync(generatedReportPath, "utf8"));
      if (report && report.generatedBy === "tools/native-v8-target-evidence/validate-evidence.cjs" && report.finalV8TargetEvidenceClosed === false) {
        console.error("原生 V8 目标证据报告未闭合；最终报告将保留 native-v8-target-evidence 阻断项。");
        return;
      }
    }
    throw new Error("原生 V8 目标证据报告生成失败。");
  }
}

function refreshNativeJscTargetEvidenceReport() {
  const validator = path.join(root, "tools", "native-jsc-target-evidence", "validate-evidence.cjs");
  const evidenceDir = process.env.JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR ||
    existingDirectory(path.join(root, ".generated-checks", "native-jsc-target-evidence", "input"));
  const validatorArgs = evidenceDir ? [validator, evidenceDir] : [validator, "--template-check"];
  nativeJscTargetEvidenceReportPath = evidenceDir ? nativeJscTargetEvidenceDefaultReportPath : nativeJscTargetEvidenceTemplateCheckReportPath;
  const result = childProcess.spawnSync(process.execPath, validatorArgs, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生 JSC 目标证据报告生成失败。");
  }
}

function refreshNativeTargetPlatformEvidenceReport() {
  const validator = path.join(root, "tools", "native-target-platform-evidence", "validate-evidence.cjs");
  const evidenceDir = process.env.JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR ||
    existingDirectory(path.join(root, ".generated-checks", "native-target-platform-evidence", "input"));
  const validatorArgs = evidenceDir ? [validator, evidenceDir] : [validator, "--template-check"];
  nativeTargetEvidenceReportPath = evidenceDir ? nativeTargetEvidenceDefaultReportPath : nativeTargetEvidenceTemplateCheckReportPath;
  const result = childProcess.spawnSync(process.execPath, validatorArgs, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("原生目标平台证据报告生成失败。");
  }
}

function existingDirectory(directory) {
  return fs.existsSync(directory) && fs.statSync(directory).isDirectory() ? directory : "";
}

function renderClosedEvidenceRows(closedEvidence) {
  if (!closedEvidence || !closedEvidence.manifestFullMatrix) {
    return [];
  }
  const evidence = closedEvidence.manifestFullMatrix;
  const rows = [
    `| \`manifestFullMatrix\` | ${evidence.status} | \`npm run ${evidence.gate}\` | 微信 \`${evidence.wechat}\`；抖音\`${evidence.douyin}\` |`,
  ];
  if (closedEvidence.quickjsVmStepDebugger) {
    const debuggerEvidence = closedEvidence.quickjsVmStepDebugger;
    rows.push(
      `| \`quickjsVmStepDebugger\` | ${debuggerEvidence.status} | \`npm run ${debuggerEvidence.gate}\` | ${debuggerEvidence.evidence} ${debuggerEvidence.localVariablesProtocol} nativeLocalsAvailable=${debuggerEvidence.nativeLocalsAvailable} nativeLocalsCompleteness=${debuggerEvidence.nativeLocalsCompleteness} |`,
    );
  }
  return rows;
}

function formatPlatform(platform) {
  return {
    "godot-editor": "Godot 编辑器",
    wechat: "微信",
    douyin: "抖音",
    windows: "Windows",
    android: "Android",
  }[platform] ?? platform;
}

function formatPlatformList(platforms) {
  const preferredOrder = ["wechat", "douyin", "godot-editor", "windows", "android"];
  const ordered = [
    ...preferredOrder.filter(platform => platforms.includes(platform)),
    ...platforms.filter(platform => !preferredOrder.includes(platform)),
  ];
  return ordered.map(formatPlatform).join("、");
}

function findSourceEvidence(sourceEvidenceChecks, id) {
  const evidence = sourceEvidenceChecks.find(item => item.id === id);
  if (!evidence) {
    throw new Error(`商业要求审计缺少源证据：${id}`);
  }
  return evidence;
}

function findRemainingWork(id) {
  const item = boundary.notClosed.find(candidate => candidate.id === id);
  if (!item) {
    throw new Error(`商业要求审计缺少未闭合项：${id}`);
  }
  return item;
}

function buildManualAcceptanceChecklist(sourceEvidenceChecks) {
  const wechatManifest = findSourceEvidence(sourceEvidenceChecks, "wechat-package-manifest");
  const douyinManifest = findSourceEvidence(sourceEvidenceChecks, "douyin-package-manifest");
  const windowsExecutable = findSourceEvidence(sourceEvidenceChecks, "windows-executable");
  const windowsRuntime = findSourceEvidence(sourceEvidenceChecks, "windows-runtime");
  const androidApk = findSourceEvidence(sourceEvidenceChecks, "android-apk");

  return [
    {
      id: "wechat-basketball",
      platform: "wechat",
      status: "ready-for-recheck",
      packageOrArtifact: wechatManifest.path,
      steps: [
        "使用微信开发者工具打开微信小游戏构建目录。",
        "确认篮球场景可见，点击或触摸后篮球投向篮框。",
        "检查启动日志和 package manifest，确认runtimeEngine=wechat-jsvm、renderStrategy=godot-webgl-direct、scriptBusinessOwner=typescript。",
      ],
      expectedSignals: [
        "画面来自 Godot WebGL direct，不是小游戏 canvas 业务重绘。",
        "点击输入进入 Godot/TS 链路，篮球可重新发射。",
      ],
      rejectIf: [
        "黑屏、点击无响应、小游戏侧出现篮球业务重绘或降级渲染日志，或 manifest 主场景不是篮球商业场景。",
      ],
    },
    {
      id: "douyin-basketball",
      platform: "douyin",
      status: "ready-for-recheck",
      packageOrArtifact: douyinManifest.path,
      steps: [
        "使用抖音开发者工具打开抖音小游戏构建目录。",
        "确认篮球场景可见，触摸后篮球投向篮框。",
        "检查启动日志和 package manifest，确认runtimeEngine=douyin-jsvm、renderStrategy=godot-webgl-direct、scriptBusinessOwner=typescript。",
      ],
      expectedSignals: [
        "画面来自 Godot WebGL direct，不是抖音侧业务重绘。",
        "触摸输入进入 Godot/TS 链路，篮球发射方向稳定朝篮框。",
      ],
      rejectIf: [
        "白屏、触摸无响应、小游戏侧出现业务重绘或降级渲染日志，或 manifest 主场景不是篮球商业场景。",
      ],
    },
    {
      id: "windows-basketball",
      platform: "windows",
      status: "ready-for-recheck",
      packageOrArtifact: `${windowsExecutable.path}; ${windowsRuntime.path}`,
      steps: [
        "运行 Windows 导出目录中的 JsBradge.exe。",
        "确认篮球场景可见，点击后篮球投向篮框。",
        "检查启动诊断，确认原生 runtime backend 为 quickjs-ng，业务脚本归属为 TypeScript。",
      ],
      expectedSignals: [
        `可执行文件sha256=${windowsExecutable.details.sha256}`,
        `runtime dll sha256=${windowsRuntime.details.sha256}`,
      ],
      rejectIf: [
        "运行黑屏、点击无响应、请求V8/JSC 后静默降级，或启动诊断未标明 quickjs-ng。",
      ],
    },
    {
      id: "android-device-apk",
      platform: "android",
      status: "ready-for-recheck",
      packageOrArtifact: androidApk.path,
      steps: [
        "安装并运行 Android APK。",
        "确认篮球场景可见，触摸后篮球投向篮框。",
        "检查启动诊断，确认原生 runtime backend 为 quickjs-ng，业务脚本归属为 TypeScript。",
      ],
      expectedSignals: [
        `APK sha256=${androidApk.details.sha256}`,
        "真机运行无崩溃，TS dispatch smoke 正常。",
      ],
      rejectIf: [
        "真机黑屏、触摸无响应、请求V8/JSC 后静默降级，或启动诊断未标明 quickjs-ng。",
      ],
    },
  ];
}

function joinManualEvidence(ids) {
  return ids
    .map(id => {
      const item = boundary.manualAcceptance.find(candidate => candidate.id === id);
      if (!item) {
        throw new Error(`商业要求审计缺少人工验收记录：${id}`);
      }
      return `${item.platform}:${item.status}`;
    })
    .join("。");
}

function formatDetails(details, keys) {
  return keys.map(key => `${key}=${details[key]}`).join("。");
}

function trimTerminalChinesePunctuation(value) {
  return String(value || "").replace(/[。；;]+$/u, "");
}

function uniqueList(items) {
  return Array.from(new Set(items.filter(Boolean)));
}

function assertFresh(relativePath, expected) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`缺少最终商业验收报告：${relativePath}`);
  }
  const actual = fs.readFileSync(absolutePath, "utf8");
  if (actual !== expected) {
    throw new Error(`最终商业验收报告不是最新：${relativePath}`);
  }
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} 期望 ${JSON.stringify(expected)}，实际为${JSON.stringify(actual)}`);
  }
}

function git(args) {
  const result = childProcess.spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    return "unknown";
  }
  return result.stdout.trim();
}
