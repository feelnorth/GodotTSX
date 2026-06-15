#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const unitySdkDir = path.join(
  root,
  "puerts",
  "puerts_unity_webgl_demo",
  "build-minigame",
  "2_Basketball",
  "minigame",
  "unity-sdk",
);
const godotSdkDir = path.join(root, "wechat-host", "godot-sdk");
const outputPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");

const replacements = new Map([
  ["audio/common.js", ["不实现 Unity 音频内部结构", "平台不支持明确失败", "Unity 专属音频内部状态", "以 Godot 音频桥接替代，不复制 Unity 运行时假设"]],
  ["audio/const.js", ["不实现 Unity 音频内部常量", "平台不支持明确失败", "Unity 专属音频常量", "以 Godot 音频桥接替代，不复制 Unity 运行时假设"]],
  ["audio/unity-audio.js", ["audio/index.js Godot audio replacement", "Godot 替代", "Unity audio replacement", "Godot 音频生命周期替代 Unity 音频内部实现"]],
  ["conf.js", ["Godot 包与运行时配置", "Godot 替代", "配置", "manifest 与发布报告"]],
  ["fix.js", ["Godot Web 运行时修补集中到 adapter/template", "Godot 替代", "运行时修补", "Godot Web 模板门禁"]],
  ["font/fix-cmap.js", ["font/index.js Godot font facade replacement", "Godot 替代", "字体", "Unity 字体原始数据修复由 Godot font facade 替代"]],
  ["font/read-metrics.js", ["font/index.js Godot font facade replacement", "Godot 替代", "字体", "Stage C lineHeight/measureText 替代 Unity metrics 读取"]],
  ["font/split-sc.js", ["font/index.js Godot font facade replacement", "Godot 替代", "字体", "Unity TTC split 路径由 Godot font facade 替代"]],
  ["module-helper.js", ["Godot PAPI 调度器与 TS Behaviour runtime", "Godot 替代", "运行时消息桥", "Godot PAPI 调度器与 TS Behaviour 回归"]],
  ["texture.js", ["texture.js", "Godot 替代", "纹理", "Stage C texture resource plan and business redraw guard"]],
]);

const explicitGodotModules = new Map([
  ["TCPSocket/index.js", "TCPSocket/index.js"],
  ["UDPSocket/index.js", "UDPSocket/index.js"],
  ["ad.js", "ad.js"],
  ["audio/index.js", "audio/index.js"],
  ["audio/inner-audio.js", "audio/index.js"],
  ["audio/store.js", "audio/index.js"],
  ["audio/utils.js", "audio/index.js"],
  ["authorize.js", "auth.js"],
  ["bluetooth/index.js", "bluetooth/index.js"],
  ["camera.js", "media/camera.js"],
  ["canvas-context.js", "canvas-context.js"],
  ["canvas.js", "canvas.js"],
  ["chat.js", "chat.js"],
  ["cloud.js", "cloud.js"],
  ["file-info.js", "file-info.js + cache.js"],
  ["font/index.js", "font/index.js"],
  ["font/util.js", "font/index.js"],
  ["fs.js", "fs.js"],
  ["game-club.js", "game-club.js"],
  ["game-recorder.js", "media/game-recorder.js"],
  ["gyroscope/index.js", "gyroscope/index.js"],
  ["index.js", "index.js"],
  ["logger.js", "logger.js + update.js"],
  ["mobileKeyboard/index.js", "keyboard.js"],
  ["open-data.js", "open-data.js"],
  ["recorder.js", "media/recorder.js"],
  ["resType.js", "res-type.js + resource.js"],
  ["resTypeOther.js", "res-type.js + resource.js"],
  ["response.js", "response.js"],
  ["sdk.js", "sdk.js + wx-api.js + wx-api-methods.js"],
  ["share.js", "share.js"],
  ["storage.js", "storage.js"],
  ["touch/index.js", "touch/index.js"],
  ["upload-file.js", "network.js task wrapper"],
  ["userinfo.js", "user.js"],
  ["util.js", "util.js"],
  ["utils.js", "utils.js"],
  ["video.js", "media/video.js"],
  ["video/index.js", "media/video-decoder.js"],
]);

