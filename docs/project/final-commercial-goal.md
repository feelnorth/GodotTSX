# JsBradge 最终商业级目标

本文档重置当前项目的最终商业目标。后续所有阶段说明、自动门禁、人工验收通知和提交说明都以本文档、`docs/project/final-commercial-acceptance-index.md`、`docs/project/commercial-acceptance-boundary.json` 以及 `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` 为准。

## 唯一完成定义

JsBradge 的最终商业目标只有一个：做成可持续开发、可构建发布、可调试定位、可跨目标平台验证的 Godot TypeScript 商业运行时方案。

在最终报告显示 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]` 之前，任何当前平台通过、篮球场景通过、目标采集器通过、静态扫描通过、`headless` 验证通过、临时包能启动，均只能作为阶段证据，不能作为最终商业级验收通知。

本项目允许阶段性提交和阶段性门禁，但不允许为了短期验收新增一次性演示链路、业务绕过链路、静默降级链路或只服务单个场景的特判链路。

当前报告已经显示本轮除 iOS/macOS 范围内 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。这个结论只覆盖当前范围；iOS/macOS 和 Apple JavaScriptCore 仍按后续扩展边界继续闭合。

## 最终目标

JsBradge 的最终目标是做成对标 Puerts/GodotJS 的商业架构，而不是为了某一次临时验收写一次性链路。

- TypeScript 是游戏业务主语言，业务脚本可以挂载到 Godot 节点并接收生命周期、输入、触发器和调试事件。
- Godot 负责渲染、物理、输入、场景和资源生命周期，平台侧只做宿主适配、资源装载、生命周期转发、日志诊断和包发布。
- 小游戏平台使用宿主 JS 引擎：微信使用微信 JSVM，抖音使用抖音 JSVM，不把原生 QuickJS/V8/JSC 打入小游戏包。
- 编辑器、Windows、Android、iOS、macOS 使用内嵌 JS 引擎；当前默认后端为 QuickJS-ng，V8 和 JavaScriptCore 作为可选商业后端必须分别用目标运行证据闭合。
- 原生与编辑器主路径是 `TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`；`BridgeRuntime.gd` 只允许作为历史语义对照和诊断入口，不属于商业热路径；目标证据必须包含 typed binding smoke，证明 `BasketballController` 经由 `native-typed-binding` 访问 Godot 对象句柄。
- 小游戏主路径是 `TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct`；小游戏侧不得承接游戏业务绘制或业务输入绕过。微信和抖音包的 manifest、启动 smoke 与 runtime observation 必须证明 typed ABI 调用经由 `dispatcherBackend=web-wasm-typed-abi`，不能退回 GDScript 对照实现、web-wasm-cpp PAPI 热路径或小游戏侧业务实现。

## 完成口径

最终商业级闭合只接受证据闭合，不接受阶段性描述替代。

- `finalFullPlatformCommercialClosed=false` 时不得通知最终验收。
- 当前真实状态以 `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` 为准。
- 当前可人工复核范围与最终闭合范围必须分开表述：微信、抖音、Godot 编辑器、Windows、Android 可以作为当前商业基线复核；iOS/macOS 和 Apple JavaScriptCore 目标证据不纳入本轮最终商业闭合，后续具备设备和 runner 后再作为扩展目标闭合。
- `minigame-typed-abi-performance-report` 已闭合：微信和抖音都已有 runtime-observed `typed-abi-smoke-passed` 样本，证明 typed method call 经由 `dispatcherBackend=web-wasm-typed-abi` 访问 `BasketballController`，且 typed ABI 性能样本优于 PAPI baseline；PAPI 不属于商业热路径。
- 自动门禁、人工记录、目标设备日志和构建产物 SHA256 必须能互相指向同一提交。
- 任何新增能力都必须进入自动门禁或目标证据包，不能只写在说明文档中。

## 当前已闭合基线

以下范围可以作为当前商业基线继续复核，但不能扩大解释成完整最终商业级全平台闭合。

- Godot 编辑器：TS 脚本槽位、Inspector exports、调试面板、Profile/Session、QuickJS VM 源码行暂停与变量快照已纳入门禁。
- 微信：Godot WebGL direct、微信 JSVM、TS 业务归属、启动诊断、`dispatcherBackend=web-wasm-typed-abi` typed ABI smoke、篮球场景人工复核已闭合，runtime-observed `typed-abi-smoke-passed` 样本已闭合。
- 抖音：Godot WebGL direct、抖音 JSVM、TS 业务归属、启动诊断、`dispatcherBackend=web-wasm-typed-abi` typed ABI smoke、篮球场景人工复核已闭合，runtime-observed `typed-abi-smoke-passed` 样本已闭合。
- Windows：内嵌 QuickJS-ng、原生 runtime 产物、篮球场景人工复核已闭合；V8 实现与依赖已接入，Windows V8 目标证据已闭合。
- Android：内嵌 QuickJS-ng、APK 真机复核已闭合；V8 实现与依赖已接入，Android V8 APK 证据已来自 `x86_64` 目标环境，并通过 typed binding smoke 与 APK/runtime artifact 匹配证据闭合。

## 最终阻断项

当前本轮除 iOS/macOS 范围内没有剩余最终阻断项。`native-v8-target-evidence` 已闭合，最终报告中的 `finalBlockers=[]` 是通知当前范围最终验收的唯一依据。

| 阻断项 | 当前要求 | 严格闭合命令 |
| --- | --- | --- |
| 无 | 当前范围最终报告必须保持 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]` | `npm.cmd run validate:commercial-final-closure` |

## 后续扩展边界

以下项目不纳入本轮除 iOS/macOS 范围内的最终阻断项，但仍是后续扩展到完整 Apple 平台时必须闭合的证据：

| 扩展项 | 后续要求 | 严格闭合命令 |
| --- | --- | --- |
| `native-jsc-target-evidence` | iOS/macOS 必须提供 JavaScriptCore 目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke 证据 | `npm.cmd run validate:native-jsc-target-evidence-closed` |
| `native-target-platform-evidence` | iOS/macOS 必须提供默认 QuickJS-ng 原生目标设备或目标机运行证据，并证明 `dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke | `npm.cmd run validate:native-target-platform-evidence-closed` |
| `ios-device-validation-required` | iOS 真实设备或受控 runner 必须完成导出、启动、日志诊断、输入和 TS 业务链路复核 | `npm.cmd run validate:commercial-final-closure` |
| `macos-runner-validation-required` | macOS 目标机或 runner 必须完成导出、启动、日志诊断和 TS 业务链路复核 | `npm.cmd run validate:commercial-final-closure` |

## 后续执行原则

- 先补证据采集和自动门禁，再补人工验收文档。
- 先在真实目标环境生成证据，再更新最终状态报告。
- 只要最终报告仍有阻断项，就只报告阻断和下一步，不通知最终验收。
- 所有新增文档使用中文；英文术语只保留 API、命令、后端名称和平台名称。
- 不能为了短期展示绕过 Godot 引擎事件链、绕过 TS 业务归属、绕过 C++ dispatcher 或静默降级 runtime backend。
- Android V8 x86_64 目标证据已闭合；后续改动必须先保持最终闭合门禁通过，再通知当前范围最终验收。iOS/macOS 后续扩展不阻断本轮除 iOS/macOS 范围内的最终验收。
