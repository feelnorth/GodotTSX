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

## 微信商业版闭环推进记录

微信商业版不再把 `DirectVisualOverlay`、marker fallback 或微信侧 canvas validation 作为完成条件。最终包仍然是 Godot 游戏导出的微信小游戏：微信 `game.js` 只负责启动、资源加载、输入与生命周期转发、日志证据采集；Puerts-style TypeScript 业务脚本通过 PAPI 驱动 Godot 对象；Godot 拥有真实 3D 场景、物理、触发器、相机和渲染输出。

截至 2026-05-25 的 Task 10 记录，商业验收以 `JSBRADGE_WECHAT_PROFILE=basketball` 和 `WECHAT_MINIGAME_RENDER_STRATEGY=godot-webgl-direct` 为准；Task 1-9 已把对应 gate 切到微信商业篮球场景/玩法证据：包结构要求 `wechat-commercial-basketball` profile，篮球 profile 禁止 canvas fallback 与 DirectVisual overlay；Godot headless gate 要求商业场景 snapshot、真实球场/篮架资产、球体物理参数、触发器位置与 TS 记分链路；DevTools/runtime report gate 要求 `basketballCommercialSmokePassedCount`、`basketballTouchInputObservedCount`、`basketballShotStateChangedCount`、`basketballScoreChainObservedCount`，并要求 `basketballCanvasValidationReadyCount` 与 `papiVisualDemoTickCount` 为 0。

Task 10 正在记录全量回归和阶段验收。当前本机 `npm run test:wechat-basketball-final-acceptance` 在 304 秒处超时，`.generated-checks/wechat-devtools-runtime-log.json` 已采集到商业玩法证据计数各 2 次且 fallback 计数为 0，但 `.generated-checks/wechat-devtools-console-runtime.json` 显示截图捕获阶段失败：`PowerShell screenshot capture failed`。因此本机 final acceptance 尚未完整通过，不能声明微信商业验收通过。剩余验收项是：在可用的微信 DevTools/automator 截图环境中重新跑通 final acceptance，并在真机上采集 `jsbradge.package.json`、`wechat-devtools-runtime-log.json`、`screenshot.png`、`device.json` 后运行 `npm run validate:wechat-device-evidence`。

## 表现一致性前置阶段

微信商业版验收前必须先完成 Puerts Basketball 到 Godot 的表现一致性基线。该阶段以 `docs/superpowers/specs/2026-05-25-puerts-basketball-godot-parity-design.md` 和对应实施计划为准：先采集 Puerts Unity 原版与 Puerts 微信 reference 证据，再校准 Godot 本地场景和玩法，最后对比 Puerts 微信 reference 与 Godot 微信 candidate。只有 Godot candidate 自己的 runtime 字段通过，不足以说明原版迁移完成。

## TS-first 商业玩法切片

Basketball commercial profile 的玩法验收以 `sample-game/puerts-basketball` 中的 Puerts-style TypeScript 为准。Godot `BasketballGameManager.gd` 保留真实场景、物理、PAPI 服务和本地验证入口，但微信商业验收不得用 `shoot_ball`、`record_prescore`、`record_score` 的平台 runtime shortcut 冒充 TS 玩法链路。

本阶段新增的 runtime 证据包括：

- `basketball-ts-shot`
- `basketball-ts-prescore`
- `basketball-ts-score`

微信 final acceptance 需要同时满足真实 Godot 3D 场景可见、TS touch/update 发球、TS trigger score 链路、无 fatal/error、无 canvas/marker/direct visual fallback。Godot headless 中保留的 `shoot_ball`、`record_prescore`、`record_score` 断言只证明 PAPI 服务能力可用，不作为商业 TS-first 玩法通过证据。

## 微信人工验收通过后的 TS-first 收敛

截至 2026-05-28，Basketball 微信人工验收已通过：Godot WebGL direct 渲染真实 Godot 3D 篮球场景，`.pck` 通过远程资源加载，人工包默认不运行 `runPapiRuntimeSmoke()`，避免自动投篮和计分污染人工画面。

下一阶段的商业目标是让 Godot 本地/编辑器验收也以 `sample-game/puerts-basketball` 的 TypeScript 玩法链路为准。`BasketballGameManager.gd` 保留场景、物理、PAPI service 和本地调试宿主职责，但在 `editor_ts_first_enabled` 或 Web 模式下不再用 `_input -> shoot_ball` 作为玩法入口。

当前本地 TS-first 证据由 `npm run test:basketball-local-ts-first` 提供；它加载同一份 Basketball TS bundle，验证触摸、发球、重生、预得分和得分均来自 TS behaviour。后续若接入 Godot 编辑器内 Node/Socket host，应继续复用这条 TS behaviour host 语义，而不是在 GDScript 里重写玩法。

## Puerts-like Godot 商业核心 API MVP

截至 2026-05-28，项目新增 Puerts-like Godot 商业核心 API facade。TS 业务层可以通过 `ObjectRef`、`NodeRef`、`ResourceRef`、`PackedSceneRef`、`SceneTreeRef`、`SignalRef` 和 singleton facade 操作 Godot，而不是直接散落裸 PAPI 字符串。

当前完成的是商业核心 API MVP，不是 Godot 全 ClassDB 覆盖。ClassDB/API dump 生成器已具备白名单 exposure/registry 路线，后续可逐步扩展生成类型和 wrapper，并继续把生成物接入公共导出和 API 回归。

