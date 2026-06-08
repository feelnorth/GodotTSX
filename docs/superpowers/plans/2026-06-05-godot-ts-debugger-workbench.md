# Godot TS 调试工作台 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `JsBradge TS` 编辑器面板从单一 JSON 输出推进到可用于商业开发的 TS 调试工作台。

**Architecture:** 继续复用 `addons/jsbradge_editor`，不新增运行时协议，不复制游戏业务逻辑。面板只调用 `JsBradgeRuntime` 已公开的 `jsbradge-debug-v1` API，把 snapshot 拆成脚本实例、断点、console、diagnostics、debug hits、变量快照等可读区域。

**Tech Stack:** Godot 4.6.2 GDScript EditorPlugin、JsBradgeRuntime GDExtension、Node.js 静态门禁、Godot headless 面板加载验证、中文文档。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖调试工作台分栏、脚本实例列表、断点表、Console、Diagnostics、Debug Hits、Variables 与 Raw Snapshot。

**验收边界：** 已通过 `npm run test:godot-ts-debugger-editor-panel` 和 `npm run test:godot-ts-commercial-dev-workflow`；不声明源码级全 IDE 调试器或跨 runtime Inspector 一致性闭合。

---

## 文件结构

- Modify: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`
  - 新增脚本实例列表、断点列表、分栏输出、清除断点、选中实例变量检查和状态栏。
- Modify: `godot-js-bridge-demo/tests/headless_editor_debugger_panel_validation.gd`
  - 验证工作台核心方法存在，可实例化。
- Modify: `tests/godot-editor-debugger-panel-regression.cjs`
  - 静态门禁要求 `TabContainer`、`ItemList`、`clear_debug_breakpoint`、`clear_debug_breakpoints`、`scriptRecords`、`runtimeHealth`、`_populate_snapshot` 等关键能力。
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
  - 更新人工验收步骤，明确分栏和断点表验收。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 更新本阶段闭合状态，保留源码行级调试边界。

---

### Task 1: 扩展失败门禁

**Files:**
- Modify: `tests/godot-editor-debugger-panel-regression.cjs`
- Modify: `godot-js-bridge-demo/tests/headless_editor_debugger_panel_validation.gd`

- [x] **Step 1: 静态门禁新增工作台结构**

要求面板源码包含：
- `TabContainer`
- `ItemList`
- `clear_debug_breakpoint`
- `clear_debug_breakpoints`
- `scriptRecords`
- `runtimeHealth`
- `_populate_snapshot`
- `_render_console_entries`
- `_render_diagnostics`
- `_render_debug_hits`
- `_inspect_selected_script`

- [x] **Step 2: headless 门禁新增方法检查**

要求面板实例存在：
- `_populate_snapshot`
- `_render_console_entries`
- `_render_diagnostics`
- `_render_debug_hits`
- `_inspect_selected_script`
- `_on_clear_breakpoints_pressed`

- [x] **Step 3: 运行门禁确认当前实现不满足**

```powershell
npm run test:godot-editor-debugger-panel
```

预期：在实现前失败。

---

### Task 2: 实现调试工作台 UI

**Files:**
- Modify: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`

- [x] **Step 1: 新增状态栏和脚本实例列表**

面板刷新 snapshot 后显示：
- protocol version
- backend kind/engine
- paused/step 状态
- runtime health dispatch/failed dispatch 计数
- `scriptRecords` 中每个 TS instance 的 handle、className、sourcePath、nodePath

- [x] **Step 2: 新增断点表和清除动作**

面板显示 `breakpoints`，并支持：
- 设置断点后刷新表格
- 清除选中断点，调用 `clear_debug_breakpoint`
- 清空断点，调用 `clear_debug_breakpoints`

- [x] **Step 3: 新增输出分栏**

用 `TabContainer` 显示：
- Summary
- Console
- Diagnostics
- Debug Hits
- Variables
- Raw Snapshot

- [x] **Step 4: 新增选中脚本变量快照**

选中脚本实例后点击变量快照，调用：

```gdscript
runtime.call("inspect_debug_variables", {
	"handle": handle,
	"className": class_name,
	"sourcePath": source_path,
	"nodePath": node_path
})
```

并输出到 Variables 分栏。

---

### Task 3: 文档和验证

**Files:**
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`

- [x] **Step 1: 更新人工验收**

人工验收必须检查底部面板存在脚本列表、断点表、console、diagnostics、debug hits、variables 分栏。

- [x] **Step 2: 运行验证**

```powershell
npm run test:godot-ts-debugger-editor-panel
npm run test:godot-ts-editor-debugger-commercial
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

预期：全部 exit code 0。

- [x] **Step 3: 提交推送**

```powershell
git add godot-js-bridge-demo/addons/jsbradge_editor godot-js-bridge-demo/tests/headless_editor_debugger_panel_validation.gd tests/godot-editor-debugger-panel-regression.cjs docs/project docs/superpowers/plans/2026-06-05-godot-ts-debugger-workbench.md
git commit -m "feat: improve godot ts debugger workbench"
git push origin main:master
```

---

## 自检

- 工作台只消费 runtime 协议，不实现游戏业务。
- 不把当前能力表述为 QuickJS 源码行级调试器。
- 不把 iOS/macOS、V8/JSC 写成已闭合。
