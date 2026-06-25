# GDScript 运行时代码收敛设计

## 背景

当前 `JsBradge` 已经完成微信、抖音、Windows、Android 的商业级运行闭合，并完成高性能 Runtime 的 typed binding / typed ABI 门禁。但项目内仍然存在较多 `.gd` 文件。经过审计，这些 `.gd` 文件分为两类：

1. 合理保留类：Godot 编辑器插件、headless 自动验收脚本、截图采集工具、兼容性探针。
2. 需要收敛类：发布场景中承载业务或运行时桥接热路径的 GDScript。

真正需要处理的是第二类。尤其是 `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`，它仍然负责球体创建、Unity 对齐参数、物理服务、得分状态、`get_shot_velocity()`、`record_prescore()`、`record_score()` 等能力。虽然篮球输入、蓄力、发球时序、重生调度已经由 `sample-game/puerts-basketball/*.ts` 驱动，但当前状态仍不能说是“发布场景零业务 GDScript”。

本阶段目标不是删除所有 `.gd`，而是建立商业项目可解释、可验证、可维护的边界：**发布场景业务逻辑不写 GDScript；GDScript 只允许作为编辑器工具、自动验收脚本、开发辅助工具或极薄启动胶水存在。**

## 目标

1. 明确 `.gd` 白名单边界，避免把测试工具和编辑器插件误判为商业运行时问题。
2. 将篮球发布场景中的业务决策从 GDScript 收敛到 TypeScript。
3. 将高频运行时桥接能力继续向 C++ typed binding / typed ABI 收敛，避免 GDScript 成为商业热路径。
4. 为发布场景增加自动门禁：非白名单 `.gd` 不得挂载到商业验收场景。
5. 保留 Godot 真实场景、真实物理、真实渲染，不允许小游戏侧重绘或业务 fallback。

## 非目标

1. 不删除 `tests/*.gd`，因为 Godot headless 验收仍需要它们。
2. 不删除 `tools/*.gd`，因为截图、帧采集、渲染探针属于开发工具。
3. 不删除 `addons/jsbradge_editor/*.gd`，Godot 编辑器插件仍可用 GDScript 实现。
4. 不在本阶段承诺 iOS/macOS 闭合。
5. 不为了“文件数好看”删除可审计的工具脚本。

## 方案选型

### 方案 A：删除所有 GDScript

优点是口径最简单。缺点是会破坏 Godot 编辑器插件、headless 验收和开发工具，且不符合 Godot 项目常规工作流。该方案不采用。

### 方案 B：只保留测试和工具，发布场景零 GDScript

这是推荐方案。发布场景中不再挂载业务 GDScript；场景服务通过 C++ typed binding 或可验证的 TS 驱动节点完成。测试、工具、编辑器插件保留 GDScript，但被白名单门禁约束。

### 方案 C：保持现状，仅文档解释

优点是成本最低。缺点是无法消除“商业项目是否仍依赖 GDScript 业务逻辑”的疑问，也不符合对标 Puerts 的长期目标。该方案不采用。

最终采用 **方案 B**。

## 架构设计

### 分层边界

```text
TypeScript 游戏层
  - 输入、蓄力、发球、重生、计分流程
  - 业务状态和业务事件
  - 通过 typed API 调用 Godot 对象

C++ Runtime / typed binding 层
  - JS 引擎接入
  - 对象句柄、生命周期、typed return
  - 高频 Godot API、属性、信号绑定
  - 发布场景运行时服务

Godot 场景层
  - .tscn、资源、模型、材质、灯光、相机、碰撞形状
  - 不承载游戏业务决策

GDScript 白名单层
  - 编辑器插件
  - headless 测试脚本
  - 开发工具和截图工具
  - 非发布场景演示入口
```

### 篮球场景职责收敛

`sample-game/puerts-basketball/JSGameManager.ts` 继续作为篮球主业务入口，负责：

- 首球生成。
- 鼠标和触摸输入消费。
- 蓄力时长和 `power` 计算。
- 发球时序。
- 500ms 重生调度。
- 当前球引用管理。

`sample-game/puerts-basketball/JSBallBehaviour.ts` 继续负责：

- `PrescoreTrigger -> ScoredTrigger` 顺序判定。
- 得分事件记录。
- 与 `JSGameManager` 协作更新业务状态。

`basketball_game_manager.gd` 当前承载的能力需要拆分：

- 场景安装、Unity 对齐参数、球体创建、物理材质、触发器注册，迁往 C++ `BasketballRuntimeService` 或 generated typed binding。
- `get_shot_velocity()` 的决策参数迁往 TS；C++ 只提供向量构造、物理属性设置和必要的 Godot 对象服务。
- `record_prescore()`、`record_score()` 的业务状态迁往 TS；Godot 侧只负责真实 trigger 事件转发。
- 本地 GDScript `_input -> shoot_ball` shortcut 禁止出现在商业验收路径。

