# Godot Puerts-like 完整 API 实施计划

> **给执行代理：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 按任务逐项执行本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 交付 Puerts-like Godot 商业核心 API MVP，让 TS 业务通过 typed facade 操作 Godot，并为后续 ClassDB 全量生成保留路线。

**架构：** 先用 API 矩阵和导出回归锁住边界，再在 `js-core/godot-api.ts` 现有 PAPI client 之上补齐商业 facade：Object、Node、Resource、PackedScene、SceneTree、Signal、Singleton、Variant、Error、Batch。随后扩展生成器白名单能力，并用 Basketball 与 UI/场景/资源第二样例验证 API 泛化。

**技术栈：** TypeScript、Node.js、Godot 4 GDScript、PAPI、Godot extension API dump、Superpowers 中文文档。

---

## 文件结构

- 修改：`docs/project/godot-editor-ts-host-api-matrix.md`
  - 从第一阶段 editor host API 矩阵升级为商业核心 API 覆盖矩阵。
- 新建：`tests/godot-commercial-api-boundary-regression.cjs`
  - 防止 `js-core` 和生成器出现 Basketball 特判，防止商业 API 退回裸 PAPI-only 口径。
- 新建：`tests/godot-commercial-api-regression.mjs`
  - 覆盖 ObjectRef、NodeRef、ResourceRef、PackedSceneRef、SceneTreeRef、SignalRef、Singleton facade、batch、错误结构和 Variant factory。
- 修改：`js-core/godot-api.ts`
  - 增强现有 API client/facade，新增商业核心 facade。
- 修改：`js-core/index.ts`
  - 导出商业核心 API，避免与已有导出冲突。
- 修改：`tests/export-interface-regression.mjs`
  - 锁定公共导出和不回归的 `toGodotVariant` 语义。
- 修改：`tests/export-interface-types.ts`
  - 增加 facade 类型使用断言。
- 修改：`godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
  - 补齐 Node add/remove/queue_free、SceneTree/root/currentScene、batch error 证据等必要 PAPI 支撑。
- 修改：`godot-js-bridge-demo/tests/headless_bridge_validation.gd`
  - Godot headless 覆盖商业核心 API 矩阵。
- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
  - 增加白名单配置读取和最小 facade metadata 输出。
- 新建：`tools/generate-godot-api/commercial-api.exposure.json`
  - 第一阶段生成器白名单样例。
- 修改：`api-fixtures/godot-extension-api.sample.json`
  - 补充最小 signal/enum/property/method fixture。
- 修改：`tests/godot-api-generator-regression.mjs`
  - 覆盖白名单配置和生成器输出。
- 新建：`sample-game/ui-scene-resource/entry.ts`
- 新建：`sample-game/ui-scene-resource/JSUiSceneManager.ts`
- 新建：`sample-game/ui-scene-resource/Base/godot.ts`
  - 第二商业样例，使用 facade 覆盖 UI、信号、资源、场景操作。
- 新建：`tests/ui-scene-resource-local-regression.mjs`
  - Node harness 验证第二样例不依赖 Basketball。
- 修改：`package.json`
  - 增加并接入 `test:godot-commercial-api-boundary`、`test:godot-commercial-api`、`test:ui-scene-resource-local`。
- 修改：`docs/project/puerts-basketball-godot-migration.md`
- 修改：`docs/superpowers/specs/2026-05-28-godot-puerts-like-full-api-design.md`
  - 记录实施状态。

## Task 1: 商业核心 API 矩阵与防回退

**文件：**
- 修改：`docs/project/godot-editor-ts-host-api-matrix.md`
- 新建：`tests/godot-commercial-api-boundary-regression.cjs`
- 修改：`package.json`

- [ ] **Step 1: 更新 API 矩阵文档**

把 `docs/project/godot-editor-ts-host-api-matrix.md` 扩展为商业核心 API 矩阵，保留现有 editor host 边界，并增加：

```md
## Puerts-like 商业核心 API

