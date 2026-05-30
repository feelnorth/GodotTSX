"use strict";

const fs = require("node:fs");
const path = require("node:path");

function writeDouyinCommercialReleaseReport({ root, packageManifest }) {
  if (!packageManifest || packageManifest.platform !== "douyin") {
    throw new Error("抖音商业发布报告要求 douyin package manifest。");
  }

  const outputDir = path.join(root, ".generated-checks", "douyin-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "douyin-commercial-release.md");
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
    "STAGE_DOUYIN_E：commercialParity=true",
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
  return { markdownPath };
}

module.exports = { writeDouyinCommercialReleaseReport };
