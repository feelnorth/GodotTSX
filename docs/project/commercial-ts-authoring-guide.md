# 商业 TS Authoring 指南

本文说明如何在 Godot 工程中用 `.ts/.js` 作为原生 `Script` 资源开发商业游戏逻辑。小游戏平台侧只承载宿主能力、资源加载、输入转发和平台适配；游戏业务逻辑必须保留在 TypeScript 侧，避免把商业规则散落到微信、抖音或 GDScript 宿主代码里。

## 新建脚本

运行：

```powershell
npm run create:jsbradge-script -- --class PlayerController --script godot-js-bridge-demo/scripts/ts/PlayerController.ts --resource-script res://scripts/ts/PlayerController.ts --manifest res://../sample-game/player/jsbradge.bundle.json --manifest-file sample-game/player/jsbradge.bundle.json --runtime ../../JsBradgeRuntime
```

生成的脚本必须包含：

```ts
// @jsbradge class PlayerController
// @jsbradge manifest res://../sample-game/player/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
```

`class` 对应导出的 TypeScript 类名；`manifest` 指向 bundle manifest 的 Godot 资源路径；`resource-script` 是必填的脚本 Godot 资源路径，并写入 manifest 的 `scripts[].source`；`runtime` 指向场景中的 `JsBradgeRuntime` 节点；`lifecycle` 声明需要接收的 Godot 生命周期事件；`owner` 必须为 `typescript`。

生成的脚本默认从 `jsbradge/godot` 导入 Godot class，并保留 `start(context)`、`update(context)`、`physicsUpdate(context)`、`input(context)`、`dispose(context)` 生命周期入口。业务代码应通过 generated API 创建和操作 Godot 对象，例如：

```ts
import { Node3D } from "jsbradge/godot";

export class PlayerController {
  runtimeRoot;

  start(context) {
    const owner = context && (context.owner || context.node || context.root);
    if (!owner || typeof owner.addChild !== "function") return;
    const runtimeRoot = new Node3D();
    runtimeRoot.name = "PlayerControllerRuntimeRoot";
    owner.addChild(runtimeRoot);
    this.runtimeRoot = runtimeRoot;
  }
}
```

## 新项目最小流程

1. 创建 Godot 场景，并在需要承载 TS 逻辑的节点上挂载 `.ts` 脚本。
2. 使用 `npm run create:jsbradge-script` 生成脚本和 bundle manifest，或按 `sample-game/commercial-core-starter/jsbradge.project.json` 建立项目配置。
3. 在 TypeScript 中从 `jsbradge/godot` 导入 Godot class。
4. 使用 `new Node3D()`、`new RigidBody3D()`、`ResourceLoader.load()`、signal 和 property API 编写业务。
5. 使用同一份 TS bundle 构建 Windows、Android、微信、抖音；Windows/Android 使用内嵌 V8，编辑器使用 QuickJS，微信/抖音使用小游戏宿主 JSVM。

最小 starter 入口示例：

```ts
import { Node3D, PackedScene, ResourceLoader, RigidBody3D, Vector3 } from "jsbradge/godot";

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

## Metadata 错误码

| 错误码 | 含义 |
| --- | --- |
| `jsbradge_class_missing` | 缺少 `class` metadata，运行时无法定位导出类 |
| `jsbradge_manifest_missing` | 商业脚本缺少 `manifest` metadata |
| `jsbradge_owner_invalid` | `owner` 不是 `typescript` |
| `jsbradge_lifecycle_invalid` | `lifecycle` 包含未知事件 |
| `jsbradge_exports_invalid` | `exports` 字段格式不合法 |
| `jsbradge_manifest_not_found` | manifest 路径无法解析或文件不存在 |
| `jsbradge_runtime_missing` | 场景中无法找到指定运行时节点 |

## 商业边界

商业 TS authoring 的所有玩法、计费前置判断、活动规则、角色成长、关卡状态和资源选择逻辑都归 TypeScript 业务层维护。Godot 场景只负责挂载脚本资源、提供节点结构和转发生命周期事件。

微信、抖音等小游戏平台包只允许包含平台启动、宿主 API 适配、文件加载、输入桥接和渲染入口。平台包不得重写或分叉 TypeScript 业务逻辑，也不得把商业规则复制到平台专用脚本中。

bundle manifest 是商业边界的索引文件，`owner` 必须为 `typescript`，`scripts[].className` 必须和脚本 metadata 的 `class` 一致，`scripts[].source` 必须指向同一个脚本资源。后续打包、验证和矩阵文档都会以该 manifest 作为可追踪证据。

## Worker 与异步模块

商业项目可以使用 `createJsBradgeWorkerRuntime` 建立 Worker 协议层。Worker 消息合同固定为 `jsbradge-worker-message-v1`，只能传递结构化数据、值类型和业务 ID；不得把 `TypedObjectRef`、`typedObjectHandle`、`objectHandle` 或可直接调用 Godot 对象的 native wrapper 传入 Worker。运行时会用 `JSB_WORKER_GODOT_HANDLE_FORBIDDEN` fail-closed，避免把 Godot 主线程对象泄漏到 Worker 线程。

微信、抖音小游戏当前不把 Worker 作为本轮商业运行目标。对应平台会返回 `JSB_WORKER_UNSUPPORTED` 诊断，业务必须按平台能力显式选择主线程结构化任务或平台原生能力，不能静默切换到另一套业务逻辑。

异步模块使用 `createAsyncModuleManifest` 和 `createAsyncModuleLoader`。manifest 合同为 `jsbradge-async-module-v1`，每个模块必须声明 `id`、`url`、`version` 和导出名。loader 按 `id@version` 缓存，`reload(id, version)` 会形成新的缓存键；加载失败会给出 `JSB_ASYNC_MODULE_LOAD_FAILED`，未声明模块会给出 `JSB_ASYNC_MODULE_NOT_FOUND`。

## 验收建议

每次新增商业 TS 脚本后，先运行脚手架回归：

```powershell
npm run test:commercial-ts-script-scaffold
```

接着在对应任务中运行 bundle manifest、Godot headless、小游戏平台包体和商业矩阵验收，确保 metadata、manifest、运行时事件和平台包资源保持一致。

Worker 和异步模块基线门禁：

```powershell
npm run test:worker-async-module-commercial
```
