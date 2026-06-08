# Godot TS 生命周期边界调试 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已完成 `jsbradge-debug-v1` snapshot 的基础上，补齐可执行的生命周期边界调试能力：断点命中记录、暂停/继续/单步控制、TS 实例变量快照。

**Architecture:** 不伪装成 QuickJS 源码级 debugger。断点以 `sourcePath + eventType + line/column` 为元数据命中条件，在 Godot 生命周期事件 dispatch 边界暂停；变量通过 QuickJS 中已注册的 TS class instance 公开字段快照读取；协议快照持续暴露 backend、breakpoints、hits、pause state、variables、diagnostics、console。

**Tech Stack:** Godot 4.6.2 GDExtension C++、QuickJS-ng、Node.js 静态门禁、Godot headless 验收、中文 Superpowers 文档。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖生命周期边界断点、暂停/继续/单步、TS 实例变量快照与 Godot headless 验收。

**验收边界：** 已通过 `npm run test:godot-ts-debugger-boundary-controls` 和 `npm run test:godot-ts-editor-debugger-commercial`；该能力是 Godot 生命周期边界调试，不等同完整 QuickJS/V8 Inspector。

---

## 文件结构

- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h/.cpp`
  - 增加 TS 实例变量 inspect helper。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h/.cpp`
  - 增加 pause/resume/step、breakpoint hit、变量快照、debugger state。
- Create: `tests/native-debug-boundary-controls-regression.cjs`
  - 静态门禁：断点命中、暂停、继续、step、变量快照接口必须存在。
- Create: `godot-js-bridge-demo/tests/headless_editor_debug_boundary_controls_validation.gd`
  - Godot headless 验收：设置断点、命中暂停、读取变量、继续、step。
- Create: `tests/run-godot-editor-debug-boundary-controls-validation.cjs`
  - 执行 Godot headless 验收。
- Modify: `package.json`
  - 新增分项与聚合门禁。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 更新边界调试闭合状态。
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
  - 增加人工验收步骤。

---

### Task 1: 写边界调试失败门禁

**Files:**
- Create: `tests/native-debug-boundary-controls-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态门禁**

检查 runtime 具备：
- `pause_debugger`
- `resume_debugger`
- `step_debugger`
- `inspect_debug_variables`
- `recent_debug_hits`
- `debuggerPaused`
- `pauseReason`
- `stepMode`
- `check_debug_breakpoint_hit`

- [x] **Step 2: 挂载脚本**

```json
"test:native-debug-boundary-controls": "node tests/native-debug-boundary-controls-regression.cjs"
```

- [x] **Step 3: 运行并确认失败**

```powershell
npm run test:native-debug-boundary-controls
```

预期：当前 runtime 还没有这些接口，失败。

---

### Task 2: QuickJS 增加变量快照 Helper

**Files:**
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 在 bootstrap 增加 `__jsbradgeNativeDebugInspect`**

读取 `__jsbradgeNativeInstances[handle]` 的公开字段，过滤 function，返回 JSON 可序列化值。

- [x] **Step 2: runtime 通过 `quickjs.call_function()` 读取变量**

新增 `inspect_debug_variables(query)`，返回 `variables`、`handle`、`className`。

---

### Task 3: Runtime 增加暂停/继续/单步边界控制

**Files:**
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 增加状态字段**

`debugger_paused`、`debug_step_mode`、`debug_pause_reason`、`recent_debug_hits`。

- [x] **Step 2: 增加控制方法**

`pause_debugger(reason)`、`resume_debugger()`、`step_debugger()`。

- [x] **Step 3: dispatch 前检查断点**

当 breakpoint `enabled=true` 且 `sourcePath` 与 payload 匹配，并且 `eventType` 为空或匹配当前事件时，记录 hit；若 `pauseOnHit=true`，则设置暂停并返回 `{ ok:true, paused:true }`，不执行 TS 方法。

- [x] **Step 4: step 模式**

`step_debugger()` 解除当前暂停并设置下一次生命周期事件暂停一次。

---

### Task 4: Godot Headless 验收

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_editor_debug_boundary_controls_validation.gd`
- Create: `tests/run-godot-editor-debug-boundary-controls-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 写 headless 脚本**

流程：
1. 打开 `editor_commercial_runtime_demo.tscn`。
2. 找到真实 TS handle。
3. 设置 `pauseOnHit=true` 的 start 断点。
4. dispatch start，确认返回 paused。
5. inspect variables，确认可读到 `startCount`。
6. resume。
7. dispatch start，确认 TS 执行且 `startCount` 增长。
8. step。
9. dispatch update，确认再次 paused。

- [x] **Step 2: 写 Node runner 并挂载**

```json
"test:godot-editor-debug-boundary-controls": "node tests/run-godot-editor-debug-boundary-controls-validation.cjs"
```

---

### Task 5: 聚合门禁、文档、提交推送

**Files:**
- Modify: `package.json`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`

- [x] **Step 1: 新增聚合门禁**

```json
"test:godot-ts-debugger-boundary-controls": "npm run test:native-debug-boundary-controls && npm run test:godot-editor-debug-boundary-controls"
```

- [x] **Step 2: 最终验证**

```powershell
npm run test:godot-ts-debugger-boundary-controls
npm run test:godot-ts-editor-debugger-commercial
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

- [x] **Step 3: 提交推送**

```powershell
git add native/jsbradge_runtime/src package.json tests godot-js-bridge-demo/tests docs/project docs/superpowers/plans
git commit -m "feat: add godot ts debug boundary controls"
git push origin main:master
```

---

## 自检

- 不声明源码级 QuickJS 单步调试器已完成。
- 不把生命周期边界调试说成完整 IDE 调试器。
- 不引入微信/抖音业务重绘或平台直连业务输入。
