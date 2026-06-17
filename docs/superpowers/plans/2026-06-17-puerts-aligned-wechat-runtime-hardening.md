# Puerts 对齐的微信 Godot Web Runtime 加固实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将微信小游戏 Godot Web runtime 从“导出后字符串热修”推进到可审计、可复现、可回归验证的 Puerts 对齐商业链路，修复当前微信 `WebAssembly.Table.set()` 启动报错，并避免后续每次优化后微信重新回归。

**Architecture:** 以 Puerts 的 WebGL/小游戏方案为对照：业务 TS 资源由构建后处理生成 `puerts_minigame_js_resources`，宿主小游戏 JSVM 负责加载业务 JS，Godot WebGL direct 负责渲染和输入。Godot/Emscripten runtime 兼容必须收敛到版本锁定的模板/构建规则/ABI 检查，禁止继续在未知根因上叠加临时字符串 patch。

**Tech Stack:** Godot 4.6.2 Web export、Emscripten dlink side module、WeChat mini game JSVM/WXWebAssembly、Node.js 构建脚本、TypeScript 业务资源、Puerts WebGL 参考实现。

---

## 文件职责

- `docs/project/puerts-aligned-wechat-runtime-audit.md`：新增中文审计报告，记录 Puerts 对照证据、当前 JsBradge 差距、整改边界和结论。
- `docs/project/wechat-godot-runtime-patch-registry.md`：新增 patch 注册表，逐项声明每个 Godot Web runtime 修改的分类、来源、迁移目标和验收命令。
- `docs/project/current-commercial-puerts-audit-report.md`：更新当前商业审计结论，撤销不再可靠的“微信最终闭合”表述，改为证据驱动状态。
- `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`：将运行时 patch 从隐式串联拆成可审计 patch registry，保留平台必需适配；已确认 `_ZTH*` TLS no-op patch 是错误路径，必须移除并禁止回归。
- `tools/godot-web-minigame-template/validate-template.cjs`：增强模板验证输出，检查 patch registry 覆盖率、Godot 版本锁、dlink ABI 状态和禁止项。
- `tests/godot-web-minigame-template-regression.cjs`：补充 patch registry、禁止无分类 patch、dlink ABI 诊断字段的回归测试。
- `tests/wechat-wasm-instantiation-diagnostics-regression.cjs`：补充 `WebAssembly.Table.set()` 失败证据链测试，要求输出符号名、签名、库名、wasm 路径和阶段。
- `tools/web-wasm-side-module-abi/`：补充 side module ABI 检测脚本和报告字段，用于确认 `.side.wasm`、`jsbradge_runtime.wasm` 的 import/export/GOT.func 状态。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs`：打包时写入 patch registry 摘要和 ABI 审计摘要到 `jsbradge.package.json`，作为人工验收证据。

## Task 1: Puerts 对照审计报告

**Files:**
- Create: `docs/project/puerts-aligned-wechat-runtime-audit.md`
- Modify: `docs/project/current-commercial-puerts-audit-report.md`

- [ ] **Step 1: 写入 Puerts 对照证据**

在 `docs/project/puerts-aligned-wechat-runtime-audit.md` 中记录以下结论：

```markdown
# Puerts 对齐的微信 Godot Web Runtime 审计

## 当前结论

当前微信报错不应继续通过局部 runtime 补丁处理。根因区域位于 Godot/Emscripten dlink side module 启动链路，当前实现将该链路压在 `patchGodotRuntimeJs()` 的字符串替换上，稳定性低于 Puerts 的固定 ABI + 后处理资源构建方案。

## Puerts 参考证据

- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Runtime/WebGL.cs`：Unity WebGL 侧只在 WebGL 平台初始化 Puerts WebGL runtime。
- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Runtime/Plugins/WebGL/puerts.jslib`：通过 Unity 官方 jslib 机制暴露固定 ABI，`InitPuertsWebGL()` 只负责把 Unity wasm 内存和 Puerts WebGL JS runtime 接起来。
- `puerts/puerts_unity_webgl_demo/packages/webgl-jsbuild/upm/Editor/WebGLPostProcessor.cs`：构建后处理收集业务 JS 并生成浏览器资源或小游戏 `puerts_minigame_js_resources`。
- `puerts/puerts_unity_webgl_demo/packages/webgl/upm/Javascripts~/PuertsDLLMock/index.ts`：小游戏/WebGL 下业务 JS 执行走宿主 JS 环境，不走 Unity 资源 Loader。

