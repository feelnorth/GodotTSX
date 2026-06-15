# 商业验收边界清单

> 本文档由 `tools/commercial-acceptance-boundary/generate-commercial-acceptance-boundary.cjs` 生成。

最终商业闭合：未闭合
最终阻断项：final-evidence-validation-required
最终阻断项列表：native-v8-target-evidence、native-jsc-target-evidence、native-target-platform-evidence、ios-device-validation-required、macos-runner-validation-required
最终证据阻断项列表：native-v8-target-evidence、native-jsc-target-evidence、native-target-platform-evidence
最终平台阻断项列表：native-jsc-target-evidence、native-target-platform-evidence、ios-device-validation-required、macos-runner-validation-required

## 当前商业基线证据范围

- 微信、抖音、Godot 编辑器、Windows、Android 当前商业基线证据可复核，但不作为最终验收通知。
- 不得声明完整最终商业级全平台闭合，直到 iOS/macOS 和全矩阵字段完成闭合。

## 机器证据来源

| 证据 | 路径 |
| --- | --- |
| 微信包 manifest | `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` |
| 抖音包 manifest | `godot-js-bridge-demo/build/douyingame/jsbradge.package.json` |
| 微信商业发布摘要 | `.generated-checks/wechat-commercial-release/wechat-commercial-release.json` |
| 抖音商业发布摘要 | `.generated-checks/douyin-commercial-release/douyin-commercial-release.json` |
| Windows 可执行文件 | `godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe` |
| Windows runtime | `godot-js-bridge-demo/build/windows-embedded-js/jsbradge_runtime.dll` |
| Android APK | `godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk` |
| macOS 导出静态门禁 | `npm run test:macos-embedded-runtime` |
| macOS 目标机导出门禁 | `npm run test:godot-macos-embedded-export` |
| 原生 runtime 构建工具链报告 | `.generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json` |
| 原生 runtime 构建工具链门禁 | `npm run test:native-runtime-build-toolchain` |
| 原生 JS Runtime 后端实现报告 | `.generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json` |
| 原生 JS Runtime 后端实现门禁 | `npm run test:native-runtime-backend-implementation` |
| Godot ScriptLanguage 商业证据报告 | `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.json` |
| Godot ScriptLanguage 商业证据报告 Markdown | `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.md` |
| Godot ScriptLanguage 商业证据报告门禁 | `npm run test:native-script-language-commercial-report` |
| native-cpp PAPI 性能报告 | `.generated-checks/native-papi-performance/native-papi-performance-report.json` |
| native-cpp PAPI 性能报告 Markdown | `.generated-checks/native-papi-performance/native-papi-performance-report.md` |
| native-cpp PAPI 性能报告门禁 | `npm run test:native-papi-performance-report` |
| web-wasm-cpp PAPI 性能报告 | `.generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json` |
| web-wasm-cpp PAPI 性能报告 Markdown | `.generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.md` |
| web-wasm-cpp PAPI 性能报告门禁 | `npm run test:web-wasm-papi-performance-report` |
| V8 目标证据包模板 | `docs/project/native-v8-target-evidence-template.json` |
| V8 目标证据包说明 | `docs/project/native-v8-target-evidence.md` |
| V8 目标证据包报告 | `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` |
| V8 目标证据包门禁 | `npm run test:native-v8-target-evidence` |
| JavaScriptCore 目标证据包模板 | `docs/project/native-jsc-target-evidence-template.json` |
| JavaScriptCore 目标证据包说明 | `docs/project/native-jsc-target-evidence.md` |
| JavaScriptCore 目标证据包报告 | `.generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json` |
| JavaScriptCore 目标证据包门禁 | `npm run test:native-jsc-target-evidence` |
| iOS/macOS 证据包模板 | `docs/project/native-target-platform-evidence-template.json` |
| iOS/macOS 证据包说明 | `docs/project/native-target-platform-evidence.md` |
| iOS/macOS 证据包报告 | `.generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json` |
| iOS/macOS 证据包门禁 | `npm run test:native-target-platform-evidence` |

## 已闭合证据

