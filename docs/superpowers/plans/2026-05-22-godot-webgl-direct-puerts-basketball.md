# Godot WebGL 直出 Puerts Basketball Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Puerts Basketball 在微信小游戏中以 `godot-webgl-direct` 路线完成 A 阶段验收：TypeScript 业务逻辑仍在小游戏 JS VM 中运行，真实 Godot 3D 场景由 Godot Renderer 直接输出到小游戏 canvas。

**Architecture:** 本计划把当前集中在 `tools/package-wechat-minigame/package-wechat-minigame.cjs` 内的职责拆成独立模块：渲染策略、Godot Web 小游戏模板、运行时报告、截图/像素验收和最终证据包。微信打包脚本只保留包结构写入、资源复制和模块编排；渲染能力诊断先稳定产出，再推动 Basketball 场景降级和最终 direct gate。

**Tech Stack:** Node.js CommonJS 工具脚本、TypeScript 资源构建、Godot 4.6.2 Web export、GDScript、WeChat DevTools 自动化、`pngjs` 截图分析、PowerShell/Windows 真机证据目录校验。

---

## 范围检查

这份计划只覆盖微信 A 阶段 Gate 1 到 Gate 4。抖音和其他小游戏平台属于 B 阶段，必须等微信 `godot-webgl-direct` 的 Puerts Basketball 阶段验收具备明确证据后再开独立 spec 和计划。

## 文件边界

- `tools/wechat-render-strategies/wechat-render-strategies.cjs`：渲染策略解析、manifest 块、预期日志、renderer blocker 稳定错误码。
- `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`：Godot Web runtime patch 编排与模板检查函数。
- `tools/godot-web-minigame-template/validate-template.cjs`：Gate 2 可执行模板校验入口。
- `tools/godot-web-minigame-template/patches/README.md`：记录当前小程序模板 patch 边界、Godot 版本和禁用能力。
- `tools/wechat-runtime-report/wechat-runtime-report.cjs`：从 DevTools/runtime logs 归一化 renderer capability、blocked reason、shader failures 和 canvas 状态。
- `tools/wechat-device-evidence/validate-evidence.cjs`：最终真机证据包结构校验。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs`：继续负责微信包结构，改为调用上面的模块。
- `tests/wechat-render-strategies-regression.cjs`：渲染策略模块单测。
- `tests/godot-web-minigame-template-regression.cjs`：模板 patch 与 validator 单测。
- `tests/wechat-runtime-report-regression.cjs`：runtime report 归一化单测。
- `tests/devtools-screenshot-analyzer-regression.cjs`：截图分析器单测。
- `tests/run-wechat-devtools-runtime-log.cjs`：接入 runtime report、direct renderer 诊断和 direct 模式截图规则。
- `tests/check-wechat-devtools-console-screenshot.cjs`：保留 console 红字检测，增加 marker/direct 两种视觉模式。
- `tests/run-wechat-basketball-runtime-log.cjs`：Basketball gate 默认继续设置 profile，并尊重外部传入的 `WECHAT_MINIGAME_RENDER_STRATEGY`。
- `tests/run-wechat-basketball-final-acceptance.cjs`：Gate 4 包装脚本，强制 direct renderer 与 Basketball profile。
- `tests/run-godot-web-export.cjs`：导出 metadata 增加模板版本与 profile 信息。
- `godot-js-bridge-demo/project.godot`：加入小游戏 direct profile 需要的保守渲染配置。
- `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`：关闭 Basketball 不需要的阴影和复杂灯光入口。
- `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`：给导入 FBX 和动态球统一应用移动端安全材质。
- `godot-js-bridge-demo/tests/headless_basketball_validation.gd`：验证 Basketball 场景仍是真实 Godot 3D 场景，且使用保守材质/阴影设置。
- `package.json`：增加细分 test scripts，并把 Gate 2/diagnostic 命令连起来。

## Task 1: 建立执行前基线

**Files:**
- Read: `docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md`
- Read: `package.json`
- Read: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Read: `tests/run-wechat-devtools-runtime-log.cjs`

- [ ] **Step 1: 确认当前工作区只包含已知文档改动**

Run:

```powershell
git status --short
```

Expected: 只允许看到中文 spec 和本 plan 文档相关改动；如果出现无关源码改动，先停下来阅读 diff，不回滚用户改动。

- [ ] **Step 2: 跑桥接与 Basketball headless 基线**

Run:

```powershell
npm run check
npm run test:puerts-basketball-port
npm run test:godot-basketball
```

Expected: 三条命令 exit code 均为 `0`。

- [ ] **Step 3: 记录当前 direct renderer 阻塞证据**

Run:

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"
$env:JSBRADGE_WECHAT_PROFILE="basketball"
$env:WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT="1"
npm run test:wechat-basketball-runtime-log
```

Expected: 当前阶段可以失败，但 `.generated-checks/wechat-devtools-runtime-log.json` 必须存在；失败信息用于后续 Task 5 的 report fixture。

- [ ] **Step 4: Commit 基线文档**

Run:

```powershell
git add docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md docs/superpowers/plans/2026-05-22-godot-webgl-direct-puerts-basketball.md
git commit -m "docs: add direct renderer implementation plan"
```

Expected: 生成一个 docs commit，后续实现任务从清晰基线开始。

## Task 2: 抽出微信渲染策略模块

**Files:**
- Create: `tools/wechat-render-strategies/wechat-render-strategies.cjs`
- Create: `tests/wechat-render-strategies-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

Create `tests/wechat-render-strategies-regression.cjs`:

```javascript
const assert = require("assert");
const {
  classifyGodotRendererBlocker,
  createGodotRendererBlockerClassifierSource,
  listRenderStrategyModes,
  resolveRenderStrategy,
} = require("../tools/wechat-render-strategies/wechat-render-strategies.cjs");

assert.deepStrictEqual(listRenderStrategyModes(), [
  "headless-canvas-validation",
  "godot-webgl-direct",
  "custom-renderer",
]);

assert.deepStrictEqual(resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "" }), {
  mode: "headless-canvas-validation",
  engineArgs: ["--headless"],
  screenCanvasVisualFallback: true,
  godotRendererExpected: false,
  expectedRuntimeLogs: ["render-strategy-selected", "wechat-canvas-visual-ready"],
  commercialReadiness: "validation-only",
  purpose:
    "Bridge diagnostics only: Godot runs headless for papi.* semantics while the WeChat canvas may draw validation markers.",
});

assert.deepStrictEqual(resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct" }), {
  mode: "godot-webgl-direct",
  engineArgs: [],
  screenCanvasVisualFallback: false,
  godotRendererExpected: true,
  expectedRuntimeLogs: ["render-strategy-selected", "godot-render-diagnostic", "godot-webgl-direct-screen-canvas"],
  commercialReadiness: "a-stage-mainline",
  purpose: "Commercial renderer target: Godot WebGL owns the screen canvas directly.",
});

assert.throws(
  () => resolveRenderStrategy({ WECHAT_MINIGAME_RENDER_STRATEGY: "canvas-redraw" }),
  /Invalid WECHAT_MINIGAME_RENDER_STRATEGY: canvas-redraw/,
);

const uniformBlocker = classifyGodotRendererBlocker(
  "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
);
assert.strictEqual(uniformBlocker.code, "webgl_fragment_uniform_vectors_exceeded");
assert.strictEqual(uniformBlocker.renderer, "godot-webgl-direct");

const linkBlocker = classifyGodotRendererBlocker("CanvasShaderGLES3: Program linking failed");
assert.strictEqual(linkBlocker.code, "godot_renderer_shader_link_failed");

const compileBlocker = classifyGodotRendererBlocker("SceneShaderGLES3 compile_specialization failed");
assert.strictEqual(compileBlocker.code, "godot_renderer_shader_compile_failed");

