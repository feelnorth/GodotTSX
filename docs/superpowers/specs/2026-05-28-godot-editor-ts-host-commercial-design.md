# Godot 编辑器 TS Host 商业化设计

## 背景

Basketball 微信商业切片已经证明了一个关键方向：Godot 可以导出微信小游戏，微信侧只做平台适配，玩法逻辑由 `sample-game/puerts-basketball` 的 TypeScript 驱动，Godot 承载真实 3D 场景、物理、渲染和 PAPI 服务。

但这还不是完整商业开发链路。商业项目不能只在微信包里证明 TS 能跑，也不能依赖 Node harness 作为主要开发体验。对标 Puerts，开发者应在编辑器/本地运行时就能用 TypeScript 写业务、跑业务、验证业务；Godot/GDScript 只负责宿主、PAPI、场景和引擎对象，不应继续承载游戏玩法。

本阶段目标是建设 **Godot 编辑器内 TS-first 商业开发链路 MVP**：让 Godot 本地运行时可以把 lifecycle、update、trigger、input 等事件发给本机 TS Host，并允许 TS 通过统一 PAPI 调回 Godot 对象。Basketball 继续作为第一条验收样板，但架构必须抽成通用 SDK 能力，不能做成 Basketball 特判。

## 目标

1. Godot 编辑器/本地运行时可以启动或连接一个 TypeScript Host。
2. TS Host 加载同一类 Puerts-style TS bundle，并创建 `JSGameManager`、`JSBallBehaviour` 等 behaviour 实例。
3. Godot `JsBehaviourHost.gd` 负责把 ready/process/trigger/input 转成通用 behaviour event。
4. TS 通过通用 PAPI 调用 Godot 对象：对象引用、属性 get/set、方法 call、信号、资源和基础场景操作。
5. API 能力用矩阵文档和自动化测试验收，不依赖某一个 demo 的隐含行为。
6. Basketball 在编辑器 TS-first 模式下必须由 TS 驱动玩法，不再用 GDScript `_input -> shoot_ball` 作为玩法入口。
7. 微信侧继续复用同一套 TS bundle 与 PAPI 语义，平台层只做启动、输入、生命周期、资源加载和日志。

## 非目标

本阶段不做以下内容：

- 不一次性实现完整 Puerts/Unity API。
- 不启动抖音、QQ、快手等其它小游戏平台。
- 不做完整 IDE 调试器、断点调试或源码映射体验。
- 不做复杂热更、增量编译守护和线上版本管理。
- 不把所有 Godot ClassDB 类型一次性生成成完整 TS SDK。
- 不以新增微信 canvas fallback、marker fallback 或自绘层作为验收手段。

## 商业分层

### TypeScript 业务层

目录：

- `sample-game/puerts-basketball/`
- 后续新增的商业样例目录

职责：

- 编写游戏业务逻辑、生命周期响应、输入处理、玩法状态流转。
- 通过 `GodotObjectRef`、PAPI client 或后续生成的 Godot API facade 操作 Godot 对象。
- 输出结构化业务事件，供编辑器、本地自动化和微信 runtime 统一验收。
- 不直接依赖微信平台 API。
- 不通过 GDScript shortcut 完成玩法。

### JS Core SDK 层

目录：

- `js-core/`

职责：

- 提供通用 `GodotBridgeHost`、PAPI client、Variant 编解码、ObjectRef、SignalRef、错误类型。
- 提供 Puerts-style behaviour runtime 的通用能力，而不是 Basketball 专属实现。
- 提供 API 能力矩阵与类型测试。
- 保证 Node、本地编辑器 TS Host、微信 runtime 能复用同一套语义。

### Godot Host 层

目录：

- `godot-js-bridge-demo/scripts/bridge/`
- 后续可拆出的商业 Godot addon/runtime 目录

职责：

- `BridgeRuntime.gd` 只负责 PAPI dispatcher、Object registry、Variant codec、Signal bridge、错误返回和事件发送。
- `JsBehaviourHost.gd` 对标 Puerts `JsMonoBehaviour`，只负责生命周期与触发器事件转发。
- 新增编辑器 TS Host 客户端，负责启动/连接本机 TS Host、发送事件、接收 PAPI 请求并同步/异步返回结果。
- Godot 业务场景脚本只保留必要宿主职责，不写商业玩法逻辑。

### 平台层

目录：

- `tools/package-wechat-minigame/`
- `wechat-host/`

