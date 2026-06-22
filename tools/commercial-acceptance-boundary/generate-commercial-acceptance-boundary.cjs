#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../../mini-game-host/shared-sdk/commercial-manifest.js");
const { renderTypedBindingSmokeRequirement } = require("../commercial-final-acceptance-report/typed-binding-smoke-contract.cjs");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const jsonPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.json");
const markdownPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.md");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const NATIVE_V8_TARGET_EVIDENCE_REPORT = ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json";
const NATIVE_TYPED_BINDING_PERFORMANCE_REPORT = ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json";
const NATIVE_TYPED_BINDING_PERFORMANCE_MARKDOWN = ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.md";
const MINIGAME_TYPED_ABI_PERFORMANCE_REPORT = ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json";
const MINIGAME_TYPED_ABI_PERFORMANCE_MARKDOWN = ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.md";
const NATIVE_SCRIPT_LANGUAGE_COMMERCIAL_REPORT = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json";
const NATIVE_SCRIPT_LANGUAGE_COMMERCIAL_MARKDOWN = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.md";
const nativeV8TargetEvidenceReport = readJsonIfExists(NATIVE_V8_TARGET_EVIDENCE_REPORT);
const nativeV8TargetEvidenceClosed = nativeV8TargetEvidenceReport?.finalV8TargetEvidenceClosed === true;
const minigameTypedAbiPerformanceReport = readJsonIfExists(MINIGAME_TYPED_ABI_PERFORMANCE_REPORT);
const minigameTypedAbiRuntimeEvidenceClosed = isMinigameTypedAbiRuntimeEvidenceClosed(minigameTypedAbiPerformanceReport);
const typedBindingSmokeRequirement = renderTypedBindingSmokeRequirement();
const nativeV8TargetEvidenceStatusText = nativeV8TargetEvidenceClosed
  ? `V8 Windows/Android 目标证据已闭合；该门禁用于复验 artifact、runtimeBackend=v8、dispatcherBackend=native-typed-binding 启动日志、TS dispatch smoke 和 typed binding smoke；${typedBindingSmokeRequirement}。`
  : `Windows V8 目标证据已闭合；Android V8 目标证据尚未闭合时，必须使用 primaryAbi=x86_64 的目标设备或模拟器采集证据，native bridge 或 abiList 中的其他 ABI 不能替代 x86_64 runtime 证据；该门禁用于采集并复验 artifact、runtimeBackend=v8、dispatcherBackend=native-typed-binding 启动日志、TS dispatch smoke 和 typed binding smoke；${typedBindingSmokeRequirement}；未通过前不能声明 V8 可选商业后端聚合闭合。`;
const nativeRuntimeBackendImplementationEvidenceText = nativeV8TargetEvidenceClosed
  ? "QuickJS-ng、V8 和 JavaScriptCore 均具备真实 NativeJsRuntimeBackend 适配类、selector 接入和 no-fallback 实现门禁；V8 Windows/Android 目标证据已闭合；JavaScriptCore 商业可选仍需 iOS/macOS 目标运行证据。"
  : "QuickJS-ng、V8 和 JavaScriptCore 均具备真实 NativeJsRuntimeBackend 适配类、selector 接入和 no-fallback 实现门禁；V8 实现存在，Windows V8 目标证据已闭合；Android V8 目标证据只接受 primaryAbi=x86_64 的目标设备或模拟器闭合，native bridge 不能替代 x86_64 runtime 证据；JavaScriptCore 商业可选仍需 iOS/macOS 目标运行证据。";
const FINAL_COMMERCIAL_EVIDENCE_BLOCKERS = Object.freeze([
  ...(minigameTypedAbiRuntimeEvidenceClosed ? [] : ["minigame-typed-abi-performance-report"]),
  ...(nativeV8TargetEvidenceClosed ? [] : ["native-v8-target-evidence"]),
]);
const finalCommercialClosed = FINAL_COMMERCIAL_EVIDENCE_BLOCKERS.length === 0 &&
  FINAL_COMMERCIAL_BLOCKERS.length === 0;

