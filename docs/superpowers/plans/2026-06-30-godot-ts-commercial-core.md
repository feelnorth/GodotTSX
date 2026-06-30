# Godot TS Commercial Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 JsBradge 从“篮球示例四端可跑”推进到“新 Godot 项目可直接用 TypeScript 创建、持有、调用和释放 Godot 对象”的商业核心框架。

**Architecture:** 主路径采用 GodotJS 的对象模型加 Puerts 的生成式绑定策略：TS facade 暴露 Godot class，JS wrapper 持有 native handle，原生侧通过 ClassDB/MethodBind/ptrcall 或 typed wrapper 调用 Godot API。小游戏平台复用同一份 generated API 和 TS bundle，只替换 host JSVM 与 Web/WASM typed ABI 后端，不写游戏业务。

**Tech Stack:** Godot 4.6 GDExtension C++、QuickJS-ng、V8、TypeScript 5.6、Node.js 工具链、Godot Web/WASM、微信小游戏、抖音小游戏、Superpowers 文档流程。

---

## 范围检查

本计划覆盖 `docs/superpowers/specs/2026-06-30-godot-ts-commercial-core-design.md` 的 A 到 F 阶段。虽然阶段较多，但它们不是独立产品线：状态重置、对象模型、生成绑定、样例迁移、小游戏同构和性能闭环必须顺序推进，否则会继续出现“示例可跑但框架不可用于新项目”的错判。

本计划的完成条件不是“篮球重新能跑”。完成条件是以下写法在编辑器、Windows、Android、微信、抖音各自目标后端里具备一致语义：

```ts
import { Node3D, RigidBody3D, Vector3, ResourceLoader, PackedScene } from "jsbradge/godot";

const parent = new Node3D();
parent.name = "RuntimeRoot";

const ball = new RigidBody3D();
ball.position = new Vector3(0, 1, 0);
ball.applyCentralImpulse(new Vector3(0, 8, -18));
parent.addChild(ball);

const scene = ResourceLoader.load("res://actors/enemy.tscn") as PackedScene;
const enemy = scene.instantiate() as Node3D;
parent.addChild(enemy);
ball.queueFree();
```

## 文件结构

### 新增文件

- `tests/godot-ts-commercial-core-status-regression.cjs`：反向门禁，禁止旧完成口径、商业路径 PAPI 主路径、平台 adapter 游戏硬编码。
- `tests/godot-ts-native-object-constructor-regression.cjs`：静态验证 TS `new Node3D()`、`new RigidBody3D()`、handle ownership、disposed error。
- `tests/godot-ts-generated-api-conformance-regression.cjs`：验证生成器输出 class constructor、method、property、signal、singleton、d.ts、coverage report。
- `tests/godot-ts-minigame-typed-object-model-regression.cjs`：验证微信/抖音 typed ABI 使用同一 manifest 和同一对象模型。
- `tests/godot-ts-basketball-generic-api-regression.cjs`：验证篮球样例只通过通用 Godot API 实现业务，不依赖 runtime 内建篮球服务。
- `tests/godot-ts-commercial-core-final-regression.cjs`：聚合核心门禁，不含设备人工验收。
- `tools/godot-ts-commercial-core/scan-status.cjs`：生成当前真实状态 JSON/Markdown，输出缺口而不是完成结论。
- `tools/godot-ts-commercial-core/validate-api-coverage.cjs`：对 exposure、生成产物、业务实际导入 API 做一致性校验。
- `tools/godot-ts-commercial-core/write-final-audit.cjs`：生成最终审计报告，只有证据齐全时允许进入人工验收。
- `js-core/godot-runtime-context.ts`：TS 侧 runtime bridge 上下文，支撑 `new Node3D()` 不显式传 bridge。
- `js-core/generated/godot.typed.generated.d.ts`：生成式声明文件，随 generator 输出。
- `mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json`：小游戏 typed object model manifest。
- `docs/project/godot-ts-commercial-core-current-status.md`：当前状态报告。
- `docs/project/godot-ts-commercial-core-final-audit.md`：最终审计报告。
- `docs/project/godot-ts-commercial-core-manual-acceptance.md`：人工验收文档。
- `sample-game/commercial-core-starter/jsbradge.project.json`：新项目最小商业结构样例。
- `sample-game/commercial-core-starter/src/main.ts`：不含篮球业务的新项目通用 API 样例。

### 修改文件

- `package.json`：新增生成、测试、审计、验收命令。
- `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`：从“少量 facade”升级为 constructor、d.ts、coverage、mini-game object model 的统一生成器。
- `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`：定义商业常用 Godot API 集合和过滤规则。
- `js-core/godot-typed-api.ts`：扩展 `NativeTypedBindingBridge`，新增 constructor/free/queueFree/signal callback 的统一接口。
- `js-core/generated/godot.typed.generated.ts`：由 generator 输出，构造函数不再要求业务传 bridge。
- `native/jsbradge_runtime/core/native_godot_object_store.h` 和 `.cpp`：加入 class id、generation、ownership、RefCounted、ObjectDB invalidation 规则。
- `native/jsbradge_runtime/core/jsbradge_typed_handles.h` 和 `.cpp`：统一 typed handle store 与 native object store 的生命周期。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` 和 `.cpp`：新增 construct/free/property/signal 入口。
- `native/jsbradge_runtime/generated/godot_typed_bindings.h` 和 `.cpp`：由 generator 输出 construct 和通用 API binding。
- `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`：注册 JS class constructor、internal handle、finalizer。
- `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`：注册 V8 class template、internal field、weak callback。
- `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`：保持接口一致，Apple 设备证据仍不纳入当前验收闭合。
- `native/jsbradge_runtime/godot/jsbradge_script_instance.cpp`：ScriptLanguage 实例使用同一 runtime context，不再注入样例专用对象。
- `mini-game-host/shared-sdk/godot-typed-abi.js`：新增 object construct/free/property/signal typed ABI。
- `wechat-host/godot-typed-abi-adapter.js`：接入 generated typed object model，禁止平台侧篮球 method id。
- `douyin-host/godot-typed-abi-adapter.js`：同微信 adapter，保持同一接口表。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs`：以 manifest 驱动 TS bundle 和 typed ABI，不按篮球 profile 写死业务。
- `tools/package-douyin-minigame/package-douyin-minigame.cjs`：同微信打包器。
- `sample-game/puerts-basketball/JSGameManager.ts`：改为只 import `jsbradge/godot` generated API。
- `sample-game/puerts-basketball/JSBallBehaviour.ts`：同上。
- `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`：保留 Godot 场景资产，不挂样例业务 C++ 服务。
- `godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn`：同本地场景，不能使用 Web 专用业务场景。
- `docs/project/final-commercial-goal.md`：重写为当前目标和阻断项，不再使用旧完成标志。
- `docs/project/current-architecture-commercial-audit-report.md`：更新为新规格下的真实缺口。
- `docs/project/final-puerts-godotjs-commercial-audit-report.md`：改为证据驱动报告，不允许无样本性能声明。

## Task 1: 状态重置和反向门禁

**Files:**
- Create: `tests/godot-ts-commercial-core-status-regression.cjs`
- Create: `tools/godot-ts-commercial-core/scan-status.cjs`
- Modify: `package.json`
- Modify: `docs/project/final-commercial-goal.md`
- Modify: `docs/project/current-architecture-commercial-audit-report.md`
- Modify: `docs/project/superpowers-open-plan-status.md`

- [x] **Step 1: 写反向门禁测试**

