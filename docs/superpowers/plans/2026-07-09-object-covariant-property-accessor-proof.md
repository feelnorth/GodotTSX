# Object Covariant Property Accessor Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot API 中属性声明类型与 getter/setter 真实对象类型存在安全继承兼容关系的属性纳入 typed/native direct property 与 MethodBind::ptrcall 默认路径。

**Architecture:** 继续以 `extension_api.json` 归一化后的 Full API Registry 作为唯一事实源，不写具体游戏或类特调。新增“对象协变访问器证明”：当属性声明类型、getter 返回类型、setter 参数类型都是已暴露 Godot Object 类型，getter/setter 签名安全，getter 返回类型与 setter 参数类型完全一致，并且真实 accessor 类型与属性声明类型存在继承兼容关系时，analyzer 自动把该属性标记为 typed/native direct。typed binding 与 ptrcall 生成器使用真实 getter/setter ABI 类型，避免 C++ 生成错误签名；TS facade 同步使用有效 accessor 类型，保持与运行时 ABI 一致。

**Tech Stack:** Node.js CJS generator/test、Godot 4.6 GDExtension C++、Godot headless runtime validation、Superpowers TDD、中文审计报告。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-object-covariant-property-accessor-regression.cjs` | 静态 RED/GREEN 门禁，证明对象协变属性进入 typed/native direct、退出 genericVariant，并且生成物不用 Variant fallback |
| `godot-js-bridge-demo/tests/headless_object_covariant_property_accessor_validation.gd` | Godot headless 运行时验证 `Control.shortcut_context` 真实命中 MethodBind::ptrcall |
| `tests/run-godot-object-covariant-property-accessor-validation.cjs` | Godot headless runner |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 新增对象协变访问器证明与 reason |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` | 使用有效 accessor ABI 类型生成 C++ getter/setter thunk、TS facade 与 manifest |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 使用有效 accessor ABI 类型生成 property ptrcall signature |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 审计报告输出对象协变属性证据 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 审计回归断言 |
| `package.json` | 新增并接入聚合门禁 |

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-object-covariant-property-accessor-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_object_covariant_property_accessor_validation.gd`
- Create: `tests/run-godot-object-covariant-property-accessor-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态 RED 测试**

`tests/godot-object-covariant-property-accessor-regression.cjs` 必须断言以下成员：

```js
const required = [
  { member: "Control.shortcut_context", effectiveKind: "Node" },
  { member: "GLTFMesh.mesh", effectiveKind: "ImporterMesh" },
  { member: "AudioStreamOggVorbis.packet_sequence", effectiveKind: "OggPacketSequence" },
  { member: "XRServer.primary_interface", effectiveKind: "XRInterface" },
];
```

每个成员必须满足：
- `nativeDirectPropertyMembers` 中 reason 为 `native-direct-object-covariant-property-accessor-proof`
- 不再出现在 `genericVariantMembers`
- typed ABI manifest 中 path 为 `typed-fast-path`
- typed ABI manifest 中 type/tag 使用真实 accessor ABI 类型
- generated typed C++ 不使用 `target->get(StringName(...))` / `target->set(StringName(...), ...)` fallback
- ptrcall metadata 使用真实 accessor ABI 类型，例如 `Control.shortcut_context` 使用 `property:Node`

- [x] **Step 2: 写运行时 RED 验证**

`headless_object_covariant_property_accessor_validation.gd` 创建 `Control` 和 `Node`，通过 `typed.object.set/get` 操作 `shortcut_context`，并检查 `get_methodbind_ptrcall_report()` 中 `Control.shortcut_context` 的：

```text
returnKind=Node
signatureKey=property:Node
dispatchCount>=2
```

- [x] **Step 3: 接入 npm script 并确认失败**

在 `package.json` 增加：

```json
"test:godot-object-covariant-property-accessor": "npm run generate:godot-typed-bindings && npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-object-covariant-property-accessor-regression.cjs && node tests/run-godot-object-covariant-property-accessor-validation.cjs"
```

运行：

```powershell
npm.cmd run test:godot-object-covariant-property-accessor
```

Expected: FAIL，原因是这些属性仍处于 `requires-native-direct-safety-proof:property-accessor` / `variant-slow-path`。

## Task 2: Analyzer 与有效对象 ABI 类型

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`

- [x] **Step 1: 新增对象继承兼容判断**

实现：

```js
function isObjectClassType(type) {
  return godotClasses.has(type);
}

function isClassInheritanceCompatible(actual, declared) {
  return actual === declared || classInheritsFrom(actual, declared) || classInheritsFrom(declared, actual);
}
```

- [x] **Step 2: 新增对象协变访问器证明**

`hasNativeDirectObjectCovariantPropertyAccessorProof(cls, property)` 要求：
- 属性类型是已暴露 Godot Object 类型
- getter 安全、0 参数
- setter 安全、1 参数、返回 `void/Nil`
- getter 返回类型与 setter 参数类型完全一致
- getter/setter 真实类型也是已暴露 Godot Object 类型
- 真实 accessor 类型与属性声明类型继承兼容
- 非 indexed property；indexed property 已由独立计划覆盖

命中时 reason 使用：

```text
native-direct-object-covariant-property-accessor-proof
```

- [x] **Step 3: 生成器使用有效 accessor ABI 类型**

扩展 `effectivePropertyAccessorAbiType(cls, property)`：
- string-like proof 命中时继续返回 getter return type
- object covariant proof 命中时返回 getter return type
- 其他情况保持现状

ptrcall property `returnKind/signatureKey/returnClassId` 必须使用同一个有效类型。

## Task 3: 审计与聚合

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `package.json`
- Generate: `docs/project/full-commercial-framework-final-audit.md`

- [x] **Step 1: 审计输出证据**

审计报告阶段 4 增加：

```text
objectCovariantPropertyAccessorEvidence=true
objectCovariantPropertyAccessorMembers=Control.shortcut_context, GLTFMesh.mesh, AudioStreamOggVorbis.packet_sequence, XRServer.primary_interface
```

- [x] **Step 2: 接入聚合门禁**

将 `test:godot-object-covariant-property-accessor` 接入 `test:high-performance-commercial-next` 和 `test:full-commercial-framework-v2`，确保后续改生成器或 ABI manifest 时不会静默回退。

- [x] **Step 3: 最终验证**

运行：

```powershell
npm.cmd run test:godot-object-covariant-property-accessor
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS；如 native 源码变化导致 freshness gate 失败，读取 `.generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json` 后只重建 stale artifact。

## 边界

- 本计划不处理只读属性，例如 `SceneTree.root`、`Node.multiplayer`，因为当前 typed property thunk 同时生成 get/set，需要单独设计只读/只写 ABI。
- 本计划不处理 indexed property 或 setter 第一参数为 enum index 的属性，例如 `ParticleProcessMaterial.*_curve`，它们属于 indexed/accessor family，不应混入对象协变证明。
- 本计划不处理 Array/Dictionary/PackedArray/Callable generic 成员，它们已有 MethodBind 容器签名族边界，后续按容器 typed object 模型单独推进。
