# 当前商业化 Puerts 对比审计报告

生成日期：2026-06-15
审计范围：微信小游戏、抖音小游戏、Godot 编辑器、Windows、Android。除 iOS/macOS。  
参考对象：`puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame` 与当前 JsBradge 生成包、SDK、runtime 证据。

## 审计结论

除 iOS/macOS 外，当前 JsBradge 的默认商业链路已达到“可商业复核”的阶段基线：微信、抖音、Godot 编辑器、Windows、Android 均有自动门禁和人工验收边界支撑，小游戏侧使用平台自带 JSVM，原生平台默认使用 QuickJS-ng 嵌入式 JS runtime 与 TS 业务链路。但最终商业闭合新增要求微信/抖音都必须提供 runtime-observed `web-wasm-cpp` PAPI smoke 样本；当前微信已有 runtime observation，抖音仍缺少 runtime-observed `papi-smoke-passed` 样本，因此 `web-wasm-papi-runtime-evidence` 仍是最终证据阻断项。

但仍不得声明完整最终商业级全平台闭合。当前生成报告仍保留 `web-wasm-papi-runtime-evidence`、`native-v8-target-evidence`、`native-jsc-target-evidence` 与 `native-target-platform-evidence` 阻断。Windows V8 目标证据已单独闭合，Android V8 目标证据仍未闭合，原因是 `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 记录的 Android APK 证据已过期：android.apkRuntimeEntry.apkSha256 不匹配：期望 b02eaf85958b13d31cc9631c8d81b46672a0a0ea9afb201d555896d048cf8de2，实际 a41690855f31b65660da417137515ebf8cc3a5a223f204a62752e4cce4307aac。该问题不影响 Windows/Android 默认 QuickJS-ng 商业链路，但会阻止把 V8 可选后端声明为当前闭合。

本次清理已移除正式微信商业打包器与小游戏 JS 资源构建器中的旧可视验证默认路径：商业打包器只接受 `basketball` profile 与 `godot-webgl-direct`，资源构建默认指向 `sample-game/puerts-basketball`，缺目录或无 JS 输出会硬失败。

原生/编辑器 Godot API 分发当前主路径为 `native-cpp` dispatcher（native-cpp dispatcher）；`BridgeRuntime.gd` 保留为一致性对照 `gd-reference`，不再作为原生商业主路径。微信/抖音 Web Godot API 热路径已切到 `web-wasm-cpp` dispatcher：业务 TS 仍运行在微信/抖音宿主 JSVM，Godot Web/WASM 侧通过 `JsBradgeRuntime.prepare_papi_dispatcher()` 与 `WebPapiDispatcher` 薄胶水进入 C++ dispatcher，禁止 GDScript 语义 fallback。

## Puerts 对比

| 维度 | Puerts 参考实现 | JsBradge 当前实现 | 审计判断 |
| --- | --- | --- | --- |
| 小游戏 JS runtime | 微信包使用小游戏 JSVM 加载 `puerts_minigame_js_resources` | 微信 `wechat-jsvm`，抖音 `douyin-jsvm`，均为 `minigame-host`，`embeddedJsEngineIncluded=false` | 对齐 |
| 小游戏渲染所有权 | Unity WebGL 直出游戏画面，Puerts 不重写篮球业务画面 | Godot WebGL direct 直出；微信/抖音包 manifest 为 `godot-webgl-direct` | 对齐当前商业目标 |
| 业务脚本 | Puerts 示例业务 TS/JS 进入 `puerts_minigame_js_resources` | 篮球业务 TS 由 `sample-game/puerts-basketball` 编译进入同名目录；entry 暴露 `createGodotJsBehaviourHost`、`JSGameManager`、`JSBallBehaviour` | 对齐 |
| API 面 | Puerts `unity-sdk` 负责 Unity/小游戏桥接 | JsBradge 拆为 `wechat-host/godot-sdk`、`douyin-host/godot-sdk`、`mini-game-host/shared-sdk` | 结构不同，职责对等 |
| Godot API 分发 | Puerts 直接进入 Unity/C# 宿主能力，不依赖小游戏重写业务 | JsBradge 原生/编辑器主路径为 `native-cpp` dispatcher；微信/抖音 Web 主路径为 `web-wasm-cpp` dispatcher；`gd-reference` 只作对照 | 对齐当前商业主路径 |
| 原生 runtime | Unity/Puerts 原生侧可选 JS 引擎，V8 后端来自 Puerts backend-v8 | Windows/Android 默认 QuickJS-ng；Windows V8 目标证据已单独闭合，Android V8 目标证据仍需重采；Apple JavaScriptCore 实现存在但目标证据未闭合 | 默认 QuickJS-ng 链路可验收，V8/JSC 可选后端仍需聚合目标证据闭合 |
| 调试与编辑器开发 | Puerts 在 Unity 编辑器侧有脚本/runtime/调试链路 | Godot 编辑器侧具备 TS 脚本挂载、导出资源收集、调试面板、source map、QuickJS VM debug hook 门禁 | 当前基线可验收 |

## 性能与体积指标

包体积与文件数基于当前工作区重新生成后的文件统计。

| 指标 | Puerts | JsBradge |
| --- | --- | --- |
| 微信参考包 | Puerts 微信参考包：82 个文件，25,244,275 bytes | JsBradge 微信包：90 个文件，11,008,811 bytes |
| 抖音包 | Puerts 参考未提供抖音包 | JsBradge 抖音包：82 个文件，22,444,271 bytes |
| 小游戏业务资源 | `puerts_minigame_js_resources`：14 个文件，44,337 bytes | 微信/抖音 `puerts_minigame_js_resources`：17 个文件，34,637 bytes |
| SDK 体积 | Puerts `unity-sdk`：49 个文件，427,458 bytes | JsBradge `wechat-host/godot-sdk`：44 个文件，171,355 bytes；`douyin-host/godot-sdk`：38 个文件，94,562 bytes；`mini-game-host/shared-sdk`：11 个文件，33,854 bytes |
| 原生 runtime soak | 未在当前仓库保存 Puerts 同机同场景 soak 输出 | native-cpp PAPI 性能报告：`.generated-checks/native-papi-performance/native-papi-performance-report.json`，字段包含 `dispatchCount`、`sampleCount`、`avgDispatchMs`、`peakMemory`、`dispatcherBackend=native-cpp` |
| 小游戏 web-wasm-cpp PAPI | Puerts 微信包通过小游戏 JSVM 调用 Unity WebGL/puerts runtime，当前仓库未保存同机延迟报告 | web-wasm-cpp PAPI 性能报告：`.generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json`，字段包含微信/抖音 `wechat-jsvm`、`douyin-jsvm`、`papi.node.get`、`BasketballController`、`elapsedMs` instrumentation 与 dispatcher wasm 体积；最终闭合还要求微信/抖音都具备 runtime-observed `papi-smoke-passed` 样本，当前抖音样本缺失 |
| 原生稳定性 | 未在当前仓库保存 Puerts 同机同场景稳定性输出 | `runtime_stability_validation_passed dispatcherBackend=native-cpp` |

性能结论：当前只能声明 JsBradge 自身有新鲜的原生 runtime soak、native-cpp PAPI 性能报告、web-wasm-cpp PAPI 性能报告与稳定性证据，不能声明与 Puerts 在同机同包同帧率维度性能等价。web-wasm-cpp 报告证明微信/抖音包热路径和 `elapsedMs` instrumentation，但不替代真机 FPS、内存或 Puerts 同机性能对比；最终闭合还要求两端都有 runtime observation，目前抖音 `elapsedMsObserved=false`，因此不能把静态 instrumentation 当成真实运行样本。Windows V8 目标运行证据已单独闭合，但 V8 聚合目标运行结论必须等 Android V8 证据重新采集并通过 `validate:native-v8-target-evidence-closed` 后再恢复声明。若要做严格性能对标，需要在同一设备、同一渲染场景、同一采样窗口下补采 Puerts 与 JsBradge 的 FPS、启动耗时、内存峰值、JS dispatch 延迟。

## WX API 覆盖

统计口径：`WX[A-Za-z0-9_]+` 方法面计数。`WX_` 口径会把 Puerts 的 `WXFeedbackButtonSetProperty` 漏掉，因此商业对比采用完整 `WX` 口径。

- Puerts WX 方法面：303。
- JsBradge WX 方法面：303。
- Puerts `unity-sdk/sdk.js`：182,433 bytes。
- JsBradge `wechat-host/godot-sdk/wx-api-methods.js`：9,151 bytes。

判断：微信方法面数量对齐；JsBradge 将方法表与实现拆分到 Godot SDK、adapter、共享 SDK 中，文件体积不应直接按单文件大小判断能力缺失。

## 平台结论

### 微信小游戏包

当前通过 `npm.cmd run test:wechat-minigame-package` 重新构建并验证。包 manifest 关键边界：

- `runtimeBackend.kind = minigame-host`
- `runtimeBackend.engine = wechat-jsvm`
- `scriptBusinessOwner = typescript`
- `godot.renderStrategy.mode = godot-webgl-direct`
- `godot.dispatcher.backend = web-wasm-cpp`
- `godot.dispatcher.gdscriptSemanticFallbackAllowed = false`
- `godot.mainScene = res://scenes/basketball/basketball_demo_web.tscn`

