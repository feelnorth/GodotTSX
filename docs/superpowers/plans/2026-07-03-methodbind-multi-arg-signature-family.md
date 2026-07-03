# MethodBind 多参数签名族扩展实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 MethodBind::ptrcall 的通用签名族从 0/1 参数扩展到 2/3 参数 ABI 安全值类型方法，减少与 GodotJS 通用绑定模型的差距，同时保持 Puerts 式 typed/ptrcall 高性能方向。

**Architecture:** analyzer 从真实 Godot Full API registry 自动筛选多参数值类型签名族，生成器注册 MethodBind hotspot metadata，native runtime 使用固定容量 slot 解析签名并调用 `object_method_bind_ptrcall`。Object 参数/返回值、Variant 容器、Callable/Signal/RID 等复杂类型继续留在已声明边界内，不伪装成高性能路径。

**Tech Stack:** Node.js 生成器与回归测试、Godot GDExtension C++、Godot headless validation、中文 Superpowers 文档。

---

## 文件职责

- `docs/superpowers/specs/2026-07-03-methodbind-multi-arg-signature-family-design.md`：本阶段设计说明和边界。
- `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`：把固定签名 allowlist 改成规则式 ABI 安全候选筛选。
- `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`：生成后的候选证据。
- `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`：继续读取 `methodBindSignatureFamilyCandidates`，不新增平台或样例分支。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`：实现固定容量多参数签名解析和 ptrcall 分发。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`：生成 MethodBind metadata，不手写业务逻辑。
- `tests/godot-methodbind-ptrcall-multi-arg-signature-family-regression.cjs`：静态 RED/GREEN 门禁。
- `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_multi_arg_signature_family_validation.gd`：真实 Godot runtime RED/GREEN 门禁。
- `tests/run-godot-methodbind-ptrcall-multi-arg-signature-family-validation.cjs`：运行 headless validation。
- `tools/full-commercial-framework-audit/generate-final-audit.cjs`：输出多参数扩展审计字段。
- `tests/full-commercial-framework-final-audit-regression.cjs`：锁定审计字段。
- `package.json`：新增并聚合本阶段门禁。

---

### Task 1: RED 门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-multi-arg-signature-family-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_multi_arg_signature_family_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-multi-arg-signature-family-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

测试内容：
```js
const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const signatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));
assert.ok(report.methodBindSignatureFamilyCandidates.length > 7519);
assert.ok(signatures.has("method:void(Vector3,Vector3,bool)"));
assert.ok([...signatures].some((item) => /^method:[^(]+\([^,]+,[^,]+\)$/.test(item)));
assert.ok([...signatures].some((item) => /^method:[^(]+\([^,]+,[^,]+,[^,]+\)$/.test(item)));
assert.doesNotMatch(registryCpp, /method_signature_single_argument_type/);
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr active_args\[1\]/);
assert.match(registryCpp, /kMaxMethodBindPtrcallArgs\s*=\s*3/);
assert.match(registryCpp, /parse_method_signature/);
```

额外断言：
- `Node3D.look_at` 仍由生成 metadata 覆盖，但 runtime 不再需要 `is_void_vector3_vector3_bool_method_hotspot`。
- 不允许新增 `is_<class>_<method>_hotspot` 形式的多参数值类型 API 特调。
- `package.json` 必须暴露 `test:godot-methodbind-ptrcall-multi-arg-signature-family`，且 `test:godot-methodbind-ptrcall-dispatch` 必须包含它。

- [ ] **Step 2: 写运行时失败测试**

Godot headless 脚本创建 `Node3D`，注册为 typed object，调用 `look_at(Vector3, Vector3, bool)`，然后读取 `get_methodbind_ptrcall_report()`。

核心断言：
```gdscript
if !report.get("dispatchInstalled", false):
    _fail("multi_arg_signature_dispatch_not_installed", report)
if int(report.get("methodPtrcallDispatchCount", 0)) < 1:
    _fail("multi_arg_signature_method_dispatch_count_invalid", report)
```

同时遍历 `report.hotspots`，确认 `Node3D.look_at` 的 `dispatchCount >= 1`。

- [ ] **Step 3: 接入 package script**