| ID | 状态 | 门禁 | 证据 |
| --- | --- | --- | --- |
| `manifestFullMatrix` | closed-current-platform-baseline | `npm run test:minigame-commercial-manifest-contract` | 微信 `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json#/commercialManifest`；抖音 `godot-js-bridge-demo/build/douyingame/jsbradge.package.json#/commercialManifest` |
| `quickjsVmStepDebugger` | closed-current-platform-baseline | `npm run test:godot-ts-debugger-boundary-controls` | VM pause 调用栈、源码行 step、TS 源码行 VM breakpoint、hitCondition 断点策略矩阵和 QuickJS 原生 args/locals 只读快照已通过自动门禁。 quickjsVmDebugHook.localVariables nativeLocalsAvailable=true nativeLocalsCompleteness=args-and-locals-readonly-snapshot |
| `editorPanelWatchSnapshot` | closed-current-platform-baseline | `npm run test:godot-ts-debugger-editor-panel` | 编辑器调试面板可导出包含 watchExpressions 和最近一次只读 watchResults 的 jsbradge-debug-v1 面板协议快照，支持 jsbradge-debug-profile-file-v1 Profile 文件导入/导出和损坏文件结构化拒绝，并支持 jsbradge-debug-session-file-v1 调试会话文件导入/导出以恢复 debugConfig 与 watchResults，供 headless/团队复现消费。 protocolFeature=editor-panel-watch-expression-snapshot watchResultFeature=watch-expression-batch-readonly-evaluate profileFileSchema=jsbradge-debug-profile-file-v1 sessionFileSchema=jsbradge-debug-session-file-v1 sessionFileImportRestores=debugConfig-and-watchResults；面板协议快照证据，不声明为 V8 inspector 或 runtime 原生 watch store。 |
| `web-wasm-papi-runtime-evidence` | closed-final-evidence | `npm run test:web-wasm-papi-performance-report` | 微信/抖音 runtime-observed `papi-smoke-passed` 已闭合，证明 papi.node.get 经由 dispatcherBackend=web-wasm-cpp 访问 BasketballController 且 elapsedMs 为非负数。 |

## 自动门禁

