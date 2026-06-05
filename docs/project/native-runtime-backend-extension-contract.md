# 原生 JS Runtime 后端扩展契约

本文定义编辑器、Windows、Android、iOS、macOS 原生 JS Runtime 后端的商业接入规则。小游戏平台不使用内嵌 JS 引擎，微信走 `wechat-jsvm`，抖音走 `douyin-jsvm`。

## 核心规则

- 不允许静默 fallback：请求的后端没有实现时，必须抛出 `native_engine_not_implemented`，并携带平台、引擎、可用引擎、构建门禁和 `selectionPolicy: no-fallback`。
- `commercialSelectable` 只能在真实实现、可构建、可运行门禁存在时为 `true`。
- `buildGate` 必须指向能证明该后端可构建或可导出的自动门禁。
- `artifactKind` 必须说明该后端在目标平台上的产物类型，避免把文档设计误认为实际二进制能力。

## 当前矩阵

| 平台 | 后端 | commercialSelectable | artifactKind | buildGate | 状态 |
| --- | --- | --- | --- | --- | --- |
| Editor | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-editor-commercial-runtime` | 已实现 |
| Windows | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-windows-embedded-export` | 已实现 |
| Android | QuickJS-ng | true | `gdextension-shared-object` | `test:godot-android-embedded-export` | 已实现 |
| iOS | QuickJS-ng | true | `gdextension-static-or-framework-library` | `test:godot-ios-embedded-export` | 静态导出链路存在，仍需目标设备验收 |
| macOS | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-macos-embedded-export` | 静态导出链路存在，仍需目标机验收 |
| Windows | V8 | false | `gdextension-dynamic-library` | `test:native-v8-runtime` | 未实装 |
| Android | V8 | false | `gdextension-shared-object` | `test:native-v8-runtime` | 未实装 |
| iOS | JavaScriptCore | false | `system-framework` | `test:godot-ios-embedded-export` | 未实装 |
| macOS | JavaScriptCore | false | `system-framework` | `test:godot-macos-embedded-export` | 未实装 |

## 后续接入要求

V8 或 JavaScriptCore 要进入商业可选后端，必须同时完成：

1. 原生适配层：统一实现 `jsbradge-jsenv-v1` 的 evaluate、call、JSON bridge、异常归一化、console/source map、内存统计和生命周期清理。
2. 构建链路：在目标平台生成真实二进制产物，并纳入 export preset 或平台工程。
3. 运行门禁：新增后端专属自动测试，例如 `test:native-v8-runtime`，并纳入商业总门禁。
4. 选择策略：请求未实现后端时继续保持 no-fallback；只有真实后端通过门禁后，`commercialSelectable` 才能改为 `true`。
5. 平台验收：iOS/macOS 仍必须在目标设备或目标机完成启动、日志、TS dispatch 和 smoke 验收。
