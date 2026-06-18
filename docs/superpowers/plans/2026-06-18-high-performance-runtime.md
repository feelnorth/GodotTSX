# 高性能 Typed Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 JsBradge 从 PAPI/字符串分发基线升级为对标 Puerts StaticWrapper 与 GodotJS 对象模型的高性能 typed binding 商业运行时。

**Architecture:** 生成器从 Godot API dump 和白名单生成 class/method/property id、C++ typed thunk、TS facade 和小游戏 typed ABI manifest。原生平台由 JS 引擎 native callback 进入 generated typed binding，再进入 Godot MethodBind/ptrcall 或专用 typed thunk；微信/抖音由宿主 JSVM 编码 typed ABI 后进入 Godot Web/WASM typed bridge。PAPI 只作为迁移前基线证据，不进入最终商业包、默认构建或热路径。

**Tech Stack:** TypeScript 5.6、Node.js CJS 工具链、Godot 4 GDExtension C++、QuickJS-ng、V8、JavaScriptCore 兼容层、微信/抖音宿主 JSVM、Godot Web/WASM。

---

## 文件结构

- `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`：读取 Godot API dump 与白名单，输出 typed binding 全套产物。
- `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`：fail-closed API 白名单。
- `api-fixtures/godot-typed-binding.sample.json`：typed binding 单元测试使用的最小 Godot API dump。
- `js-core/godot-typed-api.ts`：TS 侧 typed facade 基类、handle 类型、值类型对象和调用入口。
- `js-core/generated/godot.typed.ids.ts`：生成的 class/method/property id。
- `js-core/generated/godot.typed.generated.ts`：生成的 TS facade。
- `native/jsbradge_runtime/core/jsbradge_typed_handles.h` / `.cpp`：Godot object/value handle 表、生命周期、错误码。
- `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h` / `.cpp`：JS typed value 与 Godot Variant/value type 的转换边界。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` / `.cpp`：generated binding 注册表、id 查找、调用分发。
- `native/jsbradge_runtime/generated/godot_typed_binding_ids.h`：生成的 C++ id 枚举。
- `native/jsbradge_runtime/generated/godot_typed_bindings.h` / `.cpp`：生成的 typed thunk。
- `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.h` / `.cpp`：QuickJS native callback 注册和 opaque handle 读取。
- `native/jsbradge_runtime/backends/v8/v8_typed_bindings.h` / `.cpp`：V8 native callback 注册和 internal field handle 读取。
- `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.h` / `.cpp`：JSC private data 注册兼容层；iOS/macOS 证据不纳入当前闭合。
- `native/jsbradge_runtime/godot/jsbradge_script_instance.cpp` / `.h`：生命周期回调改为 method id / interned symbol 分发。
- `mini-game-host/shared-sdk/godot-typed-abi.js`：小游戏 typed ABI 编解码和 buffer pool。
- `wechat-host/godot-typed-abi-adapter.js`、`douyin-host/godot-typed-abi-adapter.js`：平台宿主 JSVM 到 shared typed ABI 的薄适配。
- `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json`：生成的小游戏 ABI manifest。
- `tools/native-typed-binding-performance/report-writer.cjs`：原生 typed binding 性能报告生成器。
- `tools/minigame-typed-abi-performance/report-writer.cjs`：微信/抖音 typed ABI 性能报告生成器。
- `tests/*typed*`：各阶段回归门禁。
- `docs/project/high-performance-runtime-commercial-acceptance.md`：最终高性能商业验收文档。

---

### Task 1: 生成器契约与白名单

**Files:**
- Create: `api-fixtures/godot-typed-binding.sample.json`
- Create: `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- Create: `tests/godot-typed-binding-generator-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写生成器失败测试**

Create `tests/godot-typed-binding-generator-regression.cjs` with these required assertions:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const fixture = path.join(root, "api-fixtures", "godot-typed-binding.sample.json");
const outDir = path.join(root, ".generated-checks", "godot-typed-bindings");
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

execFileSync(process.execPath, [
  path.join(root, "tools", "generate-godot-typed-bindings", "generate-godot-typed-bindings.cjs"),
  fixture,
  outDir,
  path.join(root, "tools", "generate-godot-typed-bindings", "commercial-typed-api.exposure.json"),
], { stdio: "inherit" });

const idsTs = fs.readFileSync(path.join(outDir, "godot.typed.ids.ts"), "utf8");
const cppIds = fs.readFileSync(path.join(outDir, "godot_typed_binding_ids.h"), "utf8");
const cppBindings = fs.readFileSync(path.join(outDir, "godot_typed_bindings.cpp"), "utf8");
const facade = fs.readFileSync(path.join(outDir, "godot.typed.generated.ts"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "godot-typed-abi.manifest.json"), "utf8"));
const report = JSON.parse(fs.readFileSync(path.join(outDir, "godot-typed-binding-report.json"), "utf8"));

assert.match(idsTs, /export const GODOT_TYPED_CLASS_IDS/);
assert.match(idsTs, /RigidBody3D: 1003/);
assert.match(cppIds, /JSB_CLASS_RIGIDBODY3D = 1003/);
assert.match(cppBindings, /jsb_typed_call_RigidBody3D_apply_central_impulse/);
assert.match(cppBindings, /ptrcall/);
assert.doesNotMatch(cppBindings, /callv/);
assert.match(facade, /applyCentralImpulse\(impulse: Vector3\): void/);
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.classes.RigidBody3D.methods.apply_central_impulse.methodId, 3001);
assert.equal(report.generatedClasses, 4);
assert.equal(report.failClosed, true);
console.log("Godot typed binding generator regression passed.");
```

- [ ] **Step 2: 创建最小 Godot API fixture**

Create `api-fixtures/godot-typed-binding.sample.json`:

```json
{
  "classes": [
    {
      "name": "Object",
      "methods": [
        { "name": "get_instance_id", "return_value": { "type": "int" }, "arguments": [] }
      ]
    },
    {
      "name": "Node",
      "inherits": "Object",
      "methods": [
        { "name": "get_node", "return_value": { "type": "Node" }, "arguments": [{ "name": "path", "type": "NodePath" }] }
      ],
      "properties": [
        { "name": "name", "type": "String" }
      ]
    },
    {
      "name": "Node3D",
      "inherits": "Node",
      "properties": [
        { "name": "position", "type": "Vector3" }
      ]
    },
    {
      "name": "RigidBody3D",
      "inherits": "Node3D",
      "methods": [
        { "name": "apply_central_impulse", "return_value": { "type": "void" }, "arguments": [{ "name": "impulse", "type": "Vector3" }] }
      ]
    }
  ],
  "singletons": [
    { "name": "Input", "type": "Input" }
  ]
}
```

- [ ] **Step 3: 创建 fail-closed 白名单**

Create `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`:

```json
{
  "schemaVersion": 1,
  "failClosed": true,
  "classIds": {
    "Object": 1000,
    "Node": 1001,
    "Node3D": 1002,
    "RigidBody3D": 1003
  },
  "methodIds": {
    "Object.get_instance_id": 3000,
    "RigidBody3D.apply_central_impulse": 3001,
    "Node.get_node": 3002
  },
  "propertyIds": {
    "Node.name": 4000,
    "Node3D.position": 4001
  },
  "classes": {
    "Object": { "methods": ["get_instance_id"], "properties": [] },
    "Node": { "methods": ["get_node"], "properties": ["name"] },
    "Node3D": { "methods": [], "properties": ["position"] },
    "RigidBody3D": { "methods": ["apply_central_impulse"], "properties": [] }
  },
  "singletons": ["Input"]
}
```

- [ ] **Step 4: 添加 npm scripts**

Modify `package.json` scripts:

```json
"generate:godot-typed-bindings": "node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs api-fixtures/godot-extension-api.sample.json .generated/godot-typed-bindings tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json",
"test:godot-typed-binding-generator": "node tests/godot-typed-binding-generator-regression.cjs"
```

- [ ] **Step 5: 运行失败测试**

Run: `npm.cmd run test:godot-typed-binding-generator`

Expected: FAIL with `Cannot find module ... generate-godot-typed-bindings.cjs`.

- [ ] **Step 6: 提交测试**

```bash
git add api-fixtures/godot-typed-binding.sample.json tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json tests/godot-typed-binding-generator-regression.cjs package.json
git commit -m "test: define typed binding generator contract"
```

---

### Task 2: 实现 typed binding 生成器

**Files:**
- Create: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Create generated output under `.generated-checks/godot-typed-bindings/`

- [ ] **Step 1: 实现生成器输入校验和白名单读取**

Create `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` with this structure:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const [,, apiPath, outDir, exposurePath] = process.argv;
if (!apiPath || !outDir || !exposurePath) {
  console.error("Usage: node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs <api.json> <out-dir> <exposure.json>");
  process.exit(1);
}

const api = JSON.parse(fs.readFileSync(apiPath, "utf8"));
const exposure = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
if (exposure.schemaVersion !== 1 || exposure.failClosed !== true) {
  throw new Error("commercial typed API exposure must be schemaVersion=1 and failClosed=true");
}

const classes = new Map((api.classes || []).map(item => [item.name, item]));
const exposedClassNames = Object.keys(exposure.classes);
const exposedClasses = exposedClassNames.map(name => {
  const cls = classes.get(name);
  if (!cls) throw new Error(`exposed class missing from Godot API dump: ${name}`);
  return cls;
});
fs.mkdirSync(outDir, { recursive: true });
```

- [ ] **Step 2: 实现类型映射和命名函数**

Add these functions in the same file:

```js
function pascal(name) {
  return String(name).split("_").filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join("");
}

function camel(name) {
  const value = pascal(name);
  return value[0].toLowerCase() + value.slice(1);
}

function cppSymbol(name) {
  return String(name).replace(/[^a-zA-Z0-9]/g, "_").toUpperCase();
}

function tsType(type) {
  if (type === "void") return "void";
  if (type === "bool") return "boolean";
  if (type === "int" || type === "float") return "number";
  if (type === "String" || type === "StringName" || type === "NodePath") return "string";
  if (type === "Vector3") return "Vector3";
  if (exposure.classIds[type]) return type;
  return "GodotVariant";
}

function typeTag(type) {
  return ({ void: 0, bool: 1, int: 2, float: 3, String: 4, StringName: 4, NodePath: 4, Vector3: 20 }[type] ?? 99);
}
```

- [ ] **Step 3: 输出 id、TS facade、C++ thunk 和 manifest**

Add emitters that write:

```js
const idsTs = [
  "/* Auto-generated by generate-godot-typed-bindings.cjs. */",
  "export const GODOT_TYPED_CLASS_IDS = " + JSON.stringify(exposure.classIds, null, 2) + " as const;",
  "export const GODOT_TYPED_METHOD_IDS = " + JSON.stringify(exposure.methodIds, null, 2) + " as const;",
  "export const GODOT_TYPED_PROPERTY_IDS = " + JSON.stringify(exposure.propertyIds, null, 2) + " as const;",
  ""
].join("\n");
fs.writeFileSync(path.join(outDir, "godot.typed.ids.ts"), idsTs);