const source = createGodotRendererBlockerClassifierSource();
assert.match(source, /function classifyGodotRendererBlocker\(message\)/);
assert.match(source, /webgl_fragment_uniform_vectors_exceeded/);
assert.match(source, /godot_renderer_shader_link_failed/);
assert.match(source, /godot_renderer_shader_compile_failed/);

console.log("WeChat render strategies regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/wechat-render-strategies-regression.cjs
```

Expected: FAIL，错误为找不到 `tools/wechat-render-strategies/wechat-render-strategies.cjs`。

- [ ] **Step 3: 实现渲染策略模块**

Create `tools/wechat-render-strategies/wechat-render-strategies.cjs`:

```javascript
"use strict";

const STRATEGIES = Object.freeze({
  "headless-canvas-validation": Object.freeze({
    mode: "headless-canvas-validation",
    engineArgs: Object.freeze(["--headless"]),
    screenCanvasVisualFallback: true,
    godotRendererExpected: false,
    expectedRuntimeLogs: Object.freeze(["render-strategy-selected", "wechat-canvas-visual-ready"]),
    commercialReadiness: "validation-only",
    purpose:
      "Bridge diagnostics only: Godot runs headless for papi.* semantics while the WeChat canvas may draw validation markers.",
  }),
  "godot-webgl-direct": Object.freeze({
    mode: "godot-webgl-direct",
    engineArgs: Object.freeze([]),
    screenCanvasVisualFallback: false,
    godotRendererExpected: true,
    expectedRuntimeLogs: Object.freeze([
      "render-strategy-selected",
      "godot-render-diagnostic",
      "godot-webgl-direct-screen-canvas",
    ]),
    commercialReadiness: "a-stage-mainline",
    purpose: "Commercial renderer target: Godot WebGL owns the screen canvas directly.",
  }),
  "custom-renderer": Object.freeze({
    mode: "custom-renderer",
    engineArgs: Object.freeze(["--headless"]),
    screenCanvasVisualFallback: false,
    godotRendererExpected: false,
    expectedRuntimeLogs: Object.freeze(["render-strategy-selected", "wechat-canvas-visual-disabled"]),
    commercialReadiness: "diagnostic-only",
    purpose: "Research renderer target only; it does not count as Puerts Basketball final acceptance.",
  }),
});

function resolveRenderStrategy(env = process.env) {
  const mode = (env.WECHAT_MINIGAME_RENDER_STRATEGY || "headless-canvas-validation").trim().toLowerCase();
  const strategy = STRATEGIES[mode];
  if (!strategy) {
    throw new Error(`Invalid WECHAT_MINIGAME_RENDER_STRATEGY: ${mode}. Expected one of: ${listRenderStrategyModes().join(", ")}`);
  }
  return cloneStrategy(strategy);
}

function listRenderStrategyModes() {
  return Object.keys(STRATEGIES);
}

function cloneStrategy(strategy) {
  return {
    mode: strategy.mode,
    engineArgs: Array.from(strategy.engineArgs),
    screenCanvasVisualFallback: strategy.screenCanvasVisualFallback,
    godotRendererExpected: strategy.godotRendererExpected,
    expectedRuntimeLogs: Array.from(strategy.expectedRuntimeLogs),
    commercialReadiness: strategy.commercialReadiness,
    purpose: strategy.purpose,
  };
}

function classifyGodotRendererBlocker(message) {
  const text = String(message || "");
  if (!text) {
    return null;
  }
  if (/GL_MAX_FRAGMENT_UNIFORM_VECTORS|active uniforms exceed/i.test(text)) {
    return {
      code: "webgl_fragment_uniform_vectors_exceeded",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility renderer shader exceeds the fragment uniform-vector limit exposed by WeChat WebGL.",
      requiredAction: "Collect WebGL capability diagnostics, then reduce the Godot web_minigame renderer profile before final acceptance.",
    };
  }
  if (/compile_specialization|shader compile|compilation failed|SceneShaderGLES3/i.test(text)) {
    return {
      code: "godot_renderer_shader_compile_failed",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility shader compilation failed inside the WeChat WebGL runtime.",
      requiredAction: "Preserve shader log lines and inspect the web_minigame template profile.",
    };
  }
  if (/CanvasShaderGLES3|Program linking failed|shader_gles3|link failed|linking failed/i.test(text)) {
    return {
      code: "godot_renderer_shader_link_failed",
      renderer: "godot-webgl-direct",
      message: text,
      likelyCause: "Godot Compatibility shader linking failed inside the WeChat WebGL runtime.",
      requiredAction: "Preserve linker output and reduce renderer features before claiming direct renderer success.",
    };
  }
  return null;
}

function createGodotRendererBlockerClassifierSource() {
  return `${classifyGodotRendererBlocker.toString()}`;
}

module.exports = {
  classifyGodotRendererBlocker,
  createGodotRendererBlockerClassifierSource,
  listRenderStrategyModes,
  resolveRenderStrategy,
};
```

- [ ] **Step 4: 让 package generator 使用新模块**

Modify the top of `tools/package-wechat-minigame/package-wechat-minigame.cjs`:

```javascript
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  createGodotRendererBlockerClassifierSource,
  resolveRenderStrategy,
} = require("../wechat-render-strategies/wechat-render-strategies.cjs");
```

Remove the local `resolveRenderStrategy` function. In `createGameJs()`, insert the classifier source before the runtime template's `waitForGodotPapiDispatcher()` function:

```javascript
${createGodotRendererBlockerClassifierSource()}

  function waitForGodotPapiDispatcher() {
```

Remove the existing inline `function classifyGodotRendererBlocker(message) { ... }` block from the generated game.js template.

- [ ] **Step 5: 更新 package validation 的期望策略**

Modify `tests/validate-wechat-minigame-package.cjs`:

```javascript
const { resolveRenderStrategy } = require("../tools/wechat-render-strategies/wechat-render-strategies.cjs");
```

Replace `expectedRenderStrategyValue()` with:

```javascript
function expectedRenderStrategyValue() {
  return resolveRenderStrategy(process.env);
}
```

Add an assertion near the existing `renderStrategy` assertions:

```javascript
assert.deepStrictEqual(manifest.godot.renderStrategy.expectedRuntimeLogs, expectedRenderStrategy.expectedRuntimeLogs);
```

- [ ] **Step 6: 增加 npm script 并运行测试**

Modify `package.json`:

```json
"test:wechat-render-strategies": "node tests/wechat-render-strategies-regression.cjs"
```

Run:

```powershell
npm run test:wechat-render-strategies
npm run test:wechat-minigame-package
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"; npm run test:wechat-minigame-package
```

Expected: 三条命令 exit code 均为 `0`；direct 包内 `engineArgs` 为空数组，不包含 `--headless`。

- [ ] **Step 7: Commit**

Run:

```powershell
git add tools/wechat-render-strategies tests/wechat-render-strategies-regression.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs package.json
git commit -m "refactor: split wechat render strategies"
```

Expected: 提交只包含渲染策略拆分与对应测试。

## Task 3: 抽出 Godot Web 小游戏模板模块与 Gate 2 validator

**Files:**
- Create: `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`
- Create: `tools/godot-web-minigame-template/validate-template.cjs`
- Create: `tools/godot-web-minigame-template/patches/README.md`
- Create: `tests/godot-web-minigame-template-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

Create `tests/godot-web-minigame-template-regression.cjs`:

```javascript
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  inspectPatchedGodotRuntime,
  validateGodotWebMiniGameTemplate,
} = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");

const runtimeSource = [
  "function __jsbradgeInstantiateWasm(){}",
  "function __jsbradgeGodotAudioWorkletDisabled(){}",
  "function __jsbradgeGodotImeInitSkipped(){}",
  "function __jsbradgeGodotRenderDiag(){}",
  "function __jsbradgePrepareGodotWebGLContextAttributes(){}",
  "function __jsbradgePathBasedInstantiate(){}",
  "Chrome/120.0.0.0",
  "godot-webgl-direct-screen-canvas",
].join("\\n");

const inspection = inspectPatchedGodotRuntime(runtimeSource);
assert.strictEqual(inspection.hasWasmInstantiationPatch, true);
assert.strictEqual(inspection.hasAudioWorkletDisablePatch, true);
assert.strictEqual(inspection.hasImeDomPatch, true);
assert.strictEqual(inspection.hasRenderDiagnosticsPatch, true);
assert.strictEqual(inspection.hasDirectScreenCanvasPatch, true);
assert.strictEqual(inspection.hasFetchAbortPatch, true);
assert.strictEqual(inspection.hasWechatUserAgentPatch, true);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-template-"));
const runtimePath = path.join(tmpDir, "index.js");
fs.writeFileSync(runtimePath, runtimeSource, "utf8");
const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: runtimePath,
  expectedGodotVersion: "4.6.2",
});
assert.strictEqual(report.status, "passed");
assert.strictEqual(report.godotVersion, "4.6.2");
assert.strictEqual(report.disabledFeatures.audioWorklet, true);
assert.strictEqual(report.disabledFeatures.imeDom, true);
assert.strictEqual(report.renderer.directScreenCanvasPatch, true);

assert.throws(
  () => validateGodotWebMiniGameTemplate({
    runtimeJsPath: path.join(tmpDir, "missing.js"),
    expectedGodotVersion: "4.6.2",
  }),
  /Missing Godot runtime JS/,
);

console.log("Godot Web mini-game template regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-web-minigame-template-regression.cjs
```

Expected: FAIL，错误为找不到 `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`。

- [ ] **Step 3: 创建模板模块**

Create `tools/godot-web-minigame-template/godot-web-minigame-template.cjs` with these exports:

```javascript
"use strict";

const crypto = require("crypto");
const fs = require("fs");

const EXPECTED_GODOT_VERSION = "4.6.2";

function patchGodotRuntimeJs(source) {
  let runtimeSource = patchGodotInstantiateWasm(source);
  runtimeSource = patchGodotDocumentTitleWrite(runtimeSource);
  runtimeSource = patchGodotWindowIconSet(runtimeSource);
  runtimeSource = patchGodotAudioWorklet(runtimeSource);
  runtimeSource = patchGodotImeDom(runtimeSource);
  runtimeSource = patchGodotWebGLProbe(runtimeSource);
  runtimeSource = patchGodotRenderDiagnostics(runtimeSource);
  runtimeSource = patchGodotWebGLDirectScreenCanvas(runtimeSource);
  runtimeSource = patchGodotFetchAbort(runtimeSource);
  runtimeSource = patchGodotEmscriptenStreamingProbe(runtimeSource);
  runtimeSource = patchGodotPreloaderStreamErrors(runtimeSource);
  return runtimeSource;
}

function inspectPatchedGodotRuntime(source) {
  const text = String(source || "");
  return {
    hasWasmInstantiationPatch: text.includes("__jsbradgeInstantiateWasm"),
    hasAudioWorkletDisablePatch: text.includes("__jsbradgeGodotAudioWorkletDisabled"),
    hasImeDomPatch: text.includes("__jsbradgeGodotImeInitSkipped"),
    hasRenderDiagnosticsPatch: text.includes("__jsbradgeGodotRenderDiag"),
    hasDirectScreenCanvasPatch: text.includes("__jsbradgePrepareGodotWebGLContextAttributes"),
    hasFetchAbortPatch: text.includes("__jsbradgePathBasedInstantiate"),
    hasWechatUserAgentPatch: text.includes("Chrome/120.0.0.0"),
  };
}

function validateGodotWebMiniGameTemplate(options = {}) {
  const runtimeJsPath = options.runtimeJsPath;
  if (!runtimeJsPath || !fs.existsSync(runtimeJsPath)) {
    throw new Error(`Missing Godot runtime JS: ${runtimeJsPath || ""}`);
  }
  const source = fs.readFileSync(runtimeJsPath, "utf8");
  const inspection = inspectPatchedGodotRuntime(source);
  const missing = Object.entries(inspection)
    .filter(([, present]) => !present)
    .map(([name]) => name);
  const report = {
    status: missing.length === 0 ? "passed" : "failed",
    generatedBy: "tools/godot-web-minigame-template/validate-template.cjs",
    generatedAt: new Date().toISOString(),
    godotVersion: options.expectedGodotVersion || EXPECTED_GODOT_VERSION,
    runtimeJsPath,
    runtimeSha256: crypto.createHash("sha256").update(source).digest("hex"),
    disabledFeatures: {
      audioWorklet: inspection.hasAudioWorkletDisablePatch,
      imeDom: inspection.hasImeDomPatch,
      fetchAbort: inspection.hasFetchAbortPatch,
    },
    renderer: {
      renderDiagnosticsPatch: inspection.hasRenderDiagnosticsPatch,
      directScreenCanvasPatch: inspection.hasDirectScreenCanvasPatch,
      webglProbePatch: source.includes("godot-webgl-probe-forced"),
    },
    wasmCompatibility: {
      instantiatePatch: inspection.hasWasmInstantiationPatch,
      userAgentPatch: inspection.hasWechatUserAgentPatch,
    },
    missing,
  };
  if (missing.length > 0) {
    throw new Error(`Godot Web mini-game template validation failed: missing ${missing.join(", ")}`);
  }
  return report;
}

module.exports = {
  EXPECTED_GODOT_VERSION,
  inspectPatchedGodotRuntime,
  patchGodotRuntimeJs,
  validateGodotWebMiniGameTemplate,
};
```

Move the existing patch helper functions from `tools/package-wechat-minigame/package-wechat-minigame.cjs` into this module without changing their bodies:

```text
patchGodotInstantiateWasm
patchGodotDocumentTitleWrite
patchGodotWindowIconSet
patchGodotAudioWorklet
patchGodotImeDom
patchGodotWebGLProbe
patchGodotRenderDiagnostics
patchGodotWebGLDirectScreenCanvas
patchGodotFetchAbort
patchGodotEmscriptenStreamingProbe
patchGodotPreloaderStreamErrors
createGodotWebGLDirectScreenCanvasPatch
createGodotRenderDiagnosticPatch
createGodotAudioWorkletPatch
```

- [ ] **Step 4: 创建 validator CLI**

Create `tools/godot-web-minigame-template/validate-template.cjs`:

```javascript
#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const {
  EXPECTED_GODOT_VERSION,
  validateGodotWebMiniGameTemplate,
} = require("./godot-web-minigame-template.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultRuntimeJsPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "index.js");
const outputPath = path.join(root, ".generated-checks", "godot-web-minigame-template.json");

const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: process.env.JSBRADGE_GODOT_RUNTIME_JS || defaultRuntimeJsPath,
  expectedGodotVersion: process.env.JSBRADGE_GODOT_TEMPLATE_VERSION || EXPECTED_GODOT_VERSION,
});

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Godot Web mini-game template validation passed: ${outputPath}`);
```

- [ ] **Step 5: 记录 patch 边界**

Create `tools/godot-web-minigame-template/patches/README.md`:

```markdown
# Godot Web 小游戏模板补丁

