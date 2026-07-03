# MethodBind 签名族自动扩展实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 MethodBind::ptrcall 从少量 profile 热点推进到可自动扩展的签名族覆盖，先覆盖基础标量、字符串、Vector2、Vector3、Color 的 0/1 参数方法族，并保持 profile/hot member 语义不变。

**Architecture:** `godot-typed-fast-path` analyzer 继续输出 `ptrcallCandidates/profilePtrcallCandidates` 作为人工 hot profile；同时新增 `methodBindSignatureFamilyCandidates` 作为可由签名族自动进入 MethodBind ptrcall 的候选集合。`godot-ptrcall-bindings` 生成器优先使用该候选集合注册 MethodBind hotspot；native runtime 用签名族编解码通用 dispatch，不按具体 Godot API 名称写分支。审计报告必须明确这是签名族自动扩展，不是全量 MethodBind ptrcall 已完成。

**Tech Stack:** Node.js 生成器与回归测试、Godot GDExtension C++、Godot headless runtime validation、中文 Superpowers 文档。

---

## 文件职责

- `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`：新增签名族候选选择逻辑，保留 `ptrcallCandidates/profilePtrcallCandidates` 的 profile 语义。
- `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`：MethodBind hotspot 生成源从 `methodBindSignatureFamilyCandidates` 读取，缺失时兼容旧的 `ptrcallCandidates`。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：新增签名族判定与通用 ptrcall 参数/返回值编解码，不新增 API 名称特调。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`：如需新增统计字段，只允许用于审计和报告。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`：生成结果，不手写维护。
- `tests/godot-methodbind-ptrcall-signature-family-expansion-regression.cjs`：静态 RED/GREEN 门禁，验证候选集合、生成结果、runtime 禁止 API 名称分支。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_expansion_validation.gd`：运行时 RED/GREEN 门禁，验证代表性签名族真实命中 `object_method_bind_ptrcall`。
- `tests/run-godot-methodbind-ptrcall-signature-family-expansion-validation.cjs`：运行 headless validation。
- `package.json`：新增聚合门禁，并纳入 `test:godot-methodbind-ptrcall-dispatch` 和高性能门禁链路。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs` 与 `docs/project/full-commercial-framework-final-audit.md`：输出签名族候选数量、覆盖族列表、边界说明。

---

### Task 1: RED 门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-signature-family-expansion-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_signature_family_expansion_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-signature-family-expansion-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

测试必须断言：
- `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` 存在 `methodBindSignatureFamilyCandidates`。
- `methodBindSignatureFamilyCandidates.length > profilePtrcallCandidates.length`。
- 候选至少覆盖以下签名族：
  - `method:void()`
  - `method:void(bool)`
  - `method:void(int)`
  - `method:void(float)`
  - `method:void(String)`
  - `method:bool()`
  - `method:int()`
  - `method:float()`
  - `method:String()`
  - `method:Vector2()`
  - `method:void(Vector2)`
  - `method:Vector3()`
  - `method:void(Vector3)`
  - `method:Color()`
  - `method:void(Color)`
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` 中的 `register_methodbind_ptrcall_hotspot` 数量必须大于 profile 数量，不能继续等于 11。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` 不能新增 `is_<class>_<method>_hotspot` 这类 API 名称分支。
- `package.json` 暴露 `test:godot-methodbind-ptrcall-signature-family-expansion` 并纳入 `test:godot-methodbind-ptrcall-dispatch`。

- [ ] **Step 2: 写运行时失败测试**

