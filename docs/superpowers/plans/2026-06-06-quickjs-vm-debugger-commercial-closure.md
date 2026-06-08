# QuickJS VM Debugger Commercial Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 `quickjs-vm-step-debugger` 从“基础 VM hook 能力”推进为可审计的商业调试器闭环，并明确哪些能力可以自动验收、哪些仍不能宣称等同完整 QuickJS VM Inspector。

**Architecture:** 继续使用现有 QuickJS-ng GDExtension debug hook，不引入小游戏侧重绘、不改变 TS 业务归属。优先补齐 VM pause 的协议证据：调用栈、source map 回源、变量树来源、断点策略矩阵和恢复语义；无法从 QuickJS-ng 当前 hook 拿到的真实 VM 局部变量要在协议中明确标注为不可用，不能伪装成完整局部变量树。

**Tech Stack:** Godot 4.6 GDExtension C++、QuickJS-ng debug hook、GDScript headless validation、Node.js 回归测试、Superpowers TDD。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖 QuickJS VM pause 调用栈、变量树来源标注、断点策略矩阵、编辑器调试协议边界与商业边界文档更新。

**验收边界：** 已通过 `npm run test:godot-quickjs-vm-debugger`、`npm run test:godot-ts-debugger-boundary-controls`、`npm run test:godot-ts-editor-debugger-commercial`、`npm run test:commercial`、`npm run test:godot-ts-commercial-dev-workflow`；不声明 iOS/macOS、V8/JSC 真实目标证据闭合。

---

## 文件结构

- `native/jsbradge_runtime/src/jsbradge_runtime.cpp`
  - 负责把 QuickJS VM pause、异常 stack、变量快照和 ScriptLanguage debug snapshot 组合成 `jsbradge-debug-v1` 协议。
- `native/jsbradge_runtime/src/jsbradge_runtime.h`
  - 若新增 helper 方法，在这里声明。
- `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`
  - 真实 Godot headless 验证 VM step、源码行 step、源码行 breakpoint、调用栈和变量树协议。
- `tests/native-quickjs-vm-debugger-strategy-regression.cjs`
  - 静态防回退门禁，保证 VM 调试协议字段和策略不被删。
- `tests/quickjs-vm-debug-hook-regression.cjs`
  - 商业边界文档门禁，保证已完成能力和未闭合能力描述一致。
- `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs`
  - 商业边界生成器。
- `docs/project/commercial-acceptance-boundary.json`
  - 生成的机器可读商业边界。
- `docs/project/commercial-acceptance-boundary.md`
  - 生成的人工可读商业边界。

---

### Task 1: VM Pause 调用栈协议

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`
- Modify: `tests/native-quickjs-vm-debugger-strategy-regression.cjs`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 写失败测试**

在 `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd` 的第一次 VM step pause 后增加断言：

```gdscript
var vm_call_stack: Array = debug_hit.get("callStack", [])
if vm_call_stack.size() < 2:
	printerr("quickjs_vm_debugger_call_stack_too_shallow:%s" % JSON.stringify(debug_hit))
	quit(1)
	return
var top_frame: Dictionary = vm_call_stack[0]
if String(top_frame.get("sourceMapIdentity", "")).is_empty() or int(top_frame.get("generatedLine", 0)) <= 0:
	printerr("quickjs_vm_debugger_call_stack_frame_mapping_invalid:%s" % JSON.stringify(top_frame))
	quit(1)
	return
if String(debug_hit.get("callStackCompleteness", "")) != "quickjs-exception-stack":
	printerr("quickjs_vm_debugger_call_stack_completeness_missing:%s" % JSON.stringify(debug_hit))
	quit(1)
	return
