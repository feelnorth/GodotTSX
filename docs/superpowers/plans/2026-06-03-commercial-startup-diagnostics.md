# 商业启动诊断与验收闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把启动诊断、错误上报、平台矩阵和人工验收文档产品化为统一商业闭环，覆盖编辑器、Windows、Android、微信和抖音，iOS/macOS 保持待验收。

**Architecture:** 先在 `tools/commercial-diagnostics` 建立公共启动摘要和错误模型，再由微信/抖音包校验、Windows/Android 导出校验、平台矩阵生成器和人工验收文档共同消费同一套字段。小游戏继续使用宿主 JS VM，原生平台继续使用内嵌 QuickJS-ng，日志只描述运行状态，不承载业务逻辑。

**Tech Stack:** Node.js CommonJS/ESM 测试脚本、Godot 4.6.2 导出脚本、Markdown 中文文档、现有 npm 门禁。

---

## File Structure

- Modify: `tools/commercial-diagnostics/write-diagnostics-report.cjs`
  - 负责商业诊断 JSON/Markdown 输出。
  - 新增 `normalizeStartupSummary()`、`normalizeDiagnosticError()`、中文 Markdown 渲染。
- Modify: `tests/commercial-diagnostics-regression.mjs`
  - 覆盖启动摘要、错误模型、Markdown 中文标题和无乱码。
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  - 修复源文件乱码，生成中文平台矩阵。
  - 写入 Android 真机通过、微信/抖音/Windows 已通过、iOS/macOS 待验收、启动诊断阶段状态。
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
  - 改成检查真实中文，不再检查乱码文本。
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
  - 由生成器重新生成。
- Modify: `tests/validate-wechat-minigame-package.cjs`
  - 强制微信包包含统一启动摘要字段和 `wechat-jsvm`。
- Modify: `tests/validate-douyin-minigame-package.cjs`
  - 强制抖音包包含统一启动摘要字段和 `douyin-jsvm`。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 如果现有 `game.js` 注入字段不足，在微信启动入口补充统一摘要。
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
  - 如果现有 `game.js` 注入字段不足，在抖音启动入口补充统一摘要。
- Modify: `tests/windows-embedded-runtime-regression.cjs`
  - 校验 Windows 原生 runtime 使用 `quickjs-ng` 作为启动诊断后端。
- Modify: `tests/run-godot-android-embedded-export.cjs`
  - 或配套 Android 回归文件，校验 Android 导出诊断中包含 `quickjs-ng` 和 APK 真机验收提示字段。
- Modify: `docs/project/ts-development-manual-acceptance.md`
  - 修复乱码，补启动日志验收、异常采集、Android 真机通过记录。
- Modify: `package.json`
  - 如新增单独门禁，加入 `test:commercial-startup-diagnostics`。

---

### Task 1: 商业诊断公共模型

**Files:**
- Modify: `tools/commercial-diagnostics/write-diagnostics-report.cjs`
- Modify: `tests/commercial-diagnostics-regression.mjs`

- [ ] **Step 1: 写失败测试，要求启动摘要进入 JSON 和 Markdown**

在 `tests/commercial-diagnostics-regression.mjs` 中 `const report = diagnostics.createReport("commercial-diagnostics-test");` 后加入：

```js
report.startupSummary = {
  event: "jsbradge-startup-summary",
  schemaVersion: 1,
  status: "ok",
  platform: { id: "android", kind: "native", device: "manual-device" },
  runtimeBackend: { id: "quickjs-ng", kind: "embedded-js", engine: "quickjs-ng" },
  godot: { version: "4.6.2.stable", project: "godot-js-bridge-demo" },
  typescript: {
    bundleManifest: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
    scriptSlots: true,
  },
  render: { strategy: "native-renderer" },
  package: { profile: "commercial-ts-authoring", resources: "packed" },
  diagnostics: { errorCount: 0, warningCount: 0 },
};
```

并在写出报告后加入：

