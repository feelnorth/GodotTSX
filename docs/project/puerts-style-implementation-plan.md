---
name: puerts-style-implementation-plan
title: "Godot Puerts-style 商业桥接实施计划"
tags: ["project", "plan", "puerts", "godot", "wechat-minigame"]
---

# Godot Puerts-style 商业桥接实施计划

> 关联 Superpowers 规格: `docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md`
> 关联 Superpowers 计划: `docs/superpowers/plans/2026-05-22-godot-webgl-direct-puerts-basketball.md`
> 创建日期: 2026-05-21
> 状态: 微信、抖音、Windows、Android 当前商业基线已完成；iOS/macOS 和全平台最终闭合仍待目标设备或 macOS runner 验收

## 1. 技术方案概述

目标是按 Puerts WebGL 的商业化结构重建 Godot 版桥接，而不是继续扩展零散 RPC。业务 TypeScript 仍运行在微信小游戏 JS VM；Godot Web/WASM 负责渲染、资源、场景和引擎 API；中间通过一套 Puerts-style ABI 连接。

第一阶段先在 JS SDK 内建立 `Scope / ValueRef / ObjectMapper / ClassRegister`，让业务 API 和生成 wrapper 统一走 runtime。第二阶段把 Godot GDScript dispatcher 扩展为可生成的 ClassDB ABI。第三阶段再替换 JSON transport 为更接近 Puerts `JSValue` tagged union 的 WASM memory ABI，并做性能与泄漏验收。

## 2. 技术决策

### 2.1 引擎版本

优先使用原版 Godot Web 导出，而不是 Godot C#：

- Godot C# Web/小游戏链路更重，部署和模板定制成本更高。
- 用户目标是 TS/JS 写业务，Godot C# 不是必要依赖。
- 原版 Godot + GDScript/engine module 更接近“Unity Puerts 中 UnityEngine API 被映射出来”的角色。

后续若需要更高性能，可在同一 ABI 上替换 Godot 侧实现为 GDExtension 或自定义 engine module。

### 2.2 API 形态

目标 API 应从：

```ts
await api.call(label, "set_text", ["hello"]);
```

逐步变为：

```ts
const label = await Godot.Label.new();
label.text = "hello";
label.tree_exited.connect(() => {});
```

受限于 Godot Web/异步 transport，第一阶段属性仍返回 `Promise` 或显式 async setter；但调用入口必须统一进入 ClassRegister/ObjectMapper，而不是业务层直接拼 op 字符串。

### 2.3 Transport 分层

- `BridgeTransport`: 保留，作为当前 JSON/WASM dispatcher 兼容层。
- `GodotPapiRuntime`: 新增，封装 Scope、ValueRef、ObjectMapper、ClassRegister、异常。
- `GodotAbiDispatcher`: Godot 侧目标，负责 ClassDB 操作、Variant 编解码、Signal 回传。
- `WeChatHostAdapter`: 只负责微信环境、文件、canvas、fetch、wasm 实例化，不承载 Godot API 语义。

## 3. 任务拆解

### P0: Puerts 对齐与边界收敛

- [x] **TODO-P0-1: Puerts WebGL 对照矩阵**
  - 描述: 对照 BackendWebGL、PapiNative、jslib、cpp、pesapi runtime、wrapper generator。
  - 涉及文件: `docs/project/puerts-webgl-comparison.md`
  - 验收: 文档明确哪些能复用思路，哪些必须 Godot 重写。

- [x] **TODO-P0-2: 修正项目商业化表述**
  - 描述: 清理“当前已经商业可用”的过度表述，改成“已具备导出/验证基线，桥接仍在 Puerts-style 重构中”。
  - 涉及文件: `SKILL.md`, `docs/project/architecture.md`, `docs/project/wechat-js-bridge-plan.md`
  - 验收: 文档不再把微信无红错等同商业桥接完成。

### P1: JS 侧 Puerts-style runtime

