#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { renderTsDispatchSmokeRequirement } = require("./ts-dispatch-smoke-contract.cjs");
const { renderPapiDispatchSmokeRequirement } = require("./papi-dispatch-smoke-contract.cjs");
const {
  renderMacosJscTargetRunnerRequirement,
  renderMacosNativeTargetRunnerRequirement,
} = require("./macos-target-runner-contract.cjs");
const { withUtf8Bom } = require("./utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputJsonPath = path.join(root, "docs", "project", "commercial-final-evidence-package-checklist.json");
const outputMarkdownPath = path.join(root, "docs", "project", "commercial-final-evidence-package-checklist.md");

const checklist = addSourceAuditRequirements(createChecklist());
const json = `${JSON.stringify(checklist, null, 2)}\n`;
const markdown = withUtf8Bom(renderMarkdown(checklist));

if (process.argv.includes("--check")) {
  assertFresh(outputJsonPath, json);
  assertFresh(outputMarkdownPath, markdown);
  console.log("最终商业证据包清单已是最新。");
} else {
  fs.writeFileSync(outputJsonPath, json, "utf8");
  fs.writeFileSync(outputMarkdownPath, markdown, "utf8");
  console.log(`已生成最终商业证据包清单：${path.relative(root, outputJsonPath)}`);
  console.log(`已生成最终商业证据包清单：${path.relative(root, outputMarkdownPath)}`);
}

function createChecklist() {
  const tsSmokeRequirement = renderTsDispatchSmokeRequirement();
  const papiDispatchSmokeRequirement = renderPapiDispatchSmokeRequirement();
  const macosJscTargetRunnerRequirement = renderMacosJscTargetRunnerRequirement();
  const macosNativeTargetRunnerRequirement = renderMacosNativeTargetRunnerRequirement();
  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs",
    preflightCommand: "npm run preflight:commercial-final-evidence-package",
    preflightReportPaths: [
      ".generated-checks/commercial-final-acceptance/final-evidence-preflight.json",
      ".generated-checks/commercial-final-acceptance/final-evidence-preflight.md",
    ],
    evidencePackageCommand: "npm run validate:commercial-final-evidence-package",
    finalClosureCommand: "npm run validate:commercial-final-closure",
    requiredEvidenceGroups: [
      {
        id: "current-baseline-manual-recheck",
        title: "当前商业基线人工复核清单",
        requiredInputs: [
          ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json#/manualAcceptanceChecklist",
        ],
        requiredPlatforms: ["wechat", "douyin", "windows", "android"],
        requiredCommands: [
          "npm run test:commercial-final-acceptance-report",
          "npm run test:commercial-final-current-state",
        ],
        strictClosureCommand: "npm run test:commercial-final-acceptance-report",
        acceptanceCriterion: "最终商业验收报告必须包含微信、抖音、Windows、Android 的人工复核清单，且每项包含包或产物、复核步骤、期望信号和拒绝条件。",
      },
      {
        id: "native-runtime-backend-dependencies",
        title: "原生 JS Runtime 后端依赖",
        requiredInputs: [],
        optionalInputs: [
          "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
          "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR",
        ],
        requiredPlatforms: ["windows", "android", "ios", "macos"],
        requiredCommands: [
          "npm run generate:native-runtime-backend-dependencies",
          "npm run validate:native-runtime-backend-dependencies-closed",
        ],
        strictClosureCommand: "npm run validate:native-runtime-backend-dependencies-closed",
        acceptanceCriterion: "V8/JSC 依赖可被扫描器发现；V8 可由 Puerts backend-v8 固定包或显式 SDK 提供 v8.h、v8-inspector.h、libplatform.h 或 libplatform/libplatform.h、Windows x64 COFF/PE 可链接库和 Android arm64-v8a ar/ELF 可链接库；Puerts backend-v8 的 wee8 必须保留 provider/sourceUrl/temporaryThirdPartyBackend；JSC 可由 Apple 系统 JavaScriptCore framework 链接规则或显式 JavaScriptCore.framework/header 证据提供。",
      },
      {
        id: "native-runtime-backend-implementation",
        title: "原生 JS Runtime 后端实现",
        requiredInputs: [
          ".generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json#/finalCommercialImplementationClosed",
        ],
        requiredPlatforms: ["native-runtime"],
        requiredCommands: [
          "npm run test:native-runtime-backend-implementation",
          "npm run validate:native-runtime-backend-implementation-closed",
        ],
        strictClosureCommand: "npm run validate:native-runtime-backend-implementation-closed",
        acceptanceCriterion: "QuickJS-ng、V8、JavaScriptCore 必须均具备真实 NativeJsRuntimeBackend 适配类、selector 接入、构建链路、运行门禁和 no-fallback 选择证据；该项只证明仓库内实现闭合，V8/JSC 的 SDK 依赖和目标运行证据仍由独立证据组闭合。",
      },
      {
        id: "web-wasm-papi-runtime-evidence",
        title: "小游戏 Web/WASM PAPI runtime 证据",
        requiredInputs: [
          "DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE",
        ],
        optionalInputs: [],
        requiredPlatforms: ["wechat", "douyin"],
        requiredCommands: [
          "npm run test:wechat-devtools-runtime-log",
          "npm run import:douyin-renderer-runtime-evidence",
          "npm run test:douyin-renderer-runtime-evidence-final",
          "npm run test:web-wasm-papi-performance-report",
        ],
        strictClosureCommand: "npm run test:douyin-renderer-runtime-evidence-final",
        acceptanceCriterion: "微信/抖音必须都有 runtime-observed `papi-smoke-passed` 真实运行样本；样本必须证明 `papi.node.get` 访问 `BasketballController`，`dispatcherBackend=web-wasm-cpp`，`elapsedMs` 为非负数。抖音证据必须由 `DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE` 指向真实导入证据，不能用静态包检查、截图、fixture 或小游戏侧业务重写替代。",
      },
      {
        id: "native-v8-target-evidence",
        title: "V8 目标运行证据",
        requiredInputs: [
          "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
        ],
        requiredPlatforms: ["windows", "android"],
        requiredCommands: [
          "npm run collect:native-v8-target-evidence",
          "npm run collect:native-v8-windows-target-evidence",
          "npm run collect:native-v8-android-device-evidence",
          "npm run import:native-v8-android-device-evidence",
          "npm run validate:native-v8-target-evidence",
          "npm run validate:native-v8-target-evidence-closed",
        ],
        strictClosureCommand: "npm run validate:native-v8-target-evidence-closed",
        acceptanceCriterion: `Windows/Android 均有 V8 构建产物、artifact SHA256、runtimeBackend=v8、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；${tsSmokeRequirement}；${papiDispatchSmokeRequirement}；Windows 证据必须为 targetArchitecture=x64 且 SDK 库为 COFF/PE x64；Android 证据允许 adb 采集路线或无 adb 离线导入路线，但两条路线都必须结束于 validate:native-v8-target-evidence-closed；Android 目标可以是真机，也可以是 abiList 包含 arm64-v8a 的模拟器；离线导入必须提供真实目标 device.json 与 android-v8-startup.log，device.json 中 primaryAbi=arm64-v8a 或 abiList 包含 arm64-v8a；Android 证据必须为 targetArchitecture=arm64-v8a 且 SDK 库为 ar/ELF arm64，并且 evidence JSON 必须包含 apkRuntimeEntry.apkPath、apkRuntimeEntry.apkSha256、apkRuntimeEntry.apkBytes、apkRuntimeEntry.path、apkRuntimeEntry.sha256、apkRuntimeEntry.artifactSha256 和 apkRuntimeEntry.matchesRuntimeArtifact；验证器会重新读取 APK 内 lib/arm64-v8a/libjsbradge_runtime.so 并比对 APK 本体 hash、entry hash 与 artifact hash。`,
      },
      {
        id: "native-jsc-target-evidence",
        title: "JavaScriptCore 目标运行证据",
        requiredInputs: [
          "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
        ],
        requiredPlatforms: ["ios", "macos"],
        requiredCommands: [
          "npm run collect:native-jsc-target-evidence",
          "npm run collect:native-jsc-ios-target-evidence",
          "npm run collect:native-jsc-macos-target-evidence",
          "npm run validate:native-jsc-target-evidence",
          "npm run validate:native-jsc-target-evidence-closed",
        ],
        strictClosureCommand: "npm run validate:native-jsc-target-evidence-closed",
        acceptanceCriterion: `iOS/macOS 均有 JavaScriptCore 目标启动记录、artifact SHA256、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；${tsSmokeRequirement}；${papiDispatchSmokeRequirement}；iOS 证据必须为 targetArchitecture=arm64 且 .ipa 内 .app 可执行文件为 arm64 Mach-O，macOS 证据必须为 targetArchitecture=universal 且 .app/Contents/MacOS 可执行文件为 x64+arm64 Mach-O；${macosJscTargetRunnerRequirement}；evidence JSON 必须包含 packagedExecutable.path、packagedExecutable.sha256、packagedExecutable.sizeBytes 和 packagedExecutable.architectures，验证器会重新扫描 .ipa/.zip 内可执行文件并比对 hash 与架构。`,
      },
      {
        id: "native-target-platform-evidence",
        title: "iOS/macOS 目标平台证据",
        requiredInputs: [
          "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
        ],
        requiredPlatforms: ["ios", "macos"],
        requiredCommands: [
          "npm run collect:native-target-platform-evidence",
          "npm run collect:native-target-ios-evidence",
          "npm run collect:native-target-macos-evidence",
          "npm run validate:native-target-platform-evidence",
          "npm run validate:native-target-platform-evidence-closed",
        ],
        strictClosureCommand: "npm run validate:native-target-platform-evidence-closed",
        acceptanceCriterion: `iOS/macOS 均有真实目标设备或目标机启动记录、artifact SHA256、runtimeBackend=quickjs-ng、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；${tsSmokeRequirement}；${papiDispatchSmokeRequirement}；iOS 证据必须为 targetArchitecture=arm64 且 .ipa 内 .app 可执行文件为 arm64 Mach-O，macOS 证据必须为 targetArchitecture=universal 且 .app/Contents/MacOS 可执行文件为 x64+arm64 Mach-O；${macosNativeTargetRunnerRequirement}；evidence JSON 必须包含 packagedExecutable.path、packagedExecutable.sha256、packagedExecutable.sizeBytes 和 packagedExecutable.architectures，验证器会重新扫描 .ipa/.zip 内可执行文件并比对 hash 与架构。`,
      },
    ],
  };
}