```

在 `tests/native-quickjs-vm-debugger-strategy-regression.cjs` 增加静态断言：

```js
assert.match(runtimeSource, /callStackCompleteness/);
assert.match(runtimeSource, /quickjs-exception-stack/);
assert.match(runtimeSource, /quickjs\.get_last_error\(\)/);
```

- [x] **Step 2: 验证 RED**

Run:

```powershell
npm run test:native-quickjs-vm-debugger-strategy
npm run test:godot-quickjs-vm-debugger
```

Expected: 至少一个失败，原因是 VM pause `debugHit` 还没有 `callStack/callStackCompleteness`。

- [x] **Step 3: 最小实现**

在 `JsBradgeRuntime::dispatch_behaviour_event()` 处理 VM pause 的分支中读取 `quickjs.get_last_error()`。如果 last error 含 `stackFrames`，复制到 `vm_hit["callStack"]`，并标注：

```cpp
Dictionary vm_error = quickjs.get_last_error();
if (vm_error.has("stackFrames") && Variant(vm_error["stackFrames"]).get_type() == Variant::ARRAY) {
  Array stack_frames = vm_error["stackFrames"];
  if (!stack_frames.is_empty()) {
    vm_hit["callStack"] = stack_frames.duplicate(true);
    vm_hit["callStackCompleteness"] = "quickjs-exception-stack";
    vm_hit["exceptionMessage"] = String(vm_error.get("message", ""));
  }
}
```

在 `make_debug_snapshot_from_pause()` 中，如果 `hit["callStack"]` 是非空数组，优先使用它生成 `frames`，同时保留 `selectedFrameIndex=0`。

- [x] **Step 4: 验证 GREEN**

Run:

```powershell
npm run test:native-quickjs-vm-debugger-strategy
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-quickjs-vm-debugger
```

Expected: 三条命令全部通过。

---

### Task 2: VM 变量树来源与完整性协议

**Files:**
- Modify: `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`
- Modify: `tests/native-script-language-debugger-regression.cjs`
- Modify: `native/jsbradge_runtime/src/jsbradge_runtime.cpp`

- [x] **Step 1: 写失败测试**

在 VM pause 后检查 `variables` 和 `scopeTree` 必须标注来源：

```gdscript
var vm_variables: Dictionary = dispatch.get("variables", {})
if String(vm_variables.get("vmLocalVariables", "")) != "unavailable":
	printerr("quickjs_vm_debugger_vm_locals_availability_missing:%s" % JSON.stringify(vm_variables))
	quit(1)
	return
if String(vm_variables.get("variableCompleteness", "")) != "ts-instance-snapshot":
	printerr("quickjs_vm_debugger_variable_completeness_missing:%s" % JSON.stringify(vm_variables))
	quit(1)
	return
```

- [x] **Step 2: 验证 RED**

Run:

```powershell
npm run test:godot-quickjs-vm-debugger
```

Expected: 失败，提示 `vmLocalVariables` 或 `variableCompleteness` 缺失。

- [x] **Step 3: 最小实现**

在 `inspect_debug_variables()` 成功返回时增加：

```cpp
if (!result.has("variableCompleteness")) {
  result["variableCompleteness"] = "ts-instance-snapshot";
}
if (!result.has("vmLocalVariables")) {
  result["vmLocalVariables"] = "unavailable";
}
```

在 `make_debug_snapshot_from_pause()` 的 `scope_tree` scope 中加 `completeness` 字段，避免编辑器 UI 把 TS instance snapshot 误判为 VM locals。

- [x] **Step 4: 验证 GREEN**

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-quickjs-vm-debugger
npm run test:godot-ts-editor-debugger-commercial
```

Expected: 全部通过。

---

### Task 3: VM 断点策略矩阵

**Files:**
- Modify: `tests/native-quickjs-vm-debugger-strategy-regression.cjs`
- Modify: `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.h`

- [x] **Step 1: 写失败测试**

要求 VM breakpoint 支持以下策略字段并在 `set_debug_breakpoint()` 结果中回显：

```gdscript
var strategy_breakpoint := {
	"sourcePath": String(source_line_step_hit.get("sourceMapIdentity", source_line_step_hit.get("mappedSourcePath", ""))),
	"line": int(source_line_step_hit.get("mappedLine", 0)),
	"column": int(source_line_step_hit.get("mappedColumn", 0)),
	"enabled": true,
	"pauseOnHit": true,
	"hitCondition": 2,
	"vmHookRequired": true
}
```