当前模板目标版本：Godot 4.6.2。

这个目录记录 JsBradge 针对微信小游戏运行时的 Godot Web runtime patch 边界。源码级 engine shader patch 尚未落地；当前阶段只对导出的 `index.js` 做运行时兼容补丁与诊断补丁。

已覆盖能力：

- `WXWebAssembly.instantiate` 路径化实例化。
- 禁用 Godot audio worklet 与 audio position worklet。
- 跳过浏览器 IME DOM 节点路径。
- 强制 WeChat 可接受的 WebGL probe 行为。
- 收集 Godot renderer diagnostic runtime logs。
- direct renderer 模式下关闭 `explicitSwapControl` 与 `renderViaOffscreenBackBuffer`。
- 避免 fetch abort path 在微信环境触发未处理异常。
```

- [ ] **Step 6: 让 package generator 使用模板模块**

Modify the top of `tools/package-wechat-minigame/package-wechat-minigame.cjs`:

```javascript
const { patchGodotRuntimeJs } = require("../godot-web-minigame-template/godot-web-minigame-template.cjs");
```

Remove local `patchGodotRuntimeJs` and all moved helper functions from the package generator.

- [ ] **Step 7: 增加 npm script 并运行测试**

Modify `package.json`:

```json
"test:godot-web-minigame-template": "node tests/godot-web-minigame-template-regression.cjs",
"validate:godot-web-minigame-template": "node tools/godot-web-minigame-template/validate-template.cjs"
```

Run:

```powershell
npm run test:godot-web-minigame-template
npm run test:wechat-minigame-package
npm run validate:godot-web-minigame-template
```

Expected: 三条命令 exit code 均为 `0`，并生成 `.generated-checks/godot-web-minigame-template.json`。

- [ ] **Step 8: Commit**

Run:

```powershell
git add tools/godot-web-minigame-template tests/godot-web-minigame-template-regression.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs package.json
git commit -m "refactor: split godot web minigame template patches"
```

Expected: 提交只包含模板模块拆分、validator 和测试。

## Task 4: 建立 runtime renderer report 归一化

**Files:**
- Create: `tools/wechat-runtime-report/wechat-runtime-report.cjs`
- Create: `tests/wechat-runtime-report-regression.cjs`
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

Create `tests/wechat-runtime-report-regression.cjs`:

```javascript
const assert = require("assert");
const {
  buildRendererRuntimeReport,
} = require("../tools/wechat-runtime-report/wechat-runtime-report.cjs");

