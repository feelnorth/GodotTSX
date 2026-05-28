# Godot Editor TS Host Commercial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建设 Godot 编辑器/本地可用的 TS-first 商业运行时 MVP，让 TypeScript 在编辑器内驱动 Godot 场景、对象、信号和 Basketball 样板玩法。

**Architecture:** 先用静态防回退和 API 矩阵测试钉住商业边界，再把 behaviour event、PAPI、Variant、runtime log 协议抽到 `js-core`。随后实现本机 Node TS Host 与 Godot TCP 客户端，最后让 Basketball 在 `editor_ts_first_enabled=true` 下通过编辑器 TS Host 跑通，不退回 GDScript 玩法。

**Tech Stack:** TypeScript/Node.js、Godot 4 GDScript、TCP newline JSON protocol、PAPI/Variant/ObjectRef、Superpowers 中文文档。

---

## 文件结构

- Create: `docs/project/godot-editor-ts-host-api-matrix.md`
  - 记录第一阶段商业 API 面、验收命令和当前覆盖状态。
- Create: `tests/editor-ts-host-boundary-regression.cjs`
  - 静态防回退：`js-core`、`BridgeRuntime.gd`、平台层不得依赖 Basketball 特判。
- Modify: `package.json`
  - 增加 `test:editor-ts-host-boundary`、`test:editor-ts-host-protocol`、`test:editor-ts-host-node`、`test:godot-editor-ts-host`。
- Create: `js-core/editor-ts-host-protocol.ts`
  - 定义编辑器 TS Host 的 JSON message、runtime log、fatal、API request/result 类型和校验函数。
- Create: `js-core/behaviour-runtime.ts`
  - 从篮球专属 `Base/godot.ts` 中抽出通用 `GodotJsBehaviourHost`、`GodotObjectRef`、input context 和 event dispatch 语义。
- Modify: `js-core/index.ts`
  - 导出新增协议和 behaviour runtime。
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
  - 改为复用 `js-core` 通用 behaviour runtime 语义，保留 Basketball 类型别名和 helper。
- Modify: `sample-game/puerts-basketball/entry.ts`
  - 使用通用 host factory 接入。
- Create: `tests/editor-ts-host-protocol-regression.mjs`
  - 验证协议校验、ObjectRef、behaviour runtime、input event、fatal/error 结构。
- Create: `tools/editor-ts-host/editor-ts-host.cjs`
  - 本机 Node TS Host 进程，监听 TCP，加载编译后的 TS bundle，接收 Godot event，发起 PAPI request。
- Create: `tests/editor-ts-host-node-regression.mjs`
  - 用本机 mock Godot TCP client 验证 Node TS Host 能 start/update/trigger，并通过 PAPI request 驱动 mock Godot。
- Create: `godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd`
  - Godot 本地 TCP 客户端，连接 Node TS Host，发送 behaviour event，接收 PAPI request 并调用 `BridgeRuntime.dispatch()`。
- Modify: `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
  - 注册 editor host client 状态、转发 `godot.signal`、暴露 runtime snapshot。
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
  - 本地 TS-first 模式下优先发送到 editor TS Host；不可用时明确失败，不 silent fallback。
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
  - 使用 editor TS Host 状态作为 `editor_ts_first_enabled` 的商业验收边界。
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
  - 增加 `EditorTsHostClient` 节点，默认关闭自动连接，由测试或环境变量启用。
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
  - 增加编辑器 TS Host smoke：TS start 生成球、TS touch/update 发球、TS trigger 计分。
- Create: `tests/run-godot-editor-ts-host-validation.cjs`
  - 启动 Node TS Host，运行 Godot headless，关闭进程并校验日志。
- Modify: `docs/project/puerts-basketball-godot-migration.md`
  - 记录编辑器 TS Host MVP 状态和验收命令。
- Modify: `docs/superpowers/specs/2026-05-28-godot-editor-ts-host-commercial-design.md`
  - 补充实施后的完成记录。

## Task 1: 商业边界与 API 矩阵防回退

**Files:**
- Create: `docs/project/godot-editor-ts-host-api-matrix.md`
- Create: `tests/editor-ts-host-boundary-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 创建 API 矩阵文档**

创建 `docs/project/godot-editor-ts-host-api-matrix.md`：