const boundary = {
  schemaVersion: 1,
  generatedBy: "tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs",
  finalCommercialClosed,
  finalCommercialScope:
    "current-supported-platforms-with-ios-macos-excluded-until-runner-available",
  excludedFromCurrentFinalValidation: [
    {
      id: "ios",
      reason: "当前没有 iOS 目标设备或 runner，按用户确认不纳入本轮最终商业级验证范围。",
    },
    {
      id: "macos",
      reason: "当前没有 macOS 目标机或 runner，按用户确认不纳入本轮最终商业级验证范围。",
    },
    {
      id: "javascriptcore",
      reason: "JavaScriptCore 商业目标证据依赖 iOS/macOS 目标运行环境，随 Apple 平台后续扩展验证。",
    },
  ],
  finalCommercialBlocker: finalCommercialClosed ? "none" : "final-evidence-validation-required",
  finalCommercialEvidenceBlockers: [...FINAL_COMMERCIAL_EVIDENCE_BLOCKERS],
  finalCommercialPlatformBlockers: [...FINAL_COMMERCIAL_BLOCKERS],
  finalCommercialBlockers: uniqueList([
    ...FINAL_COMMERCIAL_EVIDENCE_BLOCKERS,
    ...FINAL_COMMERCIAL_BLOCKERS,
  ]),
  currentCommercialBaselineClosedPlatforms: [
    "godot-editor",
    "wechat",
    "douyin",
    "windows",
    "android",
  ],
  sourceEvidence: {
    wechatPackageManifest: "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json",
    douyinPackageManifest: "godot-js-bridge-demo/build/douyingame/jsbradge.package.json",
    wechatCommercialReleaseSummary: ".generated-checks/wechat-commercial-release/wechat-commercial-release.json",
    douyinCommercialReleaseSummary: ".generated-checks/douyin-commercial-release/douyin-commercial-release.json",
    nativeArtifacts: {
      windowsExecutable: "godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe",
      windowsRuntime: "godot-js-bridge-demo/build/windows-embedded-js/jsbradge_runtime.dll",
      androidApk: "godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk",
    },
    nativeExportGates: {
      macosStaticGate: "test:macos-embedded-runtime",
      macosTargetExportGate: "test:godot-macos-embedded-export",
    },
    nativeRuntimeBuildToolchain: {
      report: ".generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json",
      gate: "test:native-runtime-build-toolchain",
    },
    nativeRuntimeBackendImplementation: {
      report: ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json",
      gate: "test:native-runtime-backend-implementation",
    },
    nativeScriptLanguageCommercialReport: {
      report: NATIVE_SCRIPT_LANGUAGE_COMMERCIAL_REPORT,
      markdown: NATIVE_SCRIPT_LANGUAGE_COMMERCIAL_MARKDOWN,
      gate: "test:native-script-language-commercial-report",
    },
    nativeTypedBindingPerformance: {
      report: NATIVE_TYPED_BINDING_PERFORMANCE_REPORT,
      markdown: NATIVE_TYPED_BINDING_PERFORMANCE_MARKDOWN,
      gate: "test:native-typed-binding-performance-report",
    },
    minigameTypedAbiPerformance: {
      report: MINIGAME_TYPED_ABI_PERFORMANCE_REPORT,
      markdown: MINIGAME_TYPED_ABI_PERFORMANCE_MARKDOWN,
      gate: "test:minigame-typed-abi-performance-report",
    },
    nativeV8TargetEvidence: {
      template: "docs/project/native-v8-target-evidence-template.json",
      documentation: "docs/project/native-v8-target-evidence.md",
      report: NATIVE_V8_TARGET_EVIDENCE_REPORT,
      gate: "test:native-v8-target-evidence",
    },
    nativeJscTargetEvidence: {
      template: "docs/project/native-jsc-target-evidence-template.json",
      documentation: "docs/project/native-jsc-target-evidence.md",
      report: ".generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json",
      gate: "test:native-jsc-target-evidence",
    },
    nativeTargetPlatformEvidence: {
      template: "docs/project/native-target-platform-evidence-template.json",
      documentation: "docs/project/native-target-platform-evidence.md",
      report: ".generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json",
      gate: "test:native-target-platform-evidence",
    },
  },
  closedEvidence: {
    manifestFullMatrix: {
      status: "closed-current-platform-baseline",
      gate: "test:minigame-commercial-manifest-contract",
      wechat: "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json#/commercialManifest",
      douyin: "godot-js-bridge-demo/build/douyingame/jsbradge.package.json#/commercialManifest",
    },
    quickjsVmStepDebugger: {
      status: "closed-current-platform-baseline",
      gate: "test:godot-ts-debugger-boundary-controls",
      evidence:
        "VM pause 调用栈、源码行 step、TS 源码行 VM breakpoint、hitCondition 断点策略矩阵和 QuickJS 原生 args/locals 只读快照已通过自动门禁。",
      localVariablesProtocol: "quickjsVmDebugHook.localVariables",
      nativeLocalsAvailable: true,
      nativeLocalsCompleteness: "args-and-locals-readonly-snapshot",
    },
    editorPanelWatchSnapshot: {
      status: "closed-current-platform-baseline",
      gate: "test:godot-ts-debugger-editor-panel",
      evidence:
        "编辑器调试面板可导出包含 watchExpressions 和最近一次只读 watchResults 的 jsbradge-debug-v1 面板协议快照，支持 jsbradge-debug-profile-file-v1 Profile 文件导入/导出和损坏文件结构化拒绝，并支持 jsbradge-debug-session-file-v1 调试会话文件导入/导出以恢复 debugConfig 与 watchResults，供 headless/团队复现消费。",
      protocolFeature: "editor-panel-watch-expression-snapshot",
      watchResultFeature: "watch-expression-batch-readonly-evaluate",
      profileFileSchema: "jsbradge-debug-profile-file-v1",
      sessionFileSchema: "jsbradge-debug-session-file-v1",
      sessionFileImportRestores: "debugConfig-and-watchResults",
      scopeBoundary: "面板协议快照证据，不声明为 V8 inspector 或 runtime 原生 watch store。",
    },
    ...(minigameTypedAbiRuntimeEvidenceClosed ? {
      minigameTypedAbiRuntimeEvidence: {
        id: "minigame-typed-abi-performance-report",
        status: "closed-final-evidence",
        gate: "test:minigame-typed-abi-performance-report",
        evidence:
          "微信/抖音 runtime-observed `typed-abi-smoke-passed` 已闭合，证明宿主 JSVM 经由 dispatcherBackend=web-wasm-typed-abi 访问 Godot Web/WASM typed ABI。",
      },
    } : {}),
  },
  automaticGates: [
    {
      script: "test:cross-platform-commercial-acceptance",
      scope: "微信、抖音、编辑器、Windows、Android 当前商业基线总门禁",
      evidence: "包结构、runtime backend、TS 业务归属、Renderer 边界、启动诊断和平台矩阵断言",
    },
    {
      script: "test:js-runtime-backend-contract",
      scope: "原生 JS 后端能力矩阵",
      evidence: "QuickJS-ng 当前原生商业默认后端；V8 Windows/Android 目标后端实现门禁；JavaScriptCore Apple 目标后端实现门禁；三者均保持 no-fallback 选择契约。",
    },
    {
      script: "test:godot-ts-commercial-dev-workflow",
      scope: "Godot 编辑器商业开发链路",
      evidence: "真实 Godot API dump、TS 脚本槽位、Inspector exports、原生导出和工具链门禁",
    },
    {
      script: "test:native-script-language-commercial-report",
      scope: "Godot ScriptLanguage 商业证据报告",
      evidence: "ScriptLanguage 商业证据报告证明 JsBradgeScriptLanguage、原生脚本槽位、typed lifecycle 和 ScriptInstance 生命周期走 TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> native-typed-binding -> Godot；componentFallbackAllowed=false；dispatcherBackend=native-typed-binding；GodotJS 对标剩余 REPL、runtime-observed 热重载、V8 inspector 和目标平台证据。",
    },
    {
      script: "test:node-toolchain-dependencies",
      scope: "Node/TypeScript 工具链可复现依赖",
      evidence: "package.json 与 package-lock.json 必须精确锁定 TypeScript 编译器，build/check/类型导出不能依赖全局 tsc。",
    },
    {
      script: "test:godot-ts-editor-debugger-commercial",
      scope: "编辑器 TS 诊断与调试协议商业基线",
      evidence: "source map、console、diagnostics、debug protocol 和 ScriptLanguage 调试快照",
    },
    {
      script: "test:godot-ts-debugger-editor-panel",
      scope: "编辑器调试工作台 UI 基线",
      evidence: "bottom panel、断点列表、console、diagnostics、debug hits 和变量快照视图",
    },
    {
      script: "test:commercial-startup-diagnostics",
      scope: "商业启动诊断",
      evidence: "jsbradge-startup-summary、runtime backend、平台标识、错误模型和人工采样边界",
    },
    {
      script: "test:native-runtime-backend-dependencies",
      scope: "原生 JS Runtime 后端依赖探测",
      evidence: "QuickJS-ng 源码依赖存在；V8 按 Puerts backend-v8 或显式 SDK 扫描；JavaScriptCore 按 Apple 系统 framework 链接规则扫描；依赖闭合不替代目标运行证据。",
    },
    {
      script: "test:godot-export-lock",
      scope: "Godot 工程导出串行化",
      evidence: "Windows、Android、Web、iOS、macOS 导出脚本必须通过共享工程锁执行，避免 GDExtension 临时库和 project.godot 并发冲突。",
    },
    {
      script: "test:native-typed-binding-runtime",
      scope: "原生 native-typed-binding 主路径门禁",
      evidence: "TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall；PAPI 不属于商业热路径。",
    },
    {
      script: "test:godot-typed-api",
      scope: "TypeScript typed facade 与 Godot API 绑定门禁",
      evidence: "TypeScript 侧通过 generated typed API 调用 Godot 对象、值类型和输入路径，不通过 papi.object.call/get/set。",
    },
    {
      script: "test:minigame-typed-abi",
      scope: "微信/抖音 web-wasm-typed-abi 主路径门禁",
      evidence: "TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct；小游戏侧不承载业务逻辑，不走 web-wasm-cpp PAPI。",
    },
    {
      script: "test:web-minigame-native-runtime-isolation",
      scope: "小游戏 Web runtime 隔离",
      evidence: "小游戏 Web 包不把业务 TS 切回内嵌原生 JS runtime；微信/抖音业务 TS 继续走宿主 JSVM。",
    },
    {
      script: "test:native-typed-binding-performance-report",
      scope: "native-typed-binding 性能报告",
      evidence: "native-typed-binding 性能报告：avgDispatchMs、peakMemory、dispatcherBackend=native-typed-binding；PAPI 只作为 baselinePapi 指标，不属于商业热路径。",
    },
    {
      script: "test:minigame-typed-abi-performance-report",
      scope: "web-wasm-typed-abi 性能报告",
      evidence: "web-wasm-typed-abi 性能报告：微信/抖音、wechat-jsvm、douyin-jsvm、typed-abi-smoke-passed；PAPI 只作为 baselinePapi 指标，不属于商业热路径。",
    },
    {
      script: "test:commercial-no-papi-hotpath",
      scope: "商业热路径 PAPI 禁入门禁",
      evidence: "PAPI 不属于商业热路径；商业 runtime、typed facade、小游戏 typed ABI 和原生 runtime 主路径不得依赖 papi.object.call/get/set 或 NativeGodotPapiDispatcher。",
    },
    {
      script: "test:native-v8-target-evidence",
      scope: "V8 目标构建、启动日志、TS dispatch smoke 和 typed binding smoke 证据包门禁",
      evidence: nativeV8TargetEvidenceStatusText,
    },
    {
      script: "test:native-jsc-target-evidence",
      scope: "JavaScriptCore 目标运行证据包门禁",
      evidence: `JavaScriptCore 适配类和 Apple framework 构建接入存在不等于商业可选；必须提供 iOS/macOS artifact、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-typed-binding 启动日志、TS dispatch smoke 和 typed binding smoke；${typedBindingSmokeRequirement}。`,
    },
    {
      script: "test:native-runtime-backend-implementation",
      scope: "原生 JS Runtime 后端真实实现证据",
      evidence: nativeRuntimeBackendImplementationEvidenceText,
    },
    {
      script: "test:native-runtime-build-toolchain",
      scope: "原生 runtime 可复现构建工具链与 artifact 新鲜度",
      evidence: "Python/SCons/godot-cpp、native 源码清单、Windows/Android artifact SHA256 与源码 mtime 新鲜度报告。",
    },
    {
      script: "test:macos-embedded-runtime",
      scope: "macOS 导出静态门禁",
      evidence: "macOS export preset、GDExtension dylib 映射、SCons macOS 分支和目标机导出 runner 规则",
    },
    {
      script: "test:native-target-platform-evidence",
      scope: "iOS/macOS 目标机证据包门禁",
      evidence: `证据包 schema、模板检查、artifact SHA256、启动日志、QuickJS-ng embedded runtime、TS dispatch smoke、typed binding smoke 和设备/runner 信息；${typedBindingSmokeRequirement}。`,
    },
    {
      script: "test:godot-native-runtime-stability",
      scope: "原生 QuickJS-ng 稳定性压力门禁",
      evidence: "长时间 dispatch、异常隔离、GC、reload 后重新注册、稳定性报告容量断言和 QuickJS-ng 内存采样",
    },
    {
      script: "test:godot-native-runtime-soak",
      budgetEnv: "JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES",
      scope: "原生 QuickJS-ng soak 与内存趋势门禁",
      evidence: "2000 次真实 TS 负载 dispatch、跨时间窗口内存趋势、峰值单调、recent buffer 容量和 reload 后契约",
    },
  ],
  manualAcceptance: [
    {
      id: "wechat-basketball",
      platform: "微信",
      status: "passed",
      evidence: "篮球 profile 人工验收：真实 Godot WebGL direct 画面，点击投篮进入 Godot/TS 链路，无小游戏侧业务重绘。",
    },
    {
      id: "douyin-basketball",
      platform: "抖音",
      status: "passed",
      evidence: "篮球 profile 人工验收：真实 Godot WebGL direct 画面，触摸输入正常，runtime evidence 门禁可复验。",
    },
    {
      id: "windows-basketball",
      platform: "Windows",
      status: "passed",
      evidence: "Windows 篮球场景人工验收通过，原生 backend 为 quickjs-ng。",
    },
    {
      id: "android-device-apk",
      platform: "Android",
      status: "passed",
      evidence: "Android 真机 APK 人工验收通过，原生 backend 为 quickjs-ng。",
    },
  ],
  notClosed: [
    {
      id: "ios-device",
      status: "deferred-out-of-current-final-scope",
      reason: "当前没有 iOS 目标设备或 runner，按用户确认不纳入本轮最终商业级验证范围；后续有设备后补目标运行证据。",
    },
    {
      id: "macos-runner",
      status: "deferred-out-of-current-final-scope",
      reason: "当前没有 macOS 目标机或 runner，按用户确认不纳入本轮最终商业级验证范围；后续有机器后补目标运行证据。",
    },
    {
      id: "jsc-target-validation",
      status: "deferred-out-of-current-final-scope",
      reason: "JavaScriptCore 后端实现与依赖可审计，但商业目标证据依赖 iOS/macOS 目标运行环境；随 Apple 平台后续扩展验证。",
    },
    ...(nativeV8TargetEvidenceClosed ? [] : [{
      id: "v8-target-validation",
      status: "implemented-awaiting-target-validation",
      reason: "V8 原生 JS runtime 后端已有真实适配类、selector 接入和 Puerts backend-v8 依赖扫描；Windows V8 目标证据已闭合；最终聚合闭合仍需 Android V8 x86_64 目标构建、启动日志、dispatcherBackend=native-typed-binding、TS dispatch smoke、typed binding smoke 和当前 APK/runtime artifact 匹配证据，Android 证据只接受 primaryAbi=x86_64 的目标设备或模拟器；native bridge 不能替代 x86_64 runtime 证据。",
    }]),
  ],
  claimPolicy: {
    canClaimCurrentCommercialBaseline: true,
    canClaimFinalFullPlatformCommercialClosure: finalCommercialClosed,
    requiredFinalClosureEvidence: [
      ...(minigameTypedAbiRuntimeEvidenceClosed ? [] : [
        "minigame-typed-abi-performance-report：微信/抖音都必须提供 runtime-observed `typed-abi-smoke-passed` web-wasm-typed-abi 样本，证明宿主 JSVM 经由 dispatcherBackend=web-wasm-typed-abi 访问 Godot Web/WASM typed ABI",
      ]),
      ...(nativeV8TargetEvidenceClosed ? [] : ["native-v8-target-evidence：Android V8 目标运行证据闭合，并复验 Windows/Android V8 聚合报告；Android 证据只接受 primaryAbi=x86_64 的目标设备或模拟器，native bridge 不能替代 x86_64 runtime 证据；必须证明 dispatcherBackend=native-typed-binding、TS dispatch smoke 和 typed binding smoke"]),
    ],
  },
};