Godot headless 脚本必须创建真实 Godot 对象并通过 `typed.object.call` 命中代表性签名族：
- `AnimationPlayer.stop()`：`method:void()`
- `AnimationPlayer.play("default")`：`method:void(StringName)`
- `Timer.set_one_shot(true)`：`method:void(bool)`
- `Timer.set_wait_time(0.25)`：`method:void(float)`
- `Texture2D.get_width()` 或 profile 中可实例化等价方法：`method:int()`
- `Tween.is_running()` 或 `AnimationPlayer.is_playing()`：`method:bool()`
- `Node2D.set_position(Vector2)` 与 `Node2D.get_position()`：`method:void(Vector2)` / `method:Vector2()`
- `Node3D.set_position(Vector3)` 与 `Node3D.get_position()`：`method:void(Vector3)` / `method:Vector3()`
- `ColorRect.set_color(Color)` 与 `ColorRect.get_color()`：`method:void(Color)` / `method:Color()`

运行时报告必须验证：
- `methodPtrcallDispatchCount >= 10`
- 每个代表性 hotspot 的 `dispatchCount >= 1`
- `dispatchInstalled == true`
- 无 `ERROR` / `SCRIPT ERROR`

- [ ] **Step 3: 运行 RED**

Run:
```powershell
node tests/godot-methodbind-ptrcall-signature-family-expansion-regression.cjs
node tests/run-godot-methodbind-ptrcall-signature-family-expansion-validation.cjs
```

Expected: 失败。失败原因应是候选集合、签名族 dispatch 或 package script 尚未实现，而不是测试语法错误。

---

### Task 2: analyzer 与生成器签名族候选

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Regenerate: `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`
- Regenerate: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **Step 1: 新增 method signature key 计算**

在 analyzer 中新增：
```js
function methodSignatureKey(method) {
  const returnType = method.returnType || "void";
  const argumentTypes = (method.arguments || []).map((arg) => arg.type || "Variant");
  return `method:${returnType}(${argumentTypes.join(",")})`;
}
```

- [ ] **Step 2: 定义本阶段允许的签名族**

新增集合：
```js
const methodBindSignatureFamilyAllowlist = new Set([
  "method:void()",
  "method:void(bool)",
  "method:void(int)",
  "method:void(float)",
  "method:void(String)",
  "method:void(StringName)",
  "method:void(NodePath)",
  "method:void(Vector2)",
  "method:void(Vector3)",
  "method:void(Color)",
  "method:bool()",
  "method:bool(int)",
  "method:bool(String)",
  "method:bool(StringName)",
  "method:int()",
  "method:int(int)",
  "method:int(String)",
  "method:float()",
  "method:float(int)",
  "method:String()",
  "method:String(int)",
  "method:String(String)",
  "method:StringName()",
  "method:StringName(int)",
  "method:NodePath()",
  "method:NodePath(int)",
  "method:Vector2()",
  "method:Vector2(int)",
  "method:Vector3()",
  "method:Vector3(int)",
  "method:Color()",
  "method:Color(int)"
]);
```

- [ ] **Step 3: 输出新候选集合**

当 method 满足 `isNativeDirectMethod(method, member)` 且 signature key 在 allowlist 中时，加入：
```js
methodBindSignatureFamilyCandidates.push({
  member,
  kind: "method",
  reason: "methodbind-signature-family",
  signatureKey
});
```

保留原 `ptrcallCandidates/profilePtrcallCandidates` 不变。

- [ ] **Step 4: 生成器读取新候选**

`generate-godot-ptrcall-bindings.cjs` 中：
```js
const methodBindCandidates = Array.isArray(report.methodBindSignatureFamilyCandidates) && report.methodBindSignatureFamilyCandidates.length > 0
  ? report.methodBindSignatureFamilyCandidates
  : candidates;
const methodBindHotspots = methodBindCandidates.map(methodBindHotspotMetadata).filter(Boolean);
```

兼容注册 `mark_ptrcall_candidate` 仍使用 profile `candidates`，不把全量签名族误标为 profile hot member。

- [ ] **Step 5: 运行生成**