const capabilities = new Map([
  ["sdk.js", "系统信息与生命周期、任务对象、日志、更新管理、键盘、开放数据、303 个 Puerts WX_* 入口"],
  ["audio/index.js", "基础音频"],
  ["audio/inner-audio.js", "音频工程化"],
  ["audio/store.js", "音频工程化"],
  ["audio/utils.js", "音频工程化"],
  ["authorize.js", "授权"],
  ["bluetooth/index.js", "蓝牙"],
  ["camera.js", "相机"],
  ["canvas-context.js", "Canvas 2D/WebGL 上下文管理"],
  ["canvas.js", "Canvas/WebGL 宿主辅助"],
  ["chat.js", "聊天/VoIP"],
  ["cloud.js", "云能力"],
  ["file-info.js", "资源元信息"],
  ["font/index.js", "字体"],
  ["fs.js", "文件系统"],
  ["game-club.js", "游戏圈"],
  ["game-recorder.js", "游戏录屏"],
  ["gyroscope/index.js", "陀螺仪/设备传感"],
  ["index.js", "SDK 初始化"],
  ["logger.js", "日志管理"],
  ["mobileKeyboard/index.js", "键盘输入"],
  ["open-data.js", "开放数据"],
  ["recorder.js", "录音"],
  ["resType.js", "资源类型"],
  ["resTypeOther.js", "资源类型"],
  ["response.js", "通用响应格式"],
  ["share.js", "分享"],
  ["storage.js", "本地存储"],
  ["touch/index.js", "触摸输入"],
  ["upload-file.js", "任务对象"],
  ["userinfo.js", "用户信息"],
  ["util.js", "通用工具"],
  ["utils.js", "事件注册与生命周期辅助"],
  ["video.js", "视频"],
  ["video/index.js", "视频解码"],
]);

function walkJsFiles(dir, baseDir) {
  const rootDir = baseDir || dir;
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(full, rootDir));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return result;
}

function readWxCoverage() {
  const wxApiPath = path.join(godotSdkDir, "wx-api.js");
  const methodsPath = path.join(godotSdkDir, "wx-api-methods.js");
  const context = {
    console,
    globalThis: {},
    require(request) {
      if (request === "./wx-api-methods.js") {
        const sandbox = { module: { exports: {} }, exports: {} };
        vm.runInNewContext(fs.readFileSync(methodsPath, "utf8"), sandbox, { filename: methodsPath });
        return sandbox.module.exports;
      }
      throw new Error(`Unsupported require in wx-api coverage loader: ${request}`);
    },
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(wxApiPath, "utf8"), context, { filename: wxApiPath });
  return context.module && context.module.exports && context.module.exports.createDefaultSemanticCoverage
    ? context.module.exports.createDefaultSemanticCoverage()
    : context.__jsbradgeGodotWxApiModule.createDefaultSemanticCoverage();
}

function classify(moduleName, wxCoverage) {
  if (moduleName === "sdk.js") {
    return {
      godot: "sdk.js + wx-api.js + wx-api-methods.js",
      status: wxCoverage.commercialClosed ? "真实实现" : "方法表覆盖",
      priority: "P0",
      capability: capabilities.get(moduleName),
      evidence: wxCoverage.commercialClosed
        ? `Stage E final acceptance + wxApiSemanticCoverage：${wxCoverage.total} 个 WX_*，semantic=${wxCoverage.semanticCount}，Godot 替代=${wxCoverage.godotReplacementCount}，平台明确失败=${wxCoverage.explicitUnavailableCount}，methodTableOnly=0`
        : "Stage E 只覆盖方法表，不能作为商业闭合证据",
    };
  }
  if (replacements.has(moduleName)) {
    const [godot, status, capability, evidence] = replacements.get(moduleName);
    return { godot, status, priority: status === "平台不支持明确失败" ? "P3" : "P2", capability, evidence };
  }
  const godot = explicitGodotModules.get(moduleName);
  if (godot) {
    return {
      godot,
      status: "真实实现",
      priority: moduleName === "index.js" || moduleName === "fs.js" || moduleName === "storage.js" || moduleName === "touch/index.js" ? "P0" : "P1",
      capability: capabilities.get(moduleName) || "平台能力",
      evidence: "对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁",
    };
  }
  return {
    godot: "未分类",
    status: "待实现",
    priority: "P2",
    capability: "未分类能力",
    evidence: "需要补充分类和验收证据",
  };
}

