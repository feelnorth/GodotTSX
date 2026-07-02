# Godot Callable 参数闭合 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Full API 中声明为 Godot `Callable` 的参数不再只是类型占位，而是支持 `CallableVariant(target, method)` 和 TS 函数参数进入真实 runtime 调用链。

**Architecture:** TS 层统一把 `CallableVariant` 和函数参数编码为 `{"__godotType":"Callable"}` 结构；native 字典调度路径在遇到复杂 Variant 参数时从 generated method metadata 解析真实 Godot 方法名，并走 `Object::callv` 的 generic fallback。基础类型和 ptrcall 候选继续走 typed fast path，避免为了兼容复杂参数牺牲热路径。

**Tech Stack:** TypeScript runtime facade、Godot GDExtension C++ runtime、generated Full API、Node.js regression tests、Godot Variant/Callable。

---

### Task 1: TS Callable 运行时模型

**Files:**
- Modify: `js-core/godot-variant-types.ts`
- Modify: `js-core/godot-typed-api.ts`
- Test: `tests/godot-callable-parameter-closure-regression.mjs`

- [x] **Step 1: Write the failing test**

```js
import assert from "node:assert/strict";
import {
  CallableVariant,
  GodotTypedApi,
  createGodotBridgeTypedBindingBridge,
  dispatchTypedCallableCallback,
  unregisterTypedCallableCallback,
} from "../dist/js-core/index.js";
import { Tween } from "../dist/js-core/generated/godot.full.generated.js";

const calls = [];
const bridge = createGodotBridgeTypedBindingBridge({
  call(op, params) {
    calls.push({ op, params });
    return { ok: true, value: undefined };
  },
});
new GodotTypedApi(bridge);

const tween = new Tween(101);
let invoked = false;
tween.tweenCallback(() => {
  invoked = true;
  return "ok";
});

const functionArg = calls.at(-1).params.args[0];
assert.equal(functionArg.__godotType, "Callable");
assert.match(functionArg.callbackId, /^jsb_callable_cb_\d+$/);
assert.equal(dispatchTypedCallableCallback({ callbackId: functionArg.callbackId, args: [1, 2] }), "ok");
assert.equal(invoked, true);
assert.equal(unregisterTypedCallableCallback(functionArg.callbackId), true);

const targetCallable = new CallableVariant({ __godotType: "TypedObjectRef", handle: 7 }, "play");
tween.tweenCallback(targetCallable);
const targetArg = calls.at(-1).params.args[0];
assert.equal(targetArg.__godotType, "Callable");
assert.equal(targetArg.method, "play");
assert.equal(targetArg.target.__godotType, "TypedObjectRef");
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm.cmd run build`

Run: `node tests/godot-callable-parameter-closure-regression.mjs`

Expected: FAIL because callable callback registry/export or `CallableVariant.toGodotVariant()` is missing, and generated `tweenCallback` does not accept a TS function.

- [x] **Step 3: Implement TS Callable registry and encoding**

Add `GodotCallableFunction`, `TypedCallableEventPayload`, `registerTypedCallableCallback()`, `unregisterTypedCallableCallback()`, `dispatchTypedCallableCallback()` and callable normalization. `CallableVariant` must emit `__godotType: "Callable"` with either `target/method` or `callbackId`.

- [x] **Step 4: Run test to verify it passes**

Run: `npm.cmd run build`

Run: `node tests/godot-callable-parameter-closure-regression.mjs`

Expected: PASS.

### Task 2: Full API 生成器接受 TS 函数 Callable

**Files:**
- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Modify generated: `js-core/generated/godot.full.generated.ts`
- Modify generated: `js-core/generated/godot.full.generated.d.ts`
- Test: `tests/godot-full-api-complex-type-facade-regression.cjs`

- [x] **Step 1: Write the failing test**

Update assertions to require:

```js
assert.match(source, /import type \{[^}]*GodotCallableFunction/);
assert.match(source, /tweenCallback\(callback: CallableVariant \| GodotCallableFunction\): CallbackTweener/);
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: FAIL because generated facade only has `CallableVariant`.

- [x] **Step 3: Update generator**

Map Godot `Callable` to `CallableVariant | GodotCallableFunction` for arguments while keeping return/property type as `CallableVariant`. Add the import where needed.

- [x] **Step 4: Regenerate and verify**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: PASS.

### Task 3: Native Callable complex fallback

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
- Modify: `native/jsbradge_runtime/core/native_godot_variant_codec.cpp`
- Test: `tests/native-callable-variant-dispatch-regression.cjs`

- [x] **Step 1: Write the failing test**

Assert source evidence for:

```js
assert.match(runtimeCpp, /HashMap<uint64_t,\s*StringName>\s+typed_method_godot_names/);
assert.match(runtimeCpp, /visit_generated_godot_typed_methods/);
assert.match(runtimeCpp, /callbackId/);
assert.match(runtimeCpp, /_on_api_callable_/);
assert.match(runtimeCpp, /target->callv\(method_name,\s*variant_args\)/);
assert.match(runtimeCpp, /has_complex_typed_api_argument/);
assert.match(codecCpp, /godot_type == "Callable"/);
assert.match(codecCpp, /callbackId/);
```

- [x] **Step 2: Run test to verify it fails**

Run: `node tests/native-callable-variant-dispatch-regression.cjs`

Expected: FAIL because runtime has no callable callbackId decode and no complex fallback.

- [x] **Step 3: Implement native fallback**

Populate `typed_method_godot_names` from generated method metadata. In `dispatch_typed_object_call()`, decode raw arguments once. If all arguments encode to `JsBradgeTypedValue`, continue typed fast path. If any decoded argument is `Callable/Array/Dictionary/Variant` and the method name is known, call `target->callv(method_name, decoded_args)` and return encoded result. Decode `{"__godotType":"Callable","callbackId":"..."}` to `Callable(runtime, "_on_api_callable_N").bind(callbackId)` for 0-4 arguments.

- [x] **Step 4: Run test to verify it passes**

Run: `node tests/native-callable-variant-dispatch-regression.cjs`

Expected: PASS.

### Task 4: 审计边界更新

**Files:**
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Test: `tests/full-commercial-framework-final-audit-regression.cjs`

- [x] **Step 1: Write/update assertions**

Callable 参数闭合完成后，审计必须说明：

```text
Callable 参数：TS 函数和 CallableVariant 已接入 native/web 字典调度闭环
Direct native wrapper 的复杂参数路径仍需要下一阶段 complex slot 或 backend 原生对象模型支持
```

- [x] **Step 2: Run audit test**

Run: `node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: FAIL until docs are updated.

- [x] **Step 3: Update Chinese docs**

Remove the old blanket statement “当前仍不宣称任意 Callable 参数完整闭合”， replace with a precise boundary: web/native dictionary path is closed; direct V8/QuickJS object wrapper complex arg slot remains follow-up unless implemented in this phase.

- [x] **Step 4: Final verification**

Run:

```powershell
npm.cmd run test:godot-typed-api
npm.cmd run test:godot-full-api-typescript-facade
node tests/godot-callable-parameter-closure-regression.mjs
node tests/native-callable-variant-dispatch-regression.cjs
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: all pass. If any command fails, fix before reporting.

---

## Self-Review

- 覆盖范围：计划覆盖 TS 参数模型、Full API facade、native runtime fallback、文档审计。
- 非目标：本计划不宣称 direct native wrapper 的任意复杂参数已经完整闭合，除非本阶段继续实现 complex slot 并补充测试。
- 性能边界：基础类型和 ptrcall 候选仍走 typed fast path；复杂 Callable 参数走 explicit generic fallback。
