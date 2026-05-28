# Godot 商业级产品化实施计划

> **给执行代理：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 按任务逐项执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 按用户指定的原选项 `1 → 4 → 2 → 3` 顺序，把当前 Puerts-like Godot 商业核心 API MVP 推进为可长期开发、诊断、构建和微信发布验收的商业级产品化方案。

**架构：** 先升级 Godot API 生成器，使新增类、继承、wrapper、coverage 能由配置驱动；再收敛 TS 开发体验，让业务样例通过统一 `GodotBehaviour` / context / registry 开发；随后建立商业诊断报告，最后强化微信商业发布 manifest、远程资源、profile 和验收报告。所有阶段必须保留同一 PAPI 语义，不在微信侧写游戏业务逻辑，不引入 canvas fallback 或 Basketball 特判作为通过条件。

**技术栈：** TypeScript、Node.js、Godot 4 GDScript、Godot extension API dump、微信小游戏适配、Superpowers 中文 spec/plan、现有 npm 回归测试。

---

## 文件结构

- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
  - 负责 exposure schema、继承解析、generated wrapper、metadata、coverage 和错误输出。
- 修改：`tools/generate-godot-api/commercial-api.exposure.json`
  - 商业 exposure 配置，新增继承包含、排除、singleton 和命名策略。
- 修改：`api-fixtures/godot-extension-api.sample.json`
  - 补充继承链、3D 节点、资源子类、方法、属性、信号、枚举 fixture。
- 修改：`tests/godot-api-generator-regression.mjs`
  - 生成器行为回归，覆盖 exposure、继承、wrapper、coverage、错误。
- 修改：`tests/godot-api-binding-regression.mjs`
  - generated wrapper 与 PAPI 调用一致性回归。
- 修改：`tests/export-interface-regression.mjs`
- 修改：`tests/export-interface-types.ts`
  - 锁定新增导出和类型使用。
- 修改：`js-core/generated/godot.generated.ts`
- 修改：`js-core/generated/godot.generated.coverage.json`
- 修改：`dist/js-core/generated/godot.generated.js`
- 修改：`dist/js-core/generated/godot.generated.d.ts`
  - 生成器产物和 dist 同步。
- 修改：`js-core/behaviour-runtime.ts`
  - 统一 TS behaviour runtime、context、registry、生命周期和错误入口。
- 修改：`js-core/index.ts`
  - 导出开发体验和诊断 API。
- 修改：`sample-game/ui-scene-resource/Base/godot.ts`
- 修改：`sample-game/ui-scene-resource/Base/base.ts`
- 修改：`sample-game/ui-scene-resource/entry.ts`
- 修改：`sample-game/ui-scene-resource/JSUiSceneManager.ts`
  - 第二商业样例改为使用统一 behaviour/context。
- 修改：`sample-game/puerts-basketball/Base/godot.ts`
- 修改：`sample-game/puerts-basketball/Base/base.ts`
- 修改：`sample-game/puerts-basketball/entry.ts`
- 修改：`sample-game/puerts-basketball/JSGameManager.ts`
- 修改：`sample-game/puerts-basketball/JSBallBehaviour.ts`
  - Basketball 样例逐步收敛到统一 runtime，但不改玩法表现。
- 新建：`tests/godot-behaviour-runtime-regression.mjs`
  - 统一 TS 开发体验回归。
- 修改：`tests/ui-scene-resource-local-regression.mjs`
- 修改：`tests/basketball-local-ts-first-regression.mjs`
- 修改：`tests/puerts-basketball-port-regression.mjs`
  - 样例边界和 TS-first 回归。
- 新建：`js-core/diagnostics.ts`
  - 统一 runtime log、PAPI trace、诊断报告结构。
- 新建：`tests/commercial-diagnostics-regression.mjs`
  - 商业诊断回归。
- 修改：`js-core/godot-api.ts`
  - 接入可选 PAPI trace 和错误诊断，不改变核心 PAPI 语义。
- 修改：`wechat-host/wechat-godot-adapter.js`
- 修改：`tools/package-wechat-minigame/package-wechat-minigame.cjs`
- 修改：`tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs`
- 新建：`tools/wechat-commercial-release/report-commercial-release.cjs`
- 新建：`tests/wechat-commercial-release-regression.cjs`
  - 微信商业发布 manifest、远程资源、profile、报告回归。
- 修改：`tests/validate-wechat-minigame-package.cjs`
- 修改：`tests/validate-wechat-remote-assets.cjs`
- 修改：`package.json`
  - 增加阶段验收脚本。
- 修改：`docs/project/puerts-basketball-godot-migration.md`
- 修改：`docs/superpowers/specs/2026-05-28-godot-commercial-productization-design.md`
  - 记录实施状态和最终验收命令。

## Task 1：生成器 exposure schema 与继承解析

**文件：**
- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
- 修改：`tools/generate-godot-api/commercial-api.exposure.json`
- 修改：`api-fixtures/godot-extension-api.sample.json`
- 修改：`tests/godot-api-generator-regression.mjs`

- [ ] **Step 1：写生成器 schema 红灯**

在 `tests/godot-api-generator-regression.mjs` 增加断言：

```js
assert.match(generatorSource, /includeInherits/);
assert.match(generatorSource, /excludeClasses/);
assert.match(generatorSource, /includeSingletons/);
assert.match(generatorSource, /GeneratedGodotInheritanceRegistry/);
assert.match(generated, /GeneratedGodotInheritanceRegistry/);
assert.equal(GeneratedGodotClassRegistry.Node3D.kind, "node");
assert.equal(GeneratedGodotClassRegistry.RigidBody3D.inherits, "PhysicsBody3D");
assert.equal(GeneratedGodotClassRegistry.CompressedTexture2D.kind, "resource");
assert.ok(GeneratedGodotClassRegistry.Button.signals.includes("pressed"));
```

