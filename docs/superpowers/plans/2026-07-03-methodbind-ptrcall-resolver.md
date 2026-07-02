# MethodBind Ptrcall Resolver Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将阶段 4 从“已登记 MethodBind 热点元数据”推进到“运行时能通过 Godot GDExtension API 解析真实 `GDExtensionMethodBindPtr`，并可由自动门禁证明 resolved 数量”。

**Architecture:** 生成器继续从 Full API Registry 和 typed fast path report 产出热点元数据。native registry 在登记热点后调用 `gdextension_interface::classdb_get_method_bind(class, method, hash)` 解析真实 MethodBind 指针，保存 resolved 状态和失败原因；`JsBradgeRuntime` 暴露只读诊断报告，Godot headless 验证读取报告作为运行时证据。本轮不把所有调用立即改成 `object_method_bind_ptrcall`，避免一次性替换影响四端稳定性。

**Tech Stack:** Node.js CJS 测试与生成器、Godot C++ GDExtension、Godot headless GDScript 验证、Superpowers TDD 门禁。

---

## File Structure

| 文件 | 职责 |
| --- | --- |
| `tests/godot-methodbind-ptrcall-resolver-regression.cjs` | 静态 RED/GREEN 门禁，证明 native registry 存在真实 resolver、诊断 API 和审计字段 |
| `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_resolver_validation.gd` | Godot headless 运行时验证，要求 MethodBind 热点 resolved 数量大于 0 且首批 6 个热点均解析成功 |
| `tests/run-godot-methodbind-ptrcall-resolver-validation.cjs` | 启动 Godot headless 验证脚本并检查无 ERROR/SCRIPT ERROR |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | 为热点元数据增加 `method_bind`、`resolution_error`、resolver/report API |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` | 使用 `gdextension_interface::classdb_get_method_bind` 解析真实 MethodBind 指针并生成诊断报告 |
| `native/jsbradge_runtime/core/jsbradge_runtime.h` | 暴露 `get_methodbind_ptrcall_report()` |
| `native/jsbradge_runtime/core/jsbradge_runtime.cpp` | 绑定并转发 MethodBind ptrcall 诊断报告 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 审计报告区分热点元数据、resolver 入口和运行时验证脚本 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 防止审计报告回退成“resolved=0 但仍声称完成” |
| `package.json` | 新增并接入 `test:godot-methodbind-ptrcall-resolver` |

---

### Task 1: RED 静态与运行时门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-resolver-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_resolver_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-resolver-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

新增 `tests/godot-methodbind-ptrcall-resolver-regression.cjs`，断言 C++ registry 里出现这些真实 resolver 证据：

```js
assert.match(registryHeader, /GDExtensionMethodBindPtr method_bind/);
assert.match(registryHeader, /resolve_methodbind_ptrcall_hotspot/);
assert.match(registryHeader, /get_methodbind_ptrcall_report/);
assert.match(registryCpp, /classdb_get_method_bind/);
assert.match(registryCpp, /methodbind_ptrcall_report/);
assert.match(runtimeHeader, /get_methodbind_ptrcall_report/);
assert.match(runtimeCpp, /ClassDB::bind_method\(D_METHOD\("get_methodbind_ptrcall_report"\)/);
assert.match(audit, /methodBindResolverEntrypoint=true/);
```

- [ ] **Step 2: 写 Godot headless 运行时失败测试**

新增 `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_resolver_validation.gd`：

```gdscript
extends SceneTree

func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame
	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if String(report.get("schemaVersion", "")) != "jsbradge-methodbind-ptrcall-v1":
		printerr("methodbind_ptrcall_schema_invalid:%s" % JSON.stringify(report))
		quit(1)
		return
	if int(report.get("hotspotCount", 0)) < 6:
		printerr("methodbind_ptrcall_hotspot_count_invalid:%s" % JSON.stringify(report))
		quit(1)
		return
	if int(report.get("resolvedHotspotCount", 0)) < 6:
		printerr("methodbind_ptrcall_resolved_count_invalid:%s" % JSON.stringify(report))
		quit(1)
		return
	var unresolved: Array = report.get("unresolvedHotspots", [])
	if unresolved.size() != 0:
		printerr("methodbind_ptrcall_unresolved:%s" % JSON.stringify(report))
		quit(1)
		return
	print("methodbind_ptrcall_resolver_validation_passed resolved=%d" % int(report.get("resolvedHotspotCount", 0)))
	quit(0)
```

- [ ] **Step 3: 写 Node runner 并接入脚本**

新增 `tests/run-godot-methodbind-ptrcall-resolver-validation.cjs`，复用现有 Godot 查找规则，执行：

```powershell
Godot --headless --path godot-js-bridge-demo --script res://tests/headless_methodbind_ptrcall_resolver_validation.gd
```

在 `package.json` 增加：

```json
"test:godot-methodbind-ptrcall-resolver": "npm run test:godot-methodbind-ptrcall-hotspot && node tests/godot-methodbind-ptrcall-resolver-regression.cjs && node tests/run-godot-methodbind-ptrcall-resolver-validation.cjs"
```

- [ ] **Step 4: 运行 RED**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-resolver
```

Expected: FAIL，原因是 registry 还没有真实 MethodBind resolver 和 runtime report API。

---

### Task 2: 实现 MethodBind resolver 与报告

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.cpp`

- [ ] **Step 1: registry 结构增加真实指针与错误**

`JsBradgeMethodBindPtrcallHotspot` 增加：

```cpp
GDExtensionMethodBindPtr method_bind = nullptr;
const char *resolution_error = nullptr;
```

`JsBradgeTypedBindingRegistry` 增加：

```cpp
bool resolve_methodbind_ptrcall_hotspot(JsBradgeMethodBindPtrcallHotspot &hotspot);
Dictionary get_methodbind_ptrcall_report() const;
```

- [ ] **Step 2: 实现 resolver**

在 `register_methodbind_ptrcall_hotspot()` 中复制热点，调用 `resolve_methodbind_ptrcall_hotspot(resolved_hotspot)` 后再写入 map。resolver 使用：

```cpp
resolved_hotspot.method_bind = ::godot::gdextension_interface::classdb_get_method_bind(
    StringName(resolved_hotspot.class_name)._native_ptr(),
    StringName(resolved_hotspot.member_name)._native_ptr(),
    resolved_hotspot.member_id);
resolved_hotspot.methodbind_resolved = resolved_hotspot.method_bind != nullptr;
```

如果 class/member/hash 无效，设置 `resolution_error` 为稳定字符串。

- [ ] **Step 3: 实现诊断报告**

`get_methodbind_ptrcall_report()` 返回：

```cpp
{
  schemaVersion: "jsbradge-methodbind-ptrcall-v1",
  hotspotCount,
  resolvedHotspotCount,
  unresolvedHotspotCount,
  hotspots: [{ member, className, memberName, kind, methodHash, argumentCount, returnKind, resolved, error }],
  unresolvedHotspots: [...]
}
```

- [ ] **Step 4: runtime 暴露报告**

`JsBradgeRuntime` 增加并绑定：

```cpp
Dictionary get_methodbind_ptrcall_report() const;
ClassDB::bind_method(D_METHOD("get_methodbind_ptrcall_report"), &JsBradgeRuntime::get_methodbind_ptrcall_report);
```

实现中直接 `return typed_binding_registry.get_methodbind_ptrcall_report();`。

- [ ] **Step 5: 运行 GREEN**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-resolver
```

Expected: PASS，Godot 输出包含 `methodbind_ptrcall_resolver_validation_passed resolved=6` 或更高。

---

### Task 3: 审计报告与总门禁接入

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `package.json`
- Generate: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 审计报告新增 resolver 字段**

审计报告增加：

```md
- methodBindResolverEntrypoint=true
- methodBindRuntimeValidationScript=true
- MethodBind resolver 已接入真实 GDExtension `classdb_get_method_bind`；本轮仍不声明所有调用已经切到 `object_method_bind_ptrcall` dispatch。
```

- [ ] **Step 2: 接入高性能门禁**

把 `npm run test:godot-methodbind-ptrcall-resolver` 接入 `test:high-performance-commercial-next` 和 `test:full-commercial-framework-v2`。

- [ ] **Step 3: 运行验证**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-resolver
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。若 C++ 改动导致 native artifact freshness gate 失败，需要重编 Windows/Android native runtime 后再跑 `npm.cmd run test:native-runtime-build-toolchain`。

---

## Self-Review

- Spec coverage: 本计划只闭合阶段 4 的真实 MethodBind resolver 与运行时证据，不声明完整 ptrcall dispatch 已完成。
- Placeholder scan: 无 TBD/TODO/稍后实现。
- Type consistency: `get_methodbind_ptrcall_report`、`resolve_methodbind_ptrcall_hotspot`、`methodBindResolverEntrypoint` 在测试、C++、审计中命名一致。
