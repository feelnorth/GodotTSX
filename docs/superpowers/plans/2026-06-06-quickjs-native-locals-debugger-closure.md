# QuickJS 原生 Locals 调试器闭环实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 QuickJS-ng VM debug hook 暂停点导出真实参数与局部变量只读快照，让 `quickjs-vm-step-debugger` 不再因为 “QuickJS 原生 locals 不可枚举” 被标记为当前平台商业阻塞。

**Architecture:** 扩展内置 QuickJS-ng 的 `JSDebugHookInfo`，在 hook 回调生命周期内提供当前 `JSStackFrame` 的 args/locals 快照；GDExtension 只复制成 Godot `Dictionary/Array`，不保留 QuickJS 内部指针。该能力只覆盖暂停瞬间的只读调试快照，不实现表达式求值、变量写回、V8 inspector 协议或 iOS/macOS 设备验收。

**Tech Stack:** QuickJS-ng C API patch、Godot 4.6 GDExtension C++、GDScript headless validation、Node.js regression tests、Superpowers TDD。

---

## 文件结构

- `native/jsbradge_runtime/third_party/quickjs-ng/quickjs.h`
  - 新增 `JSDebugLocalVariableInfo`，并在 `JSDebugHookInfo` 暴露 `local_variables/local_variable_count/native_locals_available/native_locals_completeness`。
- `native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c`
  - 在 `js_call_debug_hook()` 中从 `JSRuntime.current_stack_frame`、`JSFunctionBytecode.vardefs`、`arg_buf`、`var_buf` 构造只读 locals 快照，并在回调后释放临时字符串。
- `native/jsbradge_runtime/src/quickjs_runtime.cpp`
  - 将 hook info 的 locals 快照复制到 `debug_hook_event.nativeLocalVariables`，并更新 `quickjsVmDebugHook.localVariables` capability。
- `native/jsbradge_runtime/src/quickjs_runtime.h`
  - 如需 helper，声明 C++ 复制函数。
- `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`
  - 验证 VM pause 事件和 debugger protocol 都能看到真实原生 locals 快照。
- `tests/quickjs-vm-debug-hook-regression.cjs`
  - 静态验证 QuickJS-ng hook API 暴露 locals 快照结构。
- `tests/native-quickjs-vm-debugger-strategy-regression.cjs`
  - 静态验证 GDExtension 复制 `nativeLocalVariables`，且不再声明 locals 不可用。
- `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs`
  - 更新 `quickjs-vm-step-debugger` 当前平台闭合口径。
- `docs/project/commercial-acceptance-boundary.json`
  - 生成的机器可读商业边界。
- `docs/project/commercial-acceptance-boundary.md`
  - 生成的人可读商业边界。

---

### Task 1: RED - QuickJS hook API 暴露 locals 快照结构

**Files:**
- Modify: `tests/quickjs-vm-debug-hook-regression.cjs`
- Modify: `tests/native-quickjs-vm-debugger-strategy-regression.cjs`

- [ ] **Step 1: 写失败测试**

在 `tests/quickjs-vm-debug-hook-regression.cjs` 增加断言：

```js
assert.match(quickjsHeader, /typedef struct JSDebugLocalVariableInfo/);
assert.match(quickjsHeader, /const JSDebugLocalVariableInfo \*local_variables/);
assert.match(quickjsHeader, /int local_variable_count/);
assert.match(quickjsHeader, /native_locals_available/);
assert.match(quickjsSource, /build_debug_hook_local_variables/);
assert.match(quickjsSource, /JSStackFrame \*sf = ctx->rt->current_stack_frame/);
```

在 `tests/native-quickjs-vm-debugger-strategy-regression.cjs` 增加断言：

```js
assert.match(quickjsSource, /nativeLocalVariables/);
assert.match(quickjsSource, /nativeLocalsAvailable\"\] = true/);
assert.doesNotMatch(quickjsSource, /quickjs-ng-debug-hook-does-not-expose-frame-locals/);
```

- [ ] **Step 2: 运行 RED**

Run:

```powershell
npm run test:quickjs-vm-debug-hook
npm run test:native-quickjs-vm-debugger-strategy
```

Expected: 至少一个测试失败，原因是 QuickJS hook API 和 GDExtension 还没有暴露原生 locals。

---

