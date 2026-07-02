# MethodBind Ptrcall 热点元数据闭环实施计划

> **执行要求：**按 Superpowers 流程逐任务执行。优先使用 `superpowers:subagent-driven-development`；如果当前环境不适合子代理，则使用 `superpowers:executing-plans`。步骤使用复选框记录状态。

**目标：**将阶段 4 从“profile ptrcall 候选字符串标记”推进到可审计的 MethodBind/ptrcall 热点元数据注册，为后续真实 `MethodBind::ptrcall` runtime dispatch 改造建立稳定边界。

**架构：**Full API Registry 和 typed fast path report 仍是唯一数据源。生成器从 `profilePtrcallCandidates` 生成结构化热点元数据，registry 保存 class/member/kind/argumentCount/returnKind/resolved 状态；本阶段只建立注册与审计证据，不声称所有热点已切到真实 `MethodBind::ptrcall` 调用。

**技术栈：**Node.js CJS 生成器、Godot C++ GDExtension runtime、Superpowers TDD 门禁、中文审计文档。

---

## 文件结构

| 文件 | 责任 |
| --- | --- |
| `tests/godot-methodbind-ptrcall-hotspot-regression.cjs` | 新增 RED/GREEN 门禁，断言热点元数据结构存在，且审计报告区分 direct call、profile candidate、methodBindPtrcallHotspots |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | 增加 `JsBradgeMethodBindPtrcallHotspot` 结构体与注册入口 |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` | 保存结构化热点元数据，替代纯字符串布尔标记作为商业证据 |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 从 report/registry 生成 `register_methodbind_ptrcall_hotspot(...)` |
| `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp` | 生成后的热点元数据注册代码 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 输出 `methodBindPtrcallHotspots` 与 `methodBindResolvedHotspots` 证据 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 防止审计继续把候选标记误写成完整 ptrcall 已完成 |
| `package.json` | 增加本阶段测试脚本并接入高性能门禁 |

---

### 任务 1：用 RED 门禁约束 MethodBind 热点元数据

**文件：**
- 新增：`tests/godot-methodbind-ptrcall-hotspot-regression.cjs`
- 修改：`package.json`

- [ ] **步骤 1：编写失败测试**

新增 `tests/godot-methodbind-ptrcall-hotspot-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registryHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"), "utf8");
const registryCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const generatedCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const audit = fs.readFileSync(path.join(root, "docs/project/full-commercial-framework-final-audit.md"), "utf8");

assert.match(registryHeader, /struct JsBradgeMethodBindPtrcallHotspot/);
assert.match(registryHeader, /register_methodbind_ptrcall_hotspot/);
assert.match(registryHeader, /methodbind_ptrcall_hotspots/);
assert.match(registryCpp, /register_methodbind_ptrcall_hotspot/);
assert.match(generatedCpp, /JsBradgeMethodBindPtrcallHotspot/);
assert.match(generatedCpp, /registry\.register_methodbind_ptrcall_hotspot/);

for (const member of [
  "RigidBody3D.apply_central_impulse",
  "Node3D.look_at",
  "Node.add_child",
  "Node.get_node",
  "Object.get_instance_id",
]) {
  assert.match(generatedCpp, new RegExp(member.replace(/[.]/g, "\\.")));
}

assert.match(audit, /methodBindPtrcallHotspots=/);
assert.match(audit, /methodBindResolvedHotspots=/);
assert.match(audit, /本阶段不声明这些热点已经全部切到真实 MethodBind::ptrcall runtime dispatch/);

console.log("Godot MethodBind ptrcall hotspot regression passed.");
```

增加脚本：

```json
"test:godot-methodbind-ptrcall-hotspot": "npm run test:godot-ptrcall-bindings && node tests/godot-methodbind-ptrcall-hotspot-regression.cjs"
```

- [ ] **步骤 2：运行测试并确认失败**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-hotspot
```

预期：失败。原因是当前 registry/generator 只暴露 `mark_ptrcall_candidate`，还没有结构化 MethodBind 热点元数据。

---

### 任务 2：实现 registry 热点元数据结构

**文件：**
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- 修改：`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **步骤 1：增加 native 元数据类型**

在 thunk typedef 附近增加结构体：

```cpp
struct JsBradgeMethodBindPtrcallHotspot {
  const char *class_name = nullptr;
  const char *member_name = nullptr;
  const char *kind = nullptr;
  uint32_t class_id = 0;
  uint32_t member_id = 0;
  uint32_t argument_count = 0;
  const char *return_kind = nullptr;
  bool methodbind_resolved = false;
};
```

增加 registry API：

```cpp
void register_methodbind_ptrcall_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot);
```

增加存储字段：

```cpp
HashMap<String, JsBradgeMethodBindPtrcallHotspot> methodbind_ptrcall_hotspots;
```

- [ ] **步骤 2：实现注册逻辑**

实现：

```cpp
void JsBradgeTypedBindingRegistry::register_methodbind_ptrcall_hotspot(
    const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (hotspot.class_name == nullptr || hotspot.member_name == nullptr || hotspot.member_name[0] == '\0') {
    return;
  }

  const String key = String(hotspot.class_name) + "." + String(hotspot.member_name);
  methodbind_ptrcall_hotspots.insert(key, hotspot);
  ptrcall_candidates.insert(key, true);
}
```

- [ ] **步骤 3：运行测试**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-hotspot
```