## JsBradge 当前状态

- 已具备 `puerts_minigame_js_resources` 业务 TS 资源目录。
- 已具备 Godot WebGL direct 渲染目标。
- 风险集中在 `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`，其中 dlink、wasm instantiate、EH tag、TLS import、pending dylib 逻辑均通过字符串替换导出的 `index.js` 实现。

## 当前微信错误边界

错误：

```text
TypeError: WebAssembly.Table.set(): Argument 1 must be null or a WebAssembly function
at setWasmTableEntry
at addFunction
at reportUndefinedSymbols
at loadDylibs
```

初步边界：

- 错误发生在 Emscripten dlink 处理 side module 未解析函数符号阶段。
- 静态解析 `index.side.wasm` 显示 `GOT.func` 包含 `__cxa_pure_virtual`、`snprintf`、`emscripten_longjmp` 和多个 `_ZTH*` TLS 初始化符号。
- 下一步必须输出失败符号名、签名、来源库、wasm 路径和 `addFunction` 输入类型，再决定是 ABI 构建参数问题、模板加载顺序问题，还是小游戏 WebAssembly 实现差异。

## 不允许的修复方式

- 不允许为了消除报错直接吞掉 `reportUndefinedSymbols()`。
- 不允许为未知签名函数生成无业务语义的通用 noop 当最终方案。
- 不允许继续新增未登记、无测试、无 Puerts/Godot/Emscripten 来源说明的字符串 patch。
```

- [ ] **Step 2: 更新当前商业审计报告**

在 `docs/project/current-commercial-puerts-audit-report.md` 增加“微信 runtime 当前阻塞”段落，明确：

```markdown
## 微信 Runtime 当前阻塞

截至 2026-06-17，微信小游戏包出现 `WebAssembly.Table.set()` dlink 启动报错。该问题说明微信 Godot Web runtime 兼容层尚不能声明最终商业闭合。微信、抖音、Windows、Android 的历史人工验收结果仍作为回归基线保留，但微信 runtime 需完成 Puerts 对齐整改和重新验收后，才能恢复“微信商业闭合”结论。
```

- [ ] **Step 3: 运行文档关键词检查**

Run:

```powershell
rg -n "WebAssembly.Table.set|patchGodotRuntimeJs|puerts_minigame_js_resources|不允许的修复方式" docs/project/puerts-aligned-wechat-runtime-audit.md docs/project/current-commercial-puerts-audit-report.md
```

Expected: 输出包含四类关键词，且没有英文 TODO/TBD。

## Task 2: 建立 Godot Web Runtime Patch Registry

**Files:**
- Create: `docs/project/wechat-godot-runtime-patch-registry.md`
- Modify: `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`
- Modify: `tests/godot-web-minigame-template-regression.cjs`

- [ ] **Step 1: 写 registry 文档**

创建 `docs/project/wechat-godot-runtime-patch-registry.md`，按以下分类登记现有 patch：

```markdown
# 微信 Godot Web Runtime Patch Registry

## 分类规则

- `platform-required`：小游戏环境缺少浏览器 API，必须由 host/template 提供兼容。
- `godot-template-candidate`：应迁移到 Godot Web template 源码或模板文件，短期可保留但必须有版本锁和测试。
- `side-module-abi-candidate`：应通过 GDExtension/side module 构建参数、wasm ABI 检查或显式 import/export 解决。
- `diagnostic-only`：仅用于定位和验收证据，不改变业务语义。
- `forbidden-temporary`：禁止作为最终方案的补丁类型。

## 当前登记