### 发布场景 GDScript 白名单

商业发布场景允许引用以下 `.gd`：

- `addons/jsbradge_editor/*.gd`：仅编辑器启用，不进入发布包热路径。
- `tests/*.gd`：仅 headless 自动验收。
- `tools/*.gd`：仅开发工具。
- 明确标记为 `dev_only` 的非发布演示场景脚本。

商业发布场景禁止引用以下 `.gd`：

- `scripts/basketball/*.gd`
- `scripts/bridge/web_papi_dispatcher.gd`
- `scripts/bridge/bridge_runtime.gd` 中任何 PAPI 字符串分发热路径
- 任何实现输入、发球、重生、计分、物理业务决策的脚本

## 数据流

```text
微信/抖音/Windows/Android 输入事件
  -> Godot 输入系统或小游戏宿主输入适配
  -> JS runtime
  -> JSGameManager.Update()
  -> typed binding 调用 Godot 对象服务
  -> Godot 真实 RigidBody3D 运动
  -> Godot trigger/signal
  -> typed callback
  -> JSBallBehaviour.OnTriggerEnter()
  -> TS 计分状态更新
  -> 日志、快照、人工验收
```

该链路中，业务判断必须发生在 TS；Godot 只提供真实引擎对象和事件。

## 门禁设计

新增或强化以下自动门禁：

1. `test:commercial-gdscript-boundary`
   - 扫描商业发布场景 `.tscn`。
   - 解析 `ext_resource type="Script"`。
   - 若发现非白名单 `.gd`，测试失败。

2. `test:basketball-business-ts-owned`
   - 检查篮球业务关键词的归属。
   - `shootBall`、`spawnBall`、`score`、`respawn`、`power` 必须由 TS 链路提供验收证据。
   - GDScript 中若仍存在同名能力，必须标记为 dev-only 或从发布场景断开。

3. `test:no-papi-hotpath-commercial-scenes`
   - 商业场景不得依赖字符串 `papi.object.call` 热路径完成篮球业务。
   - 通用 PAPI 兼容层可以保留，但不能作为篮球商业验收通过依据。

4. `test:commercial-release-scenes`
   - 微信、抖音、Windows、Android 打包入口必须指向商业发布场景。
   - 入口场景不能回落到 `main.tscn` 或旧 demo 场景。

## 迁移顺序

1. 先加门禁，不改运行时行为，暴露当前发布场景中实际引用的 `.gd`。
2. 新增 C++/TS 可调用的篮球场景服务接口，覆盖球体创建、触发器事件、物理属性设置。
3. 调整篮球发布场景，移除 `basketball_game_manager.gd` 挂载，改为 TS + typed binding 驱动。
4. 移除商业路径对 `bridge_runtime.gd` / `web_papi_dispatcher.gd` 的依赖。
5. 重建微信、抖音、Windows、Android 包，复跑自动门禁和人工验收。
6. 清理废弃的运行时 GDScript，保留测试、工具、编辑器插件脚本。

## 验收标准

自动验收必须通过：

- `npm.cmd run test:commercial-gdscript-boundary`
- `npm.cmd run test:basketball-business-ts-owned`
- `npm.cmd run test:no-papi-hotpath-commercial-scenes`
- `npm.cmd run test:high-performance-commercial-next`
- `npm.cmd run test:high-performance-runtime-commercial`
- `npm.cmd run validate:native-v8-target-evidence-closed`

人工验收必须覆盖：

- 微信小游戏篮球点击发射正常。
- 抖音小游戏篮球点击发射正常。
- Windows V8 包篮球点击发射正常。
- Android V8 包篮球点击发射正常。
- 四端启动无 fatal/error。
- 日志能证明业务链路由 TS behaviour 驱动。

## 完成定义

本阶段完成时，可以声明：

- 项目仍保留 GDScript，但仅限测试、工具、编辑器插件或非发布辅助脚本。
- 商业发布场景不再挂载业务 GDScript。
- 篮球业务链路由 TS 驱动，通过 typed binding 操作 Godot 真实对象。
- 高频商业路径不依赖 GDScript PAPI 字符串分发。
- 微信、抖音、Windows、Android 重新打包并通过人工验收。

本阶段完成时，仍不能声明：

- iOS/macOS 已闭合。
- 所有 Godot 编辑器插件都已原生化。
- 已同机超过 Puerts 或 GodotJS，除非有真实同机 benchmark 输入。
