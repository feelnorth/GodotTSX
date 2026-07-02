# Godot 复杂 Variant 强类型 Facade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Full API TypeScript facade 从 Full API Registry 自动生成复杂 Variant、TypedArray、PackedArray、Callable、Signal、RID 和 Godot 对象引用的可用强类型，减少大型项目 API 使用时落到 `GodotVariant` 的范围。

**Architecture:** 在 `tools/generate-godot-full-api/generate-godot-full-api.cjs` 中把 `tsType()` 升级为 registry-aware 类型映射：基础类型、对象类名、枚举/bitfield、typedarray、typeddictionary、PackedArray、Callable、Signal、RID 都映射到明确 TS 类型；无法静态证明的 union 或内部编码继续保守回退到 `GodotVariant`。`js-core/godot-variant-types.ts` 补齐缺失的 packed array 类型别名，generated facade 用 type-only import 复用这些类型。

**Tech Stack:** Node.js CJS 生成器、TypeScript 5.6、Godot 4 Full API Registry、`js-core/godot-variant-types.ts`、`js-core/generated/godot.full.*`、npm 自动门禁。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-full-api-complex-type-facade-regression.cjs` | 新增 RED/GREEN 回归，验证复杂类型不再泛化为 `GodotVariant` |
| `tools/generate-godot-full-api/generate-godot-full-api.cjs` | 升级 `tsType`，支持 registry-aware 对象类、枚举、TypedArray、PackedArray、Dictionary、Callable、Signal、RID |
| `js-core/godot-variant-types.ts` | 补齐 `PackedByteArray`、`PackedInt64Array`、`PackedStringArray`、`PackedVector4Array` 类型别名 |
| `js-core/generated/godot.full.generated.ts` | 重新生成强类型 facade |
| `js-core/generated/godot.full.generated.d.ts` | 重新生成声明文件 |
| `dist/js-core/generated/*`、`dist/js-core/godot-variant-types.*` | `npm run build` 同步产物 |
| `package.json` | 将新增测试接入 `test:godot-full-api-typescript-facade` |
| `docs/project/godotjs-full-commercial-gap-audit.md` | 把 TypedArray/PackedArray/Callable/Signal/Object 引用强类型缺口更新为已形成基线，保留更深层容器泛型和调用签名缺口 |
| `docs/project/full-commercial-framework-final-audit.md` | 增加复杂类型 facade 证据，由生成器输出 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 统计 generated facade 是否包含复杂类型强类型证据 |

## Task 1: 写复杂类型 RED 测试

**Files:**

- Create: `tests/godot-full-api-complex-type-facade-regression.cjs`

- [ ] **Step 1: 新增回归测试**

Create `tests/godot-full-api-complex-type-facade-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const variantTypes = read("js-core/godot-variant-types.ts");

for (const token of ["PackedByteArray", "PackedInt64Array", "PackedStringArray"]) {
  assert.match(variantTypes, new RegExp(`export type ${token}\\b`));
}

for (const source of [ts, dts]) {
  assert.match(source, /GodotArray,\s*type GodotDictionary|type GodotArray/);
  assert.match(source, /type PackedVector3Array/);
  assert.match(source, /type PackedStringArray/);
  assert.match(source, /type CallableVariant/);
  assert.match(source, /type SignalVariant/);
  assert.match(source, /getAnimationLibraryList\(\): GodotArray<string>/);
  assert.match(source, /setConnections\(connections: GodotArray<GodotDictionary>\): void/);
  assert.match(source, /tweenCallback\(callback: CallableVariant\): CallbackTweener/);
  assert.match(source, /getCurrentNavigationPath\(\): PackedVector3Array/);
  assert.match(source, /connectWaypointReached\(callbackId: string\): void/);
}

assert.doesNotMatch(ts, /tweenCallback\(callback: GodotVariant\): GodotVariant/);
assert.doesNotMatch(ts, /getCurrentNavigationPath\(\): GodotVariant/);

console.log("Godot full API complex type facade regression passed.");
```

- [ ] **Step 2: 验证 RED**

Run:

```powershell
node tests/godot-full-api-complex-type-facade-regression.cjs
```

Expected: FAIL，至少命中 `PackedByteArray` 缺失或 `tweenCallback(callback: GodotVariant)` 仍存在。

## Task 2: 补齐核心 Variant 类型别名

**Files:**

- Modify: `js-core/godot-variant-types.ts`

- [ ] **Step 1: 添加缺失 packed aliases**

Add near existing packed aliases:

```ts
export type PackedByteArray = Uint8Array;
export type PackedInt64Array = BigInt64Array;
export type PackedStringArray = readonly string[];
export type PackedVector4Array = readonly GodotVariant[];
```

`PackedVector4Array` 先使用 `GodotVariant[]`，因为当前核心还没有 `Vector4` value class；后续 Vector4 阶段再收窄。

- [ ] **Step 2: 运行当前复杂类型测试**

Run:

```powershell
npm.cmd run test:godot-complex-variant-types
```

Expected: PASS。

## Task 3: 升级 Full API 生成器类型映射

**Files:**

- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`

- [ ] **Step 1: 引入 registry-aware type context**

Add module-level sets:

```js
let registryClassNames = new Set();
let registryEnumTypeNames = new Map();
```

In `main()` after registry load:

```js
registryClassNames = new Set(registry.classes.map((cls) => cls.name));
registryEnumTypeNames = createRegistryEnumTypeNames(registry);
```

- [ ] **Step 2: 添加 enum type map**

Add:

```js
function createRegistryEnumTypeNames(registry) {
  const enumTypes = new Map();
  for (const cls of registry.classes) {
    for (const enumDef of cls.enums || []) {
      enumTypes.set(`enum::${cls.name}.${enumDef.name}`, exportedEnumName(cls, enumDef));
      enumTypes.set(`bitfield::${cls.name}.${enumDef.name}`, exportedEnumName(cls, enumDef));
    }
  }
  return enumTypes;
}
```

- [ ] **Step 3: 替换 `tsType(type)`**

Implement mapping:

```js
function tsType(type) {
  const normalized = String(type || "Variant");
  if (normalized === "void") return "void";
  if (normalized === "bool") return "boolean";
  if (normalized === "int" || normalized === "float") return "number";
  if (normalized === "String" || normalized === "StringName" || normalized === "NodePath") return "string";
  if (normalized === "Variant") return "GodotVariant";
  if (normalized === "Array") return "GodotArray";
  if (normalized === "Dictionary") return "GodotDictionary";
  if (normalized === "Callable") return "CallableVariant";
  if (normalized === "Signal") return "SignalVariant";
  if (normalized === "RID") return "RidVariant";
  if (registryEnumTypeNames.has(normalized)) return registryEnumTypeNames.get(normalized);
  if (normalized.startsWith("typedarray::")) return typedArrayType(normalized.slice("typedarray::".length));
  if (normalized.startsWith("typeddictionary::")) return typedDictionaryType(normalized.slice("typeddictionary::".length));
  if (normalized === "PackedByteArray") return "PackedByteArray";
  if (normalized === "PackedStringArray") return "PackedStringArray";
  if (normalized === "PackedInt32Array") return "PackedInt32Array";
  if (normalized === "PackedInt64Array") return "PackedInt64Array";
  if (normalized === "PackedFloat32Array") return "PackedFloat32Array";
  if (normalized === "PackedFloat64Array") return "PackedFloat64Array";
  if (normalized === "PackedVector2Array") return "PackedVector2Array";
  if (normalized === "PackedVector3Array") return "PackedVector3Array";
  if (normalized === "PackedVector4Array") return "PackedVector4Array";
  if (normalized === "PackedColorArray") return "PackedColorArray";
  if (normalized === "Vector2" || normalized === "Vector3" || normalized === "Color") return normalized;
  if (registryClassNames.has(normalized)) return normalized;
  return "GodotVariant";
}
```

Add helpers:

```js
function typedArrayType(innerType) {
  return `GodotArray<${tsType(innerType)}>`;
}

function typedDictionaryType(innerType) {
  const [keyType, valueType] = innerType.split(";");
  return `GodotDictionary<${dictionaryKeyType(keyType)}, ${tsType(valueType)}>`;
}

function dictionaryKeyType(type) {
  const mapped = tsType(type);
  return mapped === "number" || mapped === "string" ? mapped : "string";
}
```

- [ ] **Step 4: 更新 generated import**

In generated TS and d.ts headers, import complex types:

```ts
import type {
  CallableVariant,
  GodotArray,
  GodotDictionary,
  PackedByteArray,
  PackedFloat32Array,
  PackedFloat64Array,
  PackedInt32Array,
  PackedInt64Array,
  PackedStringArray,
  PackedVector2Array,
  PackedVector3Array,
  PackedVector4Array,
  PackedColorArray,
  RidVariant,
  SignalVariant,
} from "../godot-variant-types.js";
```

- [ ] **Step 5: 生成并验证 GREEN**

Run:

```powershell
npm.cmd run generate:godot-full-api
node tests/godot-full-api-complex-type-facade-regression.cjs
```

Expected: PASS。

## Task 4: 接入门禁与审计

**Files:**

- Modify: `package.json`
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`

- [ ] **Step 1: 接入 facade 门禁**

Update `test:godot-full-api-typescript-facade`:

```json
"test:godot-full-api-typescript-facade": "npm run generate:godot-full-api && node tests/godot-full-api-typescript-facade-regression.cjs && node tests/godot-full-api-enum-constant-regression.cjs && node tests/godot-full-api-complex-type-facade-regression.cjs && npm run build"
```

- [ ] **Step 2: 审计生成器加入复杂类型证据**

Add checks to final audit generator:

```js
const complexFacadeEvidence = [
  "GodotArray<",
  "GodotDictionary",
  "CallableVariant",
  "SignalVariant",
  "PackedVector3Array",
].every((token) => checks.fullTsApi.value.includes(token));
```

Add line under phase 3:

```markdown
- Full API facade 强类型：complexFacadeEvidence=true，覆盖 TypedArray、Dictionary、Callable、Signal、PackedArray 和 Godot 对象引用的 TS 类型入口。
```

- [ ] **Step 3: 更新审计测试**

Assert:

```js
assert.match(audit, /complexFacadeEvidence=true/);
assert.match(audit, /TypedArray、Dictionary、Callable、Signal、PackedArray/);
```

- [ ] **Step 4: 更新 GodotJS 差距报告**

Change type-system row to:

```markdown
| 类型系统细粒度 | 类枚举、bitfield 枚举、类常量、TypedArray、Dictionary、Callable、Signal、PackedArray 和对象引用已由 Full API Registry 生成 TS 类型入口；更深层容器泛型、Callable 签名和 Signal payload 仍需继续深化 | 大多数 Godot API 已有可补全类型入口，复杂嵌套容器和回调签名仍是下一轮精细化方向 |
```

## Task 5: 聚合验证、提交与推送

**Files:**

- Verify generated and dist outputs

- [ ] **Step 1: 运行门禁**

Run:

```powershell
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS。

- [ ] **Step 2: 提交并推送**

Run:

```powershell
git status --short
git add package.json tools/generate-godot-full-api/generate-godot-full-api.cjs tools/full-commercial-framework-audit/generate-final-audit.cjs js-core/godot-variant-types.ts js-core/generated/godot.full.generated.ts js-core/generated/godot.full.generated.d.ts dist/js-core/generated/godot.full.generated.js dist/js-core/generated/godot.full.generated.d.ts dist/js-core/godot-variant-types.js dist/js-core/godot-variant-types.d.ts tests/godot-full-api-complex-type-facade-regression.cjs tests/full-commercial-framework-final-audit-regression.cjs docs/project/godotjs-full-commercial-gap-audit.md docs/project/full-commercial-framework-final-audit.md docs/superpowers/plans/2026-07-02-godot-complex-variant-typed-facade.md
git commit -m "feat: type godot complex variant facade"
git push origin codex/full-commercial-framework
```

## 自检

- 本阶段不声明 Callable 的完整函数签名已自动推导，也不声明 Dictionary 嵌套结构已逐字段展开。
- 本阶段闭合的是“TS facade 类型入口”缺口：大型项目使用 Godot API 时不再大面积只能看到 `GodotVariant`。
- 所有类型来自 Full API Registry；保守无法解析的内部编码继续落到 `GodotVariant`。
