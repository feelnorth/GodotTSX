# MethodBind Object Handle 签名族实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 MethodBind::ptrcall 通用签名族扩展到 Godot Object handle 参数/返回值和 enum-as-int 参数，删除 `Node.add_child`、`Node.get_node` 的手写 ptrcall 分支。

**Architecture:** analyzer 从真实 Godot Full API Registry 自动识别 Object/enum ABI 安全候选；generator 在 hotspot metadata 中写入 return/argument class id；native runtime 用 typed handle store 解析 Object 参数并绑定 Object 返回值；Godot headless 验证真实 dispatch 命中。

**Tech Stack:** Node.js 生成器与回归测试、Godot GDExtension C++、Godot headless runtime validation、中文 Superpowers 文档。

---

## 文件职责

- `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`：扩展 MethodBind 签名族候选筛选，纳入 Godot class 和 enum 参数。
- `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`：为 MethodBind hotspot metadata 生成 return/argument class id。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`：扩展 hotspot metadata 结构。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：实现 Object/enum 参数 decode、Object 返回 encode，并删除手写 Object 分支。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`：生成后的 hotspot metadata。
- `tests/godot-methodbind-ptrcall-object-handle-signature-family-regression.cjs`：静态 RED/GREEN 门禁。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_object_handle_signature_family_validation.gd`：Godot runtime RED/GREEN 门禁。
- `tests/run-godot-methodbind-ptrcall-object-handle-signature-family-validation.cjs`：运行 headless validation。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs`：输出 Object handle 签名族审计字段。
- `tests/full-commercial-framework-final-audit-regression.cjs`：锁定审计字段。
- `package.json`：新增并聚合本阶段门禁。

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-object-handle-signature-family-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_object_handle_signature_family_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-object-handle-signature-family-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

断言内容：

```js
assert.ok(report.methodBindSignatureFamilyCandidates.length > 9000);
assert.ok(candidateMembers.has("Node.add_child"));
assert.ok(candidateMembers.has("Node.get_node"));
assert.ok(candidateSignatures.has("method:void(Node,bool,enum::Node.InternalMode)"));
assert.ok(candidateSignatures.has("method:Node(NodePath)"));
assert.match(registryHeader, /return_class_id/);
assert.match(registryHeader, /argument_class_ids/);
assert.match(registryCpp, /decode_ptrcall_object_arg/);
assert.match(registryCpp, /encode_ptrcall_object_return/);
assert.doesNotMatch(registryCpp, /is_void_node_bool_int_method_hotspot/);
assert.doesNotMatch(registryCpp, /is_object_nodepath_method_hotspot/);
```

- [ ] **Step 2: 写运行时失败测试**

Godot headless 脚本创建 `Node` parent 和 child，调用：

```gdscript
typed.object.call(Node.add_child, [child, false, 0])
typed.object.call(Node.get_node, ["PtrcallObjectChild"])
```

断言：

- child 被加入 parent；
- `get_node` 返回 typed object handle；
- 返回 handle 可继续调用 `Object.get_instance_id`；
- `Node.add_child` 和 `Node.get_node` 的 hotspot `dispatchCount >= 1`；
- signature 分别是 `method:void(Node,bool,enum::Node.InternalMode)` 和 `method:Node(NodePath)`。

- [ ] **Step 3: 接入 package script**

新增：

```json
"test:godot-methodbind-ptrcall-object-handle-signature-family": "npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-methodbind-ptrcall-object-handle-signature-family-regression.cjs && node tests/run-godot-methodbind-ptrcall-object-handle-signature-family-validation.cjs"
```

追加到 `test:godot-methodbind-ptrcall-dispatch`。

- [ ] **Step 4: 运行 RED**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-object-handle-signature-family
```

Expected: 失败，原因是 Object/enum 未进入通用签名族、metadata 缺少 class id、runtime 仍保留手写分支。

## Task 2: analyzer 与 generator

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Regenerate: `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`
- Regenerate: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **Step 1: 扩展候选类型**

新增：

```js
function isMethodBindPtrcallObjectType(type) {
  return godotClasses.has(String(type || ""));
}

