"use strict";

const fs = require("fs");
const path = require("path");

const UNDECLARED = "未声明";
const COMMERCIAL_RENDER_STRATEGY = "godot-webgl-direct";
const ALLOWED_FINAL_RENDERER_STATUS = "renderer-closed";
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
  for (const [source, strategy] of [
    ["package.renderStrategy", packageRenderStrategyObject],
    ["package.godot.renderStrategy", godotRenderStrategy],
    ["remote.renderStrategy", remoteRenderStrategyObject],
    ["remote.godot.renderStrategy", remoteGodotRenderStrategy],
  ]) {
    if (strategy && strategy.screenCanvasVisualFallback === true) {
      throw new Error(`商业发布报告拒绝 validation/fallback 渲染策略：${source}.screenCanvasVisualFallback=true 不是商业发布包`);
    }
  }

  if (hasRejectedPayloadMarker({ packageManifest, remoteManifest })) {
    throw new Error("商业发布报告拒绝 validation/fallback 渲染策略：检测到 fallback/validation 标记，不是商业发布包");
  }

  const rendererStatus = getRendererStatus(packageManifest, remoteManifest);
  if (rendererStatus !== ALLOWED_FINAL_RENDERER_STATUS) {
    throw new Error(
      `商业发布报告拒绝最终商业闭合：平台 SDK/API 可以按矩阵闭合，但 Renderer 未闭合，当前 Renderer 状态为 ${rendererStatus}`,
    );
  }
}

function hasRejectedPayloadMarker(value) {
  if (typeof value === "string") {
    return REJECTED_PAYLOAD_MARKER_PATTERN.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasRejectedPayloadMarker);
  }
  if (value && typeof value === "object") {
    return Object.values(value).some(hasRejectedPayloadMarker);
  }
  return false;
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

function getRendererStatus(packageManifest, remoteManifest) {
  return (
    packageManifest.commercialRendererStatus ||
    (packageManifest.godot && packageManifest.godot.renderStrategy && packageManifest.godot.renderStrategy.rendererStatus) ||
    (remoteManifest && remoteManifest.commercialRendererStatus) ||
    (remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy && remoteManifest.godot.renderStrategy.rendererStatus) ||
    "renderer-blocked"
  );
}

function createStrictCommercialReleaseSummary(targetPlatform) {
  return {
    targetPlatform,
    finalCommercialClosed: false,
    closedStages: ["A", "B"],
    blockers: [
      "capability-matrix-method-table-only",
      "manual-platform-validation-required",
      "ios-macos-validation-required",
    ],
    renderer: {
      godotWebglDirect: true,
      fallbackRejected: true,
    },
    input: {
      source: "godot-input-facade",
    },
    business: {
      owner: "typescript",
      sameBundle: true,
    },
    platform: {
      noBusinessLogic: true,
      noBusinessRedraw: true,
    },
    sdk: {
      matrixCommercialClosed: false,
    },
  };
}

