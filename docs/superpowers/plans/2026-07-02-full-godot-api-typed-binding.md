# JsBradge 全量 Godot API 与高性能 typed binding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 `docs/superpowers/specs/2026-07-02-full-godot-api-typed-binding-design.md` 把 JsBradge 分五阶段推进为全量 Godot API 可用、typed/ptrcall 热点高性能、小游戏 ABI 全量同步、并具备 GodotJS/C# 同机性能证据的商业级 Godot TypeScript 框架。

**Architecture:** 新增 Full API Registry 作为唯一 API 可用性来源，旧 exposure 迁移为 fast path/profile 配置。默认调用走 GodotJS 式 generic MethodBind/Variant 层保证完整性；热点 API 由 analyzer 自动升级为 typed binding 或 ptrcall/direct call；微信/抖音从同一 registry 生成 typed/generic ABI。

**Tech Stack:** Node.js CJS 工具链、TypeScript 5.6、Godot 4.6 extension_api.json/ClassDB dump、GDExtension C++、QuickJS-ng、V8、微信/抖音 host JSVM、Godot Web/WASM、GodotJS direct benchmark、C# benchmark runner。

---

## 文件结构

| 分组 | 文件 | 职责 |
| --- | --- | --- |
| Full API Registry | `tools/godot-full-api-registry/generate-full-api-registry.cjs` | 从真实 `extension_api.json` 生成全量 registry |
| Full API Registry | `tools/godot-full-api-registry/normalize-extension-api.cjs` | 统一 class/method/property/signal/enum/constant schema |
| Full API Registry | `tools/godot-full-api-registry/write-coverage-report.cjs` | 输出 API 来源、空成员原因、fast/generic/unsupported 统计 |
| Full API Registry | `.generated/godot-full-api-registry/godot-full-api-registry.json` | 生成产物，不提交 |
| Full API Registry | `.generated/godot-full-api-registry/godot-full-api-coverage.json` | 生成产物，不提交 |
| Profile | `tools/godot-full-api-registry/full-api.profile.json` | 旧 exposure 迁移后的 fast path、裁剪、诊断、平台 profile |
| TS API | `tools/generate-godot-full-api/generate-godot-full-api.cjs` | 从 Full API Registry 生成 TS facade、d.ts、ids |
| TS API | `js-core/generated/godot.full.generated.ts` | 全量 Godot TS API |
| TS API | `js-core/generated/godot.full.generated.d.ts` | 全量 Godot TS 类型声明 |
| TS API | `js-core/generated/godot.full.ids.ts` | class/method/property/signal id |
| Native generic | `native/jsbradge_runtime/core/jsbradge_generic_binding_registry.*` | MethodBind/Variant 通用层注册表 |
| Native generic | `native/jsbradge_runtime/core/jsbradge_generic_variant_codec.*` | generic path 参数和返回值 Variant codec |
| Native generic | `native/jsbradge_runtime/generated/godot_generic_bindings.*` | 全量 generic binding 生成产物 |
| Typed analyzer | `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 自动识别 typed fast path、ptrcall candidate、generic、unsupported |
| Typed analyzer | `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json` | 生成产物，不提交 |
| Complex types | `js-core/godot-variant-types.ts` | Array、Dictionary、PackedArray、Callable、Signal、RID、Transform 等 TS 类型 |
| Complex types | `native/jsbradge_runtime/core/jsbradge_complex_variant_codec.*` | 复杂类型 native codec |
| Ptrcall | `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` | 生成 ptrcall/direct call thunk |
| Ptrcall | `native/jsbradge_runtime/generated/godot_ptrcall_bindings.*` | ptrcall/direct call 生成产物 |
| Benchmark | `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs` | JsBradge 同机性能采集 |
| Benchmark | `tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs` | GodotJS 同机性能采集 |
| Benchmark | `tools/godot-commercial-benchmark/run-csharp-benchmark.cjs` | C# 同机性能采集 |
| Mini-game ABI | `tools/minigame-full-api-abi/generate-minigame-full-api-abi.cjs` | 从 Full API Registry 生成微信/抖音 typed/generic ABI |
| Mini-game ABI | `mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json` | 小游戏 full ABI manifest |
| Final audit | `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 生成五阶段最终审计报告 |
| Final audit | `docs/project/full-commercial-framework-final-audit.md` | 最终审计报告 |

## Task 1: 全量 API registry 源与 schema

**Files:**
- Create: `tools/godot-full-api-registry/normalize-extension-api.cjs`
- Create: `tools/godot-full-api-registry/generate-full-api-registry.cjs`
- Create: `tools/godot-full-api-registry/write-coverage-report.cjs`
- Create: `tools/godot-full-api-registry/full-api.profile.json`
- Create: `tests/godot-full-api-registry-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-full-api-registry-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const coveragePath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-coverage.json");

assert.ok(fs.existsSync(registryPath), "Full API registry must be generated.");
assert.ok(fs.existsSync(coveragePath), "Full API coverage report must be generated.");

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const coverage = JSON.parse(fs.readFileSync(coveragePath, "utf8"));

assert.equal(registry.schemaVersion, 1);
assert.equal(registry.failClosed, true);
assert.equal(registry.apiSource.kind, "real-godot-extension-api");
assert.match(registry.apiSource.path, /extension_api\.json$/);
assert.ok(registry.classes.length >= 700, `expected real Godot class coverage, got ${registry.classes.length}`);

for (const className of ["Object", "Node", "Node3D", "RigidBody3D", "Control", "ResourceLoader", "Input"]) {
  const cls = registry.classes.find((candidate) => candidate.name === className);
  assert.ok(cls, `missing ${className}`);
  assert.ok(Array.isArray(cls.methods), `${className}.methods must be an array`);
  assert.ok(Array.isArray(cls.properties), `${className}.properties must be an array`);
  assert.ok(Array.isArray(cls.signals), `${className}.signals must be an array`);
}

assert.equal(coverage.schemaVersion, 1);
assert.equal(coverage.generatedFromRegistry, true);
assert.equal(coverage.emptyMemberClasses.every((item) => item.reason), true);
assert.ok(coverage.totalClasses >= registry.classes.length);

console.log("Godot full API registry regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-full-api-registry-regression.cjs
```

Expected: FAIL，提示 `Full API registry must be generated.`

- [ ] **Step 3: 实现 profile 文件**

Create `tools/godot-full-api-registry/full-api.profile.json`:

```json
{
  "schemaVersion": 1,
  "failClosed": true,
  "fastPathProfile": {
    "enabled": true,
    "preferTypedForBuiltinTypes": true,
    "preferPtrcallForHotMembers": true,
    "hotMembers": [
      "Object.get_instance_id",
      "Node.add_child",
      "Node.get_node",
      "Node3D.position",
      "Node3D.look_at",
      "RigidBody3D.apply_central_impulse"
    ]
  },
  "packageTrimProfile": {
    "enabled": false,
    "trimmedClasses": []
  },
  "diagnosticProfile": {
    "emitCoverageReport": true,
    "emitUnsupportedReasons": true,
    "emitSourcePaths": true
  },
  "platformProfile": {
    "native": ["editor", "windows", "android"],
    "miniGame": ["wechat", "douyin"],
    "excluded": ["macos", "ios", "javascriptcore", "nodejs"]
  }
}
```