- [x] **TODO-P1-1: Scope / ValueRef**
  - 描述: 实现作用域对象保存、持久引用、释放、异常捕获接口。
  - 涉及文件: `js-core/puerts-style-runtime.ts`
  - 验收: Node 测试覆盖 open/close scope、create/release ref、异常传播。

- [x] **TODO-P1-2: ObjectMapper**
  - 描述: 维护 Godot handle 与 JS proxy 的双向绑定，支持对象复用、release、有效性检查。
  - 涉及文件: `js-core/puerts-style-runtime.ts`
  - 验收: 同一 Godot handle 多次 wrap 返回同一 proxy；release 后不再误用。

- [x] **TODO-P1-3: ClassRegister**
  - 描述: 注册 Godot class metadata，生成 class constructor、property accessor、method dispatcher、signal accessor。
  - 涉及文件: `js-core/puerts-style-runtime.ts`
  - 验收: 手写注册 `Node`/`Label` 后可通过 runtime 创建对象、读写属性、调用方法、连接信号。

- [x] **TODO-P1-4: 兼容现有 GeneratedGodotApi**
  - 描述: 让生成类直接绑定 `GodotPapiRuntime`，低层 `GodotApiClient` 只承担 transport/callback 封装，不再作为业务兼容层。
  - 涉及文件: `js-core/generated/godot.generated.ts`, `tools/generate-godot-api/generate-godot-api.cjs`
  - 验收: 旧测试继续通过，新 runtime 测试通过。

### P2: Godot 侧 ABI dispatcher

- [x] **TODO-P2-1: Godot ClassDB ABI**
  - 描述: 在 GDScript dispatcher 中新增 class registry op，统一 construct/get/set/call/signal。
  - 涉及文件: `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
  - 验收: Godot headless 测试能通过 class registry 路径创建 Label 并设置 text。

- [x] **TODO-P2-2: Variant 完整性**
  - 描述: 扩展基础 Variant，包括 Vector、Rect、Color、Quaternion、Transform、Plane、Basis、RID、Callable、Signal 等分阶段支持。
  - 涉及文件: `js-core/godot-api.ts`, `bridge_runtime.gd`
  - 验收: 每个新增 Variant 有往返测试。

- [x] **TODO-P2-3: 异常与栈**
  - 描述: Godot 侧失败要携带 op、class、method、message、stack/上下文，JS 侧转成异常。
  - 涉及文件: `js-core/puerts-style-runtime.ts`, `bridge_runtime.gd`
  - 验收: 调不存在方法时 JS 测试能拿到稳定错误码和上下文。

### P3: 生成器和商业 API

- [x] **TODO-P3-1: extension_api -> runtime registry**
  - 描述: 生成 class registry 数据，而不仅是 TS class 文本。
  - 涉及文件: `tools/generate-godot-api/generate-godot-api.cjs`, `js-core/generated/`
  - 验收: coverage report 包含 registry 覆盖项。

- [x] **TODO-P3-2: 声明与迁移文档**
  - 描述: 输出 `.d.ts`、示例、迁移指南，说明从 RPC 写法迁移到 Puerts-style 写法。
  - 涉及文件: `docs/api/README.md`, `README.md`, `sample-game/commercial-mini-game.mjs`
  - 验收: `npm run test:api-docs-commercial-migration`、`npm run test:generator`、`npm run test:real-godot-api`、`npm run test:godot-api`。示例和生成 API 均进入 TypeScript strict 编译与回归。

- [x] **TODO-P3-3: 业务 TS 小游戏资源打包**
  - 描述: 对齐 Puerts `puerts_minigame_js_resources` 目录，把业务 TypeScript 编译为小游戏 CommonJS 资源，并生成兼容 `entry.mjs.js` 别名和资源 manifest。
  - 涉及文件: `tools/build-minigame-js-resources/build-minigame-js-resources.cjs`, `sample-game/minigame/`, `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 验收: Windows 本机全局 `tsc.cmd` 可被解析；微信包中存在 `entry.js`、`entry.mjs.js` 和 `jsbradge.minigame-resources.json`，并通过包结构回归。

### P4: 微信小游戏商业验收