第一次 dispatch 不暂停，`recentDebugHits` 记录 pending；第二次 dispatch 暂停，`debugHit.hitCount == 2`。

- [x] **Step 2: 验证 RED**

Run:

```powershell
npm run test:godot-quickjs-vm-debugger
```

Expected: 如果 VM hook hit condition 矩阵不完整，测试失败。

- [x] **Step 3: 最小实现**

复用 `QuickJsRuntime::should_pause_for_debug_hook_event()` 已有 `hitCondition/hitCount` 逻辑，补齐 pending hit 的记录或测试缺失字段；不得绕过 VM hook 到生命周期断点。

- [x] **Step 4: 验证 GREEN**

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-quickjs-vm-debugger
npm run test:godot-ts-debugger-boundary-controls
```

Expected: 全部通过。

---

### Task 4: 商业边界更新与最终门禁

**Files:**
- Modify: `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs`
- Modify: `tests/quickjs-vm-debug-hook-regression.cjs`
- Generated: `docs/project/commercial-acceptance-boundary.json`
- Generated: `docs/project/commercial-acceptance-boundary.md`
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll`
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll`
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so`

- [x] **Step 1: 写边界测试**

在 `tests/quickjs-vm-debug-hook-regression.cjs` 中要求边界原因包含：

```js
assert.match(pending.reason, /VM pause 调用栈/);
assert.match(pending.reason, /变量树来源/);
assert.match(pending.reason, /断点策略矩阵/);
```

- [x] **Step 2: 更新边界生成器**

将 `quickjs-vm-step-debugger.reason` 改为描述已具备：

- VM pause 调用栈来自 QuickJS exception stack。
- 变量树来源和完整性已标注。
- TS 源码行 VM breakpoint 与 hitCondition 基础矩阵已验证。

仍保留未闭合：没有 QuickJS 原生 locals 对象枚举、没有 V8 inspector 级能力。

- [x] **Step 3: 生成文档并验证**

Run:

```powershell
node tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs
npm run test:quickjs-vm-debug-hook
npm run test:commercial-acceptance-boundary
```

Expected: 全部通过。

- [x] **Step 4: 重编 release 产物**

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
$env:ANDROID_HOME='C:\Users\Administrator\AppData\Local\Android\Sdk'
python -m SCons -C native/jsbradge_runtime target=template_release platform=android arch=arm64 ndk_version=26.2.11394342 godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
```

Expected: Windows release DLL 与 Android arm64 SO 生成成功。

- [x] **Step 5: 跑总门禁**

Run:

```powershell
npm run test:godot-quickjs-vm-debugger
npm run test:godot-ts-debugger-boundary-controls
npm run test:godot-ts-editor-debugger-commercial
npm run test:commercial
npm run test:godot-ts-commercial-dev-workflow
git diff --check
```

Expected: 全部通过。

- [x] **Step 6: 提交推送**

Run:

```powershell
git add docs/superpowers/plans/2026-06-06-quickjs-vm-debugger-commercial-closure.md docs/project/commercial-acceptance-boundary.json docs/project/commercial-acceptance-boundary.md tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs tests/quickjs-vm-debug-hook-regression.cjs tests/native-quickjs-vm-debugger-strategy-regression.cjs godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd native/jsbradge_runtime/src/jsbradge_runtime.cpp native/jsbradge_runtime/src/jsbradge_runtime.h native/jsbradge_runtime/src/quickjs_runtime.cpp native/jsbradge_runtime/src/quickjs_runtime.h godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so
git commit -m "feat: enrich quickjs vm debugger protocol"
git push origin main:master
```

Expected: 提交和推送成功，工作区干净。

---

## 自检

- 本计划不声明 iOS/macOS 设备验收完成。
- 本计划不声明 V8/JSC 后端已实装。
- 本计划不把 TS instance snapshot 伪装成 QuickJS VM 原生 locals。
- 本计划每个代码行为都有先失败后通过的测试路径。
