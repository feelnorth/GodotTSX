#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const COMPARISON_JSON_RELATIVE = ".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json";
const DEFAULT_SOURCES = Object.freeze({
  finalReport: ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
  nativeScriptLanguageCommercialReport: ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json",
  nativeV8TargetEvidenceReport: ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json",
  nativeJscTargetEvidenceReport: ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json",
  nativeTargetPlatformEvidenceReport: ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json",
  releasePackageManifest: ".generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json",
  packageSizeReport: ".generated-checks/commercial-package-size/commercial-package-size-report.json",
});

function createPuertsGodotJsComparison(options = {}) {
  const root = options.root || path.resolve(__dirname, "..", "..");
  const sources = { ...DEFAULT_SOURCES, ...(options.sources || {}) };
  const finalReport = options.finalReport || readJson(root, sources.finalReport);
  const nativeScriptReport = options.nativeScriptLanguageCommercialReport || readJson(root, sources.nativeScriptLanguageCommercialReport);
  const nativeV8Report = options.nativeV8TargetEvidenceReport || readJson(root, sources.nativeV8TargetEvidenceReport);
  const nativeJscReport = options.nativeJscTargetEvidenceReport || readJson(root, sources.nativeJscTargetEvidenceReport);
  const nativeTargetReport = options.nativeTargetPlatformEvidenceReport || readJson(root, sources.nativeTargetPlatformEvidenceReport);
  const releaseManifest = options.releasePackageManifest || readJson(root, sources.releasePackageManifest);
  const packageSizeReport = options.packageSizeReport || readJson(root, sources.packageSizeReport);

  const finalBlockers = finalReport.conclusion?.finalBlockers || [];
  const gates = finalReport.computedFinalClosureReadiness?.gates || {};
  const godotJsParity = nativeScriptReport.godotJsParity || {};
  const multiBackendTargetEvidenceClosed =
    gates.nativeV8TargetEvidence?.closed === true &&
    nativeV8Report.finalV8TargetEvidenceClosed === true;
  const appleTargetEvidenceDeferred =
    nativeJscReport.finalJscTargetEvidenceClosed !== true ||
    nativeTargetReport.finalNativeTargetEvidenceClosed !== true;

  const puerts = {
    runtimeBackends: capability(
      multiBackendTargetEvidenceClosed,
      "编辑器/Windows/Android 内嵌 JS 引擎，小游戏使用宿主 JSVM；当前范围要求 V8 Windows/Android 目标证据闭合，iOS/macOS/JSC 后续扩展验证。",
      multiBackendTargetEvidenceClosed ? [] : finalBlockers,
    ),
    noMinigameBusinessRewrite: capability(
      requirementClosed(finalReport, "minigame-host-jsvm-runtime") &&
        sourceEvidenceClosed(finalReport, "wechat-package-manifest") &&
        sourceEvidenceClosed(finalReport, "douyin-package-manifest"),
      "微信/抖音走 Godot WebGL direct，小游戏侧不承载游戏业务重写。",
    ),
    typescriptBusinessLogic: capability(
      requirementClosed(finalReport, "typescript-business-logic-owner"),
      "业务脚本归属 TypeScript，Godot 节点脚本槽位与导出链路由 ScriptLanguage 承接。",
    ),
    debuggingAndDiagnostics: capability(
      godotJsParity.editorReplRuntime === "closed" &&
        godotJsParity.hotReloadRuntimeObserved === "closed" &&
        godotJsParity.v8InspectorDebuggerTargetEvidence === "closed",
      "REPL、热重载、V8 Inspector 和启动诊断已纳入商业证据。",
    ),
    releasePackage: capability(
      releaseManifest.schemaVersion === 1 &&
        releaseManifest.releaseType === "commercial-sdk" &&
        packageSizeReport.schemaVersion === 1 &&
        packageSizeReport.strategy?.quickjsDefaultRuntime === true &&
        packageSizeReport.strategy?.v8OptionalPerformancePackage === true,
      "发布包 manifest、产品文档、基于真实测量的包体积策略和性能声明边界已纳入门禁。",
    ),
  };

  const godotjs = {
    scriptLanguage: capability(
      nativeScriptReport.finalScriptLanguageCommercialBaselineClosed === true &&
        nativeScriptReport.capabilities?.scriptResourceSlot?.componentFallbackAllowed === false,
      "TypeScript 可作为 Godot Script 资源挂载到原生节点，主链路不依赖 GDScript 业务 fallback。",
    ),
    editorRepl: capability(
      godotJsParity.editorReplRuntime === "closed",
      "编辑器 REPL 运行时证据闭合。",
    ),
    hotReload: capability(
      godotJsParity.hotReloadRuntimeObserved === "closed",
      "热重载运行时观测证据闭合。",
    ),
    v8Inspector: capability(
      godotJsParity.v8InspectorDebuggerTargetEvidence === "closed",
      "V8 Inspector 调试目标证据闭合。",
    ),
    multiBackendTargetEvidence: capability(
      multiBackendTargetEvidenceClosed,
      "当前范围要求 V8、Windows、Android 目标运行证据闭合；iOS/macOS 与 JavaScriptCore 目标运行证据不纳入本轮最终商业级验证范围。",
      multiBackendTargetEvidenceClosed ? [] : finalBlockers,
    ),
  };

  const allComparisonItems = [...Object.values(puerts), ...Object.values(godotjs)];
  const closed = allComparisonItems.every(item => item.closed === true);
  const finalClaimAllowed =
    finalReport.conclusion?.finalFullPlatformCommercialClosed === true &&
    finalBlockers.length === 0 &&
    closed;

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs",
    sources,
    puerts,
    godotjs,
    deferredTargetEvidence: {
      appleTargetEvidenceDeferred,
      nativeJscTargetEvidenceClosed: nativeJscReport.finalJscTargetEvidenceClosed === true,
      nativeTargetPlatformEvidenceClosed: nativeTargetReport.finalNativeTargetEvidenceClosed === true,
      scope: "ios/macos/javascriptcore-excluded-from-current-final-validation",
    },
    closed,
    finalClaimAllowed,
    blockers: finalBlockers,
  };
}

function writePuertsGodotJsComparison(options = {}) {
  const root = options.root || path.resolve(__dirname, "..", "..");
  const comparison = options.comparison || createPuertsGodotJsComparison({ ...options, root });
  const outputPath = path.join(root, COMPARISON_JSON_RELATIVE);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(comparison, null, 2)}\n`, "utf8");
  return comparison;
}

function capability(closed, evidence, blockers = []) {
  return {
    closed: closed === true,
    evidence,
    blockers: closed === true ? [] : blockers,
  };
}

function requirementClosed(finalReport, id) {
  return (finalReport.requirementAudit || [])
    .some(item => item.id === id && item.status === "closed-current-platform-baseline");
}

function sourceEvidenceClosed(finalReport, id) {
  const evidence = (finalReport.sourceEvidenceChecks || []).find(item => item.id === id);
  return evidence?.exists === true;
}

function readJson(root, relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`缺少 Puerts/GodotJS 对比输入证据：${relativePath}`);
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

if (require.main === module) {
  const comparison = writePuertsGodotJsComparison();
  console.log(`Puerts/GodotJS 最终对比报告已生成：${COMPARISON_JSON_RELATIVE}`);
  if (!comparison.finalClaimAllowed) {
    console.log(`当前仍不得声明最终商业发布闭合，阻断项：${comparison.blockers.join("、") || "无"}`);
  }
}

module.exports = {
  COMPARISON_JSON_RELATIVE,
  createPuertsGodotJsComparison,
  writePuertsGodotJsComparison,
};