const report = buildRendererRuntimeReport({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct", engineArgs: [] } },
    {
      source: "godot-render-diagnostic",
      detail: {
        source: "webgl.create_context.result",
        detail: {
          handle: 1,
          canvasId: "godot-canvas",
          width: 480,
          height: 800,
          contextType: "webgl1",
          maxFragmentUniformVectors: 261,
          maxVertexUniformVectors: 1024,
          maxTextureImageUnits: 8,
        },
      },
    },
    {
      source: "godot-render-blocked",
      detail: {
        code: "webgl_fragment_uniform_vectors_exceeded",
        renderer: "godot-webgl-direct",
        message: "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
      },
    },
  ],
  packageSnapshot: {
    manifest: {
      profile: { name: "basketball" },
      godot: { renderStrategy: { mode: "godot-webgl-direct" } },
    },
  },
  consoleScreenshot: {
    status: "passed",
    report: { directVisualPresent: false },
  },
});

assert.strictEqual(report.renderStrategy, "godot-webgl-direct");
assert.strictEqual(report.profileName, "basketball");
assert.strictEqual(report.webglVersion, "webgl1");
assert.strictEqual(report.maxFragmentUniformVectors, 261);
assert.strictEqual(report.maxVertexUniformVectors, 1024);
assert.strictEqual(report.maxTextureImageUnits, 8);
assert.strictEqual(report.godotRenderBlocked, true);
assert.strictEqual(report.blockedReason, "webgl_fragment_uniform_vectors_exceeded");
assert.strictEqual(report.canvas.width, 480);
assert.strictEqual(report.canvas.height, 800);
assert.deepStrictEqual(report.shaderFailures, [
  {
    code: "webgl_fragment_uniform_vectors_exceeded",
    message: "Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)",
  },
]);

const passingReport = buildRendererRuntimeReport({
  logs: [
    { source: "render-strategy-selected", detail: { mode: "godot-webgl-direct" } },
    { source: "godot-started", detail: {} },
    { source: "godot-render-diagnostic", detail: { source: "webgl.commit_frame", detail: {} } },
  ],
  packageSnapshot: { manifest: { profile: { name: "basketball" } } },
  consoleScreenshot: { status: "passed", report: { directVisualPresent: true, visualFrameChanged: true } },
});
assert.strictEqual(passingReport.godotStarted, true);
assert.strictEqual(passingReport.godotRenderBlocked, false);
assert.strictEqual(passingReport.directVisualPresent, true);
assert.strictEqual(passingReport.visualFrameChanged, true);

console.log("WeChat runtime renderer report regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/wechat-runtime-report-regression.cjs
```

Expected: FAIL，错误为找不到 `tools/wechat-runtime-report/wechat-runtime-report.cjs`。

- [ ] **Step 3: 实现 report 模块**

Create `tools/wechat-runtime-report/wechat-runtime-report.cjs`:

```javascript
"use strict";

function buildRendererRuntimeReport(input = {}) {
  const logs = Array.isArray(input.logs) ? input.logs : [];
  const packageSnapshot = input.packageSnapshot || {};
  const manifest = packageSnapshot.manifest || {};
  const strategyLog = lastLog(logs, "render-strategy-selected");
  const startedLog = lastLog(logs, "godot-started");
  const blockedLog = lastLog(logs, "godot-render-blocked");
  const capabilityLog = findLatestCapabilityLog(logs);
  const screenshotReport = input.consoleScreenshot && input.consoleScreenshot.report
    ? input.consoleScreenshot.report
    : {};
  const capability = capabilityLog && capabilityLog.detail && capabilityLog.detail.detail
    ? capabilityLog.detail.detail
    : {};
  const blockedDetail = blockedLog && blockedLog.detail ? blockedLog.detail : null;
  return {
    renderStrategy:
      read(strategyLog, "detail.mode") ||
      read(manifest, "godot.renderStrategy.mode") ||
      null,
    profileName: read(manifest, "profile.name") || null,
    godotStarted: Boolean(startedLog),
    godotRenderBlocked: Boolean(blockedDetail),
    blockedReason: blockedDetail ? blockedDetail.code || null : null,
    webglVersion: capability.contextType || capability.webglVersion || null,
    maxFragmentUniformVectors: numberOrNull(capability.maxFragmentUniformVectors),
    maxVertexUniformVectors: numberOrNull(capability.maxVertexUniformVectors),
    maxTextureImageUnits: numberOrNull(capability.maxTextureImageUnits),
    canvas: {
      id: capability.canvasId || null,
      width: numberOrNull(capability.width),
      height: numberOrNull(capability.height),
    },
    shaderFailures: collectShaderFailures(logs),
    directVisualPresent: Boolean(screenshotReport.directVisualPresent),
    visualFrameChanged: Boolean(screenshotReport.visualFrameChanged),
  };
}

function findLatestCapabilityLog(logs) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const entry = logs[index];
    if (!entry || entry.source !== "godot-render-diagnostic") {
      continue;
    }
    const detail = entry.detail && entry.detail.detail ? entry.detail.detail : {};
    if (
      detail.contextType ||
      detail.webglVersion ||
      detail.maxFragmentUniformVectors ||
      detail.maxVertexUniformVectors
    ) {
      return entry;
    }
  }
  return null;
}

function collectShaderFailures(logs) {
  return logs
    .filter(entry => entry && entry.source === "godot-render-blocked" && entry.detail && entry.detail.code)
    .map(entry => ({
      code: entry.detail.code,
      message: String(entry.detail.message || ""),
    }));
}

