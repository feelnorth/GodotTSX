# 当前方案商业级架构审计报告

审计日期：2026-06-25

审计结论：当前仓库不能继续声明为“完整商业级方案”。微信、抖音、Windows、Android 的篮球样例已经能运行并通过人工体验验收，但代码结构仍然把篮球样例、验收 profile 和部分游戏/场景业务固化进通用运行时、平台适配和测试门禁。这个状态更准确地说是“篮球商业验收切片跑通”，不是 Puerts/GodotJS 级别的通用商业开发方案。

## 审计范围

- `native/jsbradge_runtime/`：原生 JS runtime、ScriptLanguage、typed binding、typed ABI、运行时后端。
- `js-core/`、`sample-game/`：TS API、业务脚本、PAPI/typed API 封装。
- `wechat-host/`、`douyin-host/`、`mini-game-host/`、`tools/package-*`：小游戏宿主和打包流程。
- `godot-js-bridge-demo/`：Godot 示例工程、TS 挂载、GDScript、导出配置。
- `tests/`、`docs/`：商业门禁、验收文档、对比报告。

## P0 问题：通用 runtime 被篮球业务污染

现状证据：

- `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h:13` 定义了 `JsBradgeBasketballRuntimeService`。
- `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h:21-27` 暴露 `spawn_ball`、`get_shot_velocity`、`record_prescore`、`record_score`。
- `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp:124` 创建篮球，`161` 计算投篮速度，`246` 记录 prescore，`256` 记录 score。
- `native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp:348` 起处理 Unity mesh collider，`386` 起处理 Unity camera metadata，`401` 起处理 Unity light metadata，`420` 起处理 Unity scene material。
- `native/jsbradge_runtime/build/scons/runtime_sources.py:5` 将 `gameplay/jsbradge_basketball_runtime_service.cpp` 编入通用 runtime。
- `native/jsbradge_runtime/godot/register_types.cpp:105` 注册 `JsBradgeBasketballRuntimeService`。

判断：这不是商业运行时应承担的职责。普通游戏项目不应为了场景材质、相机、灯光、球体生成、投篮公式和计分写 C++。C++ 应只承担通用引擎能力：JS runtime 嵌入、Godot API typed binding、对象句柄、生命周期、调试、平台后端和性能优化。

## P0 问题：typed ABI 固化篮球方法，而不是生成通用 Godot API

现状证据：

- `native/jsbradge_runtime/core/jsbradge_runtime.cpp:26-29` 定义 `JSB_TYPED_METHOD_BASKETBALL_*`。
- `native/jsbradge_runtime/core/jsbradge_runtime.cpp:1951-1989` 在 `typed.object.call` 中手写 `spawn_ball`、`get_shot_velocity`、`record_prescore`、`record_score` 分支。
- `sample-game/puerts-basketball/Base/godot.ts:35-50` 在 TS 侧也写死相同的篮球 method id。
- `sample-game/puerts-basketball/JSGameManager.ts:59` 依赖 `get_shot_velocity`，`86` 依赖 `spawn_ball`。
- `sample-game/puerts-basketball/JSBallBehaviour.ts:13` 依赖 `record_prescore`，`21` 依赖 `record_score`。

判断：这不是 Puerts/GodotJS 的通用绑定模型。它把“篮球服务”当成 typed binding 的一等接口，而不是让 TS 通过通用 Godot API 创建/加载/操作节点、刚体、碰撞体、材质、信号和资源。

## P0 问题：当前 typed Godot API 覆盖面不足以支撑普通商业游戏

现状证据：

- `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json:5-8` 只开放 `Object`、`Node`、`Node3D`、`RigidBody3D` 四个类。
- 同文件 `11-13` 只开放 `Object.get_instance_id`、`RigidBody3D.apply_central_impulse`、`Node.get_node` 三个方法。
- 同文件 `16` 只开放 `Node3D.position` 一个属性。
- `native/jsbradge_runtime/generated/godot_typed_binding_ids.h:4-22` 生成结果与上述极小 exposure 一致。

