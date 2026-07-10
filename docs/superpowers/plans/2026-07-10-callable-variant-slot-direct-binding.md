# Callable Variant 槽 Direct Binding 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将纯 Callable 参数/返回值的 Godot API 从 generic Variant 慢路径迁移到 generated typed direct binding，并保持小游戏 typed ABI 同步。

**Architecture:** Callable 仍使用真实 Godot `Variant::CALLABLE` 作为跨 JS/native 的复杂 Variant 槽，不伪装成字符串、JSON 或 int handle。Analyzer 负责证明纯 Callable + 已有静态类型签名可进入 typed-fast-path；TS/manifest/C++ 生成器负责输出 `CallableVariant | GodotCallableFunction` 类型、`callable` ABI tag、`Callable` C++ 参数/返回值解码和封装。

**Tech Stack:** Node.js 生成器、Godot GDExtension C++、QuickJS/V8 CallableCustom、小游戏 typed ABI manifest。

---

### Task 1: Callable direct binding 红灯测试

**Files:**
- Create: `tests/godot-callable-variant-slot-direct-binding-regression.cjs`
- Modify: `package.json`

- [x] **Step 1: 写失败测试**

新增测试覆盖这些非虚、非 vararg、纯 Callable 或 Callable+静态类型 API：

```js
const required = [
  { className: "MultiplayerSpawner", methodName: "set_spawn_function", returnTag: "void", argumentTags: ["callable"] },
  { className: "MultiplayerSpawner", methodName: "get_spawn_function", returnTag: "callable", argumentTags: [] },
  { className: "SceneMultiplayer", methodName: "set_auth_callback", returnTag: "void", argumentTags: ["callable"] },
  { className: "SceneMultiplayer", methodName: "get_auth_callback", returnTag: "callable", argumentTags: [] },
  { className: "JSONRPC", methodName: "set_method", returnTag: "void", argumentTags: ["string", "callable"] },
  { className: "TextEdit", methodName: "set_tooltip_request_func", returnTag: "void", argumentTags: ["callable"] },
  { className: "RenderingServer", methodName: "request_frame_drawn_callback", returnTag: "void", argumentTags: ["callable"] },
];
```

断言内容：

- `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` 中这些成员进入 `typedFastPathMembers` 和 `nativeDirectCallMembers`，reason 为 `callable-variant-slot-signature-is-static` / `native-direct-callable-variant-slot-method-call`。
- 这些成员不再出现在 `genericVariantMembers`。
- `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json` 中 path 为 `typed-fast-path`，Callable 参数/返回 tag 为 `callable`。
- `native/jsbradge_runtime/generated/godot_typed_bindings.cpp` 中生成函数声明 `Callable` 局部变量，使用 `JsBradgeTypedValueCodec::to_variant(args[index])` 并验证 `Variant::CALLABLE`。
- `Callable` 返回值通过 `typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH` 和 `Variant(ret)` 回传。
- 生成 direct thunk 不调用 `target->callv(StringName(...))`。

- [x] **Step 2: 运行红灯**

Run:

```powershell
npm.cmd run generate:godot-typed-bindings
npm.cmd run generate:godot-ptrcall-bindings
node tests/godot-callable-variant-slot-direct-binding-regression.cjs
```

Expected: FAIL，失败原因是这些成员仍在 `genericVariantMembers` 或 manifest path 仍为 `variant-slow-path`。

### Task 2: Analyzer 将 Callable 证明为 typed direct

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`

- [x] **Step 1: 新增 Callable 签名判定**

新增 `isCallableVariantSlotType(type)`、`isCallableVariantSlotEntry(entry)`，只允许 `Callable` 本身，不放开 `Variant`、`Array`、`Dictionary`、`Signal`。

- [x] **Step 2: 放开 native direct method 判定**

在 `isNativeDirectArgumentType`、`isNativeDirectReturnType`、`isUnsafeNativeDirectType` 中让 `Callable` 走单独分支；方法 reason 输出：

```js
"callable-variant-slot-signature-is-static"
"native-direct-callable-variant-slot-method-call"
```

- [x] **Step 3: 运行红灯测试确认进入下一失败点**

Run:

```powershell
npm.cmd run generate:godot-typed-bindings
node tests/godot-callable-variant-slot-direct-binding-regression.cjs
```

Expected: 可能继续 FAIL，失败点转为 C++ 生成器还未输出 `Callable` 解码/返回。

### Task 3: 生成器输出 Callable typed direct thunk

**Files:**
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`

- [x] **Step 1: TS/manifest tag 支持 Callable**

`tsType("Callable")` 返回 `CallableVariant | GodotCallableFunction`，`typeTag("Callable")` 返回 `callable`。

- [x] **Step 2: C++ 参数/返回类型支持 Callable**

`cppArgType("Callable")` 和 `cppReturnType("Callable")` 返回 `Callable`，并确保生成 C++ include `<godot_cpp/variant/callable.hpp>`。

- [x] **Step 3: 参数解码走真实 Variant::CALLABLE**

`emitDecodeArgument` 对 `Callable` 生成：

```cpp
Callable callback;
Variant callback_variant = JsBradgeTypedValueCodec::to_variant(args[0]);
if (callback_variant.get_type() != Variant::CALLABLE) {
  return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
}
callback = Callable(callback_variant);
```

- [x] **Step 4: 返回值保持真实 Callable Variant**

`emitReturnResult("Callable")` 生成 `VARIANT_SLOW_PATH` + `Variant(ret)`，因为 Callable 是复杂 Variant 槽，不是 POD typed slot。

- [x] **Step 5: 运行测试转绿**

Run:

```powershell
npm.cmd run test:godot-callable-variant-slot-direct-binding
```

Expected: PASS。

### Task 4: 汇总门禁与审计同步

**Files:**
- Modify: `package.json`
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify generated files under `.generated/`, `js-core/generated/`, `native/jsbradge_runtime/generated/`, `mini-game-host/shared-sdk/generated/`

- [x] **Step 1: 聚合测试纳入高性能门禁**

`test:high-performance-commercial-next` 和 `test:full-commercial-framework-v2` 包含 `test:godot-callable-variant-slot-direct-binding`。

- [x] **Step 2: 审计报告输出 Callable direct binding 指标**

报告新增 `callableVariantSlotDirectMembers`、示例成员、边界说明。

- [x] **Step 3: 全量验证**

Run:

```powershell
npm.cmd run test:godot-callable-variant-slot-direct-binding
npm.cmd run test:minigame-typed-abi-analyzer-sync
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 exit 0。
