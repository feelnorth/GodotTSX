---
name: api-docs
title: "JsBradge API 与迁移指南"
tags: ["docs", "api", "reference", "migration"]
---

# JsBradge API 与迁移指南

本文是 JsBradge 商业 API 的开发入口。当前主链路是 generated typed binding：业务 TypeScript 通过生成的 Godot class、`GodotTypedApi`、`TypedGodotObject` 和 typed value 操作 Godot 引擎能力；底层根据平台进入 `native-typed-binding` 或 `web-wasm-typed-abi`。

## API 分层

| 层级 | 职责 | 主要文件 |
| --- | --- | --- |
| 生成 typed facade | 给业务代码提供 Godot class、method、property、signal、singleton 和 utility function 的强类型入口 | `js-core/generated/godot.typed.generated.ts`、`js-core/generated/godot.typed.ids.ts` |
| TypeScript runtime | 管理 `GodotTypedApi`、`TypedGodotObject`、typed signal callback、typed callable callback 和值类型编码 | `js-core/godot-typed-api.ts`、`js-core/godot-variant-types.ts` |
| 原生运行时 | 在编辑器、Windows、Android 里加载 TS bundle，连接 JS 引擎、ScriptLanguage、ScriptInstance 和 Godot typed binding | `native/jsbradge_runtime/`、`godot-js-bridge-demo/addons/jsbradge_runtime/` |
| 小游戏运行时 | 微信/抖音使用平台 JS VM，走小游戏 typed ABI、资源适配和 Godot WebGL direct | `wechat-host/`、`douyin-host/`、`mini-game-host/shared-sdk/` |
| 生成器 | 从 Godot API registry 生成 TS facade、typed id、C++ binding registry 和覆盖报告 | `tools/generate-godot-typed-bindings/` |

## 业务写法

业务代码不应拼底层操作字符串，应直接使用 generated typed API：

```ts
import { GodotTypedApi, Node, RigidBody3D, Vector3 } from "./jsbradge/index.js";

const api = new GodotTypedApi();
const root = api.wrapObject(Node, 100);
const player = new RigidBody3D();

root.addChild(player);
player.position = new Vector3(0, 1.2, 3);
player.applyCentralImpulse(new Vector3(0, 7.5, -12));
player.connectTypedSignal(5000, "player_ready");
```

商业样例见 `sample-game/commercial-mini-game.mjs`。该样例覆盖：

- `new RigidBody3D()` / `new Node3D()` 对象构造
- `Node.add_child` typed method
- `Node3D.position` typed property
- `RigidBody3D.apply_central_impulse` typed method
- `Node.ready` typed signal
- `Vector3` typed value

## 生成链路

当前生成链路以 full API registry 为输入：

```powershell
npm run generate:godot-typed-bindings
npm run test:godot-typed-binding-source
npm run test:godot-typed-api
npm run test:real-godot-api
```

生成器要求：

- 真实 Godot API dump 能生成可编译的 TypeScript facade，并通过 TypeScript strict 编译。
- class、继承成员、properties、methods、signals、singletons、global enums、utility functions 和 builtin metadata 都进入 registry。
- 方法名、属性名、参数名必须处理 TypeScript 关键字、重名、继承冲突和 Godot 特殊命名。
- 生成产物不得要求业务层手写底层 op 字符串。
- profile 只用于性能裁剪和 ptrcall 热点闭合，不应成为业务 API 可见边界。

## TS 脚本挂载开发

Godot 编辑器侧可以把 `.ts/.js` 作为 JsBradge 脚本资源挂到节点 Script 槽位。脚本需要 metadata 与 bundle manifest：

```ts
// @jsbradge class PlayerController
// @jsbradge manifest res://../sample-game/player/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge lifecycle start,update,physics_update,input,dispose
// @jsbradge owner typescript
// @jsbradge exports speed:number=4.5,enabled:boolean=true
```

脚手架命令：

```powershell
npm run create:jsbradge-script -- --class PlayerController --script godot-js-bridge-demo/scripts/ts/PlayerController.ts --resource-script res://scripts/ts/PlayerController.ts --manifest res://../sample-game/player/jsbradge.bundle.json --manifest-file sample-game/player/jsbradge.bundle.json --runtime ../../JsBradgeRuntime
```

相关门禁：

```powershell
npm run test:commercial-ts-authoring-acceptance
npm run test:godot-ts-commercial-dev-workflow
```

## 迁移规则

- 业务层只依赖 `GodotTypedApi`、生成 class、typed value、typed signal 和 manifest。
- 原生平台默认走 `TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`。
- 小游戏平台默认走 `TS -> 平台 JS VM -> web-wasm-typed-abi -> Godot WebGL direct`。
- 旧字符串命令与历史 dispatcher 只能作为诊断、历史 baseline 或迁移对照，不属于商业热路径。
- 新增 Godot API 默认进入 full API registry 和 generated typed binding；只有性能热点才进入 profile 与 ptrcall 闭合计划。
- 所有商业入口都必须返回结构化错误，不允许 silent success。

## 发布前门禁

API 和迁移相关改动至少运行：

```powershell
npm run build
npm run test:api-docs-commercial-migration
npm run test:godot-typed-api
npm run test:real-godot-api
npm run test:commercial-no-papi-hotpath
```

涉及编辑器、Windows、Android 或小游戏发布链路时追加：

```powershell
npm run test:godot-ts-commercial-dev-workflow
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:godot-windows-embedded-export
npm run test:godot-android-embedded-export
```