| Patch | 当前函数 | 分类 | 允许保留条件 | 迁移目标 |
| --- | --- | --- | --- | --- |
| 路径化 wasm 实例化 | `patchGodotInstantiateWasm` | `platform-required` | 仅代理到 host 的 `__jsbradgeInstantiateWasm`，不得改变 wasm import 语义 | 固化到 Godot 小游戏模板 |
| WebAssembly bridge | `createGodotWebAssemblyPatch` | `platform-required` | 只绑定 `WXWebAssembly` 路径加载所需能力 | host adapter + 模板入口 |
| navigator/window/document 兼容 | `createGodotNavigatorPatch` 等 | `platform-required` | 只补小游戏缺失 DOM 能力，不承载业务逻辑 | host adapter |
| audio worklet/IME/PWA/alert 禁用 | `patchGodotAudioWorklet` 等 | `platform-required` | 明确平台不支持原因并输出诊断 | Godot 小游戏模板 |
| WebGL probe/context/shader profile | `patchGodotWebGLProbe` 等 | `godot-template-candidate` | 必须保持 Godot WebGL direct，禁止 host 视觉 fallback | Godot 小游戏模板或渲染 profile |
| dlink dylib 名称解析 | `patchGodotDylibNameResolution` | `side-module-abi-candidate` | 只允许诊断和版本锁，最终要由 side module 路径/metadata 解决 | side module ABI 规则 |
| pending dylib 合并 | `patchGodotDylibPendingLoadCoalescing` | `side-module-abi-candidate` | 必须证明 Godot/Emscripten 重入加载原因 | side module loader 规则 |
| EH tag/longjmp alias | `patchGodotWasmEhTags` | `side-module-abi-candidate` | 必须与 Emscripten 版本和 wasm exports 对齐 | 构建参数或模板源码 |
| dlink 启动日志 | `patchGodotDylibLoadDiagnostics` | `diagnostic-only` | 不改变加载语义，只输出证据 | 模板诊断层 |

已移除项：`patchGodotDlinkImportResolution`。`index.side.wasm` 的 `dylink.0` 显示 `_ZTH*` 是 weak import，注入 JS no-op 会污染 `wasmImports` 并触发微信 `WebAssembly.Table.set()`。替代规则是保持 Emscripten weak import 原语义，让 unresolved weak GOT.func 走 0。

## 禁止项

- 禁止新增未登记的 `source.replace(...)` patch。
- 禁止新增直接吞错的 `catch`。
- 禁止新增未知符号通用 noop。
- 禁止在 host adapter 中写游戏业务逻辑。
```

- [ ] **Step 2: 在模板脚本中暴露 registry**

在 `tools/godot-web-minigame-template/godot-web-minigame-template.cjs` 顶部增加常量：

```js
const GODOT_WEB_MINIGAME_PATCH_REGISTRY = Object.freeze([
  { id: "wasm-instantiate-path", fn: "patchGodotInstantiateWasm", category: "platform-required" },
  { id: "dylib-load-diagnostics", fn: "patchGodotDylibLoadDiagnostics", category: "diagnostic-only" },
  { id: "dylib-name-resolution", fn: "patchGodotDylibNameResolution", category: "side-module-abi-candidate" },
  { id: "dylib-pending-load-coalescing", fn: "patchGodotDylibPendingLoadCoalescing", category: "side-module-abi-candidate" },
  { id: "wasm-eh-tags", fn: "patchGodotWasmEhTags", category: "side-module-abi-candidate" },
  { id: "document-title-write", fn: "patchGodotDocumentTitleWrite", category: "platform-required" },
  { id: "window-icon-set", fn: "patchGodotWindowIconSet", category: "platform-required" },
  { id: "audio-worklet", fn: "patchGodotAudioWorklet", category: "platform-required" },
  { id: "ime-dom", fn: "patchGodotImeDom", category: "platform-required" },
  { id: "webgl-probe", fn: "patchGodotWebGLProbe", category: "godot-template-candidate" },
  { id: "render-diagnostics", fn: "patchGodotRenderDiagnostics", category: "diagnostic-only" },
  { id: "canvas-target-resolver", fn: "patchGodotCanvasTargetResolver", category: "platform-required" },
  { id: "webgl-context-creation", fn: "patchGodotWebGLContextCreation", category: "godot-template-candidate" },
  { id: "webgl-program-link-diagnostics", fn: "patchGodotWebGLProgramLinkDiagnostics", category: "diagnostic-only" },
  { id: "webgl-direct-screen-canvas", fn: "patchGodotWebGLDirectScreenCanvas", category: "godot-template-candidate" },
  { id: "fetch-abort", fn: "patchGodotFetchAbort", category: "platform-required" },
  { id: "display-alert", fn: "patchGodotDisplayAlert", category: "platform-required" },
  { id: "pwa", fn: "patchGodotPwa", category: "platform-required" },
  { id: "emscripten-streaming-probe", fn: "patchGodotEmscriptenStreamingProbe", category: "platform-required" },
  { id: "preloader-stream-errors", fn: "patchGodotPreloaderStreamErrors", category: "diagnostic-only" },
  { id: "engine-compat", fn: "patchGodotEngineCompat", category: "godot-template-candidate" },
]);