```md
# Godot 编辑器 TS Host API 矩阵

## 第一阶段商业 API 面

| 能力 | PAPI | 状态 | 验收命令 |
| --- | --- | --- | --- |
| 节点获取 | `papi.node.get` | required | `npm run test:editor-ts-host-protocol`、`npm run test:godot-editor-ts-host` |
| 子/父节点 | `papi.node.get_child`、`papi.node.get_parent` | required | `npm run test:godot-editor-ts-host` |
| 对象属性 | `papi.object.get`、`papi.object.set` | required | `npm run test:editor-ts-host-protocol`、`npm run test:godot-editor-ts-host` |
| 对象方法 | `papi.object.call` | required | `npm run test:editor-ts-host-protocol`、`npm run test:godot-editor-ts-host` |
| 对象有效性 | `papi.object.is_valid`、`papi.object.release` | required | `npm run test:editor-ts-host-protocol` |
| 信号 | `papi.signal.connect`、`papi.signal.disconnect` | required | `npm run test:godot-editor-ts-host` |
| 资源 | `papi.resource.load` | required | `npm run test:godot-editor-ts-host` |
| 场景实例化 | `papi.scene.instantiate` | required | `npm run test:godot-editor-ts-host` |
| 场景切换 | `papi.scene.change_to_file`、`papi.scene.reload_current` | required | `npm run test:godot-editor-ts-host` |
| 单例 | `papi.singleton.get` | required | `npm run test:godot-editor-ts-host` |
| Variant | Vector2/3/4、Color、Quaternion、Basis、Transform、Array、Dictionary、ObjectRef | required | `npm run test:editor-ts-host-protocol` |
| 错误 | `ok=false`、`errorCode`、`details` | required | `npm run test:editor-ts-host-protocol` |

## 商业边界

- `js-core/` 不允许依赖 `sample-game/puerts-basketball`。
- `BridgeRuntime.gd` 不允许出现 Basketball 专属分支。
- 微信平台层不允许实现 Basketball 玩法。
- Basketball 只能作为验收样板，不能定义通用 runtime 架构。
```

- [ ] **Step 2: 写静态失败测试**

创建 `tests/editor-ts-host-boundary-regression.cjs`：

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

function walk(dir) {
  const absolute = path.join(root, dir);
  const result = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(dir, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      result.push(...walk(relative));
    } else {
      result.push(relative);
    }
  }
  return result;
}

const matrix = read("docs/project/godot-editor-ts-host-api-matrix.md");
for (const token of [
  "papi.node.get",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.signal.connect",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.singleton.get",
  "Vector3",
  "ok=false",
]) {
  assert.ok(matrix.includes(token), `API matrix must document ${token}.`);
}

for (const file of walk("js-core")) {
  const source = read(file);
  assert.doesNotMatch(source, /puerts-basketball|JSGameManager|JSBallBehaviour|Basketball/i, `${file} must not depend on Basketball sample code.`);
}

const bridgeRuntime = read("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd");
assert.doesNotMatch(bridgeRuntime, /Basketball|basketball|shoot_ball|record_score|record_prescore/, "BridgeRuntime.gd must remain game-agnostic.");

const packageTool = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.doesNotMatch(packageTool, /method:\s*["']shoot_ball["']|method:\s*["']record_score["']|method:\s*["']record_prescore["']/, "WeChat package runtime must not implement Basketball gameplay shortcuts.");

console.log("Editor TS Host commercial boundary regression passed.");
```

- [ ] **Step 3: 运行红灯**

Run:

```powershell
node tests/editor-ts-host-boundary-regression.cjs
```

Expected: FAIL。当前 `js-core` 还没有新增通用 runtime，矩阵文档刚创建后可能通过；如果失败原因来自 `BridgeRuntime.gd` 出现 Basketball 字符串，保留红灯，后续任务修正或收窄扫描到真实特判。

- [ ] **Step 4: 增加 npm 脚本**

在 `package.json` scripts 中加入：

```json
"test:editor-ts-host-boundary": "node tests/editor-ts-host-boundary-regression.cjs"
```

- [ ] **Step 5: 绿灯并提交**

若 Step 3 只因误扫注释或文档字符串失败，改测试为只扫描运行时代码段；不得放宽 `js-core` 依赖 Basketball 的断言。

Run:

```powershell
npm run test:editor-ts-host-boundary
```

Expected: PASS。

Commit:

```powershell
git add docs/project/godot-editor-ts-host-api-matrix.md tests/editor-ts-host-boundary-regression.cjs package.json
git commit -m "test: add editor ts host commercial boundaries"
```

## Task 2: 抽出通用 behaviour runtime 和 TS Host 协议

**Files:**
- Create: `js-core/editor-ts-host-protocol.ts`
- Create: `js-core/behaviour-runtime.ts`
- Modify: `js-core/index.ts`
- Modify: `sample-game/puerts-basketball/Base/godot.ts`
- Modify: `sample-game/puerts-basketball/entry.ts`
- Create: `tests/editor-ts-host-protocol-regression.mjs`
- Modify: `package.json`

- [ ] **Step 1: 写协议和 runtime 失败测试**

创建 `tests/editor-ts-host-protocol-regression.mjs`：

```js
import assert from "node:assert/strict";

import {
  createEditorTsHostMessage,
  isEditorTsHostMessage,
  validateEditorTsHostMessage,
  GodotJsBehaviourHost,
  GodotObjectRef,
  toGodotVariant,
  vector3,
} from "../dist/js-core/index.js";

const eventMessage = createEditorTsHostMessage("behaviour_event", {
  event: {
    type: "godot.behaviour.start",
    payload: {
      className: "ProbeBehaviour",
      handle: "probe",
      object: { __godotType: "ObjectRef", handle: "probe", className: "Node" },
    },
  },
});
assert.equal(isEditorTsHostMessage(eventMessage), true);
assert.deepEqual(validateEditorTsHostMessage(eventMessage), []);
assert.deepEqual(validateEditorTsHostMessage({ type: "api_call", id: "", payload: {} }), ["message.id is required"]);

