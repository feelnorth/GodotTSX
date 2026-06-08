# Godot TS 编辑器调试商业化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不依赖 iOS/macOS 设备、不声明 V8/JSC 已实装的前提下，继续补齐 Godot 侧 TS 商业开发体验：source map 诊断定位、runtime console、编辑器补全/跳转、调试协议基础能力。

**Architecture:** 延续现有 `JsBradgeScriptLanguage`、`JsBradgeRuntime`、`QuickJsRuntime`、Godot headless 验收与 Node 静态门禁。小游戏平台仍使用宿主 JS VM；本计划只强化编辑器/Windows/Android 内嵌 QuickJS-ng 开发链路，不引入 fallback/demo 路线。

**Tech Stack:** Godot 4.6.2 GDExtension C++、QuickJS-ng、TypeScript bundle manifest、Node.js 回归测试、Godot headless 验收、中文 Superpowers 文档。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 source map 诊断定位、runtime console、编辑器补全/lookup、调试协议基础能力与 Godot headless 编辑器调试验收。

**验收边界：** 已通过 `npm run test:godot-ts-editor-debugger-commercial` 和 `npm run test:godot-ts-commercial-dev-workflow`；不声明 V8/JSC 后端、iOS/macOS 平台证据或完整 Inspector 级调试一致性已闭合。

---

## 文件结构

- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h/.cpp`
  - 增强异常标准化、stack frame line/column 解析、console 捕获缓冲读取。
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h/.cpp`
  - 暴露 console entries、debug breakpoint registry、debug protocol snapshot。
- Modify: `native/jsbradge_runtime/src/jsbradge_script_language.cpp`
  - 补齐基础补全、lookup、public annotations、documentation 支持。
- Create: `tests/native-source-map-console-regression.cjs`
  - 静态门禁：要求 source map identity、stack frame 解析、console capture 接口存在。
- Create: `tests/native-editor-language-services-regression.cjs`
  - 静态门禁：要求补全、lookup、annotation/documentation 不是空实现。
- Create: `tests/native-debug-protocol-regression.cjs`
  - 静态门禁：要求 breakpoint/debug protocol snapshot 接口存在。
- Create: `godot-js-bridge-demo/tests/headless_editor_debugger_commercial_validation.gd`
  - Godot headless 验收 console、diagnostics、debug protocol snapshot。
- Create: `tests/run-godot-editor-debugger-commercial-validation.cjs`
  - 运行 headless 验收。
- Modify: `package.json`
  - 新增分项门禁和聚合门禁。
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
  - 更新本阶段闭合与仍未闭合边界。
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`
  - 增加人工验收步骤。

---

### Task 1: Source Map 与 Runtime Console 门禁

**Files:**
- Create: `tests/native-source-map-console-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态失败门禁**

新增 `tests/native-source-map-console-regression.cjs`，检查：
- `QuickJsRuntime::parse_stack_frames` 不再只写 0 行列。
- 异常包含 `sourceMapIdentity`。
- QuickJS bootstrap 注入 `console.log/warn/error`。
- runtime 暴露 `get_recent_console_entries`。

- [x] **Step 2: 挂载 npm 脚本**

新增：

```json
"test:native-source-map-console": "node tests/native-source-map-console-regression.cjs"
```

- [x] **Step 3: 运行并确认失败**

```powershell
npm run test:native-source-map-console
```

预期：当前实现缺少 console capture 和 stack line/column 解析，失败。

---

### Task 2: 实现 Source Map Identity 与 Console Capture

**Files:**
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: QuickJS 增加 console buffer API**

新增 `inject_console_capture()` 与 `drain_console_entries()`；初始化后注入 `globalThis.__jsbradgeConsoleEntries` 和 console 方法。

- [x] **Step 2: stack frame 解析 line/column**

解析 QuickJS 常见栈格式中的 `file:line:column`，写入 `sourcePath`、`sourceMapIdentity`、`line`、`column`。

- [x] **Step 3: runtime 暴露 console entries**

新增 `get_recent_console_entries()`，并在 `get_runtime_snapshot()` 中包含 `recentConsoleEntries`。

- [x] **Step 4: 运行门禁**

```powershell
npm run test:native-source-map-console
```

预期：PASS。

---

### Task 3: 编辑器语言服务门禁