商业判断：通过。正式打包器不再接受旧 default profile，不再携带旧可视验证默认资源，不再把非 direct 策略转换成商业策略。

### 抖音小游戏包

当前通过 `npm.cmd run test:douyin-minigame-package` 重新构建并验证。包 manifest 关键边界：

- `runtimeBackend.kind = minigame-host`
- `runtimeBackend.engine = douyin-jsvm`
- `scriptBusinessOwner = typescript`
- `godot.renderStrategy.mode = godot-webgl-direct`
- `godot.dispatcher.backend = web-wasm-cpp`
- `godot.dispatcher.gdscriptSemanticFallbackAllowed = false`
- `godot.mainScene = res://scenes/basketball/basketball_demo_web.tscn`

商业判断：通过。抖音使用同一套 TS 业务资源和共享 SDK 边界，不引入平台侧业务重写。

### Godot 编辑器

Godot 编辑器商业开发链路包含 TS 脚本资源、节点挂载、Inspector 元数据、调试面板、source map、diagnostics、QuickJS VM debug hook 与导出资源收集。当前自动门禁中 `test:godot-ts-commercial-dev-workflow` 属于主验收门禁；报告引用的当前最终状态把 `godot-editor` 列入已闭合基线平台。

商业判断：通过当前基线。后续可继续补商业文档易用性和团队化调试体验，但不是本次范围内阻塞项。