### Task 2: GREEN - QuickJS-ng debug hook 构造只读 locals 快照

**Files:**
- Modify: `native/jsbradge_runtime/third_party/quickjs-ng/quickjs.h`
- Modify: `native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c`

- [ ] **Step 1: 最小实现**

在 `quickjs.h` 新增：

```c
typedef struct JSDebugLocalVariableInfo {
    const char *name;
    const char *scope;
    const char *value_preview;
    const char *value_type;
    int index;
    int value_available;
} JSDebugLocalVariableInfo;
```

并在 `JSDebugHookInfo` 加：

```c
const JSDebugLocalVariableInfo *local_variables;
int local_variable_count;
int native_locals_available;
const char *native_locals_completeness;
```

在 `quickjs.c` 增加 helper：

```c
static JSDebugLocalVariableInfo *build_debug_hook_local_variables(JSContext *ctx,
                                                                  JSFunctionBytecode *b,
                                                                  JSStackFrame *sf,
                                                                  int *count);
static void free_debug_hook_local_variables(JSContext *ctx,
                                            JSDebugLocalVariableInfo *locals,
                                            int count);
```

helper 只复制参数与局部变量的名称、scope、类型和安全预览；对对象/函数等非原始值使用 `value_available=0`，避免调试 hook 触发用户 getter 或复杂序列化。

- [ ] **Step 2: 运行 GREEN 静态测试**

Run:

```powershell
npm run test:quickjs-vm-debug-hook
```

Expected: PASS。

---

### Task 3: GREEN - GDExtension 复制 native locals 到调试协议

**Files:**
- Modify: `native/jsbradge_runtime/src/quickjs_runtime.cpp`
- Modify: `godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd`

- [ ] **Step 1: 写 Godot headless 失败测试**

将 `headless_quickjs_vm_debugger_validation.gd` 中对 locals capability 的断言改为：

```gdscript
if bool(local_variables_capability.get("nativeLocalsAvailable", false)) != true:
	printerr("quickjs_vm_debugger_native_locals_availability_invalid:%s" % JSON.stringify(local_variables_capability))
	quit(1)
	return
if String(local_variables_capability.get("nativeLocalsCompleteness", "")) != "args-and-locals-readonly-snapshot":
	printerr("quickjs_vm_debugger_native_locals_completeness_invalid:%s" % JSON.stringify(local_variables_capability))
	quit(1)
	return
var native_locals: Array = debug_hit.get("nativeLocalVariables", [])
if native_locals.is_empty():
	printerr("quickjs_vm_debugger_native_locals_missing:%s" % JSON.stringify(debug_hit))
	quit(1)
	return
```

- [ ] **Step 2: 运行 RED**

Run:

```powershell
npm run test:godot-quickjs-vm-debugger
```

Expected: FAIL，原因是 runtime 还没复制 `nativeLocalVariables` 或 capability 仍是 unavailable。

- [ ] **Step 3: 最小实现**

在 `QuickJsRuntime::record_debug_hook_event()` 中遍历 `info->local_variables`，复制为：

```cpp
Dictionary variable;
variable["name"] = local.name == nullptr ? String() : String(local.name);
variable["scope"] = local.scope == nullptr ? String() : String(local.scope);
variable["valuePreview"] = local.value_preview == nullptr ? String() : String(local.value_preview);
variable["valueType"] = local.value_type == nullptr ? String() : String(local.value_type);
variable["index"] = int64_t(local.index);
variable["valueAvailable"] = local.value_available != 0;
```

并写入：

```cpp
event["nativeLocalVariables"] = native_local_variables;
event["nativeLocalsAvailable"] = bool(info->native_locals_available != 0);
event["nativeLocalsCompleteness"] = info->native_locals_completeness == nullptr ? String() : String(info->native_locals_completeness);
```

在 `get_runtime_stats()` 中将 `localVariables` capability 改为：

```cpp
local_variables["nativeLocalsAvailable"] = true;
local_variables["nativeLocalsCompleteness"] = "args-and-locals-readonly-snapshot";
local_variables["commercialBlocker"] = "";
```

