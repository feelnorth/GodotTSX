# Puerts 商业级对比验证报告

日期：2026-06-08
基线范围：当前仓库商业门禁与人工验收记录，以 `docs/project/final-commercial-acceptance-index.md`、`docs/project/godot-side-commercial-readiness-audit.md` 和 `.generated-checks/commercial-final-acceptance/*` 当前状态报告为准。

## 1. 结论摘要

本次对比对象是仓库内的 Puerts reference：`puerts/puerts_unity_webgl_demo`，以及当前 JsBradge 基线：微信、抖音、Windows、Android 的 Godot + TypeScript 开发链路。

结论分两层：

1. 不含 iOS/macOS 的当前商业基线：微信、抖音、Windows、Android 已具备 Puerts-like 商业方案的核心结构。业务逻辑由 TypeScript 持有，小游戏平台使用宿主 JS VM，原生/编辑器链路使用内嵌 QuickJS-ng，渲染由 Godot WebGL 直接持有，不在小游戏侧重绘业务画面。
2. 全平台最终闭合：尚不能声明完成。原因是 iOS/macOS 仍未做设备侧人工验收，且当前 manifest 中保留了全矩阵未闭合字段，例如微信 `matrixCommercialClosed=false`、抖音 `finalCommercialClosed=false/matrixClosed=false`。这些字段表示“不声明全平台/全矩阵最终闭合”，不是当前四平台篮球商业基线失败。

## 2. Puerts 参考方案拆解

Puerts 的关键设计不是“在小游戏侧重写游戏”，而是把 Unity 的引擎对象和生命周期暴露给 TypeScript：

- JS 环境入口：`packages/webgl/upm/Runtime/WebGL.cs` 中 `MainEnv.Get()` 创建并持有 `JsEnv` 单例，WebGL 下先调用 `InitPuertsWebGL()`。
- WebGL PAPI 桥：`packages/webgl/upm/Runtime/Plugins/WebGL/puerts.jslib` 把 `CreateJSEngine`、`Eval`、`RegisterClass`、`InvokeJSFunction`、`SetLogCallback` 等 PAPI 函数映射到 `global.PuertsWebGL`。
- JS 资源构建：`packages/webgl-jsbuild/upm/Editor/WebGLPostProcessor.cs` 收集 `Resources` 下的 `.mjs/.cjs/.js.txt`，浏览器生成 `PUERTS_JS_RESOURCES`，微信小游戏生成 `puerts_minigame_js_resources`，小游戏中由 `require` 加载。
- 篮球示例业务：`projects/2_Basketball/Assets/Typescripts/JSGameManager.mts` 直接调用 `CS.UnityEngine.Input`、`Object.Instantiate`、`Rigidbody.velocity`；`JSBallBehaviour.mts` 处理 `OnTriggerEnter` 和计分触发器。

因此 Puerts 的商业核心是：TS 写业务，运行时桥接引擎 API，平台导出负责资源和宿主适配，小游戏侧不承接游戏业务重绘。

## 3. JsBradge 当前对齐方案

JsBradge 当前采用 Godot 等价实现，而不是逐字复制 Unity API：

- 小游戏运行时：微信包 manifest 标记 `engine=wechat-jsvm`，抖音包 manifest 标记 `engine=douyin-jsvm`，均为 `kind=minigame-host`，且 `embeddedJsEngineIncluded=false`。
- 原生/编辑器运行时：`native/jsbradge_runtime` 内嵌 QuickJS-ng，`JsBradgeRuntime` 初始化 `QuickJsRuntime`，`JsBradgeScriptLanguage` 注册 `.ts` 脚本语言入口。
- 引擎桥：`godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd` 提供 `papi.node.*`、`papi.object.*`、`papi.resource.load`、`papi.scene.*`、`papi.singleton.get`、`papi.signal.*`，并把 Godot `Input` 作为 singleton 暴露。
- 行为挂载：`godot-js-bridge-demo/scripts/bridge/js_behaviour_host.gd` 负责把 Godot 节点生命周期和触发器事件派发给 TS 行为。
- Puerts 风格小游戏资源：`wechat-host/puerts-minigame-compat.js` 提供 `__jsbradgeLoadPuertsMiniGameModule`，按 `puerts_minigame_js_resources` 目录加载业务模块。
- 篮球示例业务：`sample-game/puerts-basketball/JSGameManager.ts` 通过 `context.CS.Input` 获取 Godot 输入，通过 Godot 对象引用设置 `freeze` 和 `linear_velocity`；`JSBallBehaviour.ts` 负责触发器计分逻辑。