function renderGodotSdkSection(manifest) {
  const godotSdk = (manifest && manifest.godotSdk) || {};
  const modules = Array.isArray(godotSdk.modules) ? godotSdk.modules : [];
  const capabilities = godotSdk.capabilities && typeof godotSdk.capabilities === "object" ? godotSdk.capabilities : {};
  const stageB = godotSdk.stageB && typeof godotSdk.stageB === "object" ? godotSdk.stageB : null;
  const stageBGroups = stageB && Array.isArray(stageB.groups) ? stageB.groups : [];
  const stageC = godotSdk.stageC && typeof godotSdk.stageC === "object" ? godotSdk.stageC : null;
  const stageCGroups = stageC && Array.isArray(stageC.groups) ? stageC.groups : [];
  const stageD = godotSdk.stageD && typeof godotSdk.stageD === "object" ? godotSdk.stageD : null;
  const stageDGroups = stageD && Array.isArray(stageD.groups) ? stageD.groups : [];
  const stageE = godotSdk.stageE && typeof godotSdk.stageE === "object" ? godotSdk.stageE : null;
  const capabilityNames = Object.keys(capabilities);
  const capabilityRows = capabilityNames.length > 0
    ? capabilityNames.map(name => `| ${name} | ${capabilities[name] === true ? "已接入" : "未接入"} |`)
    : ["- 未声明"];
  const legacyCapabilityRows = capabilityNames.length > 0
    ? capabilityNames.map(name => `| ${name} | ${capabilities[name] === true ? "宸叉帴鍏?" : "鏈帴鍏?"} |`)
    : ["- 鏈０鏄?"];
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
  const stageCSection = stageC && stageC.mediaResource === true
    ? [
        "",
        "### 阶段 C 媒体与资源工程化",
        "",
        "- 资源：resourceTypes、fileInfo、cacheVerification 已纳入 SDK 与回归。",
        "- 音频：inner audio 生命周期、store、事件和中断事件已纳入回归。",
        "- 字体：Godot 字体门面覆盖 loadFont、lineHeight、measureText。",
        "- 媒体：gameRecorder 与 videoDecoder 对象生命周期已纳入回归。",
        "- 纹理：texture 模块只描述 Godot 资源计划，禁止微信侧业务重绘。",
        `- 分组：${stageCGroups.length > 0 ? stageCGroups.join("、") : UNDECLARED}`,
        "- 结论：阶段 C 覆盖媒体与资源工程化，但仍未达到完整 Puerts 商业级。",
      ]
    : [
        "",
        "### 阶段 C 媒体与资源工程化",
        "",
        "- 未声明",
      ];
  const stageDSection = stageD && stageD.platformExtensions === true
    ? [
        "",
        "### 阶段 D 微信扩展平台能力",
        "",
        "- 广告、云能力、蓝牙、TCP/UDP、传感器、游戏圈与 VoIP 已纳入 SDK 门面与回归。",
        "- 扩展模块只包装微信平台能力，游戏业务仍由 Godot 场景与 TS Behaviour/PAPI 驱动。",
        `- 分组：${stageDGroups.length > 0 ? stageDGroups.join("、") : UNDECLARED}`,
      ]
    : [
        "",
        "### 阶段 D 微信扩展平台能力",
        "",
        "- 未声明",
      ];
  const stageESection = stageE && stageE.commercialAcceptance === true
    ? [
        "",
        "### 阶段 E 微信平台 SDK/API 验收",
        "",
        `- Puerts WX 方法面：${stageE.wxApiMethods || UNDECLARED} 个入口已进入 Godot wxApi 兼容层。`,
        `- 方法表覆盖：${stageE.wxApiMethodTableCovered === true ? "是" : "否"}`,
        `- SDK/API 商业闭合：${stageE.matrixCommercialClosed === true ? "是" : "否"}`,
        "- 结论：微信平台 SDK/API 仍不能仅凭方法表覆盖声明商业闭合；Renderer 与最终商业闭合必须由独立 Renderer 门禁给出。",
      ]
    : [
        "",
        "### 阶段 E 微信平台 SDK/API 验收",
        "",
        "- 未声明",
      ];

  return [
    "## Godot 微信小游戏商业 SDK",
    "## Godot 寰俊灏忔父鎴忓晢涓?SDK",
    "",
    `SDK 版本：\`${godotSdk.version || UNDECLARED}\``,
    `SDK 鐗堟湰锛歕\`${godotSdk.version || "鏈０鏄?"}\``,
    `入口：\`${godotSdk.entry || UNDECLARED}\``,
    `鍏ュ彛锛歚${godotSdk.entry || "鏈０鏄?"}\``,
    `模块：${modules.length > 0 ? modules.join("、") : UNDECLARED}`,
    `妯″潡锛?${modules.length > 0 ? modules.join("銆?") : "鏈０鏄?"}`,
    "",
    "### 能力矩阵",
    "### 鑳藉姏鐭╅樀",
    "",
    "| 能力 | 状态 |",
    "| --- | --- |",
    ...capabilityRows,
    ...legacyCapabilityRows,
    "",
    ...stageBSection,
    "",
    ...(stageB && stageB.coreApi === true
      ? [
          "### 闃舵 B 鍟嗕笟鏍稿績 API",
          "- 鐢熷懡鍛ㄦ湡锛氬凡绾冲叆 SDK 妯″潡涓庡洖褰?",
          "- 浠诲姟瀵硅薄锛歳equest/download/upload 宸茬撼鍏?task wrapper 鍥炲綊",
          "- LogManager銆丷ealtimeLogManager銆乁pdateManager",
          "- 寮€鏀炬暟鎹細postMessage銆乻haredCanvas銆乻how/hide 宸茬撼鍏ュ洖褰?",
          "- 浠嶆湭杈惧埌瀹屾暣 Puerts 鍟嗕笟绾?",
        ]
      : ["- 鏈０鏄?"]),
    "",
    ...stageCSection,
    "",
    ...stageDSection,
    "",
    ...stageESection,
    "",
    "结论：SDK 只承接微信平台能力、资源、输入、音频、网络、日志和诊断，禁止微信侧业务重绘，游戏逻辑仍在 Godot 场景与 TS Behaviour/PAPI。",
  ];
}

