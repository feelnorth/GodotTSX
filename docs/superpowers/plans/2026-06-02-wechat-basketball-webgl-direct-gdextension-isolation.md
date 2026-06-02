# 微信篮球 WebGL Direct GDExtension 隔离执行记录

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复微信篮球 Godot WebGL direct 包误加载原生 GDExtension 的红错，并纠正商业矩阵旧状态。

**Architecture:** 编辑器/原生平台继续使用带 `JsBradgeRuntime` 的篮球场景；小游戏 Web 导出使用 Web 安全篮球场景，通过 `BridgeRuntime + JSGameManagerHost` 接入平台 JS 引擎。Web preset 排除 `.gdextension` 配置，避免 Godot Web/WASM 扫描原生扩展。

**Tech Stack:** Godot 4.6.2 Web export、WeChat DevTools runtime log、Node.js 回归测试、Superpowers 中文文档。

---

### Task 1: 复现与定因

**Files:**
- Read: `.generated-checks/wechat-devtools-runtime-log.json`
- Read: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Read: `godot-js-bridge-demo/addons/jsbradge_runtime/jsbradge_runtime.gdextension`

- [x] **Step 1: 读取 runtime 报告**

结论：`renderStrategy=godot-webgl-direct`、`godotStarted=true`、`godotRenderBlocked=false`、WebGL draw calls 和篮球 TS 事件存在。

- [x] **Step 2: 定位红错**

结论：Web/WASM 没有 `web.wasm32` GDExtension native library，但包内仍加载 `jsbradge_runtime.gdextension` 和 `JsBradgeRuntime` 节点。

### Task 2: 写隔离回归测试

**Files:**
- Create: `tests/web-minigame-native-runtime-isolation-regression.cjs`

- [x] **Step 1: 写失败测试**

测试要求：

- Web preset 排除 `addons/jsbradge_runtime/jsbradge_runtime.gdextension`。
- Web 导出篮球 profile 指向 `basketball_demo_web.tscn`。
- 编辑器原场景保留 `JsBradgeRuntime` 和 `JsScriptComponent`。
- Web 场景不引用 `JsBradgeRuntime`、`JsScriptComponent` 或 `js_script_component.gd`。
- Web 场景保留 `BridgeRuntime`、`JSGameManagerHost` 和空 `runtime_backend_path`。

- [x] **Step 2: 确认失败**

运行：

```bash
node tests/web-minigame-native-runtime-isolation-regression.cjs
```

结果：失败于缺少 `basketball_demo_web.tscn`。

### Task 3: 实现 Web 安全篮球场景

**Files:**
- Create: `godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn`
- Modify: `tests/run-godot-web-export.cjs`
- Modify: `godot-js-bridge-demo/export_presets.cfg`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `package.json`

- [x] **Step 1: 新增 Web 场景**

复制原篮球场景的视觉、物理和业务节点，移除原生 runtime 节点，仅保留平台 JS 引擎桥接路径。

- [x] **Step 2: 切换 Web 导出 profile**

篮球 Web export 使用：

```text
res://scenes/basketball/basketball_demo_web.tscn
```

- [x] **Step 3: 排除原生 GDExtension 配置**

Web preset `exclude_filter` 增加：

```text
addons/jsbradge_runtime/jsbradge_runtime.gdextension
```

- [x] **Step 4: 让微信包 manifest 与 Web 导出主场景一致**

微信 basketball profile 的 `godotMainScene` 切到 Web 安全场景。

### Task 4: 更新状态矩阵

**Files:**
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Generate: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `tests/commercial-renderer-acceptance-calibration-regression.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`

- [x] **Step 1: 纠正旧结论**

微信 Renderer 状态改为 `renderer-closed`，限定为微信篮球 direct runtime gate 已通过；最终商业仍未闭合。

- [x] **Step 2: 保留边界**

矩阵明确：最终商业闭合仍需 Puerts reference parity 证据和抖音 Renderer runtime 证据。

### Task 5: 验证

**Commands:**

```bash
node tests/web-minigame-native-runtime-isolation-regression.cjs
$env:JSBRADGE_WECHAT_PROFILE='basketball'; npm run test:godot-web-export
npm run test:wechat-basketball-final-acceptance
node tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs
node tests/mini-game-platform-commercial-matrix-regression.cjs
```

- [x] **Step 1: Web/minigame 原生 runtime 隔离测试通过**
- [x] **Step 2: Godot Web basketball 导出通过**
- [x] **Step 3: 微信 DevTools runtime gate 通过，GDExtension 红错消失**
- [x] **Step 4: 首次最终脚本停在 Puerts reference parity 证据目录缺失**
- [x] **Step 5: 补充 Puerts reference 采集脚本并完成最终验收**

新增 `node tools/wechat-reference-evidence/collect-reference-evidence.cjs --capture-devtools`：

- 复制 Puerts Unity 微信参考包到 `.generated-checks/puerts-reference/basketball-wechat-package`。
- 注入真实 `WECHAT_MINIGAME_APPID`。
- 打开微信开发者工具并采集截图。
- 使用 `godot-basketball-commercial` 截图门禁确认篮球画面和 Console 无红错。
- 写入 `.generated-checks/puerts-reference/basketball-wechat/{reference-evidence.json,runtime-log.json,screenshot.png}`。

最终运行：

```bash
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'; npm run test:wechat-basketball-final-acceptance
```

结果：通过，输出 `Puerts Basketball final WeChat direct-renderer acceptance passed.`。

当前可以声明微信篮球 Godot WebGL direct final acceptance 通过；仍不能把整个跨平台商业级方案标记为最终验收，下一步是抖音 Renderer runtime 证据与最终跨平台证据收口。