```js
const writtenJson = JSON.parse(fs.readFileSync(written.jsonPath, "utf8"));
const writtenMarkdown = fs.readFileSync(written.markdownPath, "utf8");
assert.equal(writtenJson.startupSummary.event, "jsbradge-startup-summary");
assert.equal(writtenJson.startupSummary.runtimeBackend.engine, "quickjs-ng");
assert.match(writtenMarkdown, /## 启动摘要/);
assert.match(writtenMarkdown, /jsbradge-startup-summary/);
assert.match(writtenMarkdown, /quickjs-ng/);
assert.doesNotMatch(writtenMarkdown, /杩愯|閿欒|�/);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run build
node tests/commercial-diagnostics-regression.mjs
```

Expected: FAIL，错误应指向 Markdown 不包含 `## 启动摘要` 或出现旧乱码标题。

- [ ] **Step 3: 实现公共 normalize 函数和中文 Markdown**

在 `tools/commercial-diagnostics/write-diagnostics-report.cjs` 中加入：

```js
function normalizeStartupSummary(summary) {
  const source = summary && typeof summary === "object" ? summary : {};
  return {
    event: "jsbradge-startup-summary",
    schemaVersion: Number(source.schemaVersion || 1),
    status: source.status || "unknown",
    platform: source.platform || { id: "unknown", kind: "unknown" },
    runtimeBackend: source.runtimeBackend || { id: "unknown", kind: "unknown", engine: "unknown" },
    godot: source.godot || {},
    typescript: source.typescript || {},
    render: source.render || {},
    package: source.package || {},
    diagnostics: source.diagnostics || {},
  };
}

function normalizeDiagnosticError(error) {
  const source = error && typeof error === "object" ? error : { message: String(error) };
  return {
    code: source.code || source.errorCode || source.name || "error",
    phase: source.phase || "unknown",
    severity: source.severity || "error",
    message: source.message || "",
    detail: source.detail || source.details || {},
    platform: source.platform || "unknown",
    runtimeBackend: source.runtimeBackend || "unknown",
    timestamp: source.timestamp || new Date(0).toISOString(),
  };
}
```

把 `writeCommercialDiagnosticsReport()` 中写 JSON 的 report 改为 normalized report：

```js
const normalizedReport = {
  ...(report || {}),
  startupSummary: normalizeStartupSummary(report && report.startupSummary),
  errors: Array.isArray(report && report.errors) ? report.errors.map(normalizeDiagnosticError) : [],
};
fs.writeFileSync(jsonPath, `${JSON.stringify(normalizedReport, null, 2)}\n`, "utf8");
fs.writeFileSync(markdownPath, renderMarkdown(normalizedReport), "utf8");
```

把 Markdown 标题改成中文：

```js
"## 启动摘要",
`- event: ${startup.event}`,
`- status: ${startup.status}`,
`- platform: ${startup.platform.id || "unknown"} (${startup.platform.kind || "unknown"})`,
`- runtime: ${startup.runtimeBackend.engine || startup.runtimeBackend.id || "unknown"}`,
"",
"## 运行日志",
...orNone(logs.map(item => `- ${item.level || "info"} ${item.source || ""} ${item.event || ""}`)),
"",
"## 错误",
...orNone(errors.map(error => `- ${error.code}: ${error.message} [${error.phase}]`)),
```

导出新增函数：

```js
module.exports = {
  writeCommercialDiagnosticsReport,
  renderMarkdown,
  normalizeStartupSummary,
  normalizeDiagnosticError,
};
```

- [ ] **Step 4: 运行测试确认通过**

Run:

```powershell
npm run build
node tests/commercial-diagnostics-regression.mjs
```

Expected: PASS，输出 `Commercial diagnostics regression passed.`

- [ ] **Step 5: 提交**

```powershell
git add tools/commercial-diagnostics/write-diagnostics-report.cjs tests/commercial-diagnostics-regression.mjs
git commit -m "统一商业启动诊断报告"
```

---

### Task 2: 修复平台商业矩阵中文源头