### Windows

Windows 当前具备 QuickJS-ng 默认 runtime。V8 Windows 目标证据已单独闭合，但 V8 商业可选后端仍必须等待 Windows/Android 聚合闭合：

- QuickJS-ng：默认原生商业 backend。
- V8：Windows 目标证据已闭合；聚合闭合仍需等待 Android V8 APK 证据重采后再复验。
- 当前 Windows 可执行与 runtime artifact 已在最终报告 source evidence 中登记。

商业判断：通过当前基线。

### Android

Android 当前具备 QuickJS-ng 默认 runtime；V8 目标证据当前未闭合：

- QuickJS-ng：默认原生商业 backend。
- V8：`.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 显示 Android APK hash 已过期，需要在可用 Android 设备/模拟器上重新采集。
- 用户已完成 Android 真机人工验收。

商业判断：通过当前基线。

### V8 / QuickJS-ng / JavaScriptCore

- QuickJS-ng：依赖、实现、稳定性与 soak 门禁已通过，是 Windows/Android 当前默认商业 runtime。
- V8：依赖来自 Puerts backend-v8 `13.6.233.17`，Windows 目标证据已单独闭合；当前阻断是 Android APK runtime entry 的 hash stale，不能把 V8 列为聚合可选商业后端证据闭合。
- JavaScriptCore：实现与 Apple 系统 framework 链接规则已存在，但 iOS/macOS 目标运行证据未闭合；本次“除 iOS/macOS”结论不依赖它。

## 清理结果

本次审计清理了以下正式路径残留：

- `tools/package-wechat-minigame/package-wechat-minigame.cjs`：删除旧 default profile、删除旧可视验证 runtime 注入代码、商业策略只接受 `godot-webgl-direct`。
- `tools/wechat-render-strategies/wechat-render-strategies.cjs`：只保留 `godot-webgl-direct` 作为当前商业策略解析结果。
- `tools/build-minigame-js-resources/build-minigame-js-resources.cjs`：默认资源改为 `sample-game/puerts-basketball`，缺资源或无 JS 输出直接失败。
- `sample-game/minigame/`：删除旧示例资源目录。
- `tests/validate-wechat-minigame-package.cjs` 与相关回归：只认可篮球 TS behaviour host，不再认可旧可视规格 entry。

历史文档中仍可能记录早期探索路线，这是项目过程记录，不作为当前商业能力声明。本报告、当前门禁和生成包 manifest 才是当前状态准绳。

## 最终边界

可声明：除 iOS/macOS 外，微信、抖音、Godot 编辑器、Windows、Android 的默认 QuickJS-ng / 小游戏 JSVM 商业链路当前已达到可商业复核的阶段基线，并已按 Puerts 思路完成小游戏 JSVM、TS 业务资源、Godot 渲染所有权、`web-wasm-cpp` / `native-cpp` Godot API 主路径与调试开发链路的当前闭合。

不可声明：完整最终商业级全平台闭合，也不可声明微信/抖音双端 runtime observation、V8 Windows/Android 聚合目标证据当前闭合。原因是抖音 runtime-observed `web-wasm-cpp` PAPI smoke 样本、iOS/macOS 真实目标设备/目标机证据、JavaScriptCore 目标运行证据尚未闭合，且 Android V8 APK 证据需要重采。
