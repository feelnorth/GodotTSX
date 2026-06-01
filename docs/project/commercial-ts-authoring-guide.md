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

## 验收建议

每次新增商业 TS 脚本后，先运行脚手架回归：

```powershell
npm run test:commercial-ts-script-scaffold
```

接着在对应任务中运行 bundle manifest、Godot headless、小游戏平台包体和商业矩阵验收，确保 metadata、manifest、运行时事件和平台包资源保持一致。