| 分类 | Facade | PAPI | 状态 | 验收命令 |
| --- | --- | --- | --- | --- |
| Object | `ObjectRef.get/set/call/release/isValid` | `papi.object.*` | required | `npm run test:godot-commercial-api` |
| Node | `NodeRef.getChild/getParent/getTree/addChild/removeChild/queueFree` | `papi.node.*`、`papi.object.call` | required | `npm run test:godot-commercial-api`、`npm run test:godot-demo` |
| Resource | `ResourceRef`、`godot.resource.load` | `papi.resource.load` | required | `npm run test:godot-commercial-api` |
| PackedScene | `PackedSceneRef.instantiate` | `papi.scene.instantiate` | required | `npm run test:godot-commercial-api` |
| SceneTree | `SceneTreeRef.root/currentScene/changeToFile/reloadCurrent` | `papi.node.get_tree`、`papi.scene.*` | required | `npm run test:godot-commercial-api` |
| Signal | `SignalRef.connect/disconnect` | `papi.signal.*` | required | `npm run test:godot-commercial-api` |
| Singleton | `Engine`、`ProjectSettings`、`Input`、`Time` facade | `papi.singleton.get`、`papi.object.*` | required | `npm run test:godot-commercial-api` |
| Variant | Vector/Rect/Color/Quaternion/Basis/Transform/RID/Callable/Signal/ObjectRef | Variant codec | required | `npm run test:godot-commercial-api` |
| Error | `GodotApiError` with op/target/details | PAPI result | required | `npm run test:godot-commercial-api` |
| Batch | `callBatch` with per-command result | `api_batch` | required | `npm run test:godot-commercial-api` |
| Generator | Class/property/method/signal/enum whitelist | API dump | minimal | `npm run test:generator` |
| Samples | Basketball + UI scene/resource | TS facade | required | `npm run test:basketball-local-ts-first`、`npm run test:ui-scene-resource-local` |
```

- [ ] **Step 2: 创建防回退测试**

创建 `tests/godot-commercial-api-boundary-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function walk(relativeDir) {
  const absolute = path.join(root, relativeDir);
  const files = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(relativeDir, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) files.push(...walk(relative));
    else files.push(relative);
  }
  return files;
}

const matrix = read("docs/project/godot-editor-ts-host-api-matrix.md");
for (const token of [
  "ObjectRef.get/set/call/release/isValid",
  "NodeRef.getChild/getParent/getTree/addChild/removeChild/queueFree",
  "ResourceRef",
  "PackedSceneRef.instantiate",
  "SceneTreeRef.root/currentScene/changeToFile/reloadCurrent",
  "SignalRef.connect/disconnect",
  "ProjectSettings",
  "GodotApiError",
  "callBatch",
  "test:ui-scene-resource-local",
]) {
  assert.ok(matrix.includes(token), `Commercial API matrix must document ${token}.`);
}

const godotApiSource = read("js-core/godot-api.ts");
for (const token of ["class ObjectRef", "class NodeRef", "class ResourceRef", "class PackedSceneRef", "class SceneTreeRef", "class SignalRef"]) {
  assert.ok(godotApiSource.includes(token), `js-core/godot-api.ts must expose ${token}.`);
}

for (const file of walk("js-core")) {
  const source = read(file);
  assert.doesNotMatch(source, /puerts-basketball|JSGameManager|JSBallBehaviour|shoot_ball|record_score|record_prescore/i, `${file} must not contain Basketball gameplay special cases.`);
}

const packageTool = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.doesNotMatch(packageTool, /method["']?\s*:\s*["'](?:shoot_ball|record_score|record_prescore)["']/, "WeChat runtime must not call Basketball gameplay shortcuts.");

console.log("Godot commercial API boundary regression passed.");
```

- [ ] **Step 3: 运行红灯**

运行：

```powershell
node tests/godot-commercial-api-boundary-regression.cjs
```

期望：FAIL，错误包含缺少 `NodeRef` 或矩阵 token。

- [ ] **Step 4: 增加 npm 脚本**

`package.json` scripts 增加：

```json
"test:godot-commercial-api-boundary": "node tests/godot-commercial-api-boundary-regression.cjs"
```

并把它接入 `test:commercial`：

```json
"test:commercial": "npm run test:godot-commercial-api-boundary && npm run generate:godot-api && npm run build && node tests/commercial-validation.mjs"
```

- [ ] **Step 5: 绿灯并提交**

在后续 Task 2 实现 facade 前，本测试仍可能红灯。此任务允许只提交文档和测试红灯，不提交到主线会阻塞后续。所以在 Task 2 之前不要提交红灯；把文件保留到 Task 2 一起提交，或先把 `class NodeRef` 等断言改为扫描计划中的 facade 文件名 `js-core/godot-api.ts` 中已有 `ObjectRef` 基础能力并在 Task 2 加强。推荐：先不提交，进入 Task 2 后一起绿灯。

## Task 2: Object/Node/Resource/PackedScene facade

**文件：**
- 修改：`js-core/godot-api.ts`
- 修改：`js-core/index.ts`
- 新建：`tests/godot-commercial-api-regression.mjs`
- 修改：`tests/export-interface-regression.mjs`
- 修改：`tests/export-interface-types.ts`
- 修改：`package.json`
- 修改：`docs/project/godot-editor-ts-host-api-matrix.md`
- 新建：`tests/godot-commercial-api-boundary-regression.cjs`

- [ ] **Step 1: 写商业 API 回归测试**

创建 `tests/godot-commercial-api-regression.mjs`：

```js
import assert from "node:assert/strict";
import {
  GodotBridgeHost,
  GodotApiError,
  createGodotApiClient,
  createGodotCommercialApi,
  vector2,
  vector3,
  color,
} from "../dist/js-core/index.js";

