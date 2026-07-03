# MethodBind 签名族 ptrcall 基础闭环实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将当前按单个热点手写分支的 MethodBind ptrcall 推进为按签名族自动分发的基础能力，先闭合 `int()`、`String()`、`bool()`、`bool(StringName)` 等可证明 ABI 安全的基础方法族。

**Architecture:** typed fast-path analyzer 继续从真实 Godot API registry 产生候选；ptrcall generator 为候选写入签名族元数据；native runtime 通过签名族选择通用 MethodBind::ptrcall 编码/解码路径。现有特殊对象/Vector3/NodePath 热点保留，但新基础族不再按 API 名称写单点分支。

**Tech Stack:** Node.js 生成器与回归测试、Godot GDExtension C++、Godot headless runtime validation、Godot typed ABI manifest。

---

## 文件职责

- `tools/godot-full-api-registry/full-api.profile.json`：新增本阶段 profile 热点，证明基础签名族不只服务篮球场景。
- `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`：从 registry method/property 签名生成 `signature_key`。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`：在 `JsBradgeMethodBindPtrcallHotspot` 中记录签名族。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：新增基础签名族通用 ptrcall dispatch。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`：生成结果，不能手写维护。
- `tests/godot-methodbind-ptrcall-signature-family-regression.cjs`：静态 RED/GREEN 门禁，检查签名族元数据和非特调实现。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_validation.gd`：Godot headless 运行时 RED/GREEN 门禁。
- `tests/run-godot-methodbind-ptrcall-signature-family-validation.cjs`：运行 headless 验证。
- `package.json`：新增并聚合签名族门禁。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs` 与 `docs/project/full-commercial-framework-final-audit.md`：审计必须说明本阶段是签名族基础闭环，不声明全量 MethodBind ptrcall 完成。

---

### Task 1: RED 签名族门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-signature-family-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-signature-family-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

测试必须检查：
- generated C++ hotspot metadata 包含 `signature_key` 字段。
- 新 profile 成员包含 `Object.get_class`、`Object.has_signal`、`AnimationPlayer.is_playing`。
- runtime C++ 包含签名族判断，例如 `method:int()`、`method:String()`、`method:bool()`、`method:bool(StringName)`。
- 新基础族不能写成 `is_object_get_class_hotspot`、`is_object_has_signal_hotspot`、`is_animation_player_is_playing_hotspot` 这类 API 单点分支。

- [ ] **Step 2: 写运行时失败测试**

Godot headless 脚本必须创建 `JsBradgeRuntime`、`Node3D`、`AnimationPlayer`，并通过 `typed.object.call` 命中：
- `Object.get_instance_id`：`method:int()`
- `Object.get_class`：`method:String()`
- `Object.has_signal("ready")`：`method:bool(StringName)`
- `AnimationPlayer.is_playing()`：`method:bool()`

脚本必须检查每个 hotspot `dispatchCount >= 1`，并要求 `methodPtrcallDispatchCount >= 4`。

- [ ] **Step 3: 运行 RED**

Run:
```powershell
node tests/godot-methodbind-ptrcall-signature-family-regression.cjs
node tests/run-godot-methodbind-ptrcall-signature-family-validation.cjs
```

Expected: 失败。失败原因应是签名族元数据或运行时分发尚未实现，而不是测试语法错误。

---

### Task 2: 生成签名族元数据

**Files:**
- Modify: `tools/godot-full-api-registry/full-api.profile.json`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Regenerate: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **Step 1: 扩展 profile 热点**

新增：
```json
"Object.get_class",
"Object.has_signal",
"AnimationPlayer.is_playing"
```

- [ ] **Step 2: 生成 method signature key**

生成器为 method 写入：
```js
signatureKey: `method:${returnType}(${argTypes.join(",")})`
```

property 仍写入：
```js
signatureKey: `property:${propertyType}`
```

- [ ] **Step 3: 重新生成 ptrcall bindings**

Run:
```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

Expected: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` 中新增 `signature_key` 初始化和 11 个 profile hotspot。

---

### Task 3: runtime 通用基础签名族 dispatch

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: 结构体新增签名字段**

在 `JsBradgeMethodBindPtrcallHotspot` 新增：
```cpp
const char *signature_key = nullptr;
```

- [ ] **Step 2: 新增基础签名族判断**

新增判断函数：
```cpp
bool is_basic_method_signature_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot)
```

支持：
- `method:int()`
- `method:String()`
- `method:bool()`
- `method:bool(StringName)`

- [ ] **Step 3: 新增通用 dispatch**

`try_call_methodbind_ptrcall_method()` 在原有特殊对象/Vector3/NodePath 逻辑前或后接入基础签名族。基础族通过 `object_method_bind_ptrcall` 调用，不按 API 名称分支。

- [ ] **Step 4: 运行 GREEN**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-signature-family
```

Expected: 静态门禁和 Godot headless 运行时门禁全部 exit 0。

---

### Task 4: 审计、聚合门禁与提交

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `package.json`

- [ ] **Step 1: 审计输出签名族边界**

审计必须包含：
- `methodBindSignatureFamilyDispatch=true`
- 已闭合签名族列表。
- 仍不声明全量 MethodBind ptrcall 完成。

- [ ] **Step 2: 聚合到高性能门禁**

`test:godot-methodbind-ptrcall-dispatch` 必须包含：
```powershell
npm.cmd run test:godot-methodbind-ptrcall-signature-family
```

- [ ] **Step 3: 完整验证**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-signature-family
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。

- [ ] **Step 4: 提交推送**

Run:
```powershell
git add <changed files>
git commit -m "perf: add methodbind ptrcall signature family dispatch"
git push origin codex/full-commercial-framework
```

Expected: 提交和推送成功，工作区干净。

---

## 边界

- 本阶段不是全量 MethodBind ptrcall 完成，只闭合基础签名族。
- 不新增篮球或微信/抖音特调。
- 不允许新增 PAPI fallback。
- 如果 Godot headless 出现 `ERROR` 或 `SCRIPT ERROR`，不得提交，必须先定位修复。