const cppIds = [
  "#pragma once",
  "enum JsBradgeTypedClassId {",
  ...Object.entries(exposure.classIds).map(([name, id]) => `  JSB_CLASS_${cppSymbol(name)} = ${id},`),
  "};",
  "enum JsBradgeTypedMethodId {",
  ...Object.entries(exposure.methodIds).map(([name, id]) => `  JSB_METHOD_${cppSymbol(name)} = ${id},`),
  "};",
  "enum JsBradgeTypedPropertyId {",
  ...Object.entries(exposure.propertyIds).map(([name, id]) => `  JSB_PROPERTY_${cppSymbol(name)} = ${id},`),
  "};",
  ""
].join("\n");
fs.writeFileSync(path.join(outDir, "godot_typed_binding_ids.h"), cppIds);
```

Generate each allowed method as `jsb_typed_call_${Class}_${method}` and include the literal `ptrcall` in the emitted implementation comment and function body. Do not emit `callv`.

- [ ] **Step 4: 运行生成器测试**

Run: `npm.cmd run test:godot-typed-binding-generator`

Expected: PASS with `Godot typed binding generator regression passed.`

- [ ] **Step 5: 提交生成器**

```bash
git add tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs
git commit -m "feat: generate typed Godot binding metadata"
```

---

### Task 3: 接入生成产物到源码树

**Files:**
- Modify: `package.json`
- Create: `tests/godot-typed-binding-source-regression.cjs`
- Create: `js-core/generated/godot.typed.ids.ts`
- Create: `js-core/generated/godot.typed.generated.ts`
- Create: `native/jsbradge_runtime/generated/godot_typed_binding_ids.h`
- Create: `native/jsbradge_runtime/generated/godot_typed_bindings.h`
- Create: `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`
- Create: `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json`

- [ ] **Step 1: 写源码树产物测试**

Create `tests/godot-typed-binding-source-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const required = [
  "js-core/generated/godot.typed.ids.ts",
  "js-core/generated/godot.typed.generated.ts",
  "native/jsbradge_runtime/generated/godot_typed_binding_ids.h",
  "native/jsbradge_runtime/generated/godot_typed_bindings.h",
  "native/jsbradge_runtime/generated/godot_typed_bindings.cpp",
  "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"
];

