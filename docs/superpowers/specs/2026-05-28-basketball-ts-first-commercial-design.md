# Basketball TS-first 商业玩法收敛设计

## 背景

当前 Basketball 迁移已经完成了两条关键基础线：Godot 本地场景与 Puerts Unity 参考表现基本对齐，Godot 导出的微信小游戏也能在微信开发者工具中显示真实 Godot 3D 篮球场景并通过 runtime gate。最新修复还解决了 `JSGameManager.instance` 在异步 `spawnBall()` 前未发布导致的微信 runtime 竞态问题。

但这还不是最终商业形态。当前 Godot 侧 `BasketballGameManager.gd` 仍然承担了一部分游戏流程能力，例如本地输入、发球、重生、计分状态维护和测试 shortcut。它适合支撑本地验证和 PAPI 服务，但如果商业玩法主要依赖 GDScript，项目就偏离了 Puerts 的核心价值：游戏内容应由 TypeScript 开发，Godot 负责真实场景、物理、渲染和宿主能力。

本阶段目标是把 Basketball commercial profile 收敛为 TS-first：TypeScript 驱动玩法流程，Godot 只提供真实引擎对象和受控 PAPI 能力，微信侧只做平台适配。

## 设计结论

采用渐进式 TS-first 收敛，不做一次性大拆。

第一阶段只处理 Basketball 商业主链路：首球生成、触摸蓄力、松手发球、500ms 重生、`PrescoreTrigger -> ScoredTrigger` 计分。完成后，微信 runtime 和 TS port 回归必须能证明这些行为来自 `sample-game/puerts-basketball` 的 TS behaviour，而不是微信侧代码或 Godot GDScript shortcut。

Godot 仍然保留必要的 `BasketballGameManager.gd`，但它的职责被明确限制为场景宿主和 PAPI 服务：创建真实球体、设置物理属性、注册对象句柄、提供状态快照、接收 TS 发来的低层操作。Godot 不再作为 commercial profile 的玩法决策所有者。

## 硬约束

1. 商业玩法逻辑默认写在 `sample-game/puerts-basketball/*.ts`。
2. 微信 `game.js`、adapter 和 packaging runtime 不允许实现篮球玩法、计分、球运动、重生或场景重绘。
3. Godot 侧可以创建真实场景和物理对象，但不应在 commercial 验收里用 GDScript 输入 shortcut 代替 TS 输入链路。
4. TS 必须通过 PAPI/BridgeRuntime 操作 Godot 对象，不绕过 Godot 渲染、物理和场景所有权。
5. `DirectVisualOverlay`、marker fallback、canvas validation、微信侧自绘都不能作为 commercial profile 通过依据。
6. 所有新增文档、spec、计划、验收记录默认中文；代码标识符、命令和 API 名称保留英文。
7. 先只做微信 Basketball，不启动抖音或其它小游戏平台。

## 分层职责

### TypeScript 业务层

目录：`sample-game/puerts-basketball/`

职责：
- `JSGameManager.Start()` 发布 manager 实例并生成首球。
- `JSGameManager.Update()` 消费微信/Godot 转发来的输入状态。
- TS 计算按压时长和 `power = min(1000, heldMs) / 1000`。
- TS 触发发球，设置当前球的 freeze/velocity。
- TS 负责发球后 500ms 重生下一颗球。
- `JSBallBehaviour.OnTriggerEnter()` 负责预得分和得分顺序判定。
- TS 输出可结构化验证的 touch、shot、respawn、score 证据。

### Godot 宿主层

目录：
- `godot-js-bridge-demo/scenes/basketball/`
- `godot-js-bridge-demo/scripts/basketball/`
- `godot-js-bridge-demo/scripts/bridge/`

职责：
- 持有真实 Basketball 3D 场景、相机、灯光、FBX、材质和碰撞。
- 创建 `RigidBody3D` 篮球、碰撞体、物理材质和 `JSBallBehaviourHost`。
- 暴露 TS 所需 PAPI 方法，例如 `spawn_ball`、`get_game_state`、`record_prescore`、`record_score`。
- 注册稳定对象句柄，让 TS 可以调用 Godot 对象。
- 转发 Godot 生命周期、physics trigger 和必要状态。
- 保留 headless/local parity 验证能力，但 commercial 证据必须区分 TS 驱动和本地调试 shortcut。

### 微信平台层

目录：
- `tools/package-wechat-minigame/`
- `wechat-host/`
- `godot-js-bridge-demo/build/wechatgame/`

职责：
- 启动 Godot Web/WASM/PCK。
- 加载 Puerts-style TS bundle。
- 创建 behaviour host。
- 转发微信 touch 事件到 TS input context。
- 收集 runtime log、截图和验收报告。
- 禁止在 commercial profile 中写篮球玩法逻辑。

## 数据流

```text
微信 touch 事件
  -> package runtime input hooks
  -> GodotJsBehaviourHost context.input
  -> JSGameManager.Update()
  -> JSGameManager.shootBall(power)
  -> PAPI papi.object.set/currentBall.linear_velocity
  -> Godot RigidBody3D 真实物理运动
  -> Godot Area3D trigger_enter
  -> JSBallBehaviour.OnTriggerEnter()
  -> JSGameManager.instance._mb.call(record_prescore/record_score)
  -> Godot 记录当前真实球得分状态
  -> runtime log / state snapshot 验收
```

