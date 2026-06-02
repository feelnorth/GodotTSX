#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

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

const METHOD_GROUP_OVERRIDES = {
  WX_GetScreenRecordingState: "媒体/音视频/图像/字体",
  WX_OpenSystemBluetoothSetting: "网络/连接/云/通信",
  WX_RequestMidasPayment: "系统/生命周期/日志/更新",
  WX_RequestMidasPaymentGameItem: "系统/生命周期/日志/更新",
  WX_RequestSubscribeLiveActivity: "系统/生命周期/日志/更新",
};

const CLASSIFICATION = {
  "index.js": {
    godot: "index.js",
    status: "已覆盖",
    priority: "P0",
    capability: "SDK 初始化",
    evidence: "SDK 挂载、manifest、包结构测试",
  },
  "sdk.js": {
    godot: "sdk.js + lifecycle/network task/logger/update/keyboard/open-data 阶段 B 核心 API",
    status: "必须实现",
    priority: "P0",
    capability: "系统信息与生命周期、任务对象、日志、更新管理、键盘、开放数据",
    evidence: "阶段 B 商业核心 API 回归；约 300 个 WX_* 入口仍按后续阶段矩阵推进",
  },
  "fs.js": { godot: "fs.js", status: "已覆盖", priority: "P0", capability: "文件系统", evidence: "SDK fs/resource/cache 回归" },
  "storage.js": { godot: "storage.js", status: "已覆盖", priority: "P0", capability: "本地存储", evidence: "storage JSON 边界测试" },
  "share.js": { godot: "share.js", status: "已覆盖", priority: "P1", capability: "分享", evidence: "分享能力检测与未支持路径测试" },
  "touch/index.js": { godot: "touch/index.js", status: "已覆盖", priority: "P0", capability: "触摸输入", evidence: "触摸事件归一化测试" },
  "audio/index.js": { godot: "audio/index.js", status: "已覆盖", priority: "P0", capability: "基础音频", evidence: "音频创建与销毁回归" },
  "authorize.js": { godot: "auth.js", status: "已覆盖", priority: "P1", capability: "授权", evidence: "授权未支持路径和 wx.authorize 回归" },
  "userinfo.js": { godot: "user.js", status: "已覆盖", priority: "P1", capability: "用户信息", evidence: "用户资料回归" },
  "camera.js": { godot: "media/camera.js", status: "已覆盖", priority: "P2", capability: "相机", evidence: "媒体相机能力检测" },
  "recorder.js": { godot: "media/recorder.js", status: "已覆盖", priority: "P2", capability: "录音", evidence: "媒体录音能力检测" },
  "video.js": { godot: "media/video.js", status: "已覆盖", priority: "P2", capability: "视频", evidence: "媒体视频能力检测" },
  "canvas.js": { godot: "canvas.js", status: "已覆盖", priority: "P0", capability: "Canvas/WebGL 宿主辅助", evidence: "Canvas 视口和上下文回归，禁止业务重绘" },

  "module-helper.js": { godot: "Godot 运行时分发器待矩阵化", status: "Godot 替代实现", priority: "P0", capability: "运行时消息桥", evidence: "Godot PAPI 调度器与 TS Behaviour 回归" },
  "texture.js": { godot: "Godot 纹理/资源替代路径", status: "Godot 替代实现", priority: "P2", capability: "纹理", evidence: "资源/纹理上传替代设计与测试" },
  "audio/unity-audio.js": { godot: "Godot 音频桥接替代路径", status: "Godot 替代实现", priority: "P2", capability: "Unity 音频替代", evidence: "Godot 音频生命周期和中断事件回归" },
  "fix.js": { godot: "Godot Web 运行时修补集中到 adapter/template", status: "Godot 替代实现", priority: "P1", capability: "运行时修补", evidence: "Godot Web 模板门禁" },
  "conf.js": { godot: "Godot 包与运行时配置", status: "Godot 替代实现", priority: "P1", capability: "配置", evidence: "manifest 与发布报告" },
  "audio/common.js": { godot: "不实现 Unity 音频内部结构", status: "Unity 专属不实现", priority: "P3", capability: "Unity 专属音频内部状态", evidence: "以 Godot 音频桥接替代，不复制 Unity 运行时假设" },
  "audio/const.js": { godot: "不实现 Unity 音频内部常量", status: "Unity 专属不实现", priority: "P3", capability: "Unity 专属音频常量", evidence: "以 Godot 音频桥接替代，不复制 Unity 运行时假设" },

  "ad.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "广告", evidence: "广告模块能力检测、未支持错误和成功路径模拟测试" },
  "open-data.js": { godot: "open-data.js", status: "已覆盖", priority: "P1", capability: "开放数据", evidence: "postMessage、sharedCanvas、show/hide 阶段 B 回归" },
  "game-club.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "游戏圈", evidence: "游戏圈能力检测、未支持错误和成功路径模拟测试" },
  "cloud.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "云能力", evidence: "云模块能力检测、未支持错误和成功路径模拟测试" },
  "chat.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "聊天/VoIP", evidence: "聊天能力检测、未支持错误和成功路径模拟测试" },
  "bluetooth/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "蓝牙", evidence: "蓝牙模块能力检测、未支持错误和成功路径模拟测试" },
  "TCPSocket/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "TCP/UDP", evidence: "Socket 模块能力检测、未支持错误和成功路径模拟测试" },
  "UDPSocket/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "TCP/UDP", evidence: "Socket 模块能力检测、未支持错误和成功路径模拟测试" },
  "gyroscope/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "陀螺仪/设备传感", evidence: "传感器模块能力检测、未支持错误和成功路径模拟测试" },
  "mobileKeyboard/index.js": { godot: "keyboard.js", status: "已覆盖", priority: "P1", capability: "键盘输入", evidence: "show/hide/update 与键盘事件注册注销阶段 B 回归" },
  "game-recorder.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "游戏录屏", evidence: "游戏录屏对象生命周期回归" },
  "font/index.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "字体", evidence: "字体加载和文本度量回归" },
  "video/index.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "视频解码", evidence: "视频解码对象生命周期回归" },
  "upload-file.js": { godot: "network.js task wrapper", status: "已覆盖", priority: "P1", capability: "任务对象", evidence: "上传任务 id、abort、headers/progress 阶段 B 回归" },
  "file-info.js": { godot: "resource/cache 待补 file-info", status: "必须实现", priority: "P1", capability: "资源元信息", evidence: "file-info、hash、size 和 cacheKey 回归" },
  "resType.js": { godot: "resource.js 待补资源类型", status: "必须实现", priority: "P1", capability: "资源类型", evidence: "包内/远程/user/cache 路径矩阵" },
  "resTypeOther.js": { godot: "resource.js 待补资源类型", status: "必须实现", priority: "P1", capability: "资源类型", evidence: "包内/远程/user/cache 路径矩阵" },
  "canvas-context.js": { godot: "canvas.js 待补 2D/WebGL 上下文管理", status: "必须实现", priority: "P1", capability: "Canvas 上下文", evidence: "上下文对象生命周期回归" },
  "logger.js": { godot: "logger.js + update.js", status: "已覆盖", priority: "P1", capability: "日志管理", evidence: "LogManager、RealtimeLogManager、UpdateManager 阶段 B 回归" },
};

