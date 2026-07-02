# Utility Native Fast Path Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot `utility_functions` 从“TypeScript facade 可调度入口”推进到原生 typed fast path，让 `typed.utility.call` 在 native runtime 中通过生成式 thunk 直接调用 Godot `UtilityFunctions`。

**Architecture:** Full API Registry 仍是唯一 API 来源；typed fast path analyzer 自动筛选非 vararg、参数和返回值均为静态基础类型的 utility function。生成器在 `godot_ptrcall_bindings.*` 中生成 utility thunk 并注册到 `JsBradgeTypedBindingRegistry`，runtime 收到 `typed.utility.call` 后编码参数、调用 registry、返回 typed result。首批只覆盖 `bool/int/float/String/void` 等安全签名，不把 `Variant`、`Array`、`Dictionary`、`Callable`、`Object` 等复杂类型伪装成 fast path。

**Tech Stack:** Node.js CJS generator、Godot C++ GDExtension、`UtilityFunctions`、`JsBradgeTypedValue`、typed bridge、source regression tests。

---

### Task 1: Analyzer 输出 utility fast path 候选

**Files:**
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tests/godot-typed-fast-path-analyzer-regression.cjs`

- [ ] **Step 1: Write the failing test**

Update `tests/godot-typed-fast-path-analyzer-regression.cjs` to require:

```js
assert.ok(Array.isArray(report.utilityFastPathFunctions));
assert.ok(Array.isArray(report.utilityGenericVariantFunctions));
assert.ok(Array.isArray(report.utilityPtrcallCandidates));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sin" && item.reason === "utility-signature-is-static"));
assert.ok(report.utilityFastPathFunctions.some((item) => item.function === "sqrt"));
assert.ok(report.utilityPtrcallCandidates.some((item) => item.function === "sin"));
assert.ok(report.utilityGenericVariantFunctions.some((item) => item.function === "lerp"));
```

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd run test:godot-typed-fast-path-analyzer
```

Expected: FAIL because the analyzer currently reports only class members and ptrcall member candidates.

- [ ] **Step 3: Implement analyzer support**

Add safe utility type checks:

```js
const nativeUtilityValueTypes = new Set(["void", "bool", "int", "float", "String", "StringName", "NodePath"]);

function isNativeUtilityType(type) {
  return nativeUtilityValueTypes.has(String(type || "void"));
}
```

For every `registry.utilityFunctions` entry:

```js
if (!fn.isVararg && isNativeUtilityType(fn.returnType) && fn.arguments.every((arg) => isNativeUtilityType(arg.type))) {
  utilityFastPathFunctions.push({ function: fn.name, id: fn.functionId ?? null, reason: "utility-signature-is-static" });
  utilityPtrcallCandidates.push({ function: fn.name, reason: "utility-signature-is-static" });
} else {
  utilityGenericVariantFunctions.push({ function: fn.name, reason: "requires-generic-variant-types-or-vararg" });
}
```

Keep existing class member report fields unchanged.

- [ ] **Step 4: Run GREEN**

Run:

```powershell
npm.cmd run test:godot-typed-fast-path-analyzer
```

Expected: PASS.

### Task 2: Registry supports generated utility thunks

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`
- Modify: `tests/native-typed-binding-runtime-regression.cjs`

- [ ] **Step 1: Write the failing test**

Update `tests/native-typed-binding-runtime-regression.cjs` to require:

```js
assertContains(registryHeader, "JsBradgeTypedUtilityThunk", "typed binding registry header");
assertContains(registryHeader, "register_utility_function", "typed binding registry header");
assertContains(registryHeader, "call_utility_function", "typed binding registry header");
assertContains(registryCpp, "register_utility_function", "typed binding registry implementation");
assertContains(registryCpp, "call_utility_function", "typed binding registry implementation");
```

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd run test:native-typed-binding-runtime
```

Expected: FAIL because utility thunks are not registered or callable.

- [ ] **Step 3: Implement registry API**

Add:

```cpp
typedef JsBradgeTypedCallResult (*JsBradgeTypedUtilityThunk)(
    const JsBradgeTypedValue *args,
    int arg_count);

void register_utility_function(uint32_t function_id, JsBradgeTypedUtilityThunk thunk);
JsBradgeTypedCallResult call_utility_function(uint32_t function_id, const JsBradgeTypedValue *args, int arg_count);
HashMap<uint32_t, JsBradgeTypedUtilityThunk> utility_functions;
```

`call_utility_function()` returns `make_not_bound_error()` when missing.

- [ ] **Step 4: Run GREEN**

Run:

```powershell
npm.cmd run test:native-typed-binding-runtime
```

Expected: PASS.

### Task 3: Runtime dispatches `typed.utility.call`

**Files:**
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_runtime.cpp`
- Modify: `tests/native-typed-binding-runtime-regression.cjs`

- [ ] **Step 1: Write the failing test**

Update `tests/native-typed-binding-runtime-regression.cjs` to require:

```js
assertContains(runtimeCpp, "typed.utility.call", "native runtime typed utility dispatch");
assertContains(runtimeCpp, "dispatch_typed_utility_call", "native runtime typed utility dispatch");
assertContains(runtimeCpp, "call_utility_function", "native runtime typed utility dispatch");
assertNotContains(runtimeCpp, "papi.utility", "native runtime typed utility dispatch");
```

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd run test:native-typed-binding-runtime
```

