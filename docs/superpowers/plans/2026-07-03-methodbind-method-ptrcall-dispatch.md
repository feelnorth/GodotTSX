# MethodBind 方法 ptrcall Dispatch 实施计划

> **执行要求：** 按 Superpowers 流程执行；优先使用 `superpowers:subagent-driven-development`，不可用时使用 `superpowers:executing-plans`，并逐项更新复选框状态。

**目标：** 将 MethodBind 热点从“只解析 metadata”推进到“方法调用命中真实 `object_method_bind_ptrcall`”，本轮覆盖 `Object.get_instance_id` 与 `RigidBody3D.apply_central_impulse` 两类方法。

**架构：** 继续沿用 generated typed binding 作为完整通用 API 主干；对已登记为热点的 Godot 方法，在 native registry 内通过 typed method id 查到 MethodBind metadata，并直接调用 Godot GDExtension `object_method_bind_ptrcall`。本轮只声明两个已实测方法热点，不声明全量 method ptrcall 完成。

**技术栈：** Godot GDExtension C++、JsBradge typed ABI、Godot headless runtime validation、Node.js 静态回归门禁。

---

## 文件职责

- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：实现方法热点的 ptrcall 调度逻辑、错误返回、统计计数。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_method_dispatch_validation.gd`：运行时验证 `typed.object.call` 对两个方法热点真实命中 ptrcall。
- `tests/godot-methodbind-ptrcall-method-dispatch-regression.cjs`：静态验证 C++、审计文案和门禁脚本没有退回“只 miss 不 dispatch”。
- `tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs`：执行 Godot headless 验证脚本。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs`：更新最终审计报告，明确方法热点覆盖边界。
- `package.json`：新增方法 dispatch 门禁，并纳入高性能门禁聚合。

---

### Task 1: RED 门禁

**文件：**
- 新增：`tests/godot-methodbind-ptrcall-method-dispatch-regression.cjs`
- 新增：`godot-js-bridge-demo/tests/headless_methodbind_ptrcall_method_dispatch_validation.gd`
- 新增：`tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs`
- 修改：`package.json`

- [x] **步骤 1：写静态失败测试**

创建 `tests/godot-methodbind-ptrcall-method-dispatch-regression.cjs`，检查：

```js
#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));
const audit = read("docs/project/full-commercial-framework-final-audit.md");

assert.match(registryCpp, /is_int_no_arg_method_hotspot/);
assert.match(registryCpp, /is_void_vector3_method_hotspot/);
assert.match(registryCpp, /methodPtrcallDispatchCount/);
assert.match(registryCpp, /Object\.get_instance_id/);
assert.match(registryCpp, /RigidBody3D\.apply_central_impulse/);
assert.match(registryCpp, /object_method_bind_ptrcall\(\s*hotspot->method_bind/);
assert.doesNotMatch(registryCpp, /ptrcall_dispatch_miss_count\s*\+=\s*1;\s*return false;\s*}\s*bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get/);

assert.equal(
  packageJson.scripts["test:godot-methodbind-ptrcall-method-dispatch"],
  "node tests/godot-methodbind-ptrcall-method-dispatch-regression.cjs && node tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-method-dispatch/,
);

assert.match(audit, /Object\.get_instance_id/);
assert.match(audit, /RigidBody3D\.apply_central_impulse/);
assert.match(audit, /methodPtrcallDispatchCount/);

console.log("godot_methodbind_ptrcall_method_dispatch_regression_passed");
```

- [x] **步骤 2：写运行时失败测试**

创建 `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_method_dispatch_validation.gd`，通过 `typed.object.call` 调用 `methodId=3000` 和 `methodId=3001`，并验证 `methodPtrcallDispatchCount >= 2`。

- [x] **步骤 3：写 runner**

创建 `tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs`，复用现有 Godot headless runner 模式，运行上一步脚本，并检查输出包含 `methodbind_ptrcall_method_dispatch_validation_passed`。

- [x] **步骤 4：运行 RED**