Object.assign(CLASSIFICATION, {
  "audio/inner-audio.js": {
    godot: "audio/index.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u97f3\u9891\u5de5\u7a0b\u5316",
    evidence: "Stage C inner audio lifecycle/store/event regression",
  },
  "audio/store.js": {
    godot: "audio/index.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u97f3\u9891\u5de5\u7a0b\u5316",
    evidence: "Stage C audio store get/list/destroy regression",
  },
  "audio/utils.js": {
    godot: "audio/index.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u97f3\u9891\u5de5\u7a0b\u5316",
    evidence: "Stage C audio event and interruption regression",
  },
  "audio/unity-audio.js": {
    godot: "audio/index.js Godot audio replacement",
    status: "Godot \u66ff\u4ee3\u5b9e\u73b0",
    priority: "P2",
    capability: "Unity audio replacement",
    evidence: "Godot audio lifecycle replaces Unity audio internals",
  },
  "file-info.js": {
    godot: "file-info.js + cache.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P1",
    capability: "\u8d44\u6e90\u5143\u4fe1\u606f",
    evidence: "Stage C file-info sha256 size cacheKey regression",
  },
  "resType.js": {
    godot: "res-type.js + resource.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P1",
    capability: "\u8d44\u6e90\u7c7b\u578b",
    evidence: "Stage C package remote user cache temp data path matrix",
  },
  "resTypeOther.js": {
    godot: "res-type.js + resource.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P1",
    capability: "\u8d44\u6e90\u7c7b\u578b",
    evidence: "Stage C resource type supplemental matrix",
  },
  "font/index.js": {
    godot: "font/index.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u5b57\u4f53",
    evidence: "Stage C font load lineHeight measureText regression",
  },
  "font/fix-cmap.js": {
    godot: "font/index.js Godot font facade replacement",
    status: "Godot \u66ff\u4ee3\u5b9e\u73b0",
    priority: "P2",
    capability: "\u5b57\u4f53",
    evidence: "Unity font raw data repair is replaced by Godot font facade",
  },
  "font/read-metrics.js": {
    godot: "font/index.js Godot font facade replacement",
    status: "Godot \u66ff\u4ee3\u5b9e\u73b0",
    priority: "P2",
    capability: "\u5b57\u4f53",
    evidence: "Stage C lineHeight/measureText replaces Unity metrics read",
  },
  "font/split-sc.js": {
    godot: "font/index.js Godot font facade replacement",
    status: "Godot \u66ff\u4ee3\u5b9e\u73b0",
    priority: "P2",
    capability: "\u5b57\u4f53",
    evidence: "Unity TTC split path is replaced by Godot font facade",
  },
  "font/util.js": {
    godot: "font/index.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u5b57\u4f53",
    evidence: "Stage C font utility facade regression",
  },
  "game-recorder.js": {
    godot: "media/game-recorder.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u6e38\u620f\u5f55\u5c4f",
    evidence: "Stage C game recorder lifecycle regression",
  },
  "video/index.js": {
    godot: "media/video-decoder.js",
    status: "\u5df2\u8986\u76d6",
    priority: "P2",
    capability: "\u89c6\u9891\u89e3\u7801",
    evidence: "Stage C video decoder lifecycle regression",
  },
  "texture.js": {
    godot: "texture.js",
    status: "Godot \u66ff\u4ee3\u5b9e\u73b0",
    priority: "P2",
    capability: "\u7eb9\u7406",
    evidence: "Stage C texture resource plan and business redraw guard",
  },
});

