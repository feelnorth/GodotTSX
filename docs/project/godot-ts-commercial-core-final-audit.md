# Godot TS Commercial Core 最终审计报告

本报告只记录证据状态，不使用旧完成标志。当前验收闭环不包含 iOS/macOS。

## TS new Godot class

- 证据命令：`npm run test:godot-ts-native-object-constructor`
- 结论：业务 TS 可以使用 `new Node3D()`、`new RigidBody3D()` 等 generated API 形态。

## Native Object Store

- 证据命令：`npm run test:godot-ts-native-object-lifetime`
- 结论：native object handle 生命周期、失效保护和 ownership 由门禁覆盖。

## Generated Godot API

- 证据命令：`npm run test:godot-ts-generated-api-conformance`
- generatedClasses: 7
- generatedMethods: 10
- generatedProperties: 6
- generatedSignals: 3

## Mini-game typed object model

- 证据命令：`npm run test:godot-ts-minigame-typed-object-model`
- 结论：微信和抖音共用同一 typed object model，不在平台侧编写游戏业务逻辑。

## Basketball sample through generic API

- 证据命令：`npm run test:godot-ts-basketball-generic-api`
- 结论：篮球样例业务通过 `jsbradge/godot` generated API 实现，不依赖 native gameplay service 或平台 hardcode。

## Starter authoring flow

- 证据命令：`npm run test:godot-ts-commercial-core-starter`
- 结论：新项目 starter、脚本创建模板、编辑器/Windows/Android authoring 链路已有自动门禁。

## GodotJS performance evidence

- 证据命令：`npm run test:godotjs-direct-benchmark`
- 性能声明必须来自真实同机样本。
- requiresRealSamples: true
- finalGodotJsDirectComparisonClosed: false
- finalGodotJsPerformanceClaimAllowed: false
- reason: missing-real-samples
- coreScenarios: object_create_free, method_call, property_get_set, vector3_write, signal_callback
- 没有真实 JsBradge/GodotJS 同机样本时，不作外部性能结论。

## 当前状态门禁

- statusClosed: true
- statusChecks: no-old-final-claim=true, no-outdated-basketball-runtime-doc-claim=true, no-native-gameplay-service=true, no-platform-gameplay-hardcode=true

## 人工验收边界

- 自动门禁通过后，仍需按 `docs/project/godot-ts-commercial-core-manual-acceptance.md` 人工验收编辑器、Windows、Android、微信、抖音。
- iOS/macOS 因设备条件不纳入当前最终验收闭环。