## 4. 逐项对比矩阵

| 维度 | Puerts reference | JsBradge 当前实现 | 结论 |
| --- | --- | --- | --- |
| JS runtime 策略 | Unity 原生平台走 Puerts 内嵌 JS 引擎，WebGL/小游戏走宿主 JS 环境 | Windows/Android/编辑器走 QuickJS-ng；微信/抖音走宿主 JS VM | 已按同类策略对齐 |
| TS 业务归属 | 篮球业务在 `Assets/Typescripts` | 篮球业务在 `sample-game/puerts-basketball` | 已对齐，业务不在小游戏侧重写 |
| 引擎 API 调用 | TS 调 `CS.UnityEngine.*` | TS 通过 Godot PAPI 调 Node/Object/Resource/Scene/Input | Godot 等价对齐 |
| 行为挂载 | TS `JsBehaviour` 绑定 Unity MonoBehaviour 事件 | `JsBehaviourHost` 绑定 Godot 节点事件到 TS | 已对齐 |
| 输入链路 | TS 调 Unity Input | TS 调 Godot Input singleton，小游戏输入进入 Godot 事件链后再暴露给 TS | 已纠正为引擎事件链，不再作为业务绕过 |
| 渲染路径 | Unity WebGL 持有画面 | Godot WebGL direct 持有画面 | 已对齐“不重绘游戏画面”的商业边界 |
| 小游戏资源 | `puerts_minigame_js_resources/*.mjs.js` | `puerts_minigame_js_resources/*.js` | 已对齐目录和加载思想 |
| 微信 SDK/API 面 | Unity SDK 目录 49 个 JS 文件 | Godot SDK 目录 44 个 JS 文件，WX API 方法总数 303，语义覆盖 295，Godot 替代 5，明确不可用 3 | 微信当前商业基线闭合 |
| 抖音 SDK/API 面 | Puerts reference 主要提供微信包样例 | JsBradge 新增抖音平台契约和 godot-sdk 38 个 JS 文件 | 抖音当前商业基线闭合，但全矩阵字段仍保守 |
| 启动诊断 | Puerts/Unity 启动日志包含版本、平台、资源、WASM 等诊断 | JsBradge 输出 `jsbradge-startup-summary`，包含 runtimeBackend、资源、平台和发布摘要 | 已作为商业诊断能力收口 |
| 商业边界 | TS 业务 + 引擎渲染 + 平台适配 | TS 业务 + Godot 渲染 + 微信/抖音/原生 runtime | 当前四平台满足；iOS/macOS 未验收 |

## 5. 当前包结构证据

微信包 `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json`：

- `runtimeBackend.kind = minigame-host`
- `runtimeBackend.engine = wechat-jsvm`
- `runtimeBackend.runtimeContract = jsbradge-jsenv-v1`
- `scriptBusinessOwner = typescript`
- `renderStrategy = godot-webgl-direct`
- `wechat.appid = wxddc7f3a7f1c5a60e`
- TS bundle 模块：`entry.js`、`JSGameManager.js`、`JSBallBehaviour.js`、`Base/godot.js`、`Base/base.js`
- `wxApiSemanticCoverage.total = 303`
- `semanticCount = 295`
- `godotReplacementCount = 5`
- `explicitUnavailableCount = 3`
- `methodTableOnlyCount = 0`
- `commercialClosed = true`
- `matrixCommercialClosed = false`

抖音包 `godot-js-bridge-demo/build/douyingame/jsbradge.package.json`：

- `runtimeBackend.kind = minigame-host`
- `runtimeBackend.engine = douyin-jsvm`
- `runtimeBackend.runtimeContract = jsbradge-jsenv-v1`
- `scriptBusinessOwner = typescript`
- TS bundle 模块与微信一致
- `stageDouyinE.currentPlatformCommercialBaselineClosed = true`
- `stageDouyinE.finalCommercialClosed = false`
- `stageDouyinE.matrixClosed = false`

目录规模对比：

