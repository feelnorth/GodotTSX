# typedarray-container Typed ABI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot registry 中可证明元素类型的 `typedarray::...` 成员从 generic Variant 边界收窄到 typed fast path，并同步 TS facade、native direct binding 判定和小游戏 typed ABI manifest。

**Architecture:** 不手写单个 API 特调，统一从 Full API Registry 的 `typedarray::VariantType/ClassId:ClassName` descriptor 解析元素类型。基础值类型、PackedArray、对象类、结构化 Dictionary 已有 codec 或 wrapper 证据时进入 typed path；`typedarray::Array`、未知 Variant、虚方法、下划线方法继续留在明确 slow path 边界。

**Tech Stack:** Node.js CJS 生成器、TypeScript facade、Godot 4 GDExtension C++ typed binding、微信/抖音小游戏 typed ABI manifest、现有 `.generated/godot-full-api-registry` 与 `.generated/godot-typed-fast-path` 报告。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tests/godot-typedarray-container-fast-path-regression.cjs` | 新增 RED/GREEN 门禁，验证可证明 typedarray 成员不再留在 generic reason |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 解析 `typedarray::...` descriptor，区分可 typed array 与必须 slow path 的未知/嵌套容器 |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` | 让 native direct type 判定接受可证明 typedarray descriptor，并拒绝未知嵌套容器 |
| `tools/minigame-full-api-abi/generate-minigame-full-api-abi.cjs` | 保持小游戏 full ABI manifest 与 fast-path analyzer 同步，无单独白名单 |
| `tests/minigame-typed-abi-analyzer-sync-regression.cjs` | 继续验证小游戏 typed ABI 不漏 analyzer typed members |
| `docs/project/godotjs-full-commercial-gap-audit.md` | 更新 GodotJS 对比审计，不再把已闭合 typedarray-container 作为主要差距 |
| `docs/project/full-commercial-framework-final-audit.md` | 由审计生成器更新 typed/generic 数量证据 |

## Task 1: RED typedarray-container fast-path 门禁

**Files:**

- Create: `tests/godot-typedarray-container-fast-path-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试**

创建 `tests/godot-typedarray-container-fast-path-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8")
);
const typedMembers = new Set((report.typedFastPathMembers || []).map((item) => item.member));
const genericMembers = new Map((report.genericVariantMembers || []).map((item) => [item.member, item.reason]));

const expectedTypedArrayMembers = [
  "GraphEdit.set_connections",
  "GraphEdit.get_connection_list",
  "GraphEdit.get_connection_list_from_node",
  "GraphEdit.connections",
  "GraphEdit.delete_nodes_request",
  "Area2D.get_overlapping_bodies",
  "Area3D.get_overlapping_areas",
  "ButtonGroup.get_buttons",
  "Compositor.compositor_effects",
  "LightmapGIData.lightmap_textures",
  "GLTFMesh.get_instance_materials",
  "Camera3D.get_frustum",
  "VisualShader.get_node_connections",
];

for (const member of expectedTypedArrayMembers) {
  assert.ok(typedMembers.has(member), `${member} must use typed fast path when its typedarray descriptor is closed`);
  assert.equal(genericMembers.has(member), false, `${member} must not remain generic: ${genericMembers.get(member)}`);
}

for (const item of report.genericVariantMembers || []) {
  assert.notEqual(
    item.reason,
    "requires-generic-variant-types:typedarray-container",
    `${item.member} must either be typed or explain the concrete unclosed typedarray element type`
  );
  assert.notEqual(
    item.reason,
    "requires-generic-variant-type:typedarray-container",
    `${item.member} must either be typed or explain the concrete unclosed typedarray element type`
  );
}

const genericReasonText = (report.genericVariantMembers || []).map((item) => item.reason).join("\n");
assert.match(
  genericReasonText,
  /typedarray-element:Array|typedarray-element:Variant|typedarray-element:Dictionary/,
  "unclosed typedarray members must keep an explicit element-level reason"
);

console.log("Godot typedarray-container fast path regression passed.");
```

- [ ] **Step 2: 增加脚本**

在 `package.json` scripts 中加入：

```json
"test:godot-typedarray-container-fast-path": "npm run generate:godot-typed-fast-path && node tests/godot-typedarray-container-fast-path-regression.cjs"
```

- [ ] **Step 3: 运行 RED**

Run:

```powershell
npm.cmd run test:godot-typedarray-container-fast-path
```

Expected: FAIL，`GraphEdit.get_connection_list` 等成员仍在 generic，reason 是 `typedarray-container`。

## Task 2: fast-path analyzer 支持可证明 typedarray

**Files:**

- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: `tests/godot-typed-fast-path-analyzer-regression.cjs`

- [ ] **Step 1: 新增 descriptor 解析函数**

在 analyzer 中加入：

```js
function normalizeTypedArrayElementType(type) {
  const normalized = String(type || "Variant").trim();
  const separator = normalized.indexOf(":");
  if (separator < 0) return normalized || "Variant";
  const className = normalized.slice(separator + 1).trim();
  if (className) return className;
  const codeText = normalized.slice(0, separator).split("/")[0];
  const code = Number.parseInt(codeText, 10);
  return GODOT_VARIANT_TYPE_BY_CODE.get(code) || "Variant";
}

function typedArrayElementType(type) {
  const normalized = String(type || "");
  if (!/^typedarray::/i.test(normalized)) return null;
  return normalizeTypedArrayElementType(normalized.slice("typedarray::".length));
}