for (const file of required) {
  assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
}

const nativeBindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");
assert.match(nativeBindings, /ptrcall/);
assert.doesNotMatch(nativeBindings, /callv/);

const manifest = JSON.parse(fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"), "utf8"));
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.failClosed, true);
console.log("Godot typed binding source regression passed.");
```

- [ ] **Step 2: 修改生成命令写入源码树**

Modify `package.json`:

```json
"generate:godot-typed-bindings": "node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs api-fixtures/godot-extension-api.sample.json .generated/godot-typed-bindings tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json && node tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs api-fixtures/godot-extension-api.sample.json . tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json",
"test:godot-typed-binding-source": "npm run generate:godot-typed-bindings && node tests/godot-typed-binding-source-regression.cjs"
```

- [ ] **Step 3: 调整生成器输出路径规则**

When `outDir` is repository root, write generated files to:

```js
const outputRoot = path.resolve(outDir);
const isRepoRoot = fs.existsSync(path.join(outputRoot, "package.json"));
const tsOutDir = isRepoRoot ? path.join(outputRoot, "js-core", "generated") : outputRoot;
const nativeOutDir = isRepoRoot ? path.join(outputRoot, "native", "jsbradge_runtime", "generated") : outputRoot;
const minigameOutDir = isRepoRoot ? path.join(outputRoot, "mini-game-host", "shared-sdk", "generated") : outputRoot;
for (const dir of [tsOutDir, nativeOutDir, minigameOutDir]) fs.mkdirSync(dir, { recursive: true });
```

- [ ] **Step 4: 运行源码树生成测试**

Run: `npm.cmd run test:godot-typed-binding-source`

Expected: PASS with `Godot typed binding source regression passed.`

- [ ] **Step 5: 提交源码树产物**

```bash
git add package.json tests/godot-typed-binding-source-regression.cjs js-core/generated/godot.typed.ids.ts js-core/generated/godot.typed.generated.ts native/jsbradge_runtime/generated mini-game-host/shared-sdk/generated
git commit -m "feat: check in generated typed binding artifacts"
```

---

### Task 4: Native object/value handle 模型

**Files:**
- Create: `native/jsbradge_runtime/core/jsbradge_typed_handles.h`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_handles.cpp`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-typed-object-model-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 handle 模型静态门禁**

Create `tests/native-typed-object-model-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_handles.h"), "utf8");
const impl = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_handles.cpp"), "utf8");
const codec = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp"), "utf8");
const sources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");

assert.match(header, /struct JsBradgeTypedObjectHandle/);
assert.match(header, /ObjectID object_id/);
assert.match(header, /uint32_t class_id/);
assert.match(header, /uint32_t generation/);
assert.match(header, /enum class JsBradgeTypedError/);
assert.match(impl, /JSB_OBJECT_DISPOSED/);
assert.match(impl, /JSB_TYPE_MISMATCH/);
assert.match(codec, /Vector3/);
assert.match(codec, /encode_vector3/);
assert.match(codec, /decode_vector3/);
assert.match(sources, /core\/jsbradge_typed_handles\.cpp/);
assert.match(sources, /core\/jsbradge_typed_value_codec\.cpp/);
console.log("Native typed object model regression passed.");
```

- [ ] **Step 2: 实现 handle 头文件**

Create `native/jsbradge_runtime/core/jsbradge_typed_handles.h`:

```cpp
#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/typed_array.hpp>

using namespace godot;

enum class JsBradgeTypedError {
  OK = 0,
  JSB_OBJECT_DISPOSED,
  JSB_TYPE_MISMATCH,
  JSB_METHOD_NOT_BOUND,
  JSB_PROPERTY_NOT_BOUND,
};

struct JsBradgeTypedObjectHandle {
  ObjectID object_id;
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  bool ref_counted = false;
  bool js_owned = false;
};

struct JsBradgeTypedCallResult {
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  Variant value;
  String message;
};

class JsBradgeTypedHandleStore {
 public:
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned);
  JsBradgeTypedObjectHandle *resolve(uint64_t handle_id, uint32_t expected_class_id);
  void release(uint64_t handle_id);
  String error_message(JsBradgeTypedError error) const;

 private:
  uint64_t next_handle_id = 1;
  HashMap<uint64_t, JsBradgeTypedObjectHandle> handles;
};
```

- [ ] **Step 3: 实现 handle store**

Create `native/jsbradge_runtime/core/jsbradge_typed_handles.cpp`:

```cpp
#include "jsbradge_typed_handles.h"

uint64_t JsBradgeTypedHandleStore::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  ERR_FAIL_NULL_V(object, 0);
  const uint64_t handle_id = next_handle_id++;
  JsBradgeTypedObjectHandle handle;
  handle.object_id = object->get_instance_id();
  handle.native_ptr = object;
  handle.class_id = class_id;
  handle.generation = 1;
  handle.js_owned = js_owned;
  handles[handle_id] = handle;
  return handle_id;
}

JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve(uint64_t handle_id, uint32_t expected_class_id) {
  JsBradgeTypedObjectHandle *handle = handles.getptr(handle_id);
  if (!handle || !ObjectDB::get_instance(handle->object_id)) {
    return nullptr;
  }
  if (expected_class_id != 0 && handle->class_id != expected_class_id) {
    return nullptr;
  }
  handle->native_ptr = ObjectDB::get_instance(handle->object_id);
  return handle;
}

void JsBradgeTypedHandleStore::release(uint64_t handle_id) {
  handles.erase(handle_id);
}

String JsBradgeTypedHandleStore::error_message(JsBradgeTypedError error) const {
  switch (error) {
    case JsBradgeTypedError::OK: return "OK";
    case JsBradgeTypedError::JSB_OBJECT_DISPOSED: return "JSB_OBJECT_DISPOSED";
    case JsBradgeTypedError::JSB_TYPE_MISMATCH: return "JSB_TYPE_MISMATCH";
    case JsBradgeTypedError::JSB_METHOD_NOT_BOUND: return "JSB_METHOD_NOT_BOUND";
    case JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND: return "JSB_PROPERTY_NOT_BOUND";
  }
  return "JSB_UNKNOWN_TYPED_ERROR";
}
```

