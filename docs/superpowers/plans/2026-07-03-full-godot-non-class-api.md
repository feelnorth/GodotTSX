# Full Godot Non-Class API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot `extension_api.json` 中的 global enums、utility functions、builtin classes 纳入 Full API Registry 与 TypeScript facade，减少 JsBradge 相对 GodotJS 的全量 API 易用性差距。

**Architecture:** Registry 继续以真实 Godot API dump 为唯一来源，新增 `globalEnums`、`globalConstants`、`utilityFunctions`、`builtinClasses` 四类非 class API。TypeScript facade 生成全局枚举、utility function 调用入口、builtin class metadata/枚举/常量入口；utility function 运行时通过新增 `callUtilityFunction(functionId,args)` bridge 协议进入 typed runtime，后续再把热点 utility 生成 native ptrcall fast path。审计文档必须明确：本阶段闭合的是“可发现、可补全、可调度”的通用入口，不把尚未生成 ptrcall 的 utility 伪装成高性能热点。

**Tech Stack:** Node.js CJS generator、TypeScript facade、Godot extension API dump、JsBradge typed bridge、Node regression tests。

---

### Task 1: Registry 覆盖 Godot 非 class API

**Files:**
- Modify: `tools/godot-full-api-registry/normalize-extension-api.cjs`
- Modify: `tools/godot-full-api-registry/generate-full-api-registry.cjs`
- Modify: `tools/godot-full-api-registry/write-coverage-report.cjs`
- Modify: `tests/godot-full-api-registry-regression.cjs`

- [ ] **Step 1: Write the failing test**

Update `tests/godot-full-api-registry-regression.cjs` to require:

```js
assert.ok(Array.isArray(registry.globalEnums));
assert.ok(Array.isArray(registry.globalConstants));
assert.ok(Array.isArray(registry.utilityFunctions));
assert.ok(Array.isArray(registry.builtinClasses));
assert.ok(registry.globalEnums.length >= 20);
assert.ok(registry.utilityFunctions.length >= 100);
assert.ok(registry.builtinClasses.length >= 30);
assert.ok(registry.globalEnums.some((item) => item.name === "Side"));
assert.ok(registry.utilityFunctions.some((item) => item.name === "sin" && item.returnType === "float"));
assert.ok(registry.builtinClasses.some((item) => item.name === "Vector3" && item.methods.some((method) => method.name === "angle_to")));
assert.ok(coverage.totalGlobalEnums >= registry.globalEnums.length);
assert.ok(coverage.totalUtilityFunctions >= registry.utilityFunctions.length);
assert.ok(coverage.totalBuiltinClasses >= registry.builtinClasses.length);
```

- [ ] **Step 2: Run RED**

Run: `npm.cmd run test:godot-full-api-registry`

Expected: FAIL because registry currently only includes `classes` and `singletons`.

- [ ] **Step 3: Implement registry normalization**

Add normalizers:

```js
function normalizeEnum(enumDef) {
  return {
    name: enumDef.name,
    isBitfield: Boolean(enumDef.is_bitfield || enumDef.isBitfield),
    values: (enumDef.values || []).map((value) => ({ name: value.name, value: value.value })),
  };
}

function normalizeUtilityFunction(fn) {
  return {
    name: fn.name,
    returnType: normalizeType(fn.return_value || fn.return_type || fn.returnType),
    category: fn.category || "general",
    arguments: normalizeArguments(fn.arguments),
    isVararg: Boolean(fn.is_vararg || fn.isVararg),
    hash: fn.hash || null,
  };
}

function normalizeBuiltinClass(cls) {
  return {
    name: cls.name,
    members: (cls.members || []).map((member) => ({ name: member.name, type: normalizeType(member.type) })),
    constants: (cls.constants || []).map((constant) => ({ name: constant.name, type: normalizeType(constant.type), value: String(constant.value) })),
    enums: (cls.enums || []).map(normalizeEnum),
    methods: (cls.methods || []).map((method) => ({
      name: method.name,
      returnType: normalizeType(method.return_value || method.return_type || method.returnValue),
      arguments: normalizeArguments(method.arguments),
      isConst: Boolean(method.is_const || method.isConst),
      isStatic: Boolean(method.is_static || method.isStatic),
      isVararg: Boolean(method.is_vararg || method.isVararg),
      hash: method.hash || null,
    })),
  };
}
```

Include `globalEnums`, `globalConstants`, `utilityFunctions`, `builtinClasses` in the registry.

- [ ] **Step 4: Update coverage report**

Add total counts for the four new categories. Keep class coverage fields unchanged for existing gates.

- [ ] **Step 5: Run GREEN**

Run: `npm.cmd run test:godot-full-api-registry`

Expected: PASS.

### Task 2: Full TypeScript facade exports global enums, utility functions and builtin metadata

**Files:**
- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Modify generated: `js-core/generated/godot.full.generated.ts`
- Modify generated: `js-core/generated/godot.full.generated.d.ts`
- Modify generated: `js-core/generated/godot.full.ids.ts`
- Modify: `tests/godot-full-api-typescript-facade-regression.cjs`
- Create: `tests/godot-full-api-non-class-facade-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write RED tests**

Create `tests/godot-full-api-non-class-facade-regression.cjs` with assertions:

```js
const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");