Expected: FAIL because runtime does not route `typed.utility.call`.

- [ ] **Step 3: Implement runtime dispatch**

Add `dispatch_typed_utility_call(const Dictionary &params)` beside typed object dispatch. It must:

- read numeric `functionId`;
- read `args` array;
- decode with `decode_typed_api_argument()`;
- encode each supported value with `encode_runtime_typed_value()`;
- reject complex values with `typed_utility_arg_type_mismatch`;
- call `typed_binding_registry.call_utility_function(function_id, typed_args.data(), typed_args.size())`;
- return `make_typed_registry_result("typed.utility.call", call_result, "typed_utility_not_bound")`.

Add this branch to `dispatch_api_call()` before legacy fallback:

```cpp
if (op == "typed.utility.call") {
  return dispatch_typed_utility_call(params);
}
```

- [ ] **Step 4: Run GREEN**

Run:

```powershell
npm.cmd run test:native-typed-binding-runtime
```

Expected: PASS.

### Task 4: Generate utility native thunks

**Files:**
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Modify generated: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.h`
- Modify generated: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`
- Modify: `tests/godot-ptrcall-bindings-regression.cjs`

- [ ] **Step 1: Write the failing test**

Update `tests/godot-ptrcall-bindings-regression.cjs` to require:

```js
assert.match(cpp, /#include <godot_cpp\/variant\/utility_functions.hpp>/);
assert.match(cpp, /jsb_utility_call_sin/);
assert.match(cpp, /UtilityFunctions::sin/);
assert.match(cpp, /registry\.register_utility_function\(\d+, jsb_utility_call_sin\)/);
assert.match(cpp, /decode_float\(args\[0\], angle_rad\)/);
assert.match(cpp, /JsBradgeTypedValueCodec::encode_float\(ret\)/);
assert.doesNotMatch(cpp, /UtilityFunctions::lerp/);
```

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd run test:godot-ptrcall-bindings
```

Expected: FAIL because no utility thunk is generated.

- [ ] **Step 3: Implement generator**

Read both:

- `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`
- `.generated/godot-full-api-registry/godot-full-api-registry.json`

Build a stable function ID map using the same numeric range as `GODOT_FULL_UTILITY_FUNCTION_IDS`:

```js
const utilityFunctionIds = Object.fromEntries(registry.utilityFunctions.map((fn, index) => [fn.name, 720000 + index]));
```

For every `report.utilityPtrcallCandidates` item with a matching registry function, emit:

```cpp
static JsBradgeTypedCallResult jsb_utility_call_sin(const JsBradgeTypedValue *args, int arg_count) {
  if (arg_count != 1) {
    result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
    return result;
  }
  double angle_rad = 0.0;
  if (!decode_float(args[0], angle_rad)) {
    result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
    return result;
  }
  const double ret = UtilityFunctions::sin(angle_rad);
  result.value.kind = JsBradgeTypedReturnKind::FLOAT;
  result.value.typed = JsBradgeTypedValueCodec::encode_float(ret);
  return result;
}
```

The generated file must also include local decode helpers for `bool/int/float/String/StringName/NodePath` as needed.

- [ ] **Step 4: Run GREEN**

Run:

```powershell
npm.cmd run test:godot-ptrcall-bindings
```

Expected: PASS.

### Task 5: Audit and verification

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify generated: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/api-overview.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: Update audit assertions**

Require final audit to say:

```text
utilityNativeFastPathFunctions=
utilityPtrcallCandidates=
typed.utility.call native fast path 已生成
Variant/Array/Dictionary/Callable utility 仍走 generic 或后续扩展边界
```

- [ ] **Step 2: Run RED**

Run:

```powershell
node tests/full-commercial-framework-final-audit-regression.cjs
```

Expected: FAIL until docs and generator are updated.

- [ ] **Step 3: Update docs**

Update the final audit and GodotJS gap audit:

- remove “utility function 热点 ptrcall 仍是后续性能化边界” as a broad statement;
- replace it with “首批静态签名 utility function 已生成 native fast path”;
- keep complex utility signatures as a later boundary.

- [ ] **Step 4: Run full verification**

Run:

```powershell
npm.cmd run test:godot-typed-fast-path-analyzer
npm.cmd run test:native-typed-binding-runtime
npm.cmd run test:godot-ptrcall-bindings
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: all pass.

- [ ] **Step 5: Commit and push**

Run:

```powershell
git add -A
git commit -m "perf: generate utility native fast path"
git push
```

Expected: branch pushed with clean working tree.

---

## Self-Review

- Spec coverage: advances the remaining utility ptrcall gap without changing game business code or platform-specific gameplay.
- Scope boundary: first batch covers static utility signatures only; complex Variant/Array/Dictionary/Callable utilities remain explicit follow-up, not hidden fallback.
- TDD: every production change is guarded by a RED regression before implementation.