const calls = [];
const signalEvents = [];
const transport = {
  send(command) {
    calls.push(command);
    const { op, params } = command.payload;
    if (command.type === "api_batch") {
      return {
        ok: true,
        commandId: command.id,
        value: command.payload.commands.map(item => ({
          ok: true,
          commandId: item.id,
          value: null,
        })),
      };
    }
    if (op === "papi.node.get") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.path, className: "Node" } };
    }
    if (op === "papi.node.get_tree") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "scene_tree", className: "SceneTree" } };
    }
    if (op === "papi.node.get_child") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "child", className: "Node" } };
    }
    if (op === "papi.node.get_parent") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "parent", className: "Node" } };
    }
    if (op === "papi.resource.load") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.path, className: "PackedScene" } };
    }
    if (op === "papi.scene.instantiate") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || "instance", className: "Node" } };
    }
    if (op === "papi.singleton.get") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle || params.name, className: params.name } };
    }
    if (op === "papi.signal.connect" || op === "papi.signal.disconnect") {
      return { ok: true, commandId: command.id, value: { callbackId: params.callbackId, signalName: params.signalName } };
    }
    if (op === "papi.object.is_valid") {
      return { ok: true, commandId: command.id, value: true };
    }
    if (op === "papi.object.get") {
      return { ok: true, commandId: command.id, value: "value" };
    }
    if (op === "papi.object.set" || op === "papi.object.call" || op === "papi.object.release") {
      return { ok: true, commandId: command.id, value: null };
    }
    return { ok: false, commandId: command.id, errorCode: "unknown_api_operation", error: op, details: { op } };
  },
};

const host = new GodotBridgeHost(transport, {
  onEvent(event) {
    signalEvents.push(event);
  },
});
const godot = createGodotCommercialApi(createGodotApiClient(host));

const root = await godot.node.get("/root/Main");
await root.set("position", vector2(1, 2));
await root.call("set_name", ["Main"]);
const child = await root.getChild(0);
await root.addChild(child);
await root.removeChild(child);
await child.queueFree();
assert.equal(await child.isValid(), true);

const packed = await godot.resource.loadPackedScene("res://scenes/game.tscn");
const instance = await packed.instantiate("game_instance");
assert.equal(instance.handle, "game_instance");

const tree = await godot.sceneTree.get();
await tree.changeToFile("res://scenes/game.tscn");
await tree.reloadCurrent();

const engine = await godot.singleton.engine();
await engine.call("get_version_info", []);

const pressed = root.signal("pressed");
await pressed.connect("callback_pressed");
await pressed.disconnect("callback_pressed");

await godot.batch([
  godot.command.objectSet(root.handle, "modulate", color(1, 0, 0, 1)),
  godot.command.objectCall(root.handle, "look_at", [vector3(0, 1, 0)]),
]);

assert.ok(calls.some(call => call.payload?.op === "papi.node.get"));
assert.ok(calls.some(call => call.payload?.op === "papi.node.get_child"));
assert.ok(calls.some(call => call.payload?.op === "papi.resource.load"));
assert.ok(calls.some(call => call.payload?.op === "papi.scene.instantiate"));
assert.ok(calls.some(call => call.payload?.op === "papi.singleton.get"));
assert.ok(calls.some(call => call.payload?.op === "papi.signal.connect"));
assert.ok(calls.some(call => call.type === "api_batch"));

const failingHost = new GodotBridgeHost({
  send(command) {
    return {
      ok: false,
      commandId: command.id,
      errorCode: "method_not_found",
      error: "missing",
      details: { op: command.payload.op, target: "node" },
    };
  },
});
const failingApi = createGodotCommercialApi(createGodotApiClient(failingHost));
await assert.rejects(
  () => failingApi.node.get("/root/Missing"),
  error => error instanceof GodotApiError && error.errorCode === "method_not_found" && error.details.target === "node",
);

console.log("Godot commercial API regression passed.");
```

- [ ] **Step 2: 运行红灯**

运行：

```powershell
npm run build
node tests/godot-commercial-api-regression.mjs
```

期望：FAIL，`createGodotCommercialApi` 不存在。

- [ ] **Step 3: 实现 facade**

在 `js-core/godot-api.ts` 中新增或扩展以下 API。复用现有 `GodotApiClient`、`ObjectRef`、`toGodotVariant`，避免破坏已有导出：

```ts
export class NodeRef extends ObjectRef {
  async getChild(index: number, handle?: string): Promise<NodeRef> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_child", {
      parent: this.handle,
      index,
      handle: handle ?? `${this.handle}_child_${index}`,
    });
    return new NodeRef(this.client, value.handle, value.className ?? "Node");
  }

  async getParent(handle?: string): Promise<NodeRef> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_parent", {
      child: this.handle,
      handle: handle ?? `${this.handle}_parent`,
    });
    return new NodeRef(this.client, value.handle, value.className ?? "Node");
  }

  async getTree(handle = "scene_tree"): Promise<SceneTreeRef> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_tree", { handle });
    return new SceneTreeRef(this.client, value.handle, value.className ?? "SceneTree");
  }

  async addChild(child: ObjectRef): Promise<void> {
    await this.call("add_child", [child]);
  }

  async removeChild(child: ObjectRef): Promise<void> {
    await this.call("remove_child", [child]);
  }

  async queueFree(): Promise<void> {
    await this.call("queue_free", []);
  }
}