assert.deepEqual(vector3(1, 2, 3), { __godotType: "Vector3", x: 1, y: 2, z: 3 });
assert.deepEqual(toGodotVariant({ velocity: vector3(1, 2, 3) }), {
  velocity: { __godotType: "Vector3", x: 1, y: 2, z: 3 },
});

const calls = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    return { ok: true };
  },
};
const events = [];
const host = new GodotJsBehaviourHost({
  ProbeBehaviour(object, context) {
    return {
      Start() {
        context.recordEvent?.("probe-started", object.toVariant());
      },
      Update(delta) {
        context.recordEvent?.("probe-updated", { delta });
      },
      OnTriggerEnter(other) {
        return object.call("touch", [other]);
      },
    };
  },
}, bridge, {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});

await host.dispatchEvent(eventMessage.payload.event);
await host.dispatchEvent({ type: "wechat.touch_start", payload: { touches: [{ identifier: 1 }] } });
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "probe", delta: 0.016 } });
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "probe",
    other: { __godotType: "ObjectRef", handle: "trigger", className: "Area3D" },
  },
});

assert.equal(host.snapshot.instanceCount, 1);
assert.equal(host.context.input.touchCount, 1);
assert.deepEqual(events.map(event => event.type), ["probe-started", "probe-updated"]);
assert.equal(calls[0].op, "papi.object.call");
assert.equal(calls[0].params.method, "touch");
assert.equal(new GodotObjectRef(bridge, "node", "Node").toVariant().handle, "node");

console.log("Editor TS Host protocol regression passed.");
```

- [ ] **Step 2: 运行红灯**

Run:

```powershell
npm run build
node tests/editor-ts-host-protocol-regression.mjs
```

Expected: FAIL，错误包含新增 export 不存在。

- [ ] **Step 3: 实现 `js-core/editor-ts-host-protocol.ts`**

创建文件：

```ts
import type { GodotVariantInput } from "./behaviour-runtime.js";

export type EditorTsHostMessageType =
  | "behaviour_event"
  | "api_call"
  | "api_batch"
  | "api_result"
  | "godot.signal"
  | "runtime_log"
  | "fatal";

export interface EditorTsHostMessage<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string;
  readonly type: EditorTsHostMessageType;
  readonly payload: TPayload;
  readonly timestamp: number;
}

export interface EditorTsHostBehaviourEventPayload {
  readonly event: {
    readonly type: string;
    readonly payload?: Record<string, GodotVariantInput | unknown>;
  };
}

let nextMessageId = 1;

export function createEditorTsHostMessage<TPayload extends Record<string, unknown>>(
  type: EditorTsHostMessageType,
  payload: TPayload,
): EditorTsHostMessage<TPayload> {
  const id = `editor-ts-host-${nextMessageId}`;
  nextMessageId += 1;
  return {
    id,
    type,
    payload,
    timestamp: Date.now(),
  };
}

export function isEditorTsHostMessage(value: unknown): value is EditorTsHostMessage {
  return validateEditorTsHostMessage(value).length === 0;
}

export function validateEditorTsHostMessage(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== "object") {
    return ["message must be an object"];
  }
  const message = value as Partial<EditorTsHostMessage>;
  if (typeof message.id !== "string" || message.id.length === 0) {
    errors.push("message.id is required");
  }
  if (!isMessageType(message.type)) {
    errors.push("message.type is invalid");
  }
  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    errors.push("message.payload must be an object");
  }
  if (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp)) {
    errors.push("message.timestamp must be a finite number");
  }
  return errors;
}

function isMessageType(value: unknown): value is EditorTsHostMessageType {
  return (
    value === "behaviour_event" ||
    value === "api_call" ||
    value === "api_batch" ||
    value === "api_result" ||
    value === "godot.signal" ||
    value === "runtime_log" ||
    value === "fatal"
  );
}
```

- [ ] **Step 4: 实现 `js-core/behaviour-runtime.ts`**

从 `sample-game/puerts-basketball/Base/godot.ts` 迁移通用类型和类：`GodotVariant`、`GodotVariantInput`、`GodotVector3`、`GodotObjectHandle`、`GodotBridge`、`GodotBehaviourEvent`、`GodotJsBehaviourInstance`、`GodotJsBehaviourFactory`、`GodotJsBehaviourHost`、`GodotObjectRef`、`createDefaultGodotBehaviourContext()`、`wrapGodotObject()`、`vector3()`、`toGodotVariant()`。

关键差异：

```ts
export interface GodotBehaviourInputState {
  mouseDown: boolean;
  mouseUp: boolean;
  touchCount: number;
}

export interface GodotBehaviourContext {
  readonly bridge: GodotBridge;
  readonly input: GodotBehaviourInputState;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}

export class GodotJsBehaviourHost {
  // constructor and dispatchEvent semantics match the current Basketball Base/godot.ts host.

  get context(): GodotBehaviourContext {
    return this.runtimeContext;
  }
}
```

`GodotJsBehaviourHost` 内部字段用 `runtimeContext`，避免与 getter 同名。

- [ ] **Step 5: 修改导出和篮球 facade**

`js-core/index.ts` 增加：

```ts
export * from "./behaviour-runtime.js";
export * from "./editor-ts-host-protocol.js";
```

`sample-game/puerts-basketball/Base/godot.ts` 改为：

```ts
export {
  GodotJsBehaviourHost,
  GodotObjectRef,
  createDefaultGodotBehaviourContext as createDefaultBasketballContext,
  toGodotVariant,
  vector3,
  wrapGodotObject,
} from "../../../js-core/behaviour-runtime";

