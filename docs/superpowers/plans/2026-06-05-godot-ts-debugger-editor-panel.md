# Godot TS 调试器编辑器面板 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把已完成的 `jsbradge-debug-v1` runtime 调试协议接入 Godot 编辑器插件面板，让商业项目开发者能在编辑器内查看 runtime、断点、暂停状态、console、diagnostics、变量快照。

**Architecture:** 新增 `addons/jsbradge_editor` Godot EditorPlugin。插件只做编辑器操作层，不承接游戏业务逻辑；它通过选中节点或当前场景查找 `JsBradgeRuntime`，调用 runtime 已公开的调试 API。当前面板是协议操作面板，不声明为完整 IDE 源码级调试器。

**Tech Stack:** Godot 4.6.2 GDScript EditorPlugin、JsBradgeRuntime GDExtension、Node.js 静态回归测试、Godot headless 脚本解析验收、中文文档。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 `addons/jsbradge_editor` 编辑器插件、底部调试面板、runtime 调试 API 调用和 Godot headless 面板加载验收。

**验收边界：** 已通过 `npm run test:godot-ts-debugger-editor-panel` 和 `npm run test:godot-ts-editor-debugger-commercial`；面板只消费 runtime 协议，不承接游戏业务逻辑。

---

## 文件结构

- Create: `godot-js-bridge-demo/addons/jsbradge_editor/plugin.cfg`
  - Godot 插件清单。
- Create: `godot-js-bridge-demo/addons/jsbradge_editor/plugin.gd`
  - 注册/移除 bottom panel。
- Create: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`
  - 调试器面板 UI 和 runtime API 调用。
- Create: `tests/godot-editor-debugger-panel-regression.cjs`
  - 静态门禁：插件清单、面板、协议 API、边界文案必须存在。
- Create: `godot-js-bridge-demo/tests/headless_editor_debugger_panel_validation.gd`
  - Godot headless 加载插件脚本和面板脚本，验证可实例化和核心方法存在。
- Create: `tests/run-godot-editor-debugger-panel-validation.cjs`
  - 执行 headless 解析验收。
- Modify: `package.json`
  - 新增 `test:godot-editor-debugger-panel` 和聚合门禁。
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
  - 增加人工验收步骤。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 更新编辑器 UI 面板闭合状态。

---

### Task 1: 写编辑器插件失败门禁

**Files:**
- Create: `tests/godot-editor-debugger-panel-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态门禁**

检查 `plugin.cfg`、`plugin.gd`、`jsbradge_debugger_panel.gd` 存在，并包含：
- `EditorPlugin`
- `add_control_to_bottom_panel`
- `get_debug_protocol_snapshot`
- `set_debug_breakpoint`
- `pause_debugger`
- `resume_debugger`
- `step_debugger`
- `inspect_debug_variables`
- `recentConsoleEntries`
- `recentDiagnostics`
- `生命周期边界调试`

- [x] **Step 2: 挂载脚本并确认失败**

```powershell
npm run test:godot-editor-debugger-panel
```

预期：插件还不存在，失败。

---

### Task 2: 实现 EditorPlugin 与调试面板

**Files:**
- Create: `godot-js-bridge-demo/addons/jsbradge_editor/plugin.cfg`
- Create: `godot-js-bridge-demo/addons/jsbradge_editor/plugin.gd`
- Create: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`

- [x] **Step 1: 插件清单**

注册插件名 `JsBradge TS Debugger`，脚本 `plugin.gd`。

- [x] **Step 2: 插件入口**

`plugin.gd` 在 `_enter_tree()` 创建 panel 并 `add_control_to_bottom_panel(panel, "JsBradge TS")`，在 `_exit_tree()` 移除并释放。

- [x] **Step 3: 面板功能**

面板提供：
- runtime 路径输入和自动查找按钮。
- 刷新 snapshot。
- sourcePath/eventType/line/column/pauseOnHit 断点设置。
- pause/resume/step。
- inspect variables。
- console、diagnostics、debug hits 文本展示。

---

### Task 3: Godot Headless 插件解析验收

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_editor_debugger_panel_validation.gd`
- Create: `tests/run-godot-editor-debugger-panel-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: headless 加载脚本**

验证 `plugin.gd`、`jsbradge_debugger_panel.gd` 可 load，panel 可 instantiate，且方法存在。

- [x] **Step 2: 挂载并运行**

```powershell
npm run test:godot-editor-debugger-panel
```

预期：PASS。

---

### Task 4: 聚合门禁、文档、提交推送

**Files:**
- Modify: `package.json`
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`

- [x] **Step 1: 聚合门禁**

新增：

```json
"test:godot-ts-debugger-editor-panel": "npm run test:godot-editor-debugger-panel && npm run test:godot-ts-debugger-boundary-controls"
```

- [x] **Step 2: 最终验证**

```powershell
npm run test:godot-ts-debugger-editor-panel
npm run test:godot-ts-editor-debugger-commercial
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

- [x] **Step 3: 提交推送**

```powershell
git add godot-js-bridge-demo/addons/jsbradge_editor godot-js-bridge-demo/tests tests package.json docs/project docs/superpowers/plans
git commit -m "feat: add godot ts debugger editor panel"
git push origin main:master
```

---

## 自检

- 面板只调用 runtime API，不复制业务逻辑。
- 不声明源码级 QuickJS 调试器已完成。
- 不触碰微信/抖音业务渲染和输入链路。