Create `tests/godot-ts-commercial-core-status-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const docsToScan = [
  "docs/project/final-commercial-goal.md",
  "docs/project/current-architecture-commercial-audit-report.md",
  "docs/project/superpowers-open-plan-status.md",
  "docs/project/final-puerts-godotjs-commercial-audit-report.md",
];

for (const doc of docsToScan) {
  const text = read(doc);
  assert.doesNotMatch(text, /finalFullPlatformCommercialClosed\s*=\s*true/);
  assert.doesNotMatch(text, /finalBlockers\s*=\s*\[\]/);
  assert.doesNotMatch(text, new RegExp(["当前范围", "商业级", "闭合"].join(".*")));
  assert.doesNotMatch(text, new RegExp(["完整最终", "商业级", "全平台", "闭合"].join(".*")));
}

const runtimeSourceFiles = [
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "native/jsbradge_runtime/godot/register_types.cpp",
  "native/jsbradge_runtime/build/scons/runtime_sources.py",
];

for (const file of runtimeSourceFiles) {
  const text = read(file);
  assert.doesNotMatch(text, /JsBradgeBasketballRuntimeService|basketball_runtime_service/);
}

const platformFiles = [
  "wechat-host/godot-typed-abi-adapter.js",
  "douyin-host/godot-typed-abi-adapter.js",
  "mini-game-host/shared-sdk/godot-typed-abi.js",
];

for (const file of platformFiles) {
  const text = read(file);
  assert.doesNotMatch(text, /basketball_manager|shoot_ball|record_score|record_prescore/);
}

console.log("Godot TS Commercial Core status reset regression passed.");
```

- [x] **Step 2: 运行测试确认当前状态暴露缺口**

Run:

```powershell
npm.cmd run test:godot-ts-commercial-core-status
```

Expected: FAIL，失败原因至少包含旧完成口径、runtime 篮球服务或平台 adapter 篮球硬编码中的一种。若当前已经被别的提交修掉，命令可以 PASS，但必须检查 `git diff` 确认不是测试没有覆盖。

- [x] **Step 3: 新增状态扫描工具**

Create `tools/godot-ts-commercial-core/scan-status.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const outDir = path.join(root, ".generated/godot-ts-commercial-core");
fs.mkdirSync(outDir, { recursive: true });

const checks = [
  {
    id: "no-old-final-claim",
    files: [
      "docs/project/final-commercial-goal.md",
      "docs/project/superpowers-open-plan-status.md",
      "docs/project/final-puerts-godotjs-commercial-audit-report.md",
    ],
    pattern: new RegExp([
      "finalFullPlatformCommercialClosed\\s*=\\s*true",
      "finalBlockers\\s*=\\s*\\[\\]",
      ["完整最终", "商业级", "全平台", "闭合"].join(".*"),
    ].join("|")),
  },
  {
    id: "no-native-gameplay-service",
    files: [
      "native/jsbradge_runtime/godot/register_types.cpp",
      "native/jsbradge_runtime/build/scons/runtime_sources.py",
    ],
    pattern: /JsBradgeBasketballRuntimeService|basketball_runtime_service/,
  },
  {
    id: "no-platform-gameplay-hardcode",
    files: [
      "wechat-host/godot-typed-abi-adapter.js",
      "douyin-host/godot-typed-abi-adapter.js",
      "mini-game-host/shared-sdk/godot-typed-abi.js",
    ],
    pattern: /basketball_manager|shoot_ball|record_score|record_prescore/,
  },
];

const results = checks.map((check) => {
  const hits = [];
  for (const file of check.files) {
    const absolute = path.join(root, file);
    const text = fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : "";
    if (check.pattern.test(text)) hits.push(file);
  }
  return { id: check.id, ok: hits.length === 0, hits };
});

const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  closed: results.every((item) => item.ok),
  results,
};

fs.writeFileSync(
  path.join(outDir, "current-status.json"),
  `${JSON.stringify(report, null, 2)}\n`,
  "utf8"
);

const markdown = [
  "# Godot TS Commercial Core 当前状态",
  "",
  `closed: ${report.closed}`,
  "",
  ...results.flatMap((item) => [
    `## ${item.id}`,
    "",
    `ok: ${item.ok}`,
    "",
    item.hits.length === 0 ? "- 无命中" : item.hits.map((hit) => `- ${hit}`).join("\n"),
    "",
  ]),
].join("\n");

fs.writeFileSync(path.join(root, "docs/project/godot-ts-commercial-core-current-status.md"), markdown, "utf8");
console.log(`Godot TS Commercial Core status closed=${report.closed}`);
```

- [x] **Step 4: 修改 `package.json` 脚本**

Add scripts:

```json
{
  "generate:godot-ts-commercial-core-status": "node tools/godot-ts-commercial-core/scan-status.cjs",
  "test:godot-ts-commercial-core-status": "npm run generate:godot-ts-commercial-core-status && node tests/godot-ts-commercial-core-status-regression.cjs"
}
```

- [x] **Step 5: 重写旧目标文档为真实状态**

Update `docs/project/final-commercial-goal.md` with this structure:

```markdown
# Godot TS Commercial Core 最终目标

当前目标不是篮球示例四端可跑，而是让新 Godot 项目可以用 TypeScript 直接创建、持有、调用和释放 Godot 对象。

## 当前状态

- 微信、抖音、Windows、Android 运行链路已有历史样例证据。
- 当前还不能把这些证据等同于新商业项目可用。
- 完成结论只允许来自 `docs/project/godot-ts-commercial-core-final-audit.md` 的证据表。

## 阻断项

- TS 还不能以无 bridge 参数的 `new Node3D()` 写法创建 Godot native object。
- 生成式 Godot API 覆盖还没有证明可支撑新项目。
- 小游戏平台 typed ABI 还没有证明与原生对象模型同构。
- 篮球样例仍需证明不依赖 native/gameplay 或平台 hardcode。
- GodotJS 同机性能对比只能在真实样本导入后声明结果。
```

- [x] **Step 6: 运行门禁**

Run:

```powershell
npm.cmd run test:godot-ts-commercial-core-status
```

Expected: PASS，输出包含：

```text
Godot TS Commercial Core status reset regression passed.
```

- [x] **Step 7: 提交**

```powershell
git add package.json tests/godot-ts-commercial-core-status-regression.cjs tools/godot-ts-commercial-core/scan-status.cjs docs/project/final-commercial-goal.md docs/project/current-architecture-commercial-audit-report.md docs/project/superpowers-open-plan-status.md docs/project/godot-ts-commercial-core-current-status.md
git commit -m "test: reset godot ts commercial core status"
```

## Task 2: TS Runtime Context 与 `new GodotClass()` API 形态

**Files:**
- Create: `js-core/godot-runtime-context.ts`
- Create: `tests/godot-ts-native-object-constructor-regression.cjs`
- Modify: `js-core/godot-typed-api.ts`
- Modify: `js-core/index.ts`
- Modify: `package.json`

- [x] **Step 1: 写 constructor API 静态测试**

Create `tests/godot-ts-native-object-constructor-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const context = read("js-core/godot-runtime-context.ts");
assert.match(context, /setGodotRuntimeBridge/);
assert.match(context, /getGodotRuntimeBridge/);
assert.match(context, /clearGodotRuntimeBridge/);