function lastLog(logs, source) {
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    if (logs[index] && logs[index].source === source) {
      return logs[index];
    }
  }
  return null;
}

function read(value, dottedPath) {
  return dottedPath.split(".").reduce((current, key) => {
    if (current && typeof current === "object" && Object.prototype.hasOwnProperty.call(current, key)) {
      return current[key];
    }
    return null;
  }, value);
}

function numberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

module.exports = {
  buildRendererRuntimeReport,
};
```

- [ ] **Step 4: 接入 DevTools runtime log runner**

Modify `tests/run-wechat-devtools-runtime-log.cjs` near the top:

```javascript
const { buildRendererRuntimeReport } = require("../tools/wechat-runtime-report/wechat-runtime-report.cjs");
```

After `result.consoleScreenshot = consoleScreenshot;`, add:

```javascript
result.rendererRuntimeReport = buildRendererRuntimeReport({
  logs,
  packageSnapshot: result.packageSnapshot,
  consoleScreenshot: result.consoleScreenshot,
});
```

In the catch path after `result.consoleScreenshot` is filled, add the same assignment before `writeResult(result);`.

- [ ] **Step 5: 增加 npm script 并运行测试**

Modify `package.json`:

```json
"test:wechat-runtime-report": "node tests/wechat-runtime-report-regression.cjs"
```

Run:

```powershell
npm run test:wechat-runtime-report
npm run test:wechat-devtools-runtime-log
```

Expected: module test exit code `0`；DevTools runtime log 如果环境未准备好可以失败，但失败 report 内必须有 `rendererRuntimeReport` 字段。

- [ ] **Step 6: Commit**

Run:

```powershell
git add tools/wechat-runtime-report tests/wechat-runtime-report-regression.cjs tests/run-wechat-devtools-runtime-log.cjs package.json
git commit -m "feat: add wechat renderer runtime report"
```

Expected: 提交包含 runtime report 模块与 DevTools runner 接入。

## Task 5: 增强 WebGL capability 与 shader 阶段诊断

**Files:**
- Modify: `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`
- Modify: `tests/godot-web-minigame-template-regression.cjs`
- Modify: `tests/wechat-runtime-report-regression.cjs`

- [ ] **Step 1: 扩展模板测试**

Add these assertions to `tests/godot-web-minigame-template-regression.cjs`:

```javascript
assert.match(runtimeSource, /__jsbradgeGodotRenderDiag/);
const diagnosticPatchSource = fs.readFileSync(
  path.join(process.cwd(), "tools/godot-web-minigame-template/godot-web-minigame-template.cjs"),
  "utf8",
);
assert.match(diagnosticPatchSource, /__jsbradgeCollectWebGLCapabilities/);
assert.match(diagnosticPatchSource, /MAX_FRAGMENT_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_VERTEX_UNIFORM_VECTORS/);
assert.match(diagnosticPatchSource, /MAX_TEXTURE_IMAGE_UNITS/);
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:godot-web-minigame-template
```

Expected: FAIL，提示缺少 `__jsbradgeCollectWebGLCapabilities` 或 WebGL caps token。

- [ ] **Step 3: 在 render diagnostic patch 中加入能力采集**

Inside `createGodotRenderDiagnosticPatch()` in `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`, extend the returned source with:

```javascript
function __jsbradgeCollectWebGLCapabilities(gl, canvas, source) {
  try {
    if (!gl || typeof gl.getParameter !== "function") {
      __jsbradgeGodotRenderDiag(source || "webgl.capabilities", {
        contextType: "unavailable",
        reason: "missing-gl"
      });
      return;
    }
    const contextType =
      typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext
        ? "webgl2"
        : "webgl1";
    __jsbradgeGodotRenderDiag(source || "webgl.capabilities", {
      contextType,
      canvasId: canvas && canvas.id ? String(canvas.id) : "",
      width: canvas && canvas.width || 0,
      height: canvas && canvas.height || 0,
      maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
      maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
      maxTextureImageUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      maxCombinedTextureImageUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
      highpFragmentPrecision: __jsbradgeReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.HIGH_FLOAT),
      mediumpFragmentPrecision: __jsbradgeReadShaderPrecision(gl, gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)
    });
  } catch (error) {
    __jsbradgeGodotRenderDiag("webgl.capabilities.failed", {
      message: error && error.message ? error.message : String(error)
    });
  }
}

function __jsbradgeReadShaderPrecision(gl, shaderType, precisionType) {
  try {
    const format = gl.getShaderPrecisionFormat(shaderType, precisionType);
    if (!format) {
      return null;
    }
    return {
      rangeMin: format.rangeMin,
      rangeMax: format.rangeMax,
      precision: format.precision
    };
  } catch (error) {
    return null;
  }
}
```

In the patched `GL.createContext` replacement, after `var contextHandle=GL.createContext(canvas,contextAttributes);`, add:

```javascript
__jsbradgeCollectWebGLCapabilities(GL.getContext(contextHandle).GLctx, canvas, "webgl.create_context.result");
```

Keep the existing `__jsbradgeGodotRenderDiag("webgl.create_context.result", ...)` call; the capability log adds stable caps without replacing startup diagnostics.

- [ ] **Step 4: 更新 runtime report 测试 fixture**

In `tests/wechat-runtime-report-regression.cjs`, include `maxCombinedTextureImageUnits` and `highpFragmentPrecision` in the capability fixture, then assert:

```javascript
assert.strictEqual(report.maxCombinedTextureImageUnits, 16);
assert.deepStrictEqual(report.highpFragmentPrecision, { rangeMin: 127, rangeMax: 127, precision: 23 });
```

Modify `tools/wechat-runtime-report/wechat-runtime-report.cjs` to include:

```javascript
maxCombinedTextureImageUnits: numberOrNull(capability.maxCombinedTextureImageUnits),
highpFragmentPrecision: capability.highpFragmentPrecision || null,
mediumpFragmentPrecision: capability.mediumpFragmentPrecision || null,
```

- [ ] **Step 5: 运行测试**

Run:

```powershell
npm run test:godot-web-minigame-template
npm run test:wechat-runtime-report
npm run test:wechat-minigame-package
```

Expected: 三条命令 exit code 均为 `0`；生成的 `godot/index.js` 包含 `MAX_FRAGMENT_UNIFORM_VECTORS` 和 `__jsbradgeCollectWebGLCapabilities`。

- [ ] **Step 6: Commit**

Run:

```powershell
git add tools/godot-web-minigame-template tests/godot-web-minigame-template-regression.cjs tools/wechat-runtime-report tests/wechat-runtime-report-regression.cjs
git commit -m "feat: report wechat webgl renderer capabilities"
```

Expected: 提交包含 WebGL capability 诊断。

## Task 6: direct renderer 截图验收拒绝 marker fallback

**Files:**
- Modify: `tests/check-wechat-devtools-console-screenshot.cjs`
- Create: `tests/devtools-screenshot-analyzer-regression.cjs`
- Modify: `tests/run-wechat-devtools-runtime-log.cjs`
- Modify: `tests/run-wechat-basketball-runtime-log.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写截图分析器测试**

Create `tests/devtools-screenshot-analyzer-regression.cjs`:

```javascript
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { PNG } = require("pngjs");
const {
  analyzeScreenshot,
} = require("./check-wechat-devtools-console-screenshot.cjs");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-shot-"));
const markerPath = path.join(tmpDir, "markers.png");
const directPath = path.join(tmpDir, "direct.png");

writeDevToolsLikePng(markerPath, ({ png, width, height }) => {
  fillRect(png, 50, 120, 260, 300, [14, 95, 85, 255]);
  fillRect(png, 226, 154, 54, 14, [38, 198, 188, 255]);
  fillRect(png, 44, 250, 34, 34, [242, 140, 24, 255]);
  fillRect(png, 44, 438, 120, 13, [244, 209, 61, 255]);
});

writeDevToolsLikePng(directPath, ({ png }) => {
  fillRect(png, 72, 145, 230, 270, [18, 98, 83, 255]);
  fillRect(png, 235, 180, 50, 20, [220, 235, 238, 255]);
  fillRect(png, 178, 260, 28, 28, [230, 120, 30, 255]);
  fillRect(png, 86, 420, 140, 18, [210, 190, 60, 255]);
});

const markerReport = analyzeScreenshot(markerPath, { visualMode: "markers" });
assert.strictEqual(markerReport.visualMarkerPresent, true);
assert.strictEqual(markerReport.directVisualPresent, true);

const directReport = analyzeScreenshot(directPath, { visualMode: "godot-direct" });
assert.strictEqual(directReport.directVisualPresent, true);
assert.strictEqual(directReport.status, "passed");

const strictMarkerAsDirect = analyzeScreenshot(markerPath, { visualMode: "godot-direct" });
assert.strictEqual(strictMarkerAsDirect.markerFallbackAccepted, false);

function writeDevToolsLikePng(filePath, draw) {
  const width = 1000;
  const height = 720;
  const png = new PNG({ width, height });
  fillRect(png, 0, 0, width, height, [42, 42, 42, 255]);
  fillRect(png, 0, 0, width, 60, [32, 32, 32, 255]);
  fillRect(png, 360, 90, 560, 560, [245, 245, 245, 255]);
  draw({ png, width, height });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

function fillRect(png, x, y, width, height, rgba) {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      const offset = (yy * png.width + xx) * 4;
      png.data[offset] = rgba[0];
      png.data[offset + 1] = rgba[1];
      png.data[offset + 2] = rgba[2];
      png.data[offset + 3] = rgba[3];
    }
  }
}

console.log("DevTools screenshot analyzer regression passed.");
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/devtools-screenshot-analyzer-regression.cjs
```

Expected: FAIL，因为 `check-wechat-devtools-console-screenshot.cjs` 当前没有导出 `analyzeScreenshot`，也没有 `visualMode`。

- [ ] **Step 3: 导出 analyzer 并增加视觉模式**

Modify `tests/check-wechat-devtools-console-screenshot.cjs`:

```javascript
function main() {
  // keep existing body
}

function analyzeScreenshot(filePath, options = {}) {
  const visualMode = options.visualMode || resolveVisualMode();
  // keep existing PNG reading and console red scan
}

function resolveVisualMode() {
  return (process.env.WECHAT_DEVTOOLS_VISUAL_MODE || "markers").trim().toLowerCase();
}

if (require.main === module) {
  main();
}

module.exports = {
  analyzeScreenshot,
};
```

Inside the returned report, add these fields:

```javascript
visualMode,
directVisualPresent,
markerFallbackAccepted: visualMode !== "godot-direct",
```

Compute `directVisualPresent` from the simulator region using the same broad Basketball colors that the existing marker detector already counts:

```javascript
const directVisualPresent =
  orangeMarkerPixels >= visualMarkerThreshold &&
  cyanMarkerPixels >= visualMarkerThreshold &&
  yellowMarkerPixels >= visualMarkerThreshold;
```

For `visualMode === "godot-direct"`, pass only when console red pixels are under threshold and `directVisualPresent` is true. Do not require `visualMarkerPresent`; direct mode is allowed to use the broader real-scene color detector but must not treat `wechat-canvas-visual-ready` logs as success.

- [ ] **Step 4: direct runtime runner 使用 direct visual mode**

Modify `runDevToolsConsoleScreenshotCheck(label)` in `tests/run-wechat-devtools-runtime-log.cjs`:

```javascript
WECHAT_DEVTOOLS_VISUAL_MODE: isGodotWebglDirectStrategy() ? "godot-direct" : "markers",
WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: isGodotWebglDirectStrategy()
  ? "0"
  : process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS || "1",
```

After `result.rendererRuntimeReport = ...`, add:

```javascript
if (isGodotWebglDirectStrategy() && result.wechatCanvasVisualReadyCount > 0) {
  throw new Error(`godot-webgl-direct must not pass through marker fallback logs. See ${outputPath}`);
}
```

- [ ] **Step 5: Basketball wrapper 不强制 marker**

Modify `tests/run-wechat-basketball-runtime-log.cjs` so the default marker requirement depends on strategy:

```javascript
const renderStrategy = (process.env.WECHAT_MINIGAME_RENDER_STRATEGY || "").trim().toLowerCase();
const directRenderer = renderStrategy === "godot-webgl-direct";
```

Replace the current `WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS` default with:

```javascript
WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS:
  process.env.WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS || (directRenderer ? "0" : "1"),
```

- [ ] **Step 6: 增加 npm script 并运行测试**

Modify `package.json`:

```json
"test:devtools-screenshot-analyzer": "node tests/devtools-screenshot-analyzer-regression.cjs"
```

Run:

```powershell
npm run test:devtools-screenshot-analyzer
npm run test:wechat-runtime-report
```

Expected: 两条命令 exit code 均为 `0`。

- [ ] **Step 7: Commit**

Run:

```powershell
git add tests/check-wechat-devtools-console-screenshot.cjs tests/devtools-screenshot-analyzer-regression.cjs tests/run-wechat-devtools-runtime-log.cjs tests/run-wechat-basketball-runtime-log.cjs package.json
git commit -m "test: separate direct renderer screenshot gate"
```

Expected: 提交包含 direct renderer 截图规则。

## Task 7: Basketball 场景降到 mobile-safe Godot 材质 profile

**Files:**
- Modify: `godot-js-bridge-demo/project.godot`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`

- [ ] **Step 1: 写失败测试**

Add to `godot-js-bridge-demo/tests/headless_basketball_validation.gd` after court/stand asset checks:

```gdscript
	var render_profile = manager.get_render_profile_snapshot() if manager.has_method("get_render_profile_snapshot") else {}
	_check(render_profile.get("meshInstanceCount", 0) >= 2, "basketball_render_profile_meshes_present")
	_check(render_profile.get("shadowCastingDisabled", false) == true, "basketball_render_profile_shadows_disabled")
	_check(render_profile.get("usesUnshadedMaterials", false) == true, "basketball_render_profile_unshaded_materials")
	_check(render_profile.get("usesGodot3DRenderer", false) == true, "basketball_render_profile_godot_3d")
```

- [ ] **Step 2: 运行测试确认失败**

Run:

```powershell
npm run test:godot-basketball
```

Expected: FAIL，缺少 `get_render_profile_snapshot` 或 profile checks 不通过。

- [ ] **Step 3: 修改 Basketball manager 应用安全材质**

In `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`, add:

```gdscript
var _render_profile := {
	"meshInstanceCount": 0,
	"shadowCastingDisabled": true,
	"usesUnshadedMaterials": true,
	"usesGodot3DRenderer": true
}
```

At the end of `_ready()` after `_install_static_scene()`:

```gdscript
	_apply_mobile_safe_scene_profile()
```

Add these functions:

```gdscript
func get_render_profile_snapshot() -> Dictionary:
	return _render_profile.duplicate(true)


func _apply_mobile_safe_scene_profile() -> void:
	_render_profile = {
		"meshInstanceCount": 0,
		"shadowCastingDisabled": true,
		"usesUnshadedMaterials": true,
		"usesGodot3DRenderer": true
	}
	var court := get_node_or_null("BasketballCourtAsset")
	if court != null:
		_apply_mobile_safe_materials(court, _material(Color(0.06, 0.37, 0.32, 1.0)))
	var stand := get_node_or_null("BasketballStandAsset")
	if stand != null:
		_apply_mobile_safe_materials(stand, _material(Color(0.92, 0.96, 1.0, 1.0)))
	var light := get_node_or_null("DirectionalLight3D") as Light3D
	if light != null:
		light.shadow_enabled = false
		light.light_energy = 1.0