运行：

```powershell
node tests/godot-methodbind-ptrcall-method-dispatch-regression.cjs
node tests/run-godot-methodbind-ptrcall-method-dispatch-validation.cjs
```

预期：旧实现应失败，失败原因是方法热点尚未真实 dispatch。

---

### Task 2: 实现方法热点 ptrcall

**文件：**
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [x] **步骤 1：增加热点分类 helper**

新增：

```cpp
bool is_int_no_arg_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.return_kind) == "int" &&
      hotspot.argument_count == 0 &&
      has_text(hotspot.method_bind_name);
}

bool is_void_vector3_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.return_kind) == "void" &&
      hotspot.argument_count == 1 &&
      has_text(hotspot.method_bind_name);
}
```

- [x] **步骤 2：扩展 dispatch ready 统计**

`is_dispatch_ready_hotspot` 中，当 hotspot 是上述两个方法类型时，要求 `hotspot.method_bind != nullptr`。

- [x] **步骤 3：实现 `Object.get_instance_id`**

在 `try_call_methodbind_ptrcall_method` 内：
- 通过 `method_id` 找 hotspot；
- 参数数量必须为 0；
- resolve object handle；
- 通过 `object_method_bind_ptrcall(hotspot->method_bind, handle->native_ptr->_owner, nullptr, &ret)` 获取返回值；
- 将返回值写入 `JsBradgeTypedReturnKind::INT`；
- 增加 `hotspot->dispatch_count` 与 `method_ptrcall_dispatch_count`。

- [x] **步骤 4：实现 `RigidBody3D.apply_central_impulse`**

在 `try_call_methodbind_ptrcall_method` 内：
- 参数数量必须为 1；
- 使用 `JsBradgeTypedValueCodec::decode_vector3` 解码；
- resolve object handle；
- 通过 `object_method_bind_ptrcall(hotspot->method_bind, handle->native_ptr->_owner, ptrcall_args, nullptr)` 调用；
- 增加 `hotspot->dispatch_count` 与 `method_ptrcall_dispatch_count`。

- [x] **步骤 5：运行 GREEN**

运行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-method-dispatch
```

预期：静态门禁和 Godot headless 运行时门禁均通过。

---

### Task 3: 审计与聚合门禁

**文件：**
- 修改：`tools/full-commercial-framework-audit/generate-final-audit.cjs`
- 修改：`package.json`

- [x] **步骤 1：更新审计文案**

审计报告必须明确：
- 已实测 property 热点：`Node3D.position` getter/setter；
- 已实测 method 热点：`Object.get_instance_id`、`RigidBody3D.apply_central_impulse`；
- 非热点 typed API 仍走 generated typed native thunk；
- 不声明全量 method/property 都已切到 ptrcall。

- [x] **步骤 2：纳入聚合门禁**

`test:godot-methodbind-ptrcall-dispatch` 必须执行：

```json
"npm run test:godot-methodbind-ptrcall-resolver && node tests/godot-methodbind-ptrcall-dispatch-regression.cjs && node tests/run-godot-methodbind-ptrcall-dispatch-validation.cjs && npm run test:godot-methodbind-ptrcall-method-dispatch"
```

- [x] **步骤 3：运行聚合验证**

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

### Task 4: 原生产物与提交

**文件：**
- C++ 变更要求重建对应生成的原生产物。

- [x] **步骤 1：重建 Windows / Android QuickJS / Android V8 原生产物**

运行项目已记录的 SCons 构建命令或 `test:native-runtime-build-toolchain` 对应的构建流程。

- [x] **步骤 2：运行 freshness / toolchain 门禁**

运行：

```powershell
npm.cmd run test:native-runtime-build-toolchain
```

预期：exit 0。

- [ ] **步骤 3：提交推送**

运行：

```powershell
git status --short
git add <changed files>
git commit -m "feat: dispatch methodbind ptrcall methods"
git push origin codex/full-commercial-framework
```

预期：commit and push succeed。