并在 import 中加入 `GeneratedGodotInheritanceRegistry`。如果当前生成物没有这些导出，测试应红灯。

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run test:generator
```

期望：FAIL，错误包含 `includeInherits` 或 `GeneratedGodotInheritanceRegistry` 缺失。

- [ ] **Step 3：扩展 exposure 配置**

把 `tools/generate-godot-api/commercial-api.exposure.json` 改成：

```json
{
  "classes": [
    "Object",
    "Node",
    "SceneTree",
    "Resource",
    "PackedScene",
    "Control",
    "Label",
    "Button",
    "TextureRect",
    "Node3D",
    "Camera3D",
    "MeshInstance3D",
    "PhysicsBody3D",
    "RigidBody3D",
    "Area3D",
    "Texture2D",
    "CompressedTexture2D",
    "Material",
    "StandardMaterial3D",
    "Engine",
    "ProjectSettings",
    "Input",
    "Time"
  ],
  "includeInherits": true,
  "includeSignals": true,
  "includeEnums": true,
  "includeProperties": true,
  "includeMethods": true,
  "includeSingletons": ["Engine", "ProjectSettings", "Input", "Time"],
  "excludeClasses": [],
  "naming": {
    "classSuffix": "Api"
  }
}
```

- [ ] **Step 4：扩展 fixture**

在 `api-fixtures/godot-extension-api.sample.json` 增加最小类：

```json
{
  "name": "Node3D",
  "inherits": "Node",
  "methods": [{ "name": "look_at", "return_value": { "type": "void" }, "arguments": [{ "name": "target", "type": "Vector3" }] }],
  "properties": [{ "name": "position", "type": "Vector3" }],
  "signals": [],
  "enums": []
}
```

并补充 `Camera3D`、`MeshInstance3D`、`PhysicsBody3D`、`RigidBody3D`、`Area3D`、`CompressedTexture2D`、`StandardMaterial3D` 的最小继承链。每个新增类至少有 `name`、`inherits`、`methods`、`properties`、`signals`、`enums` 字段。

- [ ] **Step 5：实现 exposure schema 和继承 registry**

在 `generate-godot-api.cjs` 中：

```js
function readExposureConfig(explicitPath) {
  const exposurePath = explicitPath || path.join(__dirname, "commercial-api.exposure.json");
  if (!fs.existsSync(exposurePath)) return null;
  const config = JSON.parse(fs.readFileSync(exposurePath, "utf8"));
  return {
    classes: Array.isArray(config.classes) ? config.classes.map(String) : null,
    includeInherits: config.includeInherits !== false,
    includeSignals: config.includeSignals !== false,
    includeEnums: config.includeEnums !== false,
    includeProperties: config.includeProperties !== false,
    includeMethods: config.includeMethods !== false,
    includeSingletons: Array.isArray(config.includeSingletons) ? config.includeSingletons.map(String) : null,
    excludeClasses: new Set(Array.isArray(config.excludeClasses) ? config.excludeClasses.map(String) : []),
    naming: {
      classSuffix: String(config.naming?.classSuffix ?? "Api"),
    },
  };
}
```

过滤 class 时使用：

```js
function isClassExposed(cls) {
  if (exposure?.excludeClasses?.has(cls.name)) return false;
  if (!exposureClasses) return true;
  return exposureClasses.has(cls.name);
}
```

新增 inheritance metadata 输出：

```ts
export const GeneratedGodotInheritanceRegistry = {
  RigidBody3D: ["RigidBody3D", "PhysicsBody3D", "Node3D", "Node", "Object"]
} as const;
```

并让 `GeneratedGodotClassRegistry.<Class>.kind` 使用 `classKindFor(cls)`。

- [ ] **Step 6：绿灯并提交**

运行：

```powershell
npm run generate:godot-api
npm run test:generator
npm run test:exports
git diff --check
```

期望：全部 PASS。

提交：

```powershell
git add tools/generate-godot-api/commercial-api.exposure.json tools/generate-godot-api/generate-godot-api.cjs api-fixtures/godot-extension-api.sample.json tests/godot-api-generator-regression.mjs js-core/generated/godot.generated.ts js-core/generated/godot.generated.coverage.json dist/js-core/generated/godot.generated.js dist/js-core/generated/godot.generated.d.ts tests/export-interface-regression.mjs tests/export-interface-types.ts
git commit -m "feat: expand godot api exposure inheritance"
```

## Task 2：生成 property/method/signal typed wrapper

**文件：**
- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
- 修改：`tests/godot-api-binding-regression.mjs`
- 修改：`tests/godot-api-generator-regression.mjs`
- 修改：`js-core/generated/godot.generated.ts`
- 修改：`dist/js-core/generated/godot.generated.js`
- 修改：`dist/js-core/generated/godot.generated.d.ts`

- [ ] **Step 1：写 wrapper 行为红灯**

在 `tests/godot-api-binding-regression.mjs` 增加：

```js
import { Node3DApi, RigidBody3DApi, CompressedTexture2DApi } from "../dist/js-core/index.js";

const node3d = new Node3DApi(createGodotApiClient(new GodotBridgeHost(transport)), "node3d", "Node3D");
await node3d.setPosition(Vector3(1, 2, 3));
await node3d.callLookAt(Vector3(0, 1, 0));
assert.equal(transport.calls.at(-2).params.property, "position");
assert.equal(transport.calls.at(-1).params.method, "look_at");

const body = new RigidBody3DApi(createGodotApiClient(new GodotBridgeHost(transport)), "body", "RigidBody3D");
await body.callLookAt(Vector3(0, 0, 0));
assert.equal(body.className, "RigidBody3D");