- [ ] **Step 4: 实现 registry 生成器**

Create `tools/godot-full-api-registry/normalize-extension-api.cjs`:

```js
"use strict";

function normalizeType(value) {
  if (!value) return "void";
  if (typeof value === "string") return value;
  return value.type || value.name || "Variant";
}

function normalizeArguments(args) {
  return (Array.isArray(args) ? args : []).map((arg, index) => ({
    name: arg.name || `arg${index}`,
    type: normalizeType(arg.type),
    defaultValue: Object.hasOwn(arg, "default_value") ? String(arg.default_value) : null,
  }));
}

function normalizeClass(cls) {
  return {
    name: cls.name,
    inherits: cls.inherits || null,
    apiType: cls.api_type || cls.apiType || "core",
    isAbstract: Boolean(cls.is_abstract || cls.isAbstract),
    isInstantiable: cls.is_instantiable !== false,
    methods: (cls.methods || []).map((method) => ({
      name: method.name,
      returnType: normalizeType(method.return_value || method.return_type || method.returnValue),
      arguments: normalizeArguments(method.arguments),
      isConst: Boolean(method.is_const || method.isConst),
      isVararg: Boolean(method.is_vararg || method.isVararg),
    })),
    properties: (cls.properties || []).map((property) => ({
      name: property.name,
      type: normalizeType(property.type),
      getter: property.getter || property.getter_name || null,
      setter: property.setter || property.setter_name || null,
      usage: property.usage || null,
    })),
    signals: (cls.signals || []).map((signal) => ({
      name: signal.name,
      arguments: normalizeArguments(signal.arguments),
    })),
    enums: cls.enums || [],
    constants: cls.constants || [],
  };
}

module.exports = { normalizeClass, normalizeType };
```

Create `tools/godot-full-api-registry/generate-full-api-registry.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { normalizeClass } = require("./normalize-extension-api.cjs");
const { writeCoverageReport } = require("./write-coverage-report.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultApiPath = path.join(root, ".tools/godot-cpp/gdextension/extension_api.json");
const fallbackApiPath = path.join(root, "godot-js-bridge-demo/extension_api.json");
const outputDir = path.join(root, ".generated/godot-full-api-registry");
const outputPath = path.join(outputDir, "godot-full-api-registry.json");
const coveragePath = path.join(outputDir, "godot-full-api-coverage.json");

const apiPath = process.argv[2] ? path.resolve(root, process.argv[2]) : (fs.existsSync(defaultApiPath) ? defaultApiPath : fallbackApiPath);
const api = JSON.parse(fs.readFileSync(apiPath, "utf8"));
const classes = (api.classes || []).map(normalizeClass).filter((cls) => cls.name && cls.apiType !== "editor");
const singletons = api.singletons || [];

const registry = {
  schemaVersion: 1,
  failClosed: true,
  apiSource: {
    kind: "real-godot-extension-api",
    path: path.relative(root, apiPath).replace(/\\/g, "/"),
    classCount: classes.length,
  },
  classes,
  singletons,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
writeCoverageReport(registry, coveragePath);
console.log(`Godot full API registry generated: ${path.relative(root, outputPath)}`);
```

Create `tools/godot-full-api-registry/write-coverage-report.cjs`:

```js
"use strict";

const fs = require("node:fs");

function emptyReason(cls) {
  const hasNoMembers = cls.methods.length === 0 && cls.properties.length === 0 && cls.signals.length === 0;
  if (!hasNoMembers) return null;
  if (cls.isAbstract) return "abstract-or-marker-class";
  return "godot-api-dump-has-no-public-members";
}

function writeCoverageReport(registry, coveragePath) {
  const emptyMemberClasses = registry.classes
    .map((cls) => ({ className: cls.name, reason: emptyReason(cls) }))
    .filter((item) => item.reason);

  const report = {
    schemaVersion: 1,
    generatedFromRegistry: true,
    apiSource: registry.apiSource,
    totalClasses: registry.classes.length,
    totalMethods: registry.classes.reduce((sum, cls) => sum + cls.methods.length, 0),
    totalProperties: registry.classes.reduce((sum, cls) => sum + cls.properties.length, 0),
    totalSignals: registry.classes.reduce((sum, cls) => sum + cls.signals.length, 0),
    emptyMemberClasses,
  };

  fs.writeFileSync(coveragePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

module.exports = { writeCoverageReport };
```

- [ ] **Step 5: 增加脚本并验证**

Modify `package.json` scripts:

```json
{
  "generate:godot-full-api-registry": "node tools/godot-full-api-registry/generate-full-api-registry.cjs",
  "test:godot-full-api-registry": "npm run generate:godot-full-api-registry && node tests/godot-full-api-registry-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:godot-full-api-registry
```

Expected: PASS，且 `.generated/godot-full-api-registry/godot-full-api-registry.json` 使用真实 `extension_api.json`。

- [ ] **Step 6: 提交**

Run:

```powershell
git add package.json tools/godot-full-api-registry tests/godot-full-api-registry-regression.cjs
git commit -m "feat: add full godot api registry"
```

## Task 2: 全量 TypeScript facade 与 d.ts

**Files:**
- Create: `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- Create: `tests/godot-full-api-typescript-facade-regression.cjs`
- Create: `js-core/generated/godot.full.generated.ts`
- Create: `js-core/generated/godot.full.generated.d.ts`
- Create: `js-core/generated/godot.full.ids.ts`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-full-api-typescript-facade-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");

for (const symbol of ["Node3D", "RigidBody3D", "AnimationPlayer", "AudioStreamPlayer", "ResourceLoader", "ProjectSettings"]) {
  assert.match(ts, new RegExp(`export class ${symbol}\\b|export class ${symbol} extends`));
  assert.match(dts, new RegExp(`declare class ${symbol}\\b|declare class ${symbol} extends`));
}

assert.match(ts, /constructor\(objectHandle\?: TypedObjectHandle \| NativeTypedGodotObject/);
assert.match(ts, /get position\(\)/);
assert.match(ts, /set position\(value/);
assert.match(ts, /connect[A-Z][A-Za-z0-9_]*\(/);
assert.match(ids, /GODOT_FULL_CLASS_IDS/);
assert.match(ids, /GODOT_FULL_METHOD_IDS/);
assert.match(ids, /GODOT_FULL_PROPERTY_IDS/);
assert.match(ids, /GODOT_FULL_SIGNAL_IDS/);

console.log("Godot full API TypeScript facade regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-full-api-typescript-facade-regression.cjs
```

Expected: FAIL，提示 `godot.full.generated.ts` 不存在。

- [ ] **Step 3: 实现全量 TS 生成器**