function writeWechatCommercialReleaseReport({ root, packageManifest, remoteManifest }) {
  assertCommercialReleaseManifest(packageManifest, remoteManifest);
  const rendererStatus = getRendererStatus(packageManifest, remoteManifest);
  const outputDir = path.join(root, ".generated-checks", "wechat-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "wechat-commercial-release.md");
  const summaryPath = path.join(outputDir, "wechat-commercial-release.json");
  const report = createStrictCommercialReleaseSummary("wechat");
  const remoteAssets = Array.isArray(remoteManifest && remoteManifest.assets) ? remoteManifest.assets : [];
  const packageAssets = Array.isArray(packageManifest && packageManifest.assets) ? packageManifest.assets : [];
  const lines = [
    "# 微信商业发布验收",
    "# 寰俊鍟嗕笟鍙戝竷楠屾敹",
    "",
    `releaseProfile: ${packageManifest.releaseProfile || ""}`,
    `renderStrategy: ${packageManifest.renderStrategy || (packageManifest.godot && packageManifest.godot.renderStrategy && packageManifest.godot.renderStrategy.mode) || ""}`,
    `profile: ${(packageManifest.profile && packageManifest.profile.name) || ""}`,
    "",
    ...renderGodotSdkSection(packageManifest),
    "",
    "## Renderer 状态",
    `rendererStatus: ${rendererStatus}`,
    "最终商业闭合：未闭合",
    "结论：微信平台 SDK/API 与 Renderer/最终商业闭合分离；本报告只记录 SDK/API 与资源证据，不替代真机或 DevTools Renderer 验收。",
    "",
    "## 最终商业闭合门禁",
    `finalCommercialClosed: ${report.finalCommercialClosed}`,
    `closedStages: ${report.closedStages.join(", ")}`,
    "blockers:",
    ...report.blockers.map(blocker => `- ${blocker}`),
    "",
    "## 远程资源",
    "## 杩滅▼璧勬簮",
    `remoteAssetCount: ${remoteAssets.length}`,
    `packageRemoteAssetCount: ${packageAssets.filter(asset => asset.packaging === "remote").length}`,
    ...remoteAssets.map(asset => `- ${asset.target}: ${asset.size} bytes ${asset.sha256}`),
    "",
    "## 商业边界",
    "- 微信侧只负责平台适配、资源、输入、生命周期、日志与启动验证。",
    "- 游戏业务逻辑由 Godot 场景和 TS Behaviour/PAPI 驱动。",
    "- 禁止微信侧业务重绘。",
    "- 绂佹寰俊渚т笟鍔￠噸缁?",
    "- 禁止标记图形替代 Godot 渲染结果。",
  ];
  fs.writeFileSync(markdownPath, `${lines.join("\n")}\n`, "utf8");
  fs.writeFileSync(summaryPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { markdownPath, summaryPath, report };
}

module.exports = { assertCommercialReleaseManifest, renderGodotSdkSection, writeWechatCommercialReleaseReport };
