#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { renderTsDispatchSmokeRequirement } = require("./ts-dispatch-smoke-contract.cjs");
const { renderTypedBindingSmokeRequirement } = require("./typed-binding-smoke-contract.cjs");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const finalReportGenerator = path.join(root, "tools", "commercial-final-acceptance-report", "generate-commercial-final-acceptance-report.cjs");
const finalReportJsonPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");
const outputDir = path.join(root, ".generated-checks", "commercial-final-acceptance");
const outputJsonPath = path.join(outputDir, "commercial-final-blocker-diagnostics.json");
const outputMarkdownPath = path.join(outputDir, "commercial-final-blocker-diagnostics.md");
const targetEvidenceSourceAuditRequirement = "sourceAudit：evidence JSON 必须包含 sourceAudit.collectedBy、sourceAudit.artifactSha256、sourceAudit.startupLogSha256、sourceAudit.startupLogBytes 和 sourceAudit.sourceCommit，验证器会重新计算 artifact、启动日志 hash 并校验当前提交。";
const typedBindingSmokeRequirement = renderTypedBindingSmokeRequirement();

main();

function main() {
  try {
    refreshFinalAcceptanceReport();
    const finalReport = readJson(finalReportJsonPath);
    const diagnostics = createDiagnostics(finalReport);
    const json = `${JSON.stringify(diagnostics, null, 2)}\n`;
    const markdown = withUtf8Bom(renderMarkdown(diagnostics));

    if (process.argv.includes("--check")) {
      assertFresh(outputJsonPath, json);
      assertFresh(outputMarkdownPath, markdown);
      console.log("最终商业阻断诊断已是最新。");
      return;
    }

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(outputJsonPath, json, "utf8");
    fs.writeFileSync(outputMarkdownPath, markdown, "utf8");
    console.log(`已生成最终商业阻断诊断：${relative(outputJsonPath)}`);
    console.log(`已生成最终商业阻断诊断：${relative(outputMarkdownPath)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function refreshFinalAcceptanceReport() {
  const result = childProcess.spawnSync(process.execPath, [finalReportGenerator], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("最终商业验收报告生成失败。");
  }
}

function createDiagnostics(finalReport) {
  const blockerIds = finalReport.computedFinalClosureReadiness?.blockingEvidence ?? [];
  const blockers = blockerIds.map(id => createBlocker(finalReport, id));
  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs",
    sourceReport: ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
    git: finalReport.git,
    finalFullPlatformCommercialClosed: finalReport.conclusion?.finalFullPlatformCommercialClosed === true,
    finalCommercialEvidenceReady: finalReport.computedFinalClosureReadiness?.finalCommercialEvidenceReady === true,
    canNotifyFinalAcceptance: finalReport.conclusion?.finalFullPlatformCommercialClosed === true && blockers.length === 0,
    blockerIds,
    blockers,
    currentBaselineClosedPlatforms: finalReport.conclusion?.closedBaselinePlatforms ?? [],
  };
}

function createBlocker(finalReport, id) {
  switch (id) {
    case "native-runtime-backend-dependencies":
      return createDependencyBlocker(finalReport);
    case "native-runtime-backend-implementation":
      return createImplementationBlocker(finalReport);
    case "native-v8-target-evidence":
      return createV8TargetBlocker(finalReport);
    case "native-jsc-target-evidence":
      return createJscTargetBlocker(finalReport);
    case "native-target-platform-evidence":
      return createNativeTargetPlatformBlocker(finalReport);
    default:
      return {
        id,
        closed: false,
        reason: "最终报告包含未知阻断项，需要先补充诊断映射。",
        missingEvidence: ["未知阻断项的证据定义"],
        nextCommands: ["npm run test:commercial-final-acceptance-report"],
      };
  }
}

function createImplementationBlocker(finalReport) {
  const report = finalReport.nativeRuntimeBackendImplementationReport;
  const missing = [];
  const nextCommands = ["npm run test:native-runtime-backend-implementation"];
  const v8 = report?.engines?.v8;
  const jsc = report?.engines?.javascriptcore;
  if (v8?.commercialImplementationReady !== true) {
    missing.push(`V8 调试钩子接线：需要真实接入 enable_debug_hook、breakpoint 和 step 调试链路；当前缺少${formatMissingEvidence(v8)}。`);
    nextCommands.push("npm run test:native-v8-runtime");
  }
  if (jsc?.commercialImplementationReady !== true) {
    missing.push(`JavaScriptCore 调试钩子接线：需要真实接入 enable_debug_hook、breakpoint 和 step 调试链路；当前缺少${formatMissingEvidence(jsc)}。`);
    nextCommands.push("npm run test:native-javascriptcore-runtime");
  }
  return {
    id: "native-runtime-backend-implementation",
    closed: report?.finalCommercialImplementationClosed === true,
    reason: "原生 JS 后端仍存在显式未接线能力，不能把方法占位或 unavailable 结果当作商业级实现闭合。",
    missingEvidence: [...new Set(missing)],
    nextCommands,
  };
}

function formatMissingEvidence(engineReport) {
  const missing = engineReport?.missingEvidence;
  return Array.isArray(missing) && missing.length > 0 ? missing.join("。") : "未闭合实现证据";
}

function createDependencyBlocker(finalReport) {
  const report = finalReport.nativeRuntimeBackendDependencyReport;
  const missing = [];
  if (report?.engines?.v8?.commercialDependencyReady !== true) {
    const windows = report.engines.v8.requiredTargets?.windowsX64;
    if (windows?.dependencyStatus !== "present") {
      missing.push("V8 Windows x64 SDK：需要v8.h、libplatform.h 和 Windows x64 COFF/PE 可链接库；win32/x86 V8 会被拒绝。");
    }
    const android = report.engines.v8.requiredTargets?.androidX64;
    if (android?.dependencyStatus !== "present") {
      missing.push("V8 Android x86_64 SDK：需要 ar/ELF x64 的 libv8_monolith.a 或 Puerts backend-v8 libwee8.a。");
    }
  }
  if (report?.engines?.javascriptcore?.commercialDependencyReady !== true) {
    missing.push("JavaScriptCore framework/header：需要 JavaScriptCore.framework、JavaScriptCore.h、JSContextRef.h，且 framework binary 为 x64+arm64 Mach-O。");
  }
  return {
    id: "native-runtime-backend-dependencies",
    closed: report?.finalCommercialDependencyClosed === true,
    reason: "原生 JS 后端依赖没有全部具备真实可扫描证据。",
    missingEvidence: missing,
    nextCommands: [
      "设置 JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS 指向真实 V8/JSC SDK 根目。",
      "npm run generate:native-runtime-backend-dependencies",
      "npm run validate:native-runtime-backend-dependencies-closed",
    ],
  };
}

function createV8TargetBlocker(finalReport) {
  const report = finalReport.nativeV8TargetEvidenceReport;
  const androidV8Staging = createAndroidV8StagingDiagnostics(finalReport.nativeRuntimeVariantStagingReport?.platforms?.android);
  const androidDeviceDiagnostics = inspectAndroidV8DeviceDiagnostics();
  const missing = [];
  if (report?.platforms?.windows?.closed !== true) {
    missing.push("Windows V8 目标启动日志：需要 runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke、typed binding smoke 和 x64 runtime artifact。");
  }
  if (report?.platforms?.android?.closed !== true) {
    missing.push("Android V8 目标启动日志：需要 runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke、typed binding smoke、x86_64 runtime artifact，且 APK 内包含 lib/x86_64/libjsbradge_runtime.so。");
    missing.push("Android V8 目标环境要求：ro.product.cpu.abi=x86_64；evidence JSON 必须写入 targetDevice.serial、targetDevice.primaryAbi、targetDevice.abiList 和 targetDevice.nativeBridge，并保留真实目标信息；native bridge 不能替代 x86_64 runtime 证据。");
    const abiSummary = formatAndroidDeviceAbiDiagnostics(androidDeviceDiagnostics);
    if (abiSummary) {
      missing.push(abiSummary);
    }
  }
  missing.push(renderTsDispatchSmokeRequirement());
  missing.push(typedBindingSmokeRequirement);
  missing.push(targetEvidenceSourceAuditRequirement);
  return {
    id: "native-v8-target-evidence",
    closed: report?.finalV8TargetEvidenceClosed === true,
    reason: "V8 目标运行证据尚未同时覆盖 Windows 和 Android。",
    androidV8Staging,
    androidDeviceDiagnostics,
    resolvedEvidence: createAndroidV8ResolvedEvidence(androidV8Staging),
    missingEvidence: [...new Set(missing)],
    nextCommands: [
      "npm run collect:native-v8-windows-target-evidence",
      "npm run collect:native-v8-android-device-evidence",
      "npm run validate:native-v8-target-evidence-closed",
    ],
  };
}

function inspectAndroidV8DeviceDiagnostics() {
  const candidates = [
    {
      relativePath: ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-v8-device-abi-diagnostics.json",
      diagnosticKind: "android-v8-device-abi",
    },
    {
      relativePath: ".generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json",
      diagnosticKind: "android-device-state",
    },
  ];
  for (const candidate of candidates) {
    const file = inspectFile(candidate.relativePath);
    if (file.exists) {
      return readAndroidV8DeviceDiagnosticsFile(candidate.relativePath, candidate.diagnosticKind, file);
    }
  }
  return {
    ...inspectFile(candidates[0].relativePath),
    diagnosticKind: candidates[0].diagnosticKind,
    fallbackDiagnostics: candidates.slice(1).map(candidate => candidate.relativePath),
  };
}

function readAndroidV8DeviceDiagnosticsFile(relativePath, diagnosticKind, file) {
  try {
    const report = readJson(path.join(root, relativePath));
    return {
      ...file,
      diagnosticKind,
      ok: report.ok === true,
      reason: String(report.reason || ""),
      generatedAt: String(report.generatedAt || ""),
      serial: String(report.serial || ""),
      requiredPrimaryAbi: report.requiredPrimaryAbi ? String(report.requiredPrimaryAbi) : undefined,
      deviceAbi: report.deviceAbi || undefined,
      adbDeviceState: report.adbDeviceState || {},
      adbConnectAttempts: Array.isArray(report.adbConnectAttempts) ? report.adbConnectAttempts : [],
      mumuDiagnostics: normalizeMumuDiagnostics(report.mumuDiagnostics),
      nextCommand: String(report.nextCommand || ""),
      nextAction: String(report.nextAction || ""),
    };
  } catch (error) {
    return {
      ...file,
      diagnosticKind,
      ok: false,
      reason: `invalid_diagnostics:${error && error.message ? error.message : String(error)}`,
    };
  }
}

function normalizeMumuDiagnostics(value) {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const configs = Array.isArray(value.configs)
    ? value.configs.map(config => ({
      path: String(config.path || ""),
      exists: config.exists === true,
      adbDebugMode: config.adbDebugMode == null ? null : String(config.adbDebugMode),
      adbDebugEnabled: config.adbDebugEnabled == null ? null : config.adbDebugEnabled === true,
      error: String(config.error || ""),
    }))
    : [];
  return {
    detected: value.detected === true,
    adbDebugDisabled: value.adbDebugDisabled === true,
    recommendation: String(value.recommendation || ""),
    configs,
  };
}

function formatAndroidDeviceAbiDiagnostics(diagnostics) {
  if (!diagnostics || diagnostics.exists !== true) {
    return "";
  }
  const mumuSummary = formatMumuDiagnostics(diagnostics.mumuDiagnostics);
  if (mumuSummary) {
    return mumuSummary;
  }
  const deviceAbi = diagnostics.deviceAbi || {};
  const parts = [
    diagnostics.reason ? `reason=${diagnostics.reason}` : "",
    diagnostics.requiredPrimaryAbi ? `requiredPrimaryAbi=${diagnostics.requiredPrimaryAbi}` : "",
    deviceAbi.primaryAbi ? `primaryAbi=${deviceAbi.primaryAbi}` : "",
    deviceAbi.abiList ? `abiList=${deviceAbi.abiList}` : "",
    deviceAbi.nativeBridge !== undefined ? `nativeBridge=${deviceAbi.nativeBridge}` : "",
  ].filter(Boolean);
  return parts.length > 0
    ? `Android V8 设备 ABI 诊断：${parts.join("。")}。`
    : "";
}

function formatMumuDiagnostics(mumuDiagnostics) {
  if (!mumuDiagnostics || mumuDiagnostics.detected !== true) {
    return "";
  }
  const configParts = mumuDiagnostics.configs
    .filter(config => config.path || config.exists)
    .map(config => {
      const mode = config.adbDebugMode == null ? "unknown" : config.adbDebugMode;
      const enabled = config.adbDebugEnabled == null ? "unknown" : String(config.adbDebugEnabled);
      const error = config.error ? `；error=${config.error}` : "";
      return `${config.path || "<unknown>"}：exists=${config.exists}；adb_debug.mode=${mode}；adbDebugEnabled=${enabled}${error}`;
    });
  const parts = [
    mumuDiagnostics.recommendation || "MuMu ADB 诊断已检测到，但未给出推荐动作。",
    ...configParts,
  ];
  return `MuMu ADB 诊断：${parts.join("。")}`;
}

function createAndroidV8StagingDiagnostics(android) {
  const apkRuntimeEntry = android?.apkRuntimeEntry || {};
  return {
    stagingProjectReady: android?.stagingProjectReady === true,
    targetLaunchClosed: android?.targetLaunchClosed === true,
    remainingEvidence: Array.isArray(android?.remainingEvidence) ? android.remainingEvidence.map(item => String(item)) : ["target-launch-log", "ts-dispatch-smoke"],
    runtimeArtifact: android?.runtimeArtifact || {},
    apk: android?.apk || {},
    apkRuntimeEntry: {
      path: String(apkRuntimeEntry.path || "lib/x86_64/libjsbradge_runtime.so"),
      exists: apkRuntimeEntry.exists === true,
      sizeBytes: Number(apkRuntimeEntry.sizeBytes || 0),
      sha256: String(apkRuntimeEntry.sha256 || ""),
      matchesRuntimeArtifact: apkRuntimeEntry.matchesRuntimeArtifact === true,
    },
  };
}

function createAndroidV8ResolvedEvidence(staging) {
  return [
    `Android V8 装配项目就绪=${staging.stagingProjectReady === true}`,
    `APK runtime entry：${staging.apkRuntimeEntry.path}，exists=${staging.apkRuntimeEntry.exists === true}，sha256=${staging.apkRuntimeEntry.sha256 || "-"}，matchesRuntimeArtifact=${staging.apkRuntimeEntry.matchesRuntimeArtifact === true}`,
    `Android V8 装配剩余证据=${staging.remainingEvidence.join(", ")}`,
  ];
}

function createJscTargetBlocker(finalReport) {
  const report = finalReport.nativeJscTargetEvidenceReport;
  const missing = [];
  if (report?.platforms?.ios?.closed !== true) {
    missing.push("iOS JavaScriptCore 目标启动日志：需要真机启动记录、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke。");
  }
  if (report?.platforms?.macos?.closed !== true) {
    missing.push("macOS JavaScriptCore 目标启动日志：需要目标机器启动记录、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke。");
  }
  missing.push("runtimeBackend=javascriptcore 和 dispatcherBackend=native-typed-binding：日志必须证明没有静默回退到 quickjs-ng、gd-reference 或其他后端。");
  missing.push(typedBindingSmokeRequirement);
  missing.push(targetEvidenceSourceAuditRequirement);
  return {
    id: "native-jsc-target-evidence",
    closed: report?.finalJscTargetEvidenceClosed === true,
    reason: "JavaScriptCore 目标运行证据尚未同时覆盖 iOS 或 macOS。",
    missingEvidence: [...new Set(missing)],
    nextCommands: [
      "npm run collect:native-jsc-ios-target-evidence",
      "npm run collect:native-jsc-macos-target-evidence",
      "npm run validate:native-jsc-target-evidence-closed",
    ],
  };
}

function createNativeTargetPlatformBlocker(finalReport) {
  const report = finalReport.nativeTargetPlatformEvidenceReport;
  const missing = [];
  missing.push("runtimeBackend=quickjs-ng：启动日志必须包含 runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke。");
  if (report?.platforms?.ios?.closed !== true) {
    missing.push("iOS 真机目标证据：需要.ipa、arm64 Mach-O、真机启动日志、TS dispatch smoke 和 typed binding smoke。");
  }
  if (report?.platforms?.macos?.closed !== true) {
    missing.push("macOS 目标机器证据：需要.zip、x64+arm64 universal Mach-O、目标机器启动日志、TS dispatch smoke 和 typed binding smoke。");
  }
  missing.push(typedBindingSmokeRequirement);
  missing.push(targetEvidenceSourceAuditRequirement);
  return {
    id: "native-target-platform-evidence",
    closed: report?.finalNativeTargetEvidenceClosed === true,
    reason: "Apple 目标平台证据尚未同时覆盖 iOS 真机和 macOS 目标机器。",
    missingEvidence: missing,
    nextCommands: [
      "npm run collect:native-target-ios-evidence",
      "npm run collect:native-target-macos-evidence",
      "npm run validate:native-target-platform-evidence-closed",
    ],
  };
}

function renderMarkdown(model) {
  return [
    "# 最终商业级阻断诊断",
    "",
    `- 当前范围最终商业级闭合：${model.finalFullPlatformCommercialClosed ? "是" : "否"}`,
    `- 最终证据已就绪：${model.finalCommercialEvidenceReady ? "是" : "否"}`,
    `- 可以通知最终验收：${model.canNotifyFinalAcceptance ? "是" : "否"}`,
    model.canNotifyFinalAcceptance ? "" : "- 当前结论：不能通知最终验收。",
    "",
    "| 阻断项 | 闭合 | 原因 | 已确认证据 | 缺失证据 | 下一步命令 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...model.blockers.map(blocker => renderTableRow([
      `\`${blocker.id}\``,
      blocker.closed ? "是" : "否",
      blocker.reason,
      formatResolvedEvidence(blocker.resolvedEvidence),
      blocker.missingEvidence.join("<br>"),
      blocker.nextCommands.map(command => `\`${command}\``).join("<br>"),
    ])),
    "",
    "## 当前可复核基。",
    "",
    model.currentBaselineClosedPlatforms.map(platform => `- ${platform}`).join("\n"),
    "",
  ].filter(Boolean).join("\n");
}

function renderTableRow(cells) {
  return `| ${cells.join(" | ")} |`;
}

function formatResolvedEvidence(items) {
  return Array.isArray(items) && items.length > 0 ? items.join("<br>") : "-";
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function inspectFile(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return {
      path: relativePath.replace(/\\/g, "/"),
      exists: false,
    };
  }
  const stat = fs.statSync(absolutePath);
  return {
    path: relativePath.replace(/\\/g, "/"),
    exists: true,
    sizeBytes: stat.size,
  };
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少最终商业阻断诊断：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`最终商业阻断诊断不是最新：${relative(filePath)}`);
  }
}

function relative(filePath) {
  return path.relative(root, path.resolve(filePath)).replace(/\\/g, "/");
}
