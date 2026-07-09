# Readonly Property Accessor Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot Full API Registry 中只有安全 getter、没有 setter 的静态类型属性纳入 typed/native direct getter 与 MethodBind::ptrcall getter 路径，同时在 TS facade、`.d.ts` 和 ABI manifest 中明确只读属性，不再为只读属性生成伪 setter。

**Architecture:** 继续以 `.generated/godot-full-api-registry/godot-full-api-registry.json` 作为唯一事实源。Analyzer 通过通用规则识别只读属性：非 indexed、getter 安全、getter 0 参数、无 setter、getter 返回类型可 typed 编码，并把成员标记为 `native-direct-readonly-property-accessor-proof`。生成器只为只读属性生成 getter thunk、只注册 getter、TS facade/d.ts 输出 `readonly` 属性和 getter helper，不输出 setter helper；ptrcall metadata 只解析 getter MethodBind，不声明 setter。

**Tech Stack:** Node.js CJS generator/test、Godot 4.6 GDExtension C++、Godot headless runtime validation、TypeScript generated facade、Superpowers TDD、中文审计报告。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-readonly-property-accessor-regression.cjs` | 静态 RED/GREEN 门禁，证明只读属性进入 typed/native direct、manifest 标 readonly、TS 不生成 setter、C++ 不生成 setter thunk |
| `godot-js-bridge-demo/tests/headless_readonly_property_accessor_validation.gd` | Godot headless 运行时读取 `Timer.time_left`，验证真实 MethodBind::ptrcall getter 命中 |
| `tests/run-godot-readonly-property-accessor-validation.cjs` | Godot headless runner |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 新增只读访问器证明和 reason |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` | 只读属性只生成 getter、只注册 getter、TS facade/d.ts/manifest 标 readonly |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | property ptrcall metadata 支持 getter-only，setter 为空 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 最终审计报告输出只读属性证据 |
| `tests/full-commercial-framework-final-audit-regression.cjs` | 审计回归断言 |
| `package.json` | 接入本阶段门禁和聚合门禁 |

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-readonly-property-accessor-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_readonly_property_accessor_validation.gd`
- Create: `tests/run-godot-readonly-property-accessor-validation.cjs`
- Modify: `package.json`

- [x] **Step 1: 写静态 RED 测试**

`tests/godot-readonly-property-accessor-regression.cjs` 必须断言以下成员：

```js
const required = [
  { className: "Timer", propertyName: "time_left", getter: "get_time_left", effectiveKind: "float" },
  { className: "SceneTree", propertyName: "root", getter: "get_root", effectiveKind: "Window" },
  { className: "Node", propertyName: "multiplayer", getter: "get_multiplayer", effectiveKind: "MultiplayerAPI" },
  { className: "World3D", propertyName: "space", getter: "get_space", effectiveKind: "RID" },
];
```

每个成员必须满足：
- `nativeDirectPropertyMembers` 中 reason 为 `native-direct-readonly-property-accessor-proof`
- 不出现在 `genericVariantMembers`
- typed ABI manifest 中 `readonly === true`、`writable === false`、`path === "typed-fast-path"`
- `SceneTree.root` manifest 类型必须使用真实 getter ABI 类型 `Window`
- generated typed C++ 中有 `jsb_typed_get_*` 且调用真实 getter
- generated typed C++ 中没有对应 `jsb_typed_set_*`
- generated C++ 注册表不注册对应 setter
- TS generated facade/d.ts 中属性是 `readonly`，有 `getXxx()`，没有 `setXxx()`
- ptrcall metadata 使用 `property:<effectiveKind>`，并且 setter name 为空

- [x] **Step 2: 写运行时 RED 验证**

`godot-js-bridge-demo/tests/headless_readonly_property_accessor_validation.gd` 创建 `Timer`，通过 `call_typed_property_get` 或已有测试 helper 读取 `time_left`，并读取 `get_methodbind_ptrcall_report()` 验证：

```text
readonly_property_accessor_validation_passed readonlyPropertyAccessorEvidence=true dispatchCount>=1
```

报告中 `Timer.time_left` 必须包含：
- `returnKind=float`
- `signatureKey=property:float`
- getter resolved
- setter 未 resolved 或 setter name 为空

- [x] **Step 3: 接入 npm script 并确认失败**

在 `package.json` 增加：

```json
"test:godot-readonly-property-accessor": "npm run generate:godot-typed-bindings && npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-readonly-property-accessor-regression.cjs && node tests/run-godot-readonly-property-accessor-validation.cjs"
```

运行：

```powershell
npm.cmd run test:godot-readonly-property-accessor
```

Expected: FAIL，原因是这些只读属性当前仍是 variant slow path 或仍被生成伪 setter。

## Task 2: Analyzer 与有效只读 ABI 类型

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`

- [x] **Step 1: 新增只读属性判断**

实现通用 helper：

```js
function hasPropertyGetter(property) {
  return typeof (property.getter || property.getter_name) === "string" && String(property.getter || property.getter_name).length > 0;
}

function hasPropertySetter(property) {
  return typeof (property.setter || property.setter_name) === "string" && String(property.setter || property.setter_name).length > 0;
}

function isReadonlyProperty(property) {
  return hasPropertyGetter(property) && !hasPropertySetter(property);
}
```

