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
- `js-core/` 不允许出现 `JSGameManager`、`JSBallBehaviour`、`Basketball` 等样板玩法类型。
- `BridgeRuntime.gd` 不允许出现 Basketball 专属 gameplay 方法分支，例如 `shoot_ball`、`record_score`、`record_prescore`。
- 微信平台层不允许直接实现 Basketball gameplay shortcut，尤其不能直接发起 `method: 'shoot_ball'`、`method: 'record_score'`、`method: 'record_prescore'`。
- Basketball 只能作为第一条商业验收样板，不能定义通用 runtime 架构。

## Puerts-like Commercial Core API

This matrix extends the editor host boundary with the commercial Godot facade that TS gameplay should use instead of raw gameplay-specific PAPI shortcuts.

| Category | Facade | PAPI | Status | Verification |
| --- | --- | --- | --- | --- |
| Object | `ObjectRef.get/set/call/release/isValid` | `papi.object.*` | required | `npm run test:godot-commercial-api` |
| Node | `NodeRef.getChild/getParent/getTree/addChild/removeChild/queueFree` | `papi.node.*`, `papi.object.call` | required | `npm run test:godot-commercial-api`, `npm run test:godot-demo` |
| Resource | `ResourceRef`, `godot.resource.load` | `papi.resource.load` | required | `npm run test:godot-commercial-api` |
| PackedScene | `PackedSceneRef.instantiate` | `papi.scene.instantiate` | required | `npm run test:godot-commercial-api` |
| SceneTree | `SceneTreeRef.root/currentScene/changeToFile/reloadCurrent` | `papi.node.get_tree`, `papi.scene.*` | required | `npm run test:godot-commercial-api` |
| Signal | `SignalRef.connect/disconnect` | `papi.signal.*` | required | `npm run test:godot-commercial-api` |
| Singleton | `Engine`, `ProjectSettings`, `Input`, `Time` facade | `papi.singleton.get`, `papi.object.*` | required | `npm run test:godot-commercial-api` |
| Variant | Vector/Rect/Color/Quaternion/Basis/Transform/RID/Callable/Signal/ObjectRef | Variant codec | required | `npm run test:godot-commercial-api` |
| Error | `GodotApiError` with op/target/details | PAPI result | required | `npm run test:godot-commercial-api` |
| Batch | `callBatch` with per-command result | `api_batch` | required | `npm run test:godot-commercial-api` |
| Generator | Class/property/method/signal/enum whitelist | API dump | minimal | `npm run test:generator` |
| Samples | Basketball + UI scene/resource | TS facade | required | `npm run test:basketball-local-ts-first`, `npm run test:ui-scene-resource-local` |
