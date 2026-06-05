#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { validateCommercialManifest } = require("../../mini-game-host/shared-sdk/commercial-manifest.js");

const root = path.resolve(__dirname, "..", "..");
const boundaryPath = "docs/project/commercial-acceptance-boundary.json";
const outputDir = ".generated-checks/commercial-final-acceptance";
const outputJsonPath = path.join(outputDir, "commercial-final-acceptance-report.json");
const outputMarkdownPath = path.join(outputDir, "commercial-final-acceptance-report.md");
const packageJson = readJson("package.json");
const boundary = readJson(boundaryPath);

const report = createReport();
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = renderMarkdown(report);

if (process.argv.includes("--check")) {
  assertFresh(outputJsonPath, json);
  assertFresh(outputMarkdownPath, markdown);
  console.log("Commercial final acceptance report is up to date.");
} else {
  fs.mkdirSync(path.join(root, outputDir), { recursive: true });
  fs.writeFileSync(path.join(root, outputJsonPath), json, "utf8");
  fs.writeFileSync(path.join(root, outputMarkdownPath), markdown, "utf8");
  console.log(`Commercial final acceptance report generated: ${outputJsonPath}`);
  console.log(`Commercial final acceptance report generated: ${outputMarkdownPath}`);
}

function createReport() {
  validateBoundary();

  const sourceEvidenceChecks = [
    inspectWechatManifest(boundary.sourceEvidence.wechatPackageManifest),
    inspectDouyinManifest(boundary.sourceEvidence.douyinPackageManifest),
    inspectReleaseSummary("wechat-commercial-release-summary", boundary.sourceEvidence.wechatCommercialReleaseSummary),
    inspectReleaseSummary("douyin-commercial-release-summary", boundary.sourceEvidence.douyinCommercialReleaseSummary),
    inspectNativeArtifact("windows-executable", boundary.sourceEvidence.nativeArtifacts.windowsExecutable),
    inspectNativeArtifact("windows-runtime", boundary.sourceEvidence.nativeArtifacts.windowsRuntime),
    inspectNativeArtifact("android-apk", boundary.sourceEvidence.nativeArtifacts.androidApk),
    inspectExportGate("macos-static-export-gate", boundary.sourceEvidence.nativeExportGates.macosStaticGate, {
      runner: "current-host",
      status: "static-gate-available",
    }),
    inspectExportGate("macos-target-export-gate", boundary.sourceEvidence.nativeExportGates.macosTargetExportGate, {
      runner: "macos-required",
      status: "pending-target-runner",
    }),
  ];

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
      finalBlocker: boundary.finalCommercialBlocker,
      closedBaselinePlatforms: boundary.currentCommercialBaselineClosedPlatforms,
      allowedClaim:
        "微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可通知人工验收；不得声明完整最终商业级全平台闭合。",
    },
    automaticGatePlan: buildAutomaticGatePlan(),
    closedEvidence: boundary.closedEvidence,
    sourceEvidenceChecks,
    manualAcceptance: boundary.manualAcceptance,
    remainingWork: boundary.notClosed,
    requiredFinalClosureEvidence: boundary.claimPolicy.requiredFinalClosureEvidence,
  };
}

function validateBoundary() {
  if (boundary.schemaVersion !== 1) {
    throw new Error("Unsupported commercial boundary schema version.");
  }
  if (boundary.finalCommercialClosed !== false) {
    throw new Error("Final full-platform commercial closure must remain false until all blockers are closed.");
  }
  if (!boundary.sourceEvidence) {
    throw new Error("Commercial boundary must include sourceEvidence.");
  }
}

