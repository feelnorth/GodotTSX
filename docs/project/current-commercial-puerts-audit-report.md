# 当前商业化 Puerts 对比审计报告

生成日期：2026-06-16
审计范围：微信小游戏、抖音小游戏、Godot 编辑器、Windows、Android。除 iOS/macOS。  
参考对象：`puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame` 与当前 JsBradge 生成包、SDK、runtime 证据。

## 审计结论

截至 2026-06-17，本轮微信 Godot Web runtime 的 `WebAssembly.Table.set()` 根因已定位到两个层面并完成自动门禁修复：旧的 `_ZTH*` TLS weak import JS no-op patch 已移除；同时 Emscripten `addFunction()` 对 `wasmTable.set()` 的 TypeError fallback 已扩展为可识别微信 `WXWebAssembly` 跨 realm/native bridge 抛出的 TypeError 形态。微信包重新生成后不再包含 `patchGodotDlinkImportResolution`，并包含 `patchGodotWasmTableSetTypeErrorDetection`。`test:wechat-minigame-package`、`test:wechat-host`、`test:godot-web-minigame-template`、`test:web-wasm-side-module-abi` 与 `diagnose:wechat-wasm` 均已通过。

当前范围最终商业级证据已闭合：微信、抖音、Godot 编辑器、Windows、Android 已列入当前商业基线可复核范围；微信 runtime 自动门禁、后续人工启动复核、Windows V8 target evidence 与 Android V8 target evidence 均已纳入当前基线证据。

当前生成报告中 `native-v8-target-evidence` 已闭合：Windows V8 与 Android V8 标准目标证据均已通过，Android V8 证据来自 `primaryAbi=x86_64` 的目标模拟器环境，并证明 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 与 typed binding smoke 均通过。`native-jsc-target-evidence` 与 `native-target-platform-evidence` 仍记录 iOS/macOS 未闭合，它们按本轮边界属于延期扩展项，不阻断当前范围最终商业级闭合。

当前最终验收报告中的小游戏运行时证据已切换为 `minigame-typed-abi-performance-report`，含义是微信/抖音小游戏包的 `dispatcherBackend=web-wasm-typed-abi` typed ABI 热路径、TS 业务资源边界和 runtime-observed `typed-abi-smoke-passed` 样本具备机器证据；它与微信/抖音人工复核共同构成当前小游戏基线。

## 微信 Runtime 当前状态

此前微信小游戏包出现 `WebAssembly.Table.set()` dlink 启动报错：

```text
TypeError: WebAssembly.Table.set(): Argument 1 must be null or a WebAssembly function
at setWasmTableEntry
at addFunction
at reportUndefinedSymbols
at loadDylibs
```

根因分为两项：

1. 旧 `patchGodotDlinkImportResolution` 对 `_ZTH*` TLS weak import 注入 JS no-op，污染 `wasmImports`，导致 Emscripten `reportUndefinedSymbols()` 把 weak import 当作普通函数写入 wasm table。修复方式是移除该 patch，恢复 Emscripten weak import 原语义，让 unresolved weak GOT.func 走 0。
2. 微信 `WXWebAssembly.Table.set()` 对普通 JS function 的拒绝会触发 Emscripten `addFunction()` 的既有 fallback，但原始判断只依赖 `err instanceof TypeError`。微信抛出的 TypeError 可能来自不同 realm/native bridge，导致 fallback 没执行。修复方式是扩展 TypeError 识别，让 Emscripten 已有的 `convertJsFunctionToWasm()` 包装逻辑继续执行；该修复不吞错、不生成业务 noop。

当前自动证据：

- `godot-js-bridge-demo/build/wechatgame/godot/index.js` 不包含 `__jsbradgeResolveGodotDlinkImport`、`__jsbradgeIsGodotDlinkTlsInitSymbol` 或 `godot-dlink-tls-init-noop-installed`。
- `godot-js-bridge-demo/build/wechatgame/godot/index.js` 包含 `__jsbradgeIsGodotWasmTableSetTypeError(err)`，且不再只依赖 `err instanceof TypeError`。
- `jsbradge.package.json` 的 `godotWebRuntime.patchRegistry` 不包含 `patchGodotDlinkImportResolution`。
- `jsbradge.package.json` 的 `godotWebRuntime.patchRegistry` 包含 `patchGodotWasmTableSetTypeErrorDetection`。
- `godotWebRuntime.sideModuleAbi` 记录 `godot/index.side.wasm` 与 `godot/jsbradge_runtime.wasm` 的 dlink/weak import/longjmp 证据。

当前边界：自动门禁已恢复，微信开发者工具人工复核已纳入当前商业基线；Android V8 目标证据闭合后，当前范围最终商业级闭合结论恢复为“可通知最终验收”。

本次清理已移除正式微信商业打包器与小游戏 JS 资源构建器中的旧可视验证默认路径：商业打包器只接受 `basketball` profile 与 `godot-webgl-direct`，资源构建默认指向 `sample-game/puerts-basketball`，缺目录或无 JS 输出会硬失败。

