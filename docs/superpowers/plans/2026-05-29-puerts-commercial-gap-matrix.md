# Puerts 商业级差距矩阵 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立 Puerts `unity-sdk/` 到 Godot `godot-sdk/` 的商业能力差距矩阵和门禁，后续所有商业级补齐都以矩阵为准。  
**Architecture:** 新增一个只读审计脚本，从 Puerts 参考目录和当前 Godot SDK 目录提取文件/API 信息，并结合显式分类表生成中文矩阵。新增回归测试保证矩阵包含关键 Puerts 能力、不会遗漏当前未实现项、不会把当前 SDK 误判为完整商业级。  
**Tech Stack:** Node.js CommonJS、Markdown 文档、现有 npm scripts、Superpowers 中文文档流程。

---

## 文件结构

- Create: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`  
  读取 Puerts `unity-sdk/`、当前 `wechat-host/godot-sdk/`，生成结构化 gap model 和中文 Markdown。
- Create: `tests/puerts-commercial-gap-matrix-regression.cjs`  
  验证矩阵生成、关键模块分类、未完成口径、禁止“完整商业级”误判。
- Create: `docs/project/puerts-commercial-gap-matrix.md`  
  由脚本生成的中文差距矩阵，作为后续商业 API 补齐门禁。
- Modify: `package.json`  
  新增 `test:puerts-commercial-gap`。
- Modify: `docs/project/module-map.md`  
  记录差距矩阵文档和生成脚本职责。
- Modify: `docs/project/wechat-js-bridge-plan.md`  
  记录后续商业推进必须先看 Puerts 差距矩阵。

---

### Task 1: 写失败测试，锁定差距矩阵输出和商业级口径

**Files:**
- Create: `tests/puerts-commercial-gap-matrix-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 新增回归测试文件**

Create `tests/puerts-commercial-gap-matrix-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const scriptPath = path.join(root, "tools", "puerts-commercial-gap", "generate-puerts-commercial-gap.cjs");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");

assert.ok(fs.existsSync(scriptPath), "Missing Puerts commercial gap generator.");

const result = childProcess.spawnSync(process.execPath, [scriptPath, "--check"], {
  cwd: root,
  encoding: "utf8",
  stdio: "pipe",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.strictEqual(result.status, 0, "Puerts commercial gap generator check must pass.");

assert.ok(fs.existsSync(matrixPath), "Missing generated Puerts commercial gap matrix.");
const matrix = fs.readFileSync(matrixPath, "utf8");

assert.match(matrix, /^# Puerts 商业级差距矩阵/m);
assert.match(matrix, /## 商业级结论/);
assert.match(matrix, /当前状态：未达到 Puerts 商业级/);
assert.match(matrix, /未达到矩阵门禁前，不允许声明完整商业级/);
assert.doesNotMatch(matrix, /当前状态：已达到 Puerts 商业级/);

for (const moduleName of [
  "ad.js",
  "open-data.js",
  "mobileKeyboard/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
  "bluetooth/index.js",
  "gyroscope/index.js",
  "game-recorder.js",
  "font/index.js",
  "texture.js",
  "sdk.js",
]) {
  assert.match(matrix, new RegExp(`\\| \`${escapeRegExp(moduleName)}\` \\|`), `Missing Puerts module row: ${moduleName}`);
}

for (const status of ["已覆盖", "必须实现", "Godot 替代实现", "微信平台通用但后置", "Unity 专属不实现"]) {
  assert.match(matrix, new RegExp(`\\| ${status} \\|`), `Missing status: ${status}`);
}

for (const capability of [
  "系统信息与生命周期",
  "任务对象",
  "键盘输入",
  "开放数据",
  "广告",
  "云能力",
  "蓝牙",
  "TCP/UDP",
  "字体",
  "纹理",
  "游戏录屏",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(capability)), `Missing capability summary: ${capability}`);
}