export class ResourceRef extends ObjectRef {}

export class PackedSceneRef extends ResourceRef {
  async instantiate(handle?: string): Promise<NodeRef> {
    const value = await this.client.callApi<GodotObjectHandle>("papi.scene.instantiate", {
      path: this.handle,
      handle: handle ?? `${this.handle}_instance`,
    });
    return new NodeRef(this.client, value.handle, value.className ?? "Node");
  }
}

export class SceneTreeRef extends ObjectRef {
  async changeToFile(path: string): Promise<void> {
    await this.client.callApi("papi.scene.change_to_file", { path });
  }

  async reloadCurrent(): Promise<void> {
    await this.client.callApi("papi.scene.reload_current", {});
  }
}

export class SignalRef {
  constructor(
    private readonly client: GodotApiClient,
    readonly target: string,
    readonly signalName: string,
  ) {}

  async connect(callbackId: string): Promise<void> {
    await this.client.callApi("papi.signal.connect", { target: this.target, signalName: this.signalName, callbackId });
  }

  async disconnect(callbackId: string): Promise<void> {
    await this.client.callApi("papi.signal.disconnect", { target: this.target, signalName: this.signalName, callbackId });
  }
}
```

给 `ObjectRef` 增加：

```ts
signal(signalName: string): SignalRef {
  return new SignalRef(this.client, this.handle, signalName);
}
```

如果 `client` 当前是 private，改为 `protected readonly client`，并跑现有测试确认无破坏。

新增 `GodotCommercialApi` 和工厂：

```ts
export class GodotCommercialApi {
  readonly node = {
    get: async (nodePath: string, handle = nodePath): Promise<NodeRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.node.get", { path: nodePath, handle });
      return new NodeRef(this.client, value.handle, value.className ?? "Node");
    },
  };

  readonly resource = {
    load: async (resourcePath: string, handle = resourcePath): Promise<ResourceRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.resource.load", { path: resourcePath, handle });
      return new ResourceRef(this.client, value.handle, value.className ?? "Resource");
    },
    loadPackedScene: async (resourcePath: string, handle = resourcePath): Promise<PackedSceneRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.resource.load", { path: resourcePath, handle });
      return new PackedSceneRef(this.client, value.handle, value.className ?? "PackedScene");
    },
  };

  readonly sceneTree = {
    get: async (handle = "scene_tree"): Promise<SceneTreeRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.node.get_tree", { handle });
      return new SceneTreeRef(this.client, value.handle, value.className ?? "SceneTree");
    },
  };

  readonly singleton = {
    get: async (name: string, handle = name): Promise<ObjectRef> => {
      const value = await this.client.callApi<GodotObjectHandle>("papi.singleton.get", { name, handle });
      return new ObjectRef(this.client, value.handle, value.className ?? name);
    },
    engine: async () => this.singleton.get("Engine", "Engine"),
    projectSettings: async () => this.singleton.get("ProjectSettings", "ProjectSettings"),
    input: async () => this.singleton.get("Input", "Input"),
    time: async () => this.singleton.get("Time", "Time"),
  };

  readonly command = {
    objectSet: (target: string, property: string, value: GodotVariantInput) => createBridgeCommand("api_call", {
      op: "papi.object.set",
      params: { target, property, value: toGodotVariant(value) },
    }),
    objectCall: (target: string, method: string, args: readonly GodotVariantInput[] = []) => createBridgeCommand("api_call", {
      op: "papi.object.call",
      params: { target, method, args: args.map(toGodotVariant) },
    }),
  };

  constructor(private readonly client: GodotApiClient) {}

  async batch(commands: readonly BridgeCommand[]): Promise<readonly BridgeResult[]> {
    return this.client.host.sendBatch(commands);
  }
}