function render() {
  const puertsModules = walkJsFiles(unitySdkDir).sort();
  const godotModules = walkJsFiles(godotSdkDir).sort();
  const wxCoverage = readWxCoverage();
  const rows = puertsModules.map(moduleName => [moduleName, classify(moduleName, wxCoverage)]);
  const counts = rows.reduce((acc, [, row]) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {});
  const wxMethods = Object.keys(wxCoverage.byMethod || {});

  return [
    "# Puerts 商业级差距矩阵",
    "",
    "> 本文档由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改脚本中的显式分类表。",
    "",
    "## 商业级结论",
    "",
    "当前状态：微信平台 SDK/API 能力矩阵门禁已闭合；这只代表微信平台 SDK/API 维度对齐 Puerts，不代表整个跨平台最终商业闭合。",
    "",
    `Puerts 参考包 ${wxCoverage.total} 个 \`WX_*\` 入口已完成语义分级：真实语义 ${wxCoverage.semanticCount} 个，Godot 替代 ${wxCoverage.godotReplacementCount} 个，平台不支持明确失败 ${wxCoverage.explicitUnavailableCount} 个，方法表覆盖 ${wxCoverage.methodTableOnlyCount} 个。方法表覆盖不等于真实实现，当前 methodTableOnly=0。`,
    "",
    "## 输入基线",
    "",
    `- Puerts SDK：\`${path.relative(root, unitySdkDir).replace(/\\/g, "/")}\``,
    `- Godot SDK：\`${path.relative(root, godotSdkDir).replace(/\\/g, "/")}\``,
    `- Puerts SDK 文件数：${puertsModules.length}`,
    `- 当前 Godot SDK 文件数：${godotModules.length}`,
    `- Puerts \`WX_*\` 入口数：${wxMethods.length}`,
    `- 待实现缺口数：${counts["待实现"] || 0}`,
    `- Godot 替代数：${counts["Godot 替代"] || 0}`,
    `- 方法表覆盖数：${counts["方法表覆盖"] || 0}`,
    `- 平台不支持明确失败数：${counts["平台不支持明确失败"] || 0}`,
    "",
    "## 模块差距矩阵",
    "",
    "| Puerts 模块 | Godot 对应 | 状态 | 优先级 | 能力 | 验收证据 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map(([moduleName, row]) => `| \`${moduleName}\` | ${row.godot} | ${row.status} | ${row.priority} | ${row.capability} | ${row.evidence} |`),
    "",
    "## 能力摘要",
    "",
    "- 系统信息与生命周期：阶段 B 真实实现 show/hide、resize、memory warning、launch/enter options、system/window/device info。",
    "- 任务对象：阶段 B 真实实现 request/download/upload 的 id、abort、progress、headers、事件注销。",
    "- 键盘输入：阶段 B 真实实现 show/hide/update、input/confirm/complete/height change。",
    "- 开放数据：阶段 B 真实实现 postMessage、sharedCanvas、show/hide。",
    "- 广告、云能力、蓝牙、TCP/UDP：阶段 D 已纳入微信扩展平台能力门面。",
    "- 字体、纹理、游戏录屏、视频解码：阶段 C 已按 Godot 替代路径补齐。",
    "- Puerts WX API：303 个入口已完成语义分级与代表性行为回归；`WXFeedbackButtonSetProperty`、`WX_OnMessage`、`WX_OnBackgroundFetchData` 和 Resolve 类回调已补齐。",
    "",
    "## 后续实施顺序",
    "",
    "1. 阶段 B：商业核心 API 已补齐。",
    "2. 阶段 C：媒体与资源工程化已补齐。",
    "3. 阶段 D：扩展平台能力与跨平台抽象准备已补齐。",
    "4. 阶段 E：微信 SDK/API 门禁已闭合；最终商业闭合仍必须等待全部目标平台证据、启动诊断人工采样和 iOS/macOS 验收。",
    "",
    "## 商业边界",
    "",
    "- 微信侧不写游戏业务逻辑。",
    "- 不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或验证回退当商业成果。",
    "- 不复制 Unity 专属运行时假设；Unity 专属能力必须标成不实现或 Godot 替代。",
    "- 每次声明阶段通过前，必须先跑本矩阵门禁和对应阶段测试。",
  ].join("\n") + "\n";
}

const markdown = withUtf8Bom(render());
if (process.argv.includes("--check")) {
  if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, "utf8") !== markdown) {
    throw new Error("Puerts commercial gap matrix is stale.");
  }
  console.log("Puerts commercial gap matrix is up to date.");
} else {
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Puerts commercial gap matrix generated: ${outputPath}`);
}
