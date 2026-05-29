"use strict";

const fs = require("fs");
const path = require("path");

const UNDECLARED = "未声明";
const COMMERCIAL_RENDER_STRATEGY = "godot-webgl-direct";
const REJECTED_RENDER_STRATEGY_PATTERN = /validation|fallback/i;
const REJECTED_PAYLOAD_MARKER_PATTERN =
  /wechat-canvas-visual-ready|marker fallback|marker-fallback|direct visual overlay|directVisual\w*Overlay/i;

function assertCommercialReleaseManifest(packageManifest, remoteManifest) {
  if (!packageManifest || packageManifest.releaseProfile !== "commercial") {
    throw new Error("商业发布报告拒绝非 commercial releaseProfile");
  }
  if (remoteManifest && remoteManifest.releaseProfile !== "commercial") {
    throw new Error("商业发布报告拒绝非 commercial remote releaseProfile");
  }

  const packageRenderStrategy = packageManifest && packageManifest.renderStrategy;
  const packageRenderStrategyObject =
    packageRenderStrategy && typeof packageRenderStrategy === "object" ? packageRenderStrategy : {};
  const godotRenderStrategyValue =
    packageManifest && packageManifest.godot && packageManifest.godot.renderStrategy;
  const godotRenderStrategy =
    godotRenderStrategyValue && typeof godotRenderStrategyValue === "object" ? godotRenderStrategyValue : {};
  const remoteRenderStrategy = remoteManifest && remoteManifest.renderStrategy;
  const remoteRenderStrategyObject =
    remoteRenderStrategy && typeof remoteRenderStrategy === "object" ? remoteRenderStrategy : {};
  const remoteGodotRenderStrategyValue =
    remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy;
  const remoteGodotRenderStrategy =
    remoteGodotRenderStrategyValue && typeof remoteGodotRenderStrategyValue === "object" ? remoteGodotRenderStrategyValue : {};
  const renderStrategyValues = [
    packageRenderStrategy,
    packageRenderStrategyObject.mode,
    godotRenderStrategyValue,
    godotRenderStrategy.mode,
    remoteRenderStrategy,
    remoteRenderStrategyObject.mode,
    remoteGodotRenderStrategyValue,
    remoteGodotRenderStrategy.mode,
  ].filter(value => typeof value === "string");
  const rejectedStrategy = renderStrategyValues.find(value => REJECTED_RENDER_STRATEGY_PATTERN.test(value));
  if (rejectedStrategy) {
    throw new Error(`商业发布报告拒绝 validation/fallback 渲染策略：${rejectedStrategy} 不是商业发布包`);
  }
  assertCommercialRenderStrategy("package.renderStrategy", packageRenderStrategy);
  assertCommercialRenderStrategy("package.godot.renderStrategy", godotRenderStrategyValue);
  if (remoteManifest) {
    assertCommercialRenderStrategy("remote.renderStrategy", remoteRenderStrategy);
    assertCommercialRenderStrategy("remote.godot.renderStrategy", remoteGodotRenderStrategyValue);
  }
  const commercialReadinessValues = [
    packageManifest && packageManifest.commercialReadiness,
    remoteManifest && remoteManifest.commercialReadiness,
    packageRenderStrategyObject.commercialReadiness,
    godotRenderStrategy.commercialReadiness,
    remoteRenderStrategyObject.commercialReadiness,
    remoteGodotRenderStrategy.commercialReadiness,
  ].filter(value => typeof value === "string");
  const rejectedCommercialReadiness = commercialReadinessValues.find(value =>
    REJECTED_RENDER_STRATEGY_PATTERN.test(value),
  );
  if (rejectedCommercialReadiness) {
    throw new Error(`商业发布报告拒绝 validation/fallback 渲染策略：${rejectedCommercialReadiness} 不是商业发布包`);
  }
  const commercialReadiness =
    (packageManifest && packageManifest.commercialReadiness) || godotRenderStrategy.commercialReadiness;
  if (commercialReadiness === "validation-only") {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：validation-only 不是商业发布包");
  }
  if (packageRenderStrategyObject.screenCanvasVisualFallback === true) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：screenCanvasVisualFallback=true 不是商业发布包");
  }
  if (godotRenderStrategy.screenCanvasVisualFallback === true) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：screenCanvasVisualFallback=true 不是商业发布包");
  }
  if (remoteRenderStrategyObject.screenCanvasVisualFallback === true) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：screenCanvasVisualFallback=true 不是商业发布包");
  }
  if (remoteGodotRenderStrategy.screenCanvasVisualFallback === true) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：screenCanvasVisualFallback=true 不是商业发布包");
  }
  const payload = JSON.stringify({ packageManifest, remoteManifest });
  if (REJECTED_PAYLOAD_MARKER_PATTERN.test(payload)) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：检测到 fallback/validation 标记，不是商业发布包");
  }
}