export function createGodotCommercialApi(client: GodotApiClient): GodotCommercialApi {
  return new GodotCommercialApi(client);
}
```

若 `GodotApiClient.host` 当前不可访问，增加 `sendBatch()` 方法到 `GodotApiClient`，不要暴露过多内部状态。

- [ ] **Step 4: 增加 Variant factory**

确认或补充导出：

```ts
export function vector2(x: number, y: number): GodotVector2 { return { __godotType: "Vector2", x, y }; }
export function vector3(x: number, y: number, z: number): GodotVector3 { return { __godotType: "Vector3", x, y, z }; }
export function color(r: number, g: number, b: number, a = 1): GodotColor { return { __godotType: "Color", r, g, b, a }; }
```

如果已有同名函数，复用已有实现，不重复定义。

- [ ] **Step 5: 导出和类型测试**

`js-core/index.ts` 确认导出 `godot-api.ts` 已包含上述 API。

`tests/export-interface-regression.mjs` 增加公共导出断言：

```js
for (const name of ["createGodotCommercialApi", "NodeRef", "ResourceRef", "PackedSceneRef", "SceneTreeRef", "SignalRef"]) {
  assert.equal(typeof sdk[name], name.endsWith("Ref") ? "function" : "function", `Missing export: ${name}`);
}
```

`tests/export-interface-types.ts` 增加：

```ts
import { createGodotCommercialApi, type NodeRef, type PackedSceneRef } from "../dist/js-core/index.js";

const commercialApi = createGodotCommercialApi(createGodotApiClient(host));
expectType<Promise<NodeRef>>(commercialApi.node.get("/root/Main"));
expectType<Promise<PackedSceneRef>>(commercialApi.resource.loadPackedScene("res://scene.tscn"));
```

- [ ] **Step 6: 脚本、绿灯、提交**

`package.json` scripts 增加：

```json
"test:godot-commercial-api": "npm run build && node tests/godot-commercial-api-regression.mjs",
"test:godot-commercial-api-boundary": "node tests/godot-commercial-api-boundary-regression.cjs"
```

并把 `test:godot-commercial-api`、`test:godot-commercial-api-boundary` 接入 `test:js-core` 或 `test:commercial`。推荐：

```json
"test:js-core": "npm run build && node tests/js-core-regression.mjs && node tests/godot-commercial-api-regression.mjs",
"test:commercial": "npm run test:godot-commercial-api-boundary && npm run generate:godot-api && npm run build && node tests/commercial-validation.mjs"
```

运行：

```powershell
npm run test:godot-commercial-api
npm run test:godot-commercial-api-boundary
npm run test:js-core
npm run test:exports
git diff --check
```

期望：全部 PASS。

提交：

```powershell
git add docs/project/godot-editor-ts-host-api-matrix.md tests/godot-commercial-api-boundary-regression.cjs tests/godot-commercial-api-regression.mjs js-core/godot-api.ts js-core/index.ts tests/export-interface-regression.mjs tests/export-interface-types.ts package.json
git commit -m "feat: add godot commercial core api facade"
```

## Task 3: Godot PAPI headless 补齐商业矩阵

**文件：**
- 修改：`godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
- 修改：`godot-js-bridge-demo/tests/headless_bridge_validation.gd`
- 修改：`tests/validate-gdscript-bridge-runtime.cjs`

- [ ] **Step 1: 写静态回归**

在 `tests/validate-gdscript-bridge-runtime.cjs` 增加：

```js
assert.match(bridgeSource, /papi\.node\.get_child/);
assert.match(bridgeSource, /papi\.node\.get_parent/);
assert.match(bridgeSource, /papi\.node\.get_tree/);
assert.match(bridgeSource, /papi\.scene\.instantiate/);
assert.match(bridgeSource, /papi\.singleton\.get/);
assert.match(bridgeSource, /api_batch/);
assert.match(validationSource, /bridge_commercial_api_matrix/);
```

运行：

```powershell
npm run test:gdscript-bridge
```

期望：如果静态断言尚未补齐，则 FAIL。

- [ ] **Step 2: 补齐 BridgeRuntime 必要 PAPI**

确认 `BridgeRuntime.gd` 已支持 `papi.node.get_child/get_parent/get_tree`、`papi.resource.load`、`papi.scene.instantiate/change/reload`、`papi.singleton.get`、`papi.signal.connect/disconnect`、`api_batch`。若缺 `node.add_child/remove_child/queue_free` 独立 op，则不要新增新 op，优先通过 `papi.object.call` 调 Godot 原生方法，避免协议膨胀。

确保 `_fail()` details 包含：

```gdscript
"command": command_name,
"message": message,
"stack": get_stack()
```

并保留 `_api_error_context()` 的 `op`、`target`、`property`、`method`、`className`、`params`。

- [ ] **Step 3: 增加 headless API 矩阵断言**

在 `headless_bridge_validation.gd` 中新增一组检查，命名统一以 `bridge_commercial_api_matrix_*` 开头：