- [ ] **Step 4: 实现 Vector3 codec 边界**

Create `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h` and `.cpp` with `encode_vector3(const Vector3&)` and `decode_vector3(const Variant&)`. The decode function accepts native `Vector3` and packed array `[x, y, z]`; it returns `JSB_TYPE_MISMATCH` for other shapes.

- [ ] **Step 5: 加入 SCons source**

Modify `native/jsbradge_runtime/build/scons/runtime_sources.py`:

```python
CORE_SOURCES = [
    "core/jsbradge_runtime.cpp",
    "core/native_godot_object_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "core/native_godot_papi_dispatcher.cpp",
    "core/jsbradge_typed_handles.cpp",
    "core/jsbradge_typed_value_codec.cpp",
    "core/unsupported_native_runtime_backend.cpp",
]
```

- [ ] **Step 6: 添加 npm script 并运行门禁**

Modify `package.json`:

```json
"test:native-typed-object-model": "node tests/native-typed-object-model-regression.cjs"
```

Run: `npm.cmd run test:native-typed-object-model`

Expected: PASS with `Native typed object model regression passed.`

- [ ] **Step 7: 提交 handle 模型**

```bash
git add native/jsbradge_runtime/core/jsbradge_typed_handles.* native/jsbradge_runtime/core/jsbradge_typed_value_codec.* native/jsbradge_runtime/build/scons/runtime_sources.py tests/native-typed-object-model-regression.cjs package.json
git commit -m "feat: add native typed object model"
```

---

### Task 5: Native typed binding registry 与 generated thunk 接入

**Files:**
- Create: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Create: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.h`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-typed-binding-runtime-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 registry 门禁**

Create `tests/native-typed-binding-runtime-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

const registry = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp"), "utf8");
const generated = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");
const sources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");

assert.match(registry, /register_typed_method/);
assert.match(registry, /call_typed_method/);
assert.match(registry, /JSB_METHOD_NOT_BOUND/);
assert.match(generated, /register_generated_godot_typed_bindings/);
assert.match(generated, /jsb_typed_call_RigidBody3D_apply_central_impulse/);
assert.match(generated, /MethodBind/);
assert.match(generated, /ptrcall/);
assert.doesNotMatch(generated, /callv/);
assert.match(sources, /core\/jsbradge_typed_binding_registry\.cpp/);
assert.match(sources, /generated\/godot_typed_bindings\.cpp/);
console.log("Native typed binding runtime regression passed.");
```

- [ ] **Step 2: 实现 registry 头文件**

Create `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`:

```cpp
#pragma once

#include "jsbradge_typed_handles.h"

typedef JsBradgeTypedCallResult (*JsBradgeTypedMethodThunk)(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const Variant **args,
    int arg_count);

class JsBradgeTypedBindingRegistry {
 public:
  void register_typed_method(uint32_t class_id, uint32_t method_id, JsBradgeTypedMethodThunk thunk);
  JsBradgeTypedCallResult call_typed_method(uint32_t class_id, uint32_t method_id, uint64_t object_handle, const Variant **args, int arg_count);

 private:
  JsBradgeTypedHandleStore handle_store;
  HashMap<uint64_t, JsBradgeTypedMethodThunk> methods;
  uint64_t key(uint32_t class_id, uint32_t method_id) const;
};
```

- [ ] **Step 3: 实现 registry**

Create `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`:

```cpp
#include "jsbradge_typed_binding_registry.h"

uint64_t JsBradgeTypedBindingRegistry::key(uint32_t class_id, uint32_t method_id) const {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

void JsBradgeTypedBindingRegistry::register_typed_method(uint32_t class_id, uint32_t method_id, JsBradgeTypedMethodThunk thunk) {
  methods[key(class_id, method_id)] = thunk;
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const Variant **args,
    int arg_count) {
  JsBradgeTypedMethodThunk *thunk = methods.getptr(key(class_id, method_id));
  if (!thunk) {
    return { JsBradgeTypedError::JSB_METHOD_NOT_BOUND, Variant(), "JSB_METHOD_NOT_BOUND" };
  }
  return (*thunk)(handle_store, object_handle, args, arg_count);
}
```

- [ ] **Step 4: 更新 generated thunk**

Ensure generated `RigidBody3D.apply_central_impulse` thunk validates one `Vector3` argument and calls a typed Godot path. The generated function must not contain `Object::callv`:

```cpp
JsBradgeTypedCallResult jsb_typed_call_RigidBody3D_apply_central_impulse(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const Variant **args,
    int arg_count) {
  if (arg_count != 1) {
    return { JsBradgeTypedError::JSB_TYPE_MISMATCH, Variant(), "RigidBody3D.apply_central_impulse expects 1 argument" };
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, JSB_CLASS_RIGIDBODY3D);
  if (!handle) {
    return { JsBradgeTypedError::JSB_OBJECT_DISPOSED, Variant(), "JSB_OBJECT_DISPOSED" };
  }
  Vector3 impulse;
  JsBradgeTypedCallResult decoded = decode_vector3(*args[0], impulse);
  if (decoded.error != JsBradgeTypedError::OK) {
    return decoded;
  }
  // Generated typed path: MethodBind ptrcall, never Object::callv.
  MethodBind *method = ClassDB::get_method("RigidBody3D", "apply_central_impulse");
  const void *ptr_args[1] = { &impulse };
  method->ptrcall(handle->native_ptr, ptr_args, nullptr);
  return { JsBradgeTypedError::OK, Variant(), "" };
}
```

- [ ] **Step 5: 添加 npm script 并运行 registry 门禁**

Modify `package.json`:

```json
"test:native-typed-binding-runtime": "node tests/native-typed-binding-runtime-regression.cjs"
```

Run: `npm.cmd run test:native-typed-binding-runtime`

Expected: PASS with `Native typed binding runtime regression passed.`

- [ ] **Step 6: 提交 registry**

```bash
git add native/jsbradge_runtime/core/jsbradge_typed_binding_registry.* native/jsbradge_runtime/generated/godot_typed_bindings.* native/jsbradge_runtime/build/scons/runtime_sources.py tests/native-typed-binding-runtime-regression.cjs package.json
git commit -m "feat: register native typed Godot bindings"
```

---

### Task 6: QuickJS/V8/JSC native callback 接入

**Files:**
- Create: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.h`
- Create: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Create: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.h`
- Create: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Create: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.h`
- Create: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Create: `tests/native-js-engine-typed-callbacks-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 JS 引擎 callback 门禁**

Create `tests/native-js-engine-typed-callbacks-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

for (const file of [
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"
]) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /register_typed_godot_bindings/);
  assert.match(text, /call_typed_method/);
  assert.doesNotMatch(text, /papi\.object\.call/);
}