function addSourceAuditRequirements(model) {
  const sourceAuditRequirement = "evidence JSON \u5fc5\u987b\u5305\u542b sourceAudit.collectedBy\u3001sourceAudit.artifactSha256\u3001sourceAudit.startupLogSha256\u3001sourceAudit.startupLogBytes \u548c sourceAudit.sourceCommit\uff0c\u4e14\u9a8c\u8bc1\u5668\u4f1a\u7528 artifact\u3001\u542f\u52a8\u65e5\u5fd7\u548c\u5f53\u524d\u63d0\u4ea4\u91cd\u65b0\u6821\u9a8c\u8bc1\u636e\u3002";
  const targetLaunchRequirement = "evidence JSON \u5fc5\u987b\u5305\u542b targetLaunch.command\u3001targetLaunch.args\u3001targetLaunch.cwd \u548c targetLaunch.timeoutMs\uff0c\u9a8c\u8bc1\u5668\u4f1a\u5c06\u5b9e\u9645\u76ee\u6807\u542f\u52a8\u547d\u4ee4\u3001\u53c2\u6570\u3001\u5de5\u4f5c\u76ee\u5f55\u548c\u8d85\u65f6\u5199\u5165\u62a5\u544a\u3002";
  const collectorCommands = {
    "native-v8-target-evidence": "tools/native-v8-target-evidence/collect-evidence.cjs",
    "native-jsc-target-evidence": "tools/native-jsc-target-evidence/collect-evidence.cjs",
    "native-target-platform-evidence": "tools/native-target-platform-evidence/collect-evidence.cjs",
  };
  const targetEvidenceGroups = new Set([
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ]);
  const targetLaunchEvidenceGroups = new Set([
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
  ]);
  return {
    ...model,
    requiredEvidenceGroups: model.requiredEvidenceGroups.map(group => targetEvidenceGroups.has(group.id)
      ? {
          ...group,
          acceptanceCriterion: [
            group.acceptanceCriterion,
            targetLaunchEvidenceGroups.has(group.id) ? targetLaunchRequirement : "",
            sourceAuditRequirement,
            sourceAuditCollectorCommandRequirement(group.id, collectorCommands),
          ].filter(Boolean).join(" "),
        }
      : group),
  };
}