```gdscript
_check(true, "bridge_commercial_api_matrix_started")
var get_tree_result = _api(bridge, "papi.node.get_tree", { "handle": "scene_tree" })
_check(get_tree_result.get("ok") == true, "bridge_commercial_api_matrix_get_tree")
var singleton_result = _api(bridge, "papi.singleton.get", { "name": "Engine", "handle": "Engine" })
_check(singleton_result.get("ok") == true, "bridge_commercial_api_matrix_singleton_engine")
var missing_method = _api(bridge, "papi.object.call", { "target": "Engine", "method": "method_that_does_not_exist", "args": [] })
_check(missing_method.get("ok") == false and missing_method.get("errorCode") == "method_not_found", "bridge_commercial_api_matrix_error_method_not_found")
var batch_result = bridge.dispatch({
	"type": "api_batch",
	"payload": {
		"commands": [
			{ "type": "api_call", "payload": { "op": "papi.singleton.get", "params": { "name": "Engine", "handle": "EngineBatch" } } },
			{ "type": "api_call", "payload": { "op": "papi.object.is_valid", "params": { "target": "EngineBatch" } } }
		]
	}
})
_check(batch_result.get("ok") == true and batch_result.get("value", []).size() == 2, "bridge_commercial_api_matrix_batch")
```

按该文件已有 `_api()` helper 的实际命名适配。

- [ ] **Step 4: 绿灯并提交**

运行：

```powershell
npm run test:gdscript-bridge
npm run test:godot-demo
git diff --check
```

期望：PASS。

提交：

```powershell
git add godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd godot-js-bridge-demo/tests/headless_bridge_validation.gd tests/validate-gdscript-bridge-runtime.cjs
git commit -m "test: cover godot commercial papi matrix"
```

## Task 4: 生成器白名单配置与最小 facade metadata

**文件：**
- 新建：`tools/generate-godot-api/commercial-api.exposure.json`
- 修改：`tools/generate-godot-api/generate-godot-api.cjs`
- 修改：`api-fixtures/godot-extension-api.sample.json`
- 修改：`tests/godot-api-generator-regression.mjs`
- 修改：`js-core/generated/godot.generated.ts`
- 修改：`dist/js-core/generated/godot.generated.js`
- 修改：`dist/js-core/generated/godot.generated.d.ts`

- [ ] **Step 1: 写生成器回归**

在 `tests/godot-api-generator-regression.mjs` 增加断言：

```js
assert.match(generatorSource, /commercial-api\.exposure\.json|exposure/);
assert.match(output, /GeneratedGodotClassRegistry/);
assert.match(output, /Node/);
assert.match(output, /Button/);
assert.match(output, /pressed/);
assert.doesNotMatch(output, /Basketball|JSGameManager|JSBallBehaviour/);
```

运行：

```powershell
npm run test:generator
```

期望：FAIL，生成器尚无 exposure/registry。

- [ ] **Step 2: 创建白名单配置**

创建 `tools/generate-godot-api/commercial-api.exposure.json`：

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
    "Engine",
    "ProjectSettings",
    "Input",
    "Time"
  ],
  "includeSignals": true,
  "includeEnums": true,
  "includeProperties": true,
  "includeMethods": true
}
```

- [ ] **Step 3: 扩展生成器**

在 `tools/generate-godot-api/generate-godot-api.cjs` 中：

- 支持可选第四个参数 exposure config path。
- 若未传，默认读取同目录 `commercial-api.exposure.json`；文件不存在时使用旧行为。
- 过滤 class 到 exposure list。
- 输出：

```ts
export const GeneratedGodotClassRegistry = {
  Node: {
    className: "Node",
    methods: [...],
    properties: [...],
    signals: [...],
    enums: [...]
  }
} as const;
```

保持已有生成内容不破坏。

- [ ] **Step 4: 扩展 fixture**

在 `api-fixtures/godot-extension-api.sample.json` 增加或确认：

- `Button` class。
- `pressed` signal。
- 至少一个 property。
- 至少一个 enum。

- [ ] **Step 5: 生成并验证**

运行：

```powershell
npm run generate:godot-api
npm run test:generator
npm run test:godot-api
npm run test:exports
git diff --check
```

期望：PASS。

提交：

```powershell
git add tools/generate-godot-api/commercial-api.exposure.json tools/generate-godot-api/generate-godot-api.cjs api-fixtures/godot-extension-api.sample.json tests/godot-api-generator-regression.mjs js-core/generated/godot.generated.ts dist/js-core/generated/godot.generated.js dist/js-core/generated/godot.generated.d.ts
git commit -m "feat: add godot api exposure registry"
```

## Task 5: 第二商业样例 UI/场景/资源

**文件：**
- 新建：`sample-game/ui-scene-resource/entry.ts`
- 新建：`sample-game/ui-scene-resource/JSUiSceneManager.ts`
- 新建：`sample-game/ui-scene-resource/Base/godot.ts`
- 新建：`sample-game/ui-scene-resource/tsconfig.json`
- 新建：`tests/ui-scene-resource-local-regression.mjs`
- 修改：`package.json`

- [ ] **Step 1: 创建第二样例测试**

创建 `tests/ui-scene-resource-local-regression.mjs`：

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "ui-scene-resource-local");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

fs.rmSync(outputDir, { recursive: true, force: true });
buildMiniGameJsResources({ root, sourceDir: "sample-game/ui-scene-resource", outputDir });
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const entry = require(path.join(outputDir, "entry.js"));
const calls = [];
const events = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    if (op === "papi.node.get") return { __godotType: "ObjectRef", handle: params.handle || params.path, className: "Button" };
    if (op === "papi.node.get_tree") return { __godotType: "ObjectRef", handle: "scene_tree", className: "SceneTree" };
    if (op === "papi.resource.load") return { __godotType: "ObjectRef", handle: params.handle || params.path, className: "PackedScene" };
    if (op === "papi.scene.instantiate") return { __godotType: "ObjectRef", handle: params.handle || "loaded_scene", className: "Node" };
    if (op === "papi.signal.connect") return { callbackId: params.callbackId, signalName: params.signalName };
    return null;
  },
};

const host = entry.createGodotJsBehaviourHost(bridge, {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});

await host.dispatchEvent({
  type: "godot.behaviour.start",
  payload: {
    className: "JSUiSceneManager",
    handle: "ui_manager",
    object: { __godotType: "ObjectRef", handle: "ui_manager", className: "Node" },
  },
});

assert.ok(events.some(event => event.type === "ui-scene-resource-started"));
assert.ok(calls.some(call => call.op === "papi.node.get"));
assert.ok(calls.some(call => call.op === "papi.signal.connect"));
assert.ok(calls.some(call => call.op === "papi.resource.load"));
assert.ok(calls.some(call => call.op === "papi.scene.instantiate"));
assert.ok(calls.some(call => call.op === "papi.node.get_tree"));
assert.doesNotMatch(fs.readFileSync(path.join(root, "sample-game/ui-scene-resource/JSUiSceneManager.ts"), "utf8"), /basketball|shoot_ball|record_score/i);

console.log("UI scene resource local regression passed.");
```