判断：这个 API 面不能让 TS 独立完成商业游戏常见任务，例如加载 PackedScene、实例化节点、创建 CollisionShape3D、设置 MeshInstance3D mesh/material、配置 Camera3D/Light3D、连接 Area3D 信号、访问 ResourceLoader、创建 StandardMaterial3D、操作 SceneTree。当前篮球能跑，是因为关键能力被转移到了篮球专属 C++ 服务。

## P1 问题：微信/抖音适配层仍硬编码篮球 profile

现状证据：

- `wechat-host/godot-typed-abi-adapter.js:22-29` 注册 `basketball_manager -> JsBradgeBasketballRuntimeService` 和篮球方法 id。
- `douyin-host/godot-typed-abi-adapter.js:22-29` 同样注册篮球对象和篮球方法 id。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs:46-51` 默认 profile 是 `basketball`，资源目录固定为 `sample-game/puerts-basketball`，主场景固定为单一源场景 `basketball_demo.tscn`。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs:225-238` 默认读取 `basketball`，并要求商业微信包使用篮球 profile。
- `tools/package-douyin-minigame/package-douyin-minigame.cjs:31` 固定资源目录为 `sample-game/puerts-basketball`，`431-480` 是篮球 typed ABI smoke，`897-898` 固定篮球资源路径。

判断：平台适配层的商业能力应是 profile/manifest 驱动，能服务任意 Godot 项目，而不是内建篮球项目。当前微信/抖音的包生成仍更像“篮球验收打包器”。

## P1 问题：测试门禁在证明错误目标

现状证据：

- `tests/native-basketball-runtime-service-regression.cjs` 证明原生篮球服务必须存在。
- `tests/commercial-release-scenes-regression.cjs` 要求场景里出现 `JsBradgeBasketballRuntimeService`。
- `tests/validate-godot-scaffold.cjs` 要求篮球场景挂载 `JsBradgeBasketballRuntimeService`。
- 多个微信/抖音验收测试以 `basketball`、`BasketballController`、`basketball_manager`、`godot-basketball-commercial` 为商业闭合依据。

判断：这些门禁能防止篮球样例退化，但也会阻止架构回到通用商业方案。商业门禁应增加反向规则：核心 runtime、平台 adapter、通用 SDK、最终 release package 不得出现具体游戏名、项目名、篮球方法名。

## P1 问题：PAPI 路径仍大量存在，和高性能最终目标不一致

现状证据：

