---
name: puerts-basketball-godot-migration
title: "Puerts 3D Basketball -> Godot 微信小游戏迁移方案"
tags: ["project", "puerts", "basketball", "godot", "wechat-minigame"]
---

# Puerts 3D Basketball -> Godot 微信小游戏迁移方案

## 验收口径

最终验收不是 marker/canvas smoke，也不是“微信开发者工具无红错”单点通过，而是：

1. 以 Puerts `projects/2_Basketball` 为源工程，迁移到 Godot 工程。
2. 业务逻辑保持 Puerts 风格：`entry` 导出 `JSGameManager` / `JSBallBehaviour` factory，业务 TS 通过强类型引擎 API 操作对象。
3. Godot 导出微信小游戏后，篮球场、篮筐、球、蓄力投篮、触发得分链路与 Puerts 示例表现一致。
4. 微信 DevTools 和真机均无 runtime 红错，且日志/截图由自动化脚本抓取。

## Puerts Basketball 实际链路

Puerts 示例不是“JS 自己渲染篮球”。它的分层是：

- `game.js` 加载微信 Unity 插件、Unity WebGL framework、`puerts-runtime.js`，再启动 Unity。
- `JsMonoBehaviour.Start()` 通过 `Puerts.WebGL.MainEnv.Get(new TSLoader())` 获取 JS 环境，并执行 `entry.mjs` 中与 `JSClassName` 同名的 factory。
- `Base/base.mts` 的 `JsBehaviour` 把 TS 类上的 `Start`、`Update`、`OnTriggerEnter` 绑定回 C# `JsStart`、`JsUpdate`、`JsOnTriggerEnter`。
- `JSGameManager.mts` 在 `Update` 中读取 `CS.UnityEngine.Input`，按按压时长计算 power，调用 `Object.Instantiate` 生成球，设置 `Rigidbody.isKinematic` 和 `Rigidbody.velocity`。
- `JSBallBehaviour.mts` 在 `OnTriggerEnter(Collider)` 中判断先经过 `PrescoreTrigger`，再经过 `ScoredTrigger` 后记分。
- `GenCfg.cs` 显式声明要生成绑定的类型：`Input`、`Object`、`GameObject`、`Transform`、`Rigidbody`、`Vector3`、`Collider`、`GameManager` 等。
- `RegisterInfo_Gen.cs` 把这些类型、属性、方法、构造器注册给 Puerts runtime，JS 业务才可以像普通 TS 类一样调用 Unity API。

Godot 迁移时，微信/Puerts 宿主边界继续对齐 Puerts；Unity C# wrapper 层必须换成 Godot ClassDB/Object/Variant/Signal wrapper。

## Godot 对应关系

| Puerts/Unity | Godot 目标 |
| --- | --- |
| `JsMonoBehaviour` | `BasketballGameManager` + Godot signal/lifecycle event bridge，后续抽象为 Godot `JsBehaviourHost` |
| `GameManager.BallSpawnPoint` | `Marker3D` 节点 |
| `GameManager.BallPrefab` | `PackedScene` 或 `spawn_ball()` 返回的 `RigidBody3D` |
| `UnityEngine.Object.Instantiate` | `PackedScene.instantiate()` / Godot PAPI `papi.scene.instantiate` |
| `GameObject.GetComponent(Rigidbody)` | Godot 节点/组件结构下的 `RigidBody3D` 对象引用 |
| `Rigidbody.isKinematic` | `RigidBody3D.freeze` |
| `Rigidbody.velocity` | `RigidBody3D.linear_velocity` |
| `Input.GetMouseButtonDown/Up` + `touchCount` | 微信 touch 转发 + Godot/Input wrapper 或 TS input state |
| `OnTriggerEnter(Collider)` | `Area3D.body_entered(body)` 通过 signal event 回传 JS |

## 当前迁移基线

- 新增 Godot 3D 场景：`godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`。
- 新增 Godot 玩法宿主：`godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`。
- 新增 Godot 生命周期宿主：`godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`，对标 Puerts `JsMonoBehaviour`，把 Godot ready/process/trigger 转为 `godot.behaviour.start/update/trigger_enter`。
- 新增 TS 业务迁移入口：`sample-game/puerts-basketball/entry.ts`、`JSGameManager.ts`、`JSBallBehaviour.ts`、`Base/*`。
- `sample-game/puerts-basketball/entry.ts` 已导出 `createGodotJsBehaviourHost`，微信 `game.js` 可按 Puerts `entry.mjs + JSClassName factory` 模式创建并驱动 TS 实例。
- `BridgeRuntime` 已补齐方法返回 Object 自动映射，避免 `spawn_ball()`、`get_node()` 这类返回对象的方法丢失 handle。
- `BridgeRuntime` 已补齐带参数 signal 记录，`Area3D.body_entered(body)` 可被编码为 `godot.signal` 事件。
- `WeChatGodotWasmBridgeTransport` 已提供 `installGlobalEventReceiver()`；生成的微信 `game.js` 也会把 `__jsbradgeReceiveGodotEvent` 收到的 Godot 事件转发给业务 JS host。
- 已导入 Puerts 源资产：`Basketball_Court.fbx`、`basketball_stand.fbx`、`12.jpeg`，并补齐 FBX 内部引用的 `Users/zombieyang/Downloads/12.jpg` 贴图路径；Godot Web export 已验证这些导入资源会进入 pck。

## 未完成硬阻塞

- Renderer：`godot-webgl-direct` 当前被 Godot Compatibility shader uniform 限制阻塞，必须走 Godot shader 裁剪/改写或商业 custom renderer，不能用 marker fallback 验收最终篮球项目。
- 资产精校：Puerts FBX 已进入 Godot 场景，但相机、比例、篮筐碰撞、球 prefab 参数仍需继续对照 Unity 场景精校。
- 业务 TS 打包与 DevTools gate：`sample-game/puerts-basketball` 已能作为独立 Puerts-style resource 编译并通过微信包结构校验；`JSBRADGE_WECHAT_PROFILE=basketball` 会临时导出 Godot Basketball scene、恢复 `project.godot`，并把 profile/main scene/resource source 写入微信包 manifest。`npm run test:wechat-basketball-runtime-log` 已固化远程 `.pck`、DevTools 项目缓存裁剪、重启预算、20s 稳定等待和 Console 截图 marker gate，当前 Basketball profile 在 DevTools 中无 runtime 红错。

## 下一步执行顺序

1. 对照 Unity 场景继续校准 Puerts 篮球 FBX、触发器、相机、比例和球 prefab 参数。
2. 推进 Renderer 商业路线，至少一种路线必须在 DevTools 和真机看到 Godot 3D 篮球画面。
3. 功能完整后，再按用户要求统一生成全部导出接口自动化测试。