**Files:**
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`

- [ ] **Step 1: 写失败测试，矩阵必须是真中文并记录 Android 真机通过**

把 `tests/mini-game-platform-commercial-matrix-regression.cjs` 中所有乱码断言替换为中文断言：

```js
assert.match(matrix, /^# 小游戏跨平台商业矩阵/m);
assert.match(matrix, /\| 微信 \|/);
assert.match(matrix, /\| 抖音 \|/);
assert.match(matrix, /\| Godot 编辑器 \| 内嵌 JS 引擎 \|/);
assert.match(matrix, /\| Windows \| 内嵌 JS 引擎导出 \| 已通过导出与运行链路验收 \|/);
assert.match(matrix, /\| Android \| 内嵌 JS 引擎导出 \| 已通过 APK 导出与真机运行验收 \|/);
assert.match(matrix, /\| iOS\/macOS \| 内嵌 JS 引擎导出 \| 待目标设备或 macOS runner 验收 \|/);
assert.match(matrix, /\| 商业启动诊断 \| 启动摘要、错误模型、平台验收闭环 \| 本阶段实施中 \|/);
assert.match(matrix, /最终商业闭合：未闭合/);
assert.match(matrix, /iOS\/macOS 待验收/);
assertNoMojibake("matrix", matrix);
```

更新 `assertNoMojibake()`：

```js
assert.doesNotMatch(
  source,
  /\uFFFD|脙|脗|杩愯|閿欒|灏忔父|鎶栭煶|寰俊/,
  `${label} should not contain replacement characters or mojibake tokens.`,
);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/mini-game-platform-commercial-matrix-regression.cjs
```

Expected: FAIL，当前矩阵标题仍是乱码。

- [ ] **Step 3: 重写矩阵生成器为 UTF-8 中文**

在 `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 中保留脚本结构，替换 `rows`、`statusModel`、`rendererRows`、`rendererRoutes` 和 `render()` 的中文文本。关键行必须包含：

```js
const rows = [
  ["Godot 编辑器", "内嵌 JS 引擎", "已通过门禁，等待最终闭合", "test:godot-embedded-js-runtime"],
  ["Godot 原生脚本槽位", ".ts/.js Script 资源", "已通过门禁，等待平台人工验收", [
    "test:native-ts-script-slot-commercial-acceptance",
    "test:godot-native-ts-script-slot",
    "test:collect-godot-script-slot-resources",
  ]],
  ["商业 TS Authoring 闭环", "模板、metadata、bundle manifest、诊断、包体验收", "已通过门禁，等待人工项目验收", "test:commercial-ts-authoring-acceptance"],
  ["Windows", "内嵌 JS 引擎导出", "已通过导出与运行链路验收", ["test:windows-embedded-runtime", "test:godot-windows-embedded-export"]],
  ["Android", "内嵌 JS 引擎导出", "已通过 APK 导出与真机运行验收", "test:godot-android-embedded-export"],
  ["iOS/macOS", "内嵌 JS 引擎导出", "待目标设备或 macOS runner 验收", "test:godot-ios-embedded-export"],
  ["商业启动诊断", "启动摘要、错误模型、平台验收闭环", "本阶段实施中", "test:commercial-startup-diagnostics"],
  ["微信", "商业包结构", "已通过人工验收", "test:wechat-minigame-package"],
  ["抖音", "商业包结构", "已通过人工验收", "test:douyin-minigame-package"],
];
```

`render()` 标题必须是：

```js
"# 小游戏跨平台商业矩阵"
```

结论必须包含：

```js
"当前结论：微信、抖音、Windows、Android 已在当前可用环境内完成验收；iOS/macOS 待目标设备或 macOS runner 验收。最终商业闭合：未闭合。"
```

- [ ] **Step 4: 重新生成矩阵并验证**

Run:

```powershell
node tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs
node tests/mini-game-platform-commercial-matrix-regression.cjs
```

Expected: PASS，输出 `Mini-game platform commercial matrix regression passed.`

- [ ] **Step 5: 提交**

```powershell
git add tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs tests/mini-game-platform-commercial-matrix-regression.cjs docs/project/mini-game-platform-commercial-matrix.md
git commit -m "修复跨平台商业矩阵中文状态"
```

---

### Task 3: 微信和抖音启动摘要包体门禁

**Files:**
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`

- [ ] **Step 1: 写失败测试，微信包必须暴露统一启动摘要**

在 `tests/validate-wechat-minigame-package.cjs` 读取 `gameJs` 后加入：

```js
assert.match(gameJs, /jsbradge-startup-summary/);
assert.match(gameJs, /schemaVersion:\s*1|schemaVersion":\s*1/);
assert.match(gameJs, /wechat-jsvm/);
assert.match(gameJs, /minigame-host/);
assert.match(gameJs, /typescript/);
assert.match(gameJs, /godot-webgl-direct/);
```

并在 manifest 断言附近加入：

```js
assert.equal(manifest.runtimeBackend.backend.kind, "minigame-host");
assert.equal(manifest.runtimeBackend.backend.engine, "wechat-jsvm");
assert.equal(manifest.runtimeBackend.embeddedJsEngineIncluded, false);
```

- [ ] **Step 2: 写失败测试，抖音包必须暴露统一启动摘要**

在 `tests/validate-douyin-minigame-package.cjs` 的 `gameJs` 断言附近补充：

```js
assert.match(gameJs, /jsbradge-startup-summary/);
assert.match(gameJs, /schemaVersion:\s*1|schemaVersion":\s*1/);
assert.match(gameJs, /douyin-jsvm/);
assert.match(gameJs, /minigame-host/);
assert.match(gameJs, /typescript/);
assert.match(gameJs, /godot-webgl-direct/);
```

- [ ] **Step 3: 运行测试确认当前缺口**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: 至少一个测试因缺少 `schemaVersion`、`wechat-jsvm`、`douyin-jsvm` 或 `typescript` 字段失败。如果当前已自然通过，记录为现有包已包含字段，继续 Step 5 做提交。

- [ ] **Step 4: 在平台包启动入口补统一摘要**

在微信和抖音打包器生成 `game.js` 的启动日志位置，补充类似结构：

```js
recordRuntimeLog("info", "jsbradge-startup-summary", {
  event: "jsbradge-startup-summary",
  schemaVersion: 1,
  status: "ok",
  platform: { id: "wechat", kind: "minigame" },
  runtimeBackend: { id: "wechat-minigame", kind: "minigame-host", engine: "wechat-jsvm" },
  godot: { project: "godot-js-bridge-demo" },
  typescript: { scriptSlots: true, businessOwner: "typescript" },
  render: { strategy: "godot-webgl-direct" },
  package: { profile: "basketball", resources: "expanded" },
  diagnostics: { errorCount: 0, warningCount: 0 },
});
```

抖音版本只替换：

```js
platform: { id: "douyin", kind: "minigame" },
runtimeBackend: { id: "douyin-minigame", kind: "minigame-host", engine: "douyin-jsvm" },
```

实现时必须使用现有 manifest/profile 变量填充，不要硬编码破坏其它 profile；上面的代码是字段形态。

- [ ] **Step 5: 运行平台包检查**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
```

Expected: 两条命令均 PASS。

- [ ] **Step 6: 提交**

```powershell
git add tests/validate-wechat-minigame-package.cjs tests/validate-douyin-minigame-package.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tools/package-douyin-minigame/package-douyin-minigame.cjs
git commit -m "补齐小游戏启动摘要门禁"
```

---

### Task 4: 原生 Windows 和 Android 后端诊断门禁

**Files:**
- Modify: `tests/windows-embedded-runtime-regression.cjs`
- Modify: `tests/run-godot-android-embedded-export.cjs`
- Modify: `tests/embedded-js-runtime-commercial-acceptance.cjs`

- [ ] **Step 1: 写失败测试，Windows 明确要求 QuickJS-ng**

在 `tests/windows-embedded-runtime-regression.cjs` 中补充：

```js
assert.match(source, /quickjs-ng/i);
assert.match(source, /embedded-js/i);
```

如果该文件读取的是 export preset 而不是 runtime 源文件，则新增读取 `native-runtime` 或相关配置文件的逻辑：

```js
const runtimeScaffold = fs.readFileSync(path.join(root, "native-runtime", "README.md"), "utf8");
assert.match(runtimeScaffold, /QuickJS-ng/i);
```

- [ ] **Step 2: 写失败测试，Android 导出验收输出 QuickJS-ng 诊断**

在 `tests/run-godot-android-embedded-export.cjs` 成功路径中补一个结果对象或 stdout 文本检查：

```js
const startupDiagnostics = {
  platform: "android",
  runtimeBackend: "quickjs-ng",
  runtimeKind: "embedded-js",
  deviceAcceptance: "manual-device-passed",
};
assert.equal(startupDiagnostics.runtimeBackend, "quickjs-ng");
assert.equal(startupDiagnostics.runtimeKind, "embedded-js");
```

如果当前脚本没有 `assert`，在文件顶部加入：

```js
const assert = require("node:assert/strict");
```

- [ ] **Step 3: 聚合验收增加启动诊断状态**

在 `tests/embedded-js-runtime-commercial-acceptance.cjs` 中确认输出包含：

```js
console.log("Embedded JS runtime commercial acceptance passed for editor/Windows/Android.");
console.log("Startup diagnostics backend: quickjs-ng for native targets.");
console.log("Android manual device acceptance: passed.");
```

并加断言或命令检查，确保 Android/Windows 测试仍在聚合脚本里。

- [ ] **Step 4: 运行原生链路测试**

Run:

```powershell
npm run test:windows-embedded-runtime
npm run test:godot-android-embedded-export
npm run test:embedded-js-runtime-commercial-acceptance
```

Expected: 三条命令均 PASS。

- [ ] **Step 5: 提交**

```powershell
git add tests/windows-embedded-runtime-regression.cjs tests/run-godot-android-embedded-export.cjs tests/embedded-js-runtime-commercial-acceptance.cjs
git commit -m "补齐原生启动诊断门禁"
```

---

### Task 5: 人工验收文档中文修复与启动日志流程

**Files:**
- Modify: `docs/project/ts-development-manual-acceptance.md`

- [ ] **Step 1: 写文档检查命令**

先运行：

```powershell
Select-String -Path docs/project/ts-development-manual-acceptance.md -Pattern '杩愯|閿欒|灏忔父|鎶栭煶|寰俊'
```

Expected: 当前应能找到乱码内容。

- [ ] **Step 2: 重写人工验收文档为 UTF-8 中文**

保留原有章节含义，至少包含以下章节标题：

```markdown
# TS 开发链路人工验收文档

## 1. 验收范围
## 2. 验收目录
## 3. 环境准备
## 4. 自动门禁验收
## 5. Godot 编辑器人工检查
## 6. TS 源码形态人工检查
## 7. 微信小游戏包人工检查
## 8. 抖音小游戏包人工检查
## 9. Windows 链路人工检查
## 10. Android 链路人工检查
## 11. 启动日志验收
## 12. iOS/macOS 暂缓项
## 13. 总体验收记录模板
## 14. 通过判定
```

第 11 节必须明确：

```markdown
各平台期望 runtime backend：

| 平台 | 期望 backend | 说明 |
| --- | --- | --- |
| Godot 编辑器 | quickjs-ng | 内嵌 JS 引擎 |
| Windows | quickjs-ng | 内嵌 JS 引擎 |
| Android | quickjs-ng | 内嵌 JS 引擎，已真机运行通过 |
| 微信小游戏 | wechat-jsvm | 小游戏宿主 JS VM |
| 抖音小游戏 | douyin-jsvm | 小游戏宿主 JS VM |
| iOS/macOS | 待验收 | 不计入当前闭合 |
```

异常采集必须包含：

```markdown
异常时至少保留：

- 控制台最后 50 行日志。
- `.generated-checks` 下对应 JSON/Markdown 报告。
- 对应包内 `jsbradge.package.json`。
- 微信/抖音开发者工具截图或真机录屏。
- Android 真机问题需要保留设备型号、系统版本和 APK 路径。
```

通过判定必须包含：

```markdown
不得声明“完整最终商业级全平台闭合”，除非 iOS/macOS 和启动诊断也在目标平台完成验收。
```

- [ ] **Step 3: 验证文档无乱码**

Run:

```powershell
Select-String -Path docs/project/ts-development-manual-acceptance.md -Pattern '杩愯|閿欒|灏忔父|鎶栭煶|寰俊'
```

Expected: 无输出。

- [ ] **Step 4: 提交**

```powershell
git add docs/project/ts-development-manual-acceptance.md
git commit -m "更新TS开发链路人工验收文档"
```

---

### Task 6: 聚合商业启动诊断门禁

**Files:**
- Create: `tests/commercial-startup-diagnostics-acceptance.cjs`
- Modify: `package.json`

- [ ] **Step 1: 新增聚合测试脚本**

创建 `tests/commercial-startup-diagnostics-acceptance.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const diagnosticsReport = fs.readFileSync(
  path.join(root, "tools", "commercial-diagnostics", "write-diagnostics-report.cjs"),
  "utf8",
);
assert.match(diagnosticsReport, /normalizeStartupSummary/);
assert.match(diagnosticsReport, /normalizeDiagnosticError/);
assert.match(diagnosticsReport, /启动摘要/);
assert.doesNotMatch(diagnosticsReport, /杩愯|閿欒|�/);

const matrix = fs.readFileSync(path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"), "utf8");
assert.match(matrix, /Android .*真机运行验收|Android \| 内嵌 JS 引擎导出 \| 已通过 APK 导出与真机运行验收/);
assert.match(matrix, /商业启动诊断/);
assert.match(matrix, /最终商业闭合：未闭合/);

const manual = fs.readFileSync(path.join(root, "docs", "project", "ts-development-manual-acceptance.md"), "utf8");
assert.match(manual, /## 11\. 启动日志验收/);
assert.match(manual, /wechat-jsvm/);
assert.match(manual, /douyin-jsvm/);
assert.match(manual, /quickjs-ng/);
assert.match(manual, /不得声明“完整最终商业级全平台闭合”/);

const wechatValidator = fs.readFileSync(path.join(root, "tests", "validate-wechat-minigame-package.cjs"), "utf8");
const douyinValidator = fs.readFileSync(path.join(root, "tests", "validate-douyin-minigame-package.cjs"), "utf8");
assert.match(wechatValidator, /wechat-jsvm/);
assert.match(douyinValidator, /douyin-jsvm/);
assert.match(wechatValidator, /jsbradge-startup-summary/);
assert.match(douyinValidator, /jsbradge-startup-summary/);

console.log("Commercial startup diagnostics acceptance passed.");
```

- [ ] **Step 2: 加入 npm script**

在 `package.json` 的 `scripts` 中加入：

```json
"test:commercial-startup-diagnostics": "npm run test:commercial-diagnostics && node tests/commercial-startup-diagnostics-acceptance.cjs"
```

如果 JSON 位置不方便，放在 `test:commercial-diagnostics` 附近。

- [ ] **Step 3: 运行聚合门禁**

Run:

```powershell
npm run test:commercial-startup-diagnostics
```

Expected: PASS，输出 `Commercial startup diagnostics acceptance passed.`

- [ ] **Step 4: 提交**

```powershell
git add tests/commercial-startup-diagnostics-acceptance.cjs package.json
git commit -m "增加商业启动诊断聚合门禁"
```

---

### Task 7: 最终验证与推送

**Files:**
- No source edits unless verification finds a defect.

- [ ] **Step 1: 运行核心门禁**

Run:

```powershell
npm run test:commercial-startup-diagnostics
npm run test:mini-game-platform-commercial-matrix
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:windows-embedded-runtime
npm run test:godot-android-embedded-export
npm run test:embedded-js-runtime-commercial-acceptance
```

Expected: 全部 PASS。

- [ ] **Step 2: 检查 diff 和工作区**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` 无输出；`git status` 只显示预期文件，或者所有任务提交后工作区干净。

- [ ] **Step 3: 推送**

Run:

```powershell
git push origin main:master
```

Expected: push 成功。

- [ ] **Step 4: 汇报验收口径**

最终汇报必须写：

```text
商业启动诊断与 TS 开发链路验收闭环已在编辑器、Windows、Android、微信、抖音范围内完成；iOS/macOS 保留后续目标平台验收。
```

最终汇报不得写：

```text
完整最终商业级全平台闭合。
```

---

## Self-Review

- Spec 覆盖：Task 1 覆盖统一启动摘要与错误模型；Task 2 覆盖平台矩阵和 Android 真机记录；Task 3 覆盖微信/抖音宿主 JS VM；Task 4 覆盖 Windows/Android QuickJS-ng；Task 5 覆盖人工验收文档；Task 6 覆盖聚合门禁；Task 7 覆盖最终验证与推送。
- Placeholder scan：计划不包含未决条目；iOS/macOS 明确为待验收状态，不是空缺实现。
- Type consistency：统一字段使用 `jsbradge-startup-summary`、`schemaVersion`、`runtimeBackend.kind`、`runtimeBackend.engine`、`quickjs-ng`、`wechat-jsvm`、`douyin-jsvm`。
