# Godot 枚举与常量强类型 API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 从 Full API Registry 生成 Godot 类枚举、bitfield 枚举和类常量的 TypeScript 类型与稳定 ID，让 TS 用户不再只能通过裸 number 使用这些 API。

**Architecture:** 保持 Full API Registry 作为唯一 API 可用性来源，在 `tools/generate-godot-full-api/generate-godot-full-api.cjs` 中同源生成 class/method/property/signal/enum/constant ID 与 TS facade。枚举导出为 `as const` 对象和对应 union type；bitfield 枚举额外导出 metadata，便于后续 typed ABI 与编辑器补全识别。

**Tech Stack:** Node.js CJS 生成器、TypeScript 5.6、Godot 4 GDExtension `extension_api.json`、现有 `js-core/generated/godot.full.*` 产物、npm 自动门禁。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-full-api-enum-constant-regression.cjs` | 新增枚举/常量强类型回归测试，先 RED 再实现 |
| `tools/generate-godot-full-api/generate-godot-full-api.cjs` | 从 registry 的 `enums`、`constants` 生成 ID、TS const、TS type 和 bitfield metadata |
| `js-core/generated/godot.full.ids.ts` | 生成 `GODOT_FULL_ENUM_IDS`、`GODOT_FULL_CONSTANT_IDS`、`GODOT_FULL_ENUM_BITFIELD_FLAGS` |
| `js-core/generated/godot.full.generated.ts` | 生成 `export const NodeProcessMode`、`export type NodeProcessMode`、`export const NodeNotificationEnterTree` 等 API |
| `js-core/generated/godot.full.generated.d.ts` | 生成同名声明，保证项目组直接得到编辑器补全 |
| `package.json` | 将新增回归测试接入 `test:godot-full-api-typescript-facade` |
| `docs/project/godotjs-full-commercial-gap-audit.md` | 更新 GodotJS 差距审计，把枚举/常量从缺口移动到已闭合基线 |
| `docs/project/full-commercial-framework-final-audit.md` | 增加枚举/常量生成证据统计 |

## Task 1: 写枚举/常量 RED 测试

**Files:**

- Create: `tests/godot-full-api-enum-constant-regression.cjs`

- [ ] **Step 1: 新增失败测试**

Create `tests/godot-full-api-enum-constant-regression.cjs`:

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
const ids = read("js-core/generated/godot.full.ids.ts");

for (const token of [
  "GODOT_FULL_ENUM_IDS",
  "GODOT_FULL_CONSTANT_IDS",
  "GODOT_FULL_ENUM_BITFIELD_FLAGS",
  '"Node.ProcessMode"',
  '"Node.ProcessThreadMessages"',
  '"Node.NOTIFICATION_ENTER_TREE"',
]) {
  assert.match(ids, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

for (const source of [ts, dts]) {
  assert.match(source, /export const NodeProcessMode = \{/);
  assert.match(source, /PROCESS_MODE_ALWAYS: 3/);
  assert.match(source, /export type NodeProcessMode = \(typeof NodeProcessMode\)\[keyof typeof NodeProcessMode\];/);
  assert.match(source, /export const NodeProcessThreadMessages = \{/);
  assert.match(source, /FLAG_PROCESS_THREAD_MESSAGES_ALL: 3/);
  assert.match(source, /export const NodeNotificationEnterTree = 10 as const;/);
  assert.match(source, /export type NodeNotificationEnterTree = typeof NodeNotificationEnterTree;/);
  assert.match(source, /export const RigidBody3DFreezeMode = \{/);
  assert.match(source, /FREEZE_MODE_KINEMATIC: 1/);
}

assert.match(ids, /"Node.ProcessThreadMessages": true/);
assert.match(ids, /"Node.ProcessMode": false/);

console.log("Godot full API enum and constant regression passed.");
```

- [ ] **Step 2: 验证 RED**

Run:

```powershell
node tests/godot-full-api-enum-constant-regression.cjs
```

Expected: FAIL，错误包含 `GODOT_FULL_ENUM_IDS` 或 `NodeProcessMode`，证明当前生成器没有暴露枚举/常量。