function sourceAuditCollectorCommandRequirement(groupId, collectorCommands) {
  const collectorCommand = collectorCommands[groupId];
  return `sourceAudit.collectorCommand 必须以 \`node ${collectorCommand}\` 开头。`;
}

function renderMarkdown(model) {
  return [
    "# 最终商业证据包清单",
    "",
    "> 本文档由 `tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs` 生成。",
    "> 它只定义完整最终商业级闭合需要提交和验证的证据包，不表示当前已经闭合。",
    "",
    "## 总入口",
    "",
    `- 证据输入预检：\`${model.preflightCommand}\``,
    `- 预检报告：${model.preflightReportPaths.map(item => `\`${item}\``).join("、")}`,
    `- 证据包预检：\`${model.evidencePackageCommand}\``,
    `- 最终闭合判断：\`${model.finalClosureCommand}\``,
    "",
    "## 证据分组",
    "",
    "| 证据组 | 平台 | 必填输入 | 可选输入 | 采集/验证命令 | 严格闭合命令 | 验收标准 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...model.requiredEvidenceGroups.map(group => [
      `| \`${group.id}\``,
      group.requiredPlatforms.join(", "),
      group.requiredInputs.map(input => `\`${input}\``).join("<br>") || "-",
      (group.optionalInputs || []).map(input => `\`${input}\``).join("<br>") || "-",
      group.requiredCommands.map(command => `\`${command}\``).join("<br>"),
      `\`${group.strictClosureCommand}\``,
      group.acceptanceCriterion,
    ].join(" | ") + " |"),
    "",
    "## 声明规则",
    "",
    "- 上述证据组全部闭合之前，不得声明完整最终商业级已闭合。",
    "- `validate:commercial-final-evidence-package` 只证明证据包齐全；最终是否可以对外声明仍以 `validate:commercial-final-closure` 为准。",
    "- 模板、示例 JSON、headless 检查、静态导出检查不能替代真实目标运行证据。",
    "",
  ].join("\n");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`缺少最终商业证据包清单：${path.relative(root, filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`最终商业证据包清单不是最新：${path.relative(root, filePath)}`);
  }
}