const texture = new CompressedTexture2DApi(createGodotApiClient(new GodotBridgeHost(transport)), "texture", "CompressedTexture2D");
assert.equal(texture.className, "CompressedTexture2D");
```

按现有测试结构复用已有 `transport` 和 `createGodotApiClient`。如果 `Vector3` 已存在，复用现有导出。

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run test:godot-api
```

期望：FAIL，缺少 `Node3DApi` 或 `setPosition`。

- [ ] **Step 3：实现 wrapper 生成规则**

在生成器中确认或新增以下输出规则：

```ts
export class Node3DApi extends NodeApi {
  setPosition(value: GodotVector3): Promise<void> {
    return this.set("position", value);
  }

  callLookAt(target: GodotVector3): Promise<void> {
    return this.call("look_at", [target]);
  }
}
```

方法生成规则：

- property setter：`set${PascalName}(value: Type): Promise<void>`。
- property getter：`get${PascalName}(): Promise<Type>`。
- method caller：`call${PascalName}(...args): Promise<ReturnType>`。
- signal connector：`on${PascalName}(callback: GodotSignalCallback): Promise<SignalConnection>`。

保留 `BASE_RESERVED_METHODS` 过滤，避免覆盖 `handle`、`className`、`set`、`get`、`call`、`release`、`isValid`。

- [ ] **Step 4：生成并验证导出**

运行：

```powershell
npm run generate:godot-api
npm run build
npm run test:godot-api
npm run test:generator
npm run test:exports
git diff --check
```

期望：全部 PASS。

提交：

```powershell
git add tools/generate-godot-api/generate-godot-api.cjs tests/godot-api-binding-regression.mjs tests/godot-api-generator-regression.mjs js-core/generated/godot.generated.ts js-core/generated/godot.generated.coverage.json dist/js-core/generated/godot.generated.js dist/js-core/generated/godot.generated.d.ts tests/export-interface-regression.mjs tests/export-interface-types.ts
git commit -m "feat: generate typed godot api wrappers"
```

## Task 3：生成器结构化错误和 coverage 报告

**文件：**
- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
- 修改：`tests/godot-api-generator-regression.mjs`
- 新建：`tests/godot-api-generator-errors-regression.mjs`
- 修改：`package.json`

- [ ] **Step 1：写错误回归**

新建 `tests/godot-api-generator-errors-regression.mjs`：

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const fixture = path.join(root, ".generated-checks", "bad-extension-api.json");
const output = path.join(root, ".generated-checks", "bad.generated.ts");
const exposure = path.join(root, ".generated-checks", "bad.exposure.json");

fs.mkdirSync(path.dirname(fixture), { recursive: true });
fs.writeFileSync(fixture, JSON.stringify({ classes: [{ name: "Bad Node", methods: "wrong" }] }), "utf8");
fs.writeFileSync(exposure, JSON.stringify({ classes: ["Bad Node"] }), "utf8");

const result = spawnSync(process.execPath, [
  path.join(root, "tools/generate-godot-api/generate-godot-api.cjs"),
  fixture,
  output,
  exposure,
], { encoding: "utf8" });

assert.notEqual(result.status, 0);
assert.match(result.stderr, /godot_api_generator_error/);
assert.match(result.stderr, /Bad Node/);
assert.match(result.stderr, /methods/);

console.log("Godot API generator error regression passed.");
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
node tests/godot-api-generator-errors-regression.mjs
```

期望：FAIL，当前错误不是结构化 `godot_api_generator_error`。

- [ ] **Step 3：实现结构化错误**

在 `generate-godot-api.cjs` 增加：

```js
class GeneratorError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "GeneratorError";
    this.details = details;
  }
}

function failGenerator(message, details) {
  const error = {
    errorCode: "godot_api_generator_error",
    message,
    details,
  };
  console.error(JSON.stringify(error, null, 2));
  process.exit(1);
}
```

在读取 class/method/property/signal 前验证数组字段：

```js
function ensureArray(value, field, className) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new GeneratorError(`Invalid ${field}`, { className, field });
  }
  return value;
}
```

顶层包裹生成流程：

```js
try {
  main();
} catch (error) {
  if (error instanceof GeneratorError) {
    failGenerator(error.message, error.details);
  }
  throw error;
}
```

- [ ] **Step 4：增强 coverage**

确保 `js-core/generated/godot.generated.coverage.json` 包含：

```json
{
  "generatedBy": "generate-godot-api",
  "exposedClassCount": 0,
  "sourceClassCount": 0,
  "nodeClassCount": 0,
  "resourceClassCount": 0,
  "signalCount": 0,
  "methodCount": 0,
  "propertyCount": 0
}
```

实际值由生成器填充，不写死为 0。

- [ ] **Step 5：接入脚本并提交**

`package.json` 增加：

```json
"test:generator-errors": "node tests/godot-api-generator-errors-regression.mjs"
```

并把 `test:generator` 改为：

```json
"test:generator": "npm run generate:godot-api && npm run build && node tests/godot-api-generator-regression.mjs && npm run test:generator-errors"
```

运行：

```powershell
npm run test:generator
git diff --check
```

期望：PASS。

提交：

```powershell
git add tools/generate-godot-api/generate-godot-api.cjs tests/godot-api-generator-errors-regression.mjs tests/godot-api-generator-regression.mjs package.json js-core/generated/godot.generated.coverage.json
git commit -m "test: cover godot api generator errors"
```

## Task 4：统一 TS Behaviour runtime 和 context

**文件：**
- 修改：`js-core/behaviour-runtime.ts`
- 修改：`js-core/index.ts`
- 新建：`tests/godot-behaviour-runtime-regression.mjs`
- 修改：`tests/export-interface-regression.mjs`
- 修改：`tests/export-interface-types.ts`
- 修改：`package.json`

- [ ] **Step 1：写 runtime 红灯**

新建 `tests/godot-behaviour-runtime-regression.mjs`：

```js
import assert from "node:assert/strict";
import {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  createGodotBehaviourContext,
} from "../dist/js-core/index.js";

