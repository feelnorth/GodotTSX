# 微信 Puerts Basketball 商业版完整闭环设计

## 背景

JsBradge 正在把 Unity Puerts 小游戏方案迁移到 Godot，目标是让 Godot 项目可以构建到微信小游戏。当前仓库已经完成了 A 阶段的 `godot-webgl-direct` 自动化验证：微信开发者工具中可以启动 Godot Web/WASM，Puerts-style `papi.*` 桥接可以连通，Basketball profile 的基础 smoke gate 可以通过。

这个结果只证明 Godot 直出链路已经打通，不能等同于“微信商业版篮球小游戏完成”。当前 Basketball 场景仍存在 `DirectVisualOverlay`、`DirectVisual*` 锚点和像素色块辅助验收，这些适合诊断 Godot renderer 是否被挡住，但不能作为最终游戏体验。

本阶段目标是把微信端做成一个完整可验收的商业版篮球小游戏：最终交付物必须仍然是 Godot 游戏导出的微信小游戏，微信侧只做平台适配和启动加载，不在微信侧重写游戏业务逻辑。

## 设计结论

本阶段选择“Puerts 对齐 + Godot 商业场景收敛”路线。

核心分层保持为：

```text
微信小游戏 JS VM
  -> 平台启动器、输入转发、日志证据
  -> Puerts-style TypeScript 业务逻辑
  -> PAPI / BridgeRuntime
  -> Godot 场景、资源、物理、触发器、相机、渲染
  -> 微信 canvas 显示真实 Godot 3D Basketball 场景
```

Godot 负责真实游戏主体。TypeScript 负责 Puerts 风格业务脚本。微信侧不是游戏层。

## 硬约束

1. 本阶段只做微信小游戏商业闭环，不启动抖音或其它平台适配。
2. 最终验收必须是 Godot 游戏导出的微信小游戏。
3. 本 spec 中的“微信侧”特指 `game.js`、adapter 和平台 glue code；Puerts-style TypeScript 业务脚本虽然运行在小游戏 JS VM 中，但属于业务脚本资源，不属于微信平台层。
4. 微信 `game.js`、adapter 和平台 glue code 只允许负责启动、资源加载、平台输入转发、生命周期转发和日志证据采集。
5. 微信平台层不能实现篮球玩法、得分、球运动、场景重绘或替代渲染。
6. 不能使用 JS/canvas 重绘、marker fallback、`DirectVisualOverlay` 色块或自绘 visual demo 冒充最终游戏画面。
7. TypeScript 业务逻辑继续运行在 Puerts-style 宿主结构中，通过 PAPI 操作 Godot 对象，不能绕过 Godot 渲染、物理和场景所有权。
8. Godot 必须拥有篮球场景、FBX/mesh、球体、物理、碰撞、触发器、相机和渲染输出。
9. 本 spec 中的 commercial profile 指现有 `JSBRADGE_WECHAT_PROFILE=basketball` 在完成后具备商业验收语义，不新增一套并行的微信篮球实现。
10. 文档、设计、计划、验收记录默认使用中文；代码标识符、命令、平台 API 名称保留英文原文。

## 范围

本阶段完成微信商业版 Puerts Basketball 3D 可玩闭环：

- 对齐 Puerts Unity `projects/2_Basketball` 的核心玩法链路。
- 在 Godot 中构建真实 3D 篮球场景。
- 使用 Godot 物理对象表现篮球。
- 使用 Godot `Area3D` / signal 表现 `PrescoreTrigger` 和 `ScoredTrigger`。
- 使用微信触摸事件驱动 Puerts-style TS 输入状态。
- 使用 TS 业务逻辑完成按下蓄力、松开发球、延迟重生、得分判断。
- 使用 DevTools 自动化 gate 和真机证据包完成验收。

## 非目标

- 不做抖音、QQ、快手等其它平台。
- 不把微信侧自绘 canvas 当作商业渲染方案。
- 不把 A 阶段 direct renderer gate 当作商业完成。
- 不把 Godot 扭成 Unity 运行时的完整模拟层。
- 不在本阶段追求和 Unity 示例完全一致的美术材质效果，优先保证真实 Godot 3D、玩法闭环和微信稳定性。

## 架构设计

### TypeScript 业务层

目录：`sample-game/puerts-basketball/`

职责：

- 保留 `entry.ts` 导出的 `createGodotJsBehaviourHost` 和 `JSGameManager` / `JSBallBehaviour` factory 形态。
- 对齐 Puerts 原项目 `JSGameManager.mts` 的生命周期和输入逻辑。
- 按下时记录时间，松开时按 `0-1000ms` 换算 power。
- 发球时通过 PAPI 操作 Godot 球对象，而不是在微信侧绘制或计算画面。
- 球发出后延迟 `500ms` 生成下一颗球。
- `JSBallBehaviour` 只处理触发器业务状态，不拥有渲染职责。

### Godot 游戏层

目录：

- `godot-js-bridge-demo/scenes/basketball/`
- `godot-js-bridge-demo/scripts/basketball/`

