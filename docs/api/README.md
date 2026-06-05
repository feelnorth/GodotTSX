---
name: api-docs
title: "JsBradge API 与迁移指南"
tags: ["docs", "api", "reference", "migration"]
---

# JsBradge API 与迁移指南

本文是 Godot Puerts-style API 的商业开发入口文档。目标不是让业务脚本继续手写零散 RPC，而是让 TypeScript 通过生成的 Godot API facade、`GodotPapiRuntime`、对象代理和 ClassDB registry 访问 Godot 引擎能力。

## API 分层

| 层级 | 责任 | 主要文件 |
| --- | --- | --- |
| TypeScript facade | 给业务代码提供 `GeneratedGodotApi`、对象代理、单例 accessor、Variant helper | `js-core/generated/godot.generated.ts`、`js-core/godot-api.ts` |
| Puerts-style runtime | 管理 Scope、ValueRef、ObjectMapper、ClassRegister、异常与快照 | `js-core/puerts-style-runtime.ts` |
| Godot dispatcher | 执行 node/object/resource/scene/singleton/signal 等 PAPI op | `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd` |
| 原生/编辑器 runtime | 在编辑器、Windows、Android 等原生平台运行 TS class instance | `native/jsbradge_runtime/`、`godot-js-bridge-demo/addons/jsbradge_runtime/` |
| 小游戏平台 runtime | 微信/抖音使用平台自带 JS VM，平台侧只负责宿主适配和资源加载 | `wechat-host/`、`douyin-host/` |

## 生成链路

Godot API 生成器以 `extension_api.json` 为输入，输出 TypeScript facade 和 coverage report。

常用命令：

```powershell
npm run test:generator
npm run test:real-godot-api
npm run test:godot-api
```

当前生成链路要求：

- sample fixture 生成物必须通过 TypeScript strict 编译。
- 真实 Godot 4.6.2 API dump 能生成 1023 个类、39 个 singleton 的 full wrapper 检查产物。
- 生成器必须处理 TypeScript 关键字、重名参数、属性和基类方法冲突。
- coverage report 必须记录 class、property、method、signal、singleton accessor 覆盖数量。

## 从 RPC 写法迁移到 Puerts-style 写法

旧 RPC 写法把业务和底层 op 绑死：

```ts
await api.call(labelHandle, "set_text", ["hello"]);
```

商业代码应迁移到 Puerts-style 写法：

```ts
import { createJsBradgeRuntime } from "../js-core/runtime.js";

const runtime = createJsBradgeRuntime(host);
const label = await runtime.generated.createLabel();
await label.setText("hello");

const input = await runtime.generated.getInput();
const pressed = await input.isActionPressed("ui_accept");
```

迁移规则：

- 业务层只依赖 `GeneratedGodotApi`、对象代理和明确的 helper 类型。
- 不在业务层拼 `papi.object.call`、`papi.node.get` 等底层 op 字符串。
- 对象生命周期由 `GodotPapiRuntime` 和 ObjectMapper 管理，业务层不得缓存裸 handle 当作长期对象。
- Godot 不支持或当前平台不可用的能力必须返回结构化错误，不允许 silent success。
- 小游戏平台不得复制业务逻辑，只能加载同一份 TS bundle。

参考样例：`sample-game/commercial-mini-game.mjs`。

## TS 脚本挂载开发

Godot 编辑器侧可以把 `.ts/.js` 当作脚本资源挂到节点 Script 槽位。商业脚本需要 metadata 和 bundle manifest：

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

验收命令：

```powershell
npm run test:commercial-ts-authoring-acceptance
npm run test:godot-ts-commercial-dev-workflow
```

## Registry 与入口

生成文件会暴露 `registerGeneratedGodotClasses(runtime)`，用于把生成的 class metadata 注册到 `GodotPapiRuntime`。业务入口可直接使用 `createJsBradgeRuntime(host)`，它会创建 `GodotApiClient`、`GodotPapiRuntime` 和 `GeneratedGodotApi`。

最低商业要求：

- facade 调用必须进入统一 runtime registry。
- wrapper、Variant、Signal、生命周期相关路径必须有自动回归。
- 对外文档、样例、脚手架生成内容必须保持 TypeScript strict 可编译。
- 微信/抖音、Windows、Android 的运行时选择必须由 manifest 和平台 backend selector 记录。

## 发布前门禁

API 和迁移相关改动至少运行：

```powershell
npm run test:api-docs-commercial-migration
npm run test:generator
npm run test:real-godot-api
npm run test:godot-api
npm run test:commercial-ts-authoring-acceptance
```

涉及编辑器、Windows、Android 原生 TS runtime 时追加：

```powershell
npm run test:godot-ts-commercial-dev-workflow
```