func _apply_mobile_safe_materials(node: Node, material: Material) -> void:
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		mesh_instance.material_override = material
		mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_render_profile["meshInstanceCount"] = int(_render_profile.get("meshInstanceCount", 0)) + 1
		_render_profile["shadowCastingDisabled"] = bool(_render_profile.get("shadowCastingDisabled", true)) and mesh_instance.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_render_profile["usesUnshadedMaterials"] = bool(_render_profile.get("usesUnshadedMaterials", true)) and material is StandardMaterial3D and (material as StandardMaterial3D).shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED
	for child in node.get_children():
		_apply_mobile_safe_materials(child, material)
```

Modify `_material(color: Color)`:

```gdscript
func _material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.75
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return material
```

- [ ] **Step 4: 修改场景灯光默认值**

In `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`, update `DirectionalLight3D`:

```text
[node name="DirectionalLight3D" type="DirectionalLight3D" parent="."]
transform = Transform3D(0.707107, -0.353553, 0.612372, 0, 0.866025, 0.5, -0.707107, -0.353553, 0.612372, 0, 5, 0)
light_energy = 1.0
shadow_enabled = false
```

- [ ] **Step 5: 修改项目渲染配置**

Append to `[rendering]` in `godot-js-bridge-demo/project.godot`:

```text
lights_and_shadows/directional_shadow/size=512
textures/default_filters/use_nearest_mipmap_filter=false
environment/defaults/default_clear_color=Color(0.05, 0.07, 0.09, 1)
```

Keep `renderer/rendering_method="gl_compatibility"` and `renderer/rendering_method.mobile="gl_compatibility"`.

- [ ] **Step 6: 运行测试**

Run:

```powershell
npm run test:godot-basketball
npm run test:godot-web-export
```

Expected: 两条命令 exit code 均为 `0`；Godot Web export metadata 仍指向 Basketball profile when `JSBRADGE_WECHAT_PROFILE=basketball` is set.

- [ ] **Step 7: Commit**

Run:

```powershell
git add godot-js-bridge-demo/project.godot godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd godot-js-bridge-demo/tests/headless_basketball_validation.gd
git commit -m "feat: add basketball mobile renderer profile"
```

Expected: 提交只包含 Godot Basketball 场景与测试。

## Task 8: 增加 Gate 3 direct renderer 诊断命令

**Files:**
- Create: `tests/run-wechat-basketball-direct-diagnostic.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 direct diagnostic wrapper**

Create `tests/run-wechat-basketball-direct-diagnostic.cjs`:

```javascript
const childProcess = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: process.env.WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT || "1",
  WECHAT_DEVTOOLS_VISUAL_MODE: "godot-direct",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
};

const result = childProcess.spawnSync(process.execPath, ["tests/run-wechat-basketball-runtime-log.cjs"], {
  cwd: root,
  env,
  encoding: "utf8",
  stdio: "inherit",
  timeout: Number(process.env.JSBRADGE_BASKETBALL_DIRECT_TIMEOUT_MS || 900000),
  windowsHide: true,
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
```

- [ ] **Step 2: 增加 npm script**

Modify `package.json`:

```json
"test:wechat-basketball-direct-diagnostic": "node tests/run-wechat-basketball-direct-diagnostic.cjs"
```

- [ ] **Step 3: 运行静态和 package 验证**

Run:

```powershell
npm run check
npm run test:wechat-render-strategies
npm run test:wechat-minigame-package
```

Expected: 三条命令 exit code 均为 `0`。

- [ ] **Step 4: 运行 Gate 3**

Run:

```powershell
npm run test:wechat-basketball-direct-diagnostic
```

Expected during development: 如果 direct renderer 仍失败，`.generated-checks/wechat-devtools-runtime-log.json` 中必须包含：

```json
{
  "rendererRuntimeReport": {
    "renderStrategy": "godot-webgl-direct",
    "profileName": "basketball",
    "godotRenderBlocked": true,
    "blockedReason": "webgl_fragment_uniform_vectors_exceeded"
  }
}
```

Passing Gate 3: `rendererRuntimeReport.godotStarted=true`，`rendererRuntimeReport.godotRenderBlocked=false`，`rendererRuntimeReport.directVisualPresent=true`。

- [ ] **Step 5: Commit**

Run:

```powershell
git add tests/run-wechat-basketball-direct-diagnostic.cjs package.json
git commit -m "test: add basketball direct renderer diagnostic gate"
```

Expected: 提交包含 direct diagnostic wrapper。

## Task 9: Gate 2 模板与 Wasm 兼容流水线

**Files:**
- Modify: `package.json`
- Modify: `tests/run-godot-web-export.cjs`
- Modify: `tools/godot-web-minigame-template/validate-template.cjs`

- [ ] **Step 1: 导出 metadata 增加模板版本**

Modify `writeWebExportMetadata()` in `tests/run-godot-web-export.cjs`:

```javascript
function writeWebExportMetadata(exportProfile, godotExecutable) {
  const metadata = {
    generatedBy: "tests/run-godot-web-export.cjs",
    exportedAt: new Date().toISOString(),
    profile: exportProfile.name,
    mainScene: exportProfile.mainScene,
    godot: String(godotExecutable),
    template: {
      kind: "web_minigame",
      godotVersion: "4.6.2",
      rendererProfile: "gl_compatibility_minigame",
    },
  };
  fs.writeFileSync(webExportMetadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
}
```

- [ ] **Step 2: validator 读取 export metadata**

Modify `tools/godot-web-minigame-template/validate-template.cjs`:

```javascript
const metadataPath = path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "godot", "jsbradge.web-export.json");
const metadata = fs.existsSync(metadataPath)
  ? JSON.parse(fs.readFileSync(metadataPath, "utf8"))
  : null;

const report = validateGodotWebMiniGameTemplate({
  runtimeJsPath: process.env.JSBRADGE_GODOT_RUNTIME_JS || defaultRuntimeJsPath,
  expectedGodotVersion:
    process.env.JSBRADGE_GODOT_TEMPLATE_VERSION ||
    (metadata && metadata.template && metadata.template.godotVersion) ||
    EXPECTED_GODOT_VERSION,
});
report.webExportMetadata = metadata;
```

- [ ] **Step 3: 增加 Gate 2 script**

Modify `package.json`:

```json
"test:wechat-godot-template-gate": "npm run test:godot-web-export && npm run package:wechat-minigame && npm run diagnose:wechat-wasm && npm run validate:godot-web-minigame-template"
```

- [ ] **Step 4: 运行 Gate 2**

Run:

```powershell
npm run test:wechat-godot-template-gate
```

Expected: exit code `0`，并生成 `.generated-checks/godot-web-minigame-template.json`；报告中 `godotVersion` 为 `4.6.2`，`disabledFeatures.audioWorklet=true`。

- [ ] **Step 5: Commit**

Run:

```powershell
git add package.json tests/run-godot-web-export.cjs tools/godot-web-minigame-template/validate-template.cjs
git commit -m "test: add godot web minigame template gate"
```

Expected: 提交包含 Gate 2 流水线。

## Task 10: Gate 4 Puerts Basketball 最终验收脚本

**Files:**
- Create: `tests/run-wechat-basketball-final-acceptance.cjs`
- Create: `tools/wechat-device-evidence/validate-evidence.cjs`
- Modify: `package.json`

- [ ] **Step 1: 创建最终验收 wrapper**

Create `tests/run-wechat-basketball-final-acceptance.cjs`:

