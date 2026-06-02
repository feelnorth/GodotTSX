#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputPath = path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md");

const rows = [
  ["Godot 编辑器", "内嵌 JS 引擎", "已门禁，等待最终闭合", "test:godot-embedded-js-runtime"],
  [
    "Godot 原生脚本槽位",
    ".ts/.js Script 资源",
    "已门禁，等待平台人工验收",
    [
      "test:native-ts-script-slot-commercial-acceptance",
      "test:godot-native-ts-script-slot",
      "test:collect-godot-script-slot-resources",
    ],
  ],
  [
    "商业 TS Authoring 闭环",
    "模板、metadata、bundle manifest、诊断、包体验收",
    "已门禁，等待人工项目验收",
    "test:commercial-ts-authoring-acceptance",
  ],
  [
    "Windows",
    "内嵌 JS 引擎导出",
    "已门禁，等待最终闭合",
    ["test:windows-embedded-runtime", "test:godot-windows-embedded-export"],
  ],
  ["Android", "内嵌 JS 引擎导出", "已门禁，等待最终闭合", "test:godot-android-embedded-export"],
  ["iOS", "内嵌 JS 引擎导出", "需要 macOS runner 真实验收", "test:godot-ios-embedded-export"],
  [
    "内嵌运行时",
    "商业验收聚合",
    "已接入 Android/Windows/编辑器，iOS 需 macOS",
    "test:embedded-js-runtime-commercial-acceptance",
  ],
  ["微信", "宿主入口", "已门禁", "test:wechat-commercial-final-acceptance"],
  ["微信", "商业包结构", "已门禁", "test:wechat-minigame-package"],
  ["微信", "商业发布报告", "已门禁", "test:wechat-commercial-release"],
  ["微信", "Puerts WX API 面", "已门禁", "test:wechat-commercial-final-acceptance"],
  ["抖音", "平台契约", "已门禁", "test:mini-game-platform-contract"],
  ["抖音", "宿主入口", "已门禁", "test:douyin-host"],
  ["抖音", "SDK 基线", "已门禁", "test:godot-douyin-sdk"],
  ["抖音", "Stage B 核心 API", "已门禁", "test:douyin-core-api-stage-b"],
  ["抖音", "Stage C 媒体资源", "已门禁", "test:douyin-media-resource-stage-c"],
  ["抖音", "Stage D 平台扩展", "已门禁", "test:douyin-platform-extensions-stage-d"],
  ["抖音", "Stage E Puerts-like 商业对齐", "已门禁", "test:douyin-commercial-final-acceptance"],
  ["抖音", "商业包结构", "已门禁", "test:douyin-minigame-package"],
  ["抖音", "商业发布报告", "已门禁", "test:douyin-commercial-release"],
  ["抖音", "开放能力缺失路径", "平台不支持但明确失败", "test:godot-douyin-sdk"],
];

const statusModel = [
  ["platform-sdk-closed", "平台 API/SDK 能力矩阵闭合，例如微信 `WX_*` 入口和抖音平台契约。"],
  ["authoring-closed", "TS 脚本、bundle manifest、Godot headless、小游戏包资源闭环通过。"],
  ["renderer-investigating", "Godot Renderer 路线仍在探针或裁剪阶段，不能作为最终商业发布依据。"],
  ["renderer-blocked", "某条 Renderer 路线已有明确阻断原因。"],
  [
    "renderer-closed",
    "Godot 游戏画面由 Godot 导出产物在目标小游戏环境中呈现，不依赖业务重绘、marker 或 fallback。",
  ],
  ["final-commercial-closed", "平台 SDK、TS Authoring、Renderer、包体、报告、目标平台证据全部闭合。"],
];

const rendererRows = [
  [
    "微信",
    "Renderer",
    "renderer-blocked",
    "`godot-webgl-direct` 当前受微信 WebGL2 `GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)` 与 Godot Compatibility shader 限制阻断。",
  ],
  [
    "抖音",
    "Renderer",
    "renderer-investigating",
    "沿用同一 Renderer 状态模型；平台 SDK/API 与包结构闭合不等于 Renderer 闭合。",
  ],
];

const rendererRoutes = [
  [
    "`godot-webgl-direct`",
    "renderer-blocked",
    "直接使用 Godot Web/WASM WebGL 渲染路径。",
    "微信 WebGL2 uniform limit 与 Godot Compatibility shader 不兼容；只能保留为诊断探针。",
  ],
  [
    "`godot-webgl-shader-trimmed`",
    "renderer-investigating",
    "通过 Godot engine build、导出模板或 shader 裁剪让 Godot WebGL 进入小游戏限制。",
    "需要可复现构建、DevTools 或真机非空截图、输入事件到 Godot 场景闭环日志、无红错。",
  ],
  [
    "`minigame-renderer`",
    "renderer-investigating",
    "实现引擎级或渲染层适配，让 Godot 场景数据驱动画面输出。",
    "必须证明数据来自 Godot 场景或导出资源，禁止在小游戏侧重写篮球、角色、关卡等业务逻辑。",
  ],
];

function renderCommand(command) {
  const commands = Array.isArray(command) ? command : [command];
  return commands.map(script => `\`npm run ${script}\``).join("、");
}

function render() {
  return [
    "# 小游戏跨平台商业矩阵",
    "",
    "> 本文档由 `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 生成。",
    "",
    "| 平台 | 能力组 | 状态 | 验收命令 |",
    "| --- | --- | --- | --- |",
    ...rows.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | ${renderCommand(row[3])} |`),
    "",
    "## 商业状态模型",
    "",
    "| 状态 | 含义 |",
    "| --- | --- |",
    ...statusModel.map(row => `| \`${row[0]}\` | ${row[1]} |`),
    "",
    "## Renderer 状态",
    "",
    "| 平台 | 能力组 | 状态 | 说明 |",
    "| --- | --- | --- | --- |",
    ...rendererRows.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} |`),
    "",
    "## Renderer 路线矩阵",
    "",
    "| 路线 | 状态 | 用途 | 证据或阻断原因 |",
    "| --- | --- | --- | --- |",
    ...rendererRoutes.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} |`),
    "",
    "当前结论：平台 SDK/API 与 TS Authoring 可以按各自门禁闭合；Renderer 闭合与最终商业闭合仍未闭合。最终商业闭合：未闭合。",
  ].join("\n") + "\n";
}

const markdown = render();
if (process.argv.includes("--check")) {
  if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, "utf8") !== markdown) {
    throw new Error("Mini-game platform commercial matrix is stale.");
  }
  console.log("Mini-game platform commercial matrix is up to date.");
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Mini-game platform commercial matrix generated: ${outputPath}`);
}