export type {
  GodotBehaviourContext as GodotBasketballContext,
  GodotBehaviourEvent,
  GodotBehaviourInputState as GodotBasketballInputState,
  GodotBridge,
  GodotJsBehaviourFactory,
  GodotJsBehaviourFactoryMap,
  GodotJsBehaviourInstance,
  GodotObjectHandle,
  GodotVariant,
  GodotVariantInput,
  GodotVector3,
} from "../../../js-core/behaviour-runtime";
```

若 TypeScript path 解析不允许跨 root import，改为复制通用 runtime 到 `sample-game/puerts-basketball/Base/godot.ts` 并在计划后续任务中统一打包。优先尝试复用 `js-core`。

- [ ] **Step 6: 运行绿灯**

Run:

```powershell
npm run build
node tests/editor-ts-host-protocol-regression.mjs
npm run test:puerts-basketball-port
npm run test:basketball-local-ts-first
```

Expected: all PASS。

- [ ] **Step 7: 增加 npm 脚本并提交**

`package.json` scripts 增加：

```json
"test:editor-ts-host-protocol": "npm run build && node tests/editor-ts-host-protocol-regression.mjs"
```

Run:

```powershell
npm run test:editor-ts-host-protocol
```

Expected: PASS。

Commit:

```powershell
git add js-core/editor-ts-host-protocol.ts js-core/behaviour-runtime.ts js-core/index.ts sample-game/puerts-basketball/Base/godot.ts sample-game/puerts-basketball/entry.ts tests/editor-ts-host-protocol-regression.mjs package.json
git commit -m "feat: add generic editor ts host protocol"
```

## Task 3: Node 编辑器 TS Host 进程

**Files:**
- Create: `tools/editor-ts-host/editor-ts-host.cjs`
- Create: `tests/editor-ts-host-node-regression.mjs`
- Modify: `package.json`

- [ ] **Step 1: 写 Node Host 端到端失败测试**

创建 `tests/editor-ts-host-node-regression.mjs`。测试启动 `tools/editor-ts-host/editor-ts-host.cjs`，用 TCP mock Godot 发送 behaviour event，并响应 Host 发来的 PAPI 请求：

```js
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const outputDir = path.join(root, ".generated-checks", "editor-ts-host-node", "bundle");

fs.rmSync(path.dirname(outputDir), { recursive: true, force: true });
buildMiniGameJsResources({ root, sourceDir: "sample-game/puerts-basketball", outputDir });
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const port = 19081;
const hostProcess = childProcess.spawn(process.execPath, [
  "tools/editor-ts-host/editor-ts-host.cjs",
  "--bundle",
  path.join(outputDir, "entry.js"),
  "--port",
  String(port),
], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });

let stdout = "";
let stderr = "";
hostProcess.stdout.on("data", chunk => { stdout += chunk; });
hostProcess.stderr.on("data", chunk => { stderr += chunk; });

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

for (let i = 0; i < 50 && !stdout.includes("editor-ts-host-listening"); i += 1) {
  await wait(100);
}
assert.match(stdout, /editor-ts-host-listening/);

const socket = net.createConnection({ port, host: "127.0.0.1" });
socket.setEncoding("utf8");
const received = [];
let buffer = "";
socket.on("data", chunk => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      received.push(JSON.parse(line));
    }
    newline = buffer.indexOf("\n");
  }
});

await new Promise(resolve => socket.once("connect", resolve));

function send(message) {
  socket.write(`${JSON.stringify(message)}\n`);
}

function reply(request, value = null) {
  send({
    id: `${request.id}:result`,
    type: "api_result",
    timestamp: Date.now(),
    payload: {
      requestId: request.id,
      ok: true,
      value,
    },
  });
}

send({
  id: "start-manager",
  type: "behaviour_event",
  timestamp: Date.now(),
  payload: {
    event: {
      type: "godot.behaviour.start",
      payload: {
        className: "JSGameManager",
        handle: "basketball_manager",
        object: { __godotType: "ObjectRef", handle: "basketball_manager", className: "BasketballGameManager" },
      },
    },
  },
});

for (let i = 0; i < 50 && !received.some(message => message.type === "api_call"); i += 1) {
  await wait(100);
}
const spawnRequest = received.find(message => message.type === "api_call" && message.payload.op === "papi.object.call");
assert.equal(spawnRequest.payload.params.method, "spawn_ball");
reply(spawnRequest, { __godotType: "ObjectRef", handle: "basketball_ball_1", className: "RigidBody3D" });

for (let i = 0; i < 50 && !received.some(message => message.type === "api_call" && message.payload.op === "papi.object.set"); i += 1) {
  await wait(100);
}
assert.ok(received.some(message => message.type === "runtime_log" && message.payload.event === "basketball-ts-ball-spawned"));

socket.end();
hostProcess.kill();
assert.equal(hostProcess.killed, true);
assert.equal(stderr, "");