const api = read("js-core/godot-typed-api.ts");
assert.match(api, /constructObject\s*\(/);
assert.match(api, /freeObject\s*\(/);
assert.match(api, /queueFreeObject\s*\(/);
assert.match(api, /NativeTypedBindingBridge/);

const generated = read("js-core/generated/godot.typed.generated.ts");
assert.match(generated, /constructor\s*\(\s*objectHandle\?:/);
assert.doesNotMatch(generated, /constructor\s*\(\s*bridge:\s*NativeTypedBindingBridge/);
assert.match(generated, /getGodotRuntimeBridge\(\)\.constructObject/);
assert.match(generated, /export class Node3D/);
assert.match(generated, /export class RigidBody3D/);

const declaration = read("js-core/generated/godot.typed.generated.d.ts");
assert.match(declaration, /new\s*\(\s*\):\s*Node3D/);
assert.match(declaration, /new\s*\(\s*\):\s*RigidBody3D/);

console.log("Godot TS native object constructor regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-ts-native-object-constructor-regression.cjs
```

Expected: FAIL，失败点是 `js-core/godot-runtime-context.ts` 不存在或 generated constructor 仍要求显式 bridge。

- [x] **Step 3: 新增 runtime context**

Create `js-core/godot-runtime-context.ts`:

```ts
import type { NativeTypedBindingBridge } from "./godot-typed-api.js";

let activeBridge: NativeTypedBindingBridge | undefined;

export function setGodotRuntimeBridge(bridge: NativeTypedBindingBridge): void {
  activeBridge = bridge;
}

export function getGodotRuntimeBridge(): NativeTypedBindingBridge {
  if (!activeBridge) {
    throw new Error("jsbradge_runtime_bridge_not_initialized");
  }
  return activeBridge;
}

export function clearGodotRuntimeBridge(): void {
  activeBridge = undefined;
}
```

- [x] **Step 4: 扩展 typed bridge 接口**

Modify `js-core/godot-typed-api.ts`:

```ts
export interface NativeTypedBindingBridge {
  callTypedMethod(objectHandle: TypedObjectHandle, methodId: number, args: GodotVariant[]): GodotVariant;
  getTypedProperty(objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
  setTypedProperty(objectHandle: TypedObjectHandle, propertyId: number, value: GodotVariant): void;
  connectTypedSignal(objectHandle: TypedObjectHandle, signalId: number, callbackId: string): void;
  constructObject(classId: number, className: string): NativeTypedGodotObject;
  freeObject(objectHandle: TypedObjectHandle): void;
  queueFreeObject(objectHandle: TypedObjectHandle): void;
}
```

Keep existing methods and adapt names if the file already has equivalent signatures; the final interface must include the three object lifecycle methods above.

- [x] **Step 5: 导出 runtime context**

Modify `js-core/index.ts`:

```ts
export {
  setGodotRuntimeBridge,
  getGodotRuntimeBridge,
  clearGodotRuntimeBridge,
} from "./godot-runtime-context.js";
```

- [x] **Step 6: 修改 generator 输出的 TS constructor 形态**

In `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`, update `emitTsFacade` so generated files import runtime context:

```ts
import { getGodotRuntimeBridge } from "../godot-runtime-context.js";
```

Generated class constructor shape:

```ts
constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node3D) {
  const bridge = getGodotRuntimeBridge();
  const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
  super(bridge, classId, nativeObject);
}
```

For subclasses, keep parent initialization but do not require a bridge parameter from business code.

- [x] **Step 7: 生成产物和声明文件**

Modify generator outputs to include `js-core/generated/godot.typed.generated.d.ts`. The declaration for each class must include:

```ts
export declare class Node3D extends Node {
  constructor();
}
```

- [x] **Step 8: 增加脚本并运行**

Add script:

```json
{
  "test:godot-ts-native-object-constructor": "npm run generate:godot-typed-bindings && npm run build && node tests/godot-ts-native-object-constructor-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:godot-ts-native-object-constructor
```

Expected: PASS，输出包含：

```text
Godot TS native object constructor regression passed.
```

- [x] **Step 9: 提交**

```powershell
git add js-core package.json tools/generate-godot-typed-bindings tests/godot-ts-native-object-constructor-regression.cjs
git commit -m "feat: add godot ts constructor runtime context"
```

## Task 3: Native Object Store 生命周期和失效保护

**Files:**
- Create: `tests/godot-ts-native-object-lifetime-regression.cjs`
- Modify: `native/jsbradge_runtime/core/native_godot_object_store.h`
- Modify: `native/jsbradge_runtime/core/native_godot_object_store.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_handles.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_handles.cpp`
- Modify: `package.json`

- [x] **Step 1: 写生命周期门禁**

Create `tests/godot-ts-native-object-lifetime-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const header = read("native/jsbradge_runtime/core/native_godot_object_store.h");
const source = read("native/jsbradge_runtime/core/native_godot_object_store.cpp");
const handles = read("native/jsbradge_runtime/core/jsbradge_typed_handles.h") + "\n" +
  read("native/jsbradge_runtime/core/jsbradge_typed_handles.cpp");

assert.match(header, /enum class JsBradgeObjectOwnership/);
assert.match(header, /uint32_t generation/);
assert.match(header, /class_id/);
assert.match(header, /bind_new_object/);
assert.match(header, /mark_scene_tree_owned/);
assert.match(header, /release_object/);

assert.match(source, /ObjectDB::get_instance/);
assert.match(source, /JSBRADGE_OBJECT_DISPOSED|jsbradge_object_disposed/);
assert.match(source, /Object::cast_to<RefCounted>/);
assert.match(source, /queue_free|queueFree/);
assert.match(source, /memdelete/);

assert.match(handles, /generation/);
assert.match(handles, /JSB_OBJECT_DISPOSED/);
assert.match(handles, /resolve_object/);

console.log("Godot TS native object lifetime regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-ts-native-object-lifetime-regression.cjs
```

Expected: FAIL，当前 store 缺少 generation、ownership 枚举或 constructor 专用 API。

- [x] **Step 3: 扩展 store 数据结构**

Modify `native/jsbradge_runtime/core/native_godot_object_store.h`:

```cpp
enum class JsBradgeObjectOwnership {
  GODOT_OWNED,
  JS_OWNED,
  SCENE_TREE_OWNED,
  REF_COUNTED
};

struct NativeGodotObjectEntry {
  uint64_t handle = 0;
  uint32_t class_id = 0;
  uint32_t generation = 1;
  ObjectID object_id;
  JsBradgeObjectOwnership ownership = JsBradgeObjectOwnership::GODOT_OWNED;
  bool valid = false;
};
```

Expose these methods:

```cpp
NativeGodotObjectEntry bind_new_object(uint32_t class_id, Object *object);
NativeGodotObjectEntry bind_existing_object(uint32_t class_id, Object *object);
Object *resolve_object(uint64_t handle, uint32_t expected_class_id, uint32_t generation) const;
bool mark_scene_tree_owned(uint64_t handle);
bool release_object(uint64_t handle, bool queue_free);
Dictionary get_lifetime_report() const;
```

- [x] **Step 4: 实现失效保护**

Modify `native/jsbradge_runtime/core/native_godot_object_store.cpp` so `resolve_object` checks all conditions:

```cpp
Object *NativeGodotObjectStore::resolve_object(uint64_t handle, uint32_t expected_class_id, uint32_t generation) const {
  const NativeGodotObjectEntry *entry = entries.getptr(handle);
  if (entry == nullptr || !entry->valid || entry->generation != generation) {
    return nullptr;
  }
  if (expected_class_id != 0 && entry->class_id != expected_class_id) {
    return nullptr;
  }
  Object *object = ObjectDB::get_instance(static_cast<uint64_t>(entry->object_id));
  return object;
}
```

`release_object(handle, queue_free)` must:

- return false for missing handles;
- increment generation and set valid false;
- `queue_free()` Node when requested and object is Node;
- `memdelete()` JS-owned non-RefCounted object when not in scene tree;
- unreference RefCounted through Godot refcount path;
- never delete Godot-owned existing scene objects.

- [x] **Step 5: 统一 typed handle store**

Modify `native/jsbradge_runtime/core/jsbradge_typed_handles.h` so object handles carry generation:

```cpp
struct JsBradgeTypedObjectHandle {
  uint64_t handle = 0;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  Object *native_ptr = nullptr;
};
```

`resolve()` must return disposed error when the generation does not match.

- [x] **Step 6: 运行门禁**

Run:

```powershell
npm.cmd run test:native-typed-object-lifetime
node tests/godot-ts-native-object-lifetime-regression.cjs
```

Expected: both PASS.

- [x] **Step 7: 提交**

```powershell
git add native/jsbradge_runtime/core tests/godot-ts-native-object-lifetime-regression.cjs package.json
git commit -m "feat: harden godot native object lifetime"
```

## Task 4: 生成式 Godot API 绑定升级

**Files:**
- Create: `tests/godot-ts-generated-api-conformance-regression.cjs`
- Create: `tools/godot-ts-commercial-core/validate-api-coverage.cjs`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- Modify: `js-core/generated/godot.typed.generated.ts`
- Modify: `js-core/generated/godot.typed.generated.d.ts`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.h`
- Modify: `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`
- Modify: `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json`
- Modify: `package.json`

- [x] **Step 1: 写生成器 conformance 测试**

Create `tests/godot-ts-generated-api-conformance-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const exposure = json("tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json");
assert.equal(exposure.failClosed, true);
for (const cls of ["Object", "Node", "Node3D", "RigidBody3D", "Resource", "PackedScene", "ResourceLoader"]) {
  assert.ok(exposure.classIds[cls], `missing class id for ${cls}`);
  assert.ok(exposure.classes[cls], `missing exposure class ${cls}`);
}

const ts = read("js-core/generated/godot.typed.generated.ts");
for (const symbol of ["export class Node3D", "export class RigidBody3D", "export class PackedScene", "export class ResourceLoader"]) {
  assert.match(ts, new RegExp(symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.match(ts, /applyCentralImpulse/);
assert.match(ts, /instantiate/);
assert.match(ts, /static load/);
assert.match(ts, /get position\(\): Vector3/);
assert.match(ts, /set position\(value: Vector3\): void/);
assert.doesNotMatch(ts, /getPosition\(\): Vector3/);

const dts = read("js-core/generated/godot.typed.generated.d.ts");
assert.match(dts, /declare class Node3D/);
assert.match(dts, /position: Vector3/);
assert.match(dts, /linearVelocity: Vector3/);

const nativeHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
assert.match(nativeHeader, /jsb_typed_construct_Node3D/);
assert.match(nativeHeader, /jsb_typed_construct_RigidBody3D/);

const manifest = json("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
assert.equal(manifest.failClosed, true);
assert.ok(manifest.classes.Node3D.methods);
assert.ok(manifest.classes.RigidBody3D.methods.apply_central_impulse || manifest.classes.RigidBody3D.methods.applyCentralImpulse);

const report = json(".generated/godot-typed-bindings/godot-typed-binding-report.json");
assert.ok(report.generatedClasses >= 7);
assert.equal(report.failClosed, true);

console.log("Godot TS generated API conformance regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
npm.cmd run generate:godot-typed-bindings
node tests/godot-ts-generated-api-conformance-regression.cjs
```

Expected: FAIL，当前 generator 未输出完整 constructor/d.ts/object model manifest。

- [x] **Step 3: 扩展 exposure**

Modify `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json` to include:

```json
{
  "schemaVersion": 1,
  "failClosed": true,
  "classes": {
    "Object": { "methods": ["get_instance_id"], "properties": [], "signals": [] },
    "Node": { "methods": ["add_child", "remove_child", "get_node", "queue_free"], "properties": ["name"], "signals": ["tree_exited"] },
    "Node3D": { "methods": [], "properties": ["position", "rotation", "scale"], "signals": [] },
    "RigidBody3D": { "methods": ["apply_central_impulse"], "properties": ["mass", "freeze", "linear_velocity"], "signals": [] },
    "Resource": { "methods": [], "properties": ["resource_path"], "signals": [] },
    "PackedScene": { "methods": ["instantiate"], "properties": [], "signals": [] },
    "ResourceLoader": { "methods": ["load", "exists"], "properties": [], "signals": [] }
  },
  "singletons": ["ResourceLoader"]
}
```

Keep existing numeric ids stable. Add missing ids explicitly under `classIds`, `methodIds`, `propertyIds`, and `signalIds`.

- [x] **Step 4: 生成 constructor thunks**

Modify generator to emit native constructor functions:

```cpp
JsBradgeTypedCallResult jsb_typed_construct_Node3D(JsBradgeTypedHandleStore &store) {
  Node3D *object = memnew(Node3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_NODE3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}
```

Generate equivalent constructors for exposed constructible Godot classes. Do not generate constructors for singleton-only classes such as `ResourceLoader`.

- [x] **Step 5: 生成 TS singleton facade**

Before singleton generation, update property generation to emit native TypeScript property accessors. For `Node3D.position`, generated TS must be:

```ts
get position(): Vector3 {
  return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) as Vector3;
}

set position(value: Vector3): void {
  this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
}
```

Do not expose only `getPosition()` / `setPosition()` as the commercial authoring surface. Method wrappers still use camelCase, for example `applyCentralImpulse()`.

Generated `ResourceLoader` must support:

```ts
export class ResourceLoader extends TypedGodotObject {
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject) {
    super(getGodotRuntimeBridge(), GODOT_TYPED_CLASS_IDS.ResourceLoader, objectHandle);
  }

  static load(path: string): Resource {
    return getGodotRuntimeBridge().callSingletonTypedMethod(
      GODOT_TYPED_CLASS_IDS.ResourceLoader,
      GODOT_TYPED_METHOD_IDS["ResourceLoader.load"],
      [path],
    ) as Resource;
  }
}
```

If the current bridge uses a different singleton method name, adapt implementation and keep the public TS API above.

- [x] **Step 6: coverage 工具**

Create `tools/godot-ts-commercial-core/validate-api-coverage.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");

const exposure = JSON.parse(fs.readFileSync(path.join(root, "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json"), "utf8"));
const reportPath = path.join(root, ".generated/godot-typed-bindings/godot-typed-binding-report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

const requiredClasses = ["Object", "Node", "Node3D", "RigidBody3D", "Resource", "PackedScene", "ResourceLoader"];
const missing = requiredClasses.filter((name) => !exposure.classes[name]);

const result = {
  schemaVersion: 1,
  ok: missing.length === 0 && report.failClosed === true && report.generatedClasses >= requiredClasses.length,
  missing,
  generatedClasses: report.generatedClasses,
  generatedMethods: report.generatedMethods,
  generatedProperties: report.generatedProperties,
  generatedSignals: report.generatedSignals,
};

fs.writeFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-api-coverage.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
if (!result.ok) {
  console.error(JSON.stringify(result, null, 2));
  process.exit(1);
}
console.log("Godot TS generated API coverage passed.");
```

- [x] **Step 7: 运行门禁**

Add scripts:

```json
{
  "validate:godot-ts-generated-api-coverage": "node tools/godot-ts-commercial-core/validate-api-coverage.cjs",
  "test:godot-ts-generated-api-conformance": "npm run generate:godot-typed-bindings && npm run validate:godot-ts-generated-api-coverage && npm run build && node tests/godot-ts-generated-api-conformance-regression.cjs"
}
```

Run:

```powershell
npm.cmd run test:godot-ts-generated-api-conformance
```

Expected: PASS.

- [x] **Step 8: 提交**

```powershell
git add tools/generate-godot-typed-bindings tools/godot-ts-commercial-core js-core/generated native/jsbradge_runtime/generated mini-game-host/shared-sdk/generated tests/godot-ts-generated-api-conformance-regression.cjs package.json
git commit -m "feat: generate godot ts commercial api bindings"
```

## Task 5: 原生 JS 后端注册 JS Class 和 Finalizer

> 状态：completed（2026-06-30，源码门禁、后端门禁、生成绑定门禁、原生产物 freshness 门禁均已重新验证）

**Files:**
- Create: `tests/godot-ts-native-js-class-binding-regression.cjs`
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp`
- Modify: `package.json`

- [x] **Step 1: 写后端注册测试**

Create `tests/godot-ts-native-js-class-binding-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const quickjs = read("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
assert.match(quickjs, /JS_NewClassID/);
assert.match(quickjs, /JS_NewCFunction2/);
assert.match(quickjs, /JS_SetOpaque/);
assert.match(quickjs, /finalizer/);
assert.match(quickjs, /constructObject|construct_object/);

const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
assert.match(v8, /FunctionTemplate/);
assert.match(v8, /SetInternalFieldCount/);
assert.match(v8, /SetWeak/);
assert.match(v8, /constructObject|construct_object/);

const jsc = read("native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
assert.match(jsc, /JSClassDefinition/);
assert.match(jsc, /finalize/);
assert.match(jsc, /constructObject|construct_object/);

const registry = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h") + "\n" +
  read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
assert.match(registry, /register_constructor/);
assert.match(registry, /call_constructor/);

console.log("Godot TS native JS class binding regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-ts-native-js-class-binding-regression.cjs
```

Expected: FAIL，当前后端主要注册 typed call，不完整注册 Godot class constructor。

- [x] **Step 3: 扩展 binding registry**

Add constructor registration:

```cpp
using JsBradgeTypedConstructor = JsBradgeTypedCallResult (*)(JsBradgeTypedHandleStore &store);

void register_constructor(uint32_t class_id, JsBradgeTypedConstructor constructor);
JsBradgeTypedCallResult call_constructor(uint32_t class_id, JsBradgeTypedHandleStore &store) const;
```

`call_constructor` missing class id must return `JSB_METHOD_NOT_BOUND` with structured message.

- [x] **Step 4: QuickJS 注册 class**

In `quickjs_typed_bindings.cpp`, create one JS class per generated Godot class:

```cpp
static JSValue jsb_quickjs_construct_godot_object(JSContext *ctx, JSValueConst new_target, int argc, JSValueConst *argv) {
  (void)new_target;
  (void)argc;
  (void)argv;
  JsBradgeQuickJsRuntime *runtime = get_runtime(ctx);
  const uint32_t class_id = get_constructor_class_id(ctx);
  JsBradgeTypedCallResult result = runtime->typed_registry.call_constructor(class_id, runtime->typed_handles);
  return make_js_object_wrapper(ctx, result.value.typed.object_handle, class_id);
}
```

The wrapper must store handle and generation in opaque data. Finalizer must call `release_object` only for JS-owned objects.

- [x] **Step 5: V8 注册 class**

In `v8_typed_bindings.cpp`, create `FunctionTemplate` per class:

```cpp
v8::Local<v8::FunctionTemplate> tpl = v8::FunctionTemplate::New(isolate, ConstructGodotObject, class_id_value);
tpl->InstanceTemplate()->SetInternalFieldCount(2);
```

Internal field 0 stores native handle, field 1 stores generation/class id packed record. Weak callback must release only JS-owned objects.

- [x] **Step 6: JSC 接口保持一致**

In `javascriptcore_typed_bindings.cpp`, implement the same public registration shape with `JSClassDefinition`. If Apple target is not built in current environment, static tests still verify source contract and final report must mark Apple evidence as out of current scope.

- [x] **Step 7: 运行原生后端测试**

Run:

```powershell
npm.cmd run test:godot-ts-native-js-class-binding
npm.cmd run test:native-quickjs-runtime
npm.cmd run test:native-v8-runtime
npm.cmd run test:native-javascriptcore-runtime
```

Expected: source tests PASS. Runtime tests must PASS for installed dependencies; JSC target evidence remains scoped out for Windows-only environment.

- [x] **Step 8: 提交**

```powershell
git add native/jsbradge_runtime/backends native/jsbradge_runtime/core tests/godot-ts-native-js-class-binding-regression.cjs package.json
git commit -m "feat: bind godot classes in native js backends"
```

## Task 6: 小游戏平台同构 typed object model

> 状态：completed（2026-06-30，object model manifest、shared SDK、微信/抖音 adapter、微信/抖音包门禁均已重新验证）

**Files:**
- Create: `tests/godot-ts-minigame-typed-object-model-regression.cjs`
- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`
- Modify: `mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json`
- Modify: `wechat-host/godot-typed-abi-adapter.js`
- Modify: `douyin-host/godot-typed-abi-adapter.js`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `package.json`

- [x] **Step 1: 写小游戏同构测试**

Create `tests/godot-ts-minigame-typed-object-model-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));

const objectModel = json("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json");
assert.equal(objectModel.schemaVersion, 1);
assert.equal(objectModel.failClosed, true);
assert.ok(objectModel.classes.Node3D.constructible);
assert.ok(objectModel.classes.RigidBody3D.constructible);
assert.equal(objectModel.singletons.ResourceLoader.constructible, false);

const sharedAbi = read("mini-game-host/shared-sdk/godot-typed-abi.js");
for (const token of ["constructObject", "freeObject", "queueFreeObject", "callTypedMethod", "getTypedProperty", "setTypedProperty"]) {
  assert.match(sharedAbi, new RegExp(token));
}

for (const file of ["wechat-host/godot-typed-abi-adapter.js", "douyin-host/godot-typed-abi-adapter.js"]) {
  const text = read(file);
  assert.match(text, /godot-typed-object-model\.manifest\.json|typedObjectModel/);
  assert.doesNotMatch(text, /basketball_manager|shoot_ball|record_score|record_prescore/);
}

console.log("Godot TS minigame typed object model regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-ts-minigame-typed-object-model-regression.cjs
```

Expected: FAIL，当前缺少 object model manifest 或 adapter 仍有业务硬编码。

- [x] **Step 3: 生成小游戏 object model manifest**

Extend generator to output:

```json
{
  "schemaVersion": 1,
  "failClosed": true,
  "classes": {
    "Node3D": {
      "classId": 3,
      "constructible": true,
      "ownership": "js-owned-until-scene-tree",
      "methods": {},
      "properties": {}
    }
  },
  "singletons": {
    "ResourceLoader": {
      "classId": 7,
      "constructible": false
    }
  }
}
```

- [x] **Step 4: 实现 shared typed ABI 对象入口**

In `mini-game-host/shared-sdk/godot-typed-abi.js`, export:

```js
function constructObject(classId, className) {
  return dispatchTypedAbi("constructObject", { classId, className });
}

function freeObject(objectHandle) {
  return dispatchTypedAbi("freeObject", { objectHandle });
}

function queueFreeObject(objectHandle) {
  return dispatchTypedAbi("queueFreeObject", { objectHandle });
}

module.exports = {
  constructObject,
  freeObject,
  queueFreeObject,
  callTypedMethod,
  getTypedProperty,
  setTypedProperty,
  connectTypedSignal,
};
```

The `dispatchTypedAbi` implementation must use generated ids and wasm exported functions. It must not special-case game names.

- [x] **Step 5: 微信和抖音 adapter 接入同一 object model**

Both adapters load the generated manifest and expose the same bridge surface to TS:

```js
const typedObjectModel = require("./mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json");

function createTypedBindingBridge(runtime) {
  return {
    constructObject: (classId, className) => runtime.typedAbi.constructObject(classId, className, typedObjectModel),
    freeObject: (objectHandle) => runtime.typedAbi.freeObject(objectHandle),
    queueFreeObject: (objectHandle) => runtime.typedAbi.queueFreeObject(objectHandle),
    callTypedMethod: runtime.typedAbi.callTypedMethod,
    getTypedProperty: runtime.typedAbi.getTypedProperty,
    setTypedProperty: runtime.typedAbi.setTypedProperty,
    connectTypedSignal: runtime.typedAbi.connectTypedSignal,
  };
}
```

- [x] **Step 6: 打包器复制 generated manifest**

Both package tools must copy:

```text
mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json
mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json
```

into generated WeChat/Douyin package.

- [x] **Step 7: 运行门禁**

Add script:

```json
{
  "test:godot-ts-minigame-typed-object-model": "npm run generate:godot-typed-bindings && node tests/godot-ts-minigame-typed-object-model-regression.cjs && npm run test:wechat-minigame-package && npm run test:douyin-minigame-package"
}
```

Run:

```powershell
npm.cmd run test:godot-ts-minigame-typed-object-model
```

Expected: PASS.

- [x] **Step 8: 提交**

```powershell
git add mini-game-host wechat-host douyin-host tools/package-wechat-minigame tools/package-douyin-minigame tests/godot-ts-minigame-typed-object-model-regression.cjs package.json
git commit -m "feat: unify minigame typed object model"
```

## Task 7: 篮球样例迁移到通用 Godot API

> 状态：in_progress（下一步执行；具体步骤未完成前不打勾）

**Files:**
- Create: `tests/godot-ts-basketball-generic-api-regression.cjs`
- Modify: `sample-game/puerts-basketball/JSGameManager.ts`
- Modify: `sample-game/puerts-basketball/JSBallBehaviour.ts`
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn`
- Modify: `native/jsbradge_runtime/godot/register_types.cpp`
- Modify: `native/jsbradge_runtime/build/scons/runtime_sources.py`
- Modify: `package.json`

- [x] **Step 1: 写样例业务边界测试**

Create `tests/godot-ts-basketball-generic-api-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const gameManager = read("sample-game/puerts-basketball/JSGameManager.ts");
assert.match(gameManager, /from ["']jsbradge\/godot["']/);
for (const token of ["new RigidBody3D", "new Node3D", "Vector3", "applyCentralImpulse", "addChild"]) {
  assert.match(gameManager, new RegExp(token));
}
assert.doesNotMatch(gameManager, /shoot_ball|basketball_manager|papi\.|callPapi|invokePapi/);

const ballBehaviour = read("sample-game/puerts-basketball/JSBallBehaviour.ts");
assert.match(ballBehaviour, /from ["']jsbradge\/godot["']/);
assert.doesNotMatch(ballBehaviour, /record_score|record_prescore|papi\.|callPapi|invokePapi/);

const registerTypes = read("native/jsbradge_runtime/godot/register_types.cpp");
const runtimeSources = read("native/jsbradge_runtime/build/scons/runtime_sources.py");
assert.doesNotMatch(registerTypes + runtimeSources, /JsBradgeBasketballRuntimeService|basketball_runtime_service/);

for (const scene of [
  "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn",
  "godot-js-bridge-demo/scenes/basketball/basketball_demo_web.tscn",
]) {
  const text = read(scene);
  assert.doesNotMatch(text, /JsBradgeBasketballRuntimeService/);
  assert.match(text, /BasketballGameManager\.ts|jsbradge_script/);
}

console.log("Godot TS basketball generic API regression passed.");
```

- [x] **Step 2: 运行测试确认失败**

Run:

```powershell
node tests/godot-ts-basketball-generic-api-regression.cjs
```

Expected: FAIL，当前篮球样例仍会命中 PAPI、runtime service 或平台对象名。

- [x] **Step 3: 改 TS 业务为 generated API**

Modify `sample-game/puerts-basketball/JSGameManager.ts` to use only generated API:

```ts
import { Node3D, RigidBody3D, Vector3, ResourceLoader, PackedScene } from "jsbradge/godot";

export class JSGameManager {
  private root?: Node3D;
  private currentBall?: RigidBody3D;

  start(root: Node3D): void {
    this.root = root;
    this.spawnBall();
  }

  spawnBall(): RigidBody3D {
    const ball = new RigidBody3D();
    ball.name = "Basketball";
    ball.position = new Vector3(0, 1.2, 4.2);
    ball.mass = 0.62;
    ball.freeze = true;
    this.root?.addChild(ball);
    this.currentBall = ball;
    return ball;
  }

  shoot(power: number): void {
    if (!this.currentBall) this.spawnBall();
    const ball = this.currentBall;
    if (!ball) return;
    ball.freeze = false;
    ball.applyCentralImpulse(new Vector3(0, 7.5 * power, -18.0 * power));
    this.currentBall = undefined;
  }
}
```

Preserve the existing Puerts basketball gameplay math if the file already has verified constants; move those constants into TS, not C++ or adapter.

- [x] **Step 4: 改球行为为 signal/area 通用 API**

`JSBallBehaviour.ts` must consume generated signal/callback or Godot object API. It must not call `record_score` through runtime shortcuts.

- [x] **Step 5: 移除 native 篮球服务注册**

Remove references to:

```text
JsBradgeBasketballRuntimeService
gameplay/jsbradge_basketball_runtime_service.cpp
gameplay/jsbradge_basketball_runtime_service.h
```

from `register_types.cpp`, `runtime_sources.py`, and any scene file.

- [x] **Step 6: 运行本地和四端包门禁**

Run:

```powershell
npm.cmd run test:godot-ts-basketball-generic-api
npm.cmd run test:godot-basketball
npm.cmd run test:godot-basketball-parity
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

Expected: PASS. If Godot visual parity changes, stop and compare scene/camera data from source files before editing values.

- [x] **Step 7: 提交**

```powershell
git add sample-game/puerts-basketball godot-js-bridge-demo/scenes/basketball native/jsbradge_runtime tests/godot-ts-basketball-generic-api-regression.cjs package.json
git commit -m "refactor: move basketball sample to generic godot ts api"
```

## Task 8: 新项目开发体验和编辑器链路

**Files:**
- Create: `sample-game/commercial-core-starter/jsbradge.project.json`
- Create: `sample-game/commercial-core-starter/src/main.ts`
- Create: `tests/godot-ts-commercial-core-starter-regression.cjs`
- Modify: `tools/create-jsbradge-script/create-jsbradge-script.cjs`
- Modify: `tools/godot-native-js-resources/build-godot-native-js-resources.cjs`
- Modify: `godot-js-bridge-demo/addons/jsbradge_editor/plugin.gd`
- Modify: `docs/project/commercial-ts-authoring-guide.md`
- Modify: `package.json`

- [ ] **Step 1: 写 starter 测试**

Create `tests/godot-ts-commercial-core-starter-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));

const manifest = json("sample-game/commercial-core-starter/jsbradge.project.json");
assert.equal(manifest.targets.windows.runtime, "v8");
assert.equal(manifest.targets.android.runtime, "v8");
assert.equal(manifest.targets.wechat.runtime, "host-jsvm");
assert.equal(manifest.targets.douyin.runtime, "host-jsvm");

const main = read("sample-game/commercial-core-starter/src/main.ts");
assert.match(main, /new Node3D\(\)/);
assert.match(main, /new RigidBody3D\(\)/);
assert.match(main, /ResourceLoader\.load/);
assert.doesNotMatch(main, /basketball|papi|BridgeRuntime/);

const guide = read("docs/project/commercial-ts-authoring-guide.md");
assert.match(guide, /new Node3D\(\)/);
assert.match(guide, /微信|抖音|Windows|Android/);
assert.doesNotMatch(guide, /默认使用 PAPI 主路径/);

console.log("Godot TS commercial core starter regression passed.");
```

- [ ] **Step 2: 创建 starter manifest**

Create `sample-game/commercial-core-starter/jsbradge.project.json`:

```json
{
  "name": "commercial-core-starter",
  "mainScene": "res://scenes/Main.tscn",
  "tsEntry": "src/main.ts",
  "godotApiExposure": "../../tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json",
  "targets": {
    "editor": { "runtime": "quickjs" },
    "windows": { "runtime": "v8" },
    "android": { "runtime": "v8" },
    "wechat": { "runtime": "host-jsvm" },
    "douyin": { "runtime": "host-jsvm" }
  }
}
```

- [ ] **Step 3: 创建 starter TS**

Create `sample-game/commercial-core-starter/src/main.ts`:

```ts
import { Node3D, RigidBody3D, Vector3, ResourceLoader, PackedScene } from "jsbradge/godot";

export function start(root: Node3D): void {
  const runtimeRoot = new Node3D();
  runtimeRoot.name = "RuntimeRoot";
  root.addChild(runtimeRoot);

  const body = new RigidBody3D();
  body.name = "SpawnedBody";
  body.position = new Vector3(0, 1, 0);
  body.mass = 1;
  runtimeRoot.addChild(body);
  body.applyCentralImpulse(new Vector3(0, 4, -8));

  const packed = ResourceLoader.load("res://actors/enemy.tscn") as PackedScene;
  if (packed) {
    runtimeRoot.addChild(packed.instantiate() as Node3D);
  }
}
```

- [ ] **Step 4: 编辑器创建脚本工具输出 generated API 模板**

`tools/create-jsbradge-script/create-jsbradge-script.cjs` template must import:

```ts
import { Node3D } from "jsbradge/godot";
```

It must not generate PAPI sample calls.

- [ ] **Step 5: 更新文档**

`docs/project/commercial-ts-authoring-guide.md` must include:

```markdown
## 新项目最小流程

1. 创建 Godot 场景。
2. 在节点上挂载 `.ts` 脚本。
3. 在 TS 中从 `jsbradge/godot` 导入 Godot class。
4. 使用 `new Node3D()`、`ResourceLoader.load()`、signal 和 property API 编写业务。
5. 用同一份 TS bundle 构建 Windows、Android、微信、抖音。
```

- [ ] **Step 6: 运行门禁**

Add script:

```json
{
  "test:godot-ts-commercial-core-starter": "npm run build && node tests/godot-ts-commercial-core-starter-regression.cjs && npm run test:godot-editor-commercial-authoring-flow"
}
```

Run:

```powershell
npm.cmd run test:godot-ts-commercial-core-starter
```

Expected: PASS.

- [ ] **Step 7: 提交**

```powershell
git add sample-game/commercial-core-starter tools/create-jsbradge-script tools/godot-native-js-resources godot-js-bridge-demo/addons/jsbradge_editor docs/project/commercial-ts-authoring-guide.md tests/godot-ts-commercial-core-starter-regression.cjs package.json
git commit -m "feat: add commercial core starter authoring flow"
```

## Task 9: 性能闭环与 GodotJS 对比口径

**Files:**
- Create: `tests/godot-ts-commercial-core-performance-regression.cjs`
- Modify: `tools/godotjs-direct-benchmark/jsbradge-runner.cjs`
- Modify: `tools/godotjs-direct-benchmark/godotjs-runner.cjs`
- Modify: `tools/godotjs-direct-benchmark/report-writer.cjs`
- Modify: `docs/project/high-performance-benchmark-runbook.md`
- Modify: `docs/project/final-puerts-godotjs-commercial-audit-report.md`
- Modify: `package.json`

- [ ] **Step 1: 写性能口径测试**

Create `tests/godot-ts-commercial-core-performance-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const reportWriter = read("tools/godotjs-direct-benchmark/report-writer.cjs");
assert.match(reportWriter, /object_create_free/);
assert.match(reportWriter, /method_call/);
assert.match(reportWriter, /property_get_set/);
assert.match(reportWriter, /vector3_write/);
assert.match(reportWriter, /signal_callback/);
assert.match(reportWriter, /finalGodotJsPerformanceClaimAllowed/);
assert.match(reportWriter, /requiresRealSamples/);

const runbook = read("docs/project/high-performance-benchmark-runbook.md");
assert.match(runbook, /GodotJS/);
assert.match(runbook, /同机/);
assert.match(runbook, /真实样本/);
assert.doesNotMatch(runbook, /fixture.*超过 GodotJS/);

const audit = read("docs/project/final-puerts-godotjs-commercial-audit-report.md");
assert.match(audit, /性能声明必须来自真实同机样本/);
assert.doesNotMatch(audit, /已经超过 GodotJS/);

console.log("Godot TS commercial core performance regression passed.");
```

- [ ] **Step 2: 对齐 benchmark case 语义**

Both runners must produce cases:

```json
{
  "cases": {
    "object_create_free": { "iterations": 10000, "durationMs": 0 },
    "method_call": { "iterations": 100000, "durationMs": 0 },
    "property_get_set": { "iterations": 100000, "durationMs": 0 },
    "vector3_write": { "iterations": 100000, "durationMs": 0 },
    "signal_callback": { "iterations": 10000, "durationMs": 0 }
  }
}
```

The JsBradge runner must use generated `new Node3D()` and generated property/method calls, not direct fixture shortcuts.

- [ ] **Step 3: report writer 禁止无真实样本声明**

`tools/godotjs-direct-benchmark/report-writer.cjs` must output:

```json
{
  "requiresRealSamples": true,
  "finalGodotJsPerformanceClaimAllowed": false,
  "reason": "missing-real-samples"
}
```

when either JsBradge or GodotJS real sample is absent.

- [ ] **Step 4: 运行性能门禁**

Run:

```powershell
npm.cmd run test:godotjs-direct-benchmark
node tests/godot-ts-commercial-core-performance-regression.cjs
```

Expected: PASS. If real GodotJS sample is not imported, report must reject external performance claim.

- [ ] **Step 5: 提交**

```powershell
git add tools/godotjs-direct-benchmark docs/project/high-performance-benchmark-runbook.md docs/project/final-puerts-godotjs-commercial-audit-report.md tests/godot-ts-commercial-core-performance-regression.cjs package.json
git commit -m "test: align godotjs commercial core benchmarks"
```

## Task 10: 四端构建门禁和最终审计报告

**Files:**
- Create: `tests/godot-ts-commercial-core-final-regression.cjs`
- Create: `tools/godot-ts-commercial-core/write-final-audit.cjs`
- Create: `docs/project/godot-ts-commercial-core-manual-acceptance.md`
- Modify: `docs/project/godot-ts-commercial-core-final-audit.md`
- Modify: `package.json`

- [ ] **Step 1: 写最终聚合测试**

Create `tests/godot-ts-commercial-core-final-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));

const status = json(".generated/godot-ts-commercial-core/current-status.json");
assert.equal(status.closed, true);

const audit = read("docs/project/godot-ts-commercial-core-final-audit.md");
for (const token of [
  "TS new Godot class",
  "Native Object Store",
  "Generated Godot API",
  "Mini-game typed object model",
  "Basketball sample through generic API",
  "GodotJS performance evidence",
]) {
  assert.match(audit, new RegExp(token));
}
assert.doesNotMatch(audit, /finalFullPlatformCommercialClosed\s*=\s*true/);
assert.doesNotMatch(audit, /finalBlockers\s*=\s*\[\]/);

const manual = read("docs/project/godot-ts-commercial-core-manual-acceptance.md");
for (const target of ["编辑器", "Windows", "Android", "微信", "抖音"]) {
  assert.match(manual, new RegExp(target));
}

console.log("Godot TS commercial core final regression passed.");
```

- [ ] **Step 2: 写最终审计生成器**

Create `tools/godot-ts-commercial-core/write-final-audit.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const status = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-ts-commercial-core/current-status.json"), "utf8"));
const coverage = JSON.parse(fs.readFileSync(path.join(root, ".generated/godot-typed-bindings/godot-typed-api-coverage.json"), "utf8"));

const lines = [
  "# Godot TS Commercial Core 最终审计报告",
  "",
  "本报告只记录证据状态，不使用旧完成标志。",
  "",
  "## TS new Godot class",
  "",
  "- 证据命令：`npm run test:godot-ts-native-object-constructor`",
  "",
  "## Native Object Store",
  "",
  "- 证据命令：`npm run test:godot-ts-native-object-lifetime`",
  "",
  "## Generated Godot API",
  "",
  `- generatedClasses: ${coverage.generatedClasses}`,
  `- generatedMethods: ${coverage.generatedMethods}`,
  `- generatedProperties: ${coverage.generatedProperties}`,
  "",
  "## Mini-game typed object model",
  "",
  "- 证据命令：`npm run test:godot-ts-minigame-typed-object-model`",
  "",
  "## Basketball sample through generic API",
  "",
  "- 证据命令：`npm run test:godot-ts-basketball-generic-api`",
  "",
  "## GodotJS performance evidence",
  "",
  "- 证据命令：`npm run test:godotjs-direct-benchmark`",
  "- 没有真实同机样本时，不允许外部性能声明。",
  "",
  "## 当前状态门禁",
  "",
  `- statusClosed: ${status.closed}`,
  "",
];

fs.writeFileSync(path.join(root, "docs/project/godot-ts-commercial-core-final-audit.md"), `${lines.join("\n")}\n`, "utf8");
console.log("Godot TS Commercial Core final audit written.");
```

- [ ] **Step 3: 写人工验收文档**

Create `docs/project/godot-ts-commercial-core-manual-acceptance.md`:

```markdown
# Godot TS Commercial Core 人工验收指南

## 1. 自动门禁

```powershell
npm.cmd run test:godot-ts-commercial-core-final
```

## 2. 编辑器

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 打开商业 starter 或篮球样例场景。
3. 确认 `.ts` 脚本能挂载到节点。
4. 运行场景，确认控制台没有 `jsbradge_runtime_bridge_not_initialized`。

## 3. Windows

```powershell
npm.cmd run test:godot-windows-embedded-export
```

打开生成的 Windows 包，确认 TS 创建的对象可见并可交互。

## 4. Android

```powershell
npm.cmd run test:godot-android-embedded-export
```

安装 APK，确认 V8 后端启动日志、TS 对象创建和输入交互正常。

## 5. 微信

```powershell
npm.cmd run test:wechat-minigame-package
```

用微信开发者工具打开 `godot-js-bridge-demo/build/wechatgame`，确认无红错、点击可触发 TS 业务、包内存在 generated typed object model。

## 6. 抖音

```powershell
npm.cmd run test:douyin-minigame-package
```

用抖音开发工具打开 `godot-js-bridge-demo/build/douyingame`，确认无红错、点击可触发 TS 业务、包内存在 generated typed object model。

## 7. 性能报告

```powershell
npm.cmd run test:godotjs-direct-benchmark
```

只有报告显示真实同机样本齐全，才可以评价 JsBradge 与 GodotJS 的性能关系。
```

- [ ] **Step 4: 增加聚合脚本**

Add scripts:

```json
{
  "generate:godot-ts-commercial-core-final-audit": "node tools/godot-ts-commercial-core/write-final-audit.cjs",
  "test:godot-ts-commercial-core-final": "npm run test:godot-ts-commercial-core-status && npm run test:godot-ts-native-object-constructor && npm run test:godot-ts-native-object-lifetime && npm run test:godot-ts-generated-api-conformance && npm run test:godot-ts-native-js-class-binding && npm run test:godot-ts-minigame-typed-object-model && npm run test:godot-ts-basketball-generic-api && npm run test:godot-ts-commercial-core-starter && npm run test:godotjs-direct-benchmark && npm run generate:godot-ts-commercial-core-final-audit && node tests/godot-ts-commercial-core-final-regression.cjs"
}
```

- [ ] **Step 5: 运行聚合门禁**

Run:

```powershell
npm.cmd run test:godot-ts-commercial-core-final
```

Expected: PASS. This only proves automatic gates. 人工四端验收仍按 `docs/project/godot-ts-commercial-core-manual-acceptance.md` 执行。

- [ ] **Step 6: 提交**

```powershell
git add tools/godot-ts-commercial-core docs/project/godot-ts-commercial-core-final-audit.md docs/project/godot-ts-commercial-core-manual-acceptance.md tests/godot-ts-commercial-core-final-regression.cjs package.json
git commit -m "test: add godot ts commercial core final gates"
```

## 执行顺序

1. Task 1：状态重置和反向门禁。
2. Task 2：TS Runtime Context 与 `new GodotClass()` API 形态。
3. Task 3：Native Object Store 生命周期和失效保护。
4. Task 4：生成式 Godot API 绑定升级。
5. Task 5：原生 JS 后端注册 JS Class 和 Finalizer。
6. Task 6：小游戏平台同构 typed object model。
7. Task 7：篮球样例迁移到通用 Godot API。
8. Task 8：新项目开发体验和编辑器链路。
9. Task 9：性能闭环与 GodotJS 对比口径。
10. Task 10：四端构建门禁和最终审计报告。

## 自检清单

- 规格 A：状态重置和反向门禁由 Task 1 覆盖。
- 规格 B：Godot native object model 由 Task 2、Task 3、Task 5 覆盖。
- 规格 C：生成式 Godot API 绑定由 Task 4 覆盖。
- 规格 D：样例业务迁移由 Task 7 覆盖。
- 规格 E：小游戏平台同构 API 由 Task 6 覆盖。
- 规格 F：性能闭环由 Task 9 覆盖。
- 最终自动门禁和人工验收边界由 Task 10 覆盖。

## 计划完成后的执行方式

Plan complete and saved to `docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md`. Two execution options:

1. **Subagent-Driven (recommended)** - 每个任务使用新 subagent 执行，主线程在任务之间审阅差异和门禁。
2. **Inline Execution** - 当前会话使用 `superpowers:executing-plans` 按任务顺序执行，适合需要持续保留上下文的 native/runtime 改造。

本项目当前问题集中在架构一致性和历史污染收敛，推荐使用 Inline Execution，避免多个 subagent 同时改同一批 native/runtime 文件。