- `js-core/godot-api.ts`、`js-core/godot-papi-runtime.ts`、`native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp` 仍保留 PAPI 模型。
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`、`web_papi_dispatcher.gd` 仍存在 GDScript PAPI 调度器。
- `godot-js-bridge-demo/tests/headless_bridge_validation.gd` 大量验证 `papi.*`。
- `docs/api/README.md` 仍以 Godot PAPI runtime 和 dispatcher 作为 API 文档主体。

判断：PAPI 可以作为历史兼容层或开发诊断层，但不能再作为商业主路径或性能主张。用户已经明确要求不要保留 PAPI；如果按这个目标执行，后续需要将 PAPI 从商业 release、商业热路径、默认文档中移除或降级为明确的 legacy/debug。

## P1 问题：文档和报告存在提前闭合表述

现状证据：

- `docs/project/final-puerts-godotjs-commercial-audit-report.md:13` 写“Godot 编辑器、微信、抖音、Windows、Android 当前范围最终商业级闭合”。
- 同文档 `73-88` 把 TS 挂载、StaticWrapper/高性能 wrapper、ScriptLanguage、引擎 API 绑定标为“当前范围闭合”。
- 但实际代码中核心 runtime 仍包含篮球 C++ 服务，typed API exposure 只有极小集合，平台包仍以篮球 profile 为中心。

判断：这些报告需要降级重写。真实结论应改为：四端篮球样例可运行；通用商业架构未闭合；高性能 typed binding 基础存在但 API 覆盖和业务剥离未完成。

## 当前仍然有价值的部分

- 微信/抖音 Godot WebGL direct 路径已经走通，且不应退回小游戏侧业务重绘。
- 编辑器/Windows/Android 嵌入 QuickJS/V8 的基础 runtime、后端选择、no-fallback 诊断和构建链路已有基础。
- `ScriptLanguage`、`.ts` 资源挂载、Inspector exports、生命周期 dispatch、source map/debugger 基础有可保留价值。
- typed binding 生成器、typed call frame、typed return、V8/QuickJS/JSC typed object opaque 的基础方向是对的。
- 篮球项目可以继续作为 sample/reference，但不能进入通用 runtime 或平台 adapter。

## 对标 Puerts/GodotJS 的真实差距

| 维度 | 当前状态 | 差距 |
| --- | --- | --- |
| 游戏业务归属 | TS 持有输入/发球时序，但生成球、投篮公式、计分、材质恢复在篮球 C++ 服务 | 业务应回到 TS，C++ 只提供通用 Godot API |
| 引擎 API 绑定 | typed binding 基础存在，但 exposure 极小 | 需要覆盖商业常用 Godot 类、属性、方法、信号，并按真实 extension_api 生成 |
| 平台适配 | 微信/抖音能跑篮球，但 adapter 写死篮球对象 | 需要 manifest/profile 驱动任意项目 |
| 性能路径 | typed binding/typed ABI 方向正确，但 PAPI 和篮球手写 ABI 并存 | 需要默认主路径统一为 typed binding/typed ABI |
| 工程发布 | 打包和验收围绕篮球 profile | 需要项目级 manifest、场景选择、资源收集、TS bundle、平台包都通用化 |
| 文档门禁 | 有报告宣称闭合 | 需要改为证据驱动，未闭合项不得写成闭合 |

## 必须重置的商业完成定义

在不考虑 iOS/macOS 的范围内，只有满足以下条件，才能重新声明“当前范围商业级”：

1. `native/jsbradge_runtime/` 不包含具体游戏业务类、篮球方法、篮球材质/相机/灯光/碰撞恢复。
2. `wechat-host/`、`douyin-host/` 不写死 `basketball_manager`、`JsBradgeBasketballRuntimeService`、篮球 method id。
3. 篮球样例所有业务和场景初始化逻辑由 TS 通过通用 Godot API 完成。
4. typed Godot API 覆盖商业常用 2D/3D/资源/物理/信号/输入/场景类，并由真实 Godot API 数据生成。
5. PAPI 不在商业 release、商业热路径和默认样例中出现；如保留，必须标为 legacy/debug。
6. 测试门禁能证明“任意项目可用”，而不是只证明篮球 profile 可用。
7. 最终报告不得用 fixture 性能或篮球样例验收替代通用商业架构闭合。

## 整改顺序

1. 停止当前“已商业级”表述：重写最终审计报告、商业目标和门禁，把当前状态标记为“篮球样例可运行，通用商业架构未闭合”。
2. 增加架构反向门禁：核心 runtime、平台 adapter、通用 SDK、release package 禁止出现篮球业务 token。
3. 设计并生成通用 typed Godot API exposure：至少覆盖 `ResourceLoader`、`PackedScene`、`Node.add_child/remove_child/queue_free`、`Node3D` transform、`RigidBody3D` mass/freeze/linear_velocity、`Area3D` signal、`CollisionShape3D`、`Shape3D`、`MeshInstance3D`、`StandardMaterial3D`、`Camera3D`、`Light3D`、`SceneTree`、`Timer`、`Input`。
4. 将 `JsBradgeBasketballRuntimeService` 的业务职责迁回 `sample-game/puerts-basketball/*.ts`，C++ 只提供通用 API。
5. 删除篮球专属 C++ 服务、typed method id、平台注册 hardcode、打包 profile 强制逻辑。
6. 改造微信/抖音打包器为 manifest 驱动：项目主场景、TS bundle、资源目录、runtime registry 全由项目 manifest 描述。
7. 用篮球作为第一个 sample 重新验收四端，但验收目标改为“sample 通过通用商业方案运行”，不是“内建篮球方案能跑”。
