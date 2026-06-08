# 商业 Renderer 与最终验收口径校准 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立商业 Renderer 与最终验收的统一门禁，确保微信/抖音平台 SDK 闭合、TS Authoring 闭合、Renderer 闭合、最终商业闭合不会再被混为一个结论。

**Architecture:** 以生成器和回归测试作为事实源：`puerts-commercial-gap` 只声明微信 SDK/API 矩阵闭合，`mini-game-platform-matrix` 增加 Renderer 状态模型与路线矩阵，`wechat-commercial-release` 在 Renderer 未闭合时拒绝最终商业发布报告。文档全部由工具或明确测试约束驱动，禁止 marker、DirectVisual、fallback 或小游戏侧业务重绘被写成商业结果。

**Tech Stack:** Node.js CommonJS 工具链、npm 回归脚本、Markdown 中文文档、Superpowers TDD/review workflow。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 Renderer 状态模型、微信/抖音 Renderer 路线矩阵、Puerts gap 口径校准、商业发布报告拒绝语义和最终验收禁语。

**验收边界：** 已通过 `npm run test:commercial-renderer-acceptance-calibration`、`npm run test:mini-game-platform-commercial-matrix` 和 `npm run test:cross-platform-commercial-acceptance`；本计划只闭合口径校准与门禁自动化，不声明 Godot Renderer 或整个 Puerts-like 商业方案最终完成。

---

## Scope Check

本计划只实现已提交 spec `docs/superpowers/specs/2026-06-01-commercial-renderer-acceptance-calibration-design.md` 中的“口径校准与门禁自动化”。本计划不实现 Godot shader 裁剪、不实现小游戏自研 renderer、不宣称 Puerts-like 最终商业级完成。

完成后允许声明：

- 微信平台 SDK/API 矩阵已闭合。
- 抖音平台 SDK/API 与包结构阶段门禁已闭合。
- 商业 TS Authoring 已闭合。
- Renderer 路线已有可审计状态和阻断原因。

完成后仍不允许声明：

- Godot Renderer 已在微信/抖音最终闭合。
- 整个 Puerts-like 跨平台商业方案最终完成。
- iOS/macOS runner 已完成。

## File Structure

- `tests/commercial-renderer-acceptance-calibration-regression.cjs`
  新增总回归测试，检查状态模型、Renderer 路线、文档禁语、商业发布报告拒绝语义和 npm 脚本挂载。
- `package.json`
  新增 `test:commercial-renderer-acceptance-calibration`，并把它纳入 `test:mini-game-platform-commercial-matrix` 或 `test:cross-platform-commercial-acceptance` 的可发现链路。
- `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
  修正微信 Puerts gap 结论：从“商业级矩阵门禁已闭合”改为“SDK/API 矩阵门禁已闭合”，并补充不等于 Renderer/最终商业闭合。
- `docs/project/puerts-commercial-gap-matrix.md`
  由生成器重建，不手写矩阵内容。
- `tests/puerts-commercial-gap-matrix-regression.cjs`
  更新断言，确保不会再把 SDK/API 闭合写成最终商业闭合。
- `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
  新增统一状态模型、微信/抖音 Renderer 状态行、Renderer 路线矩阵。
- `docs/project/mini-game-platform-commercial-matrix.md`
  由生成器重建。
- `tests/mini-game-platform-commercial-matrix-regression.cjs`
  更新断言，检查 Renderer 状态和最终闭合禁语。
- `tools/wechat-commercial-release/report-commercial-release.cjs`
  保持拒绝 validation/fallback 原则，并新增 Renderer 未闭合时的清晰错误；报告中的 Stage E 不再写成“最终商业验收”。
- `tests/wechat-commercial-release-regression.cjs`
  更新商业发布报告负向用例，要求错误信息区分“SDK/API 可闭合”和“Renderer 未闭合”。
- `docs/project/wechat-js-bridge-plan.md`
  清理过期状态描述，写明当前微信是 SDK/API 与 TS Authoring 闭合，Renderer 未闭合。
- `docs/project/puerts-style-implementation-plan.md`
  保留 TODO-P4-4 未完成，并补充本阶段产出 Renderer 决策矩阵和验收门禁。

## Task 1: 新增商业 Renderer 口径总回归