console.log("Editor TS Host node regression passed.");
```

- [ ] **Step 2: 运行红灯**

Run:

```powershell
node tests/editor-ts-host-node-regression.mjs
```

Expected: FAIL，`tools/editor-ts-host/editor-ts-host.cjs` 不存在。

- [ ] **Step 3: 实现 Node TS Host**

创建 `tools/editor-ts-host/editor-ts-host.cjs`。核心要求：

```js
#!/usr/bin/env node
"use strict";

const net = require("net");
const path = require("path");

function parseArgs(argv) {
  const result = { host: "127.0.0.1", port: 19080, bundle: "" };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--host") result.host = argv[++i];
    else if (argv[i] === "--port") result.port = Number(argv[++i]);
    else if (argv[i] === "--bundle") result.bundle = argv[++i];
  }
  if (!result.bundle) {
    throw new Error("--bundle is required");
  }
  return result;
}

function createBridge(socket, pending) {
  return {
    call(op, params) {
      const id = `api-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      socket.write(`${JSON.stringify({ id, type: "api_call", timestamp: Date.now(), payload: { op, params } })}\n`);
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
    },
  };
}

function writeLog(socket, level, event, detail) {
  socket.write(`${JSON.stringify({ id: `log-${Date.now()}`, type: "runtime_log", timestamp: Date.now(), payload: { level, event, detail } })}\n`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const bundlePath = path.resolve(options.bundle);
  const entry = require(bundlePath);
  if (typeof entry.createGodotJsBehaviourHost !== "function") {
    throw new Error("bundle must export createGodotJsBehaviourHost");
  }
  const server = net.createServer(socket => {
    socket.setEncoding("utf8");
    const pending = new Map();
    const bridge = createBridge(socket, pending);
    const host = entry.createGodotJsBehaviourHost(bridge, {
      bridge,
      input: { mouseDown: false, mouseUp: false, touchCount: 0 },
      now: () => Date.now(),
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      recordEvent(type, detail) {
        writeLog(socket, "info", type, detail);
      },
    });
    let buffer = "";
    socket.on("data", chunk => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) void handleMessage(line, host, pending, socket);
        newline = buffer.indexOf("\n");
      }
    });
  });
  server.listen(options.port, options.host, () => {
    console.log(`editor-ts-host-listening ${options.host}:${options.port}`);
  });
}

async function handleMessage(line, host, pending, socket) {
  try {
    const message = JSON.parse(line);
    if (message.type === "api_result") {
      const requestId = message.payload && message.payload.requestId;
      const waiter = pending.get(requestId);
      if (waiter) {
        pending.delete(requestId);
        if (message.payload.ok) waiter.resolve(message.payload.value);
        else waiter.reject(new Error(message.payload.error || "api_result_failed"));
      }
      return;
    }
    if (message.type === "behaviour_event") {
      const result = await host.dispatchEvent(message.payload.event);
      socket.write(`${JSON.stringify({ id: `${message.id}:result`, type: "runtime_log", timestamp: Date.now(), payload: { level: "debug", event: "behaviour-event-dispatched", detail: result } })}\n`);
    }
  } catch (error) {
    socket.write(`${JSON.stringify({ id: `fatal-${Date.now()}`, type: "fatal", timestamp: Date.now(), payload: { message: error.message, stack: error.stack } })}\n`);
  }
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
```

- [ ] **Step 4: 运行绿灯并加脚本**

Run:

```powershell
node tests/editor-ts-host-node-regression.mjs
```

Expected: PASS。

`package.json` scripts 增加：

```json
"test:editor-ts-host-node": "npm run build && node tests/editor-ts-host-node-regression.mjs"
```

Run:

```powershell
npm run test:editor-ts-host-node
```

Expected: PASS。

- [ ] **Step 5: 提交**

```powershell
git add tools/editor-ts-host/editor-ts-host.cjs tests/editor-ts-host-node-regression.mjs package.json
git commit -m "feat: add node editor ts host"
```

## Task 4: Godot EditorTsHostClient TCP 客户端

**Files:**
- Create: `godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd`
- Modify: `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
- Modify: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`
- Create: `tests/godot-editor-ts-host-client-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写静态失败测试**

创建 `tests/godot-editor-ts-host-client-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const clientSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd"), "utf8");
const bridgeSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"), "utf8");
const sceneSource = fs.readFileSync(path.join(root, "godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn"), "utf8");

assert.match(clientSource, /class_name EditorTsHostClient/);
assert.match(clientSource, /StreamPeerTCP/);
assert.match(clientSource, /send_behaviour_event/);
assert.match(clientSource, /api_call/);
assert.match(clientSource, /api_result/);
assert.match(clientSource, /runtime_log/);
assert.match(clientSource, /fatal/);
assert.match(bridgeSource, /editor_ts_host_client_path/);
assert.match(bridgeSource, /get_editor_ts_host_snapshot/);
assert.match(sceneSource, /EditorTsHostClient/);

console.log("Godot Editor TS Host client static regression passed.");
```

- [ ] **Step 2: 运行红灯**

Run:

```powershell
node tests/godot-editor-ts-host-client-regression.cjs
```

Expected: FAIL，客户端文件不存在。

- [ ] **Step 3: 实现 `editor_ts_host_client.gd`**

创建脚本，核心接口必须包含：

```gdscript
extends Node
class_name EditorTsHostClient

signal connected_to_host()
signal disconnected_from_host()
signal runtime_log(level: String, event: String, detail: Dictionary)
signal fatal_error(message: String, detail: Dictionary)

@export var host := "127.0.0.1"
@export var port := 19080
@export var auto_connect := false
@export var bridge_runtime_path: NodePath = NodePath("../BridgeRuntime")

var _tcp := StreamPeerTCP.new()
var _bridge: Object
var _buffer := ""
var _connected := false
var _pending_messages: Array[Dictionary] = []

func _ready() -> void:
	_bridge = get_node_or_null(bridge_runtime_path)
	if auto_connect or OS.get_environment("JSBRADGE_EDITOR_TS_HOST_ENABLED") == "1":
		connect_to_host()

func _process(_delta: float) -> void:
	if not _connected:
		return
	_tcp.poll()
	if _tcp.get_status() != StreamPeerTCP.STATUS_CONNECTED:
		_connected = false
		disconnected_from_host.emit()
		return
	var available := _tcp.get_available_bytes()
	if available > 0:
		_buffer += _tcp.get_utf8_string(available)
		_drain_lines()

func connect_to_host() -> void:
	var err := _tcp.connect_to_host(host, port)
	if err != OK:
		fatal_error.emit("editor_ts_host_connect_failed", { "error": err })
		return
	_connected = true
	connected_to_host.emit()

func is_connected_to_host() -> bool:
	return _connected

func send_behaviour_event(event_type: String, payload: Dictionary) -> void:
	_send({
		"id": "godot-event-%d" % Time.get_ticks_msec(),
		"type": "behaviour_event",
		"timestamp": Time.get_ticks_msec(),
		"payload": {
			"event": {
				"type": event_type,
				"payload": payload
			}
		}
	})

func get_snapshot() -> Dictionary:
	return {
		"connected": _connected,
		"host": host,
		"port": port,
		"pendingMessageCount": _pending_messages.size()
	}
```

`_drain_lines()` 解析 JSON 行；收到 `api_call` 时调用 `_bridge.dispatch({ "type": "api_call", "payload": message.payload })`，再发送 `api_result`；收到 `runtime_log` 发信号；收到 `fatal` 发 `fatal_error`。

- [ ] **Step 4: 修改 BridgeRuntime 和场景**

`BridgeRuntime.gd` 增加：

```gdscript
@export var editor_ts_host_client_path: NodePath = NodePath("../EditorTsHostClient")

func get_editor_ts_host_snapshot() -> Dictionary:
	var client := get_node_or_null(editor_ts_host_client_path)
	if client != null and client.has_method("get_snapshot"):
		return client.get_snapshot()
	return {
		"connected": false,
		"missing": true
	}
```

`basketball_demo.tscn` 增加节点：

```ini
[node name="EditorTsHostClient" type="Node" parent="."]
script = ExtResource("...editor_ts_host_client.gd...")
auto_connect = false
bridge_runtime_path = NodePath("../BridgeRuntime")
```

按现有 `.tscn` ext resource 风格加入，不手写重复 id；如果手动编辑风险高，使用 Godot headless 场景保存脚本生成。

- [ ] **Step 5: 绿灯、脚本、提交**

Run:

```powershell
node tests/godot-editor-ts-host-client-regression.cjs
npm run test:godot-basketball
```

Expected: PASS。

`package.json` 增加：

```json
"test:godot-editor-ts-host-client": "node tests/godot-editor-ts-host-client-regression.cjs"
```

Commit:

```powershell
git add godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn tests/godot-editor-ts-host-client-regression.cjs package.json
git commit -m "feat: add godot editor ts host client"
```

## Task 5: JsBehaviourHost 接入 EditorTsHostClient

**Files:**
- Modify: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `tests/godot-basketball-review-regression.cjs`

- [ ] **Step 1: 写静态红灯**

在 `tests/godot-basketball-review-regression.cjs` 增加：

```js
const behaviourHostSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "scripts", "bridge", "js_behaviour_host.gd"),
  "utf8",
);
assert.match(
  behaviourHostSource,
  /editor_ts_host_client_path/,
  "JsBehaviourHost must expose an editor TS host client path.",
);
assert.match(
  behaviourHostSource,
  /send_behaviour_event/,
  "JsBehaviourHost must send behaviour events to EditorTsHostClient in local TS-first mode.",
);
assert.match(
  behaviourHostSource,
  /editor_ts_host_required/,
  "JsBehaviourHost must fail explicitly when editor TS host is required but unavailable.",
);
```

Run:

```powershell
npm run test:godot-basketball-review-regression
```

Expected: FAIL。

- [ ] **Step 2: 修改 JsBehaviourHost**

增加 exports：

```gdscript
@export var editor_ts_host_client_path: NodePath = NodePath("../EditorTsHostClient")
@export var editor_ts_host_required := false
```

增加成员：

```gdscript
var _editor_ts_host: Object
var _editor_ts_host_failed := false
```

`_start_behaviour_host()` 中解析：

```gdscript
_editor_ts_host = get_node_or_null(editor_ts_host_client_path)
if editor_ts_host_required and (_editor_ts_host == null or not _editor_ts_host.has_method("send_behaviour_event")):
	_editor_ts_host_failed = true
	push_error("editor_ts_host_required")
	return
```

`_emit_behaviour_event()` 里优先：

```gdscript
if _editor_ts_host != null and _editor_ts_host.has_method("send_behaviour_event"):
	_editor_ts_host.send_behaviour_event(event_type, payload)
	return
if editor_ts_host_required:
	_editor_ts_host_failed = true
	push_error("editor_ts_host_required")
	return
```

保留原本 web event fallback 给微信使用。

- [ ] **Step 3: 增加 headless 边界断言**

在 `headless_basketball_validation.gd` 中加：

```gdscript
var editor_host_client := scene.get_node_or_null("EditorTsHostClient")
_check(editor_host_client != null, "basketball_editor_ts_host_client_exists")
if editor_host_client != null and editor_host_client.has_method("get_snapshot"):
	var editor_host_snapshot: Dictionary = editor_host_client.get_snapshot()
	_check(editor_host_snapshot.has("connected"), "basketball_editor_ts_host_snapshot_has_connected")
```

- [ ] **Step 4: 运行绿灯并提交**

Run:

```powershell
npm run test:godot-basketball-review-regression
npm run test:godot-basketball
```

Expected: both PASS。

Commit:

```powershell
git add godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd godot-js-bridge-demo/tests/headless_basketball_validation.gd tests/godot-basketball-review-regression.cjs
git commit -m "feat: route behaviour events to editor ts host"
```

## Task 6: Godot 编辑器 TS Host 篮球验收

**Files:**
- Create: `tests/run-godot-editor-ts-host-validation.cjs`
- Modify: `godot-js-bridge-demo/tests/headless_basketball_validation.gd`
- Modify: `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
- Modify: `package.json`

- [ ] **Step 1: 写集成 runner**

创建 `tests/run-godot-editor-ts-host-validation.cjs`：

```js
#!/usr/bin/env node
"use strict";

const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, ".generated-checks", "godot-editor-ts-host", "bundle");
fs.rmSync(path.dirname(outputDir), { recursive: true, force: true });
buildMiniGameJsResources({ root, sourceDir: "sample-game/puerts-basketball", outputDir });
fs.writeFileSync(path.join(outputDir, "package.json"), JSON.stringify({ type: "commonjs" }), "utf8");

const port = 19082;
const host = childProcess.spawn(process.execPath, [
  "tools/editor-ts-host/editor-ts-host.cjs",
  "--bundle",
  path.join(outputDir, "entry.js"),
  "--port",
  String(port),
], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });

let stdout = "";
let stderr = "";
host.stdout.on("data", chunk => { stdout += chunk; });
host.stderr.on("data", chunk => { stderr += chunk; });

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

(async () => {
  for (let i = 0; i < 60 && !stdout.includes("editor-ts-host-listening"); i += 1) {
    await wait(100);
  }
  if (!stdout.includes("editor-ts-host-listening")) {
    throw new Error(`Editor TS Host did not start.\nstdout=${stdout}\nstderr=${stderr}`);
  }
  const env = {
    ...process.env,
    JSBRADGE_EDITOR_TS_HOST_ENABLED: "1",
    JSBRADGE_EDITOR_TS_HOST_PORT: String(port),
    JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION: "1",
  };
  const result = childProcess.spawnSync("node", ["tests/run-godot-basketball-validation.cjs"], {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 180000,
  });
  host.kill();
  if (result.status !== 0) {
    throw new Error(`Godot editor TS Host validation failed.\nstdout=${result.stdout}\nstderr=${result.stderr}`);
  }
  if (!result.stdout.includes("basketball_editor_ts_host_connected")) {
    throw new Error("Godot validation did not prove editor TS Host connection.");
  }
  if (!result.stdout.includes("basketball_editor_ts_host_ts_spawned_ball")) {
    throw new Error("Godot validation did not prove TS spawned Basketball ball.");
  }
  console.log("Godot editor TS Host validation passed.");
})().catch(error => {
  host.kill();
  console.error(error.stack || error.message);
  process.exit(1);
});
```

- [ ] **Step 2: 运行红灯**

Run:

```powershell
node tests/run-godot-editor-ts-host-validation.cjs
```

Expected: FAIL，Godot headless 尚未按环境变量连接 Editor TS Host 或缺验收断言。

- [ ] **Step 3: Godot 侧启用环境变量**

`EditorTsHostClient.gd` 中读取：

```gdscript
if OS.get_environment("JSBRADGE_EDITOR_TS_HOST_PORT") != "":
	port = int(OS.get_environment("JSBRADGE_EDITOR_TS_HOST_PORT"))
```

`basketball_game_manager.gd` 或场景初始化中，当 `JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION=1`：

```gdscript
editor_ts_first_enabled = true
```

并确保 `JSGameManagerHost.editor_ts_host_required=true`。

- [ ] **Step 4: headless 增加 TS Host 验收**

在 `headless_basketball_validation.gd` 中，当 `JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION=1`：

```gdscript
var editor_host := scene.get_node_or_null("EditorTsHostClient")
_check(editor_host != null, "basketball_editor_ts_host_client_exists")
for frame in range(60):
	await process_frame
	if editor_host != null and editor_host.has_method("is_connected_to_host") and editor_host.is_connected_to_host():
		break
_check(editor_host != null and editor_host.has_method("is_connected_to_host") and editor_host.is_connected_to_host(), "basketball_editor_ts_host_connected")
for frame in range(120):
	await process_frame
	var ts_state = manager.get_game_state()
	if ts_state.get("hasBall") == true:
		break
var editor_ts_state = manager.get_game_state()
_check(editor_ts_state.get("hasBall") == true, "basketball_editor_ts_host_ts_spawned_ball")
```

后续可继续加 touch/update/score，但本任务至少先证明 TS Host 连接和 TS Start 生成球。

- [ ] **Step 5: 绿灯、脚本、提交**

Run:

```powershell
node tests/run-godot-editor-ts-host-validation.cjs
```

Expected: PASS。

`package.json` 增加：

```json
"test:godot-editor-ts-host": "npm run build && node tests/run-godot-editor-ts-host-validation.cjs"
```

Run:

```powershell
npm run test:godot-editor-ts-host
```

Expected: PASS。

Commit:

```powershell
git add tests/run-godot-editor-ts-host-validation.cjs godot-js-bridge-demo/tests/headless_basketball_validation.gd godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd godot-js-bridge-demo/scripts/bridge/editor_ts_host_client.gd package.json
git commit -m "test: validate basketball editor ts host"
```

## Task 7: 文档、全量回归与推送

**Files:**
- Modify: `docs/project/puerts-basketball-godot-migration.md`
- Modify: `docs/superpowers/specs/2026-05-28-godot-editor-ts-host-commercial-design.md`

- [ ] **Step 1: 更新文档**

在 `docs/project/puerts-basketball-godot-migration.md` 增加：

```md
## Godot 编辑器 TS Host 商业 MVP

截至 2026-05-28，项目新增 Godot 编辑器/本地 TS Host MVP：Godot 可连接本机 Node TS Host，把 `JsBehaviourHost` 生命周期事件发送给同一份 Puerts-style TS bundle，并允许 TS 通过 PAPI 调回 Godot 对象。Basketball 编辑器 TS-first 验收由 `npm run test:godot-editor-ts-host` 提供。

该阶段仍不是完整 Puerts API 兼容层；当前完成的是商业主干 MVP，包括 ObjectRef、Variant、PAPI、behaviour event、runtime log 和 Basketball 样板链路。后续需要继续扩 API 矩阵、增加第二商业样例和真机性能验收。
```

在 spec 完成定义下增加实施记录：

```md
## 实施记录

- `npm run test:editor-ts-host-boundary`：覆盖商业边界和防 Basketball 特判。
- `npm run test:editor-ts-host-protocol`：覆盖通用 behaviour runtime、ObjectRef、Variant 和协议校验。
- `npm run test:editor-ts-host-node`：覆盖 Node TS Host 与 mock Godot TCP 通信。
- `npm run test:godot-editor-ts-host`：覆盖 Godot headless 连接 TS Host，并由 TS Start 生成 Basketball 首球。
```

- [ ] **Step 2: 运行阶段回归**

Run:

```powershell
npm run test:editor-ts-host-boundary
npm run test:editor-ts-host-protocol
npm run test:editor-ts-host-node
npm run test:godot-editor-ts-host
npm run test:basketball-local-ts-first
npm run test:puerts-basketball-port
npm run test:godot-basketball-review-regression
npm run test:godot-basketball
```

Expected: all PASS。

- [ ] **Step 3: 微信回归**

Run:

```powershell
$env:JSBRADGE_WECHAT_PROFILE='basketball'
$env:WECHAT_MINIGAME_RENDER_STRATEGY='godot-webgl-direct'
$env:WECHAT_MINIGAME_APPID='wxddc7f3a7f1c5a60e'
$env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL='http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo'
$env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR='E:\work\hotupdate\jsbradge\godot-js-bridge-demo'
npm run test:wechat-remote-assets
```

Expected: PASS。

- [ ] **Step 4: 提交文档**

```powershell
git add docs/project/puerts-basketball-godot-migration.md docs/superpowers/specs/2026-05-28-godot-editor-ts-host-commercial-design.md
git commit -m "docs: record editor ts host commercial mvp"
```

- [ ] **Step 5: 最终检查与推送**

Run:

```powershell
git diff --check
git status --short --branch
git push origin main:master
```

Expected:

- `git diff --check` 无输出。
- status 只显示本地 ahead 或干净。
- push succeeds。

## 自查

- Spec coverage: Task 1 覆盖 API 矩阵和防特判；Task 2 覆盖通用协议/runtime；Task 3 覆盖 Node TS Host；Task 4/5 覆盖 Godot 客户端和 behaviour host 接线；Task 6 覆盖 Basketball 编辑器 TS-first；Task 7 覆盖文档、微信回归和推送。
- Placeholder scan: 本计划没有未填内容或跨任务省略写法；每个任务都有具体文件、命令、期望结果和提交点。
- Type consistency: 统一使用 `EditorTsHostClient`、`editor_ts_host_client_path`、`GodotJsBehaviourHost`、`createEditorTsHostMessage`、`test:godot-editor-ts-host`。