职责：

- 承载真实 Basketball 主场景。
- 持有篮球场、篮架、篮板、篮筐、球、触发器、相机。
- 使用 Puerts 源工程导入的 FBX/纹理资产作为主要视觉资产。
- 使用 Godot `RigidBody3D`、`CollisionShape3D` 和物理材质表达篮球。
- 使用 Godot `Area3D` 与 signal 表达预得分和得分触发器。
- 暴露必要的 PAPI 可调用方法，例如 `spawn_ball`、`get_game_state`、`reset_game`。
- 保留必要诊断能力，但商业 profile 默认不展示验收色块。

### Bridge 层

目录：`godot-js-bridge-demo/scripts/bridge/`

职责：

- 将 Godot 生命周期转成 `godot.behaviour.start`、`godot.behaviour.update`、`godot.behaviour.trigger_enter`。
- 将 Godot 对象、属性、方法、信号映射为 Puerts-style PAPI 操作。
- 将微信触摸事件传入 TS input state。
- 保证对象句柄、Vector3、Dictionary、signal payload 可以稳定跨边界传输。

### 微信平台层

目录：

- `tools/package-wechat-minigame/`
- `wechat-host/`
- `godot-js-bridge-demo/build/wechatgame/`

职责：

- 生成微信小游戏包。
- 启动 Godot Web/WASM 和 PCK。
- 绑定微信 canvas。
- 转发微信触摸、生命周期和错误事件。
- 收集运行日志、截图和证据。
- 禁止在 basketball commercial profile 中启用 visual demo、自绘玩法或 marker fallback。

## 场景与玩法设计

### Puerts Unity 对齐目标

参考源工程：

- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSGameManager.mts`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Typescripts/JSBallBehaviour.mts`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/BasketballDemo.unity`
- `puerts/puerts_unity_webgl_demo/projects/2_Basketball/Assets/Scenes/Prefabs/Ball.prefab`

关键行为：

- `Start()` 生成第一颗球，并设置 `JSGameManager.instance`。
- `Update()` 读取鼠标或触摸输入。
- 按下时记录 `Date.now()`。
- 松开时计算 `power = min(1000, heldMs) / 1000`。
- 发球速度为 `Vector3(1 + 2 * power, 3 + 6 * power, 0)`。
- 发球前球为 kinematic / freeze 状态。
- 发球后解除 kinematic / freeze 并设置速度。
- 发球后 `500ms` 重新生成球。
- 球先经过 `PrescoreTrigger`，再经过 `ScoredTrigger` 才算有效得分。

### Godot 场景参数

Godot 场景需要迁移并校准 Puerts Unity 源工程的关键参数：

- 相机：参考 Unity `Main Camera`，FOV 约 `60`，位置约 `(-1.26, 10.76, -7.29)`，朝向篮筐与球场主体。
- 球生成点：参考 Unity `BallSpawnPoint`，位置约 `(2.95, 1.87, 0)`，按 Godot 坐标和资源实际方向校准。
- `PrescoreTrigger`：参考 Unity 位置约 `(5.69, 3.056, 0)`，尺寸约 `(0.7, 0.1, 0.7)`。
- `ScoredTrigger`：参考 Unity 位置约 `(5.69, 2.707, 0)`，尺寸约 `(0.5, 0.1, 0.5)`。
- 球 prefab：参考 Unity 半径 `0.5`、缩放 `0.3`、质量 `1`、重力开启、碰撞检测连续。
- 物理材质：参考 Unity `Ball.physicMaterial`，摩擦约 `0.6`，弹性约 `0.8`。

这些参数不要求机械复制坐标系，而要求在 Godot 中得到同等玩法效果：从生成点发球后可以朝篮筐运动，能触发预得分和得分链路，且画面构图清晰。

### 视觉与诊断

商业 profile 默认显示真实 Godot 3D 场景：

- 篮球场和篮架来自 Godot 场景资产。
- 篮球来自 Godot mesh 和物理对象。
- 篮筐、篮板、触发器位置可以由 Godot 节点表达。
- 画面中不显示 `DirectVisualOverlay` 色块。

诊断 profile 可以保留 `DirectVisual*` 辅助能力，用于定位 renderer、shader、截图检测问题，但这些能力不能参与商业验收通过条件。

## 微信运行时边界

微信小游戏包最终应类似 Puerts Unity WebGL：平台层启动引擎，游戏逻辑仍在引擎和 TS 桥接体系内运行。

`game.js` 允许做：

- 创建或获取微信 canvas。
- 加载 Godot JS/WASM/PCK 资源。
- 初始化微信适配层和 PAPI transport。
- 转发 `touchstart`、`touchmove`、`touchend`、`touchcancel`。
- 转发 `wx.onShow`、`wx.onHide`、错误和未处理 rejection。
- 记录结构化运行日志。

`game.js` 不允许做：

- 计算投篮 power。
- 更新球位置。
- 判断是否进球。
- 绘制篮球场、篮筐或球。
- 用 2D/WebGL 自绘内容替代 Godot renderer。
- 在 commercial profile 中启动 `papi-visual-demo-tick` 或等价自绘游戏循环。

## 错误处理与诊断

商业 profile 必须保留结构化失败信息。失败时不允许静默吞掉错误。

需要明确记录：

- Godot 是否启动。
- Godot 主场景是否为 Basketball。
- `renderStrategy` 是否为 `godot-webgl-direct`。
- `profileName` 是否为 `basketball`。
- PAPI smoke 是否通过。
- TS behaviour host 是否启动 `JSGameManager`。
- 是否收到微信触摸事件。
- 触摸事件是否进入 TS/Godot 输入状态。
- 发球后球对象状态是否变化。
- 是否触发 `PrescoreTrigger` 和 `ScoredTrigger`。
- 是否存在 fatal runtime error、wasm abort、shader blocker、unhandled rejection。
- 是否启用了被禁止的 fallback。

## 验收设计

### 自动化 Gate

基础回归：

```powershell
npm run check
npm test
npm run test:godot-basketball
```

微信商业包结构 gate：

- basketball commercial profile 指向 Godot Basketball 主场景。
- 包内包含 Puerts-style TS 资源。
- 包内包含 Godot WASM/PCK/JS 资源。
- commercial profile 禁用微信侧 visual demo 和 marker fallback。
- package manifest 明确记录 Godot direct renderer、profile、资源来源和禁用项。

Godot 场景一致性 gate：

- 检查相机、球生成点、触发器位置和尺寸。
- 检查球为 `RigidBody3D`，有 mesh 和 collision。
- 检查球物理参数接近 Puerts Unity 源项目。
- 检查真实 FBX/mesh 资产进入 Godot 场景。
- 检查 `DirectVisualOverlay` 不参与 commercial profile 默认画面。

DevTools 运行 gate：

- 启动微信开发者工具。
- Godot 成功启动并加载 Basketball 主场景。
- PAPI smoke 通过。
- `JSGameManager` 生命周期启动。
- 微信触摸事件能进入 TS/Godot。
- 蓄力松手后球状态变化。
- 得分链路能通过状态或日志证明。
- 不存在 fatal、abort rejection、shader blocker。

截图与帧变化 gate：

- 截图分析不再以 `DirectVisualOverlay` 色块为通过依据。
- 截图必须能证明真实 Godot 3D 场景存在。
- 多帧分析必须能证明游戏画面随时间或交互发生变化。
- marker fallback 或自绘 demo 被识别时直接失败。

防回退 gate：

- commercial profile 启用 JS/canvas 游戏重绘时失败。
- commercial profile 启用 marker fallback 时失败。
- commercial profile 用 `DirectVisualOverlay` 作为通过依据时失败。
- 微信侧出现投篮、得分或球运动业务逻辑时失败。

### 真机证据

最终至少保留一次微信真机运行证据包，证据包包含：

- `jsbradge.package.json`
- `wechat-devtools-runtime-log.json` 或等价运行报告
- 真机截图
- `device.json`
- 设备型号
- 微信版本
- 基础库版本

证据包使用以下命令校验：

```powershell
npm run validate:wechat-device-evidence
```

真机证据必须来自同一个 Godot Basketball 微信包，不能使用专门为真机替换的另一套实现。

## 完成定义

本阶段完成时必须同时满足：

- 微信 DevTools 能打开 Godot 导出的 Basketball 小游戏包。
- 画面是 Godot 真实 3D Basketball 场景。
- 触摸蓄力投篮可以驱动 Godot 球体。
- 有效进球走完整 `PrescoreTrigger -> ScoredTrigger -> 得分` 链路。
- TS 业务逻辑通过 Puerts-style PAPI 操作 Godot 对象。
- 微信侧没有篮球游戏业务逻辑。
- 无 fatal、wasm、shader blocker 或未处理 rejection。
- 自动化 gate 通过。
- 至少有一份真机证据包通过校验。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| Godot Web 在微信真机上的 WebGL 能力和 DevTools 不一致 | DevTools 通过但真机失败 | 真机证据作为完成定义的一部分，并保留结构化 renderer report |
| 去掉 `DirectVisualOverlay` 后截图识别不稳定 | 自动化 gate 误判 | 改为真实场景特征、帧变化和运行状态组合判断 |
| 过度复制 Unity API 形态 | Godot 工程变复杂 | 只对齐 Puerts 业务边界和玩法行为，不做完整 Unity 兼容层 |
| 微信侧历史 visual demo 代码误进入商业 profile | 验收被污染 | 增加防回退 gate，扫描 package 和运行日志 |
| 物理参数从 Unity 迁到 Godot 后手感不同 | 投篮难以稳定进球 | 以可玩闭环为准校准 Godot 坐标、重力、材质、触发器尺寸 |

## 后续流程

本 spec 通过 review 后，进入 Superpowers `writing-plans`，拆成可执行任务。实施阶段按微信商业版闭环推进，不切换到其它平台。