## Task 2: 生成 enum/constant ID 与 TypeScript facade

**Files:**

- Modify: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Generate: `js-core/generated/godot.full.ids.ts`
- Generate: `js-core/generated/godot.full.generated.ts`
- Generate: `js-core/generated/godot.full.generated.d.ts`

- [ ] **Step 1: 在生成器中增加 key 与命名函数**

Add functions next to `signalKey`:

```js
function enumKey(cls, enumDef) {
  return `${cls.name}.${enumDef.name}`;
}

function constantKey(cls, constant) {
  return `${cls.name}.${constant.name}`;
}

function exportedEnumName(cls, enumDef) {
  return safeIdentifier(`${cls.name}${pascal(enumDef.name)}`, "GodotEnum");
}

function exportedConstantName(cls, constant) {
  return safeIdentifier(`${cls.name}${pascal(constant.name)}`, "GodotConstant");
}
```

- [ ] **Step 2: 扩展 `emitIds`**

Update `emitIds(registry)` so it also produces:

```js
const enumIds = {};
const constantIds = {};
const enumBitfieldFlags = {};
let nextEnumId = 500000;
let nextConstantId = 600000;

for (const cls of registry.classes) {
  for (const enumDef of cls.enums || []) {
    enumIds[enumKey(cls, enumDef)] = nextEnumId++;
    enumBitfieldFlags[enumKey(cls, enumDef)] = enumDef.is_bitfield === true;
  }
  for (const constant of cls.constants || []) {
    constantIds[constantKey(cls, constant)] = nextConstantId++;
  }
}
```

Then write:

```js
`export const GODOT_FULL_ENUM_IDS = ${JSON.stringify(enumIds, null, 2)} as const;`,
`export const GODOT_FULL_CONSTANT_IDS = ${JSON.stringify(constantIds, null, 2)} as const;`,
`export const GODOT_FULL_ENUM_BITFIELD_FLAGS = ${JSON.stringify(enumBitfieldFlags, null, 2)} as const;`,
```

- [ ] **Step 3: 生成枚举和常量 TypeScript exports**

Add helpers:

```js
function emitEnumExports(cls) {
  return (cls.enums || []).map((enumDef) => {
    const name = exportedEnumName(cls, enumDef);
    const entries = enumDef.values.map((value) => `  ${safeIdentifier(value.name)}: ${JSON.stringify(value.value)},`).join("\n");
    return [`export const ${name} = {`, entries, `} as const;`, `export type ${name} = (typeof ${name})[keyof typeof ${name}];`].join("\n");
  });
}

function emitConstantExports(cls) {
  return (cls.constants || []).map((constant) => {
    const name = exportedConstantName(cls, constant);
    return [`export const ${name} = ${JSON.stringify(constant.value)} as const;`, `export type ${name} = typeof ${name};`].join("\n");
  });
}

function emitStaticMetadata(cls) {
  const enumLines = (cls.enums || []).map((enumDef) => `  static readonly ${exportedEnumName(cls, enumDef)} = ${exportedEnumName(cls, enumDef)};`);
  const constantLines = (cls.constants || []).map((constant) => `  static readonly ${exportedConstantName(cls, constant)} = ${exportedConstantName(cls, constant)};`);
  return [...enumLines, ...constantLines];
}
```

Call `emitStaticMetadata(cls)` inside `emitClass` and `emitDeclarationClass` before instance properties, so `Node.NodeProcessMode.PROCESS_MODE_ALWAYS` and top-level `NodeProcessMode.PROCESS_MODE_ALWAYS` are both usable.

- [ ] **Step 4: 更新 import 与 void 引用**

Update generated TS imports from `godot.full.ids.js` to include:

```ts
GODOT_FULL_ENUM_IDS,
GODOT_FULL_CONSTANT_IDS,
GODOT_FULL_ENUM_BITFIELD_FLAGS
```

Add:

```ts
void GODOT_FULL_ENUM_IDS;
void GODOT_FULL_CONSTANT_IDS;
void GODOT_FULL_ENUM_BITFIELD_FLAGS;
```