- [ ] **Step 2: 运行红灯**

运行：

```powershell
node tests/ui-scene-resource-local-regression.mjs
```

期望：FAIL，样例目录不存在。

- [ ] **Step 3: 创建样例**

`sample-game/ui-scene-resource/Base/godot.ts` 复用 Basketball 的 Base 结构，或从 `js-core/behaviour-runtime.ts` 复制最小 host facade，避免跨 rootDir 破坏 sample build。

`sample-game/ui-scene-resource/JSUiSceneManager.ts`：

```ts
import { GodotJsBehaviour } from "./Base/base";
import type { GodotBehaviourContext, GodotObjectRef } from "./Base/godot";

class JSUiSceneManager extends GodotJsBehaviour<GodotObjectRef> {
  constructor(mb: GodotObjectRef, private readonly context: GodotBehaviourContext) {
    super(mb);
  }

  async Start(): Promise<void> {
    const button = await this._mb.call<GodotObjectRef>("get_start_button", []);
    await button.call("set_text", ["Start"]);
    await this.context.bridge.call("papi.signal.connect", {
      target: button.handle,
      signalName: "pressed",
      callbackId: "ui_start_pressed",
    });
    await this.context.bridge.call("papi.resource.load", {
      path: "res://scenes/game.tscn",
      handle: "game_scene",
    });
    await this.context.bridge.call("papi.scene.instantiate", {
      path: "res://scenes/game.tscn",
      handle: "game_scene_instance",
    });
    await this.context.bridge.call("papi.node.get_tree", {
      handle: "scene_tree",
    });
    this.context.recordEvent?.("ui-scene-resource-started", {
      button: button.toVariant(),
    });
  }
}

export { JSUiSceneManager };
```

如果 `GodotObjectRef` 不能直接由 `_mb.call` 返回，则使用现有 Base helper 包装返回的 ObjectRef handle。

`entry.ts` exports `createGodotJsBehaviourHost` with `JSUiSceneManager`.

- [ ] **Step 4: 脚本、绿灯、提交**

`package.json` scripts 增加：

```json
"test:ui-scene-resource-local": "npm run build && node tests/ui-scene-resource-local-regression.mjs"
```

运行：

```powershell
npm run test:ui-scene-resource-local
npm run test:editor-ts-host-boundary
git diff --check
```

期望：PASS。

提交：

```powershell
git add sample-game/ui-scene-resource tests/ui-scene-resource-local-regression.mjs package.json
git commit -m "test: add ui scene resource commercial sample"
```

## Task 6: Basketball 使用商业 facade 收敛

**文件：**
- 修改：`sample-game/puerts-basketball/Base/godot.ts`
- 修改：`sample-game/puerts-basketball/JSGameManager.ts`
- 修改：`sample-game/puerts-basketball/JSBallBehaviour.ts`
- 修改：`tests/puerts-basketball-port-regression.mjs`
- 修改：`tests/basketball-local-ts-first-regression.mjs`

- [ ] **Step 1: 写防裸 PAPI 回归**