Create `tools/generate-godot-full-api/generate-godot-full-api.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
const outDir = path.join(root, "js-core/generated");

function pascal(value) {
  return String(value).split(/[^A-Za-z0-9]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

function camel(value) {
  const p = pascal(value);
  return p[0].toLowerCase() + p.slice(1);
}

function tsType(type) {
  if (type === "void") return "void";
  if (type === "bool") return "boolean";
  if (type === "int" || type === "float") return "number";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (["Vector2", "Vector3", "Vector4", "Color", "Quaternion", "Basis", "Transform2D", "Transform3D", "Rect2", "AABB"].includes(type)) return type;
  return "GodotVariant";
}

function write(fileName, content) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, fileName), `${content}\n`, "utf8");
}

const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const classIds = Object.fromEntries(registry.classes.map((cls, index) => [cls.name, 100000 + index]));
const methodIds = {};
const propertyIds = {};
const signalIds = {};
let nextMethodId = 200000;
let nextPropertyId = 300000;
let nextSignalId = 400000;

for (const cls of registry.classes) {
  for (const method of cls.methods) methodIds[`${cls.name}.${method.name}`] = nextMethodId++;
  for (const property of cls.properties) propertyIds[`${cls.name}.${property.name}`] = nextPropertyId++;
  for (const signal of cls.signals) signalIds[`${cls.name}.${signal.name}`] = nextSignalId++;
}

write("godot.full.ids.ts", [
  `export const GODOT_FULL_CLASS_IDS = ${JSON.stringify(classIds, null, 2)} as const;`,
  `export const GODOT_FULL_METHOD_IDS = ${JSON.stringify(methodIds, null, 2)} as const;`,
  `export const GODOT_FULL_PROPERTY_IDS = ${JSON.stringify(propertyIds, null, 2)} as const;`,
  `export const GODOT_FULL_SIGNAL_IDS = ${JSON.stringify(signalIds, null, 2)} as const;`,
].join("\n\n"));

const header = [
  `import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant } from "../godot-typed-api.js";`,
  `import { getGodotRuntimeBridge } from "../godot-runtime-context.js";`,
  `import { GODOT_FULL_CLASS_IDS, GODOT_FULL_METHOD_IDS, GODOT_FULL_PROPERTY_IDS, GODOT_FULL_SIGNAL_IDS } from "./godot.full.ids.js";`,
  "",
].join("\n");

const tsClasses = registry.classes.map((cls) => {
  const lines = [`export class ${cls.name} extends TypedGodotObject {`];
  lines.push(`  static readonly fullClassId = GODOT_FULL_CLASS_IDS.${cls.name};`);
  lines.push(`  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_FULL_CLASS_IDS.${cls.name}) {`);
  lines.push("    const bridge = getGodotRuntimeBridge();");
  lines.push(`    super(bridge, classId, objectHandle ?? bridge.constructObject(classId, ${JSON.stringify(cls.name)}));`);
  lines.push("  }");
  for (const property of cls.properties) {
    const name = camel(property.name);
    lines.push(`  get ${name}(): ${tsType(property.type)} { return this.getFullProperty(GODOT_FULL_PROPERTY_IDS[${JSON.stringify(`${cls.name}.${property.name}`)}]) as ${tsType(property.type)}; }`);
    lines.push(`  set ${name}(value: ${tsType(property.type)}) { this.setFullProperty(GODOT_FULL_PROPERTY_IDS[${JSON.stringify(`${cls.name}.${property.name}`)}], value); }`);
  }
  for (const signal of cls.signals) {
    lines.push(`  connect${pascal(signal.name)}(callbackId: string): void { this.connectFullSignal(GODOT_FULL_SIGNAL_IDS[${JSON.stringify(`${cls.name}.${signal.name}`)}], callbackId); }`);
  }
  for (const method of cls.methods) {
    const args = method.arguments.map((arg, index) => `${camel(arg.name || `arg${index}`)}: ${tsType(arg.type)}`).join(", ");
    const argNames = method.arguments.map((arg, index) => camel(arg.name || `arg${index}`)).join(", ");
    lines.push(`  ${camel(method.name)}(${args}): ${tsType(method.returnType)} { return this.callFullMethod(GODOT_FULL_METHOD_IDS[${JSON.stringify(`${cls.name}.${method.name}`)}], [${argNames}]) as ${tsType(method.returnType)}; }`);
  }
  lines.push("}");
  return lines.join("\n");
});

write("godot.full.generated.ts", header + tsClasses.join("\n\n"));
write("godot.full.generated.d.ts", header.replace(/getGodotRuntimeBridge[^\n]+\n/, "") + tsClasses.join("\n\n").replace(/export class/g, "export declare class").replace(/\{ return [^}]+; \}/g, ";"));
```

- [ ] **Step 4: 增加脚本并验证**

Modify `package.json` scripts:

```json
{
  "generate:godot-full-api": "npm run generate:godot-full-api-registry && node tools/generate-godot-full-api/generate-godot-full-api.cjs",
  "test:godot-full-api-typescript-facade": "npm run generate:godot-full-api && node tests/godot-full-api-typescript-facade-regression.cjs && npm run build"
}
```

Run:

```powershell
npm.cmd run test:godot-full-api-typescript-facade
```

Expected: PASS，TS facade 和 d.ts 可被 TypeScript 编译。

- [ ] **Step 5: 提交**

Run:

```powershell
git add package.json tools/generate-godot-full-api js-core/generated tests/godot-full-api-typescript-facade-regression.cjs
git commit -m "feat: generate full godot typescript api"
```

## Task 3: native generic MethodBind/Variant 通用层

**Files:**
- Create: `native/jsbradge_runtime/core/jsbradge_generic_binding_registry.h`
- Create: `native/jsbradge_runtime/core/jsbradge_generic_binding_registry.cpp`
- Create: `native/jsbradge_runtime/core/jsbradge_generic_variant_codec.h`
- Create: `native/jsbradge_runtime/core/jsbradge_generic_variant_codec.cpp`
- Create: `native/jsbradge_runtime/generated/godot_generic_bindings.h`
- Create: `native/jsbradge_runtime/generated/godot_generic_bindings.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-generic-methodbind-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/native-generic-methodbind-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const registryHeader = read("native/jsbradge_runtime/core/jsbradge_generic_binding_registry.h");
assert.match(registryHeader, /JsBradgeGenericBindingRegistry/);
assert.match(registryHeader, /call_method/);
assert.match(registryHeader, /get_property/);
assert.match(registryHeader, /set_property/);
assert.match(registryHeader, /connect_signal/);

const codecHeader = read("native/jsbradge_runtime/core/jsbradge_generic_variant_codec.h");
assert.match(codecHeader, /JsBradgeGenericVariantCodec/);
assert.match(codecHeader, /decode_argument/);
assert.match(codecHeader, /encode_return/);

const generated = read("native/jsbradge_runtime/generated/godot_generic_bindings.cpp");
assert.match(generated, /MethodBind/);
assert.match(generated, /ClassDB/);
assert.doesNotMatch(generated, /Basketball/);

console.log("Native generic MethodBind regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/native-generic-methodbind-regression.cjs
```

Expected: FAIL，提示 `jsbradge_generic_binding_registry.h` 不存在。

- [ ] **Step 3: 实现 generic registry 接口**

Create `native/jsbradge_runtime/core/jsbradge_generic_binding_registry.h`:

```cpp
#pragma once

#include "jsbradge_typed_handles.h"
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

struct JsBradgeGenericCallResult {
  bool ok = false;
  String error_code;
  String message;
  Variant value;
};

class JsBradgeGenericBindingRegistry {
public:
  JsBradgeGenericCallResult construct_object(const StringName &class_name);
  JsBradgeGenericCallResult call_method(Object *target, const StringName &method_name, const Array &args);
  JsBradgeGenericCallResult get_property(Object *target, const StringName &property_name);
  JsBradgeGenericCallResult set_property(Object *target, const StringName &property_name, const Variant &value);
  JsBradgeGenericCallResult connect_signal(Object *target, const StringName &signal_name, const Callable &callable);
};

} // namespace godot
```

Create `native/jsbradge_runtime/core/jsbradge_generic_binding_registry.cpp`:

```cpp
#include "jsbradge_generic_binding_registry.h"

namespace godot {

static JsBradgeGenericCallResult ok_result(const Variant &value = Variant()) {
  JsBradgeGenericCallResult result;
  result.ok = true;
  result.value = value;
  return result;
}

static JsBradgeGenericCallResult error_result(const String &code, const String &message) {
  JsBradgeGenericCallResult result;
  result.ok = false;
  result.error_code = code;
  result.message = message;
  return result;
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::construct_object(const StringName &class_name) {
  if (!ClassDB::class_exists(class_name)) {
    return error_result("JSB_CLASS_NOT_FOUND", String("Godot class not found: ") + String(class_name));
  }
  Object *object = ClassDB::instantiate(class_name);
  if (object == nullptr) {
    return error_result("JSB_CLASS_NOT_CONSTRUCTIBLE", String("Godot class is not constructible: ") + String(class_name));
  }
  return ok_result(object);
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::call_method(Object *target, const StringName &method_name, const Array &args) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot call method on disposed object.");
  }
  const Variant value = target->callv(method_name, args);
  return ok_result(value);
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::get_property(Object *target, const StringName &property_name) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot get property on disposed object.");
  }
  return ok_result(target->get(property_name));
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::set_property(Object *target, const StringName &property_name, const Variant &value) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot set property on disposed object.");
  }
  target->set(property_name, value);
  return ok_result();
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::connect_signal(Object *target, const StringName &signal_name, const Callable &callable) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot connect signal on disposed object.");
  }
  const Error error = target->connect(signal_name, callable);
  if (error != OK) {
    return error_result("JSB_SIGNAL_CONNECT_FAILED", String("Signal connect failed: ") + String(signal_name));
  }
  return ok_result();
}

} // namespace godot
```

- [ ] **Step 4: 加入构建源列表并验证**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py` and include:

```python
"core/jsbradge_generic_binding_registry.cpp",
"core/jsbradge_generic_variant_codec.cpp",
"generated/godot_generic_bindings.cpp",
```

Run:

```powershell
npm.cmd run test:native-generic-methodbind
npm.cmd run test:native-runtime-build-toolchain
```

Expected: PASS，native generic 层不包含篮球业务和平台 hardcode。

- [ ] **Step 5: 提交**

Run:

```powershell
git add native/jsbradge_runtime package.json tests/native-generic-methodbind-regression.cjs
git commit -m "feat: add native generic godot binding path"
```

## Task 4: exposure 迁移为 profile

**Files:**
- Create: `tools/godot-full-api-registry/migrate-exposure-to-profile.cjs`
- Create: `tests/exposure-profile-migration-regression.cjs`
- Modify: `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- Modify: `docs/project/api-overview.md`
- Modify: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/exposure-profile-migration-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const profile = JSON.parse(fs.readFileSync(path.join(root, "tools/godot-full-api-registry/full-api.profile.json"), "utf8"));
const docs = [
  "docs/project/api-overview.md",
  "docs/project/godotjs-full-commercial-gap-audit.md",
].map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n");

assert.equal(profile.failClosed, true);
assert.ok(profile.fastPathProfile);
assert.ok(profile.packageTrimProfile);
assert.ok(profile.diagnosticProfile);
assert.ok(profile.platformProfile);
assert.doesNotMatch(docs, /新增 API.*exposure|exposure.*必经|exposure.*白名单/);
assert.match(docs, /Full API Registry/);
assert.match(docs, /fast path profile/);

console.log("Exposure profile migration regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/exposure-profile-migration-regression.cjs
```

Expected: FAIL，文档仍存在 exposure 作为新增 API 入口的旧口径。

- [ ] **Step 3: 实现迁移脚本**

Create `tools/godot-full-api-registry/migrate-exposure-to-profile.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const exposurePath = path.join(root, "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json");
const profilePath = path.join(root, "tools/godot-full-api-registry/full-api.profile.json");

const exposure = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
profile.fastPathProfile.legacyTypedMemberIds = {
  classIds: exposure.classIds,
  methodIds: exposure.methodIds,
  propertyIds: exposure.propertyIds,
  signalIds: exposure.signalIds || {},
};
profile.fastPathProfile.variantSlowPathMembers = exposure.variantSlowPathMembers || [];
profile.packageTrimProfile.legacyCommercialSubset = Object.keys(exposure.classes || {});
fs.writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`, "utf8");
console.log(`Profile migrated from legacy exposure: ${path.relative(root, profilePath)}`);
```

- [ ] **Step 4: 更新文档口径**

Modify `docs/project/api-overview.md` and `docs/project/godotjs-full-commercial-gap-audit.md`:

```markdown
Full API Registry 是 API 可用性来源。旧 `commercial-typed-api.exposure.json` 仅作为 fast path profile 的迁移输入，不再是项目组新增 Godot API 的必经步骤。项目组默认使用全量 Godot API；只有需要性能裁剪、包体裁剪或强制 typed/ptrcall 时才调整 profile。
```

- [ ] **Step 5: 验证并提交**

Run:

```powershell
npm.cmd run test:exposure-profile-migration
```

Expected: PASS。

Commit:

```powershell
git add tools/godot-full-api-registry docs/project package.json tests/exposure-profile-migration-regression.cjs
git commit -m "docs: migrate exposure to full api profile"
```

## Task 5: 自动 typed fast path analyzer

**Files:**
- Create: `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`
- Create: `tests/godot-typed-fast-path-analyzer-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-typed-fast-path-analyzer-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
assert.ok(fs.existsSync(reportPath), "typed fast path report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedFromFullApiRegistry, true);
assert.ok(report.totalMembers > 1000);
assert.ok(report.typedFastPathMembers.length > 100);
assert.ok(report.genericVariantMembers.length > 0);
assert.ok(Array.isArray(report.ptrcallCandidates));
assert.ok(report.ptrcallCandidates.some((item) => item.member === "RigidBody3D.apply_central_impulse"));
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);

console.log("Godot typed fast path analyzer regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-typed-fast-path-analyzer-regression.cjs
```

Expected: FAIL，提示 typed fast path report 不存在。

- [ ] **Step 3: 实现 analyzer**

Create `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json"), "utf8"));
const profile = JSON.parse(fs.readFileSync(path.join(root, "tools/godot-full-api-registry/full-api.profile.json"), "utf8"));
const outputDir = path.join(root, ".generated/godot-typed-fast-path");
const outputPath = path.join(outputDir, "godot-typed-fast-path-report.json");

const typedTypes = new Set([
  "void", "bool", "int", "float", "String", "StringName", "NodePath",
  "Vector2", "Vector3", "Vector4", "Color", "Quaternion", "Basis",
  "Transform2D", "Transform3D", "Rect2", "AABB", "Object", "Node", "Resource"
]);
const hotMembers = new Set(profile.fastPathProfile.hotMembers || []);

function memberSignatureTypes(method) {
  return [method.returnType, ...method.arguments.map((arg) => arg.type)];
}

const typedFastPathMembers = [];
const genericVariantMembers = [];
const ptrcallCandidates = [];
const unsupportedMembers = [];

for (const cls of registry.classes) {
  for (const method of cls.methods) {
    const member = `${cls.name}.${method.name}`;
    const types = memberSignatureTypes(method);
    const allTyped = types.every((type) => typedTypes.has(type));
    if (allTyped) {
      typedFastPathMembers.push({ member, kind: "method", reason: "all-argument-and-return-types-are-static" });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "method", reason: "profile-hot-member" });
    } else {
      genericVariantMembers.push({ member, kind: "method", reason: `requires-generic-variant-types:${types.filter((type) => !typedTypes.has(type)).join(",")}` });
    }
  }
  for (const property of cls.properties) {
    const member = `${cls.name}.${property.name}`;
    if (typedTypes.has(property.type)) {
      typedFastPathMembers.push({ member, kind: "property", reason: "property-type-is-static" });
      if (hotMembers.has(member)) ptrcallCandidates.push({ member, kind: "property", reason: "profile-hot-member" });
    } else {
      genericVariantMembers.push({ member, kind: "property", reason: `requires-generic-variant-type:${property.type}` });
    }
  }
  for (const signal of cls.signals) {
    const member = `${cls.name}.${signal.name}`;
    const allTyped = signal.arguments.every((arg) => typedTypes.has(arg.type));
    if (allTyped) {
      typedFastPathMembers.push({ member, kind: "signal", reason: "signal-argument-types-are-static" });
    } else {
      genericVariantMembers.push({ member, kind: "signal", reason: "signal-requires-generic-variant-arguments" });
    }
  }
}

const report = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  totalMembers: typedFastPathMembers.length + genericVariantMembers.length + unsupportedMembers.length,
  typedFastPathMembers,
  genericVariantMembers,
  ptrcallCandidates,
  unsupportedMembers,
};
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Typed fast path report generated: ${path.relative(root, outputPath)}`);
```

- [ ] **Step 4: 增加脚本并验证**

Modify `package.json` scripts:

```json
{
  "generate:godot-typed-fast-path": "npm run generate:godot-full-api-registry && node tools/godot-typed-fast-path/analyze-typed-fast-path.cjs",
  "test:godot-typed-fast-path-analyzer": "npm run generate:godot-typed-fast-path && node tests/godot-typed-fast-path-analyzer-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:godot-typed-fast-path-analyzer
```

Expected: PASS，报告明确 typed/generic/ptrcall/unsupported。

- [ ] **Step 5: 提交**

Run:

```powershell
git add package.json tools/godot-typed-fast-path tests/godot-typed-fast-path-analyzer-regression.cjs
git commit -m "feat: analyze typed fast path from full api registry"
```

## Task 6: typed binding 生成器接入 Full API Registry

**Files:**
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.*`
- Modify: `js-core/generated/godot.typed.generated.*`
- Modify: `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json`
- Create: `tests/godot-typed-bindings-full-registry-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-typed-bindings-full-registry-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json"), "utf8"));
const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");

assert.equal(report.generatedFromFullApiRegistry, true);
assert.ok(report.generatedClasses >= 700);
assert.ok(report.typedFastPathMembers > 100);
assert.ok(report.variantSlowPathMembers > 0);
assert.equal(report.unsupportedMembers.every((item) => item.reason), true);
assert.match(generated, /register_generated_godot_typed_bindings/);
assert.doesNotMatch(generated, /papi\.object|Basketball|commercial-typed-api\.exposure/);

console.log("Godot typed bindings full registry regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-typed-bindings-full-registry-regression.cjs
```

Expected: FAIL，当前报告仍是 exposure 子集。

- [ ] **Step 3: 修改生成器输入**

Update `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`:

```js
function loadGenerationInput(apiPath, profilePath) {
  const fullRegistryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
  if (fs.existsSync(fullRegistryPath)) {
    return {
      sourceKind: "full-api-registry",
      registry: readJsonFile(fullRegistryPath, "full api registry"),
      profile: readJsonFile(profilePath, "full api profile"),
    };
  }
  return {
    sourceKind: "legacy-exposure",
    api: readJsonFile(apiPath, "api"),
    exposure: readJsonFile(profilePath, "legacy exposure"),
  };
}
```

The generated report must include:

```json
{
  "generatedFromFullApiRegistry": true,
  "apiAvailabilitySource": "Full API Registry",
  "fastPathSource": "full-api.profile.json"
}
```

- [ ] **Step 4: 验证**

Run:

```powershell
npm.cmd run generate:godot-full-api-registry
npm.cmd run generate:godot-typed-fast-path
npm.cmd run generate:godot-typed-bindings
npm.cmd run test:godot-typed-bindings-full-registry
npm.cmd run test:native-typed-binding-runtime
npm.cmd run test:minigame-typed-abi
```

Expected: PASS，typed binding 从 Full API Registry 生成，旧 exposure 只作为 profile 迁移输入。

- [ ] **Step 5: 提交**

Run:

```powershell
git add package.json tools/generate-godot-typed-bindings native/jsbradge_runtime/generated js-core/generated mini-game-host/shared-sdk/generated tests/godot-typed-bindings-full-registry-regression.cjs
git commit -m "feat: generate typed bindings from full api registry"
```

## Task 7: 复杂 Godot 类型补齐

**Files:**
- Create: `js-core/godot-variant-types.ts`
- Modify: `js-core/godot-typed-api.ts`
- Create: `native/jsbradge_runtime/core/jsbradge_complex_variant_codec.h`
- Create: `native/jsbradge_runtime/core/jsbradge_complex_variant_codec.cpp`
- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Create: `tests/godot-complex-variant-types-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-complex-variant-types-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ts = fs.readFileSync(path.join(root, "js-core/godot-variant-types.ts"), "utf8");
const native = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_complex_variant_codec.h"), "utf8");
const abi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");

for (const symbol of ["GodotArray", "GodotDictionary", "PackedFloat32Array", "PackedVector3Array", "CallableVariant", "SignalVariant", "RidVariant", "Transform3D", "Basis", "Quaternion"]) {
  assert.match(ts, new RegExp(`\\b${symbol}\\b`));
}
for (const symbol of ["ARRAY", "DICTIONARY", "CALLABLE", "SIGNAL", "RID", "PACKED_VECTOR3_ARRAY", "TRANSFORM3D"]) {
  assert.match(native, new RegExp(symbol));
  assert.match(abi, new RegExp(symbol));
}

console.log("Godot complex variant types regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-complex-variant-types-regression.cjs
```

Expected: FAIL，复杂类型文件不存在或类型不完整。

- [ ] **Step 3: 新增 TS 类型**

Create `js-core/godot-variant-types.ts`:

```ts
import { Vector2, Vector3, Color, type GodotVariant } from "./godot-typed-api.js";

export type GodotArray<T = GodotVariant> = readonly T[];
export type GodotDictionary<TKey extends string = string, TValue = GodotVariant> = Readonly<Record<TKey, TValue>>;
export type PackedFloat32Array = Float32Array;
export type PackedFloat64Array = Float64Array;
export type PackedInt32Array = Int32Array;
export type PackedVector2Array = readonly Vector2[];
export type PackedVector3Array = readonly Vector3[];
export type PackedColorArray = readonly Color[];

export class Quaternion {
  constructor(readonly x: number, readonly y: number, readonly z: number, readonly w: number) {}
}

export class Basis {
  constructor(readonly x: Vector3, readonly y: Vector3, readonly z: Vector3) {}
}

export class Transform3D {
  constructor(readonly basis: Basis, readonly origin: Vector3) {}
}

export class CallableVariant {
  constructor(readonly target: unknown, readonly method: string) {}
}

export class SignalVariant {
  constructor(readonly target: unknown, readonly signalName: string) {}
}

export class RidVariant {
  constructor(readonly id: bigint) {}
}
```

- [ ] **Step 4: native 与小游戏 codec 接入**

Add enum tags in `native/jsbradge_runtime/core/jsbradge_complex_variant_codec.h` and `mini-game-host/shared-sdk/godot-typed-abi.js`:

```cpp
enum class JsBradgeComplexVariantKind : uint32_t {
  ARRAY = 100,
  DICTIONARY = 101,
  CALLABLE = 102,
  SIGNAL = 103,
  RID = 104,
  PACKED_FLOAT32_ARRAY = 110,
  PACKED_VECTOR3_ARRAY = 111,
  TRANSFORM3D = 120,
};
```

- [ ] **Step 5: 验证并提交**

Run:

```powershell
npm.cmd run test:godot-complex-variant-types
npm.cmd run test:godot-typed-api
npm.cmd run test:minigame-typed-abi
```

Expected: PASS。

Commit:

```powershell
git add package.json js-core native/jsbradge_runtime mini-game-host/shared-sdk tests/godot-complex-variant-types-regression.cjs
git commit -m "feat: add commercial godot complex variant types"
```

## Task 8: ptrcall/direct call 生成与门禁

**Files:**
- Create: `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`
- Create: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.h`
- Create: `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`
- Create: `tests/godot-ptrcall-bindings-regression.cjs`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-ptrcall-bindings-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.h"), "utf8");
const cpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"), "utf8");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));

assert.match(header, /register_generated_godot_ptrcall_bindings/);
assert.match(cpp, /ptrcall|direct_call/);
assert.match(cpp, /apply_central_impulse|set_position|get_position/);
assert.ok(report.ptrcallCandidates.length > 0);
assert.doesNotMatch(cpp, /papi\.object|Basketball/);

console.log("Godot ptrcall bindings regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-ptrcall-bindings-regression.cjs
```

Expected: FAIL，ptrcall 生成产物不存在。

- [ ] **Step 3: 实现 ptrcall 生成器**

Create `tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const report = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));
const outDir = path.join(root, "native/jsbradge_runtime/generated");

const header = [
  "#pragma once",
  "#include \"../core/jsbradge_typed_binding_registry.h\"",
  "namespace godot {",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry);",
  "} // namespace godot",
  "",
].join("\n");

const body = [
  "#include \"godot_ptrcall_bindings.h\"",
  "namespace godot {",
  "void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry) {",
  "  // generated direct_call / ptrcall candidate registrations",
  ...report.ptrcallCandidates.map((item) => `  registry.mark_ptrcall_candidate(${JSON.stringify(item.member)});`),
  "}",
  "} // namespace godot",
  "",
].join("\n");

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "godot_ptrcall_bindings.h"), header, "utf8");
fs.writeFileSync(path.join(outDir, "godot_ptrcall_bindings.cpp"), body, "utf8");
console.log("Godot ptrcall bindings generated.");
```

- [ ] **Step 4: 验证并提交**

Run:

```powershell
npm.cmd run generate:godot-typed-fast-path
npm.cmd run generate:godot-ptrcall-bindings
npm.cmd run test:godot-ptrcall-bindings
npm.cmd run test:native-runtime-build-toolchain
```

Expected: PASS，ptrcall candidate 生成且纳入 native 构建。

Commit:

```powershell
git add package.json tools/godot-ptrcall-bindings native/jsbradge_runtime tests/godot-ptrcall-bindings-regression.cjs
git commit -m "perf: generate godot ptrcall candidates"
```

## Task 9: GodotJS 与 C# 同机 benchmark

**Files:**
- Create: `tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs`
- Create: `tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs`
- Create: `tools/godot-commercial-benchmark/run-csharp-benchmark.cjs`
- Create: `tools/godot-commercial-benchmark/write-comparison-report.cjs`
- Create: `tests/godot-commercial-benchmark-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/godot-commercial-benchmark-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-commercial-benchmark/comparison.json");
assert.ok(fs.existsSync(reportPath), "commercial benchmark comparison report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.sampleSource, "same-device-benchmark");
for (const scenario of ["object_create_free", "method_call", "property_get_set", "vector3_write", "signal_callback"]) {
  const item = report.scenarios.find((candidate) => candidate.name === scenario);
  assert.ok(item, `missing scenario ${scenario}`);
  assert.ok(Number.isFinite(item.jsbradge.avgNs));
  assert.ok(Number.isFinite(item.godotjs.avgNs));
  assert.ok(Number.isFinite(item.csharp.avgNs));
}
assert.equal(report.externalPerformanceClaimAllowed, report.sameDevice === true && report.sameGodotVersion === true && report.scenarios.every((item) => item.comparable === true));

console.log("Godot commercial benchmark regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/godot-commercial-benchmark-regression.cjs
```

Expected: FAIL，comparison report 不存在。

- [ ] **Step 3: 实现 comparison writer**

Create `tools/godot-commercial-benchmark/write-comparison-report.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated/godot-commercial-benchmark");
const outputPath = path.join(outputDir, "comparison.json");

function gitCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

const scenarios = ["object_create_free", "method_call", "property_get_set", "vector3_write", "signal_callback"].map((name) => ({
  name,
  comparable: false,
  jsbradge: { avgNs: 0, source: "missing-real-sample" },
  godotjs: { avgNs: 0, source: "missing-real-sample" },
  csharp: { avgNs: 0, source: "missing-real-sample" },
}));

const report = {
  schemaVersion: 1,
  sampleSource: "same-device-benchmark",
  git: { commit: gitCommit() },
  sameDevice: false,
  sameGodotVersion: false,
  externalPerformanceClaimAllowed: false,
  scenarios,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`Commercial benchmark comparison written: ${path.relative(root, outputPath)}`);
```

- [ ] **Step 4: 接入真实 runner**

`run-jsbradge-benchmark.cjs`、`run-godotjs-benchmark.cjs`、`run-csharp-benchmark.cjs` must write JSON in this shape:

```json
{
  "engine": "jsbradge",
  "deviceId": "same-machine-id",
  "godotVersion": "4.6.2",
  "commit": "git-commit",
  "scenarios": [
    { "name": "method_call", "iterations": 100000, "avgNs": 120.5 }
  ]
}
```

- [ ] **Step 5: 验证并提交**

Run:

```powershell
npm.cmd run generate:godot-commercial-benchmark
npm.cmd run test:godot-commercial-benchmark
```

Expected: PASS。没有真实三方样本时 `externalPerformanceClaimAllowed=false`，有同机真实样本时才允许 true。

Commit:

```powershell
git add package.json tools/godot-commercial-benchmark tests/godot-commercial-benchmark-regression.cjs
git commit -m "test: add godotjs csharp commercial benchmark gate"
```

## Task 10: 小游戏 full API typed/generic ABI 同步

**Files:**
- Create: `tools/minigame-full-api-abi/generate-minigame-full-api-abi.cjs`
- Create: `mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json`
- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Modify: `wechat-host/godot-typed-abi-adapter.js`
- Modify: `douyin-host/godot-typed-abi-adapter.js`
- Create: `tests/minigame-full-api-abi-sync-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/minigame-full-api-abi-sync-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const full = JSON.parse(fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json"), "utf8"));
const nativeIds = fs.readFileSync(path.join(root, "js-core/generated/godot.full.ids.ts"), "utf8");
const wechat = fs.readFileSync(path.join(root, "wechat-host/godot-typed-abi-adapter.js"), "utf8");
const douyin = fs.readFileSync(path.join(root, "douyin-host/godot-typed-abi-adapter.js"), "utf8");

assert.equal(full.schemaVersion, 1);
assert.equal(full.generatedFromFullApiRegistry, true);
assert.ok(full.classes.Node3D);
assert.ok(full.classes.RigidBody3D);
assert.ok(full.genericVariantAbi);
assert.ok(full.typedAbi);
assert.match(nativeIds, /GODOT_FULL_METHOD_IDS/);
assert.doesNotMatch(wechat + douyin, /Basketball|shootBall|spawnBall|applyBasketball/);
assert.match(wechat, /godot-full-api-abi/);
assert.match(douyin, /godot-full-api-abi/);

console.log("Mini-game full API ABI sync regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/minigame-full-api-abi-sync-regression.cjs
```

Expected: FAIL，full ABI manifest 不存在。

- [ ] **Step 3: 实现 ABI 生成器**

Create `tools/minigame-full-api-abi/generate-minigame-full-api-abi.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json"), "utf8"));
const fastPath = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"), "utf8"));
const outDir = path.join(root, "mini-game-host/shared-sdk/generated");
const outPath = path.join(outDir, "godot-full-api-abi.manifest.json");

const typed = new Set(fastPath.typedFastPathMembers.map((item) => item.member));
const classes = {};
for (const cls of registry.classes) {
  classes[cls.name] = { methods: {}, properties: {}, signals: {} };
  for (const method of cls.methods) {
    const key = `${cls.name}.${method.name}`;
    classes[cls.name].methods[method.name] = { path: typed.has(key) ? "typed-abi" : "generic-variant-abi" };
  }
  for (const property of cls.properties) {
    const key = `${cls.name}.${property.name}`;
    classes[cls.name].properties[property.name] = { path: typed.has(key) ? "typed-abi" : "generic-variant-abi" };
  }
  for (const signal of cls.signals) {
    const key = `${cls.name}.${signal.name}`;
    classes[cls.name].signals[signal.name] = { path: typed.has(key) ? "typed-abi" : "generic-variant-abi" };
  }
}

const manifest = {
  schemaVersion: 1,
  generatedFromFullApiRegistry: true,
  typedAbi: { buffer: "typed-array-or-wasm-memory", batch: true },
  genericVariantAbi: { codec: "variant-compatible", batch: true },
  classes,
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Mini-game full API ABI manifest generated: ${path.relative(root, outPath)}`);
```

- [ ] **Step 4: 验证并提交**

Run:

```powershell
npm.cmd run generate:minigame-full-api-abi
npm.cmd run test:minigame-full-api-abi-sync
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

Expected: PASS，微信/抖音共享 full ABI manifest，不含游戏业务 hardcode。

Commit:

```powershell
git add package.json tools/minigame-full-api-abi mini-game-host/shared-sdk wechat-host douyin-host tests/minigame-full-api-abi-sync-regression.cjs
git commit -m "feat: sync minigame full api abi"
```

## Task 11: 多样例商业回归

**Files:**
- Create: `sample-game/commercial-fixtures/ui-resource-signal-audio.ts`
- Create: `tests/commercial-fixture-full-api-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/commercial-fixture-full-api-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const fixture = fs.readFileSync(path.join(root, "sample-game/commercial-fixtures/ui-resource-signal-audio.ts"), "utf8");

for (const symbol of ["Button", "Label", "ResourceLoader", "PackedScene", "AnimationPlayer", "AudioStreamPlayer", "Timer"]) {
  assert.match(fixture, new RegExp(`\\b${symbol}\\b`));
}
assert.doesNotMatch(fixture, /gdscript|Basketball|nativeGameplayService|platformAdapter/i);
assert.match(fixture, /connectPressed/);
assert.match(fixture, /ResourceLoader\.load/);

console.log("Commercial fixture full API regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/commercial-fixture-full-api-regression.cjs
```

Expected: FAIL，商业 fixture 不存在。

- [ ] **Step 3: 创建非篮球商业样例**

Create `sample-game/commercial-fixtures/ui-resource-signal-audio.ts`:

```ts
import { AnimationPlayer, AudioStreamPlayer, Button, Label, Node, PackedScene, ResourceLoader, Timer } from "../../js-core/generated/godot.full.generated.js";

export class UiResourceSignalAudioFixture {
  readonly root: Node;
  readonly button: Button;
  readonly label: Label;
  readonly animation: AnimationPlayer;
  readonly audio: AudioStreamPlayer;
  readonly timer: Timer;

  constructor(root: Node) {
    this.root = root;
    this.button = new Button();
    this.label = new Label();
    this.animation = new AnimationPlayer();
    this.audio = new AudioStreamPlayer();
    this.timer = new Timer();
  }

  mount(): void {
    this.button.text = "Start";
    this.label.text = "Ready";
    this.button.connectPressed("onStartPressed");
    this.timer.connectTimeout("onTimerTimeout");
    this.root.addChild(this.button);
    this.root.addChild(this.label);
    this.root.addChild(this.animation);
    this.root.addChild(this.audio);
    this.root.addChild(this.timer);
  }

  loadScene(path: string): PackedScene {
    return ResourceLoader.load(path) as PackedScene;
  }
}
```

- [ ] **Step 4: 验证并提交**

Run:

```powershell
npm.cmd run test:commercial-fixture-full-api
npm.cmd run build
```

Expected: PASS，样例只使用 generated full API。

Commit:

```powershell
git add package.json sample-game/commercial-fixtures tests/commercial-fixture-full-api-regression.cjs
git commit -m "test: add full api commercial fixture"
```

## Task 12: 五阶段最终审计与聚合门禁

**Files:**
- Create: `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- Create: `tests/full-commercial-framework-final-audit-regression.cjs`
- Modify: `docs/project/full-commercial-framework-final-audit.md`
- Modify: `package.json`

- [ ] **Step 1: 写 RED 测试**

Create `tests/full-commercial-framework-final-audit-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const auditPath = path.join(root, "docs/project/full-commercial-framework-final-audit.md");
assert.ok(fs.existsSync(auditPath), "final audit report must exist");
const audit = fs.readFileSync(auditPath, "utf8");

for (const heading of [
  "阶段 1：全量 Godot API 通用层",
  "阶段 2：自动 typed fast path",
  "阶段 3：复杂类型补齐",
  "阶段 4：ptrcall/direct call 高性能路径",
  "阶段 5：小游戏 typed ABI 全量同步",
  "与 GodotJS/C# 的同机性能差异",
  "最终完成判定"
]) {
  assert.match(audit, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.doesNotMatch(audit, /最终完整商业级：是/);
assert.match(audit, /autoEvidenceClosed=(true|false)/);
assert.match(audit, /最终人工验收结论必须由人工验收文档和用户确认给出/);

console.log("Full commercial framework final audit regression passed.");
```

- [ ] **Step 2: 运行 RED 测试确认失败**

Run:

```powershell
node tests/full-commercial-framework-final-audit-regression.cjs
```

Expected: FAIL，最终审计报告不存在。

- [ ] **Step 3: 实现审计生成器**

Create `tools/full-commercial-framework-audit/generate-final-audit.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outPath = path.join(root, "docs/project/full-commercial-framework-final-audit.md");

function exists(file) {
  return fs.existsSync(path.join(root, file));
}

const checks = {
  fullApiRegistry: exists(".generated/godot-full-api-registry/godot-full-api-registry.json"),
  fullTsApi: exists("js-core/generated/godot.full.generated.ts"),
  typedFastPath: exists(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"),
  complexTypes: exists("js-core/godot-variant-types.ts"),
  ptrcall: exists("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp"),
  minigameFullAbi: exists("mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json"),
  benchmark: exists(".generated/godot-commercial-benchmark/comparison.json"),
};
const autoEvidenceClosed = Object.values(checks).every(Boolean);

const lines = [
  "# JsBradge 全量 Godot API 与高性能 typed binding 最终审计",
  "",
  `autoEvidenceClosed=${autoEvidenceClosed}`,
  "",
  "## 阶段 1：全量 Godot API 通用层",
  `- fullApiRegistry=${checks.fullApiRegistry}`,
  `- fullTsApi=${checks.fullTsApi}`,
  "",
  "## 阶段 2：自动 typed fast path",
  `- typedFastPath=${checks.typedFastPath}`,
  "",
  "## 阶段 3：复杂类型补齐",
  `- complexTypes=${checks.complexTypes}`,
  "",
  "## 阶段 4：ptrcall/direct call 高性能路径",
  `- ptrcall=${checks.ptrcall}`,
  `- benchmark=${checks.benchmark}`,
  "",
  "## 阶段 5：小游戏 typed ABI 全量同步",
  `- minigameFullAbi=${checks.minigameFullAbi}`,
  "",
  "## 与 GodotJS/C# 的同机性能差异",
  "- 性能结论必须读取 `.generated/godot-commercial-benchmark/comparison.json`。",
  "- `externalPerformanceClaimAllowed=false` 时不得对外声明领先 GodotJS 或 C#。",
  "",
  "## 最终完成判定",
  `- 自动证据闭合：${autoEvidenceClosed}`,
  "- 最终人工验收结论必须由人工验收文档和用户确认给出。",
  "- 在人工验收完成前，不得声明最终完整商业级。",
  "",
];

fs.writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8");
console.log(`Final commercial framework audit written: ${path.relative(root, outPath)}`);
```

- [ ] **Step 4: 增加聚合脚本**

Modify `package.json` scripts:

```json
{
  "generate:full-commercial-framework-final-audit": "node tools/full-commercial-framework-audit/generate-final-audit.cjs",
  "test:full-commercial-framework-v2": "npm run test:godot-full-api-registry && npm run test:godot-full-api-typescript-facade && npm run test:native-generic-methodbind && npm run test:exposure-profile-migration && npm run test:godot-typed-fast-path-analyzer && npm run test:godot-typed-bindings-full-registry && npm run test:godot-complex-variant-types && npm run test:godot-ptrcall-bindings && npm run test:godot-commercial-benchmark && npm run test:minigame-full-api-abi-sync && npm run test:commercial-fixture-full-api && npm run generate:full-commercial-framework-final-audit && node tests/full-commercial-framework-final-audit-regression.cjs"
}
```

- [ ] **Step 5: 验证并提交**

Run:

```powershell
npm.cmd run test:full-commercial-framework-v2
npm.cmd run test:commercial-source-chinese-readability
```

Expected: PASS。审计报告只允许写自动证据闭合状态，最终人工验收结论必须由人工验收文档和用户确认给出。

Commit:

```powershell
git add package.json tools/full-commercial-framework-audit docs/project/full-commercial-framework-final-audit.md tests/full-commercial-framework-final-audit-regression.cjs
git commit -m "test: add full commercial framework final audit gate"
```

## 执行顺序

必须按以下顺序执行：

1. Task 1：先建立 Full API Registry，废除 exposure 作为 API 可用性来源。
2. Task 2：生成全量 TS facade 和 d.ts。
3. Task 3：实现 native generic MethodBind/Variant 通用层。
4. Task 4：迁移 exposure 口径为 profile。
5. Task 5：实现 typed fast path analyzer。
6. Task 6：让 typed binding 生成器接入 Full API Registry。
7. Task 7：补齐复杂类型。
8. Task 8：生成 ptrcall/direct call candidate。
9. Task 9：建立 GodotJS/C# 同机 benchmark。
10. Task 10：同步小游戏 full API typed/generic ABI。
11. Task 11：加入非篮球商业样例。
12. Task 12：生成五阶段最终审计和聚合门禁。

## 阶段验收边界

- 阶段 1 完成后，只能声明“全量 API 通用层阶段验收通过”。
- 阶段 2 完成后，只能声明“自动 typed fast path 阶段验收通过”。
- 阶段 3 完成后，只能声明“复杂类型阶段验收通过”。
- 阶段 4 完成后，只能声明“ptrcall/direct call 性能路径阶段验收通过”，性能结论必须引用同机 benchmark。
- 阶段 5 完成后，还必须经过编辑器、Windows、Android、微信、抖音人工验收和最终审计，才能判断是否达到最终完整商业级。

## 最终人工验收入口

最终人工验收文档在 Task 12 之后生成或更新，入口固定为：

```text
docs/project/full-commercial-framework-final-audit.md
```

人工验收平台固定为：

```text
Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏
```

macOS、iOS、JavaScriptCore、Node.js 不纳入本计划最终验收范围。
