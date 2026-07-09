# Property Setter Return Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot API dump 明确声明为属性 setter、且 setter 返回值只表示状态码的属性访问器纳入 typed/direct path。

**Architecture:** 不做成员白名单特调；从真实 Godot registry 的 property getter/setter 元数据推导安全性。getter 必须无参，setter 必须单参，getter 返回值与 setter 入参必须和属性类型 ABI 兼容；setter 返回值只允许 `enum::Error` 或 `bool`，生成 setter thunk 时显式忽略返回值。

**Tech Stack:** Node.js 生成器、Godot full API registry、native GDExtension typed bindings、小游戏 shared typed ABI manifest、MethodBind ptrcall metadata。

---

### Task 1: 回归测试

**Files:**
- Create: `tests/godot-property-setter-return-accessor-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

测试以下真实 Godot 成员：
- `CompressedTextureLayered.load_path`
- `CompressedTexture3D.load_path`
- `CompressedTexture2D.load_path`
- `XRInterface.xr_play_area_mode`
- `XRInterface.environment_blend_mode`

断言：
- `nativeDirectPropertyMembers` 里存在这些成员，reason 为 `native-direct-setter-return-ignored-property-accessor-proof`。
- `genericVariantMembers` 里不存在这些成员。
- `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json` 中 path 为 `typed-fast-path`。
- generated C++ getter/setter 直接调用真实 accessor，不走 `target->get(StringName(...))` / `target->set(StringName(...))`。
- ptrcall metadata 使用有效属性 ABI，例如 `property:String` 或 `property:enum::XRInterface.PlayAreaMode`。

- [ ] **Step 2: 验证 RED**

Run: `npm.cmd run generate:godot-typed-bindings && npm.cmd run generate:godot-ptrcall-bindings && node tests/godot-property-setter-return-accessor-regression.cjs`

Expected: FAIL，因为当前 analyzer 仍把这些成员留在 `requires-native-direct-safety-proof:property-accessor`。

### Task 2: Analyzer 证明规则

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`

- [ ] **Step 1: 增加 setter 返回值判定**

新增 `isIgnorablePropertySetterReturnType(type)`：
- `enum::Error`：Godot setter 调用失败状态码，属性写入语义不消费返回值。
- `bool`：Godot setter 成功状态，属性写入语义不消费返回值。

- [ ] **Step 2: 增加 proof 函数**

新增 `hasNativeDirectSetterReturnIgnoredPropertyAccessorProof(cls, property)`，条件：
- 属性类型是 native direct property type。
- getter/setter 方法安全。
- getter 0 参数，setter 1 参数。
- getter return type 与 property type ABI 兼容。
- setter 第一个参数与 property type ABI 兼容。
- setter return type 命中 `isIgnorablePropertySetterReturnType`。

- [ ] **Step 3: 纳入 typed path**

在属性分类中把该 proof 加入 typed/direct property 条件，并给出 reason `native-direct-setter-return-ignored-property-accessor-proof`。

### Task 3: TS/C++ 生成器同步

**Files:**
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`

- [ ] **Step 1: 同步 proof 规则**

添加与 analyzer 同名的 setter-return ignored proof，保证 path 判定与 analyzer 一致。

- [ ] **Step 2: 同步有效 ABI 类型**

`effectivePropertyTypedType()` 对 `int` 属性但 getter/setter 是 enum 的情况继续返回 enum 类型，使 TS facade 仍是 `number`，C++ thunk 使用 enum 原生类型，小游戏 tag 仍是 `int`。

### Task 4: ptrcall metadata 同步

**Files:**
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`

- [ ] **Step 1: 同步 setter-return ignored proof**

`effectivePropertyAccessorAbiType(property, getter, setter)` 对该 proof 返回 getter return type。这样 XR 属性的 signatureKey 是 `property:enum::XRInterface.PlayAreaMode`，而不是退回 `property:int` 或 Variant path。

### Task 5: 审计与门禁

**Files:**
- Modify: `package.json`
- Modify: generated artifacts under `.generated/`, `js-core/generated/`, `native/jsbradge_runtime/generated/`, `mini-game-host/shared-sdk/generated/`
- Modify if needed: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 加入门禁脚本**

新增 `test:godot-property-setter-return-accessor`，并加入：
- `test:high-performance-commercial-next`
- `test:full-commercial-framework-v2`

- [ ] **Step 2: 生成并验证**

Run:
- `npm.cmd run test:godot-property-setter-return-accessor`
- `npm.cmd run test:minigame-typed-abi-analyzer-sync`
- `npm.cmd run test:high-performance-commercial-next`
- `npm.cmd run test:full-commercial-framework-v2`
- `npm.cmd run test:commercial-source-chinese-readability`
- `git diff --check`

Expected: 全部 exit 0。