const events = [];
const calls = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    return null;
  },
};

class CommercialPanel extends GodotBehaviour {
  async Awake() {
    this.context.recordEvent("panel-awake", { handle: this.node.handle });
  }
  async Start() {
    await this.node.call("show", []);
    this.context.recordEvent("panel-started");
  }
  async OnDestroy() {
    this.context.recordEvent("panel-destroyed");
  }
}

const registry = new GodotBehaviourRegistry()
  .register("CommercialPanel", CommercialPanel);
const context = createGodotBehaviourContext(bridge, {
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});
const host = new GodotJsBehaviourHost(registry.factories, bridge, context);

await host.dispatchEvent({ type: "godot.behaviour.start", payload: { className: "CommercialPanel", handle: "panel", object: { __godotType: "ObjectRef", handle: "panel", className: "Control" } } });
await host.dispatchEvent({ type: "godot.behaviour.destroy", payload: { handle: "panel" } });

assert.ok(events.some(event => event.type === "panel-awake"));
assert.ok(events.some(event => event.type === "panel-started"));
assert.ok(events.some(event => event.type === "panel-destroyed"));
assert.ok(calls.some(call => call.op === "papi.object.call" && call.params.method === "show"));

console.log("Godot behaviour runtime regression passed.");
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run build
node tests/godot-behaviour-runtime-regression.mjs
```

期望：FAIL，缺少 `GodotBehaviour` 或 `GodotBehaviourRegistry`。

- [ ] **Step 3：实现统一 runtime**

在 `js-core/behaviour-runtime.ts` 增加：

```ts
export interface GodotBehaviourContextOptions {
  readonly input?: GodotBehaviourInputState;
  readonly now?: () => number;
  readonly setTimeout?: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}

export function createGodotBehaviourContext(
  bridge: GodotBridge,
  options: GodotBehaviourContextOptions = {},
): GodotBehaviourContext {
  return {
    bridge,
    input: options.input ?? { mouseDown: false, mouseUp: false, touchCount: 0 },
    now: options.now ?? (() => Date.now()),
    setTimeout: options.setTimeout ?? ((callback, ms) => setTimeout(callback, ms)),
    recordEvent: options.recordEvent,
  };
}

export class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> {
  protected readonly node: TNode;
  protected readonly context: GodotBehaviourContext;

  constructor(node: TNode, context: GodotBehaviourContext) {
    this.node = node;
    this.context = context;
  }

  Awake?(): void | Promise<void>;
  Start?(): void | Promise<void>;
  Update?(delta?: number): void | Promise<void>;
  OnDestroy?(): void | Promise<void>;
  OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
}

export class GodotBehaviourRegistry {
  private readonly registry: GodotJsBehaviourFactoryMap = {};

  register(name: string, BehaviourClass: new (node: GodotObjectRef, context: GodotBehaviourContext) => GodotJsBehaviourInstance): this {
    this.registry[name] = (node, context) => new BehaviourClass(node, context);
    return this;
  }

  get factories(): GodotJsBehaviourFactoryMap {
    return { ...this.registry };
  }
}
```

增强 `GodotJsBehaviourHost.startBehaviour()`：如果 instance 有 `Awake`，先执行 `Awake()` 再执行 `Start()`。

新增 destroy 事件：

```ts
if (event.type === "godot.behaviour.destroy") {
  return this.destroyBehaviour(event);
}
```

`destroyBehaviour()` 执行 `OnDestroy` 后从 instances 删除。

- [ ] **Step 4：导出和类型测试**

`tests/export-interface-regression.mjs` 增加：

```js
for (const name of ["GodotBehaviour", "GodotBehaviourRegistry", "createGodotBehaviourContext"]) {
  assert.equal(typeof sdk[name], "function", `Missing behaviour export: ${name}`);
}
```

`tests/export-interface-types.ts` 增加：

```ts
import { GodotBehaviour, GodotBehaviourRegistry, createGodotBehaviourContext } from "../dist/js-core/index.js";