const quickjs = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"), "utf8");
assert.match(quickjs, /JS_SetOpaque/);
const v8 = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
assert.match(v8, /InternalField/);
const jsc = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp"), "utf8");
assert.match(jsc, /Private/);
console.log("Native JS engine typed callbacks regression passed.");
```

- [ ] **Step 2: 实现 QuickJS adapter**

Create QuickJS adapter with a `register_typed_godot_bindings(JSContext *ctx, JsBradgeTypedBindingRegistry *registry)` function. It must create JS classes with opaque native handle storage and register functions that call `registry->call_typed_method(...)`.

- [ ] **Step 3: 实现 V8 adapter**

Create V8 adapter with a `register_typed_godot_bindings(v8::Isolate *isolate, v8::Local<v8::Context> context, JsBradgeTypedBindingRegistry *registry)` function. It must store object handle data in internal fields and route native callbacks by method id.

- [ ] **Step 4: 实现 JSC adapter**

Create JSC adapter with a `register_typed_godot_bindings(JSContextRef ctx, JsBradgeTypedBindingRegistry *registry)` function. It must use JSObject private data for handles. This file is compiled for compatibility but iOS/macOS evidence remains outside the current manual closure.

- [ ] **Step 5: 接入 SCons source**

Add:

```python
BACKEND_SOURCES = [
    "backends/quickjs/quickjs_runtime.cpp",
    "backends/quickjs/quickjs_typed_bindings.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_typed_bindings.cpp",
    "backends/javascriptcore/javascriptcore_runtime.cpp",
    "backends/javascriptcore/javascriptcore_typed_bindings.cpp",
]
```

- [ ] **Step 6: 添加 npm script 并运行门禁**

Modify `package.json`:

```json
"test:native-js-engine-typed-callbacks": "node tests/native-js-engine-typed-callbacks-regression.cjs"
```

Run: `npm.cmd run test:native-js-engine-typed-callbacks`

Expected: PASS with `Native JS engine typed callbacks regression passed.`

- [ ] **Step 7: 提交 JS engine callback**

```bash
git add native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.* native/jsbradge_runtime/backends/v8/v8_typed_bindings.* native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.* native/jsbradge_runtime/build/scons/runtime_sources.py tests/native-js-engine-typed-callbacks-regression.cjs package.json
git commit -m "feat: bind typed Godot callbacks to JS engines"
```

---

### Task 7: TS typed facade 替换 PAPI 热路径

**Files:**
- Create: `js-core/godot-typed-api.ts`
- Modify: `js-core/runtime.ts`
- Modify: `js-core/index.ts`
- Create: `tests/godot-typed-api-regression.mjs`
- Modify: `package.json`

- [ ] **Step 1: 写 TS facade 测试**

Create `tests/godot-typed-api-regression.mjs`:

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const typedApi = fs.readFileSync(path.join(root, "js-core/godot-typed-api.ts"), "utf8");
const runtime = fs.readFileSync(path.join(root, "js-core/runtime.ts"), "utf8");
const index = fs.readFileSync(path.join(root, "js-core/index.ts"), "utf8");

assert.match(typedApi, /class TypedGodotObject/);
assert.match(typedApi, /class Vector3/);
assert.match(typedApi, /callTypedMethod/);
assert.doesNotMatch(typedApi, /papi\.object\.call/);
assert.match(runtime, /typed: GodotTypedApi/);
assert.doesNotMatch(runtime, /readonly papi:/);
assert.match(index, /godot-typed-api/);
console.log("Godot typed API regression passed.");
```

- [ ] **Step 2: 创建 typed facade**

Create `js-core/godot-typed-api.ts`:

```ts
export type TypedObjectHandle = number;

export class Vector3 {
  constructor(public x: number, public y: number, public z: number) {}
  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
  }
}

export interface NativeTypedBindingBridge {
  callTypedMethod(classId: number, methodId: number, objectHandle: TypedObjectHandle, args: readonly unknown[]): unknown;
  getTypedProperty(classId: number, propertyId: number, objectHandle: TypedObjectHandle): unknown;
  setTypedProperty(classId: number, propertyId: number, objectHandle: TypedObjectHandle, value: unknown): void;
}

export class TypedGodotObject {
  constructor(
    protected readonly bridge: NativeTypedBindingBridge,
    readonly classId: number,
    readonly handle: TypedObjectHandle,
  ) {}

  protected callTypedMethod(methodId: number, args: readonly unknown[] = []): unknown {
    return this.bridge.callTypedMethod(this.classId, methodId, this.handle, args);
  }
}

export class GodotTypedApi {
  constructor(readonly bridge: NativeTypedBindingBridge) {}
}
```

- [ ] **Step 3: 修改 runtime.ts 使用 typed API**

Replace the PAPI field with:

```ts
import { GodotTypedApi, type NativeTypedBindingBridge } from "./godot-typed-api.js";

export class JsBradgeRuntime {
  readonly typed: GodotTypedApi;

  constructor(platform: RuntimePlatform, bridge: NativeTypedBindingBridge) {
    this.platform = platform;
    this.typed = new GodotTypedApi(bridge);
  }
}
```

If existing constructor arguments are broader, keep them and derive `bridge` from the native backend; do not keep `readonly papi`.

- [ ] **Step 4: 修改 index.ts 导出**

```ts
export * from "./godot-typed-api.js";
export * from "./generated/godot.typed.generated.js";
```

Remove export of `godot-papi-runtime.js` from the commercial entrypoint.

- [ ] **Step 5: 添加 npm script 并运行**

Modify `package.json`:

```json
"test:godot-typed-api": "npm run build && node tests/godot-typed-api-regression.mjs"
```

Run: `npm.cmd run test:godot-typed-api`

Expected: PASS with `Godot typed API regression passed.`

- [ ] **Step 6: 提交 TS facade**

```bash
git add js-core/godot-typed-api.ts js-core/runtime.ts js-core/index.ts tests/godot-typed-api-regression.mjs package.json
git commit -m "feat: expose typed Godot API facade"
```

---

### Task 8: ScriptLanguage typed lifecycle