for (const gate of boundary.automaticGates) {
  if (!packageJson.scripts[gate.script]) {
    throw new Error(`Missing package.json script referenced by commercial boundary: ${gate.script}`);
  }
}

function renderMarkdown(model) {
  return [
    "# 商业验收边界清单",
    "",
    "> 本文档由 `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs` 生成。",
    "",
    `最终商业闭合：${model.finalCommercialClosed ? "已闭合" : "未闭合"}`,
    `最终阻断项：${model.finalCommercialBlocker}`,
    `最终阻断项列表：${model.finalCommercialBlockers.join("、")}`,
    `最终证据阻断项列表：${model.finalCommercialEvidenceBlockers.join("、")}`,
    `最终平台阻断项列表：${model.finalCommercialPlatformBlockers.join("、")}`,
    "",
    "## 当前商业基线证据范围",
    "",
    "- 微信、抖音、Godot 编辑器、Windows、Android 属于当前最终商业级验证范围。",
    "- iOS/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 证据不纳入本轮最终商业级验证范围；后续有设备后作为扩展闭合。",
    "",
    "## 机器证据来源",
    "",
    "| 证据 | 路径 |",
    "| --- | --- |",
    `| 微信包 manifest | \`${model.sourceEvidence.wechatPackageManifest}\` |`,
    `| 抖音包 manifest | \`${model.sourceEvidence.douyinPackageManifest}\` |`,
    `| 微信商业发布摘要 | \`${model.sourceEvidence.wechatCommercialReleaseSummary}\` |`,
    `| 抖音商业发布摘要 | \`${model.sourceEvidence.douyinCommercialReleaseSummary}\` |`,
    `| Windows 可执行文件 | \`${model.sourceEvidence.nativeArtifacts.windowsExecutable}\` |`,
    `| Windows runtime | \`${model.sourceEvidence.nativeArtifacts.windowsRuntime}\` |`,
    `| Android APK | \`${model.sourceEvidence.nativeArtifacts.androidApk}\` |`,
    `| macOS 导出静态门禁 | \`npm run ${model.sourceEvidence.nativeExportGates.macosStaticGate}\` |`,
    `| macOS 目标机导出门禁 | \`npm run ${model.sourceEvidence.nativeExportGates.macosTargetExportGate}\` |`,
    `| 原生 runtime 构建工具链报告 | \`${model.sourceEvidence.nativeRuntimeBuildToolchain.report}\` |`,
    `| 原生 runtime 构建工具链门禁 | \`npm run ${model.sourceEvidence.nativeRuntimeBuildToolchain.gate}\` |`,
    `| 原生 JS Runtime 后端实现报告 | \`${model.sourceEvidence.nativeRuntimeBackendImplementation.report}\` |`,
    `| 原生 JS Runtime 后端实现门禁 | \`npm run ${model.sourceEvidence.nativeRuntimeBackendImplementation.gate}\` |`,
    `| Godot ScriptLanguage 商业证据报告 | \`${model.sourceEvidence.nativeScriptLanguageCommercialReport.report}\` |`,
    `| Godot ScriptLanguage 商业证据报告 Markdown | \`${model.sourceEvidence.nativeScriptLanguageCommercialReport.markdown}\` |`,
    `| Godot ScriptLanguage 商业证据报告门禁 | \`npm run ${model.sourceEvidence.nativeScriptLanguageCommercialReport.gate}\` |`,
    `| native-typed-binding 性能报告 | \`${model.sourceEvidence.nativeTypedBindingPerformance.report}\` |`,
    `| native-typed-binding 性能报告 Markdown | \`${model.sourceEvidence.nativeTypedBindingPerformance.markdown}\` |`,
    `| native-typed-binding 性能报告门禁 | \`npm run ${model.sourceEvidence.nativeTypedBindingPerformance.gate}\` |`,
    `| web-wasm-typed-abi 性能报告 | \`${model.sourceEvidence.minigameTypedAbiPerformance.report}\` |`,
    `| web-wasm-typed-abi 性能报告 Markdown | \`${model.sourceEvidence.minigameTypedAbiPerformance.markdown}\` |`,
    `| web-wasm-typed-abi 性能报告门禁 | \`npm run ${model.sourceEvidence.minigameTypedAbiPerformance.gate}\` |`,
    `| V8 目标证据包模板 | \`${model.sourceEvidence.nativeV8TargetEvidence.template}\` |`,
    `| V8 目标证据包说明 | \`${model.sourceEvidence.nativeV8TargetEvidence.documentation}\` |`,
    `| V8 目标证据包报告 | \`${model.sourceEvidence.nativeV8TargetEvidence.report}\` |`,
    `| V8 目标证据包门禁 | \`npm run ${model.sourceEvidence.nativeV8TargetEvidence.gate}\` |`,
    `| JavaScriptCore 目标证据包模板 | \`${model.sourceEvidence.nativeJscTargetEvidence.template}\` |`,
    `| JavaScriptCore 目标证据包说明 | \`${model.sourceEvidence.nativeJscTargetEvidence.documentation}\` |`,
    `| JavaScriptCore 目标证据包报告 | \`${model.sourceEvidence.nativeJscTargetEvidence.report}\` |`,
    `| JavaScriptCore 目标证据包门禁 | \`npm run ${model.sourceEvidence.nativeJscTargetEvidence.gate}\` |`,
    `| iOS/macOS 证据包模板 | \`${model.sourceEvidence.nativeTargetPlatformEvidence.template}\` |`,
    `| iOS/macOS 证据包说明 | \`${model.sourceEvidence.nativeTargetPlatformEvidence.documentation}\` |`,
    `| iOS/macOS 证据包报告 | \`${model.sourceEvidence.nativeTargetPlatformEvidence.report}\` |`,
    `| iOS/macOS 证据包门禁 | \`npm run ${model.sourceEvidence.nativeTargetPlatformEvidence.gate}\` |`,
    "",
    "## 已闭合证据",
    "",
    "| ID | 状态 | 门禁 | 证据 |",
    "| --- | --- | --- | --- |",
    `| \`manifestFullMatrix\` | ${model.closedEvidence.manifestFullMatrix.status} | \`npm run ${model.closedEvidence.manifestFullMatrix.gate}\` | 微信 \`${model.closedEvidence.manifestFullMatrix.wechat}\`；抖音 \`${model.closedEvidence.manifestFullMatrix.douyin}\` |`,
    `| \`quickjsVmStepDebugger\` | ${model.closedEvidence.quickjsVmStepDebugger.status} | \`npm run ${model.closedEvidence.quickjsVmStepDebugger.gate}\` | ${model.closedEvidence.quickjsVmStepDebugger.evidence} ${model.closedEvidence.quickjsVmStepDebugger.localVariablesProtocol} nativeLocalsAvailable=${model.closedEvidence.quickjsVmStepDebugger.nativeLocalsAvailable} nativeLocalsCompleteness=${model.closedEvidence.quickjsVmStepDebugger.nativeLocalsCompleteness} |`,
    `| \`editorPanelWatchSnapshot\` | ${model.closedEvidence.editorPanelWatchSnapshot.status} | \`npm run ${model.closedEvidence.editorPanelWatchSnapshot.gate}\` | ${model.closedEvidence.editorPanelWatchSnapshot.evidence} protocolFeature=${model.closedEvidence.editorPanelWatchSnapshot.protocolFeature} watchResultFeature=${model.closedEvidence.editorPanelWatchSnapshot.watchResultFeature} profileFileSchema=${model.closedEvidence.editorPanelWatchSnapshot.profileFileSchema} sessionFileSchema=${model.closedEvidence.editorPanelWatchSnapshot.sessionFileSchema} sessionFileImportRestores=${model.closedEvidence.editorPanelWatchSnapshot.sessionFileImportRestores}；${model.closedEvidence.editorPanelWatchSnapshot.scopeBoundary} |`,
    ...(model.closedEvidence.minigameTypedAbiRuntimeEvidence ? [
      `| \`${model.closedEvidence.minigameTypedAbiRuntimeEvidence.id}\` | ${model.closedEvidence.minigameTypedAbiRuntimeEvidence.status} | \`npm run ${model.closedEvidence.minigameTypedAbiRuntimeEvidence.gate}\` | ${model.closedEvidence.minigameTypedAbiRuntimeEvidence.evidence} |`,
    ] : []),
    "",
    "## 自动门禁",
    "",
    "| 命令 | 范围 | 证据 |",
    "| --- | --- | --- |",
    ...model.automaticGates.map(gate => {
      const budgetEvidence = gate.budgetEnv ? `${gate.evidence}; budgetEnv=${gate.budgetEnv}` : gate.evidence;
      return `| \`npm run ${gate.script}\` | ${gate.scope} | ${budgetEvidence} |`;
    }),
    "",
    "## 人工验收",
    "",
    "| ID | 平台 | 状态 | 证据 |",
    "| --- | --- | --- | --- |",
    ...model.manualAcceptance.map(item => `| \`${item.id}\` | ${item.platform} | ${item.status} | ${item.evidence} |`),
    "",
    "## 未闭合项",
    "",
    "| ID | 状态 | 原因 |",
    "| --- | --- | --- |",
    ...model.notClosed.map(item => `| \`${item.id}\` | ${item.status} | ${item.reason} |`),
    "",
    "## 声明策略",
    "",
    `- 当前商业基线证据：${model.claimPolicy.canClaimCurrentCommercialBaseline ? "可复核" : "不可复核"}`,
    `- 当前范围最终商业级闭合：${model.claimPolicy.canClaimFinalFullPlatformCommercialClosure ? "可声明" : "不可声明"}`,
    ...(model.claimPolicy.canClaimFinalFullPlatformCommercialClosure ? [] : [
      "- 不得声明完整最终商业级全平台闭合，直到上述最终证据全部闭合。",
    ]),
    "- 当前范围最终闭合仍需：",
    ...model.claimPolicy.requiredFinalClosureEvidence.map(item => `  - ${item}`),
    "",
  ].join("\n");
}

