# MethodBind Profile Ptrcall 闭合实施计划

> **执行要求：** 按 Superpowers 流程执行；优先使用 `superpowers:subagent-driven-development`，不可用时使用 `superpowers:executing-plans`，并逐项更新复选框状态。

**目标：** 将当前 `profilePtrcallCandidates` 中 8 个热点全部纳入真实 `object_method_bind_ptrcall` 运行时命中：`Node3D.position`、`Object.get_instance_id`、`RigidBody3D.apply_central_impulse`、`Node3D.look_at`、`RigidBody3D.linear_velocity`、`CharacterBody3D.velocity`、`Node.add_child`、`Node.get_node`。

**架构：** 继续以 generated typed binding 作为完整 typed API 主干；MethodBind ptrcall 只作为 profile 热点性能路径。实现必须参考 godot-cpp 生成代码的 ABI：Object 参数传 `&object->_owner`，Object 返回用 `GodotObject *` 后取 binding，bool 通过 `PtrToArg<bool>::encode`，enum 通过 `int64_t` 编码。本计划只闭合当前 profile，不声明全量 MethodBind 或所有 Godot API 都走 ptrcall。

**技术栈：** Godot GDExtension C++、godot-cpp ptrcall ABI、JsBradge typed value/object handle、Godot headless runtime validation、Node.js 静态回归门禁。

---

## 文件职责

- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：实现剩余 profile 方法热点的 ptrcall dispatch。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_profile_closure_validation.gd`：运行时验证 8 个 profile 热点全部命中并且对象参数/返回语义正确。
- `tests/godot-methodbind-ptrcall-profile-closure-regression.cjs`：静态验证 C++ 使用正确 ABI helper，不退回手写单点硬编码。
- `tests/run-godot-methodbind-ptrcall-profile-closure-validation.cjs`：执行 Godot headless 验证脚本。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs`：更新最终审计，明确“当前 profile 闭合”与“非 profile 不声明 ptrcall”。
- `package.json`：新增 profile closure 门禁并纳入 `test:godot-methodbind-ptrcall-dispatch`。

---

### Task 1：RED 门禁

**文件：**
- 新增：`tests/godot-methodbind-ptrcall-profile-closure-regression.cjs`
- 新增：`godot-js-bridge-demo/tests/headless_methodbind_ptrcall_profile_closure_validation.gd`
- 新增：`tests/run-godot-methodbind-ptrcall-profile-closure-validation.cjs`
- 修改：`package.json`

- [ ] **步骤 1：写静态失败测试**

静态测试要求：

- C++ 包含 `is_void_vector3_vector3_bool_method_hotspot`、`is_void_node_bool_int_method_hotspot`、`is_object_nodepath_method_hotspot` 三类 profile helper。
- C++ `try_call_methodbind_ptrcall_method` 中调用 `object_method_bind_ptrcall(hotspot->method_bind, ...)`。
- Object 参数使用 `GDExtensionObjectPtr` / `&_owner` 编码，不允许把 `Node *` 直接当 Object ptrcall 参数传入。
- Object 返回使用 `GodotObject *` 后经 `internal::get_object_instance_binding` 转回 C++ 对象。
- 审计文档包含 `profilePtrcallDispatchClosed=true` 和 8 个已闭合 profile 名称。

- [ ] **步骤 2：写运行时失败测试**

Godot headless 脚本创建 `JsBradgeRuntime`、`Node3D`、`Node`、child `Node`、`RigidBody3D`、`CharacterBody3D`，依次通过 `typed.object.call` / typed property API 命中 8 个 profile：

- `Object.get_instance_id`
- `RigidBody3D.apply_central_impulse`
- `Node3D.position` getter/setter
- `Node3D.look_at`
- `RigidBody3D.linear_velocity` getter/setter
- `CharacterBody3D.velocity` getter/setter
- `Node.add_child`
- `Node.get_node`

运行时断言：

- `methodPtrcallDispatchCount >= 6`
- `propertyPtrcallDispatchCount >= 6`
- 每个 profile hotspot 的 `dispatchCount >= 1`
- `Node.add_child` 后 parent 能找到 child
- `Node.get_node` 返回 typed object handle，并对应 child instance id

- [ ] **步骤 3：运行 RED**

运行：

```powershell
node tests/godot-methodbind-ptrcall-profile-closure-regression.cjs
node tests/run-godot-methodbind-ptrcall-profile-closure-validation.cjs
```