- Puerts 微信参考包 `unity-sdk`：49 个 JS 文件
- Puerts 微信参考包 `puerts_minigame_js_resources`：14 个 JS 文件
- JsBradge 微信包 `godot-sdk`：44 个 JS 文件
- JsBradge 微信包 `puerts_minigame_js_resources`：6 个 JS 文件
- JsBradge 抖音包 `godot-sdk`：38 个 JS 文件
- JsBradge 抖音包 `puerts_minigame_js_resources`：6 个 JS 文件

文件数量差异本身不等于能力缺失。Puerts 的包内包含 Unity SDK 和 Unity 工程产物；JsBradge 的包是 Godot 适配层，业务 TS 模块更少是因为当前示例范围更集中。商业判断应以平台能力契约、API 语义覆盖、运行时策略、TS 业务归属、引擎渲染路径和人工验收共同判断。

## 6. 已验收与可复验命令

用户已人工验收：

- 微信篮球场景：画面正常，点击发射正常，启动日志正常。
- 抖音篮球场景：画面正常，点击发射正常。
- Windows 篮球场景：正常。
- Android 真机 APK：正常。
- 默认场景：已修复并确认正常。

建议每次发布前执行以下回归：

```powershell
npm run test:commercial-startup-diagnostics
npm run test:mini-game-platform-commercial-matrix
npm run test:wechat-commercial-release
npm run test:douyin-commercial-release
node tests/run-wechat-basketball-package.cjs
node tests/run-godot-windows-embedded-export.cjs
node tests/run-godot-android-embedded-export.cjs
```

人工验收仍以真实微信/抖音开发工具、Windows 可执行文件、Android 真机为准。自动测试只能覆盖包结构、manifest、诊断、构建和部分静态/运行时契约。

## 7. 未闭合项与风险

1. iOS/macOS 未验收：不能声明全平台最终商业闭合。
2. 抖音 manifest 已拆分为 `currentPlatformCommercialBaselineClosed=true` 与 `finalCommercialClosed=false/matrixClosed=false`；前者表示当前抖音商业基线已闭合，后者表示 iOS/macOS 等全平台最终闭合仍未完成。
3. 微信 manifest 中 `matrixCommercialClosed=false` 同样表示全矩阵未闭合，不影响微信当前 API 语义覆盖 `commercialClosed=true` 的结论。
4. 现有部分历史文档存在编码异常，应单独做文档清理，不应作为本报告证据来源。
5. 当前 Godot API 是 Godot 语义等价，不是 Unity `CS.UnityEngine` API 逐字兼容。商业目标应定义为“Puerts-like 架构和开发体验”，不是“Unity API 名称级兼容”。

## 8. 验收结论

在“不考虑 iOS/macOS”的范围内，当前 JsBradge 已达到可按 Puerts-like 商业方案验收的状态：

- TypeScript 可以作为游戏业务主语言。
- 微信/抖音小游戏使用平台自带 JS VM。
- Windows/Android/编辑器链路有内嵌 QuickJS-ng 方向和已实现基线。
- Godot 负责真实渲染和输入事件链路。
- 小游戏侧不重绘篮球业务画面，不绕过 Godot 做业务输入。
- 平台 SDK、资源收集、启动诊断、包结构、发布检查已有商业化基线。

全平台商业最终闭合仍需 iOS/macOS 设备验收，以及 manifest 全矩阵字段收口后再声明。

## Godot TS 开发工作流新增对齐

- 对齐 Puerts 的“业务逻辑由 TS 承担”方向：Godot 节点生命周期已进入 TS class instance。
- 对齐 Puerts 的“启动和运行诊断可读”方向：新增标准化 diagnostics、runtime health、backend capability。
- 对齐 Puerts 的“商业开发工具链”方向：TS 脚本模板创建、manifest 校验、runtime snapshot 报告、Godot headless 自动验收和调试面板 Profile/Session/watch expression 工作流已纳入门禁。
- 调试链路当前已具备 QuickJS VM 源码行暂停/单步基础、源码行生命周期断点、变量快照、QuickJS 原生 args/locals 只读快照和调试面板复现文件；仍不声明完整 QuickJS inspector 级调试器、V8 inspector 级协议能力或全后端调试一致性闭合。
- 未声明 V8/JSC 后端进入完成状态：当前 capability matrix 只允许 QuickJS-ng 作为当前可用原生后端通过商业验收。
