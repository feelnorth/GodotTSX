#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputPath = path.join(root, "docs", "project", "douyin-puerts-commercial-parity-matrix.md");

const rows = [
  ["B", "system/lifecycle", "已覆盖", "系统/窗口/设备/启动参数/错误事件", "test:douyin-core-api-stage-b"],
  ["B", "logger/update", "已覆盖", "LogManager、RealtimeLogManager、UpdateManager 门面", "test:douyin-core-api-stage-b"],
  ["B", "networkTask", "已覆盖", "request/download/upload task 对象化", "test:douyin-core-api-stage-b"],
  ["B", "canvas/input", "已覆盖", "canvas、touch、keyboard、sensors", "test:douyin-core-api-stage-b"],
  ["C", "storage/fileSystem/resource/cache", "已覆盖", "storage、fs、资源类型、文件信息、缓存", "test:douyin-media-resource-stage-c"],
  ["C", "audio/media/font/texture", "已覆盖", "音频生命周期、视频/录音/相机/录屏、字体、纹理", "test:douyin-media-resource-stage-c"],
  ["D", "openCapabilities", "已覆盖", "登录、授权、用户、分享、开放数据、广告、云、游戏圈、聊天、蓝牙、socket", "test:douyin-platform-extensions-stage-d"],
  ["E", "diagnostics/release", "已覆盖", "能力快照、包体 manifest、发布报告、业务逻辑扫描", "test:douyin-commercial-final-acceptance"],
];

function render() {
  return [
    "# 抖音 Puerts-like 商业级能力矩阵",
    "",
    "> 本文档由 `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改生成器中的显式能力组。",
    "",
    "## 商业级结论",
    "",
    "当前状态：抖音 Puerts-like 商业能力对齐阶段已通过；它证明抖音纵向能力面闭合，不代表 QQ、快手等后续平台已经完成。",
    "",
    "## 阶段标记",
    "",
    "- `STAGE_DOUYIN_B.coreApi = true`",
    "- `STAGE_DOUYIN_C.mediaResource = true`",
    "- `STAGE_DOUYIN_D.platformExtensions = true`",
    "- `STAGE_DOUYIN_E.currentPlatformCommercialBaselineClosed = true`",
    "- `STAGE_DOUYIN_E.finalCommercialClosed = false`",
    "- `STAGE_DOUYIN_E.matrixClosed = false`",
    "",
    "| 阶段 | 能力组 | 状态 | 能力 | 验收命令 |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} | \`npm run ${row[4]}\` |`),
    "",
    "## 商业边界",
    "",
    "- 抖音 SDK 不复制微信 `WX_*` 命名面。",
    "- 平台侧不写 Godot/TS 游戏业务逻辑。",
    "- 平台侧不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或 validation fallback 当商业成果。",
  ].join("\n") + "\n";
}

const markdown = withUtf8Bom(render());
if (process.argv.includes("--check")) {
  if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, "utf8") !== markdown) {
    throw new Error("Douyin Puerts-like commercial parity matrix is stale.");
  }
  console.log("Douyin Puerts-like commercial parity matrix is up to date.");
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Douyin Puerts-like commercial parity matrix generated: ${outputPath}`);
}