**Files:**

- Create: `tests/commercial-renderer-acceptance-calibration-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写失败测试**

Create `tests/commercial-renderer-acceptance-calibration-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const gapMatrix = read("docs/project/puerts-commercial-gap-matrix.md");
const platformMatrix = read("docs/project/mini-game-platform-commercial-matrix.md");
const wechatReleaseTool = read("tools/wechat-commercial-release/report-commercial-release.cjs");
const wechatPlan = read("docs/project/wechat-js-bridge-plan.md");
const puertsPlan = read("docs/project/puerts-style-implementation-plan.md");

assert.ok(
  packageJson.scripts["test:commercial-renderer-acceptance-calibration"],
  "package.json must expose the commercial renderer acceptance calibration gate.",
);

assert.match(gapMatrix, /微信平台 SDK\/API 矩阵门禁已闭合/);
assert.match(gapMatrix, /不等于 Godot Renderer 闭合/);
assert.doesNotMatch(gapMatrix, /微信平台 Puerts 商业级矩阵门禁已闭合/);

for (const token of [
  "platform-sdk-closed",
  "authoring-closed",
  "renderer-investigating",
  "renderer-blocked",
  "renderer-closed",
  "final-commercial-closed",
]) {
  assert.match(platformMatrix, new RegExp(escapeRegExp(token)), `Missing status token: ${token}`);
}