职责：

- 启动 Godot Web/WASM/PCK。
- 加载 TS bundle。
- 转发微信 touch/lifecycle 到 TS Host。
- 采集 runtime log、截图和验收证据。
- 不实现业务玩法。

## 编辑器 TS Host 通信模型

本阶段推荐采用 **本机 Node TS Host 进程 + Godot 本地桥接客户端**。

原因：

- 与现有 Node harness 和微信打包 TS bundle 复用成本低。
- 不要求立刻嵌入 QuickJS/V8/GDExtension，风险更低。
- 编辑器期可先获得商业可用的 TS-first 开发体验。
- 后续仍可替换为嵌入式 JS VM，PAPI 和 behaviour event 协议保持稳定即可。

通信协议采用 JSON message：

- Godot -> TS Host：`behaviour_event`
- TS Host -> Godot：`api_call`
- TS Host -> Godot：`api_batch`
- Godot -> TS Host：`api_result`
- Godot -> TS Host：`godot.signal`
- 双向：`runtime_log`
- 双向：`fatal`

传输方式先使用本机 TCP/WebSocket 二选一，实施计划中根据现有依赖选择最小可落地方案。无论传输层如何，协议语义必须与微信 `__jsbradgeDispatchJson` / `__jsbradgeReceiveGodotEvent` 保持一致。

## API 矩阵

第一阶段商业 API 面只覆盖 Basketball 和通用商业主干需要的最小集合：

| 能力 | PAPI | 验收口径 |
| --- | --- | --- |
| 节点获取 | `papi.node.get` | TS 可按路径拿到场景节点 ObjectRef |
| 子/父节点 | `papi.node.get_child`、`papi.node.get_parent` | TS 可遍历基本节点关系 |
| 对象属性 | `papi.object.get`、`papi.object.set` | TS 可读写 `freeze`、`linear_velocity`、`position` 等属性 |
| 对象方法 | `papi.object.call` | TS 可调用 `spawn_ball`、`get_game_state` 等宿主方法 |
| 对象有效性 | `papi.object.is_valid`、`papi.object.release` | TS 可判断对象生命周期，释放引用 |
| 信号 | `papi.signal.connect`、`papi.signal.disconnect` | Godot signal 能回到 TS callback/event |
| 资源 | `papi.resource.load` | TS 可加载基础资源并拿到 ObjectRef |
| 场景实例化 | `papi.scene.instantiate` | TS 可实例化 PackedScene |
| 场景切换 | `papi.scene.change_to_file`、`papi.scene.reload_current` | TS 可触发基础场景切换 |
| 单例 | `papi.singleton.get` | TS 可获取可用 Engine singleton |
| Variant | Vector2/3/4、Color、Quaternion、Basis、Transform、Array、Dictionary、ObjectRef | 编解码双向保持类型标识 |
| 错误 | `ok=false`、`errorCode`、`details` | 错误不能被吞掉，必须带 operation、target、stack/context |

矩阵中的每一项都必须有自动化测试。测试必须区分“协议支持”与“Basketball 使用到了它”，不能用 Basketball 通过来替代 API 矩阵通过。

## Basketball 验收口径

Basketball 在本阶段的职责是验证商业链路，而不是定义架构。

编辑器 TS-first 模式下必须满足：

- `editor_ts_first_enabled=true` 时，Godot 不预生成 GDScript-owned ball。
- Godot 本地输入不走 `_input -> shoot_ball`。
- `JSGameManager.Start()` 由 TS Host 调用并通过 PAPI 生成首球。
- touch/mouse 输入通过通用 input event 进入 TS context。
- 发球速度由 TS 公式计算，并通过 `papi.object.set(linear_velocity)` 写入 Godot。
- `PrescoreTrigger -> ScoredTrigger` 由 `JSBallBehaviour.OnTriggerEnter()` 判定。
- Godot 只验证当前真实球、场景、物理和 score 状态。
- 微信与编辑器使用同一套 TS bundle 和同一套 PAPI 语义。

## 错误处理

商业 runtime 必须把错误分层暴露：

- TS Host 启动失败：Godot 输出明确错误，编辑器验证失败。
- TS bundle 加载失败：包含 bundle 路径、入口函数和原始错误。
- behaviour factory 不存在：包含 className、handle、host path。
- PAPI 调用失败：包含 op、target、property/method、errorCode。
- Variant 编解码失败：包含 `__godotType`、字段名和原始值摘要。
- 信号回调失败：包含 callbackId、signalName 和参数数量。
- 连接断开：Godot 进入明确 disconnected 状态，不能假装 TS-first 通过。