| 命令 | 范围 | 证据 |
| --- | --- | --- |
| `npm run test:cross-platform-commercial-acceptance` | 微信、抖音、编辑器、Windows、Android 当前商业基线总门禁 | 包结构、runtime backend、TS 业务归属、Renderer 边界、启动诊断和平台矩阵断言 |
| `npm run test:js-runtime-backend-contract` | 原生 JS 后端能力矩阵 | QuickJS-ng 当前原生商业默认后端；V8 Windows/Android 目标后端实现门禁；JavaScriptCore Apple 目标后端实现门禁；三者均保持 no-fallback 选择契约。 |
| `npm run test:godot-ts-commercial-dev-workflow` | Godot 编辑器商业开发链路 | 真实 Godot API dump、TS 脚本槽位、Inspector exports、原生导出和工具链门禁 |
| `npm run test:native-script-language-commercial-report` | Godot ScriptLanguage 商业证据报告 | ScriptLanguage 商业证据报告证明 JsBradgeScriptLanguage、原生脚本槽位和 ScriptInstance 生命周期走 TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> Native Godot PAPI Dispatcher -> Godot；componentFallbackAllowed=false；dispatcherBackend=native-cpp；GodotJS 对标剩余 REPL、runtime-observed 热重载、V8 inspector 和目标平台证据。 |
| `npm run test:node-toolchain-dependencies` | Node/TypeScript 工具链可复现依赖 | package.json 与 package-lock.json 必须精确锁定 TypeScript 编译器，build/check/类型导出不能依赖全局 tsc。 |
| `npm run test:godot-ts-editor-debugger-commercial` | 编辑器 TS 诊断与调试协议商业基线 | source map、console、diagnostics、debug protocol 和 ScriptLanguage 调试快照 |
| `npm run test:godot-ts-debugger-editor-panel` | 编辑器调试工作台 UI 基线 | bottom panel、断点列表、console、diagnostics、debug hits 和变量快照视图 |
| `npm run test:commercial-startup-diagnostics` | 商业启动诊断 | jsbradge-startup-summary、runtime backend、平台标识、错误模型和人工采样边界 |
| `npm run test:native-runtime-backend-dependencies` | 原生 JS Runtime 后端依赖探测 | QuickJS-ng 源码依赖存在；V8 按 Puerts backend-v8 或显式 SDK 扫描；JavaScriptCore 按 Apple 系统 framework 链接规则扫描；依赖闭合不替代目标运行证据。 |
| `npm run test:godot-export-lock` | Godot 工程导出串行化 | Windows、Android、Web、iOS、macOS 导出脚本必须通过共享工程锁执行，避免 GDExtension 临时库和 project.godot 并发冲突。 |
| `npm run test:native-godot-papi-dispatcher` | 原生 C++ Godot PAPI dispatcher 主路径基线 | TS -> Native JS Runtime -> C++ Godot PAPI Dispatcher -> Godot；BridgeRuntime.gd 只能作为 gd-reference 对照与诊断入口。 |
| `npm run test:native-godot-papi-conformance` | 原生 C++ dispatcher 与 GDScript 对照 dispatcher 一致性门禁 | native-cpp 与 gd-reference 的 PAPI 语义一致性；防止 native-cpp 主路径与 gd-reference 对照语义分叉。 |
| `npm run test:web-wasm-cpp-dispatcher` | 微信/抖音 Web/WASM C++ dispatcher 热路径基线 | TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct；WebPapiDispatcher 只作薄胶水，不承载业务语义。 |
| `npm run test:web-minigame-native-runtime-isolation` | 小游戏 Web runtime 隔离 | 小游戏 Web 包不把业务 TS 切回内嵌原生 JS runtime；微信/抖音业务 TS 继续走宿主 JSVM。 |
| `npm run test:native-papi-performance-report` | native-cpp PAPI 性能报告 | native-cpp PAPI 性能报告：avgDispatchMs、peakMemory、dispatcherBackend=native-cpp；该报告只证明当前平台性能基线，不替代 Puerts 同机对比或 Apple 目标证据。 |
| `npm run test:web-wasm-papi-performance-report` | web-wasm-cpp PAPI 性能报告 | web-wasm-cpp PAPI 性能报告：微信/抖音、wechat-jsvm、douyin-jsvm、elapsedMs；该报告证明小游戏包热路径与耗时 instrumentation，并要求最终闭合时微信/抖音都具备 runtime-observed papi-smoke-passed 样本；不替代真机 FPS、内存或 Puerts 同机对比。 |
| `npm run test:native-v8-target-evidence` | V8 目标构建、启动日志、TS dispatch smoke 和 PAPI dispatch smoke 证据包门禁 | Windows V8 目标证据已单独闭合，Android V8 目标证据当前未闭合；该门禁用于采集并复验 artifact、runtimeBackend=v8、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；PAPI dispatch smoke 必须证明 papi.node.get 经由 native-cpp 访问 BasketballController 且 result=ok；未通过前不能声明 V8 可选商业后端聚合闭合。 |
| `npm run test:native-jsc-target-evidence` | JavaScriptCore 目标运行证据包门禁 | JavaScriptCore 适配类和 Apple framework 构建接入存在不等于商业可选；必须提供 iOS/macOS artifact、runtimeBackend=javascriptcore、runtimeKind=embedded-js、dispatcherBackend=native-cpp 启动日志、TS dispatch smoke 和 PAPI dispatch smoke；PAPI dispatch smoke 必须证明 papi.node.get 经由 native-cpp 访问 BasketballController 且 result=ok。 |
| `npm run test:native-runtime-backend-implementation` | 原生 JS Runtime 后端真实实现证据 | QuickJS-ng、V8 和 JavaScriptCore 均具备真实 NativeJsRuntimeBackend 适配类、selector 接入和 no-fallback 实现门禁；V8 实现存在，Windows V8 目标证据已单独闭合，但 Android V8 目标证据当前未闭合；JavaScriptCore 商业可选仍需 iOS/macOS 目标运行证据。 |
| `npm run test:native-runtime-build-toolchain` | 原生 runtime 可复现构建工具链与 artifact 新鲜度 | Python/SCons/godot-cpp、native 源码清单、Windows/Android artifact SHA256 与源码 mtime 新鲜度报告。 |
| `npm run test:macos-embedded-runtime` | macOS 导出静态门禁 | macOS export preset、GDExtension dylib 映射、SCons macOS 分支和目标机导出 runner 规则 |
| `npm run test:native-target-platform-evidence` | iOS/macOS 目标机证据包门禁 | 证据包 schema、模板检查、artifact SHA256、启动日志、QuickJS-ng embedded runtime、TS dispatch smoke、PAPI dispatch smoke 和设备/runner 信息；PAPI dispatch smoke 必须证明 papi.node.get 经由 native-cpp 访问 BasketballController 且 result=ok。 |
| `npm run test:godot-native-runtime-stability` | 原生 QuickJS-ng 稳定性压力门禁 | 长时间 dispatch、异常隔离、GC、reload 后重新注册、稳定性报告容量断言和 QuickJS-ng 内存采样 |
| `npm run test:godot-native-runtime-soak` | 原生 QuickJS-ng soak 与内存趋势门禁 | 2000 次真实 TS 负载 dispatch、跨时间窗口内存趋势、峰值单调、recent buffer 容量和 reload 后契约; budgetEnv=JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS/JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES |

## 人工验收

| ID | 平台 | 状态 | 证据 |
| --- | --- | --- | --- |
| `wechat-basketball` | 微信 | passed | 篮球 profile 人工验收：真实 Godot WebGL direct 画面，点击投篮进入 Godot/TS 链路，无小游戏侧业务重绘。 |
| `douyin-basketball` | 抖音 | passed | 篮球 profile 人工验收：真实 Godot WebGL direct 画面，触摸输入正常，runtime evidence 门禁可复验。 |
| `windows-basketball` | Windows | passed | Windows 篮球场景人工验收通过，原生 backend 为 quickjs-ng。 |
| `android-device-apk` | Android | passed | Android 真机 APK 人工验收通过，原生 backend 为 quickjs-ng。 |

## 未闭合项

| ID | 状态 | 原因 |
| --- | --- | --- |
| `ios-device` | pending-target-device | 需要 iOS 目标设备完成导出、启动、日志诊断和 smoke 验收。 |
| `macos-runner` | pending-runner | 需要 macOS runner 或目标机执行 macOS/iOS 相关导出验收。 |
| `v8-target-validation` | implemented-awaiting-target-validation | V8 原生 JS runtime 后端已有真实适配类、selector 接入和 Puerts backend-v8 依赖扫描；Windows V8 目标证据已单独闭合，最终聚合闭合仍需 Android V8 目标构建、启动日志、dispatcherBackend=native-cpp、TS dispatch smoke、PAPI dispatch smoke 和当前 APK/runtime artifact 匹配证据。 |
| `jsc-target-validation` | implemented-awaiting-target-validation | JavaScriptCore 原生 JS runtime 后端已有真实适配类、Apple framework 构建接入和静态运行门禁；最终闭合仍需 iOS/macOS runner 构建、启动、TS dispatch smoke 和 PAPI dispatch smoke 证据。 |

## 声明策略

- 当前商业基线证据：可复核（不作为最终验收通知）
- 完整最终商业级全平台闭合：不可声明
- 最终闭合仍需：
  - native-v8-target-evidence：Android V8 目标运行证据闭合，并复验 Windows/Android V8 聚合报告；必须证明 dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke
  - native-jsc-target-evidence：iOS/macOS JavaScriptCore 目标运行证据闭合，必须证明 dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke
  - native-target-platform-evidence：iOS/macOS quickjs-ng 原生目标平台证据闭合，必须证明 dispatcherBackend=native-cpp、TS dispatch smoke 和 PAPI dispatch smoke
  - ios-device-validation-required：iOS 真实设备验收闭合
  - macos-runner-validation-required：macOS runner 或目标机验收闭合