预期：当前代码失败，因为剩余 3 个 method profile 会 miss 回 typed thunk，`methodPtrcallDispatchCount` 不足，静态 helper 也不存在。

---

### Task 2：实现剩余 profile 方法 ptrcall

**文件：**
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **步骤 1：新增 profile helper**

新增 helper：

- `is_void_vector3_vector3_bool_method_hotspot`：对应 `Node3D.look_at`
- `is_void_node_bool_int_method_hotspot`：对应 `Node.add_child`
- `is_object_nodepath_method_hotspot`：对应 `Node.get_node`

- [ ] **步骤 2：扩展 dispatch ready**

`is_dispatch_ready_hotspot()` 对 8 个 profile 都必须返回 `method_bind != nullptr` 或 accessor bind 存在。

- [ ] **步骤 3：实现 `Node3D.look_at`**

按 godot-cpp ABI：

```cpp
int8_t use_model_front_encoded;
PtrToArg<bool>::encode(use_model_front, &use_model_front_encoded);
const GDExtensionConstTypePtr ptrcall_args[3] = { &target, &up, &use_model_front_encoded };
```

- [ ] **步骤 4：实现 `Node.add_child`**

按 godot-cpp ABI：

```cpp
GDExtensionObjectPtr child_owner = child->native_ptr->_owner;
int8_t force_readable_name_encoded;
PtrToArg<bool>::encode(force_readable_name, &force_readable_name_encoded);
int64_t internal_encoded = internal_raw;
const GDExtensionConstTypePtr ptrcall_args[3] = { &child_owner, &force_readable_name_encoded, &internal_encoded };
```

- [ ] **步骤 5：实现 `Node.get_node`**

按 godot-cpp ABI：

```cpp
NodePath path;
GodotObject *ret = nullptr;
const GDExtensionConstTypePtr ptrcall_args[1] = { &path };
object_method_bind_ptrcall(..., ptrcall_args, &ret);
Object *bound = reinterpret_cast<Object *>(internal::get_object_instance_binding(ret));
```

返回值编码为 `OBJECT_HANDLE`，class id 为 `JSB_CLASS_NODE` / `1001`。

- [ ] **步骤 6：运行 GREEN**

运行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-profile-closure
```

预期：静态门禁和 Godot headless 运行时门禁通过。

---

### Task 3：审计与聚合门禁

**文件：**
- 修改：`tools/full-commercial-framework-audit/generate-final-audit.cjs`
- 修改：`docs/project/full-commercial-framework-final-audit.md`
- 修改：`package.json`

- [ ] **步骤 1：更新审计文案**

审计必须明确：

- `profilePtrcallDispatchClosed=true`
- 当前 8 个 profile 热点全部有运行时 dispatch 证据
- 非 profile typed API 仍走 generated typed native thunk 或 generic Variant path
- 不声明全量 MethodBind ptrcall 完成

- [ ] **步骤 2：纳入聚合门禁**

`test:godot-methodbind-ptrcall-dispatch` 追加执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-profile-closure
```

- [ ] **步骤 3：完整验证**

运行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

预期：全部 exit 0。

---

### Task 4：原生产物与提交

**文件：**
- 修改：Windows / Android 原生产物（如 C++ 变更要求 freshness gate）

- [ ] **步骤 1：重建 Windows / Android QuickJS / Android V8 原生产物**

运行项目已记录的 SCons 构建命令，刷新 Windows release/debug、Android arm64 QuickJS、Android arm64/x86_64 V8。

- [ ] **步骤 2：运行 freshness 门禁**

运行：

```powershell
npm.cmd run test:native-runtime-build-toolchain
```

预期：exit 0。

- [ ] **步骤 3：提交推送**

运行：

```powershell
git add <changed files>
git commit -m "feat: close methodbind ptrcall profile dispatch"
git push origin codex/full-commercial-framework
```

预期：提交和推送成功，工作区干净。

---

## 边界

- 本计划闭合的是当前 `profilePtrcallCandidates=8`，不是全部 `typedFastPathMembers`。
- Object 参数和返回必须按 godot-cpp ptrcall ABI 实现，不能用视觉或样例现象推断。
- `Node.add_child` 第三参来自 Godot enum，typed ABI 以 int 编码；运行时不接受任意 Variant 对象冒充 enum。
- 若任何运行时测试出现 Godot `ERROR` 或 `SCRIPT ERROR`，不得继续提交。