- [x] **TODO-P4-1: DevTools runtime**
  - 描述: 保持微信开发者工具 runtime log 无 fatal、无 abort rejection、可启动 Godot，并可由微信 `game.js` 主动调用 Godot `papi.*` dispatcher；对照 Puerts Basketball 示例补充 `puerts_minigame_js_resources/entry.mjs.js` 资源模块加载和微信屏幕 canvas 可见验证。
  - 涉及文件: `tests/run-wechat-devtools-runtime-log.cjs`, `tests/check-wechat-devtools-console-screenshot.cjs`
  - 验收: `npm run test:wechat-devtools-runtime-log` 在等待稳定窗口后通过，报告 `puerts-minigame-entry-loaded`、`papi-smoke-passed`、`wechat-canvas-visual-ready`、`papi-visual-demo-tick`，且 Console 截图 gate 不出现红错并能识别橙/青/黄可视标记；如果 automator 无法读日志，必须保留当前截图/诊断，不能复用旧报告。

- [x] **TODO-P4-2: Renderer 策略与输入生命周期基线**
  - 描述: 将当前可视验证显式建模为 `headless-canvas-validation`，避免误判为 Godot Renderer 已商业可用；同时接入微信公开输入/生命周期 API，转发到 window/document/canvas 事件系统。
  - 涉及文件: `tools/package-wechat-minigame/package-wechat-minigame.cjs`, `wechat-host/wechat-godot-adapter.js`, `tests/validate-wechat-minigame-package.cjs`
  - 验收: 包 manifest 暴露 `godot.renderStrategy`；DevTools gate 记录 `render-strategy-selected` 和 `wechat-input-lifecycle-installed`；adapter sandbox 覆盖 touch、hide/show 和 resize 转发。

- [x] **TODO-P4-3: Godot WebGL direct 探针**
  - 描述: 让 `godot-webgl-direct` 成为可生成、可校验、可诊断的实验策略，并在 DevTools 中验证原版 Godot Renderer 是否能直接出画面。
  - 涉及文件: `tools/package-wechat-minigame/package-wechat-minigame.cjs`, `tests/run-wechat-devtools-runtime-log.cjs`, `tests/validate-wechat-minigame-package.cjs`
  - 验收: direct 包可通过静态校验；DevTools runtime 报告必须包含 `godot-render-diagnostic`，失败时输出 `godot-render-blocked` 结构化原因。当前探针结论：原版 Godot Compatibility `CanvasShaderGLES3/SceneShaderGLES3` 在微信 WebGL2 中触发 `GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)`，direct 策略不能作为当前商业默认 Renderer。

- [x] **TODO-P4-4: 商业 Renderer 路线落地**
  - 描述: 基于 direct 探针和后续微信/抖音人工验收，当前商业路线收敛为 `godot-webgl-direct`：Godot Web/WASM 持有真实画面，小游戏侧只做宿主适配、资源加载、输入/生命周期转发和日志。
  - 涉及文件: `tools/`, `wechat-host/`, `douyin-host/`, `godot-js-bridge-demo/`, `docs/project/`
  - 验收: `npm run test:mini-game-platform-commercial-matrix`、`npm run test:wechat-commercial-release`、`npm run test:douyin-commercial-release`、`npm run test:douyin-renderer-runtime-evidence-final`；微信/抖音篮球项目人工验收已确认真实 Godot 画面和点击投篮链路，不依赖 marker fallback、DirectVisual 或小游戏侧业务重绘。

> 当前补充：`TODO-P4-4` 只表示微信/抖音当前商业 Renderer 基线进入 `renderer-closed`。Renderer 决策矩阵仍保留 `godot-webgl-direct`、`godot-webgl-shader-trimmed` 与 `minigame-renderer` 三条路线，其中后两者作为后续兼容/性能路线保留；iOS/macOS 设备验收未完成前，最终商业闭合仍为未闭合。

