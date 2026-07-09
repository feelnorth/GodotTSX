# Compatible Property Accessor Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot API 中 getter/setter 类型与属性声明类型不完全一致、但 JS typed ABI 等价的属性纳入 native direct property 与 MethodBind::ptrcall 默认路径。

**Architecture:** 继续以 `extension_api.json` 归一化后的 Full API Registry 作为唯一事实源，不写具体类特调。新增“兼容访问器证明”：当属性类型、getter 返回类型、setter 参数类型都属于同一个 JS ABI 兼容族，并且真实 getter/setter 签名安全时，analyzer 自动把该属性标记为 typed/native direct；typed binding 与 ptrcall 生成器使用真实 getter/setter 的有效 ABI 类型，避免生成错误 C++ 或错误 MethodBind 签名。

**Tech Stack:** Node.js CJS generator/test、Godot 4.6 GDExtension C++、Godot headless runtime validation、Superpowers TDD、中文审计文档。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-compatible-property-accessor-regression.cjs` | 静态 RED/GREEN 门禁，证明兼容属性进入 typed/native direct、退出 genericVariant，并且生成物不用 Variant fallback |
| `godot-js-bridge-demo/tests/headless_compatible_property_accessor_validation.gd` | Godot headless 运行时验证 `TouchScreenButton.action` 真实命中 MethodBind::ptrcall |
| `tests/run-godot-compatible-property-accessor-validation.cjs` | Godot headless runner |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 新增兼容访问器证明与 reason |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` | 使用有效 accessor ABI 类型生成 C++ getter/setter thunk |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 使用有效 accessor ABI 类型生成 property ptrcall signature |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 审计报告输出兼容属性证据 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 审计回归断言 |
| `package.json` | 新增并接入聚合门禁 |

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-compatible-property-accessor-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_compatible_property_accessor_validation.gd`
- Create: `tests/run-godot-compatible-property-accessor-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态 RED 测试**

`tests/godot-compatible-property-accessor-regression.cjs` 必须断言：

```js
const required = [
  { member: "TouchScreenButton.action", effectiveKind: "String" },
  { member: "XRNode3D.tracker", effectiveKind: "StringName" },
  { member: "NavigationMesh.geometry_source_group_name", effectiveKind: "StringName" },
  { member: "BoneAttachment3D.bone_name", effectiveKind: "String" },
];
```

每个成员必须满足：

- `nativeDirectPropertyMembers` 中 reason 为 `native-direct-compatible-property-accessor-proof`
- 不再出现在 `genericVariantMembers`
- typed ABI manifest 中 path 为 `typed-fast-path`
- generated typed C++ 不再使用 `target->get(StringName(...))` / `target->set(StringName(...), ...)` fallback
- ptrcall metadata 中 property signature 使用真实 getter/setter ABI 类型，例如 `TouchScreenButton.action` 使用 `property:String`

- [ ] **Step 2: 写运行时 RED 验证**

`headless_compatible_property_accessor_validation.gd` 创建 `TouchScreenButton`，通过 `typed.object.set/get` 操作 `action`，并检查 `get_methodbind_ptrcall_report()` 中 `TouchScreenButton.action` 的：

```text
returnKind=String
signatureKey=property:String
dispatchCount>=2
```

- [ ] **Step 3: 接入 npm script 并确认失败**

在 `package.json` 增加：

```json
"test:godot-compatible-property-accessor": "npm run generate:godot-typed-bindings && npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-compatible-property-accessor-regression.cjs && node tests/run-godot-compatible-property-accessor-validation.cjs"
```

运行：

```powershell
npm.cmd run test:godot-compatible-property-accessor
```

Expected: FAIL，原因是这些属性仍在 `requires-native-direct-safety-proof:property-accessor` generic path。

## Task 2: Analyzer 与有效 ABI 类型

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`

- [ ] **Step 1: 新增 string-like ABI 兼容族**

实现：

```js
function isStringLikeAbiType(type) {
  return type === "String" || type === "StringName" || type === "NodePath";
}

function isAccessorAbiCompatibleType(actual, expected) {
  if (isIntegerAbiCompatibleType(actual, expected)) return true;
  return isStringLikeAbiType(actual) && isStringLikeAbiType(expected);
}
```

- [ ] **Step 2: 新增兼容访问器证明**

`hasNativeDirectCompatiblePropertyAccessorProof(cls, property)` 要求：

- 属性类型是 native direct property type
- getter 安全、0 参数
- setter 安全、1 参数、返回 `void/Nil`
- getter 返回类型、setter 参数类型、属性声明类型在同一个 ABI 兼容族内
- getter 返回类型与 setter 参数类型必须完全一致，确保当前 property ptrcall 单一 `returnKind` 可以同时服务 get/set

命中时 reason 使用：

```js
"native-direct-compatible-property-accessor-proof"
```

- [ ] **Step 3: 生成器使用有效 accessor ABI 类型**

为 property 生成器新增：

```js
function effectivePropertyAccessorAbiType(cls, property) {
  // 兼容证明命中时返回 getter.returnType，否则返回 effectivePropertyTypedType(cls, property)
}
```

然后：

- direct getter 使用 `cppReturnType(effectiveType)`
- setter decode 使用 `effectiveType`
- ptrcall property `returnKind/signatureKey/returnClassId` 使用 `effectiveType`

## Task 3: 审计与聚合

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `package.json`
- Generate: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 审计输出证据**

审计报告阶段 4 增加：

```text
compatiblePropertyAccessorEvidence=true
compatiblePropertyAccessorMembers=TouchScreenButton.action, XRNode3D.tracker, NavigationMesh.geometry_source_group_name, BoneAttachment3D.bone_name
```

- [ ] **Step 2: 接入聚合门禁**

将 `test:godot-compatible-property-accessor` 接入 `test:high-performance-commercial-next` 和 `test:full-commercial-framework-v2`，确保后续改生成器或 ABI manifest 时不会静默回退。

- [ ] **Step 3: 最终验证**

运行：

```powershell
npm.cmd run test:godot-compatible-property-accessor
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS；如 native 源码变化导致 freshness gate 失败，重建 Windows debug/release、Android QuickJS arm64、Android V8 arm64 后重跑 gate。

## 边界

- 本计划不处理只读/只写属性，因为当前 typed property thunk 同时生成 get/set，需要单独设计只读/只写 ABI。
- 本计划不处理 Object 子类协变属性，例如 `Viewport` 属性 getter 返回 `Node`，该类需要 C++ `Object::cast_to<T>` 与运行时语义验证，另起计划。
- 本计划不处理 Array/Dictionary/PackedArray/Callable generic 成员，它们已经有 MethodBind 容器签名族边界，后续按容器 typed object 模型单独推进。