assert.match(matrix, /## 后续实施顺序/);
assert.match(matrix, /阶段 B：商业核心 API 补齐/);
assert.match(matrix, /阶段 C：媒体与资源工程化/);
assert.match(matrix, /阶段 D：扩展平台能力与跨平台抽象准备/);
assert.match(matrix, /阶段 E：商业验收矩阵/);

console.log("Puerts commercial gap matrix regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
```

- [ ] **Step 2: 新增 npm 脚本**

Modify `package.json` scripts:

```json
"test:puerts-commercial-gap": "node tests/puerts-commercial-gap-matrix-regression.cjs"
```

把脚本放在 `test:godot-wechat-sdk` 附近，便于商业 SDK 相关测试集中查看。

- [ ] **Step 3: 运行测试确认失败**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: FAIL with `Missing Puerts commercial gap generator.`

- [ ] **Step 4: 提交 Task 1**

```powershell
git add package.json tests/puerts-commercial-gap-matrix-regression.cjs
git commit -m "test: require puerts commercial gap matrix"
```

---

### Task 2: 实现差距矩阵生成器

**Files:**
- Create: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`

- [ ] **Step 1: 创建脚本骨架和路径校验**

Create `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`:

```js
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
  };
}
```

- [ ] **Step 2: 增加显式分类表**

Append to the script:

```js
const CLASSIFICATION = {
  "index.js": {
    godot: "index.js",
    status: "已覆盖",
    priority: "P0",
    capability: "SDK 初始化",
    evidence: "SDK 挂载、manifest、包结构测试",
  },
  "sdk.js": {
    godot: "sdk.js + 待补 system/lifecycle/task/logger/update 模块",
    status: "必须实现",
    priority: "P0",
    capability: "系统信息与生命周期、任务对象、日志、更新管理",
    evidence: "约 300 个 WX_* 入口分组矩阵、商业核心 API 回归",
  },
  "fs.js": { godot: "fs.js", status: "已覆盖", priority: "P0", capability: "文件系统", evidence: "SDK fs/resource/cache 回归" },
  "storage.js": { godot: "storage.js", status: "已覆盖", priority: "P0", capability: "本地存储", evidence: "storage JSON 边界测试" },
  "share.js": { godot: "share.js", status: "已覆盖", priority: "P1", capability: "分享", evidence: "share 能力检测与 unsupported 测试" },
  "touch/index.js": { godot: "touch/index.js", status: "已覆盖", priority: "P0", capability: "触摸输入", evidence: "touch normalized event 测试" },
  "audio/index.js": { godot: "audio/index.js", status: "已覆盖", priority: "P0", capability: "基础音频", evidence: "audio create/destroy 回归" },
  "authorize.js": { godot: "auth.js", status: "已覆盖", priority: "P1", capability: "授权", evidence: "auth unsupported 和 wx.authorize 回归" },
  "userinfo.js": { godot: "user.js", status: "已覆盖", priority: "P1", capability: "用户信息", evidence: "user profile 回归" },
  "camera.js": { godot: "media/camera.js", status: "已覆盖", priority: "P2", capability: "相机", evidence: "media camera 能力检测" },
  "recorder.js": { godot: "media/recorder.js", status: "已覆盖", priority: "P2", capability: "录音", evidence: "media recorder 能力检测" },
  "video.js": { godot: "media/video.js", status: "已覆盖", priority: "P2", capability: "视频", evidence: "media video 能力检测" },
  "canvas.js": { godot: "canvas.js", status: "已覆盖", priority: "P0", capability: "Canvas/WebGL 宿主辅助", evidence: "canvas viewport/context 回归，禁止业务重绘" },

  "module-helper.js": { godot: "Godot runtime dispatcher 待矩阵化", status: "Godot 替代实现", priority: "P0", capability: "Runtime 消息桥", evidence: "Godot PAPI dispatcher 与 TS Behaviour 回归" },
  "texture.js": { godot: "Godot texture/resource 替代路径", status: "Godot 替代实现", priority: "P2", capability: "纹理", evidence: "资源/纹理上传替代设计与测试" },
  "audio/unity-audio.js": { godot: "Godot audio bridge 替代路径", status: "Godot 替代实现", priority: "P2", capability: "Unity 音频替代", evidence: "Godot 音频生命周期和中断事件回归" },
  "fix.js": { godot: "Godot Web runtime patch 集中到 adapter/template", status: "Godot 替代实现", priority: "P1", capability: "Runtime 修补", evidence: "Godot Web template gate" },
  "conf.js": { godot: "Godot package/runtime config", status: "Godot 替代实现", priority: "P1", capability: "配置", evidence: "manifest 与 release report" },

  "ad.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "广告", evidence: "ad module capability/unsupported/success mock" },
  "open-data.js": { godot: "未实现", status: "必须实现", priority: "P1", capability: "开放数据", evidence: "open-data module 与包结构回归" },
  "game-club.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "游戏圈", evidence: "game-club capability/unsupported/success mock" },
  "cloud.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "云能力", evidence: "cloud module capability/unsupported/success mock" },
  "chat.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "聊天/VoIP", evidence: "chat capability/unsupported/success mock" },
  "bluetooth/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "蓝牙", evidence: "bluetooth module capability/unsupported/success mock" },
  "TCPSocket/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "TCP/UDP", evidence: "socket module capability/unsupported/success mock" },
  "UDPSocket/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "TCP/UDP", evidence: "socket module capability/unsupported/success mock" },
  "gyroscope/index.js": { godot: "未实现", status: "微信平台通用但后置", priority: "P3", capability: "陀螺仪/设备传感", evidence: "sensor module capability/unsupported/success mock" },
  "mobileKeyboard/index.js": { godot: "未实现", status: "必须实现", priority: "P1", capability: "键盘输入", evidence: "keyboard show/hide/update/event 回归" },
  "game-recorder.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "游戏录屏", evidence: "game-recorder object lifecycle 回归" },
  "font/index.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "字体", evidence: "font load/text metrics 回归" },
  "video/index.js": { godot: "未实现", status: "必须实现", priority: "P2", capability: "视频解码", evidence: "video decoder object lifecycle 回归" },
  "upload-file.js": { godot: "network.js 待对象化", status: "必须实现", priority: "P1", capability: "任务对象", evidence: "upload task id/abort/progress 回归" },
  "file-info.js": { godot: "resource/cache 待补 file-info", status: "必须实现", priority: "P1", capability: "资源元信息", evidence: "file-info/hash/size/cacheKey 回归" },
  "resType.js": { godot: "resource.js 待补资源类型", status: "必须实现", priority: "P1", capability: "资源类型", evidence: "包内/远程/user/cache 路径矩阵" },
  "resTypeOther.js": { godot: "resource.js 待补资源类型", status: "必须实现", priority: "P1", capability: "资源类型", evidence: "包内/远程/user/cache 路径矩阵" },
  "canvas-context.js": { godot: "canvas.js 待补 2D/WebGL context 管理", status: "必须实现", priority: "P1", capability: "Canvas context", evidence: "context object lifecycle 回归" },
  "logger.js": { godot: "logger.js 待补 LogManager/ReatimeLogManager", status: "必须实现", priority: "P1", capability: "日志管理", evidence: "log manager object lifecycle 回归" },
};
```

- [ ] **Step 3: 增加默认分类和生成函数**

Append:

```js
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
    return { godot: "audio/index.js 待补细分能力", status: "必须实现", priority: "P2", capability: "音频工程化", evidence: "audio store/event/interruption 回归" };
  }
  if (file.startsWith("font/")) {
    return { godot: "未实现", status: "必须实现", priority: "P2", capability: "字体", evidence: "font module 回归" };
  }
  if (file === "utils.js" || file === "util.js" || file === "response.js") {
    return { godot: "shared sdk utilities 待抽出", status: "必须实现", priority: "P1", capability: "通用工具/响应格式", evidence: "统一响应、错误归一化、事件对象回归" };
  }
  return {
    godot: "未实现",
    status: "必须实现",
    priority: "P2",
    capability: "未分类 Puerts 平台能力",
    evidence: "必须在后续计划中细分，不允许遗漏",
  };
}
```

- [ ] **Step 4: 增加 `WX_*` API 分组统计**

Append:

```js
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
    if (/Storage|File|Download|Upload|Task/.test(method)) groups["文件/存储/任务对象"].push(method);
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
```

- [ ] **Step 5: 增加 Markdown 渲染**

Append:

```js
function renderMarkdown(model) {
  const lines = [
    "# Puerts 商业级差距矩阵",
    "",
    "> 本文档由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改脚本中的显式分类表。",
    "",
    "## 商业级结论",
    "",
    "当前状态：未达到 Puerts 商业级。",
    "",
    "未达到矩阵门禁前，不允许声明完整商业级。当前只能按阶段描述：差距矩阵、商业核心 API、媒体与资源工程化、扩展平台能力、商业验收矩阵。",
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
    "",
    "## Puerts `WX_*` 能力分组",
    "",
  ];

  for (const [groupName, methods] of Object.entries(model.sdkMethodGroups)) {
    lines.push(`### ${groupName}`, "");
    lines.push(`- 数量：${methods.length}`);
    lines.push(`- 示例：${methods.slice(0, 12).map(method => `\`${method}\``).join("、") || "无"}`);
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
    "- 系统信息与生命周期：必须进入阶段 B，覆盖 show/hide、resize、memory warning、launch/enter options、system/window/device info。",
    "- 任务对象：必须进入阶段 B，覆盖 request/download/upload 的 id、abort、progress、headers、事件注销。",
    "- 键盘输入：必须进入阶段 B，覆盖 show/hide/update、input/confirm/complete/height change。",
    "- 开放数据：必须进入阶段 B，不能只停留在 share/user/auth。",
    "- 广告、云能力、蓝牙、TCP/UDP：进入阶段 D，不能从商业长期目标消失。",
    "- 字体、纹理、游戏录屏、视频解码：进入阶段 C，按 Godot 替代路径补齐。",
    "",
    "## 后续实施顺序",
    "",
    "1. 阶段 B：商业核心 API 补齐。",
    "2. 阶段 C：媒体与资源工程化。",
    "3. 阶段 D：扩展平台能力与跨平台抽象准备。",
    "4. 阶段 E：商业验收矩阵。",
    "",
    "## 商业边界",
    "",
    "- 微信侧不写游戏业务逻辑。",
    "- 不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或 validation fallback 当商业成果。",
    "- 不复制 Unity 专属 runtime 假设；Unity 专属能力必须标成不实现或 Godot 替代实现。",
    "- 每次声称阶段通过前，必须先跑本矩阵门禁和对应阶段测试。",
    "",
  );

  return `${lines.join("\n")}\n`;
}

function escapeCell(value) {
  return String(value).replace(/\|/g, "\\|");
}
```

- [ ] **Step 6: 增加通用文件工具和入口**

Append:

```js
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
```

- [ ] **Step 7: 运行测试确认仍失败但错误变为缺少矩阵文档**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: FAIL with `Missing generated gap matrix.`

- [ ] **Step 8: 运行生成器**

Run:

```powershell
node tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs
```

Expected: creates `docs/project/puerts-commercial-gap-matrix.md`.

- [ ] **Step 9: 运行测试确认通过**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: PASS with `Puerts commercial gap matrix regression passed.`

- [ ] **Step 10: 提交 Task 2**

```powershell
git add tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs docs/project/puerts-commercial-gap-matrix.md
git commit -m "docs: generate puerts commercial gap matrix"
```

---

### Task 3: 把差距矩阵纳入项目文档门禁

**Files:**
- Modify: `docs/project/module-map.md`
- Modify: `docs/project/wechat-js-bridge-plan.md`
- Modify: `tests/puerts-commercial-gap-matrix-regression.cjs`

- [ ] **Step 1: 扩展测试，要求项目文档引用矩阵**

Append to `tests/puerts-commercial-gap-matrix-regression.cjs` before final `console.log`:

```js
const moduleMap = fs.readFileSync(path.join(root, "docs", "project", "module-map.md"), "utf8");
assert.match(moduleMap, /puerts-commercial-gap-matrix\.md/);
assert.match(moduleMap, /Puerts 商业级差距矩阵/);

const bridgePlan = fs.readFileSync(path.join(root, "docs", "project", "wechat-js-bridge-plan.md"), "utf8");
assert.match(bridgePlan, /Puerts 商业级差距矩阵/);
assert.match(bridgePlan, /未达到矩阵门禁前/);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: FAIL because project docs do not reference the matrix yet.

- [ ] **Step 3: 更新 `docs/project/module-map.md`**

Add a concise Chinese entry near project documentation or SDK sections:

```md
- `docs/project/puerts-commercial-gap-matrix.md`：Puerts 商业级差距矩阵，由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成；后续微信商业 SDK 补齐必须先对照该矩阵，不允许把首批 `godot-sdk/` 误称为完整商业级。
- `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`：读取 Puerts `unity-sdk/` 与当前 `godot-sdk/`，生成中文差距矩阵和阶段门禁。
```

- [ ] **Step 4: 更新 `docs/project/wechat-js-bridge-plan.md`**

Add a dated note near the commercial SDK section:

```md
> 2026-05-29 Puerts 商业级差距矩阵记录：后续微信商业 SDK 不再以“首批模块可用”作为完成口径，必须先对照 `docs/project/puerts-commercial-gap-matrix.md`。未达到矩阵门禁前，只能描述阶段进度，不允许声明完整商业级。
```

- [ ] **Step 5: 运行测试确认通过**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: PASS.

- [ ] **Step 6: 提交 Task 3**

```powershell
git add docs/project/module-map.md docs/project/wechat-js-bridge-plan.md tests/puerts-commercial-gap-matrix-regression.cjs
git commit -m "docs: gate wechat sdk work on puerts gap matrix"
```

---

### Task 4: 总回归与提交状态检查

**Files:**
- Modify only if previous tests reveal issues.

- [ ] **Step 1: 运行差距矩阵专项回归**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: PASS.

- [ ] **Step 2: 运行现有 SDK 专项回归**

Run:

```powershell
npm run test:godot-wechat-sdk
```

Expected: PASS.

- [ ] **Step 3: 运行微信商业 release 回归**

Run:

```powershell
npm run test:wechat-commercial-release
```

Expected: PASS.

- [ ] **Step 4: 检查文档禁止误导表述**

Run:

```powershell
rg -n "当前状态：已达到 Puerts 商业级|完整商业级完成|最终验收通过" docs/project docs/superpowers
```

Expected: no output, except if the phrase appears inside an explicit “禁止这样说”的说明；若有误导表述，必须修改。

- [ ] **Step 5: 检查格式和工作区**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` no output; branch clean or only intended files before final commit.

- [ ] **Step 6: 若有未提交修复，提交**

```powershell
git add <intended-files>
git commit -m "fix: align puerts gap matrix gate"
```

Only run if Task 4 found and fixed issues.

---

## 自检清单

- [ ] 计划只覆盖阶段 A：差距矩阵与门禁文档，不实现新 SDK API。
- [ ] 每个任务都有测试、失败预期、实现步骤、通过预期和提交步骤。
- [ ] 计划将 `unity-sdk/` 真实文件、当前 `godot-sdk/`、`WX_*` API 分组纳入矩阵。
- [ ] 计划明确当前未达到 Puerts 商业级。
- [ ] 计划不允许 marker、DirectVisual、canvas 业务重绘或 validation fallback 成为商业成果。
- [ ] 所有新增文档为中文。
- [ ] 后续执行必须继续使用 Superpowers review gate。
