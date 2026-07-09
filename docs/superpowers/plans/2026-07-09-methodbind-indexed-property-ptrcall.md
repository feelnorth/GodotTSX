# MethodBind Indexed Property Ptrcall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Godot `extension_api.json` 中带 `index` 的 typed indexed property 纳入 generated typed/native direct property 与 MethodBind::ptrcall 默认路径，减少 `requires-native-direct-safety-proof:property-accessor` 泛型降级。

**Architecture:** Full API Registry 继续作为唯一 API 数据源，normalize 阶段保留 property.index。Typed fast-path analyzer 对 getter/setter 形如 `get_x(index)` / `set_x(index,value)` 的属性做 indexed accessor proof，生成器把 index 写入 MethodBind metadata，runtime 在属性 get/set 时构造 index 参数并复用现有 `dispatch_signature_family_methodbind_ptrcall`。不为具体类写手工特判，不把虚方法、下划线 accessor、无 hash accessor 伪装成 ptrcall。

**Tech Stack:** Node.js CJS generator/test、Godot 4.6 GDExtension C++、Godot headless runtime validation、Superpowers TDD、中文审计文档。

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `tools/godot-full-api-registry/normalize-extension-api.cjs` | 保留 `property.index` |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 识别 indexed property accessor proof |
| `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 生成 indexed property metadata |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | Hotspot 结构增加 property index 字段 |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` | indexed property get/set 复用签名族 ptrcall dispatch |
| `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_indexed_property_validation.gd` | Godot headless 运行时验证 |
| `tests/godot-methodbind-ptrcall-indexed-property-regression.cjs` | 静态回归门禁 |
| `tests/run-godot-methodbind-ptrcall-indexed-property-validation.cjs` | Godot headless runner |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 审计输出 indexed property 证据 |
| `docs/project/full-commercial-framework-final-audit.md` | 生成审计报告 |
| `package.json` | 新增 npm script 并接入 ptrcall 聚合 |

## Task 1: RED 门禁

**Files:**
- Create: `tests/godot-methodbind-ptrcall-indexed-property-regression.cjs`
- Create: `godot-js-bridge-demo/tests/headless_methodbind_ptrcall_indexed_property_validation.gd`
- Create: `tests/run-godot-methodbind-ptrcall-indexed-property-validation.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态 RED 测试**

`tests/godot-methodbind-ptrcall-indexed-property-regression.cjs` 必须断言：

```js
assert.match(normalizer, /index:/);
assert.ok(report.nativeDirectPropertyMembers.some((item) => item.member === "TextureProgressBar.stretch_margin_left" && item.reason === "native-direct-indexed-property-accessor-proof"));
assert.ok(!report.genericVariantMembers.some((item) => item.member === "TextureProgressBar.stretch_margin_left"));
assert.match(generatedPtrcall, /"TextureProgressBar"[\s\S]*"stretch_margin_left"[\s\S]*"property"/);
assert.match(generatedPtrcall, /property_index/);
assert.match(registryHeader, /property_index/);
assert.match(registryCpp, /indexed_property/);
assert.match(audit, /indexedPropertyPtrcallEvidence=true/);
```

- [ ] **Step 2: 写运行时 RED 验证**

`headless_methodbind_ptrcall_indexed_property_validation.gd` 创建 `TextureProgressBar`，通过 `typed.object.set/get` 操作 `stretch_margin_left`，断言 Godot 实际属性值变化，并要求 `get_methodbind_ptrcall_report()` 中 `TextureProgressBar.stretch_margin_left` 的 `dispatchCount >= 2`。

- [ ] **Step 3: 加 npm script 并确认失败**

在 `package.json` 增加：

```json
"test:godot-methodbind-ptrcall-indexed-property": "npm run generate:godot-ptrcall-bindings && npm run build:native-runtime-windows-debug && node tests/godot-methodbind-ptrcall-indexed-property-regression.cjs && node tests/run-godot-methodbind-ptrcall-indexed-property-validation.cjs"
```

运行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-indexed-property
```

Expected: FAIL，原因是 `property.index` 未进入 registry/analyzer/generated metadata。

## Task 2: Registry 与 analyzer

**Files:**
- Modify: `tools/godot-full-api-registry/normalize-extension-api.cjs`
- Modify: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Modify: existing analyzer tests if thresholds need tightening

- [ ] **Step 1: 保留 property index**

`normalizeClass().properties` 增加：

```js
index: Number.isInteger(property.index) ? property.index : null,
```

- [ ] **Step 2: 增加 indexed accessor proof**

Analyzer 增加 `hasNativeDirectIndexedPropertyAccessorProof(cls, property)`：要求 property 类型安全、`property.index` 是整数、getter 安全且形如 `(enum/int) -> property.type`、setter 安全且形如 `(enum/int, property.type) -> void/Nil`。命中时加入：

```js
reason: "native-direct-indexed-property-accessor-proof"
```

未命中继续保持现有 generic 边界。

- [ ] **Step 3: 运行 analyzer 门禁**

```powershell
npm.cmd run test:godot-native-direct-call-coverage
```

Expected: PASS，并且 indexed property 数量进入 nativeDirectPropertyMembers。

## Task 3: Generator 与 runtime

**Files:**
- Modify: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`

- [ ] **Step 1: metadata 增加 index**

Hotspot 结构增加：

```cpp
bool has_property_index = false;
int64_t property_index = 0;
```

Generator initializer 同步写入 `property.index !== null` 和 `property.index`。

- [ ] **Step 2: indexed getter/setter 复用签名族**

Runtime helper 对 indexed getter 使用签名 `method:<type>(int)`，构造 `JsBradgeTypedValueCodec::encode_int(property_index)` 作为唯一参数；indexed setter 使用 `method:void(int,<type>)`，构造 `[index,value]`。enum index 走现有 int/enum ABI 兼容逻辑。

- [ ] **Step 3: 运行新门禁**

```powershell
npm.cmd run test:godot-methodbind-ptrcall-indexed-property
```

Expected: PASS，输出 `methodbind_ptrcall_indexed_property_validation_passed indexedPropertyPtrcallEvidence=true`。

## Task 4: 审计与聚合

**Files:**
- Modify: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Modify: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 审计输出**

审计报告阶段 4 增加：

```text
indexedPropertyPtrcallEvidence=true
indexedPropertyPtrcallMembers=TextureProgressBar.stretch_margin_left, NinePatchRect.patch_margin_left, Camera2D.limit_left
```

- [ ] **Step 2: 接入聚合**

把 `test:godot-methodbind-ptrcall-indexed-property` 加入 `test:godot-methodbind-ptrcall-dispatch`。

- [ ] **Step 3: 最终验证**

运行：

```powershell
npm.cmd run test:godot-methodbind-ptrcall-indexed-property
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
git diff --check
```

Expected: 全部 PASS。若 native 源码变更导致 freshness gate 失败，重编 Windows debug/release、Android QuickJS arm64、Android V8 arm64 后重跑 gate。

## 边界

- 不处理虚方法、下划线 accessor、没有 Godot method hash 的 accessor。
- 不把 indexed property 做成类名硬编码分支；所有成员来自 `extension_api.json` 的 `index`。
- macOS、iOS、JavaScriptCore、Node.js 仍不纳入本计划验收范围。