assert.match(platformMatrix, /godot-webgl-direct/);
assert.match(platformMatrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(platformMatrix, /godot-webgl-shader-trimmed/);
assert.match(platformMatrix, /minigame-renderer/);
assert.match(platformMatrix, /微信 \| Renderer/);
assert.match(platformMatrix, /抖音 \| Renderer/);
assert.match(platformMatrix, /最终商业闭合：未闭合/);
assert.doesNotMatch(platformMatrix, /微信 Puerts 商业矩阵闭合，抖音 Puerts-like 商业能力对齐阶段闭合/);

assert.match(wechatReleaseTool, /renderer-blocked|renderer-investigating/);
assert.match(wechatReleaseTool, /平台 SDK\/API/);
assert.match(wechatReleaseTool, /Renderer 未闭合/);
assert.match(wechatReleaseTool, /validation\/fallback/);
assert.match(wechatReleaseTool, /marker fallback|direct visual overlay|DirectVisual/);

assert.match(wechatPlan, /Renderer 未闭合/);
assert.match(wechatPlan, /SDK\/API/);
assert.doesNotMatch(wechatPlan, /最新 DevTools 仍有 Console 红错/);

assert.match(puertsPlan, /TODO-P4-4/);
assert.match(puertsPlan, /Renderer 决策矩阵/);
assert.match(puertsPlan, /最终商业闭合/);

for (const [label, source] of [
  ["gap matrix", gapMatrix],
  ["platform matrix", platformMatrix],
  ["wechat plan", wechatPlan],
  ["puerts plan", puertsPlan],
]) {
  assertNoForbiddenFinalClaim(label, source);
}

console.log("Commercial renderer acceptance calibration regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertNoForbiddenFinalClaim(label, source) {
  const forbidden = [
    /整个 Puerts-like 跨平台商业方案(?:已经|已)完成/,
    /最终商业级(?:已经|已)完成/,
    /可以最终验收/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(source, pattern, `${label} must not overclaim final commercial closure.`);
  }
}
```

Modify `package.json` scripts:

```json
"test:commercial-renderer-acceptance-calibration": "node tests/commercial-renderer-acceptance-calibration-regression.cjs"
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:commercial-renderer-acceptance-calibration
```

Expected: FAIL because the status model, Renderer route matrix and corrected wording do not exist yet.

- [x] **Step 3: Commit 测试骨架**

```powershell
git add package.json tests/commercial-renderer-acceptance-calibration-regression.cjs
git commit -m "test: add commercial renderer acceptance calibration gate"
```

## Task 2: 校准 Puerts gap 矩阵口径

**Files:**

- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
- Modify: `tests/puerts-commercial-gap-matrix-regression.cjs`
- Generate: `docs/project/puerts-commercial-gap-matrix.md`

- [x] **Step 1: 更新失败断言**

In `tests/puerts-commercial-gap-matrix-regression.cjs`, replace the old conclusion assertions with:

```js
assert.match(matrix, /当前状态：微信平台 SDK\/API 矩阵门禁已闭合/);
assert.match(matrix, /这不等于 Godot Renderer 闭合，也不等于最终商业闭合/);
assert.match(matrix, /Puerts 参考包 303 个 `WX_\*` 入口/);
assert.doesNotMatch(matrix, /当前状态：微信平台 Puerts 商业级矩阵门禁已闭合/);
assert.doesNotMatch(matrix, /微信平台 Puerts 商业级矩阵门禁已闭合/);
```

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: FAIL because generator still emits the old commercial wording.

- [x] **Step 2: 更新 gap 生成器文案**

In `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`, change `statusLine` and `gateLine`:

```js
const statusLine = matrixClosed
  ? "当前状态：微信平台 SDK/API 矩阵门禁已闭合。"
  : "当前状态：未达到微信平台 SDK/API 矩阵门禁。";
const gateLine = matrixClosed
  ? "矩阵门禁已经覆盖 Puerts 参考包 303 个 `WX_*` 入口和剩余微信平台模块；这只表示平台 SDK/API 能力闭合，不等于 Godot Renderer 闭合，也不等于最终商业闭合。"
  : "未达到 SDK/API 矩阵门禁前，不允许声明微信平台 SDK/API 闭合；即使 SDK/API 闭合，也必须等待 Renderer、包体、真机或 DevTools 证据闭合后才能声明最终商业闭合。";
```

Keep module rows unchanged.

- [x] **Step 3: 重新生成文档并验证**

Run:

```powershell
node tools\puerts-commercial-gap\generate-puerts-commercial-gap.cjs
npm run test:puerts-commercial-gap
npm run test:commercial-renderer-acceptance-calibration
```

Expected: `test:puerts-commercial-gap` PASS; calibration gate may still fail on platform matrix and release report.

- [x] **Step 4: Commit**

```powershell
git add tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs docs/project/puerts-commercial-gap-matrix.md tests/puerts-commercial-gap-matrix-regression.cjs
git commit -m "docs: clarify puerts sdk api closure scope"
```

## Task 3: 新增 Renderer 状态模型与路线矩阵

**Files:**

- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Generate: `docs/project/mini-game-platform-commercial-matrix.md`

- [x] **Step 1: 更新矩阵回归断言**

Append to `tests/mini-game-platform-commercial-matrix-regression.cjs` before `assertNoMojibake`:

```js
for (const token of [
  "platform-sdk-closed",
  "authoring-closed",
  "renderer-investigating",
  "renderer-blocked",
  "renderer-closed",
  "final-commercial-closed",
]) {
  assert.match(matrix, new RegExp(token));
}

assert.match(matrix, /\| 微信 \| Renderer \| renderer-blocked/);
assert.match(matrix, /\| 抖音 \| Renderer \| renderer-investigating/);
assert.match(matrix, /\| `godot-webgl-direct` \| renderer-blocked \|/);
assert.match(matrix, /\| `godot-webgl-shader-trimmed` \| renderer-investigating \|/);
assert.match(matrix, /\| `minigame-renderer` \| renderer-investigating \|/);
assert.match(matrix, /GL_MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(matrix, /最终商业闭合：未闭合/);
assert.doesNotMatch(matrix, /微信 Puerts 商业矩阵闭合/);
```

Run:

```powershell
npm run test:mini-game-platform-commercial-matrix
```

Expected: FAIL because the matrix does not include Renderer status rows yet.

- [x] **Step 2: 扩展 matrix generator**

In `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`, add:

```js
const statusModel = [
  ["platform-sdk-closed", "平台 API/SDK 能力矩阵闭合，例如微信 WX_* 入口和抖音平台契约。"],
  ["authoring-closed", "TS 脚本、bundle manifest、Godot headless、小程序包资源闭环通过。"],
  ["renderer-investigating", "Godot Renderer 路线仍在探针或裁剪阶段，不能作为最终商业发布。"],
  ["renderer-blocked", "某 Renderer 路线有明确阻断原因。"],
  ["renderer-closed", "Godot 游戏画面由 Godot 导出产物在目标小游戏环境中呈现，不依赖业务重绘、marker 或 fallback。"],
  ["final-commercial-closed", "平台 SDK、TS Authoring、Renderer、包体、报告、目标平台证据全部闭合。"],
];

const rendererRows = [
  ["微信", "Renderer", "renderer-blocked", "`godot-webgl-direct` 当前受微信 WebGL2 `GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)` 与 Godot Compatibility shader 限制阻断。"],
  ["抖音", "Renderer", "renderer-investigating", "沿用同一 Renderer 状态模型；平台 SDK/API 与包结构闭合不等于 Renderer 闭合。"],
];

const rendererRoutes = [
  ["`godot-webgl-direct`", "renderer-blocked", "直接使用 Godot Web/WASM WebGL 渲染路径。", "微信 WebGL2 uniform limit 与 Godot Compatibility shader 不兼容；只能保留为诊断探针。"],
  ["`godot-webgl-shader-trimmed`", "renderer-investigating", "通过 Godot engine build、导出模板或 shader 裁剪让 Godot WebGL 进入小游戏限制。", "需要可复现构建、DevTools 或真机非空截图、输入事件到 Godot 场景闭环日志、无红错。"],
  ["`minigame-renderer`", "renderer-investigating", "实现引擎级或渲染层适配，让 Godot 场景数据驱动画面输出。", "必须证明数据来自 Godot 场景或导出资源，禁止在小游戏侧重写篮球、角色、关卡等业务逻辑。"],
];
```

Then render three sections after the main platform table:

```js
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
```

Also replace the final status paragraph with wording that does not claim overall commercial completion.

- [x] **Step 3: 重新生成矩阵并验证**

Run:

```powershell
node tools\mini-game-platform-matrix\generate-mini-game-platform-matrix.cjs
npm run test:mini-game-platform-commercial-matrix
npm run test:commercial-renderer-acceptance-calibration
```

Expected: matrix test PASS or only fail on release report/doc sections.

- [x] **Step 4: Commit**

```powershell
git add tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs docs/project/mini-game-platform-commercial-matrix.md tests/mini-game-platform-commercial-matrix-regression.cjs
git commit -m "docs: add commercial renderer status matrix"
```

## Task 4: 校准微信商业发布报告门禁

**Files:**

- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`

- [x] **Step 1: 更新负向测试**

In `tests/wechat-commercial-release-regression.cjs`, add this fixture inside `assertRejectsFallbackCommercialReport()`:

```js
const rendererBlockedManifest = {
  ...manifest,
  releaseProfile: "commercial",
  renderStrategy: "godot-webgl-direct",
  commercialRendererStatus: "renderer-blocked",
  platformSdkStatus: "platform-sdk-closed",
  godot: {
    ...(manifest.godot || {}),
    renderStrategy: {
      ...((manifest.godot && manifest.godot.renderStrategy) || {}),
      mode: "godot-webgl-direct",
      commercialReadiness: "commercial",
      rendererStatus: "renderer-blocked",
      screenCanvasVisualFallback: false,
    },
  },
};
assertReportRejected(
  "renderer-blocked",
  rendererBlockedManifest,
  remoteManifest,
  /平台 SDK\/API.*Renderer 未闭合|Renderer 未闭合.*平台 SDK\/API/,
  "Renderer blocked commercial manifest must not produce a final commercial release report.",
);
```

Update existing report section assertions:

```js
assert.doesNotMatch(report, /阶段 E 微信商业级最终验收/);
assert.match(report, /阶段 E 微信平台 SDK\/API 验收/);
assert.match(report, /Renderer 状态/);
assert.match(report, /最终商业闭合：未闭合/);
```

Run:

```powershell
npm run test:wechat-commercial-release
```

Expected: FAIL because report writer does not yet distinguish Renderer closure.

- [x] **Step 2: 实现 Renderer 状态拒绝**

In `tools/wechat-commercial-release/report-commercial-release.cjs`, add:

```js
const ALLOWED_FINAL_RENDERER_STATUS = "renderer-closed";

function getRendererStatus(packageManifest, remoteManifest) {
  return (
    packageManifest.commercialRendererStatus ||
    (packageManifest.godot && packageManifest.godot.renderStrategy && packageManifest.godot.renderStrategy.rendererStatus) ||
    (remoteManifest && remoteManifest.commercialRendererStatus) ||
    (remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy && remoteManifest.godot.renderStrategy.rendererStatus) ||
    "renderer-blocked"
  );
}
```

Inside `assertCommercialReleaseManifest`, after render strategy validation:

```js
const rendererStatus = getRendererStatus(packageManifest, remoteManifest);
if (rendererStatus !== ALLOWED_FINAL_RENDERER_STATUS) {
  throw new Error(
    `商业发布报告拒绝最终商业闭合：平台 SDK/API 可以按矩阵闭合，但 Renderer 未闭合，当前 Renderer 状态为 ${rendererStatus}`,
  );
}
```

This will make the current `test:wechat-commercial-release` fail for the generated commercial package until the regression supplies a closed fixture for report rendering. Therefore update the positive report fixture in the test:

```js
const reportManifest = {
  ...manifest,
  commercialRendererStatus: "renderer-closed",
  godot: {
    ...(manifest.godot || {}),
    renderStrategy: {
      ...((manifest.godot && manifest.godot.renderStrategy) || {}),
      rendererStatus: "renderer-closed",
    },
  },
};
const reportRemoteManifest = {
  ...remoteManifest,
  commercialRendererStatus: "renderer-closed",
  godot: {
    ...((remoteManifest && remoteManifest.godot) || {}),
    renderStrategy: {
      ...((remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy) || {}),
      rendererStatus: "renderer-closed",
    },
  },
};
writeWechatCommercialReleaseReport({ root, packageManifest: reportManifest, remoteManifest: reportRemoteManifest });
```

Use the original manifest for package structure assertions, and the `reportManifest` only for positive report rendering.

- [x] **Step 3: 更新报告文案**

In `renderGodotSdkSection`, rename:

```js
"### 阶段 E 微信商业级最终验收"
```

to:

```js
"### 阶段 E 微信平台 SDK/API 验收"
```

Replace the conclusion with:

```js
"- 结论：微信平台 SDK/API 矩阵可闭合；Renderer 与最终商业闭合必须由独立 Renderer 门禁给出。"
```

In `writeWechatCommercialReleaseReport`, add a Renderer section:

```js
"## Renderer 状态",
`rendererStatus: ${getRendererStatus(packageManifest, remoteManifest)}`,
"最终商业闭合：Renderer 为 renderer-closed 时才允许闭合；当前报告只记录证据，不替代真机或 DevTools 验收。",
```

- [x] **Step 4: Verify**

Run:

```powershell
npm run test:wechat-commercial-release
npm run test:commercial-renderer-acceptance-calibration
```

Expected: PASS.

- [x] **Step 5: Commit**

```powershell
git add tools/wechat-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs
git commit -m "test: gate wechat commercial release on renderer status"
```

## Task 5: 清理中文项目文档口径

**Files:**

- Modify: `docs/project/wechat-js-bridge-plan.md`
- Modify: `docs/project/puerts-style-implementation-plan.md`

- [x] **Step 1: 修改微信计划文档**

In `docs/project/wechat-js-bridge-plan.md`, replace stale final-status paragraphs with:

```md
## 当前商业状态

- 微信平台 SDK/API：`platform-sdk-closed`，由 Puerts `WX_*` 入口矩阵和微信 SDK 回归测试约束。
- 商业 TS Authoring：`authoring-closed`，编辑器、Windows、Android、微信/抖音包资源链路已有门禁。
- Renderer：`renderer-blocked` / `renderer-investigating`，`godot-webgl-direct` 在微信 WebGL2 下受 `GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)` 与 Godot Compatibility shader 限制阻断。
- 最终商业闭合：未闭合。

微信侧只负责平台适配、资源、输入、生命周期、日志与启动验证；游戏业务逻辑仍由 Godot 场景和 TS Behaviour/PAPI 驱动。禁止把 marker、DirectVisual、fallback 或 canvas 业务重绘写成商业结果。
```

Remove or rewrite any current sentence matching:

```text
最新 DevTools 仍有 Console 红错
```

- [x] **Step 2: 修改 Puerts-style 实施计划**

In `docs/project/puerts-style-implementation-plan.md`, keep `TODO-P4-4` unchecked and add:

```md
> 当前补充：本阶段会产出 Renderer 决策矩阵和自动化验收门禁，但不会把 `godot-webgl-direct`、marker、DirectVisual 或小游戏侧业务重绘当作商业 Renderer 闭合。最终商业闭合必须等待 Renderer 路线进入 `renderer-closed`，并具备目标小游戏环境证据。
```

Ensure `TODO-P4-5` is either still accurately unchecked or explicitly points to this calibration gate if partially covered:

```md
> `TODO-P4-5` 当前只闭合“口径与矩阵生成”部分；接口测试统一生成仍需以后续 Renderer 实现计划为准。
```

- [x] **Step 3: Verify**

Run:

```powershell
npm run test:commercial-renderer-acceptance-calibration
git diff --check
```

Expected: PASS and no whitespace errors.

- [x] **Step 4: Commit**

```powershell
git add docs/project/wechat-js-bridge-plan.md docs/project/puerts-style-implementation-plan.md
git commit -m "docs: align commercial renderer acceptance wording"
```

## Task 6: 聚合验证与推送

**Files:**

- Modify: `package.json` if Task 1 did not already wire aggregate scripts.

- [x] **Step 1: 确认 npm 脚本链路**

Ensure `package.json` contains:

```json
"test:commercial-renderer-acceptance-calibration": "node tests/commercial-renderer-acceptance-calibration-regression.cjs"
```

Do not make `test:wechat-commercial-release` pass by weakening Renderer rejection. Positive report fixtures may use `renderer-closed`; generated default package remains a package validation artifact, not final commercial closure evidence.

- [x] **Step 2: Run final gates**

Run:

```powershell
npm run test:commercial-renderer-acceptance-calibration
npm run test:puerts-commercial-gap
npm run test:mini-game-platform-commercial-matrix
npm run test:wechat-commercial-release
npm run test:cross-platform-commercial-acceptance
git diff --check
git status --short --branch
```

Expected:

- `test:commercial-renderer-acceptance-calibration` PASS.
- `test:puerts-commercial-gap` PASS.
- `test:mini-game-platform-commercial-matrix` PASS.
- `test:wechat-commercial-release` PASS with explicit Renderer gate semantics.
- `test:cross-platform-commercial-acceptance` PASS for non-iOS gates; iOS remains macOS runner pending unless explicitly forced.
- `git diff --check` prints no output.

- [x] **Step 3: Commit final wiring if needed**

Only if Task 6 changed files:

```powershell
git add package.json
git commit -m "test: wire commercial renderer acceptance calibration"
```

- [x] **Step 4: Push**

After all commits:

```powershell
git push origin main:master
```

Expected: remote `master` receives current `main` history.

## Review and Completion Gates

After each task:

1. Run the task-specific verification commands.
2. Review the diff for overclaims such as “最终商业级完成”“可以最终验收”“整个 Puerts-like 已完成”。
3. Commit only verified changes.

After all tasks:

```powershell
npm run test:commercial-renderer-acceptance-calibration
npm run test:puerts-commercial-gap
npm run test:mini-game-platform-commercial-matrix
npm run test:wechat-commercial-release
npm run test:cross-platform-commercial-acceptance
git diff --check
git status --short --branch
```

Do not claim “整个 Puerts-like 商业方案最终完成”。Allowed wording is:

```text
商业 Renderer 与最终验收口径校准阶段已通过；平台 SDK/API、TS Authoring 与 Renderer/最终商业闭合已经被自动化门禁拆开。Renderer 实现仍需进入下一阶段路线选择与落地。
```

## Plan Self-Review

- Spec coverage: Task 1 covers the aggregate calibration gate. Task 2 covers Puerts SDK/API gap wording. Task 3 covers Renderer status model and route matrix. Task 4 covers WeChat commercial release rejection semantics. Task 5 covers stale project docs. Task 6 covers final gates and push.
- Placeholder scan: No TBD or “以后补” placeholder is used as an implementation step; deferred Renderer implementation is explicitly non-goal and has next-stage boundaries.
- Type consistency: Status tokens match the spec exactly: `platform-sdk-closed`, `authoring-closed`, `renderer-investigating`, `renderer-blocked`, `renderer-closed`, `final-commercial-closed`.