class TypedBehaviour extends GodotBehaviour {}
const behaviourRegistry = new GodotBehaviourRegistry().register("TypedBehaviour", TypedBehaviour);
const behaviourContext = createGodotBehaviourContext(bridge);
expectType<Record<string, unknown>>(behaviourRegistry.factories);
```

按现有 `expectType` helper 调整。

- [ ] **Step 5：接入脚本并提交**

`package.json` 增加：

```json
"test:godot-behaviour-runtime": "npm run build && node tests/godot-behaviour-runtime-regression.mjs"
```

运行：

```powershell
npm run test:godot-behaviour-runtime
npm run test:exports
npm run test:js-core
git diff --check
```

期望：PASS。

提交：

```powershell
git add js-core/behaviour-runtime.ts js-core/index.ts tests/godot-behaviour-runtime-regression.mjs tests/export-interface-regression.mjs tests/export-interface-types.ts package.json dist/js-core/behaviour-runtime.js dist/js-core/behaviour-runtime.d.ts dist/js-core/index.js dist/js-core/index.d.ts
git commit -m "feat: add commercial godot behaviour runtime"
```

## Task 5：样例收敛到统一 TS runtime

**文件：**
- 修改：`sample-game/ui-scene-resource/Base/godot.ts`
- 修改：`sample-game/ui-scene-resource/Base/base.ts`
- 修改：`sample-game/ui-scene-resource/entry.ts`
- 修改：`sample-game/ui-scene-resource/JSUiSceneManager.ts`
- 修改：`sample-game/puerts-basketball/Base/godot.ts`
- 修改：`sample-game/puerts-basketball/Base/base.ts`
- 修改：`sample-game/puerts-basketball/entry.ts`
- 修改：`sample-game/puerts-basketball/JSGameManager.ts`
- 修改：`sample-game/puerts-basketball/JSBallBehaviour.ts`
- 修改：`tests/ui-scene-resource-local-regression.mjs`
- 修改：`tests/basketball-local-ts-first-regression.mjs`
- 修改：`tests/puerts-basketball-port-regression.mjs`

- [ ] **Step 1：写样例边界红灯**

在 `tests/ui-scene-resource-local-regression.mjs` 增加源码断言：

```js
const entrySource = fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/entry.ts"), "utf8");
const managerSource = fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/JSUiSceneManager.ts"), "utf8");
assert.match(entrySource, /GodotBehaviourRegistry|registerBehaviour/);
assert.match(managerSource, /extends\s+GodotBehaviour/);
assert.doesNotMatch(managerSource, /\bbridge\s*\.\s*call\s*\(\s*["']papi\.object\.(?:set|get|call)["']/);
```

在 `tests/puerts-basketball-port-regression.mjs` 增加：

```js
assert.match(fs.readFileSync(path.join(root, "sample-game/puerts-basketball/entry.ts"), "utf8"), /GodotBehaviourRegistry|registerBehaviour/);
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run test:ui-scene-resource-local
npm run test:puerts-basketball-port
```

期望：至少一个 FAIL，提示未使用 `GodotBehaviourRegistry`。

- [ ] **Step 3：收敛 UI 样例**

在 `sample-game/ui-scene-resource/Base/godot.ts` 从统一 runtime 复制或对齐最小 API，导出：

```ts
export {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  createGodotBehaviourContext,
  GodotObjectRef,
};
```

如果 sample build 不允许跨 rootDir import，则把 `js-core/behaviour-runtime.ts` 的最小 runtime 同步到 sample Base，并保持命名一致。

`JSUiSceneManager.ts` 改为：

```ts
import { GodotBehaviour } from "./Base/godot";

export class JSUiSceneManager extends GodotBehaviour {
  async Start(): Promise<void> {
    const button = await this.context.godot.node.get("res://ui/start_button", "start_button");
    await button.call("set_text", ["Start"]);
    await this.context.godot.signal.connect(button, "pressed", "ui_start_pressed");
    const panel = await this.context.godot.resource.loadPackedScene("res://ui/status_panel.tscn", "status_panel_scene");
    await this.context.godot.scene.instantiate(panel, "status_panel");
    await this.context.godot.sceneTree.get("scene_tree");
    this.context.recordEvent?.("ui-scene-resource-started", { button: button.toVariant() });
  }
}
```

按 sample Base 实际 facade 名称适配，保留真实 resource path 断言。

`entry.ts` 使用 registry：

```ts
const registry = new GodotBehaviourRegistry()
  .register("JSUiSceneManager", JSUiSceneManager);

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBehaviourContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(registry.factories, bridge, context);
}
```

- [ ] **Step 4：收敛 Basketball 样例**

只改注册和基类，不改玩法参数：

```ts
const registry = new GodotBehaviourRegistry()
  .register("JSBallBehaviour", JSBallBehaviour)
  .register("JSGameManager", JSGameManager);
```

`JSGameManager` 和 `JSBallBehaviour` 继续使用 `_mb.call`、`currentBall.set`、`GodotObjectRef` facade，不直接写 `context.bridge.call("papi.object.*")`。

- [ ] **Step 5：绿灯并提交**

运行：

```powershell
npm run test:ui-scene-resource-local
npm run test:basketball-local-ts-first
npm run test:puerts-basketball-port
npm run test:godot-editor-ts-host
git diff --check
```

期望：全部 PASS。

提交：

```powershell
git add sample-game/ui-scene-resource sample-game/puerts-basketball tests/ui-scene-resource-local-regression.mjs tests/basketball-local-ts-first-regression.mjs tests/puerts-basketball-port-regression.mjs
git commit -m "feat: align samples with commercial behaviour runtime"
```

## Task 6：商业诊断核心 API

**文件：**
- 新建：`js-core/diagnostics.ts`
- 修改：`js-core/index.ts`
- 修改：`js-core/godot-api.ts`
- 新建：`tests/commercial-diagnostics-regression.mjs`
- 修改：`tests/export-interface-regression.mjs`
- 修改：`tests/export-interface-types.ts`
- 修改：`package.json`

- [ ] **Step 1：写诊断红灯**

新建 `tests/commercial-diagnostics-regression.mjs`：

```js
import assert from "node:assert/strict";
import {
  CommercialDiagnostics,
  createCommercialDiagnostics,
  GodotApiError,
  GodotBridgeHost,
  createGodotApiClient,
} from "../dist/js-core/index.js";

const diagnostics = createCommercialDiagnostics({ sessionId: "session_test" });
diagnostics.log("info", "test", "runtime-started", { ok: true });
diagnostics.tracePapi({ op: "papi.node.get", target: "/root/Main", durationMs: 3, ok: true });
diagnostics.captureError(new GodotApiError("missing", "papi.object.call", "req", "method_not_found", { target: "node" }), { phase: "papi" });

const report = diagnostics.createReport("commercial-diagnostics-test");
assert.equal(report.sessionId, "session_test");
assert.ok(report.logs.some(item => item.event === "runtime-started"));
assert.ok(report.papiTraces.some(item => item.op === "papi.node.get"));
assert.ok(report.errors.some(item => item.errorCode === "method_not_found"));
assert.match(diagnostics.toMarkdown(report), /commercial-diagnostics-test/);
assert.match(diagnostics.toMarkdown(report), /method_not_found/);

console.log("Commercial diagnostics regression passed.");
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run build
node tests/commercial-diagnostics-regression.mjs
```

期望：FAIL，缺少 `createCommercialDiagnostics`。

- [ ] **Step 3：实现 diagnostics.ts**

新增 `js-core/diagnostics.ts`：

```ts
export type DiagnosticLevel = "debug" | "info" | "warn" | "error" | "fatal";

export interface RuntimeLogEntry {
  readonly level: DiagnosticLevel;
  readonly source: string;
  readonly event: string;
  readonly message?: string;
  readonly details?: unknown;
  readonly timestamp: string;
  readonly sessionId: string;
}

export interface PapiTraceEntry {
  readonly op: string;
  readonly target?: string;
  readonly method?: string;
  readonly property?: string;
  readonly durationMs: number;
  readonly ok: boolean;
  readonly errorCode?: string;
  readonly timestamp: string;
}

export class CommercialDiagnostics {
  readonly logs: RuntimeLogEntry[] = [];
  readonly papiTraces: PapiTraceEntry[] = [];
  readonly errors: Array<Record<string, unknown>> = [];

  constructor(readonly sessionId = `session_${Date.now()}`) {}

  log(level: DiagnosticLevel, source: string, event: string, details?: unknown, message?: string): void {
    this.logs.push({ level, source, event, details, message, timestamp: new Date().toISOString(), sessionId: this.sessionId });
  }

  tracePapi(entry: Omit<PapiTraceEntry, "timestamp">): void {
    this.papiTraces.push({ ...entry, timestamp: new Date().toISOString() });
  }

  captureError(error: unknown, context: Record<string, unknown> = {}): void {
    this.errors.push({
      ...context,
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : String(error),
      errorCode: (error as { errorCode?: unknown })?.errorCode,
      details: (error as { details?: unknown })?.details,
      timestamp: new Date().toISOString(),
    });
  }

  createReport(name: string) {
    return { name, sessionId: this.sessionId, logs: this.logs, papiTraces: this.papiTraces, errors: this.errors };
  }

  toMarkdown(report = this.createReport("commercial-diagnostics")): string {
    return [
      `# ${report.name}`,
      ``,
      `sessionId: ${report.sessionId}`,
      ``,
      `## 错误`,
      ...report.errors.map(error => `- ${String(error.errorCode ?? error.name)}: ${String(error.message)}`),
      ``,
      `## PAPI Trace`,
      ...report.papiTraces.map(trace => `- ${trace.ok ? "OK" : "FAIL"} ${trace.op} ${trace.durationMs}ms`),
    ].join("\\n");
  }
}

export function createCommercialDiagnostics(options: { readonly sessionId?: string } = {}): CommercialDiagnostics {
  return new CommercialDiagnostics(options.sessionId);
}
```

- [ ] **Step 4：接入 GodotApiClient 可选 trace**

在 `js-core/godot-api.ts` 为 `GodotApiClient` 增加可选 diagnostics 参数：

```ts
export interface GodotApiClientOptions {
  readonly diagnostics?: CommercialDiagnostics;
}
```

`callApi()` 记录 duration、op、target、method、property、ok、errorCode。诊断失败不能影响原 API：

```ts
try {
  this.options.diagnostics?.tracePapi({ op, target: String(params.target ?? params.path ?? ""), durationMs, ok: result.ok, errorCode: result.errorCode });
} catch {}
```

- [ ] **Step 5：导出、脚本、提交**

`js-core/index.ts` 导出 `diagnostics.ts`。

`package.json` 增加：

```json
"test:commercial-diagnostics": "npm run build && node tests/commercial-diagnostics-regression.mjs"
```

运行：

```powershell
npm run test:commercial-diagnostics
npm run test:godot-commercial-api
npm run test:exports
git diff --check
```

期望：PASS。

提交：

```powershell
git add js-core/diagnostics.ts js-core/godot-api.ts js-core/index.ts tests/commercial-diagnostics-regression.mjs tests/export-interface-regression.mjs tests/export-interface-types.ts package.json dist/js-core
git commit -m "feat: add commercial diagnostics core"
```

## Task 7：诊断报告文件和微信 adapter 日志

**文件：**
- 修改：`wechat-host/wechat-godot-adapter.js`
- 修改：`tools/package-wechat-minigame/package-wechat-minigame.cjs`
- 新建：`tools/commercial-diagnostics/write-diagnostics-report.cjs`
- 修改：`tests/commercial-diagnostics-regression.mjs`
- 修改：`tests/wechat-runtime-report-regression.cjs`
- 修改：`package.json`

- [ ] **Step 1：写报告文件红灯**

在 `tests/commercial-diagnostics-regression.mjs` 增加：

```js
import fs from "node:fs";
import path from "node:path";
import { writeCommercialDiagnosticsReport } from "../tools/commercial-diagnostics/write-diagnostics-report.cjs";

const reportDir = path.join(root, ".generated-checks", "commercial-diagnostics");
const written = writeCommercialDiagnosticsReport(report, reportDir);
assert.ok(fs.existsSync(written.jsonPath));
assert.ok(fs.existsSync(written.markdownPath));
assert.match(fs.readFileSync(written.markdownPath, "utf8"), /method_not_found/);
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run test:commercial-diagnostics
```

期望：FAIL，缺少 report writer。

- [ ] **Step 3：实现 report writer**

新建 `tools/commercial-diagnostics/write-diagnostics-report.cjs`：

```js
"use strict";
const fs = require("fs");
const path = require("path");

function writeCommercialDiagnosticsReport(report, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const safeName = String(report.name || "commercial-diagnostics").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const jsonPath = path.join(outputDir, `${safeName}.json`);
  const markdownPath = path.join(outputDir, `${safeName}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(markdownPath, renderMarkdown(report), "utf8");
  return { jsonPath, markdownPath };
}

function renderMarkdown(report) {
  const errors = Array.isArray(report.errors) ? report.errors : [];
  const traces = Array.isArray(report.papiTraces) ? report.papiTraces : [];
  return [
    `# ${report.name || "commercial-diagnostics"}`,
    ``,
    `sessionId: ${report.sessionId || ""}`,
    ``,
    `## 错误`,
    ...errors.map(error => `- ${error.errorCode || error.name || "error"}: ${error.message || ""}`),
    ``,
    `## PAPI Trace`,
    ...traces.map(trace => `- ${trace.ok ? "OK" : "FAIL"} ${trace.op} ${trace.durationMs}ms`),
  ].join("\\n");
}

module.exports = { writeCommercialDiagnosticsReport, renderMarkdown };
```

- [ ] **Step 4：增强微信 adapter 启动日志**

在 `wechat-host/wechat-godot-adapter.js` 或 package 注入 runtime 中确保记录事件：

```js
recordRuntimeLog("info", "wechat-adapter-started", { strategy: root.__jsbradgeRenderStrategy });
recordRuntimeLog("info", "wechat-godot-boot-started", {});
recordRuntimeLog("info", "wechat-papi-smoke-started", {});
```

如果这些事件已有同义事件，保留旧事件并补统一事件名。

- [ ] **Step 5：验证并提交**

运行：

```powershell
npm run test:commercial-diagnostics
npm run test:wechat-runtime-report
git diff --check
```

期望：PASS。

提交：

```powershell
git add wechat-host/wechat-godot-adapter.js tools/package-wechat-minigame/package-wechat-minigame.cjs tools/commercial-diagnostics/write-diagnostics-report.cjs tests/commercial-diagnostics-regression.mjs tests/wechat-runtime-report-regression.cjs package.json
git commit -m "feat: write commercial diagnostics reports"
```

## Task 8：微信商业 release manifest

**文件：**
- 修改：`tools/package-wechat-minigame/package-wechat-minigame.cjs`
- 修改：`tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs`
- 新建：`tests/wechat-commercial-release-regression.cjs`
- 修改：`tests/validate-wechat-minigame-package.cjs`
- 修改：`tests/validate-wechat-remote-assets.cjs`
- 修改：`package.json`

- [ ] **Step 1：写 release manifest 红灯**

新建 `tests/wechat-commercial-release-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const manifestPath = path.join(packageDir, "jsbradge.package-manifest.json");

assert.ok(fs.existsSync(manifestPath), "Missing package manifest.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.releaseProfile, process.env.WECHAT_MINIGAME_RELEASE_PROFILE || "development");
assert.ok(manifest.generatedAt);
assert.ok(manifest.renderStrategy);
assert.ok(Array.isArray(manifest.assets));
assert.ok(manifest.assets.every(asset => asset.sha256 && asset.size >= 0));
assert.ok(manifest.assets.some(asset => asset.packaging === "remote"));
assert.doesNotMatch(JSON.stringify(manifest), /wechat-canvas-visual-ready|marker-fallback/i);

console.log("WeChat commercial release regression passed.");
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
npm run package:wechat-minigame
node tests/wechat-commercial-release-regression.cjs
```

期望：FAIL，缺少 `releaseProfile` 或 asset `sha256`。

- [ ] **Step 3：增强 package manifest**

在 `package-wechat-minigame.cjs` 生成 manifest 时加入：

```js
releaseProfile: process.env.WECHAT_MINIGAME_RELEASE_PROFILE || "development",
generatedAt: new Date().toISOString(),
renderStrategy: runtimeRenderStrategy.mode,
assetSummary: {
  total: assets.length,
  remote: assets.filter(asset => asset.packaging === "remote").length,
  local: assets.filter(asset => asset.packaging === "local").length,
},
```

每个 asset 加：

```js
sha256: sha256File(sourcePath),
size: fs.statSync(sourcePath).size,
contentType: contentTypeForPath(sourcePath),
cacheKey: `${path.basename(target)}:${sha256}`,
```

新增 helper：

```js
function sha256File(filePath) {
  const crypto = require("crypto");
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
```

- [ ] **Step 4：增强 remote asset manifest**

在 `publish-wechat-remote-assets.cjs` 输出 manifest 时包含 `sha256`、`size`、`contentType`、`cacheKey`、`releaseProfile`。

- [ ] **Step 5：接入脚本并提交**

`package.json` 增加：

```json
"test:wechat-commercial-release": "npm run test:wechat-remote-assets && node tests/wechat-commercial-release-regression.cjs"
```

运行：

```powershell
$env:WECHAT_MINIGAME_RELEASE_PROFILE='staging'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-commercial-release
git diff --check
```

期望：PASS。

提交：

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs tests/wechat-commercial-release-regression.cjs tests/validate-wechat-minigame-package.cjs tests/validate-wechat-remote-assets.cjs package.json
git commit -m "feat: add wechat commercial release manifest"
```

## Task 9：微信商业验收报告

**文件：**
- 新建：`tools/wechat-commercial-release/report-commercial-release.cjs`
- 修改：`tests/wechat-commercial-release-regression.cjs`
- 修改：`tests/run-wechat-devtools-runtime-log.cjs`
- 修改：`tests/run-wechat-devtools-preview.cjs`
- 修改：`package.json`
- 修改：`docs/project/wechat-js-bridge-plan.md`

- [ ] **Step 1：写报告红灯**

在 `tests/wechat-commercial-release-regression.cjs` 增加：

```js
const reportPath = path.join(root, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md");
assert.ok(fs.existsSync(reportPath), "Missing commercial release report.");
const report = fs.readFileSync(reportPath, "utf8");
assert.match(report, /微信商业发布验收/);
assert.match(report, /godot-webgl-direct/);
assert.match(report, /远程资源/);
assert.doesNotMatch(report, /canvas fallback|marker fallback/i);
```

- [ ] **Step 2：运行红灯**

运行：

```powershell
node tests/wechat-commercial-release-regression.cjs
```

期望：FAIL，缺少报告。

- [ ] **Step 3：实现报告工具**

新建 `tools/wechat-commercial-release/report-commercial-release.cjs`：

```js
"use strict";
const fs = require("fs");
const path = require("path");

function writeWechatCommercialReleaseReport({ root, packageManifest, remoteManifest }) {
  const outputDir = path.join(root, ".generated-checks", "wechat-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "wechat-commercial-release.md");
  const lines = [
    "# 微信商业发布验收",
    "",
    `releaseProfile: ${packageManifest.releaseProfile}`,
    `renderStrategy: ${packageManifest.renderStrategy}`,
    "",
    "## 远程资源",
    `remoteAssetCount: ${(remoteManifest.publishedAssets || []).length}`,
    "",
    "## 禁止项",
    "- canvas fallback: forbidden",
    "- marker fallback: forbidden",
  ];
  fs.writeFileSync(markdownPath, lines.join("\\n"), "utf8");
  return { markdownPath };
}

module.exports = { writeWechatCommercialReleaseReport };
```

在 `tests/wechat-commercial-release-regression.cjs` 中读取 package manifest 和 remote manifest 后调用该工具。

- [ ] **Step 4：接入脚本**

把 `test:wechat-commercial-release` 保持为：

```json
"test:wechat-commercial-release": "npm run test:wechat-remote-assets && node tests/wechat-commercial-release-regression.cjs"
```

确认该测试会写 `.generated-checks/wechat-commercial-release/wechat-commercial-release.md`。

- [ ] **Step 5：验证并提交**

运行：

```powershell
$env:WECHAT_MINIGAME_RELEASE_PROFILE='staging'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-commercial-release
git diff --check
```

期望：PASS。

提交：

```powershell
git add tools/wechat-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs tests/run-wechat-devtools-runtime-log.cjs tests/run-wechat-devtools-preview.cjs package.json docs/project/wechat-js-bridge-plan.md
git commit -m "test: add wechat commercial release report"
```

## Task 10：文档、总回归、推送

**文件：**
- 修改：`docs/project/puerts-basketball-godot-migration.md`
- 修改：`docs/superpowers/specs/2026-05-28-godot-commercial-productization-design.md`
- 修改：`docs/superpowers/plans/2026-05-28-godot-commercial-productization.md`

- [ ] **Step 1：更新中文实施记录**

在 spec 增加：

```md
## 实施记录

截至 2026-05-28，商业级产品化阶段已按原选项 `1 → 4 → 2 → 3` 推进：生成器升级、TS 开发体验、商业诊断、微信商业发布链路。

关键验收命令：

- `npm run test:generator`
- `npm run test:godot-api`
- `npm run test:godot-behaviour-runtime`
- `npm run test:ui-scene-resource-local`
- `npm run test:commercial-diagnostics`
- `npm run test:wechat-commercial-release`
```

在迁移文档增加商业级验收章节，说明当前不是 demo，而是包含 API 生成器、TS runtime、诊断、微信 release manifest 的产品化链路。

- [ ] **Step 2：阶段总回归**

运行：

```powershell
npm run test:generator
npm run test:godot-api
npm run test:exports
npm run test:godot-commercial-api
npm run test:godot-commercial-api-boundary
npm run test:godot-behaviour-runtime
npm run test:ui-scene-resource-local
npm run test:basketball-local-ts-first
npm run test:puerts-basketball-port
npm run test:godot-editor-ts-host
npm run test:commercial-diagnostics
```

期望：全部 PASS。

- [ ] **Step 3：微信商业发布回归**

运行：

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'
$env:WECHAT_MINIGAME_RELEASE_PROFILE='staging'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-commercial-release
```

期望：PASS，并生成 `.generated-checks/wechat-commercial-release/wechat-commercial-release.md`。

- [ ] **Step 4：提交文档**

运行：

```powershell
git add docs/project/puerts-basketball-godot-migration.md docs/superpowers/specs/2026-05-28-godot-commercial-productization-design.md docs/superpowers/plans/2026-05-28-godot-commercial-productization.md
git commit -m "docs: record godot commercial productization acceptance"
```

如果计划文件 checkbox 在执行中被更新，也一起提交。

- [ ] **Step 5：最终检查并推送**

运行：

```powershell
git diff --check
git status --short --branch
git push origin main:master
```

期望：push succeeds，`main...origin/master` 同步。

## 执行记录

截至 2026-05-28，Task 1-9 已完成并提交；Task 10 进入最终文档、阶段总回归和推送阶段。后续接手时以本计划的 `test:commercial-diagnostics`、`test:wechat-commercial-release` 和阶段总回归命令作为最新验收入口。所有新增文档和验收报告保持中文输出。

## 自查

- Spec coverage：Task 1-3 覆盖 Godot API 生成器升级；Task 4-5 覆盖 TS 开发体验；Task 6-7 覆盖商业诊断；Task 8-9 覆盖微信商业发布链路；Task 10 覆盖最终文档、总回归、推送。
- Completeness scan：本计划没有未填内容或延后实现项。
- Type consistency：统一使用 `GodotBehaviour`、`GodotBehaviourRegistry`、`createGodotBehaviourContext`、`CommercialDiagnostics`、`createCommercialDiagnostics`、`GeneratedGodotInheritanceRegistry`、`test:commercial-diagnostics`、`test:wechat-commercial-release`。
- Scope check：本计划仍是商业级产品化的第一轮，不承诺完整 Godot 全 ClassDB、完整 Puerts 兼容或其它小游戏平台。