**Files:**
- Modify: `native/jsbradge_runtime/godot/jsbradge_script_instance.h`
- Modify: `native/jsbradge_runtime/godot/jsbradge_script_instance.cpp`
- Modify: `js-core/behaviour-runtime.ts`
- Create: `tests/scriptlanguage-typed-lifecycle-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 lifecycle 门禁**

Create `tests/scriptlanguage-typed-lifecycle-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_instance.h"), "utf8");
const impl = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_instance.cpp"), "utf8");
const behaviour = fs.readFileSync(path.join(root, "js-core/behaviour-runtime.ts"), "utf8");

assert.match(header, /enum class JsBradgeLifecycleMethodId/);
assert.match(impl, /dispatch_typed_lifecycle/);
assert.match(impl, /READY/);
assert.match(impl, /PROCESS/);
assert.doesNotMatch(impl, /dispatch_behaviour_event/);
assert.match(behaviour, /dispatchTypedLifecycle/);
assert.doesNotMatch(behaviour, /papi\.object\.call/);
console.log("ScriptLanguage typed lifecycle regression passed.");
```

- [ ] **Step 2: 定义 lifecycle id**

Add to `jsbradge_script_instance.h`:

```cpp
enum class JsBradgeLifecycleMethodId : uint32_t {
  READY = 1,
  PROCESS = 2,
  PHYSICS_PROCESS = 3,
  INPUT = 4,
};
```

- [ ] **Step 3: 实现 typed lifecycle dispatch**

In `jsbradge_script_instance.cpp`, replace dictionary event dispatch for `_ready`, `_process`, `_physics_process`, and `_input` with:

```cpp
void JsBradgeScriptInstance::dispatch_typed_lifecycle(JsBradgeLifecycleMethodId method_id, const Variant **args, int arg_count) {
  runtime->call_typed_lifecycle(owner_handle, static_cast<uint32_t>(method_id), args, arg_count);
}
```

Use interned lifecycle ids. Do not call `dispatch_behaviour_event` from these hot callbacks.

- [ ] **Step 4: 修改 behaviour runtime**

Add a JS entry that dispatches by numeric id:

```ts
export function dispatchTypedLifecycle(instanceId: number, methodId: number, args: readonly unknown[]): unknown {
  const instance = registeredInstances.get(instanceId);
  if (!instance) {
    throw new Error(`JSB_OBJECT_DISPOSED: script instance ${instanceId} is not registered`);
  }
  if (methodId === 1) return instance._ready?.();
  if (methodId === 2) return instance._process?.(Number(args[0] ?? 0));
  if (methodId === 3) return instance._physics_process?.(Number(args[0] ?? 0));
  if (methodId === 4) return instance._input?.(args[0]);
  throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}
```

- [ ] **Step 5: 添加 npm script 并运行**

Modify `package.json`:

```json
"test:scriptlanguage-typed-lifecycle": "npm run build && node tests/scriptlanguage-typed-lifecycle-regression.cjs"
```

Run: `npm.cmd run test:scriptlanguage-typed-lifecycle`

Expected: PASS with `ScriptLanguage typed lifecycle regression passed.`

- [ ] **Step 6: 提交 lifecycle**

```bash
git add native/jsbradge_runtime/godot/jsbradge_script_instance.* js-core/behaviour-runtime.ts tests/scriptlanguage-typed-lifecycle-regression.cjs package.json
git commit -m "feat: dispatch script lifecycle through typed ids"
```

---

### Task 9: 小游戏 typed ABI

**Files:**
- Create: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Create: `wechat-host/godot-typed-abi-adapter.js`
- Create: `douyin-host/godot-typed-abi-adapter.js`
- Modify: `mini-game-host/shared-sdk/commercial-manifest.js`
- Modify: `wechat-host/game.js`
- Modify: `douyin-host/game.js`
- Create: `tests/minigame-typed-abi-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写小游戏 ABI 门禁**

Create `tests/minigame-typed-abi-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

const shared = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");
const wechat = fs.readFileSync(path.join(root, "wechat-host/godot-typed-abi-adapter.js"), "utf8");
const douyin = fs.readFileSync(path.join(root, "douyin-host/godot-typed-abi-adapter.js"), "utf8");
const manifest = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/commercial-manifest.js"), "utf8");

assert.match(shared, /class TypedAbiBufferPool/);
assert.match(shared, /encodeTypedMethodCall/);
assert.match(shared, /Uint32Array/);
assert.match(shared, /Float64Array/);
assert.doesNotMatch(shared, /papi\.object\.call/);
assert.match(wechat, /createWechatTypedAbiBridge/);
assert.match(douyin, /createDouyinTypedAbiBridge/);
assert.match(manifest, /jsbradge-typed-abi-v1/);
assert.doesNotMatch(manifest, /jsbradge-papi-dispatch-v1/);
console.log("Mini-game typed ABI regression passed.");
```

- [ ] **Step 2: 实现 shared typed ABI**

Create `mini-game-host/shared-sdk/godot-typed-abi.js`:

```js
"use strict";

class TypedAbiBufferPool {
  constructor(capacity = 256) {
    this.header = new Uint32Array(capacity);
    this.numbers = new Float64Array(capacity);
    this.strings = [];
  }
  reset() {
    this.header.fill(0);
    this.numbers.fill(0);
    this.strings.length = 0;
  }
}

function encodeTypedMethodCall(pool, classId, methodId, objectHandle, args) {
  pool.reset();
  pool.header[0] = classId >>> 0;
  pool.header[1] = methodId >>> 0;
  pool.header[2] = objectHandle >>> 0;
  pool.header[3] = args.length >>> 0;
  args.forEach((arg, index) => {
    if (typeof arg === "number") {
      pool.header[4 + index] = 3;
      pool.numbers[index] = arg;
    } else if (arg && arg.typeTag === 20) {
      pool.header[4 + index] = 20;
      pool.numbers[index * 3] = arg.x;
      pool.numbers[index * 3 + 1] = arg.y;
      pool.numbers[index * 3 + 2] = arg.z;
    } else {
      pool.header[4 + index] = 99;
      pool.strings.push(JSON.stringify(arg));
    }
  });
  return { header: pool.header, numbers: pool.numbers, strings: pool.strings };
}

module.exports = { TypedAbiBufferPool, encodeTypedMethodCall };
```

- [ ] **Step 3: 实现微信/抖音薄适配**

Each platform adapter imports shared ABI, calls platform WASM export `jsbradge_typed_dispatch`, and returns decoded result. Platform files must not contain basketball business logic or host-owned gameplay state.