- [ ] **Step 4: 编译并运行 GREEN**

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
npm run test:godot-quickjs-vm-debugger
npm run test:native-quickjs-vm-debugger-strategy
```

Expected: 全部 PASS。

---

### Task 4: 商业边界更新

**Files:**
- Modify: `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs`
- Modify: `tests/commercial-acceptance-boundary-regression.cjs`
- Modify: `tests/commercial-final-acceptance-report-regression.cjs`
- Generated: `docs/project/commercial-acceptance-boundary.json`
- Generated: `docs/project/commercial-acceptance-boundary.md`

- [ ] **Step 1: 写失败测试**

要求 `quickjs-vm-step-debugger` 不再出现在 `notClosed`，并要求报告仍保留 iOS/macOS/V8/JSC 未闭合：

```js
assert.ok(!boundary.notClosed.some((entry) => entry.id === "quickjs-vm-step-debugger"));
assert.ok(boundary.notClosed.some((entry) => entry.id === "ios-device"));
assert.ok(boundary.notClosed.some((entry) => entry.id === "macos-runner"));
assert.ok(boundary.notClosed.some((entry) => entry.id === "v8-backend"));
assert.ok(boundary.notClosed.some((entry) => entry.id === "jsc-backend"));
```

- [ ] **Step 2: 运行 RED**

Run:

```powershell
npm run test:commercial-acceptance-boundary
npm run test:commercial-final-acceptance-report
```

Expected: FAIL，因为当前边界仍把 `quickjs-vm-step-debugger` 标记为未闭合。

- [ ] **Step 3: 最小实现并生成文档**

更新生成器，把 QuickJS VM step debugger 作为当前平台已闭合能力写入 `closedEvidence` 或 `automaticGates`；保留 `finalCommercialClosed=false`，原因仍是 iOS/macOS 设备验收与 V8/JSC 可选后端未实装。

Run:

```powershell
node tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs
npm run test:commercial-acceptance-boundary
npm run test:commercial-final-acceptance-report
```

Expected: 全部 PASS。

---

### Task 5: 产物重编与总门禁

**Files:**
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll`
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll`
- Modify: `godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so`

- [ ] **Step 1: 顺序重编产物**

Run:

```powershell
python -m SCons -C native/jsbradge_runtime target=template_debug platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
python -m SCons -C native/jsbradge_runtime target=template_release platform=windows godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
$env:ANDROID_HOME='C:\Users\Administrator\AppData\Local\Android\Sdk'
python -m SCons -C native/jsbradge_runtime target=template_release platform=android arch=arm64 ndk_version=26.2.11394342 godot_cpp_dir=../../.tools/godot-cpp custom_api_file=../../godot-js-bridge-demo/extension_api.json
```

Expected: 三个产物全部生成成功。

- [ ] **Step 2: 运行总门禁**

Run:

```powershell
npm run test:godot-quickjs-vm-debugger
npm run test:godot-ts-debugger-boundary-controls
npm run test:godot-ts-editor-debugger-commercial
npm run test:godot-ts-commercial-dev-workflow
npm run test:commercial
git diff --check
```

Expected: 全部 PASS。

---

### Task 6: 提交推送

**Files:**
- All files changed by Tasks 1-5.

- [ ] **Step 1: 提交**

Run:

```powershell
git status --short
git add docs/superpowers/plans/2026-06-06-quickjs-native-locals-debugger-closure.md native/jsbradge_runtime/third_party/quickjs-ng/quickjs.h native/jsbradge_runtime/third_party/quickjs-ng/quickjs.c native/jsbradge_runtime/src/quickjs_runtime.cpp godot-js-bridge-demo/tests/headless_quickjs_vm_debugger_validation.gd tests/quickjs-vm-debug-hook-regression.cjs tests/native-quickjs-vm-debugger-strategy-regression.cjs tests/commercial-acceptance-boundary-regression.cjs tests/commercial-final-acceptance-report-regression.cjs tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs docs/project/commercial-acceptance-boundary.json docs/project/commercial-acceptance-boundary.md godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so
git commit -m "feat: expose quickjs native locals debug snapshots"
git push origin main:master
```

Expected: 提交与推送成功，工作区干净。

---

## 自检边界

- 本计划不声明 iOS/macOS 设备验收完成。
- 本计划不实现 V8/JSC backend。
- 本计划不实现表达式求值、变量写回、watch expression 或 inspector 网络协议。
- 本计划只把 QuickJS VM 暂停点的 args/locals 只读快照从“不可用”推进到“当前平台可自动验证”。