- [x] **TODO-P4-5: 接口测试统一生成**
  - 描述: 功能完成后为导出接口生成自动化接口测试，不在功能未完成时伪造覆盖率。
  - 涉及文件: `tests/`, `tools/generate-godot-api/`, `js-core/generated/`, `docs/project/godot-editor-ts-host-api-matrix.md`
  - 验收: `npm run test:generator`、`npm run test:godot-api`、`npm run test:commercial`、`npm run test:exports`、`npm run test:godot-ts-commercial-dev-workflow`。当前自动化矩阵覆盖导出的 wrapper、Variant、Signal、生命周期、ClassDB registry 和真实 Godot API dump 生成链路。

### P5: Puerts 3D Basketball 最终验收工程

- [x] **TODO-P5-1: Basketball 源工程审计与迁移口径**
  - 描述: 明确 Puerts `projects/2_Basketball` 的 `entry/JSGameManager/JSBallBehaviour/Base` 结构、Unity `JsMonoBehaviour` 生命周期绑定、生成 wrapper 类型清单和小游戏包加载链路。
  - 涉及文件: `docs/project/puerts-basketball-godot-migration.md`
  - 验收: 文档明确最终验收必须用 Puerts 3D Basketball 迁移到 Godot 后导出微信小游戏运行，marker/canvas smoke 不能作为最终验收。

- [x] **TODO-P5-2: Godot Basketball 3D 场景与 PAPI 基线**
  - 描述: 新增 Godot 3D 篮球场景、`BasketballGameManager`、球生成/发射/得分触发器基线，并补齐 PAPI 方法返回对象和带参数 signal 事件记录。
  - 涉及文件: `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`, `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`, `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
  - 验收: `npm run test:godot-basketball` 通过，验证 `spawn_ball()` 返回 `RigidBody3D ObjectRef`、`shoot_ball()` 设置 `linear_velocity`、`Area3D.body_entered(body)` 事件包含对象参数。

- [x] **TODO-P5-3: Puerts Basketball TS 迁移入口**
  - 描述: 新增 `sample-game/puerts-basketball`，保留 Puerts 风格 `entry.ts`、`JSGameManager.ts`、`JSBallBehaviour.ts`、`Base` 结构，底层调用切到 Godot `papi.*`。
  - 涉及文件: `sample-game/puerts-basketball/`, `tests/puerts-basketball-port-regression.mjs`
  - 验收: `npm run test:puerts-basketball-port` 通过，资源输出包含 `entry.js`、`entry.mjs.js`、`JSGameManager.js`，并验证蓄力投篮会写入 `RigidBody3D.freeze/linear_velocity`。

- [x] **TODO-P5-4: Godot JsBehaviourHost 等价层**
  - 描述: 对标 Puerts `JsMonoBehaviour`，把 Godot ready/process/physics/signal 回调映射到 TS factory 实例方法，支持 `Start`、`Update`、`OnTriggerEnter`。
  - 涉及文件: `godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd`, `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`, `sample-game/puerts-basketball/`, `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  - 验收: `npm run test:godot-basketball` 与 `npm run test:puerts-basketball-port` 通过；Godot 场景能发出 `godot.behaviour.start/update/trigger_enter`，TS host 能创建 `JSGameManager/JSBallBehaviour` factory 实例并驱动 `Start/Update/OnTriggerEnter`。

- [x] **TODO-P5-5: Puerts 篮球资产迁移基线**
  - 描述: 导入 Puerts `Basketball_Court.fbx`、`basketball_stand.fbx`、`12.jpeg`，补齐 FBX 内部贴图路径，Godot 场景优先使用源 FBX 资产，primitive 只保留为缺资产 fallback。
  - 涉及文件: `godot-js-bridge-demo/assets/basketball/models/`, `godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn`, `godot-js-bridge-demo/scripts/basketball/basketball_game_manager.gd`
  - 验收: `npm run test:godot-basketball` 通过并验证 FBX asset instance 存在；`npm run test:wechat-minigame-package` 通过并确认 Godot Web export pck 包含导入后的 `.scn/.ctex`。