Run:
```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

Expected: fast-path report 出现 `methodBindSignatureFamilyCandidates`，generated ptrcall bindings 注册数量大于 profile 热点数量。

---

### Task 3: native runtime 通用签名族 dispatch

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: 扩展签名族判定**

将 `is_basic_method_signature_hotspot()` 改为基于 allowlist 判定，不按 API 名称判定。必须覆盖 Task 2 中列出的签名族。

- [ ] **Step 2: 抽取通用参数解码 helper**

新增 helper，负责把 `JsBradgeTypedValue` 解码成 ptrcall 参数：
```cpp
bool decode_ptrcall_arg(const JsBradgeTypedValue &value, const String &type, PtrcallArgSlot &slot)
```

其中 `PtrcallArgSlot` 持有 bool/int/float/String/StringName/NodePath/Vector2/Vector3/Color 的实际存储，避免返回悬空指针。

- [ ] **Step 3: 抽取通用返回值编码 helper**

新增 helper：
```cpp
bool encode_ptrcall_return(const String &type, void *raw_value, JsBradgeTypedReturnValue &out_return)
```

必须支持 `void/Nil/bool/int/float/String/StringName/NodePath/Vector2/Vector3/Color`。

- [ ] **Step 4: 接入通用 method dispatch**

在 `try_call_methodbind_ptrcall_method()` 中，签名族候选优先走通用 dispatch：
- 校验 `arg_count == hotspot->argument_count`
- 用 `signature_key` 解析返回类型与参数类型
- 构造 `GDExtensionConstTypePtr` 数组
- 调用 `gdextension_interface::object_method_bind_ptrcall`
- 编码返回值
- 增加 `hotspot->dispatch_count` 和 `method_ptrcall_dispatch_count`

旧的 profile 特殊对象分支保留仅用于当前通用族暂不覆盖的对象参数/对象返回签名，例如 `Node.add_child`、`Node.get_node`。

- [ ] **Step 5: 运行 GREEN**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-signature-family-expansion
```

Expected: 静态门禁和 Godot headless 运行时门禁全部 exit 0。

---

### Task 4: 审计与聚合门禁

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `tests/godot-methodbind-ptrcall-hotspot-regression.cjs`
- Modify: `tests/godot-methodbind-ptrcall-profile-closure-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 审计输出新边界**

审计必须包含：
```text
methodBindSignatureFamilyCandidates=<number>
methodBindSignatureFamilyCandidateSignatures=<list>
methodBindSignatureFamilyExpansion=true
```

并明确：
- profile/hot member 仍是性能优先列表。
- `methodBindSignatureFamilyCandidates` 是 ABI 安全签名族候选。
- 本阶段仍不声明全量 MethodBind ptrcall 完成。

- [ ] **Step 2: 更新旧测试**

将固定 `methodBindPtrcallHotspots=11` 的测试改成：
- `methodBindPtrcallHotspots > profilePtrcallCandidates`
- `profilePtrcallDispatchClosed=true` 仍必须成立
- 不允许删除已有 profile closure 验证

- [ ] **Step 3: 聚合门禁**

`package.json` 中：
```json
"test:godot-methodbind-ptrcall-signature-family-expansion": "node tests/godot-methodbind-ptrcall-signature-family-expansion-regression.cjs && node tests/run-godot-methodbind-ptrcall-signature-family-expansion-validation.cjs"
```

`test:godot-methodbind-ptrcall-dispatch` 必须包含该脚本。

- [ ] **Step 4: 完整验证**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-signature-family-expansion
npm.cmd run test:godot-methodbind-ptrcall-dispatch
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。

- [ ] **Step 5: 提交推送**

Run:
```powershell
git add <changed files>
git commit -m "perf: expand methodbind ptrcall signature families"
git push origin codex/full-commercial-framework
```

Expected: 提交和推送成功，工作区干净。

---

## 边界

- 本阶段只扩展 ABI 安全的 0/1 参数基础签名族，以及少量高频 `type(int)` 查询族。
- 不新增 PAPI fallback。
- 不新增微信、抖音、篮球或平台特调。
- 不把 `ptrcallCandidates/profilePtrcallCandidates` 改成全量列表，避免审计语义混乱。
- 不声明已经超过 GodotJS/C#；性能结论继续依赖同机 benchmark 证据。
