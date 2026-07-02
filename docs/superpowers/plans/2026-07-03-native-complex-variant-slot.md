# Native Complex Variant Slot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让原生 V8/QuickJS typed ABI 参数支持复杂 Godot Variant slot，使 direct native object 与 `.call(methodId, ...)` 路径不再把 Array、Dictionary、Callable 等复杂参数降级为 nil。

**Architecture:** 在 `JsBradgeTypedValue` 增加 `VARIANT` slot，复杂参数只在需要时携带 Godot `Variant`，基础类型和对象句柄继续走现有 typed fast path。V8/QuickJS 参数 codec 把 JS Array、普通对象、`{__godotType:"Callable"}` 和 JS Function 编码为 `Variant`；generated variant-slow-path thunk 继续通过 `JsBradgeTypedValueCodec::to_variant()` 进入 `Object::callv`。V8/QuickJS 的 raw JS Function 使用 `CallableCustom` 形成真实 Godot Callable，不依赖 TS 侧临时 callbackId。

**Tech Stack:** Godot GDExtension C++、godot-cpp `CallableCustom`、V8、QuickJS-ng、TypeScript facade、Node.js regression tests。

---

### Task 1: typed ABI 复杂参数 slot

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp`
- Test: `tests/native-complex-variant-slot-regression.cjs`

- [ ] **Step 1: Write the failing test**

Create `tests/native-complex-variant-slot-regression.cjs` with assertions that require:

```js
assert.match(header, /VARIANT/);
assert.match(header, /Variant\s+variant_value/);
assert.match(header, /encode_variant\(const Variant &value\)/);
assert.match(cpp, /case JsBradgeTypedValueKind::VARIANT:/);
assert.match(cpp, /return value\.variant_value/);
assert.match(cpp, /out_value = encode_variant\(value\)/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/native-complex-variant-slot-regression.cjs`

Expected: FAIL because `JsBradgeTypedValue` has no complex Variant slot.

- [ ] **Step 3: Implement the ABI slot**

Add `JsBradgeTypedValueKind::VARIANT`, `Variant variant_value`, `encode_variant(const Variant&)`, and `to_variant()` support. Keep `from_variant()` returning typed fast-path values for bool/int/float/string/vector/color, and encode the remaining non-nil variants into `VARIANT`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/native-complex-variant-slot-regression.cjs`

Expected: PASS.

### Task 2: V8 complex argument codec

**Files:**
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Test: `tests/native-v8-complex-variant-slot-regression.cjs`

- [ ] **Step 1: Write the failing test**

Create `tests/native-v8-complex-variant-slot-regression.cjs` with assertions that require:

```js
assert.match(v8, /#include <godot_cpp\/variant\/callable_custom\.hpp>/);
assert.match(v8, /class V8JsFunctionCallable/);
assert.match(v8, /Callable\(memnew\(V8JsFunctionCallable/);
assert.match(v8, /v8_value_to_variant_slow_path/);
assert.match(v8, /value->IsFunction\(\)/);
assert.match(v8, /value->IsArray\(\)/);
assert.match(v8, /__godotType/);
assert.match(v8, /JsBradgeTypedValueCodec::encode_variant/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/native-v8-complex-variant-slot-regression.cjs`

Expected: FAIL because V8 arguments only encode primitives, vectors, colors and typed objects.

- [ ] **Step 3: Implement V8 codec**

Add a local `CallableCustom` subclass for V8 JS functions. Add `v8_value_to_variant_slow_path()` that handles JS Function, Array, `{__godotType:"Callable"}`, `{__godotType:"Vector2/Vector3/Color"}`, typed objects and plain objects. At the end of `v8_value_to_typed_value()`, encode supported complex values with `JsBradgeTypedValueCodec::encode_variant()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/native-v8-complex-variant-slot-regression.cjs`

Expected: PASS.

### Task 3: QuickJS complex argument codec

**Files:**
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Test: `tests/native-quickjs-complex-variant-slot-regression.cjs`

- [ ] **Step 1: Write the failing test**

Create `tests/native-quickjs-complex-variant-slot-regression.cjs` with assertions that require:

```js
assert.match(quickjs, /#include <godot_cpp\/variant\/callable_custom\.hpp>/);
assert.match(quickjs, /class QuickJsFunctionCallable/);
assert.match(quickjs, /Callable\(memnew\(QuickJsFunctionCallable/);
assert.match(quickjs, /quickjs_value_to_variant_slow_path/);
assert.match(quickjs, /JS_IsFunction/);
assert.match(quickjs, /JS_IsArray/);
assert.match(quickjs, /__godotType/);
assert.match(quickjs, /JsBradgeTypedValueCodec::encode_variant/);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/native-quickjs-complex-variant-slot-regression.cjs`

Expected: FAIL because QuickJS arguments only encode primitives, vectors, colors and typed objects.

- [ ] **Step 3: Implement QuickJS codec**

Add a local `CallableCustom` subclass for QuickJS JS functions. Add `quickjs_value_to_variant_slow_path()` that handles JS Function, Array, `{__godotType:"Callable"}`, `{__godotType:"Vector2/Vector3/Color"}`, typed objects and plain objects. At the end of `quickjs_value_to_typed_value()`, encode supported complex values with `JsBradgeTypedValueCodec::encode_variant()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/native-quickjs-complex-variant-slot-regression.cjs`

Expected: PASS.

### Task 4: audit boundary and final verification

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify generated: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Test: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: Update audit assertions**

Require the final audit to state that native V8/QuickJS typed ABI has a complex Variant argument slot, and that raw JS Function -> Godot Callable is implemented through backend `CallableCustom`.

- [ ] **Step 2: Run audit test**

Run: `node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: FAIL until audit generator/docs are updated.

- [ ] **Step 3: Update audit generator and docs**

Move direct native wrapper complex argument support from follow-up boundary to completed evidence for V8/QuickJS. Keep iOS/macOS/JSC/Node.js outside the current final claim.

- [ ] **Step 4: Final verification**

Run:

```powershell
node tests/native-complex-variant-slot-regression.cjs
node tests/native-v8-complex-variant-slot-regression.cjs
node tests/native-quickjs-complex-variant-slot-regression.cjs
npm.cmd run test:godot-typed-api
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: all pass. If native source changed, rebuild Windows/Android QuickJS/V8 artifacts and rerun `npm.cmd run test:native-runtime-build-toolchain`.

---

## Self-Review

- Spec coverage: covers core ABI slot, V8 direct native object path, QuickJS `.call()` path, audit boundary and aggregate verification.
- Non-goal: this plan does not claim C# parity, iOS/macOS/JSC closure, or a measured performance win over GodotJS.
- Performance boundary: primitives and object handles remain typed fast path; complex values allocate Variant only when the JS argument is actually complex.