function isMethodBindPtrcallEnumType(type) {
  return /^enum::/.test(String(type || ""));
}
```

参数允许 value/object/enum，返回允许 void/Nil/value/object。

- [ ] **Step 2: 生成 class id metadata**

在 hotspot metadata 中新增：

```js
returnClassId: classIdForType(returnKind),
argumentClassIds: argumentTypes.map(classIdForType).slice(0, 3)
```

非 Object 类型 class id 为 0。

- [ ] **Step 3: 重新生成**

Run:

```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

Expected:

- `methodBindSignatureFamilyCandidates.length > 9000`
- `Node.add_child` 和 `Node.get_node` 出现在 generated metadata。

## Task 3: native runtime Object/enum 泛化

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: 扩展 hotspot 结构**

在 header 中增加固定容量：

```cpp
static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 3;
uint32_t return_class_id = 0;
uint32_t argument_class_ids[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS] = {0, 0, 0};
```

- [ ] **Step 2: 支持 enum-as-int**

runtime 把 `enum::...` 参数按 `int64_t` 解码，ptrcall slot 复用 int。

- [ ] **Step 3: 支持 Object 参数**

新增 `decode_ptrcall_object_arg()`：

- `OBJECT` 且 handle 为 0：传 `nullptr`；
- handle 非 0：通过 handle store resolve；
- 用 `Object::is_class(expected_type)` 校验继承关系；
- ptrcall 参数传 `GDExtensionObjectPtr`。

- [ ] **Step 4: 支持 Object 返回**

新增 `encode_ptrcall_object_return()`：

- `GDExtensionObjectPtr` 为 null：返回 class id 对应的空 object handle；
- 非 null：转回 `Object*`；
- 用 `jsbradge_typed_class_id_for_object()` 绑定真实 class id；
- 结果 kind 为 `OBJECT_HANDLE`。

- [ ] **Step 5: 删除手写 Object 分支**

移除：

- `is_void_node_bool_int_method_hotspot`
- `is_object_nodepath_method_hotspot`
- `try_call_methodbind_ptrcall_method()` 中对应两个手写分支

`Node.add_child`、`Node.get_node` 必须走 `dispatch_signature_family_methodbind_ptrcall()`。

- [ ] **Step 6: GREEN**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-object-handle-signature-family
```

Expected: exit 0。

## Task 4: 审计报告与聚合门禁

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Regenerate: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 增加审计字段**

输出：

```text
methodBindObjectHandleSignatureFamilyExpansion=true
methodBindObjectHandleSignatureFamilyCandidates=<number>
methodBindObjectHandleSignatureFamilyMembers=Node.add_child, Node.get_node
methodBindObjectHandleSignatureFamilyBoundary=...
```

- [ ] **Step 2: 聚合验证**

Run:

```powershell
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。

## Task 5: 提交推送

**Files:**
- All changed files

- [ ] **Step 1: 检查变更**

Run:

```powershell
git status --short
git diff --name-status
```

- [ ] **Step 2: 提交**

Run:

```powershell
git add docs/superpowers/specs/2026-07-04-methodbind-object-handle-signature-family-design.md docs/superpowers/plans/2026-07-04-methodbind-object-handle-signature-family.md tools/godot-typed-fast-path/analyze-typed-fast-path.cjs tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp tests/godot-methodbind-ptrcall-object-handle-signature-family-regression.cjs tests/run-godot-methodbind-ptrcall-object-handle-signature-family-validation.cjs godot-js-bridge-demo/tests/headless_methodbind_ptrcall_object_handle_signature_family_validation.gd tools/full-commercial-framework-audit/generate-final-audit.cjs tests/full-commercial-framework-final-audit-regression.cjs docs/project/full-commercial-framework-final-audit.md package.json .generated/godot-typed-fast-path/godot-typed-fast-path-report.json
git commit -m "perf: expand methodbind object handle signature families"
git push origin codex/full-commercial-framework
```

## 边界

- 不新增 PAPI fallback。
- 不新增微信/抖音/篮球特调。
- 不在平台侧写游戏业务。
- 不把 Variant/Array/Dictionary/Callable/Signal/RID/PackedArray/vararg 伪装成本阶段完成。
- 不声明全量 MethodBind ptrcall 完成。