- [ ] **Step 5: 生成并验证 GREEN**

Run:

```powershell
npm.cmd run generate:godot-full-api
node tests/godot-full-api-enum-constant-regression.cjs
```

Expected: PASS，输出 `Godot full API enum and constant regression passed.`

## Task 3: 接入现有门禁

**Files:**

- Modify: `package.json`
- Modify: `tests/godot-full-api-typescript-facade-regression.cjs`

- [ ] **Step 1: 修改 package script**

Change `test:godot-full-api-typescript-facade` to:

```json
"test:godot-full-api-typescript-facade": "npm run generate:godot-full-api && node tests/godot-full-api-typescript-facade-regression.cjs && node tests/godot-full-api-enum-constant-regression.cjs && npm run build"
```

- [ ] **Step 2: 扩展 facade 回归测试**

Add assertions to `tests/godot-full-api-typescript-facade-regression.cjs`:

```js
assert.match(ids, /GODOT_FULL_ENUM_IDS/);
assert.match(ids, /GODOT_FULL_CONSTANT_IDS/);
assert.match(ts, /export const NodeProcessMode/);
assert.match(dts, /export declare const NodeProcessMode|export const NodeProcessMode/);
```

- [ ] **Step 3: 运行门禁**

Run:

```powershell
npm.cmd run test:godot-full-api-typescript-facade
```

Expected: PASS，且 `tsc` 不报错。

## Task 4: 更新商业审计文档

**Files:**

- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `docs/project/full-commercial-framework-final-audit.md`

- [ ] **Step 1: 更新 GodotJS 差距审计**

Change “类型系统细粒度” row to state:

```markdown
| 类型系统细粒度 | 类枚举、bitfield 枚举、类常量已由 Full API Registry 生成 TS const/type 与稳定 ID；TypedArray、Dictionary、Callable、Signal 参数强类型仍需继续深化 | 枚举/常量不再是 API 可用性缺口，复杂容器和回调类型仍会影响大型编辑器工具体验 |
```

- [ ] **Step 2: 更新最终审计枚举/常量证据**

Add under “阶段 1：全量 Godot API 通用层”:

```markdown
- 枚举/常量：TS facade 已生成类枚举、bitfield 枚举、类常量与稳定 ID，证据来自 `GODOT_FULL_ENUM_IDS`、`GODOT_FULL_CONSTANT_IDS`、`GODOT_FULL_ENUM_BITFIELD_FLAGS`。
```

- [ ] **Step 3: 验证中文文档门禁**

Run:

```powershell
npm.cmd run test:commercial-source-chinese-readability
```

Expected: PASS。

## Task 5: 聚合验证、提交与推送

**Files:**

- Verify: generated TS facade, tests, docs, package script

- [ ] **Step 1: 运行本阶段与商业框架门禁**

Run:

```powershell
npm.cmd run test:godot-full-api-typescript-facade
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS，无 whitespace error。

- [ ] **Step 2: 提交**

Run:

```powershell
git status --short
git add package.json tools/generate-godot-full-api/generate-godot-full-api.cjs js-core/generated/godot.full.generated.ts js-core/generated/godot.full.generated.d.ts js-core/generated/godot.full.ids.ts tests/godot-full-api-enum-constant-regression.cjs tests/godot-full-api-typescript-facade-regression.cjs docs/project/godotjs-full-commercial-gap-audit.md docs/project/full-commercial-framework-final-audit.md docs/superpowers/plans/2026-07-02-godot-enum-constant-typed-api.md
git commit -m "feat: generate godot enum constant typed api"
```

- [ ] **Step 3: 推送**

Run:

```powershell
git push origin codex/full-commercial-framework
```

Expected: 推送成功，远端分支包含本阶段提交。

## 自检

- 本计划只处理枚举/常量强类型，不声明 TypedArray、Dictionary、Callable、Signal 已完成。
- 新增行为先有 RED 测试，再改生成器。
- 生成产物来自真实 Full API Registry，不手写篮球样例特化 API。
- 最终报告必须继续保留边界：macOS、iOS、JSC、Node.js 不在当前验收范围内。
