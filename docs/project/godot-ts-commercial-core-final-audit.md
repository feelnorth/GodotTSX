# Godot TS Commercial Core 最终审计报告

本报告记录当前证据状态，不包含 macOS、iOS、JavaScriptCore、Node.js 运行目标。篮球样例只作为回归样例，不再作为完整商业级结论。

## TS new Godot class

- 证据命令：`npm run test:godot-ts-native-object-constructor`
- 结论：业务 TS 可以使用 generated API 形态创建、包装和持有 Godot 对象，例如 `new Node3D()`、`new RigidBody3D()`、`new Button()`。
- 边界：抽象/不可构造类不会在 native 侧注册 constructor；对象模型会 fail-closed。

## Native Object Store

- 证据命令：`npm run test:godot-ts-native-object-lifetime`
- 结论：native object handle 生命周期、失效保护和 ownership 由门禁覆盖。

## Generated Godot API

- 证据命令：`npm run test:godot-ts-generated-api-conformance`
- generatedClasses: 944
- generatedMethods: 15678
- generatedProperties: 4018
- generatedSignals: 416
- typedFastPathMembers: 16744
- variantSlowPathMembers: 3368
- unsupportedMembers: 0
- API 可用性来源：Full API Registry。
- 性能分层来源：fast path profile 与 typed fast path analyzer。
- 覆盖范围：Godot 全量运行时 API、核心对象、3D、2D/UI、资源、系统单例、`Vector2`、`Vector3`、`Color`。
- 结论：当前 TS facade、d.ts、native C++ binding、小游戏 typed ABI manifest 均由 Full API Registry 同源生成；旧 exposure 不再作为 API 可用性来源。

## Mini-game typed object model

- 证据命令：`npm run test:godot-ts-minigame-typed-object-model`
- 结论：微信和抖音共用同一 typed object model，不在平台侧编写游戏业务逻辑。

## Worker 与 async module

- 证据命令：`npm run test:worker-async-module-commercial`
- 结论：Worker 协议、Godot handle 禁止跨线程、微信/抖音 unsupported 诊断、async module manifest、版本化缓存、失败诊断已形成商业基线。

## Basketball sample through generic API

- 证据命令：`npm run test:godot-ts-basketball-generic-api`
- 结论：篮球样例业务通过 `jsbradge/godot` generated API 实现，不依赖 native gameplay service 或平台 hardcode。

## Starter authoring flow

- 证据命令：`npm run test:godot-ts-commercial-core-starter`
- 结论：新项目 starter、脚本创建模板、编辑器/Windows/Android authoring 链路已有自动门禁。

## GodotJS performance evidence

- 证据命令：`npm run test:godotjs-direct-benchmark`
- 性能声明必须来自真实同机样本。
- 当前可声明：typed binding + native object handle + typed ABI 已有同机 benchmark 门禁和 GodotJS direct runner。
- 当前不可声明：没有新一轮真实 GodotJS 全 API/全场景样本时，不声明整体性能超过 GodotJS。
- requiresRealSamples: true
- finalGodotJsDirectComparisonClosed: true
- finalGodotJsPerformanceClaimAllowed: true
- sameDevice: true
- sameGodotMajorMinor: true
- comparableScenarios: 6/6
- jsbradgeNotSlowerScenarios: 6/6

### GodotJS direct benchmark 当前样本

- object_create_free: JsBradge avg=5722.222 ns, GodotJS avg=5999.556 ns, ratio=0.953774, notSlower=true
- method_call: JsBradge avg=68.889 ns, GodotJS avg=231.317 ns, ratio=0.297812, notSlower=true
- property_get_set: JsBradge avg=2277.778 ns, GodotJS avg=2688.854 ns, ratio=0.847119, notSlower=true
- vector3_write: JsBradge avg=525.556 ns, GodotJS avg=1352.889 ns, ratio=0.388469, notSlower=true
- builtin_vector_method: JsBradge avg=20 ns, GodotJS avg=1436.126 ns, ratio=0.013926, notSlower=true
- signal_callback: JsBradge avg=111.111 ns, GodotJS avg=491.656 ns, ratio=0.225993, notSlower=true

- 边界：该结论只覆盖 `object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback` 六个同机直连桥接 case；不等于 GodotJS 全 API、全场景、全项目性能胜负，也不等于 Puerts/Unity 跨引擎性能胜负。

## 当前状态门禁

- statusClosed: true
- statusChecks: no-old-final-claim=true, no-outdated-basketball-runtime-doc-claim=true, no-native-gameplay-service=true, no-platform-gameplay-hardcode=true
- generated-api-coverage: true
- worker-async-module-baseline: true

## 人工验收边界

- 自动门禁通过后，仍需按 `docs/project/godot-ts-commercial-core-manual-acceptance.md` 人工验收编辑器、Windows、Android、微信、抖音。
- iOS/macOS/JSC/Node.js 因当前目标范围排除，不纳入本轮最终验收闭环。