新增：
```json
"test:godot-methodbind-ptrcall-multi-arg-signature-family": "npm run generate:godot-ptrcall-bindings && node tests/godot-methodbind-ptrcall-multi-arg-signature-family-regression.cjs && node tests/run-godot-methodbind-ptrcall-multi-arg-signature-family-validation.cjs"
```

并追加到 `test:godot-methodbind-ptrcall-dispatch` 末尾。

- [ ] **Step 4: 运行 RED**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-multi-arg-signature-family
```

Expected: 失败。失败原因应是候选数量未增长、runtime 仍存在单参数解析/手写多参数分支或 package script 尚未接入。

---

### Task 2: analyzer 规则式多参数候选

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Regenerate: `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`
- Regenerate: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`

- [ ] **Step 1: 写 ABI 安全类型规则**

将固定 `methodBindSignatureFamilyAllowlist` 替换为规则函数：
```js
const methodBindPtrcallValueTypes = new Set([
  "bool", "int", "float", "String", "StringName", "NodePath", "Vector2", "Vector3", "Color",
]);

function isMethodBindPtrcallReturnType(type) {
  const normalized = String(type || "void");
  return normalized === "void" || normalized === "Nil" || methodBindPtrcallValueTypes.has(normalized);
}

function isMethodBindPtrcallArgumentType(type) {
  return methodBindPtrcallValueTypes.has(String(type || ""));
}
```

- [ ] **Step 2: 写候选筛选函数**

```js
function isMethodBindSignatureFamilyCandidate(method) {
  const args = method.arguments || [];
  return (
    !method.name.startsWith("_") &&
    !method.isVararg &&
    !method.is_vararg &&
    !method.isVirtual &&
    !method.is_virtual &&
    args.length <= 3 &&
    isMethodBindPtrcallReturnType(method.returnType) &&
    args.every((arg) => isMethodBindPtrcallArgumentType(arg.type))
  );
}
```

- [ ] **Step 3: 替换 allowlist 判断**

在 method 循环中改为：
```js
const signatureKey = methodSignatureKey(method);
if (isMethodBindSignatureFamilyCandidate(method)) {
  methodBindSignatureFamilyCandidates.push({
    member,
    kind: "method",
    reason: "methodbind-signature-family",
    signatureKey,
  });
}
```

保留 `ptrcallCandidates/profilePtrcallCandidates` 逻辑不变。

- [ ] **Step 4: 运行生成**

Run:
```powershell
npm.cmd run generate:godot-ptrcall-bindings
```

Expected:
- `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` 中 `methodBindSignatureFamilyCandidates.length > 7519`。
- `method:void(Vector3,Vector3,bool)` 存在。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` 包含 `Node3D.look_at` metadata。

---

### Task 3: native runtime 固定容量多参数 ptrcall

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: 增加固定容量签名结构**

在 anonymous namespace 中新增：
```cpp
constexpr int kMaxMethodBindPtrcallArgs = 3;

struct PtrcallMethodSignature {
  String return_type;
  String argument_types[kMaxMethodBindPtrcallArgs];
  int argument_count = 0;
};
```

- [ ] **Step 2: 替换单参数 parser**

删除 `method_signature_single_argument_type()`，新增：
```cpp
bool parse_method_signature(const String &signature_key, PtrcallMethodSignature &out_signature)
```

要求：
- 必须以 `method:` 开头。
- `return_type` 不能为空。
- 参数数量不得超过 `kMaxMethodBindPtrcallArgs`。
- 空参数返回 `argument_count=0`。
- 任一参数为空返回 false。

- [ ] **Step 3: 泛化签名支持判定**

将 `is_signature_family_key_supported()` 改为解析签名后逐个检查：
```cpp
bool is_ptrcall_value_type(const String &type)
bool is_ptrcall_return_type(const String &type)
bool is_signature_family_key_supported(const String &signature_key)
```

必须支持 0/1/2/3 参数值类型签名，不按具体 Godot API 名称判断。

- [ ] **Step 4: 泛化 dispatch 参数数组**

在 `dispatch_signature_family_methodbind_ptrcall()` 中使用：
```cpp
PtrcallArgSlot arg_slots[kMaxMethodBindPtrcallArgs];
GDExtensionConstTypePtr active_args[kMaxMethodBindPtrcallArgs] = { nullptr, nullptr, nullptr };
```

循环解码：
```cpp
for (int index = 0; index < signature.argument_count; index += 1) {
  if (!decode_ptrcall_arg(args[index], signature.argument_types[index], arg_slots[index])) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }
  active_args[index] = arg_slots[index].ptr;
}
```

- [ ] **Step 5: 删除多参数值类型 API 特调**

移除 `is_void_vector3_vector3_bool_method_hotspot()` 分支。`Node3D.look_at` 应由通用签名族 dispatch 覆盖。

保留 Object 参数/返回值分支：
- `is_void_node_bool_int_method_hotspot()`
- `is_object_nodepath_method_hotspot()`

- [ ] **Step 6: 运行 GREEN**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-multi-arg-signature-family
```