原生/编辑器 Godot API 分发当前主路径为 `native-typed-binding`，通过 TS facade、原生 JS runtime、typed value/object handle 和 Godot MethodBind/ptrcall 访问 Godot；`BridgeRuntime.gd` 保留为一致性对照 `gd-reference`，不再作为原生商业主路径。微信/抖音 Web 高性能热路径已切到 `web-wasm-typed-abi`：业务 TS 仍运行在微信/抖音宿主 JSVM，Godot Web/WASM 侧通过 typed ABI 进入 C++ bridge，禁止 GDScript 语义 fallback。

## Puerts 对比

| 维度 | Puerts 参考实现 | JsBradge 当前实现 | 审计判断 |
| --- | --- | --- | --- |
| 小游戏 JS runtime | 微信包使用小游戏 JSVM 加载 `puerts_minigame_js_resources` | 微信 `wechat-jsvm`，抖音 `douyin-jsvm`，均为 `minigame-host`，`embeddedJsEngineIncluded=false` | 对齐 |
| 小游戏渲染所有权 | Unity WebGL 直出游戏画面，Puerts 不重写篮球业务画面 | Godot WebGL direct 直出；微信/抖音包 manifest 为 `godot-webgl-direct` | 对齐当前商业目标 |
| 业务脚本 | Puerts 示例业务 TS/JS 进入 `puerts_minigame_js_resources` | 篮球业务 TS 由 `sample-game/puerts-basketball` 编译进入同名目录；entry 暴露 `createGodotJsBehaviourHost`、`JSGameManager`、`JSBallBehaviour` | 对齐 |
| API 面 | Puerts `unity-sdk` 负责 Unity/小游戏桥接 | JsBradge 拆为 `wechat-host/godot-sdk`、`douyin-host/godot-sdk`、`mini-game-host/shared-sdk` | 结构不同，职责对等 |
| Godot API 分发 | Puerts 直接进入 Unity/C# 宿主能力，不依赖小游戏重写业务 | JsBradge 原生/编辑器主路径为 `native-typed-binding`；微信/抖音 Web 高性能主路径为 `web-wasm-typed-abi`；`gd-reference` 只作对照 | 对齐当前商业主路径 |
| 原生 runtime | Unity/Puerts 原生侧可选 JS 引擎，V8 后端来自 Puerts backend-v8 | Windows/Android 默认 QuickJS-ng；Windows V8 与 Android V8 目标证据已闭合；Apple JavaScriptCore 实现存在但目标证据未闭合 | QuickJS 当前范围闭合；V8 当前范围商业可选后端证据闭合；JSC 随 Apple 目标证据补齐后扩展 |
| 调试与编辑器开发 | Puerts 在 Unity 编辑器侧有脚本/runtime/调试链路 | Godot 编辑器侧具备 TS 脚本挂载、导出资源收集、调试面板、source map、QuickJS VM debug hook 门禁 | 当前基线可验收 |

## 性能与体积指标

包体积与文件数基于当前工作区重新生成后的文件统计。

| 指标 | Puerts | JsBradge |
| --- | --- | --- |
| 微信参考包 | Puerts 微信参考包：82 个文件，25,244,275 bytes | JsBradge 微信包：90 个文件，11,008,811 bytes |
| 抖音包 | Puerts 参考未提供抖音包 | JsBradge 抖音包：82 个文件，22,444,271 bytes |
| 小游戏业务资源 | `puerts_minigame_js_resources`：14 个文件，44,337 bytes | 微信/抖音 `puerts_minigame_js_resources`：17 个文件，34,637 bytes |
| SDK 体积 | Puerts `unity-sdk`：49 个文件，427,458 bytes | JsBradge `wechat-host/godot-sdk`：44 个文件，171,355 bytes；`douyin-host/godot-sdk`：38 个文件，94,562 bytes；`mini-game-host/shared-sdk`：11 个文件，33,854 bytes |
| 原生 typed binding | 未在当前仓库保存 Puerts 同机同场景 soak 输出 | native-typed-binding 性能报告：`.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json`，字段包含 `typedAvgDispatchMs`、`typedPeakMemory`、`baselinePapiPeakMemory`、`peakMemory`、旧字符串分发 baseline、`speedup`、`dispatcherBackend=native-typed-binding`；当前样本 typedPeakMemory=125010.24，baselinePapiPeakMemory=148015.36 |
| 小游戏 web-wasm-typed-abi | Puerts 微信包通过小游戏 JSVM 调用 Unity WebGL/puerts runtime，当前仓库未保存同机延迟报告 | web-wasm-typed-abi 性能报告：`.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json`，字段包含微信/抖音 `wechat-jsvm`、`douyin-jsvm`、`typed-abi-smoke-passed`、`BasketballController`、`elapsedMs` instrumentation、`peakMemory` 与 typed ABI 体积；微信样本 peakMemory=82007.68，抖音样本 peakMemory=81007.68；微信/抖音 runtime-observed typed ABI 样本均已闭合 |
| 原生稳定性 | 未在当前仓库保存 Puerts 同机同场景稳定性输出 | `runtime_stability_validation_passed dispatcherBackend=native-typed-binding` |