const json = `${JSON.stringify(boundary, null, 2)}\n`;
const markdown = withUtf8Bom(renderMarkdown(boundary));

if (process.argv.includes("--check")) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  console.log("商业验收边界清单已是最新。");
} else {
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(markdownPath, markdown, "utf8");
  console.log(`已生成商业验收边界清单：${jsonPath}`);
  console.log(`已生成商业验收边界清单：${markdownPath}`);
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`商业验收边界清单缺失：${filePath}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`商业验收边界清单不是最新：${filePath}`);
  }
}

function readJsonIfExists(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

function isMinigameTypedAbiRuntimeEvidenceClosed(report) {
  if (!report) {
    return false;
  }
  if (
    report.schemaVersion !== 1 ||
    report.kind !== "minigame-typed-abi-performance-report" ||
    report.runtimeKind !== "minigame-host" ||
    report.dispatcherBackend !== "web-wasm-typed-abi" ||
    report.finalExternalPerformanceClaimAllowed !== false
  ) {
    return false;
  }
  return ["wechat", "douyin"].every(platformId => {
    const platform = report.platforms?.[platformId];
    return typeof platform?.runtimeBackend === "string" &&
      platform.dispatcherBackend === "web-wasm-typed-abi" &&
      platform.runtimeObserved === "typed-abi-smoke-passed" &&
      Number.isFinite(platform.sampleCount) &&
      platform.sampleCount >= 1000 &&
      Number.isFinite(platform.typed?.avgDispatchMs) &&
      Number.isFinite(platform.baselinePapi?.avgDispatchMs) &&
      platform.typed.avgDispatchMs < platform.baselinePapi.avgDispatchMs;
  });
}

function uniqueList(items) {
  return Array.from(new Set(items.filter(Boolean)));
}