- [x] **TODO-P5-5b: Puerts 篮球视觉/碰撞精校**
  - 描述: 对照 Unity 场景继续校准相机、比例、篮筐碰撞、球 prefab 参数和触发器位置。
  - 涉及文件: `godot-js-bridge-demo/scenes/basketball/`, `godot-js-bridge-demo/scripts/basketball/`
  - 验收: Godot 编辑器、微信、抖音、Windows、Android 篮球场景人工验收已通过；相关自动门禁覆盖 Unity source 参数迁移、篮球 headless、截图/运行时证据和 fallback 拒绝。

- [x] **TODO-P5-6: Basketball 微信导出 profile**
  - 描述: 微信包支持选择 `sample-game/puerts-basketball` 和 Godot Basketball scene 作为验收 profile。
  - 涉及文件: `tools/package-wechat-minigame/`, `godot-js-bridge-demo/project.godot`, `tests/run-wechat-devtools-runtime-log.cjs`, `tests/run-wechat-basketball-runtime-log.cjs`
  - 验收: 已固化 `JSBRADGE_WECHAT_PROFILE=basketball` 的 Godot Web export + 微信包结构链路；`npm run test:wechat-basketball-runtime-log` 会默认启用远程 `.pck`、DevTools 项目缓存裁剪、重启预算、20s 稳定等待和 Console 截图 marker gate，并已通过 Basketball runtime 日志/截图验收。

- [x] **TODO-P5-7: 最终 3D 画面一致运行**
  - 描述: 使用 Puerts 3D Basketball Godot 迁移工程导出微信/抖音小游戏，并同步验证 Windows、Android 原生链路，确认真实 3D 画面和投篮逻辑由 Godot 场景与 TS 业务驱动。
  - 涉及文件: `wechat-host/`, `douyin-host/`, `tools/`, `godot-js-bridge-demo/`
  - 验收: 微信、抖音、Windows、Android 篮球项目人工验收已通过；包结构和商业 release 门禁拒绝 marker fallback、DirectVisual、小游戏侧业务重绘和平台输入绕过。此项不代表 iOS/macOS 或 V8/JSC 后端已闭合。

## 4. 执行顺序

```text
P0 文档对齐
  -> P1 JS runtime
  -> P2 Godot dispatcher ABI
  -> P3 generator / API
  -> P4 微信和商业验收
```

P1 可以先在 Node mock transport 中完成，不依赖 Godot 导出。P2 开始后必须跑 Godot headless。P4 必须在所有 API 关键路径稳定后执行。

## 5. 测试标准

- Node 单元回归: `npm run build`、`npm run test:js-core`、新增 `test:puerts-style-runtime`。
- 生成器回归: `npm run test:generator`、真实 Godot API 生成测试。
- Godot headless: `npm run test:godot-demo`。
- Web 导出: `npm run test:godot-web-export`。
- 微信包: `npm run test:wechat-minigame-package`。
- 微信运行时: `npm run test:wechat-devtools-runtime-log`。

## 6. 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 继续堆 RPC 导致架构偏离 Puerts | 业务体验差，性能差 | 强制所有新 wrapper 进入 runtime registry |
| Godot Web 无法直接提供 Unity jslib 等价能力 | 无法低成本复用 Puerts WebGL | 先用 JSON/dispatch ABI 验证语义，再替换底层 transport |
| 原版 Godot Compatibility Renderer 在微信 WebGL2 中 shader uniform 超限 | `godot-webgl-direct` 灰屏并产生 Console 红错 | 保留 direct 探针，商业 Renderer 转向 engine shader 裁剪或 `custom-renderer` |
| 全量 Godot API 过大 | 测试和性能压力高 | 分层生成，先核心类，再全量声明，最终统一接口测试 |
| 微信 WASM 限制变化 | 运行时红错 | DevTools 自动化 + 本地 nginx/远程资源验证保留 |

## 7. 当前开放问题

- Godot 侧最终形态采用纯 GDScript dispatcher、GDExtension，还是自定义 engine module，需要在 P2/P3 性能数据后决策。
- 属性是否模拟同步 getter/setter，需要等 transport 性能和主线程调度验证后决定。
- `.wasm` 体积超限时采用裁剪模板、分包还是引擎自编译，需要单独验收。
