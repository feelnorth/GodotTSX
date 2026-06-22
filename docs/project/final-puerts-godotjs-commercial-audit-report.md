# JsBradge 最终商业化对标 Puerts/GodotJS 审计报告

审计日期：2026-06-16

审计对象：`JsBradge` 当前 `main` 分支。

审计证据源代码提交：`3f449f1f8fae37efa9d46c77f342f657dbd6cd40`

说明：本报告新增提交只增加审计文档，不改变产品代码、构建脚本、运行时或门禁逻辑。提交报告后，最终状态以重新执行 `npm.cmd run test:commercial-final-current-state`、`npm.cmd run validate:commercial-final-closure` 和 `npm.cmd run test:puerts-godotjs-final-comparison` 的结果为准。

审计范围：Godot 编辑器、微信、抖音、Windows、Android。iOS/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 目标运行证据不纳入本轮最终商业级验证范围。

## 1. 审计结论

在本轮明确排除 iOS/macOS 的范围内，JsBradge 已达到可审阅的当前商业基线状态：Godot 编辑器、微信、抖音、Windows、Android 具备自动门禁、人工验收边界、运行时证据、包体积证据、typed binding / typed ABI 性能基线、PAPI baseline 对照和 Puerts/GodotJS 对标报告。

当前可以声明“当前范围最终商业级闭合”。`.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 显示 Windows V8 与 Android V8 标准 `android.json` 均已闭合，`finalV8TargetEvidenceClosed=true`。

当前可以声明：

- 微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可复核。
- TypeScript 是业务脚本主链路，篮球业务没有在微信或抖音侧重写。
- 小游戏平台使用宿主 JS VM，渲染由 Godot WebGL direct 持有。
- 原生平台具备 QuickJS-ng 默认小包路径和 V8 可选高性能路径；Windows V8 与 Android V8 标准目标证据已闭合，可以声明 V8 为当前商业可选后端聚合闭合。
- Godot 节点脚本槽位、ScriptLanguage、Inspector exports、编辑器 REPL、热重载、调试诊断和发布包证据已纳入商业门禁。
- 当前性能报告只证明本项目 `native-typed-binding`、`web-wasm-typed-abi` 与 PAPI baseline 的内部样本关系，不代表已经超过 Puerts 或 GodotJS。

当前不能声明：

- iOS/macOS 已完成本轮最终商业级验证。
- JavaScriptCore 已完成 iOS/macOS 目标运行闭合。
- JsBradge 已在同设备同场景性能 benchmark 中优于 Puerts 或 GodotJS。
- JsBradge 是 GodotJS 的完整功能克隆；GodotJS 中实验性 Worker、异步模块等能力不属于当前最终商业验收范围。

## 2. 本次复核门禁

本次审计前已重新执行以下核心门禁，并读取生成报告：

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| `npm.cmd run test:commercial-final-current-state` | 通过 | 输出包含“最终商业当前状态门禁通过。” |
| `npm.cmd run validate:commercial-final-closure` | 当前应通过 | `native-v8-target-evidence` 闭合后应输出“最终商业闭合已就绪。” |
| `npm.cmd run test:puerts-godotjs-final-comparison` | 可运行 | 输出应反映当前范围 `closed=true`、`finalClaimAllowed=true` |

关键证据文件：

| 证据文件 | 当前结论 |
| --- | --- |
| `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` | 当前应以 `finalFullPlatformCommercialClosed=true`、`finalBlockers=[]` 为准 |
| `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` | 当前范围应为 `closed=true`、`finalClaimAllowed=true` |
| `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.json` | `finalScriptLanguageCommercialBaselineClosed=true`，剩余差距为 `ios-macos-jsc-target-evidence` |
| `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` | `finalV8TargetEvidenceClosed=true`；Windows 与 Android 标准 `input/android.json` 均已闭合 |
| `.generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json` | QuickJS-ng、V8、JavaScriptCore 适配实现均存在 |
| `.generated-checks/native-runtime-backend-dependencies/native-runtime-backend-dependencies.json` | QuickJS-ng、V8、JavaScriptCore 依赖扫描闭合 |
| `.generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json` | `finalJscTargetEvidenceClosed=false`，iOS/macOS 延期 |
| `.generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json` | `finalNativeTargetEvidenceClosed=false`，iOS/macOS 延期 |

## 3. Puerts 对标结论

Puerts 官方方案的核心是：业务脚本写在 TypeScript/JavaScript 中，通过宿主引擎 API 访问 Unity/Unreal/.NET；原生平台可选 V8/QuickJS/Node.js 等后端，WebGL/小游戏走 Web 环境 JS VM；性能关键路径通过 StaticWrapper 避免反射调用。

JsBradge 当前 Godot 等价实现如下：

| Puerts 商业能力 | Puerts 方案 | JsBradge 当前方案 | 审计结论 |
| --- | --- | --- | --- |
| TS 业务主链路 | TS/JS 通过 `ScriptEnv` 调宿主引擎 API | TS 通过 Godot typed facade 调 Godot 节点、资源、单例和信号；原生热路径走 `native-typed-binding`，小游戏走 `web-wasm-typed-abi` | 当前范围已闭合 |
| 小游戏平台策略 | WebGL/小游戏脚本运行在 Web 环境 JS VM | 微信走 `wechat-jsvm`，抖音走 `douyin-jsvm`，不打入原生 JS 引擎 | 当前范围已闭合 |
| 不重写游戏画面 | Unity WebGL 持有画面 | Godot WebGL direct 持有画面 | 当前范围已闭合 |
| 原生后端选择 | V8、QuickJS、Node.js 等后端按平台选择 | QuickJS-ng 默认小包，V8 可选高性能，JavaScriptCore 作为 Apple 后续路径 | 当前范围已闭合；Node.js 不属于当前目标 |
| 高性能桥接 | StaticWrapper 生成直接调用路径，减少反射成本 | 原生侧从 JS native callback 解码为 `JsBradgeTypedValue` 连续参数数组，经 `JsBradgeTypedBindingRegistry` 进入 Godot `MethodBind::ptrcall`；小游戏侧走 `web-wasm-typed-abi` | 当前范围已闭合；性能只声明本项目基线 |
| 类型声明/引擎 API 暴露 | Puerts 可生成 d.ts 声明 | Godot API 生成器输出 TypeScript facade，并通过真实 Godot API dump 验证 | 当前范围已闭合 |
| 发布包 | Unity/Unreal 包、后端包、平台资源处理 | 商业 release package、微信/抖音包、Windows/Android 导出、包体积报告 | 当前范围已闭合 |
| 调试诊断 | V8 调试、日志和平台诊断 | 编辑器 REPL、热重载、V8 Inspector 目标证据、QuickJS 调试工作台、启动摘要 | 当前范围已闭合 |

与 Puerts 的明确差异：

- Puerts 的 Unity 路径是 TS -> C#/C++ interop；JsBradge 当前高性能商业路径是 TS -> Native JS Runtime/宿主 JSVM -> typed binding / typed ABI -> Godot C++/WASM。
- Puerts 支持 Node.js 后端；JsBradge 当前没有 Node.js 后端。该能力没有纳入本项目当前商业目标，因为 Godot 游戏运行时和小游戏发布不需要 Node API。
- Puerts 官方性能叙述包含 StaticWrapper/xIl2cpp/WebGL 优化；JsBradge 当前建立了自身 typed binding / typed ABI 与 PAPI baseline 的性能基线，但没有 Puerts/GodotJS 同机 benchmark，因此不能做“快于 Puerts/GodotJS”的声明。

## 4. GodotJS 对标结论

GodotJS 官方定位是给 Godot 4.x 提供 TypeScript/JavaScript 支持，核心能力包括 Godot ScriptLanguage 集成、V8/QuickJS/QuickJS-ng/JavaScriptCore/Browser JS 多后端、编辑器 REPL、热重载和调试支持。其 README 同时说明核心功能已经实现并基本可用，但仍处于测试中。

JsBradge 当前 Godot 等价实现如下：

| GodotJS 能力 | GodotJS 方案 | JsBradge 当前方案 | 审计结论 |
| --- | --- | --- | --- |
| ScriptLanguage | JS/TS 可作为 Godot 脚本语言 | `.ts/.js` 可作为 Godot Script 资源挂载到节点脚本槽位 | 当前范围已闭合 |
| 多 JS 后端 | V8、QuickJS、QuickJS-ng、JavaScriptCore、Browser JS | QuickJS-ng、V8、JavaScriptCore、微信/抖音宿主 JSVM | 当前范围已闭合；JSC 目标证据延期 |
| 编辑器 REPL | Editor REPL | `test:editor-repl-runtime` 与商业开发工作流覆盖 | 当前范围已闭合 |
| 热重载 | Hot-reloading | `test:hot-reload-runtime-observed` 覆盖运行时观测 | 当前范围已闭合 |
| 调试 | V8 Chrome/VSCode、JSC Safari | V8 Inspector 目标证据、QuickJS VM 调试工作台、源码行断点、watch expression 边界 | 当前范围已闭合；不声明全后端一致 |
| Browser JS | Web/Browser JS 后端 | 微信/抖音小游戏宿主 JSVM | 当前范围已闭合 |
| Worker/异步模块 | GodotJS README 标为有限或实验支持 | 当前无最终商业验收证据 | 不属于当前最终验收目标 |

与 GodotJS 的明确差异：

- JsBradge 没有把目标定义为 GodotJS 的完整复刻；当前目标是 Puerts-like 商业开发链路，重点是 Godot 编辑器/原生/小游戏统一 TS 业务和跨平台发布。
- GodotJS 的 Worker threads 与异步模块属于可选扩展能力；本项目当前最终闭合不依赖这些能力。
- JsBradge 已把微信/抖音小游戏作为一等发布目标纳入当前闭合，而 GodotJS 官方 README 未把微信/抖音小游戏作为它的核心闭合目标。

## 5. 平台矩阵

| 平台 | JS runtime | 渲染/引擎路径 | 业务脚本路径 | 当前状态 |
| --- | --- | --- | --- | --- |
| Godot 编辑器 | 内嵌 QuickJS-ng，V8 可选路径有目标证据 | Godot 原生编辑器 | `.ts/.js` ScriptLanguage 挂节点 | 当前范围闭合 |
| 微信 | 微信宿主 JS VM | Godot WebGL direct | TS bundle + `web-wasm-typed-abi` | 当前范围闭合 |
| 抖音 | 抖音宿主 JS VM | Godot WebGL direct | TS bundle + `web-wasm-typed-abi` | 当前范围闭合 |
| Windows | QuickJS-ng 默认，Windows V8 可选路径闭合 | Godot Windows 导出 + GDExtension | TS -> `native-typed-binding` -> Godot `MethodBind::ptrcall` | 当前范围闭合 |
| Android | QuickJS-ng 默认；V8 可选路径已有标准 Android target evidence | Godot Android 导出 + GDExtension | TS -> `native-typed-binding` -> Godot `MethodBind::ptrcall` | QuickJS 当前基线闭合；V8 聚合闭合 |
| iOS | JavaScriptCore 设计与依赖存在 | 目标设备证据缺失 | 待 iOS runner 验证 | 本轮不纳入 |
| macOS | JavaScriptCore 设计与依赖存在 | 目标机证据缺失 | 待 macOS runner 验证 | 本轮不纳入 |

## 6. Runtime 后端矩阵

| 后端 | 定位 | 当前证据 | 商业判断 |
| --- | --- | --- | --- |
| QuickJS-ng | 原生默认小包后端 | 适配实现、依赖、Windows/Android/编辑器商业门禁、soak/stability | 当前范围可商用 |
| V8 | 原生可选高性能后端 | Puerts backend-v8 `13.6.233.17` 依赖，Windows 与 Android 标准 `input/android.json` 目标证据闭合 | 当前范围可声明为商业可选后端聚合闭合 |
| JavaScriptCore | Apple 平台后续后端 | 适配实现与依赖规则存在，iOS/macOS 目标证据缺失 | 本轮不声明可商用闭合 |
| 微信宿主 JSVM | 微信小游戏后端 | manifest、包结构、运行时日志、typed ABI smoke | 当前范围可商用 |
| 抖音宿主 JSVM | 抖音小游戏后端 | manifest、包结构、运行时证据、typed ABI smoke | 当前范围可商用 |

## 7. 性能与包体积边界

当前性能报告是本项目基线，不是与 Puerts/GodotJS 的同机同场景对比：

| 报告 | 关键结果 | 边界 |
| --- | --- | --- |
| `.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json` | `native-typed-binding` 独立报告，记录 typed 热路径、旧字符串分发 baseline、speedup、`GodotJS 对标 ratio` 和 sourceCommit；原生参数 ABI 为 `JsBradgeTypedValue` 连续数组，不再走字符串 op 分发热路径 | 证明 typed binding 门禁结构和当前样本指标；外部性能优越声明仍需同机 benchmark |
| `.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json` | 微信/抖音 `web-wasm-typed-abi` 独立报告，记录 typed ABI、旧小游戏桥接 baseline、runtimeObserved 和 sourceCommit | 证明小游戏 typed ABI 门禁结构和当前样本指标；外部性能优越声明仍需同机 benchmark |
| `.generated-checks/commercial-package-size/commercial-package-size-report.json` | Android QuickJS APK `33904552` bytes；Android V8 APK `55921970` bytes；QuickJS runtime so `2400496` bytes；V8 runtime so `24411728` bytes | 证明小包/高性能双路线，不证明性能优劣 |

高性能分支的性能证据口径：

- `native-typed-binding` 代表原生平台从 JS 引擎 native callback 进入 Godot typed binding/MethodBind/ptrcall 的商业热路径。
- `web-wasm-typed-abi` 代表微信/抖音小游戏宿主 JSVM 编码 typed ABI 后进入 Godot Web/WASM typed bridge 的商业热路径。
- `GodotJS 对标 ratio` 只用于确认 typed binding 与 Godot MethodBind/ptrcall 同量级目标，不等同于完整 GodotJS 功能或性能复刻。
- `Puerts StaticWrapper 对标` 的方向是减少字符串分发、反射式调用和 Variant 装箱成本；是否优于 Puerts 必须以后续同设备、同场景、同样本规模 benchmark 为准。

包体积策略：

- QuickJS-ng 是默认小包路线。
- V8 是可选高性能路线，包体积明显更大。
- JavaScriptCore 计划利用 Apple 系统 framework，但目标运行证据延期。
- 小游戏平台不打入 QuickJS/V8/JSC 原生 runtime。

## 8. 商业风险与延期项

| 风险/延期项 | 当前处理 | 是否阻断本轮 |
| --- | --- | --- |
| iOS/macOS 目标机证据缺失 | 已明确延期，后续有设备或 runner 后闭合 | 不阻断 |
| JavaScriptCore 目标运行证据缺失 | 实现和依赖已存在，但不声明可商用闭合 | 不阻断 |
| Puerts/GodotJS 同机性能 benchmark 未做 | 当前只声明 JsBradge 自身基线 | 不阻断，但不能做性能优越声明 |
| Node.js 后端缺失 | 不属于当前 Godot 商业目标 | 不阻断 |
| Worker/异步模块未纳入验收 | GodotJS 可选/实验能力，不属于当前目标 | 不阻断 |
| Apple 目标证据缺失 | 当前缺少 iOS/macOS JavaScriptCore 与默认原生 runtime 的目标运行证据；本轮不纳入当前最终范围，但后续声明 Apple 扩展范围时必须补齐 artifact、启动日志、TS dispatch smoke 与 typed binding smoke | 阻断 Apple 扩展范围闭合 |

## 9. 最终审阅建议

建议用户按以下口径审阅：

1. 以 `docs/project/current-commercial-acceptance-manual.md` 的 13 项人工验收记录作为人工侧依据。
2. 以 `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` 和 `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` 作为最终闭合机器依据；当前范围报告显示 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]` 时才允许通知最终验收。
3. 以 `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 作为 V8 目标证据依据；Windows 与 Android 标准证据必须同时闭合才允许声明 V8 聚合闭合。
4. 审阅报告时只接受“当前范围闭合”声明，不接受“iOS/macOS/JSC 全平台闭合”声明。
5. 若后续要扩大目标到 GodotJS Worker/异步模块、Puerts Node.js 后端或同机性能对比，应新增独立商业需求和验收门禁，不混入本轮最终闭合。

## 10. 外部参考

- Puerts 官方仓库 README：`https://github.com/Tencent/puerts`
- Puerts StaticWrapper 文档：`https://github.com/Tencent/puerts/blob/master/doc/unity/en/wrapper/wrapper.md`
- Puerts Unity 性能文档：`https://puerts.github.io/docs/puerts/unity/performance/`
- GodotJS 官方仓库 README：`https://github.com/godotjs/GodotJS`
- GodotJS 文档入口：`https://godotjs.github.io/documentation/getting-started/`