预期：仍然失败。原因是 generator 和 audit 还没有生成、注册、报告这些元数据。

---

### 任务 3：让 generator 生成热点元数据

**文件：**
- 修改：`tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- 生成：`native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`
- 生成：`native/jsbradge_runtime/generated/godot_ptrcall_bindings.h`

- [ ] **步骤 1：从 registry 构造候选元数据**

在 generator 中为每个 candidate 派生 class/member 元数据：

```js
const classIds = Object.fromEntries((registry.classes || []).map((cls, index) => [cls.name, 1000 + index]));
const classByName = new Map((registry.classes || []).map((cls) => [cls.name, cls]));

function methodBindHotspotMetadata(candidate) {
  const [className, memberName] = String(candidate.member || "").split(".");
  const cls = classByName.get(className);
  const method = (cls?.methods || []).find((item) => item.name === memberName);
  const property = (cls?.properties || []).find((item) => item.name === memberName);
  const member = method || property;
  const kind = method ? "method" : "property";
  return {
    className,
    memberName,
    kind,
    classId: classIds[className] || 0,
    memberId: member?.id || 0,
    argumentCount: method ? (method.arguments || []).length : 0,
    returnKind: method?.returnType || property?.type || "Variant",
    methodbindResolved: false,
  };
}
```

- [ ] **步骤 2：输出 `register_methodbind_ptrcall_hotspot`**

生成类似下面的注册项：

```cpp
registry.register_methodbind_ptrcall_hotspot({
    "Node",
    "add_child",
    "method",
    1012,
    2034,
    3,
    "void",
    false,
});
```

仅在兼容现有报告需要时保留 `mark_ptrcall_candidate`；结构化元数据必须成为主要证据。

- [ ] **步骤 3：生成并运行聚焦测试**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-hotspot
```

预期：在 audit 输出 `methodBindPtrcallHotspots` 前仍然失败。

---

### 任务 4：让 audit 区分元数据与已解析 runtime dispatch

**文件：**
- 修改：`tools/full-commercial-framework-audit/generate-final-audit.cjs`
- 修改：`tests/full-commercial-framework-final-audit-regression.cjs`
- 生成：`docs/project/full-commercial-framework-final-audit.md`

- [ ] **步骤 1：更新 audit generator**

计算：

```js
const methodBindPtrcallHotspots = (checks.ptrcall.value.match(/register_methodbind_ptrcall_hotspot/g) || []).length;
const methodBindResolvedHotspots = (checks.ptrcall.value.match(/methodbind_resolved\s*=\s*true/g) || []).length;
```

增加中文审计行：

```md
- methodBindPtrcallHotspots=${methodBindPtrcallHotspots}，methodBindResolvedHotspots=${methodBindResolvedHotspots}
- 本阶段不声明这些热点已经全部切到真实 MethodBind::ptrcall runtime dispatch；resolved=false 代表已具备稳定元数据注册，下一阶段才进入真实 resolver/dispatch 替换。
```

- [ ] **步骤 2：扩展 audit 回归测试**

要求：

```js
assert.match(audit, /methodBindPtrcallHotspots=/);
assert.match(audit, /methodBindResolvedHotspots=/);
assert.match(audit, /本阶段不声明这些热点已经全部切到真实 MethodBind::ptrcall runtime dispatch/);
```

- [ ] **步骤 3：运行聚焦测试**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-hotspot
```

预期：通过。

---

### 任务 5：接入门禁并验证

**文件：**
- 修改：`package.json`

- [ ] **步骤 1：接入高性能门禁**

在覆盖阶段 4 的 high-performance/full-commercial 脚本中，将 `npm run test:godot-methodbind-ptrcall-hotspot` 插入到 `test:godot-ptrcall-bindings` 后面。

- [ ] **步骤 2：运行验证**

执行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-hotspot
npm.cmd run test:godot-ptrcall-bindings
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

预期：全部通过，且没有被视为失败的警告。

- [ ] **步骤 3：提交**

执行：

```powershell
git status --short
git add docs/superpowers/plans/2026-07-03-methodbind-ptrcall-hotspots.md tests/godot-methodbind-ptrcall-hotspot-regression.cjs native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs native/jsbradge_runtime/generated/godot_ptrcall_bindings.h native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp tools/full-commercial-framework-audit/generate-final-audit.cjs tests/full-commercial-framework-final-audit-regression.cjs package.json docs/project/full-commercial-framework-final-audit.md
git commit -m "feat: register methodbind ptrcall hotspot metadata"
git push
```

预期：在 `codex/full-commercial-framework` 分支提交并推送成功。

---

## 自检

- 规格覆盖：本计划只覆盖 MethodBind/ptrcall 热点元数据闭环，不声明真实 dispatch 完成。
- 占位内容扫描：无 TBD/TODO/稍后实现。
- 类型一致性：`JsBradgeMethodBindPtrcallHotspot`、`register_methodbind_ptrcall_hotspot`、`methodBindPtrcallHotspots` 命名在测试、C++、生成器、审计中一致。