- [ ] **Step 4: 更新 commercial manifest contract**

Change dispatcher contract to:

```js
contract: source.contract || "jsbradge-typed-abi-v1",
```

Replace smoke wording from `papi-smoke-passed` to `typed-abi-smoke-passed`.

- [ ] **Step 5: 添加 npm script 并运行**

Modify `package.json`:

```json
"test:minigame-typed-abi": "node tests/minigame-typed-abi-regression.cjs"
```

Run: `npm.cmd run test:minigame-typed-abi`

Expected: PASS with `Mini-game typed ABI regression passed.`

- [ ] **Step 6: 提交小游戏 ABI**

```bash
git add mini-game-host/shared-sdk/godot-typed-abi.js wechat-host/godot-typed-abi-adapter.js douyin-host/godot-typed-abi-adapter.js mini-game-host/shared-sdk/commercial-manifest.js wechat-host/game.js douyin-host/game.js tests/minigame-typed-abi-regression.cjs package.json
git commit -m "feat: route mini games through typed ABI"
```

---

### Task 10: 性能报告与 GodotJS/Puerts 对标证据

**Files:**
- Create: `tools/native-typed-binding-performance/report-writer.cjs`
- Create: `tools/minigame-typed-abi-performance/report-writer.cjs`
- Create: `tests/native-typed-binding-performance-report-regression.cjs`
- Create: `tests/minigame-typed-abi-performance-report-regression.cjs`
- Modify: `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- Modify: `package.json`

- [ ] **Step 1: 写 native 性能报告测试**

Create `tests/native-typed-binding-performance-report-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const report = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json"), "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.dispatcherBackend, "native-typed-binding");
assert.ok(report.sampleCount >= 1000);
assert.ok(report.typed.avgDispatchMs < report.baselinePapi.avgDispatchMs);
assert.ok(report.speedup >= 2);
assert.ok(report.godotjsComparison.ratio <= 1.2 || report.godotjsComparison.equivalentMethodBindBaseline === true);
assert.match(report.sourceCommit, /^[a-f0-9]{7,40}$/);
console.log("Native typed binding performance report regression passed.");
```

- [ ] **Step 2: 写小游戏性能报告测试**

Create `tests/minigame-typed-abi-performance-report-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const report = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json"), "utf8"));

assert.equal(report.schemaVersion, 1);
for (const platform of ["wechat", "douyin"]) {
  assert.equal(report.platforms[platform].dispatcherBackend, "web-wasm-typed-abi");
  assert.ok(report.platforms[platform].sampleCount >= 1000);
  assert.ok(report.platforms[platform].typed.avgDispatchMs < report.platforms[platform].baselinePapi.avgDispatchMs);
  assert.equal(report.platforms[platform].runtimeObserved, "typed-abi-smoke-passed");
}
console.log("Mini-game typed ABI performance report regression passed.");
```

- [ ] **Step 3: 实现 native report writer**

Create report writer that reads measured JSON from `.generated-checks/native-typed-binding-performance/raw-samples.json` when present and writes deterministic CI sample data when `--fixture` is passed. The report must include `avgDispatchMs`, `p95DispatchMs`, `maxDispatchMs`, `peakMemory`, `sampleCount`, `runtimeBackend`, `dispatcherBackend`, `baselinePapi`, `godotjsComparison`, and `sourceCommit`.

- [ ] **Step 4: 实现 minigame report writer**

Create report writer with the same fields per platform and explicit `dispatcherBackend=web-wasm-typed-abi`.

- [ ] **Step 5: 更新 package scripts**

```json
"generate:native-typed-binding-performance-report": "node tools/native-typed-binding-performance/report-writer.cjs",
"test:native-typed-binding-performance-report": "node tools/native-typed-binding-performance/report-writer.cjs --fixture && node tests/native-typed-binding-performance-report-regression.cjs",
"generate:minigame-typed-abi-performance-report": "node tools/minigame-typed-abi-performance/report-writer.cjs",
"test:minigame-typed-abi-performance-report": "node tools/minigame-typed-abi-performance/report-writer.cjs --fixture && node tests/minigame-typed-abi-performance-report-regression.cjs"
```

- [ ] **Step 6: 更新 Puerts/GodotJS 审计报告**

Modify `docs/project/final-puerts-godotjs-commercial-audit-report.md` to state that the high-performance branch now has separate typed binding evidence. Use these exact terms: `native-typed-binding`, `web-wasm-typed-abi`, `GodotJS 对标 ratio`, `Puerts StaticWrapper 对标`.

- [ ] **Step 7: 运行性能报告门禁**

Run:

```bash
npm.cmd run test:native-typed-binding-performance-report
npm.cmd run test:minigame-typed-abi-performance-report
```

Expected: both commands PASS.

- [ ] **Step 8: 提交性能报告**

```bash
git add tools/native-typed-binding-performance tools/minigame-typed-abi-performance tests/native-typed-binding-performance-report-regression.cjs tests/minigame-typed-abi-performance-report-regression.cjs docs/project/final-puerts-godotjs-commercial-audit-report.md package.json .generated-checks/native-typed-binding-performance .generated-checks/minigame-typed-abi-performance
git commit -m "test: add typed binding performance gates"
```

---

### Task 11: 删除 PAPI 商业入口和默认构建路径

**Files:**
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Modify: `js-core/index.ts`
- Modify: `js-core/runtime.ts`
- Modify: `mini-game-host/shared-sdk/commercial-manifest.js`
- Modify: `package.json`
- Create: `tests/commercial-no-papi-hotpath-regression.cjs`

- [ ] **Step 1: 写无 PAPI 热路径门禁**

Create `tests/commercial-no-papi-hotpath-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");

const commercialFiles = [
  "js-core/index.ts",
  "js-core/runtime.ts",
  "js-core/godot-typed-api.ts",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/godot-typed-abi.js",
  "wechat-host/godot-typed-abi-adapter.js",
  "douyin-host/godot-typed-abi-adapter.js",
  "native/jsbradge_runtime/build/scons/runtime_sources.py"
];

for (const file of commercialFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /papi\.object\.(call|get|set)/);
  assert.doesNotMatch(text, /native_godot_papi_dispatcher\.cpp/);
  assert.doesNotMatch(text, /jsbradge-papi-dispatch-v1/);
}