function buildAutomaticGatePlan() {
  const requiredScripts = [
    "test:commercial-acceptance-boundary",
    "test:commercial",
    "test:cross-platform-commercial-acceptance-regression",
    "test:cross-platform-commercial-acceptance",
    "test:godot-ts-commercial-dev-workflow",
    "test:godot-ts-editor-debugger-commercial",
    "test:godot-ts-debugger-editor-panel",
    "test:macos-embedded-runtime",
    "test:godot-native-runtime-stability",
    "test:godot-native-runtime-soak",
  ];
  const fromBoundary = new Map(boundary.automaticGates.map(gate => [gate.script, gate]));

  return requiredScripts.map(script => {
    if (!packageJson.scripts[script]) {
      throw new Error(`Missing package.json script required by final acceptance report: ${script}`);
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
      return "商业验收边界清单与真实证据绑定";
    case "test:commercial":
      return "商业包边界、Godot API 边界、项目文档状态和 TypeScript 构建";
    case "test:cross-platform-commercial-acceptance-regression":
      return "跨平台商业总门禁的脚本结构回归";
    default:
      return "商业验收补充门禁";
  }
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
  assertEqual(summary.finalCommercialClosed, false, `${id} finalCommercialClosed`);
  assertEqual(summary.blockers?.[0], "ios-macos-validation-required", `${id} blocker`);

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
    throw new Error(`Missing native artifact: ${relativePath}`);
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(`Invalid native artifact: ${relativePath}`);
  }

  return {
    id,
    path: relativePath,
    exists: true,
    details: {
      kind: "native-artifact",
      sizeBytes: stat.size,
    },
  };
}

function inspectExportGate(id, script, details) {
  if (!packageJson.scripts[script]) {
    throw new Error(`Missing native export gate script: ${script}`);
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

function renderMarkdown(model) {
  return [
    "# 最终商业验收报告",
    "",
    "> 本报告由 `tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs` 基于商业验收边界清单和真实构建证据生成。",
    "",
    "## 结论",
    "",
    `- 当前可通知人工验收范围：${formatPlatformList(model.conclusion.closedBaselinePlatforms)}`,
    `- 当前基线可验收：${model.conclusion.currentBaselineReadyForManualAcceptance ? "是" : "否"}`,
    `- 完整最终商业级全平台闭合：${model.conclusion.finalFullPlatformCommercialClosed ? "是" : "否"}`,
    `- 最终阻断项：${model.conclusion.finalBlocker}`,
    "- 不得声明完整最终商业级全平台闭合，直到未闭合项全部完成并有真实平台证据。",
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
    "## 未闭合项",
    "",
    "| ID | 状态 | 原因 |",
    "| --- | --- | --- |",
    ...model.remainingWork.map(item => `| \`${item.id}\` | ${item.status} | ${item.reason} |`),
    "",
    "## 最终闭合仍需证据",
    "",
    ...model.requiredFinalClosureEvidence.map(item => `- ${item}`),
    "- QuickJS VM 调试当前已具备 VM pause 调用栈、源码行 step、TS 源码行 VM breakpoint、变量树来源标注、hitCondition 断点策略矩阵和 QuickJS 原生 locals 只读快照；调试协议已通过 quickjsVmDebugHook.localVariables 明确标注 nativeLocalsAvailable=true、nativeLocalsCompleteness=args-and-locals-readonly-snapshot；最终仍需 V8 inspector 级协议能力和全后端调试一致性证据。",
    "",
  ].join("\n");
}

function readJson(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Missing JSON evidence: ${relativePath}`);
  }
  return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
}

function renderClosedEvidenceRows(closedEvidence) {
  if (!closedEvidence || !closedEvidence.manifestFullMatrix) {
    return [];
  }
  const evidence = closedEvidence.manifestFullMatrix;
  const rows = [
    `| \`manifestFullMatrix\` | ${evidence.status} | \`npm run ${evidence.gate}\` | 微信 \`${evidence.wechat}\`；抖音 \`${evidence.douyin}\` |`,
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

function assertFresh(relativePath, expected) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Commercial final acceptance report is missing: ${relativePath}`);
  }
  const actual = fs.readFileSync(absolutePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Commercial final acceptance report is stale: ${relativePath}`);
  }
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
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
