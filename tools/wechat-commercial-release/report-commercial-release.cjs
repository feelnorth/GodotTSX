"use strict";

const fs = require("fs");
const path = require("path");

function writeWechatCommercialReleaseReport({ root, packageManifest, remoteManifest }) {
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

module.exports = { writeWechatCommercialReleaseReport };