Expected: exit 0。

---

### Task 4: 审计报告与聚合门禁

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Regenerate: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 生成审计字段**

在 final audit generator 中计算：
```js
const methodBindMultiArgSignatureFamilyCandidates = methodBindSignatureFamilyCandidates.filter((item) => {
  const signature = String(item.signatureKey || "");
  const args = signature.slice(signature.indexOf("(") + 1, signature.lastIndexOf(")"));
  return args.includes(",");
});
```

输出：
```text
methodBindMultiArgSignatureFamilyExpansion=true
methodBindMultiArgSignatureFamilyCandidates=<number>
methodBindMultiArgSignatureFamilyMaxArgs=3
methodBindMultiArgSignatureFamilyBoundary=...
```

- [ ] **Step 2: 更新审计测试**

`tests/full-commercial-framework-final-audit-regression.cjs` 必须断言：
```js
assert.match(audit, /methodBindMultiArgSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindMultiArgSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindMultiArgSignatureFamilyMaxArgs=3/);
assert.match(audit, /Object 参数\/返回值/);
```

- [ ] **Step 3: 重新生成审计**

Run:
```powershell
npm.cmd run generate:full-commercial-framework-final-audit
```

Expected: `docs/project/full-commercial-framework-final-audit.md` 包含新增多参数边界。

---

### Task 5: 完整验证、提交、推送

**Files:**
- All changed files

- [ ] **Step 1: 运行本阶段门禁**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-multi-arg-signature-family
```

Expected: exit 0。

- [ ] **Step 2: 运行 ptrcall 聚合门禁**

Run:
```powershell
npm.cmd run test:godot-methodbind-ptrcall-dispatch
```

Expected: exit 0。

- [ ] **Step 3: 运行商业级聚合门禁**

Run:
```powershell
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。

- [ ] **Step 4: 提交推送**

Run:
```powershell
git status --short
git add docs/superpowers/specs/2026-07-03-methodbind-multi-arg-signature-family-design.md docs/superpowers/plans/2026-07-03-methodbind-multi-arg-signature-family.md tools/godot-typed-fast-path/analyze-typed-fast-path.cjs tools/full-commercial-framework-audit/generate-final-audit.cjs tests/godot-methodbind-ptrcall-multi-arg-signature-family-regression.cjs tests/run-godot-methodbind-ptrcall-multi-arg-signature-family-validation.cjs godot-js-bridge-demo/tests/headless_methodbind_ptrcall_multi_arg_signature_family_validation.gd tests/full-commercial-framework-final-audit-regression.cjs package.json .generated/godot-typed-fast-path/godot-typed-fast-path-report.json native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp docs/project/full-commercial-framework-final-audit.md native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp
git commit -m "perf: expand methodbind multi-arg signature families"
git push origin codex/full-commercial-framework
```

Expected: commit 和 push 成功。

---

## 边界

- 不新增 PAPI fallback。
- 不新增微信、抖音、篮球或平台特调。
- 不在平台侧写游戏业务逻辑。
- 不把 Object/Variant/Callable/RID/容器签名伪装成 ptrcall 完成。
- 不声明超过 GodotJS、Puerts 或 C#。
- macOS、iOS、JSC、Node.js 仍不纳入当前验收范围。