function isTypedArrayContainerType(type) {
  const elementType = typedArrayElementType(type);
  return elementType !== null && isTypedType(elementType);
}
```

`GODOT_VARIANT_TYPE_BY_CODE` 必须与 full API facade 的映射保持一致，至少覆盖 `Object`、`Array`、`Dictionary`、`Packed*Array`、`Vector*`、`Color`、`RID`。

- [ ] **Step 2: 修改 `isTypedType`**

将当前：

```js
if (/^typedarray::/i.test(type)) return false;
```

改为：

```js
if (/^typedarray::/i.test(type)) return isTypedArrayContainerType(type);
```

- [ ] **Step 3: 修改 generic reason**

将泛化的 `typedarray-container` reason 改成元素级 reason：

```js
function genericTypeReason(type) {
  const elementType = typedArrayElementType(type);
  if (elementType !== null) return `typedarray-element:${elementType}`;
  return type || "unknown";
}
```

`genericReason()` 使用 `genericTypeReason(type)`，这样 `typedarray::Array` 不会被误报为已闭合。

- [ ] **Step 4: 加强既有 analyzer 测试**

在 `tests/godot-typed-fast-path-analyzer-regression.cjs` 加入：

```js
for (const member of [
  "GraphEdit.get_connection_list",
  "Area2D.get_overlapping_bodies",
  "ButtonGroup.get_buttons",
  "Compositor.get_compositor_effects",
]) {
  assert.ok(typedMembers.has(member), `${member} must be typed after typedarray descriptor analysis`);
  assert.ok(!genericMembers.has(member), `${member} must not remain generic after typedarray descriptor analysis`);
}
assert.ok(
  !report.genericVariantMembers.some((item) => item.reason === "requires-generic-variant-types:typedarray-container"),
  "typedarray generic reasons must be element-specific"
);
```

- [ ] **Step 5: 运行 GREEN**

Run:

```powershell
npm.cmd run test:godot-typedarray-container-fast-path
npm.cmd run test:godot-typed-fast-path-analyzer
```

Expected: PASS。

## Task 3: typed binding generator 与小游戏 ABI 同步

**Files:**

- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Test: `tests/minigame-typed-abi-analyzer-sync-regression.cjs`
- Test: `tests/godot-typed-binding-source-regression.cjs`

- [ ] **Step 1: 让 generator 使用同一套 typedarray 规则**

在 `generate-godot-typed-bindings.cjs` 增加与 analyzer 同义的 descriptor 解析函数，并将：

```js
/^typedarray::/i.test(type)
```

从 `isUnsafeNativeDirectType()` 的无条件拒绝中移除，改为仅拒绝 `!isSupportedTypedArrayContainerType(type)` 的 descriptor。

- [ ] **Step 2: 验证 native direct property/method 不把未知容器误收窄**

保留以下边界：

```js
typedarray::Array -> unsafe
typedarray::Dictionary -> unsafe
typedarray::Variant -> unsafe
```

对象数组和值类型数组可以被判定为 typed，但如果 C++ 生成器不能为该函数生成安全 thunk，则必须仍由 MethodBind/Variant-compatible 慢路径处理，不允许编译期生成错误 C++。

- [ ] **Step 3: 运行同步门禁**

Run:

```powershell
npm.cmd run test:godot-typed-binding-source
npm.cmd run test:minigame-typed-abi-analyzer-sync
```

Expected: PASS，小游戏 full ABI manifest 的 typed/generic 分类继续完全跟随 analyzer。

## Task 4: 审计报告和聚合门禁

**Files:**

- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `package.json`

- [ ] **Step 1: 将新门禁纳入高性能聚合**

把 `test:godot-typedarray-container-fast-path` 插入：

```json
"test:high-performance-commercial-next": "... && npm run test:godot-typedarray-container-fast-path && ..."
```

位置放在 `test:godot-rid-typed-value` 后、`test:minigame-typed-abi-analyzer-sync` 前。

- [ ] **Step 2: 生成最终审计**

Run:

```powershell
npm.cmd run generate:full-commercial-framework-final-audit
```

Expected: `typedFastPathMembers` 增加，`genericVariantMembers` 降低，`unsupportedMembers=0` 不变。

- [ ] **Step 3: 更新 GodotJS 差距报告**

在 `docs/project/godotjs-full-commercial-gap-audit.md` 中说明：

```text
Godot 编码型 typedarray descriptor 已进入 typed fast path 判定、TS facade 和小游戏 typed ABI manifest；未知元素或嵌套 Array/Dictionary/Variant 仍保留 explicit slow path reason。
```

- [ ] **Step 4: 运行聚合验证**

Run:

```powershell
npm.cmd run test:godot-typedarray-container-fast-path
npm.cmd run test:minigame-typed-abi-analyzer-sync
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

Run:

```powershell
git add docs/superpowers/plans/2026-07-09-typedarray-container-typed-abi.md package.json tools/godot-typed-fast-path/analyze-typed-fast-path.cjs tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs tests/godot-typedarray-container-fast-path-regression.cjs tests/godot-typed-fast-path-analyzer-regression.cjs docs/project/godotjs-full-commercial-gap-audit.md docs/project/full-commercial-framework-final-audit.md
git commit -m "feat: close typedarray container typed ABI"
```

## 验收边界

- 本阶段完成后只能声明：可证明元素类型的 Godot `typedarray::...` 成员已进入 typed fast path 判定和小游戏 ABI 同步。
- 不能声明：所有 Array/Dictionary/Variant 容器都已高性能 typed 化。
- `typedarray::Array`、`typedarray::Dictionary`、`typedarray::Variant`、虚方法、下划线方法继续是明确 slow path，不做虚假商业化。