assert.match(ids, /GODOT_FULL_GLOBAL_ENUM_IDS/);
assert.match(ids, /GODOT_FULL_UTILITY_FUNCTION_IDS/);
assert.match(ids, /GODOT_FULL_BUILTIN_CLASS_IDS/);
assert.match(ts, /export const GodotGlobalSide/);
assert.match(dts, /export declare const GodotGlobalSide/);
assert.match(ts, /export class GodotUtilityFunctions/);
assert.match(ts, /static sin\(angleRad: number\): number/);
assert.match(ts, /callUtilityFunction\(GODOT_FULL_UTILITY_FUNCTION_IDS\["sin"\]/);
assert.match(ts, /export const GODOT_FULL_BUILTIN_CLASS_METADATA/);
assert.match(ts, /Vector3/);
assert.match(ts, /angle_to/);
```

Update `test:godot-full-api-typescript-facade` to run the new regression.

- [ ] **Step 2: Run RED**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: FAIL because no global enum, utility function or builtin metadata is generated.

- [ ] **Step 3: Implement IDs**

Extend `emitIds(registry)` to emit:

```ts
GODOT_FULL_GLOBAL_ENUM_IDS
GODOT_FULL_GLOBAL_CONSTANT_IDS
GODOT_FULL_UTILITY_FUNCTION_IDS
GODOT_FULL_BUILTIN_CLASS_IDS
```

Use stable ranges after existing IDs, e.g. utility starts at `700000`, builtin classes at `800000`.

- [ ] **Step 4: Implement facade emission**

Generate:

```ts
export const GodotGlobalSide = { ... } as const;
export type GodotGlobalSide = (typeof GodotGlobalSide)[keyof typeof GodotGlobalSide];

export class GodotUtilityFunctions {
  static sin(angleRad: number): number {
    return getGodotRuntimeBridge().callUtilityFunction(GODOT_FULL_UTILITY_FUNCTION_IDS["sin"], [angleRad]) as number;
  }
}

export const GODOT_FULL_BUILTIN_CLASS_METADATA = { ... } as const;
```

For utility arguments, reuse `tsArgumentType()` and `uniqueArgumentNames()`. For utility varargs, append `...varargs: readonly GodotVariant[]` after declared arguments.

- [ ] **Step 5: Generate and verify**

Run: `npm.cmd run test:godot-full-api-typescript-facade`

Expected: PASS.

### Task 3: Typed bridge utility dispatch protocol

**Files:**
- Modify: `js-core/godot-typed-api.ts`
- Modify: `dist/js-core/godot-typed-api.js`
- Modify: `dist/js-core/godot-typed-api.d.ts`
- Test: `tests/godot-full-api-non-class-facade-regression.cjs`

- [ ] **Step 1: Extend RED test**

Add a runtime smoke to `tests/godot-full-api-non-class-facade-regression.cjs`:

```js
const calls = [];
const bridge = createGodotBridgeTypedBindingBridge({
  call(op, params) {
    calls.push({ op, params });
    return { ok: true, value: 0.5 };
  },
});
new GodotTypedApi(bridge);
assert.equal(GodotUtilityFunctions.sin(1), 0.5);
assert.deepEqual(calls.at(-1), { op: "typed.utility.call", params: { functionId: GODOT_FULL_UTILITY_FUNCTION_IDS.sin, args: [1] } });
```

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd run build
node tests/godot-full-api-non-class-facade-regression.cjs
```

Expected: FAIL because `NativeTypedBindingBridge` lacks `callUtilityFunction()`.

- [ ] **Step 3: Implement bridge method**

Add `callUtilityFunction(functionId,args)` to `NativeTypedBindingBridge`, `createGodotBridgeTypedBindingBridge()`, `createGlobalTypedBindingBridge()` and `MemoryTypedBindingBridge`. The dictionary bridge op must be:

```ts
typed.utility.call
```

with payload:

```ts
{ functionId, args: args.map(normalizeBridgeArgument) }
```

The global bridge must require namespace method `callUtilityFunction`.

- [ ] **Step 4: Run GREEN**

Run:

```powershell
npm.cmd run build
node tests/godot-full-api-non-class-facade-regression.cjs
```

Expected: PASS.

### Task 4: Audit and documentation boundary

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify generated: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `docs/project/api-overview.md`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`

- [ ] **Step 1: Write/update assertions**

Require audit wording:

```text
globalEnums
utilityFunctions
builtinClasses
utility function 运行时入口已进入 typed bridge 协议
utility function 热点 ptrcall 仍是后续性能化边界
```

- [ ] **Step 2: Run RED**

Run: `node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: FAIL until audit generator/docs are updated.

- [ ] **Step 3: Update docs**

Update the final audit to count global enums, utility functions and builtin classes. Update GodotJS gap audit to remove “utility functions、global enums、builtin class 全量强类型仍属于后续扩展边界” from the current gap list, but keep “utility function native ptrcall 热点优化” as a performance follow-up.

- [ ] **Step 4: Run GREEN**

Run: `node tests/full-commercial-framework-final-audit-regression.cjs`

Expected: PASS.

### Task 5: Final verification

**Files:**
- All above

- [ ] **Step 1: Run full verification**

Run:

```powershell
npm.cmd run test:godot-full-api-registry
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:godot-typed-api
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: all pass.

- [ ] **Step 2: Commit and push**

Run:

```powershell
git add -A
git commit -m "feat: expose full godot non-class api"
git push
```

Expected: current branch pushed with clean working tree.

---

## Self-Review

- Spec coverage: covers registry, TS facade, bridge protocol, docs and aggregate verification.
- Scope boundary: does not claim native utility ptrcall fast path or external performance superiority.
- Commercial relevance: removes a GodotJS usability gap without adding project-specific gameplay code or platform-side business logic.