本阶段还新增第二个非篮球 UI/场景/资源样例，用于锁定 API 泛化能力。该样例覆盖节点获取、信号连接、资源加载、PackedScene 实例化和 SceneTree 操作，避免商业 API 只服务 Basketball 特判路径。

## Godot 编辑器 TS Host 商业 MVP

截至 2026-05-28，项目新增 Godot 编辑器/本地 TS Host MVP：Godot 可连接本机 Node TS Host，把 `JsBehaviourHost` 生命周期事件发送给同一份 Puerts-style TS bundle，并允许 TS 通过 PAPI 调回 Godot 对象。Basketball 编辑器 TS-first 验收由 `npm run test:godot-editor-ts-host` 提供。

该验收不只检查 `hasBall=true`，还要求 `editor_ts_first_enabled=true`、TS spawn 前没有 GDScript-owned ball、`EditorTsHostClient` 收到 `basketball-ts-ball-spawned` runtime log，随后真实 Godot ball 才存在。这个证据链用于证明首球来自 TS Host 的 `JSGameManager.Start()`，而不是本地 GDScript fallback。

该阶段仍不是完整 Puerts API 兼容层；当前完成的是商业主干 MVP，包括 ObjectRef、Variant、PAPI、behaviour event、runtime log 和 Basketball 样板链路。后续需要继续扩 API 矩阵、增加第二商业样例和真机性能验收。

## 商业级产品化验收记录

截至 2026-05-28，项目已完成第一轮商业级产品化链路，不再按 demo 或微信侧重绘方式验收。当前交付包含：

- Godot API 生成器：支持 exposure schema、继承 metadata、typed wrapper、结构化错误和 coverage report。
- TS 开发体验：统一 `GodotBehaviour`、context、registry，本地 UI 样例和 Basketball 样例都走同一套 TS runtime。
- 商业诊断：`CommercialDiagnostics` 可记录 runtime log、PAPI trace、错误对象，并输出 JSON/Markdown 报告。
- 微信发布链路：`jsbradge.package.json` 和 `jsbradge.remote-assets.json` 记录 release profile、render strategy、资源 hash、size、contentType、cacheKey；`npm run test:wechat-commercial-release` 会生成中文验收报告。

验收边界保持不变：微信侧不能写游戏业务逻辑，不能用画布重绘、marker 或 direct visual overlay 冒充 Godot 游戏画面；最终包必须仍然是 Godot 导出的小游戏，TS 业务通过 PAPI 驱动 Godot 场景对象。

### 表现一致性阶段执行记录

- `npm run check`：PASS。
- `npm test`：PASS，主回归已包含 Godot 本地 parity、微信 reference evidence、微信双包 parity fixture，以及 final acceptance regression。
- `npm run test:puerts-basketball-reference`：PASS，已生成 `.generated-checks/puerts-reference/basketball-unity/reference-manifest.json`。
- `npm run test:godot-basketball-parity`：PASS，本机 Godot `v4.6.2.stable.official.71f334935` 可执行并完成 headless basketball parity validation。
- `npm run test:wechat-basketball-reference`：PASS，reference evidence 结构回归通过。
- `npm run test:wechat-basketball-parity`：PASS，fixture 覆盖 reference/candidate 截图、玩法证据、fallback 拒绝和 fake screenshot 反例。
- `npm run test:superpowers-workflow`：PASS。
- `node tools/puerts-basketball-reference/build-reference-manifest.cjs`：PASS，默认产物位于 `.generated-checks/puerts-reference/basketball-unity/reference-manifest.json`。
- `node tools/wechat-reference-evidence/collect-reference-evidence.cjs --no-devtools`：PASS，默认产物位于 `.generated-checks/puerts-reference/basketball-wechat/reference-evidence.json`，状态为 `environment-blocked`，原因包含 `--no-devtools`。
- Puerts 微信 reference 的真实 DevTools 截图和 `runtime-log.json` 尚未采集，当前只能记录为环境阻塞，不能写成 reference 已捕获。
- Godot 微信 candidate 仍必须用真实 Puerts reference evidence 进行双包对比；若 candidate 仍黑屏或缺玩法证据，状态必须写为未通过，不能声明商业验收完成。

## 后续硬约束与风险

- Renderer：`godot-webgl-direct` 已作为 Basketball 微信人工验收路径使用；后续仍必须保持真实 Godot 3D 输出，不能退回 marker/canvas/direct visual fallback。
- 资产精校：Puerts FBX 已进入 Godot 场景，但相机、比例、篮筐碰撞、球 prefab 参数仍需继续对照 Unity 场景精校。
- 业务 TS 打包与 DevTools gate：`sample-game/puerts-basketball` 已能作为独立 Puerts-style resource 编译并通过微信包结构校验；`JSBRADGE_WECHAT_PROFILE=basketball` 会临时导出 Godot Basketball scene、恢复 `project.godot`，并把 profile/main scene/resource source 写入微信包 manifest。`npm run test:wechat-basketball-runtime-log` 已固化远程 `.pck`、DevTools 项目缓存裁剪、重启预算、20s 稳定等待和 Console 截图 marker gate，当前 Basketball profile 在 DevTools 中无 runtime 红错。

## 下一步执行顺序

1. 对照 Unity 场景继续校准 Puerts 篮球 FBX、触发器、相机、比例和球 prefab 参数。
2. 推进 Renderer 商业路线，至少一种路线必须在 DevTools 和真机看到 Godot 3D 篮球画面。
3. 功能完整后，再按用户要求统一生成全部导出接口自动化测试。