```javascript
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks", "wechat-devtools-runtime-log.json");
const env = {
  ...process.env,
  JSBRADGE_WECHAT_PROFILE: "basketball",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_RUNTIME_CAPTURE_CONSOLE_SCREENSHOT: "1",
  WECHAT_DEVTOOLS_VISUAL_MODE: "godot-direct",
  WECHAT_DEVTOOLS_REQUIRE_VISUAL_MARKERS: "0",
};

run("tests/run-wechat-basketball-runtime-log.cjs", env);
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const renderer = report.rendererRuntimeReport || {};
assertFinal(renderer.renderStrategy === "godot-webgl-direct", "renderStrategy must be godot-webgl-direct");
assertFinal(renderer.profileName === "basketball", "profileName must be basketball");
assertFinal(renderer.godotStarted === true, "Godot must report godot-started");
assertFinal(renderer.godotRenderBlocked === false, "Godot renderer must not be blocked");
assertFinal(renderer.directVisualPresent === true, "direct Godot Basketball visual must be present");
assertFinal((report.fatalCount || 0) === 0, "fatal runtime logs must be absent");
assertFinal((report.abortRejectionCount || 0) === 0, "abort rejections must be absent");
assertFinal((report.papiBasketballSmokePassedCount || 0) > 0, "Basketball PAPI smoke must pass");

console.log("Puerts Basketball final WeChat direct-renderer acceptance passed.");

function run(script, env) {
  const result = childProcess.spawnSync(process.execPath, [script], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "inherit",
    timeout: Number(process.env.JSBRADGE_BASKETBALL_FINAL_TIMEOUT_MS || 900000),
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function assertFinal(condition, message) {
  if (!condition) {
    throw new Error(`Final acceptance failed: ${message}. See ${reportPath}`);
  }
}
```

- [ ] **Step 2: 创建真机证据校验器**

Create `tools/wechat-device-evidence/validate-evidence.cjs`:

```javascript
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const evidenceDir = path.resolve(process.env.JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR || "");
assert.ok(process.env.JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR, "JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR is required.");
assert.ok(fs.existsSync(evidenceDir), `Evidence directory does not exist: ${evidenceDir}`);

const requiredFiles = [
  "jsbradge.package.json",
  "wechat-devtools-runtime-log.json",
  "screenshot.png",
  "device.json",
];

for (const file of requiredFiles) {
  const filePath = path.join(evidenceDir, file);
  assert.ok(fs.existsSync(filePath), `Missing device evidence file: ${filePath}`);
  assert.ok(fs.statSync(filePath).size > 0, `Device evidence file is empty: ${filePath}`);
}

const device = JSON.parse(fs.readFileSync(path.join(evidenceDir, "device.json"), "utf8"));
assert.ok(device.model, "device.json must include model.");
assert.ok(device.wechatVersion, "device.json must include wechatVersion.");
assert.ok(device.baseLibraryVersion, "device.json must include baseLibraryVersion.");

const runtimeReport = JSON.parse(fs.readFileSync(path.join(evidenceDir, "wechat-devtools-runtime-log.json"), "utf8"));
assert.strictEqual(runtimeReport.rendererRuntimeReport.renderStrategy, "godot-webgl-direct");
assert.strictEqual(runtimeReport.rendererRuntimeReport.profileName, "basketball");
assert.strictEqual(runtimeReport.rendererRuntimeReport.godotRenderBlocked, false);
assert.strictEqual(runtimeReport.rendererRuntimeReport.directVisualPresent, true);

console.log(`WeChat device evidence validation passed: ${evidenceDir}`);
```

- [ ] **Step 3: 增加 npm scripts**

Modify `package.json`:

```json
"test:wechat-basketball-final-acceptance": "node tests/run-wechat-basketball-final-acceptance.cjs",
"validate:wechat-device-evidence": "node tools/wechat-device-evidence/validate-evidence.cjs"
```

- [ ] **Step 4: 运行 Gate 4**

Run:

```powershell
npm run test:wechat-basketball-final-acceptance
```

Expected final acceptance: exit code `0`，`.generated-checks/wechat-devtools-runtime-log.json` 内 `rendererRuntimeReport.godotRenderBlocked=false`，`rendererRuntimeReport.directVisualPresent=true`。

- [ ] **Step 5: 校验真机证据包**

Run:

```powershell
$env:JSBRADGE_WECHAT_DEVICE_EVIDENCE_DIR="E:\project\cocos\workspace\godot\JsBradge\.generated-checks\wechat-device-final"
npm run validate:wechat-device-evidence
```

Expected: exit code `0`；证据目录包含 package manifest、runtime report、真机截图和设备信息。

- [ ] **Step 6: Commit**

Run:

```powershell
git add tests/run-wechat-basketball-final-acceptance.cjs tools/wechat-device-evidence package.json
git commit -m "test: add puerts basketball final acceptance gate"
```

Expected: 提交包含 Gate 4 与真机证据校验。

## Task 11: 全量验收与收口

**Files:**
- Modify if needed: `docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md`
- Read: `.generated-checks/wechat-devtools-runtime-log.json`
- Read: `.generated-checks/godot-web-minigame-template.json`

- [ ] **Step 1: 跑 Gate 1**

Run:

```powershell
npm run check
npm test
npm run test:puerts-basketball-port
npm run test:godot-basketball
```

Expected: 全部 exit code `0`。

- [ ] **Step 2: 跑 Gate 2**

Run:

```powershell
npm run test:wechat-godot-template-gate
```

Expected: exit code `0`；模板报告存在并包含 patch hash/runtime sha。

- [ ] **Step 3: 跑 Gate 3**

Run:

```powershell
npm run test:wechat-basketball-direct-diagnostic
```

Expected: 开发期允许输出结构化失败；收口前必须 `godotRenderBlocked=false`。

- [ ] **Step 4: 跑 Gate 4**

Run:

```powershell
npm run test:wechat-basketball-final-acceptance
```

Expected: exit code `0`；不能依赖 `wechat-canvas-visual-ready` 或 marker fallback。

- [ ] **Step 5: 如 spec 需要同步实际实现，更新中文 spec**

Only modify the spec when implementation created a stable file boundary or gate name different from the current spec. Keep the content in Chinese and preserve command names as code identifiers.

- [ ] **Step 6: Commit 收口文档**

Run:

```powershell
git add docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md
git commit -m "docs: align direct renderer acceptance spec"
```

Expected: 如果 spec 没变化，跳过此 commit；如果有变化，commit 只包含文档同步。

## 自检

**Spec 覆盖：**

- `godot-webgl-direct` 作为 A 阶段主线：Task 2、Task 8、Task 10。
- final acceptance 必须是真实 Godot Renderer 输出：Task 6、Task 7、Task 10。
- 保持 `papi.*` ABI 与 Basketball TypeScript port：Task 1、Task 11 Gate 1。
- 拆清模块边界：Task 2、Task 3、Task 4。
- 稳定 renderer capability report：Task 4、Task 5。
- Basketball 场景保持真实 Godot 3D：Task 7。
- 失败诊断与证据保留：Task 4、Task 5、Task 8、Task 10。
- B 阶段平台扩展：本计划明确排除，等微信 Gate 4 通过后独立规划。

**占位符扫描：**

- 本计划没有未展开的占位任务。
- 每个代码任务都包含目标文件、测试命令、预期结果和 commit 点。

**类型与命名一致性：**

- 策略名统一使用 `headless-canvas-validation`、`godot-webgl-direct`、`custom-renderer`。
- final report 字段统一使用 `rendererRuntimeReport`。
- 稳定错误码统一使用 `webgl_fragment_uniform_vectors_exceeded`、`godot_renderer_shader_compile_failed`、`godot_renderer_shader_link_failed`。