- [x] **Step 2: 新增只读访问器证明**

实现 `hasNativeDirectReadonlyPropertyAccessorProof(cls, property)`，要求：
- 非 indexed property
- `isReadonlyProperty(property) === true`
- getter 存在且 `isSafeAccessorMethod(getter)`
- getter 参数数为 0
- getter 返回类型可 typed/native direct return 编码
- getter 返回类型与属性声明类型兼容：相同、String/StringName/NodePath ABI 兼容、整数/enum ABI 兼容，或 Godot Object 继承兼容

命中时 reason 使用：

```text
native-direct-readonly-property-accessor-proof
```

- [x] **Step 3: 有效 accessor ABI 类型使用 getter return**

扩展 `effectivePropertyAccessorAbiType(cls, property)`：只读 proof 命中时返回 getter return type。例如 `SceneTree.root` 的属性声明是 `Node`，但有效 ABI 类型必须是 `Window`。

## Task 3: 生成器输出只读属性

**Files:**
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: generated files under `js-core/generated`, `dist/js-core/generated`, `native/jsbradge_runtime/generated`, `mini-game-host/shared-sdk/generated`

- [x] **Step 1: C++ 只生成 getter thunk**

在 `emitCpp()` 的 property 循环中：
- 所有属性继续生成 getter thunk
- 只有 `hasPropertySetter(property)` 或非只读 fallback 属性才生成 setter thunk
- 只读属性不生成 `jsb_typed_set_${class}_${property}`
- 只读属性不调用 `target->set(...)` fallback

- [x] **Step 2: C++ 注册表只注册存在的 setter**

在 property registration 阶段：
- 所有属性注册 getter
- 只有非只读属性注册 setter

- [x] **Step 3: TS facade/d.ts 输出 readonly**

在 `emitTs()` 和 `emitTsDeclarations()` 中：
- 只读属性输出 `get publicName()`
- 不输出 `set publicName(value)`
- 不输出 `setXxx(value)` helper
- `.d.ts` 输出 `readonly publicName: Type`
- 保留 `getXxx(): Type`

- [x] **Step 4: manifest 标注读写能力**

typed ABI manifest 与 object model manifest 的属性节点增加：

```json
"readonly": true,
"writable": false
```

普通可写属性输出：

```json
"readonly": false,
"writable": true
```

## Task 4: ptrcall 与运行时证据

**Files:**
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Modify generated: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`
- Test: `godot-js-bridge-demo/tests/headless_readonly_property_accessor_validation.gd`

- [x] **Step 1: property metadata 支持 getter-only**

`methodBindHotspotMetadata()` 对只读属性：
- `getter_name` 使用属性 getter
- `getter_hash` 使用 getter hash
- `setter_name` 为空
- `setter_hash` 为 0
- `signatureKey` 使用 `property:<effective accessor ABI type>`

- [x] **Step 2: 运行时 getter dispatch 不要求 setter**

确认 `dispatch_property_getter_methodbind_ptrcall()` 只要求 getter method bind；如现有 `is_property_signature_family_hotspot()` 因 setter 缺失拒绝 getter-only，则调整为 getter/setter 分别检查：
- getter dispatch 只要求 getter
- setter dispatch 只要求 setter

- [x] **Step 3: 跑本阶段门禁**

运行：

```powershell
npm.cmd run test:godot-readonly-property-accessor
```

Expected: PASS，Godot headless 输出 `readonly_property_accessor_validation_passed readonlyPropertyAccessorEvidence=true`。

## Task 5: 审计与聚合门禁

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `package.json`
- Generate: `docs/project/full-commercial-framework-final-audit.md`

- [x] **Step 1: 审计输出只读证据**

最终审计报告阶段 4 增加：

```text
readonlyPropertyAccessorEvidence=true
readonlyPropertyAccessorCount=<number>
readonlyPropertyAccessorMembers=Timer.time_left, SceneTree.root, Node.multiplayer, World3D.space
```

- [x] **Step 2: 接入聚合门禁**

将 `test:godot-readonly-property-accessor` 接入：
- `test:high-performance-commercial-next`
- `test:full-commercial-framework-v2`

- [x] **Step 3: 最终验证**

运行：

```powershell
npm.cmd run test:godot-readonly-property-accessor
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

如果 native generated C++ 变更导致 freshness gate 失败，读取 `.generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json`，只重建 stale artifact，再复跑 `npm.cmd run test:native-runtime-build-toolchain`。

## 边界

- 本计划只处理 getter-only 只读属性，不处理 setter-only 只写属性。当前 registry 样本中商业价值优先级更高的是只读 getter。
- 本计划不把 Array/Dictionary/PackedArray/Callable 属性伪装成 typed/native direct；复杂容器继续走已有容器签名族或后续 typed object model 阶段。
- 本计划不声明整体性能超过 GodotJS/C#；只声明只读属性从 slow/fallback 推进到 typed/native direct 和 MethodBind::ptrcall getter 证据闭合。