任何 `fatal`、未处理 promise rejection、PAPI failed、behaviour event failed 都不能被验收脚本吞掉。

## 测试策略

### JS Core 单元测试

覆盖：

- ObjectRef get/set/call/release/is_valid。
- Signal connect/disconnect 和事件分发。
- Variant 编解码。
- API 错误结构。
- behaviour host 生命周期和 trigger event。

### Godot Headless 测试

覆盖：

- `BridgeRuntime.gd` API 矩阵。
- 编辑器 TS Host 连接状态。
- behaviour event 从 Godot 发出并被 TS Host 处理。
- TS Host 发起 PAPI 调用并改变真实 Godot 对象。
- 断开/错误时失败，而不是 fallback 到 GDScript 玩法。

### Basketball 商业样板测试

覆盖：

- 编辑器 TS-first Basketball。
- 微信 TS-first Basketball。
- 两端业务事件名称一致：`basketball-ts-ball-spawned`、`basketball-ts-shot`、`basketball-ts-prescore`、`basketball-ts-score`。
- 禁止 GDScript gameplay shortcut 作为 commercial 通过证据。

### 防回退测试

覆盖：

- 平台层不得包含 Basketball 业务实现。
- `BridgeRuntime.gd` 不得出现 Basketball 专属分支。
- `js-core/` 不得依赖 `sample-game/puerts-basketball`。
- Godot 编辑器 TS-first 模式不得自动退回本地 GDScript 输入玩法。

## 完成定义

本阶段完成时必须同时满足：

- 已提交本 spec 和对应 implementation plan。
- 有一套可运行的 Godot 编辑器/本地 TS Host MVP。
- API 矩阵中的第一阶段能力均有自动化测试。
- Basketball 可在编辑器 TS-first 模式下由 TS Host 驱动玩法。
- 微信 Basketball 仍复用同一 TS bundle 和 PAPI 语义。
- 平台层、BridgeRuntime、js-core 均无 Basketball 专属特判。
- 文档明确记录当前仍是 Puerts-like 商业运行时 MVP，不是完整 Puerts API 兼容层。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 本机 Node Host 与未来嵌入 JS VM 差异过大 | 后续迁移成本高 | 稳定 JSON 协议和 PAPI 语义，传输层可替换 |
| 同步 PAPI 与异步进程通信冲突 | TS 业务代码复杂化 | 第一阶段统一 Promise API，禁止假同步 |
| API 矩阵膨胀 | 阶段失控 | 只做 Basketball 和商业主干需要的最小 API 面 |
| Godot 脚本继续承载玩法 | 偏离 Puerts-like 目标 | 防回退测试扫描 GDScript shortcut 和平台业务逻辑 |
| 错误被日志吞掉 | 商业验收虚假通过 | fatal/error 作为硬门槛，自动化必须失败 |
| 只适配 Basketball | SDK 泛化不足 | 本阶段锁通用 API 矩阵，后续增加第二商业样例 |

## 后续流程

本 spec 通过 review 后，进入 Superpowers `writing-plans`，拆成可执行任务。推荐实施顺序：

1. 先写 API 矩阵与防回退测试。
2. 抽出通用 behaviour host/TS host 协议类型。
3. 实现本机 TS Host 进程和 Godot 连接客户端。
4. 接入 Basketball 编辑器 TS-first 验收。
5. 回归微信 Basketball，确认同一 TS bundle 与 PAPI 语义未破坏。

## 实施记录

- `npm run test:editor-ts-host-boundary`：覆盖商业边界和防 Basketball 特判。
- `npm run test:editor-ts-host-protocol`：覆盖通用 behaviour runtime、ObjectRef、Variant、协议校验和 fatal/error 结构。
- `npm run test:editor-ts-host-node`：覆盖 Node TS Host 与 mock Godot TCP 通信。
- `npm run test:godot-editor-ts-host-client`：覆盖 Godot `EditorTsHostClient`、BridgeRuntime snapshot 和场景接入。
- `npm run test:godot-editor-ts-host`：覆盖 Godot headless 连接 TS Host，并由 TS Start 生成 Basketball 首球；验收包含 TS runtime log `basketball-ts-ball-spawned` 和无 GDScript 预生成球断言。