Object.assign(CLASSIFICATION, {
  "sdk.js": {
    godot: "sdk.js + wx-api.js + wx-api-methods.js",
    status: "已覆盖",
    priority: "P0",
    capability: "系统信息与生命周期、任务对象、日志、更新管理、键盘、开放数据、303 个 Puerts WX_* 入口",
    evidence: "Stage E final acceptance covers SDK aggregation and Puerts WX API surface",
  },
  "response.js": {
    godot: "response.js",
    status: "已覆盖",
    priority: "P1",
    capability: "通用响应格式",
    evidence: "Stage E response ok/fail/error normalization regression",
  },
  "util.js": {
    godot: "util.js",
    status: "已覆盖",
    priority: "P1",
    capability: "通用工具",
    evidence: "Stage E utility facade regression",
  },
  "utils.js": {
    godot: "utils.js",
    status: "已覆盖",
    priority: "P1",
    capability: "事件注册与生命周期辅助",
    evidence: "Stage E event/lifecycle utility facade regression",
  },
  "canvas-context.js": {
    godot: "canvas-context.js",
    status: "已覆盖",
    priority: "P1",
    capability: "Canvas 2D/WebGL 上下文管理",
    evidence: "Stage E context lifecycle and business redraw guard regression",
  },
  "ad.js": {
    godot: "ad.js",
    status: "已覆盖",
    priority: "P3",
    capability: "广告",
    evidence: "Stage D/E rewarded video, interstitial, banner, custom ad facade regression",
  },
  "cloud.js": {
    godot: "cloud.js",
    status: "已覆盖",
    priority: "P3",
    capability: "云能力",
    evidence: "Stage D/E cloud function, file and database facade regression",
  },
  "game-club.js": {
    godot: "game-club.js",
    status: "已覆盖",
    priority: "P3",
    capability: "游戏圈",
    evidence: "Stage D/E game club button and data facade regression",
  },
  "chat.js": {
    godot: "chat.js",
    status: "已覆盖",
    priority: "P3",
    capability: "聊天/VoIP",
    evidence: "Stage D/E VoIP chat facade regression",
  },
  "bluetooth/index.js": {
    godot: "bluetooth/index.js",
    status: "已覆盖",
    priority: "P3",
    capability: "蓝牙",
    evidence: "Stage D/E Bluetooth adapter and BLE facade regression",
  },
  "TCPSocket/index.js": {
    godot: "TCPSocket/index.js",
    status: "已覆盖",
    priority: "P3",
    capability: "TCP/UDP",
    evidence: "Stage D/E TCP socket facade regression",
  },
  "UDPSocket/index.js": {
    godot: "UDPSocket/index.js",
    status: "已覆盖",
    priority: "P3",
    capability: "TCP/UDP",
    evidence: "Stage D/E UDP socket facade regression",
  },
  "gyroscope/index.js": {
    godot: "gyroscope/index.js",
    status: "已覆盖",
    priority: "P3",
    capability: "陀螺仪/设备传感",
    evidence: "Stage D/E gyroscope, accelerometer, compass and device motion facade regression",
  },
});