这个链路中，微信平台层只转发输入，Godot 只执行真实对象操作，玩法流程由 TS 决定。

## 实现范围

本阶段包括：
- 为 TS-first 商业链路增加回归测试。
- 让微信 Basketball runtime smoke 通过 TS touch/update 链路证明发球，不再直接调用 Godot `shoot_ball` 作为商业玩法证据。
- 为 TS 发球、重生、计分增加更明确的 runtime log 或 smoke evidence。
- 调整 Godot headless 验收文案和断言，区分“Godot PAPI 服务存在”和“TS 商业玩法链路通过”。
- 增加防回退测试，扫描或验证微信 runtime 不包含篮球玩法 shortcut。

本阶段不包括：
- 完整 Unity API 兼容层。
- 抖音、QQ、快手等其它平台。
- 大规模拆分 `BasketballGameManager.gd`。
- 像素级材质完全一致性优化。
- 真机性能优化和包体优化。

## 错误处理与诊断

失败时必须能定位到具体层级：
- TS behaviour host 未安装。
- `JSGameManager` 未启动。
- 输入事件未进入 TS context。
- TS update 未触发发球。
- PAPI dispatcher 不可用。
- Godot 对象句柄不存在。
- 当前球无效或不是当前 scoring ball。
- 触发器顺序错误。
- 微信侧出现禁用的 fallback 或自绘逻辑。

runtime log 需要保留 `fatalCount=0`、`errors=0` 的硬门槛。任何 TS behaviour event failed、PAPI smoke failed、Godot render blocked 都不能被吞掉。

## 验收设计

### TS 单元/端到端回归

`npm run test:puerts-basketball-port` 必须证明：
- `JSGameManager.Start()` 在异步 spawn 前发布实例。
- touch start/update/touch end/update 会触发 TS 发球。
- 发球 velocity 公式与 Puerts 参考一致。
- TS 调度 500ms 重生。
- `JSBallBehaviour` 只在 `PrescoreTrigger -> ScoredTrigger` 顺序下计分。

### Godot 本地回归

`npm run test:godot-basketball` 和 `npm run test:godot-basketball-parity` 必须继续证明：
- 真实场景、球、触发器、物理和 PAPI 服务存在。
- `spawn_ball`、`record_prescore`、`record_score` 能被 TS/PAPI 调用。
- 本地输入 shortcut 只作为编辑器或 headless 辅助验证，不作为 commercial TS-first 通过证据。

### 微信 runtime 回归

`npm run test:wechat-basketball-runtime-log` 必须证明：
- profile 是 `basketball`。
- render strategy 是 Godot direct。
- 真实 Godot Basketball 场景可见。
- TS touch input observed。
- TS shot state changed。
- TS score chain observed。
- 禁止 canvas validation fallback、marker fallback、direct visual overlay pass。
- `fatalCount=0` 且 error 日志为 0。

### 防回退

需要新增或增强测试，确保：
- 微信 runtime 的 Basketball smoke 不直接调用 `papi.object.call(shoot_ball)` 来模拟商业发球。
- 微信平台层不包含 `record_score`、`record_prescore`、`linear_velocity` 等玩法 shortcut，除非它们出现在 TS bundle 或通用 PAPI 参数转发语境中。
- commercial policy 中 `puertsTsOwnsBusinessLogic=true` 继续写入 package manifest。

## 完成定义

本阶段完成时必须同时满足：
- TS-first spec 和 implementation plan 已提交。
- Basketball 商业主链路的自动化测试通过。
- 微信 runtime 证据显示发球、触摸、计分来自 TS behaviour 链路。
- Godot 仍然输出真实 3D 场景和真实物理对象。
- 微信侧没有篮球玩法实现或自绘 fallback。
- 微信人工包必须远程加载 `.pck`，且默认跳过 PAPI smoke。
- 本地/编辑器 TS-first 阶段必须有 `test:basketball-local-ts-first` 证据。
- `editor_ts_first_enabled` 打开后，Godot 不得用 GDScript `_input -> shoot_ball` 作为玩法入口。
- 文档明确记录当前适配器仍未达到完整 Puerts 商业 API 面，只是完成 Basketball TS-first 商业切片。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 过早删除 GDScript 辅助逻辑 | 破坏 Godot 本地验收和 PAPI 服务 | 本阶段只收敛商业证据，不大拆宿主 |
| runtime smoke 仍直接调用 Godot shortcut | 看似通过但不是 TS-first | 增加防回退测试，禁止 commercial smoke 用 `shoot_ball` shortcut |
| TS 与 Godot 双方都维护得分状态 | 状态分裂 | TS 判定顺序，Godot 只验证当前真实球并承载 score |
| 微信平台层为了验收加入玩法代码 | 破坏迁移目标 | 扫描 package runtime 和 adapter，禁止篮球玩法关键字出现在平台逻辑中 |
| 适配器能力被误判为商业完备 | 后续接商业项目风险高 | 文档明确当前只完成 Basketball 切片，后续还需 Puerts API 面矩阵 |

## 后续流程

本 spec 通过 review 后，进入 Superpowers `writing-plans`，拆成可执行任务。推荐先做防回退测试，再改微信 runtime smoke，最后收紧 Godot/TS 证据口径。