在 `tests/puerts-basketball-port-regression.mjs` 增加源码断言：

```js
const gameManagerSource = fs.readFileSync(path.join(root, "sample-game/puerts-basketball/JSGameManager.ts"), "utf8");
assert.doesNotMatch(gameManagerSource, /bridge\.call\(["']papi\.object\.(?:set|get|call)["']/, "Basketball TS gameplay should use facade/ObjectRef helpers instead of raw object PAPI calls.");
```

运行：

```powershell
npm run test:puerts-basketball-port
```

期望：如果 gameplay 中仍存在裸 bridge 调用，则 FAIL。

- [ ] **Step 2: 增强 Basketball Base facade**

在 `sample-game/puerts-basketball/Base/godot.ts` 中保留现有 API，但确保 `GodotObjectRef.set/get/call` 是业务层唯一使用的 object 操作入口。不要跨 rootDir import `js-core`，除非 `buildMiniGameJsResources` 已支持。

- [ ] **Step 3: 调整 TS 业务层**

`JSGameManager.ts` 和 `JSBallBehaviour.ts` 不应直接 `context.bridge.call("papi.object.*")`。若当前已经只用 `_mb.call`、`currentBall.set`，只保留测试即可。

- [ ] **Step 4: 绿灯并提交**

运行：

```powershell
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
npm run test:godot-editor-ts-host
git diff --check
```

期望：PASS。

提交：

```powershell
git add sample-game/puerts-basketball/Base/godot.ts sample-game/puerts-basketball/JSGameManager.ts sample-game/puerts-basketball/JSBallBehaviour.ts tests/puerts-basketball-port-regression.mjs tests/basketball-local-ts-first-regression.mjs
git commit -m "test: keep basketball gameplay on godot facade"
```

如果只有测试发生变化：

```powershell
git add tests/puerts-basketball-port-regression.mjs
git commit -m "test: lock basketball gameplay facade boundary"
```

## Task 7: 文档、阶段回归与推送

**文件：**
- 修改：`docs/project/puerts-basketball-godot-migration.md`
- 修改：`docs/superpowers/specs/2026-05-28-godot-puerts-like-full-api-design.md`

- [ ] **Step 1: 更新文档**

在迁移文档增加：

```md
## Puerts-like Godot 商业核心 API MVP

截至 2026-05-28，项目新增 Puerts-like Godot 商业核心 API facade。TS 业务层可以通过 ObjectRef、NodeRef、ResourceRef、PackedSceneRef、SceneTreeRef、SignalRef 和 singleton facade 操作 Godot，而不是直接散落裸 PAPI 字符串。

当前完成的是商业核心 API MVP，不是 Godot 全 ClassDB 覆盖。ClassDB/API dump 生成器已具备白名单路线，后续可逐步扩展生成类型和 wrapper。
```

在 spec 增加实施记录：

```md
## 实施记录

- `npm run test:godot-commercial-api`：覆盖商业核心 facade。
- `npm run test:godot-commercial-api-boundary`：覆盖防 Basketball 特判和 API 矩阵。
- `npm run test:generator`：覆盖 ClassDB/API dump 白名单 registry。
- `npm run test:ui-scene-resource-local`：覆盖第二个非篮球商业样例。
```

- [ ] **Step 2: 阶段回归**

运行：

```powershell
npm run test:godot-commercial-api
npm run test:godot-commercial-api-boundary
npm run test:ui-scene-resource-local
npm run test:generator
npm run test:godot-api
npm run test:exports
npm run test:editor-ts-host-protocol
npm run test:editor-ts-host-node
npm run test:godot-editor-ts-host
npm run test:basketball-local-ts-first
npm run test:puerts-basketball-port
npm run test:godot-basketball
```

期望：全部 PASS。

- [ ] **Step 3: 微信远程资源回归**

运行：

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-remote-assets
```

期望：PASS。

- [ ] **Step 4: 提交文档并推送**

运行：

```powershell
git add docs/project/puerts-basketball-godot-migration.md docs/superpowers/specs/2026-05-28-godot-puerts-like-full-api-design.md
git commit -m "docs: record puerts like godot commercial api mvp"
git diff --check
git status --short --branch
git push origin main:master
```

期望：推送成功。

## 自查

- Spec coverage: Task 1 锁矩阵和边界；Task 2 做商业核心 facade；Task 3 补 Godot PAPI headless；Task 4 做生成器白名单路线；Task 5 做第二样例；Task 6 收敛 Basketball facade 边界；Task 7 做文档和回归。
- Placeholder scan: 本计划没有未填内容或跨任务省略写法；每个任务都有具体文件、命令、期望结果和提交点。
- Type consistency: 统一使用 `createGodotCommercialApi`、`NodeRef`、`ResourceRef`、`PackedSceneRef`、`SceneTreeRef`、`SignalRef`、`test:godot-commercial-api`、`test:ui-scene-resource-local`。
