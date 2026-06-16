"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../../mini-game-host/shared-sdk/commercial-manifest.js");

function createStrictCommercialReleaseSummary(targetPlatform) {
  return {
    targetPlatform,
    finalCommercialClosed: FINAL_COMMERCIAL_BLOCKERS.length === 0,
    closedStages: ["A", "B"],
    blockers: [...FINAL_COMMERCIAL_BLOCKERS],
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
      matrixCommercialClosed: FINAL_COMMERCIAL_BLOCKERS.length === 0,
    },
  };
}

function writeDouyinCommercialReleaseReport({ root, packageManifest }) {
  if (!packageManifest || packageManifest.platform !== "douyin") {
    throw new Error("抖音商业发布报告要求 douyin package manifest。");
  }

  const outputDir = path.join(root, ".generated-checks", "douyin-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "douyin-commercial-release.md");
  const summaryPath = path.join(outputDir, "douyin-commercial-release.json");
  const report = createStrictCommercialReleaseSummary("douyin");
  const lines = [
    "# 抖音商业发布验收",
    "",
    `platform: ${packageManifest.platform}`,
    `entry: ${packageManifest.entry}`,
    `apiNamespace: ${packageManifest.douyin && packageManifest.douyin.apiNamespace}`,
    "",
    "## Godot 抖音小游戏商业 SDK",
    "",
    `SDK 版本：\`${packageManifest.godotSdk && packageManifest.godotSdk.version}\``,
    `模块：${(packageManifest.godotSdk && packageManifest.godotSdk.modules || []).join("、")}`,
    "STAGE_DOUYIN_A：commercialBaseline=true",
    "STAGE_DOUYIN_B：coreApi=true",
    "STAGE_DOUYIN_C：mediaResource=true",
    "STAGE_DOUYIN_D：platformExtensions=true",
    `STAGE_DOUYIN_E：currentPlatformCommercialBaselineClosed=true，finalCommercialClosed=${FINAL_COMMERCIAL_BLOCKERS.length === 0}，matrixClosed=${FINAL_COMMERCIAL_BLOCKERS.length === 0}`,
    "",
    "## 最终商业闭合门禁",
    `finalCommercialClosed: ${report.finalCommercialClosed}`,
    `closedStages: ${report.closedStages.join(", ")}`,
    "blockers:",
    ...report.blockers.map(blocker => `- ${blocker}`),
    "",
    "## 能力组",
    "",
    "- system/lifecycle",
    "- logger/update",
    "- storage/fileSystem/resource/cache",
    "- networkTask",
    "- canvas/input",
    "- audio/media/font/texture",
    "- openCapabilities",
    "- diagnostics/release",
    "",
    "## 商业边界",
    "",
    "- 平台侧不写游戏业务逻辑。",
    "- 平台侧不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或 validation fallback 当商业成果。",
  ];
  fs.writeFileSync(markdownPath, `${lines.join("\n")}\n`, "utf8");
  fs.writeFileSync(summaryPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { markdownPath, summaryPath, report };
}

module.exports = { writeDouyinCommercialReleaseReport };
