# 原生 JS Runtime 后端扩展契约

本文定义编辑器、Windows、Android、iOS、macOS 原生 JS Runtime 后端的商业接入规则。小游戏平台不使用内嵌 JS 引擎，微信走 `wechat-jsvm`，抖音走 `douyin-jsvm`。

## 核心规则

- 不允许静默 fallback：请求的后端没有实现时，必须抛出 `native_engine_not_implemented`，并携带平台、引擎、可用引擎、构建门禁和 `selectionPolicy: no-fallback`。
- `commercialSelectable` 只能在真实实现、可构建、可运行门禁存在时为 `true`。
- `buildGate` 必须指向能证明该后端可构建或可导出的自动门禁。
- `artifactKind` 必须说明该后端在目标平台上的产物类型，避免把文档设计误认为实际二进制能力。

## 原生后端接口边界

原生 GDExtension 层必须通过 `NativeJsRuntimeBackend` 访问 JS 引擎能力，不能让 `JsBradgeRuntime` 继续把 QuickJS-ng 作为不可替换的硬编码实现。当前 `QuickJsRuntime` 是 `NativeJsRuntimeBackend` 的第一个商业实现，覆盖初始化、evaluate、call、JSON bridge、console、source map、debug hook、GC、内存统计和 dispose。

后续 V8 或 JavaScriptCore 接入时，必须新增真实后端类并实现同一接口，再由 backend selector 选择对应实例。只新增文档、方法表或 selector 配置不算后端实装；未接入真实二进制和运行门禁前仍必须保持 `commercialSelectable=false` 与 `selectionPolicy: no-fallback`。

### 后端自描述 ABI

每个 `NativeJsRuntimeBackend` 实现都必须提供 `get_backend_descriptor()`。该方法是原生后端与 `JsBradgeRuntime`、编辑器调试面板、导出验收报告之间的统一能力契约，不能只在外层 selector 中硬编码能力字段。

`get_backend_descriptor()` 至少必须返回以下字段：

- `engine`：后端引擎名，例如 `quickjs-ng`、`v8`、`javascriptcore` 或 `nodejs`。
- `implemented`：是否已有真实可运行实现。
- `active`：当前后端是否可作为运行实例使用。
- `selectionStatus`：选择结果，例如 `selected`、`native_engine_not_implemented` 或 `node_dev_backend_not_embedded`。
- `selectionPolicy`：固定为 `no-fallback`，未实现后端不得静默退回 QuickJS-ng。
- `commercialSelectable`：只有真实实现、真实构建产物和运行门禁全部存在时才能为 `true`。
- `artifactKind`：后端产物类型，例如 `gdextension-dynamic-library`、`gdextension-shared-object`、`system-framework` 或 `external-dev-process`。
- `buildGate`：证明该后端可构建或可导出的门禁脚本。
- `fallbackAllowed` 与 `fallbackApplied`：必须为 `false`。
- `embeddedJsEngineIncluded`：当前导出产物是否包含内嵌 JS 引擎。
- `runtimeContract`：固定为 `jsbradge-jsenv-v1`。

`JsBradgeRuntime::select_runtime_backend()` 可以叠加平台上下文字段，例如 `platform`、`runtimePlatform`、`availableEngines`、平台相关 `artifactKind` 和 `buildGate`，但不能替代后端自身的 `get_backend_descriptor()`。后续新增 V8/JSC 后端时，必须先补齐该 ABI，再接入 selector 和平台构建门禁。

## 当前矩阵

| 平台 | 后端 | commercialSelectable | artifactKind | buildGate | 状态 |
| --- | --- | --- | --- | --- | --- |
| Editor | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-editor-commercial-runtime` | 已实现 |
| Windows | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-windows-embedded-export` | 已实现 |
| Android | QuickJS-ng | true | `gdextension-shared-object` | `test:godot-android-embedded-export` | 已实现 |
| iOS | QuickJS-ng | true | `gdextension-static-or-framework-library` | `test:godot-ios-embedded-export` | 静态导出链路存在，仍需目标设备验收 |
| macOS | QuickJS-ng | true | `gdextension-dynamic-library` | `test:godot-macos-embedded-export` | 静态导出链路存在，仍需目标机验收 |
| Windows | V8 | false | `gdextension-dynamic-library` | `manual:v8-backend-implementation` | 未实装 |
| Android | V8 | false | `gdextension-shared-object` | `manual:v8-backend-implementation` | 未实装 |
| iOS | JavaScriptCore | false | `system-framework` | `manual:jsc-backend-implementation` | 未实装 |
| macOS | JavaScriptCore | false | `system-framework` | `manual:jsc-backend-implementation` | 未实装 |

## 后续接入要求

V8 或 JavaScriptCore 要进入商业可选后端，必须同时完成：

1. 原生适配层：统一实现 `jsbradge-jsenv-v1` 的 evaluate、call、JSON bridge、异常归一化、console/source map、内存统计和生命周期清理。
2. 构建链路：在目标平台生成真实二进制产物，并纳入 export preset 或平台工程。
3. 运行门禁：新增后端专属自动测试，例如未来的 `test:native-v8-runtime`，并纳入商业总门禁；在真实脚本存在前必须保持 `manual:*`，不能引用不存在的 npm script。
4. 选择策略：请求未实现后端时继续保持 no-fallback；只有真实后端通过门禁后，`commercialSelectable` 才能改为 `true`。
5. 平台验收：iOS/macOS 仍必须在目标设备或目标机完成启动、日志、TS dispatch 和 smoke 验收。