function assertCommercialRenderStrategy(source, value) {
  if (value && typeof value === "object") {
    assertCommercialRenderStrategy(`${source}.mode`, value.mode);
    return;
  }
  if (value !== COMMERCIAL_RENDER_STRATEGY) {
    throw new Error(`商业发布报告要求 ${source} 为 ${COMMERCIAL_RENDER_STRATEGY}，实际为 ${value || UNDECLARED}`);
  }
}

function renderGodotSdkSection(manifest) {
  const godotSdk = (manifest && manifest.godotSdk) || {};
  const modules = Array.isArray(godotSdk.modules) ? godotSdk.modules : [];
  const capabilities = godotSdk.capabilities && typeof godotSdk.capabilities === "object" ? godotSdk.capabilities : {};
  const stageB = godotSdk.stageB && typeof godotSdk.stageB === "object" ? godotSdk.stageB : null;
  const stageBGroups = stageB && Array.isArray(stageB.groups) ? stageB.groups : [];
  const capabilityNames = Object.keys(capabilities);
  const capabilityRows = capabilityNames.length > 0
    ? capabilityNames.map(name => `| ${name} | ${capabilities[name] === true ? "已接入" : "未接入"} |`)
    : ["- 未声明"];
  const stageBSection = stageB && stageB.coreApi === true
    ? [
        "",
        "### 阶段 B 商业核心 API",
        "",
        "- 生命周期：已纳入 SDK 模块与回归。",
        "- 任务对象：request/download/upload 已纳入 task wrapper 回归。",
        "- 日志/更新：LogManager、RealtimeLogManager、UpdateManager 已纳入回归。",
        "- 键盘：show/hide/update 与事件注册注销已纳入回归。",
        "- 开放数据：postMessage、sharedCanvas、show/hide 已纳入回归。",
        "- 账号/分享：login、checkSession、getSetting、getUserInfo、share menu 已纳入回归。",
        `- 分组：${stageBGroups.length > 0 ? stageBGroups.join("、") : UNDECLARED}`,
        "- 结论：阶段 B 覆盖商业核心 API，但仍未达到完整 Puerts 商业级。",
      ]
    : [
        "",
        "### 阶段 B 商业核心 API",
        "",
        "- 未声明",
      ];

  return [
    "## Godot 微信小游戏商业 SDK",
    "",
    `SDK 版本：\`${godotSdk.version || UNDECLARED}\``,
    `入口：\`${godotSdk.entry || UNDECLARED}\``,
    `模块：${modules.length > 0 ? modules.join("、") : UNDECLARED}`,
    "",
    "### 能力矩阵",
    "",
    "| 能力 | 状态 |",
    "| --- | --- |",
    ...capabilityRows,
    "",
    ...stageBSection,
    "",
    "结论：SDK 只承接微信平台能力、资源、输入、音频、网络、日志和诊断，禁止微信侧业务重绘，游戏逻辑仍在 Godot 场景与 TS Behaviour/PAPI。",
  ];
}

function writeWechatCommercialReleaseReport({ root, packageManifest, remoteManifest }) {
  assertCommercialReleaseManifest(packageManifest, remoteManifest);
  const outputDir = path.join(root, ".generated-checks", "wechat-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "wechat-commercial-release.md");
  const remoteAssets = Array.isArray(remoteManifest && remoteManifest.assets) ? remoteManifest.assets : [];
  const packageAssets = Array.isArray(packageManifest && packageManifest.assets) ? packageManifest.assets : [];
  const lines = [
    "# 微信商业发布验收",
    "",
    `releaseProfile: ${packageManifest.releaseProfile || ""}`,
    `renderStrategy: ${packageManifest.renderStrategy || (packageManifest.godot && packageManifest.godot.renderStrategy && packageManifest.godot.renderStrategy.mode) || ""}`,
    `profile: ${(packageManifest.profile && packageManifest.profile.name) || ""}`,
    "",
    ...renderGodotSdkSection(packageManifest),
    "",
    "## 远程资源",
    `remoteAssetCount: ${remoteAssets.length}`,
    `packageRemoteAssetCount: ${packageAssets.filter(asset => asset.packaging === "remote").length}`,
    ...remoteAssets.map(asset => `- ${asset.target}: ${asset.size} bytes ${asset.sha256}`),
    "",
    "## 商业边界",
    "- 微信侧只负责平台适配、资源、输入、生命周期、日志与启动验证。",
    "- 游戏业务逻辑由 Godot 场景和 TS Behaviour/PAPI 驱动。",
    "- 禁止微信侧画布重绘业务表现。",
    "- 禁止标记图形代替 Godot 渲染结果。",
  ];
  fs.writeFileSync(markdownPath, `${lines.join("\n")}\n`, "utf8");
  return { markdownPath };
}

module.exports = { assertCommercialReleaseManifest, renderGodotSdkSection, writeWechatCommercialReleaseReport };