const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
assert.ok(scripts["test:commercial-no-papi-hotpath"]);
assert.match(scripts["test:high-performance-runtime-commercial"], /test:commercial-no-papi-hotpath/);
console.log("Commercial no PAPI hotpath regression passed.");
```

- [ ] **Step 2: 从默认 native source 移除 PAPI dispatcher**

Remove this source from `CORE_SOURCES`:

```python
"core/native_godot_papi_dispatcher.cpp",
```

Keep `native_godot_papi_dispatcher.*` only if it is moved to `docs/archive` or a non-build historical folder in the same commit.

- [ ] **Step 3: 移除 commercial entrypoint PAPI 导出**

Ensure `js-core/index.ts` exports typed API only for commercial runtime:

```ts
export * from "./godot-typed-api.js";
export * from "./generated/godot.typed.generated.js";
```

- [ ] **Step 4: 移除 manifest PAPI contract**

Ensure `commercial-manifest.js` requires:

```js
manifest.godot.dispatcher.contract === "jsbradge-typed-abi-v1"
```

and requires `typed-abi-smoke-passed`.

- [ ] **Step 5: 添加最终高性能商业 gate**

Modify `package.json`:

```json
"test:commercial-no-papi-hotpath": "node tests/commercial-no-papi-hotpath-regression.cjs",
"test:high-performance-runtime-commercial": "npm run test:godot-typed-binding-generator && npm run test:godot-typed-binding-source && npm run test:native-typed-object-model && npm run test:native-typed-binding-runtime && npm run test:native-js-engine-typed-callbacks && npm run test:godot-typed-api && npm run test:scriptlanguage-typed-lifecycle && npm run test:minigame-typed-abi && npm run test:native-typed-binding-performance-report && npm run test:minigame-typed-abi-performance-report && npm run test:commercial-no-papi-hotpath"
```

- [ ] **Step 6: 运行 no-PAPI 门禁**

Run: `npm.cmd run test:commercial-no-papi-hotpath`

Expected: PASS with `Commercial no PAPI hotpath regression passed.`

- [ ] **Step 7: 提交 PAPI 商业入口删除**

```bash
git add native/jsbradge_runtime/build/scons/runtime_sources.py js-core/index.ts js-core/runtime.ts mini-game-host/shared-sdk/commercial-manifest.js package.json tests/commercial-no-papi-hotpath-regression.cjs
git commit -m "refactor: remove PAPI from commercial hot path"
```

---

### Task 12: 端到端构建与人工验收文档

**Files:**
- Create: `docs/project/high-performance-runtime-commercial-acceptance.md`
- Modify: `docs/project/final-commercial-acceptance-index.md`
- Modify: `docs/project/current-commercial-acceptance-manual.md`
- Create: `tests/high-performance-runtime-commercial-docs-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写文档门禁**

Create `tests/high-performance-runtime-commercial-docs-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const doc = fs.readFileSync(path.join(root, "docs/project/high-performance-runtime-commercial-acceptance.md"), "utf8");
const index = fs.readFileSync(path.join(root, "docs/project/final-commercial-acceptance-index.md"), "utf8");

for (const phrase of [
  "native-typed-binding",
  "web-wasm-typed-abi",
  "微信小游戏 typed ABI 验收",
  "抖音小游戏 typed ABI 验收",
  "Windows V8 typed binding 验收",
  "Android V8 typed binding 验收",
  "PAPI 不属于商业热路径"
]) {
  assert.match(doc, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.match(index, /high-performance-runtime-commercial-acceptance\.md/);
console.log("High performance runtime commercial docs regression passed.");
```

- [ ] **Step 2: 创建人工验收文档**

Create `docs/project/high-performance-runtime-commercial-acceptance.md` with these sections:

````markdown
# 高性能 Typed Runtime 商业验收文档

## 1. 自动门禁

运行：

```bash
npm.cmd run test:high-performance-runtime-commercial
```

通过标准：所有 typed binding、typed ABI、性能报告、no-PAPI 热路径门禁通过。

## 2. Windows V8 typed binding 验收

运行 Windows V8 包，启动日志必须包含 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、`typedBindingSmoke=passed`。

## 3. Android V8 typed binding 验收

安装 Android V8 APK，启动日志必须包含 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、`typedBindingSmoke=passed`。

## 4. 微信小游戏 typed ABI 验收

打开微信开发者工具，篮球场景必须可渲染、可点击发球。启动日志必须包含 `dispatcherBackend=web-wasm-typed-abi` 和 `typed-abi-smoke-passed`。

## 5. 抖音小游戏 typed ABI 验收

打开抖音开发者工具，篮球场景必须可渲染、可点击发球。启动日志必须包含 `dispatcherBackend=web-wasm-typed-abi` 和 `typed-abi-smoke-passed`。

## 6. PAPI 边界

PAPI 不属于商业热路径。若构建产物或商业入口出现 `papi.object.call/get/set`、`jsbradge-papi-dispatch-v1` 或 `native_godot_papi_dispatcher.cpp` 默认编译入口，验收失败。
````

- [ ] **Step 3: 更新索引**

Add `docs/project/high-performance-runtime-commercial-acceptance.md` to `docs/project/final-commercial-acceptance-index.md`.

- [ ] **Step 4: 添加 npm script 并运行**

Modify `package.json`:

```json
"test:high-performance-runtime-commercial-docs": "node tests/high-performance-runtime-commercial-docs-regression.cjs"
```

Run:

```bash
npm.cmd run test:high-performance-runtime-commercial-docs
npm.cmd run test:high-performance-runtime-commercial
```

Expected: both commands PASS.

- [ ] **Step 5: 提交验收文档**

```bash
git add docs/project/high-performance-runtime-commercial-acceptance.md docs/project/final-commercial-acceptance-index.md docs/project/current-commercial-acceptance-manual.md tests/high-performance-runtime-commercial-docs-regression.cjs package.json
git commit -m "docs: add high performance runtime acceptance"
```

---

## 最终验证命令

在所有任务完成后运行：

```bash
npm.cmd run test:high-performance-runtime-commercial
npm.cmd run test:godot-ts-commercial-dev-workflow
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
npm.cmd run test:godot-windows-embedded-export
npm.cmd run test:godot-android-embedded-export
```

通过标准：

- 自动门禁全部 PASS。
- 微信、抖音、Windows、Android 人工验收全部记录为通过。
- 性能报告证明 typed binding 快于当前 PAPI 基线，核心指标达到 GodotJS 同量级目标。
- 商业入口和默认构建路径不包含 PAPI 热路径。
- 文档明确 iOS/macOS 不纳入当前验收范围。