**Files:**
- Create: `tests/native-editor-language-services-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态失败门禁**

检查 `_complete_code()` 产出 `@jsbradge`、生命周期方法、Godot/TS 常用符号；`_lookup_code()` 返回 `LOOKUP_RESULT_CLASS` 或文档结果；`_supports_documentation()` 返回 true；`_get_public_annotations()` 非空。

- [x] **Step 2: 挂载 npm 脚本**

```json
"test:native-editor-language-services": "node tests/native-editor-language-services-regression.cjs"
```

- [x] **Step 3: 运行并确认失败**

```powershell
npm run test:native-editor-language-services
```

预期：当前空实现失败。

---

### Task 4: 实现编辑器补全、Lookup 与 Annotation

**Files:**
- Modify: `native/jsbradge_runtime/src/jsbradge_script_language.cpp`

- [x] **Step 1: 补齐 completion options**

提供 `@jsbradge class/manifest/runtime/owner/exports/lifecycle`、`start/update/physicsUpdate/input/dispose`、`Godot`、`console` 等补全项。

- [x] **Step 2: 补齐 lookup**

对 `@jsbradge`、`Godot`、`console`、生命周期方法返回可读说明和 source path。

- [x] **Step 3: 补齐 public annotations/documentation**

返回 `@jsbradge` annotation 列表，并声明支持 documentation。

- [x] **Step 4: 运行门禁**

```powershell
npm run test:native-editor-language-services
```

预期：PASS。

---

### Task 5: Debug Protocol 基础能力门禁

**Files:**
- Create: `tests/native-debug-protocol-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态失败门禁**

检查 runtime 提供 `set_debug_breakpoint`、`clear_debug_breakpoint`、`clear_debug_breakpoints`、`get_debug_protocol_snapshot`，并在 snapshot 里包含 breakpoints、diagnostics、consoleEntries、backend。

- [x] **Step 2: 挂载 npm 脚本**

```json
"test:native-debug-protocol": "node tests/native-debug-protocol-regression.cjs"
```

- [x] **Step 3: 运行并确认失败**

```powershell
npm run test:native-debug-protocol
```

预期：当前无 breakpoint registry，失败。

---

### Task 6: 实现 Debug Protocol Snapshot

**Files:**
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 增加 breakpoint registry**

以 `sourcePath:line:column` 为 key 存储断点字典，支持设置、清除单个、清空全部。

- [x] **Step 2: 增加 protocol snapshot**

返回：
- `protocolVersion=jsbradge-debug-v1`
- `backend`
- `breakpoints`
- `recentDiagnostics`
- `recentConsoleEntries`
- `runtimeHealth`

- [x] **Step 3: 运行门禁**

```powershell
npm run test:native-debug-protocol
```

预期：PASS。

---

### Task 7: Godot Headless 商业调试验收

**Files:**
- Create: `godot-js-bridge-demo/tests/headless_editor_debugger_commercial_validation.gd`
- Create: `tests/run-godot-editor-debugger-commercial-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 写 headless 验收脚本**

场景加载 `editor_commercial_runtime_demo.tscn`，设置断点，触发 TS `start/update/debug_probe`，检查 console entries、diagnostics、debug protocol snapshot。

- [x] **Step 2: 写 Node runner**

沿用现有 Godot discovery pattern，执行 headless 脚本并匹配 `editor_debugger_commercial_validation_passed`。

- [x] **Step 3: 挂载脚本并运行**

```powershell
npm run test:godot-editor-debugger-commercial
```

预期：PASS。

---

### Task 8: 聚合门禁、文档与提交推送

**Files:**
- Modify: `package.json`
- Modify: `docs/project/godot-side-commercial-readiness-audit.md`
- Modify: `docs/project/godot-ts-commercial-dev-workflow-manual-acceptance.md`

- [x] **Step 1: 新增聚合门禁**

```json
"test:godot-ts-editor-debugger-commercial": "npm run test:native-source-map-console && npm run test:native-editor-language-services && npm run test:native-debug-protocol && npm run test:godot-editor-debugger-commercial"
```

- [x] **Step 2: 更新中文文档**

明确本阶段已闭合：source map 诊断基础、runtime console、语言服务基础、debug protocol snapshot。明确仍未闭合：完整断点暂停/单步/变量树 UI、iOS/macOS 设备验收、V8/JSC 实装。

- [x] **Step 3: 最终验证**

```powershell
npm run test:godot-ts-editor-debugger-commercial
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

- [x] **Step 4: 提交并推送**

```powershell
git add native/jsbradge_runtime/src package.json tests godot-js-bridge-demo/tests docs/project docs/superpowers/plans
git commit -m "feat: commercialize godot ts editor debugger"
git push origin main:master
```

---

## 自检

- 不把 V8/JSC 写成已实装。
- 不把 iOS/macOS 写成已验收。
- 不把 debug protocol snapshot 夸大成完整断点单步调试器。
- 不引入小游戏侧业务 fallback 或重绘逻辑。