function listGodotWebMiniGamePatchRegistry() {
  return GODOT_WEB_MINIGAME_PATCH_REGISTRY.map(entry => ({ ...entry }));
}
```

- [ ] **Step 3: 导出 registry**

在 `module.exports` 中增加：

```js
listGodotWebMiniGamePatchRegistry,
```

- [ ] **Step 4: 添加 registry 回归测试**

在 `tests/godot-web-minigame-template-regression.cjs` 中增加：

```js
const registry = listGodotWebMiniGamePatchRegistry();
assert.ok(registry.length >= 20, "Godot Web mini-game patch registry must cover every runtime patch.");
assert.ok(registry.every(entry => entry.id && entry.fn && entry.category), "Every runtime patch must have id/fn/category.");
assert.equal(registry.some(entry => entry.fn === "patchGodotDlinkImportResolution"), false);
assert.ok(registry.some(entry => entry.fn === "patchGodotWasmEhTags" && entry.category === "side-module-abi-candidate"));
assert.ok(registry.some(entry => entry.fn === "patchGodotInstantiateWasm" && entry.category === "platform-required"));
assert.ok(registry.some(entry => entry.fn === "patchGodotDylibLoadDiagnostics" && entry.category === "diagnostic-only"));
assert.equal(registry.some(entry => entry.category === "forbidden-temporary"), false);
```

- [ ] **Step 5: 运行 registry 测试**

Run:

```powershell
npm.cmd run test:godot-web-minigame-template
```

Expected: `Godot Web mini-game template regression passed.`

## Task 3: 增加 `WebAssembly.Table.set()` 根因诊断门禁

**Files:**
- Modify: `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`
- Modify: `tests/godot-web-minigame-template-regression.cjs`
- Modify: `tests/wechat-wasm-instantiation-diagnostics-regression.cjs`

- [ ] **Step 1: 增加失败诊断，不吞错**

在 dlink 诊断 patch 中增加只读诊断函数：

```js
function __jsbradgeEmitGodotDlinkUndefinedSymbolFailure(symbol, signature, library, error) {
  __jsbradgeEmitGodotDylibLoadEvent("error", "godot-dlink-undefined-symbol-failed", {
    symbol: String(symbol || ""),
    signature: String(signature || ""),
    library: String(library || ""),
    name: error && error.name ? String(error.name) : "",
    message: error && error.message ? String(error.message) : String(error || ""),
    stack: error && error.stack ? String(error.stack) : ""
  });
}
```

要求：该函数只能输出诊断，不能返回替代函数，不能改变 `reportUndefinedSymbols()` 的失败语义。

- [ ] **Step 2: 为 `reportUndefinedSymbols/addFunction` 包裹最小诊断**

只在 `addFunction` 抛错时记录当前符号、签名和库名，然后重新抛出原错误。不得改写 `WebAssembly.Table.set()` 的参数，不得将非函数值转 noop。

- [ ] **Step 3: 添加测试断言**

在模板测试中断言源码包含诊断事件名并且没有通用 noop：

```js
assert.match(diagnosticPatchSource, /godot-dlink-undefined-symbol-failed/);
assert.doesNotMatch(diagnosticPatchSource, /unknown.*noop/i);
assert.doesNotMatch(diagnosticPatchSource, /return function\s*\(\)\s*\{\s*\}/);
```

- [ ] **Step 4: 运行诊断门禁**

Run:

```powershell
npm.cmd run test:wechat-host
npm.cmd run test:godot-web-minigame-template
```

Expected: 两个命令通过，且测试不接受吞错修复。

## Task 4: Side Module ABI 审计与构建规则收敛

**Files:**
- Modify: `tools/web-wasm-side-module-abi/canonicalize-side-module-wasm.cjs`
- Create or Modify: `tools/web-wasm-side-module-abi/audit-side-module-abi.cjs`
- Modify: `tests/web-wasm-side-module-abi-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`

- [ ] **Step 1: 输出 ABI 审计 JSON**

增加命令能力：

```powershell
node tools/web-wasm-side-module-abi/audit-side-module-abi.cjs godot-js-bridge-demo/build/wechatgame/godot/index.side.wasm godot-js-bridge-demo/build/wechatgame/godot/jsbradge_runtime.wasm
```

输出字段必须包含：

```json
{
  "schemaVersion": 1,
  "modules": [
    {
      "path": "godot/index.side.wasm",
      "hasDylinkFirst": true,
      "imports": {
        "GOT.func": ["__cxa_pure_virtual", "snprintf"],
        "GOT.mem": []
      },
      "exports": ["emscripten_longjmp"],
      "requiresSyntheticTlsInit": true,
      "requiresLongjmpAlias": true
    }
  ]
}
```

- [ ] **Step 2: 把 ABI 审计写入微信 manifest**

`tools/package-wechat-minigame/package-wechat-minigame.cjs` 写 `jsbradge.package.json` 时增加：

```js
godotWebRuntime: {
  expectedGodotVersion: "4.6.2",
  patchRegistry: listGodotWebMiniGamePatchRegistry(),
  sideModuleAbi: sideModuleAbiReport
}
```

- [ ] **Step 3: 回归测试 manifest 证据**

在 `tests/validate-wechat-minigame-package.cjs` 断言：

```js
assert.equal(manifest.godotWebRuntime.expectedGodotVersion, "4.6.2");
assert.ok(manifest.godotWebRuntime.patchRegistry.some(entry => entry.category === "side-module-abi-candidate"));
assert.ok(manifest.godotWebRuntime.sideModuleAbi.modules.some(module => module.path === "godot/index.side.wasm"));
```

- [ ] **Step 4: 运行 ABI 与包校验**

Run:

```powershell
npm.cmd run test:web-wasm-side-module-abi
npm.cmd run test:wechat-minigame-package
```

Expected: 两个命令通过，`jsbradge.package.json` 包含 patch registry 和 side module ABI 证据。

## Task 5: 微信当前 `Table.set()` 报错的根因修复

**Files:**
- Modify only after Task 3 evidence: `tools/godot-web-minigame-template/godot-web-minigame-template.cjs`
- Modify only after Task 4 evidence: `native/jsbradge_runtime/SConstruct`
- Modify only after Task 4 evidence: `tools/web-wasm-side-module-abi/*`

- [ ] **Step 1: 重新构建微信包并收集诊断**

Run:

```powershell
npm.cmd run test:godot-web-export
npm.cmd run package:wechat-minigame
npm.cmd run diagnose:wechat-wasm
```

Expected: 本地包生成成功；如果微信 DevTools 仍报错，日志必须包含 `godot-dlink-undefined-symbol-failed`，且包含 `symbol`、`signature`、`library`。

- [ ] **Step 2: 根据证据选择单一修复路径**

只允许以下三类之一：

```text
1. ABI 构建修复：修改 side module 构建参数，使未解析 GOT.func 不再进入 reportUndefinedSymbols。
2. 模板加载修复：修改 Godot 小游戏模板加载顺序，使 main/side module 的函数表、EH tag、longjmp alias 在 dlink 前稳定就绪。
3. 平台能力声明修复：如果 WXWebAssembly 与标准 WebAssembly 在 function table 行为上不同，则在 host adapter 中提供等价能力，但必须保持函数对象语义。
```

不允许混合多个修复同时提交。

- [ ] **Step 3: 为选中的修复写失败测试**

如果选择 ABI 构建修复，测试必须断言 ABI 报告中目标符号不再需要合成。

如果选择模板加载修复，测试必须断言 dlink 初始化顺序：

```js
assert.match(patchedWebRuntime, /__jsbradgeInstallGodotDlinkAbiAliases\(wasmImports,origExports\)/);
assert.match(patchedWebRuntime, /__jsbradgeInstallGodotWasmEhTags\(wasmImports\)/);
assert.match(patchedWebRuntime, /var jsbradgeLoadDylibsPromise=loadDylibs\(\)/);
```

如果选择平台能力声明修复，测试必须断言 `WebAssembly.Table.set` 接收到的是 `null` 或真实 wasm function，不允许普通 JS noop。

- [ ] **Step 4: 实现单一修复**

只修改 Step 2 选中的路径，不顺手改其它平台或 UI 逻辑。

- [ ] **Step 5: 验证微信包**

Run:

```powershell
npm.cmd run test:wechat-minigame-package
npm.cmd run test:wechat-host
npm.cmd run test:godot-web-minigame-template
```

Expected: 三个命令通过。微信 DevTools 人工验收需确认：无红色启动报错，篮球场景显示，点击发球走 Godot 输入事件，业务逻辑仍来自 TS 资源。

## Task 6: 回归四平台包边界

**Files:**
- Modify only if regression found: platform package scripts or validation tests.

- [ ] **Step 1: 构建微信包**

Run:

```powershell
npm.cmd run test:wechat-minigame-package
```

Expected: 微信包通过自动校验，`project.config.json` 使用用户配置 appid 或环境变量 appid，`deviceOrientation` 为 `landscape`。

- [ ] **Step 2: 构建抖音包**

Run:

```powershell
npm.cmd run test:douyin-minigame-package
```

Expected: 抖音包通过自动校验，篮球场景和 TS 资源边界不回退。

- [ ] **Step 3: 构建 Windows**

Run:

```powershell
npm.cmd run test:godot-windows-embedded-export
```

Expected: Windows 导出通过；V8/QuickJS runtime 选择证据保留。

- [ ] **Step 4: 构建 Android**

Run:

```powershell
npm.cmd run test:godot-android-embedded-export
```

Expected: Android 导出通过；V8 目标证据保留，真机/模拟器人工验收另行记录。

## Task 7: 更新最终审计状态

**Files:**
- Modify: `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- Modify: `docs/project/final-commercial-acceptance-index.md`
- Modify: `docs/project/current-commercial-acceptance-manual.md`

- [ ] **Step 1: 更新审计报告**

将结论改为：

```markdown
微信 Godot Web runtime 已通过 Puerts 对齐整改后，才可恢复“微信商业闭合”状态。若 Task 5 未完成或人工验收未通过，则报告必须保留阻塞项，不能声明最终商业级。
```

- [ ] **Step 2: 更新人工验收文档**

增加微信启动错误验收项：

```markdown
### 微信 Runtime 启动验收

1. 打开微信开发者工具并清理缓存。
2. 导入 `godot-js-bridge-demo/build/wechatgame`。
3. 控制台不得出现 `WebAssembly.Table.set()`、`reportUndefinedSymbols`、`loadDylibs` 红色错误。
4. 日志应包含 `adapter-installed`、`webassembly-instantiate-passed`、`godot-dylib-load-all-passed` 或等价成功事件。
5. 点击屏幕后篮球发射方向朝向球框，且不是 host adapter 直接操控业务逻辑。
```

- [ ] **Step 3: 运行最终文档门禁**

Run:

```powershell
npm.cmd run test:current-commercial-puerts-audit
npm.cmd run test:commercial-acceptance-index
npm.cmd run test:commercial-final-current-state-regression
```

Expected: 全部通过；如果微信仍未人工通过，最终报告保留阻塞状态。

---

## 自检清单

- 本计划没有把当前微信错误当作单点补丁处理。
- 每个 runtime patch 都必须登记分类。
- 所有新增诊断都不得改变 dlink 失败语义。
- 只有完成 Task 5 自动和人工验收后，才能恢复微信商业闭合结论。
- iOS/macOS 仍不纳入当前商业验收范围，但不能影响 Windows/Android/微信/抖音证据。