性能结论：当前只能声明 JsBradge 自身有新鲜的 native-typed-binding、web-wasm-typed-abi 与稳定性证据，不能声明与 Puerts 在同机同包同帧率维度性能等价。typed ABI 报告证明微信/抖音包热路径、`elapsedMs` instrumentation 与双端 runtime-observed `typed-abi-smoke-passed` 样本已经闭合，但不替代真机 FPS、内存或 Puerts 同机性能对比。Windows V8 与 Android V8 目标运行证据已闭合，可作为 Windows/Android V8 聚合闭合依据。若要做严格性能对标，需要在同一设备、同一渲染场景、同一采样窗口下补采 Puerts 与 JsBradge 的 FPS、启动耗时、内存峰值、JS dispatch 延迟。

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
- `godot.dispatcher.backend = web-wasm-typed-abi`
- `godot.dispatcher.gdscriptSemanticFallbackAllowed = false`
- `godot.mainScene = res://scenes/basketball/basketball_demo_web.tscn`

商业判断：通过当前基线。正式打包器不再接受旧 default profile，不再携带旧可视验证默认资源，不再把非 direct 策略转换成商业策略；微信 runtime 已移除错误 TLS weak import no-op patch，并通过重新构建包自动验证；微信开发者工具复核已作为当前基线证据保留。Android V8 目标证据已闭合，当前范围最终阻断项为空。

### 抖音小游戏包

当前通过 `npm.cmd run test:douyin-minigame-package` 重新构建并验证。包 manifest 关键边界：

- `runtimeBackend.kind = minigame-host`
- `runtimeBackend.engine = douyin-jsvm`
- `scriptBusinessOwner = typescript`
- `godot.renderStrategy.mode = godot-webgl-direct`
- `godot.dispatcher.backend = web-wasm-typed-abi`
- `godot.dispatcher.gdscriptSemanticFallbackAllowed = false`
- `godot.mainScene = res://scenes/basketball/basketball_demo_web.tscn`

商业判断：通过。抖音使用同一套 TS 业务资源和共享 SDK 边界，不引入平台侧业务重写。

### Godot 编辑器

Godot 编辑器商业开发链路包含 TS 脚本资源、节点挂载、Inspector 元数据、调试面板、source map、diagnostics、QuickJS VM debug hook 与导出资源收集。当前自动门禁中 `test:godot-ts-commercial-dev-workflow` 属于主验收门禁；报告引用的当前最终状态把 `godot-editor` 列入已闭合基线平台。

商业判断：通过当前基线。后续可继续补商业文档易用性和团队化调试体验，但不是本次范围内阻塞项。

### Windows

Windows 当前具备 QuickJS-ng 默认 runtime。V8 Windows 目标证据已闭合：

- QuickJS-ng：默认原生商业 backend。
- V8：Windows 目标证据与 Android V8 标准 `android.json` 已闭合，可以声明 Windows/Android V8 聚合闭合。
- 当前 Windows 可执行与 runtime artifact 已在最终报告 source evidence 中登记。

商业判断：通过当前基线。

### Android

Android 当前具备 QuickJS-ng 默认 runtime；V8 目标证据当前已闭合：

- QuickJS-ng：默认原生商业 backend。
- V8：`.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 显示 Android V8 目标证据已闭合；`.generated-checks/native-v8-target-evidence/input/android.json` 来自 `primaryAbi=x86_64` 的目标模拟器环境，并证明 APK runtime artifact 匹配、`runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 与 typed binding smoke 均通过。
- 用户已完成 Android 真机人工验收。

商业判断：通过当前基线。

### V8 / QuickJS-ng / JavaScriptCore

- QuickJS-ng：依赖、实现、稳定性与 soak 门禁已通过，是 Windows/Android 当前默认商业 runtime。
- V8：依赖来自 Puerts backend-v8 `13.6.233.17`，Windows 目标证据已闭合；Android 标准 evidence JSON 当前缺失，补齐前不能作为当前范围 V8 可选商业后端闭合证据。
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

可声明：微信 runtime 自动门禁已恢复；抖音、Godot 编辑器、Windows、Android 保留当前基线验收证据；小游戏 JSVM、TS 业务资源、Godot 渲染所有权、`web-wasm-typed-abi` / `native-typed-binding` 主路径、Windows V8 目标证据、Android V8 目标证据与调试开发链路已有闭合证据。当前范围最终商业级证据已闭合，可以通知最终验收。

不可声明：iOS/macOS 与 JavaScriptCore 当前范围外目标闭合。原因是本轮没有 Apple 目标环境；必须后续补回 iOS/macOS JSC 与默认原生 runtime 目标证据，并证明 `runtimeBackend`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 和 artifact 匹配。

不可声明：iOS/macOS 已纳入本轮最终商业级验证范围，也不可声明 JavaScriptCore iOS/macOS 目标证据、iOS/macOS 默认原生目标证据当前闭合。原因是本轮没有 Apple 目标设备/目标机，JavaScriptCore 商业目标证据依赖 iOS/macOS 目标运行环境。