function main() {
  const checkOnly = process.argv.includes("--check");
  const model = buildGapModel();
  const markdown = renderMarkdown(model);

  if (checkOnly) {
    assertFile(outputPath, "Missing generated gap matrix.");
    const current = fs.readFileSync(outputPath, "utf8");
    if (normalizeNewlines(current) !== normalizeNewlines(markdown)) {
      throw new Error("Puerts commercial gap matrix is stale. Run node tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs");
    }
    console.log("Puerts commercial gap matrix is up to date.");
    return;
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Puerts commercial gap matrix generated: ${outputPath}`);
}

function buildGapModel() {
  assertDirectory(unitySdkDir, `Missing Puerts unity-sdk directory: ${unitySdkDir}`);
  assertDirectory(godotSdkDir, `Missing Godot SDK directory: ${godotSdkDir}`);
  const unityFiles = walkFiles(unitySdkDir).map(file => normalizePath(path.relative(unitySdkDir, file))).sort();
  const godotFiles = walkFiles(godotSdkDir).map(file => normalizePath(path.relative(godotSdkDir, file))).sort();
  const sdkMethods = extractWxMethods(path.join(unitySdkDir, "sdk.js"));
  const rows = createRows(unityFiles, godotFiles);

  return {
    generatedFrom: {
      unitySdkDir: normalizePath(path.relative(root, unitySdkDir)),
      godotSdkDir: normalizePath(path.relative(root, godotSdkDir)),
    },
    counts: {
      unityFiles: unityFiles.length,
      godotFiles: godotFiles.length,
      puertsWxMethods: sdkMethods.length,
    },
    sdkMethodGroups: groupSdkMethods(sdkMethods),
    rows,
    missingRequiredCount: rows.filter(row => row.status === "必须实现").length,
    replacementCount: rows.filter(row => row.status === "Godot 替代实现").length,
    deferredCount: rows.filter(row => row.status === "微信平台通用但后置").length,
    unityOnlyCount: rows.filter(row => row.status === "Unity 专属不实现").length,
  };
}

function createRows(unityFiles, godotFiles) {
  return unityFiles.map(file => {
    const explicit = CLASSIFICATION[file] || classifyByConvention(file, godotFiles);
    return {
      puerts: file,
      godot: explicit.godot,
      status: explicit.status,
      priority: explicit.priority,
      capability: explicit.capability,
      evidence: explicit.evidence,
    };
  });
}

function classifyByConvention(file, godotFiles) {
  if (godotFiles.includes(file)) {
    return {
      godot: file,
      status: "已覆盖",
      priority: "P2",
      capability: "同名平台能力",
      evidence: "SDK 模块存在和基础语法回归",
    };
  }
  if (file.startsWith("audio/")) {
    return { godot: "audio/index.js 待补细分能力", status: "必须实现", priority: "P2", capability: "音频工程化", evidence: "音频存储、事件和中断回归" };
  }
  if (file.startsWith("font/")) {
    return { godot: "未实现", status: "必须实现", priority: "P2", capability: "字体", evidence: "字体模块回归" };
  }
  if (file === "utils.js" || file === "util.js" || file === "response.js") {
    return { godot: "SDK 通用工具待抽取", status: "必须实现", priority: "P1", capability: "通用工具/响应格式", evidence: "统一响应、错误归一化、事件对象回归" };
  }
  return {
    godot: "未实现",
    status: "必须实现",
    priority: "P2",
    capability: "未分类 Puerts 平台能力",
    evidence: "必须在后续计划中细分，不允许遗漏",
  };
}

function extractWxMethods(filePath) {
  assertFile(filePath, `Missing Puerts sdk.js: ${filePath}`);
  const source = fs.readFileSync(filePath, "utf8");
  return Array.from(new Set(Array.from(source.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1]))).sort();
}

function groupSdkMethods(methods) {
  const groups = {
    "系统/生命周期/日志/更新": [],
    "文件/存储/任务对象": [],
    "输入/窗口/设备传感": [],
    "账号/授权/隐私/设置": [],
    "社交/开放数据/分享": [],
    "媒体/音视频/图像/字体": [],
    "网络/连接/云/通信": [],
    "其它平台能力": [],
  };

  for (const method of methods) {
    const overrideGroup = METHOD_GROUP_OVERRIDES[method];
    if (overrideGroup) groups[overrideGroup].push(method);
    else if (/Storage|File|Download|Upload|Task/.test(method)) groups["文件/存储/任务对象"].push(method);
    else if (/Touch|Mouse|Keyboard|Key|Wheel|Pointer|Cursor|Accelerometer|Gyroscope|Compass|DeviceMotion|Orientation|Window|Screen/.test(method)) groups["输入/窗口/设备传感"].push(method);
    else if (/Auth|User|Login|Session|Privacy|Setting|Authorize/.test(method)) groups["账号/授权/隐私/设置"].push(method);
    else if (/Share|Favorite|Handoff|Message|Timeline|Invite|GameClub|GameLive|OpenData|Friend|Rank/.test(method)) groups["社交/开放数据/分享"].push(method);
    else if (/Audio|Recorder|Video|Camera|Image|Media|Face|Font|Text/.test(method)) groups["媒体/音视频/图像/字体"].push(method);
    else if (/BLE|Bluetooth|Beacon|TCPSocket|UDPSocket|Socket|Network|Request|Cloud|VoIP|Chat/.test(method)) groups["网络/连接/云/通信"].push(method);
    else if (/Ad|Feedback|Menu|Update|Log|Memory|Error|Show|Hide|Launch|Enter|System|Battery|Clipboard|Vibrate|Exit/.test(method)) groups["系统/生命周期/日志/更新"].push(method);
    else groups["其它平台能力"].push(method);
  }

  return Object.fromEntries(Object.entries(groups).map(([name, values]) => [name, values.sort()]));
}

function renderMarkdown(model) {
  const matrixClosed = model.missingRequiredCount === 0 && model.deferredCount === 0 && model.counts.puertsWxMethods === 303;
  const statusLine = matrixClosed
    ? "当前状态：微信平台 SDK/API 矩阵门禁已闭合。"
    : "当前状态：未达到微信平台 SDK/API 矩阵门禁。";
  const gateLine = matrixClosed
    ? "矩阵门禁已经覆盖 Puerts 参考包 303 个 `WX_*` 入口和剩余微信平台模块；这只表示平台 SDK/API 能力闭合，这不等于 Godot Renderer 闭合，也不等于最终商业闭合。"
    : "未达到 SDK/API 矩阵门禁前，不允许声明微信平台 SDK/API 闭合；即使 SDK/API 闭合，也必须等待 Renderer、包体、真机或 DevTools 证据闭合后才能声明最终商业闭合。";
  const lines = [
    "# Puerts 商业级差距矩阵",
    "",
    "> 本文档由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改脚本中的显式分类表。",
    "",
    "## 商业级结论",
    "",
    statusLine,
    "",
    gateLine,
    "",
    "## 输入基线",
    "",
    `- Puerts SDK：\`${model.generatedFrom.unitySdkDir}\``,
    `- Godot SDK：\`${model.generatedFrom.godotSdkDir}\``,
    `- Puerts SDK 文件数：${model.counts.unityFiles}`,
    `- 当前 Godot SDK 文件数：${model.counts.godotFiles}`,
    `- Puerts \`sdk.js\` 入口数：${model.counts.puertsWxMethods}`,
    `- 必须实现缺口数：${model.missingRequiredCount}`,
    `- Godot 替代实现数：${model.replacementCount}`,
    `- 后置通用平台能力数：${model.deferredCount}`,
    `- Unity 专属不实现数：${model.unityOnlyCount}`,
    "",
    "## Puerts `WX_*` 能力分组",
    "",
  ];

  for (const [groupName, methods] of Object.entries(model.sdkMethodGroups)) {
    const examples = getMethodExamples(groupName, methods);
    lines.push(`### ${groupName}`, "");
    lines.push(`- 数量：${methods.length}`);
    lines.push(`- 示例：${examples.map(method => `\`${method}\``).join("、") || "无"}`);
    lines.push("");
  }

  lines.push(
    "## 模块差距矩阵",
    "",
    "| Puerts 模块 | Godot 对应 | 状态 | 优先级 | 能力 | 验收证据 |",
    "| --- | --- | --- | --- | --- | --- |",
  );

  for (const row of model.rows) {
    lines.push(`| \`${row.puerts}\` | ${escapeCell(row.godot)} | ${row.status} | ${row.priority} | ${escapeCell(row.capability)} | ${escapeCell(row.evidence)} |`);
  }

  lines.push(
    "",
    "## 能力摘要",
    "",
    "- 系统信息与生命周期：阶段 B 已覆盖 show/hide、resize、memory warning、launch/enter options、system/window/device info。",
    "- 任务对象：阶段 B 已覆盖 request/download/upload 的 id、abort、progress、headers、事件注销。",
    "- 键盘输入：阶段 B 已覆盖 show/hide/update、input/confirm/complete/height change。",
    "- 开放数据：阶段 B 已覆盖 postMessage、sharedCanvas、show/hide。",
    "- 广告、云能力、蓝牙、TCP/UDP：阶段 D 已纳入微信扩展平台能力门面。",
    "- 字体、纹理、游戏录屏、视频解码：阶段 C 已按 Godot 替代路径补齐。",
    "",
    "## 后续实施顺序",
    "",
    "1. 阶段 B：商业核心 API 已补齐。",
    "2. 阶段 C：媒体与资源工程化已补齐。",
    "3. 阶段 D：扩展平台能力与跨平台抽象准备已补齐。",
    "4. 阶段 E：微信商业验收矩阵已闭合。",
    "",
    "## 商业边界",
    "",
    "- 微信侧不写游戏业务逻辑。",
    "- 不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或验证回退当商业成果。",
    "- 不复制 Unity 专属运行时假设；Unity 专属能力必须标成不实现或 Godot 替代实现。",
    "- 每次声明阶段通过前，必须先跑本矩阵门禁和对应阶段测试。",
  );

  return `${lines.join("\n")}\n`;
}

function getMethodExamples(groupName, methods) {
  const overrideMethods = Object.entries(METHOD_GROUP_OVERRIDES)
    .filter(([, methodGroup]) => methodGroup === groupName)
    .map(([method]) => method)
    .filter(method => methods.includes(method));

  return Array.from(new Set([...overrideMethods, ...methods])).slice(0, 12);
}

function escapeCell(value) {
  return String(value).replace(/\|/g, "\\|");
}

function walkFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(absolute));
    } else {
      files.push(absolute);
    }
  }
  return files;
}

function normalizePath(value) {
  return String(value).replace(/\\/g, "/");
}

function normalizeNewlines(value) {
  return String(value).replace(/\r\n/g, "\n");
}

function assertFile(filePath, message) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(message || `Missing file: ${filePath}`);
  }
}

function assertDirectory(dir, message) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(message || `Missing directory: ${dir}`);
  }
}

main();
