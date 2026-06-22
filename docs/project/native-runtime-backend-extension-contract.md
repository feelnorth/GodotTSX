# 原生 JS Runtime 后端扩展契约

本文定义 Godot 编辑器、Windows、Android、iOS、macOS 原生 JS Runtime 后端的商业接入规则。小游戏平台不内嵌 JS 引擎：微信使用 `wechat-jsvm`，抖音使用 `douyin-jsvm`。

## 核心规则

- 不允许静默 fallback：请求某个原生后端时，必须选择该后端或返回结构化错误，不能自动切回 QuickJS-ng。
- `selectionPolicy` 固定为 `no-fallback`，`fallbackAllowed=false`，`fallbackApplied=false`。
- `commercialSelectable=true` 表示该后端在当前仓库、依赖 SDK、目标构建、目标运行证据和设备验收边界内均可作为商业选择。
- `targetEvidenceGate` 表示该后端是否需要独立目标运行证据门禁；V8 使用 `test:native-v8-target-evidence`，JavaScriptCore 使用 `test:native-jsc-target-evidence`，iOS/macOS QuickJS-ng 使用 `test:native-target-platform-evidence`。
- `targetEvidenceStatus` 必须为 `closed` 后才能把需要目标运行证据的后端标记为 `commercialSelectable=true`；`pending-target-evidence` 不能被依赖扫描或 adapter class 存在所替代。
- C++ `JsBradgeRuntime::select_runtime_backend()` 与 JS manifest 必须使用同一目标证据口径：runtime snapshot、debug snapshot 和 stability report 都要输出 `targetEvidenceRequired`、`targetEvidenceClosed`、`targetEvidenceGate`、`targetEvidenceStatus`，并且 `commercialSelectable` 必须同时满足后端自身可选、目标证据闭合和无选择错误。
- 只有适配类或 selector 接入时必须保持 `commercialSelectable=false`。
- 小游戏包不得混入 QuickJS/V8/JSC/native runtime artifact。

## 后端矩阵

| 平台 | 后端 | commercialSelectable | targetEvidenceGate | targetEvidenceStatus | artifactKind | buildGate | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Editor | QuickJS-ng | true | - | not-required | `gdextension-dynamic-library` | `test:godot-editor-commercial-runtime` | 当前默认原生商业后端 |
| Windows | QuickJS-ng | true | - | not-required | `gdextension-dynamic-library` | `test:godot-windows-embedded-export` | 已有当前平台验收 |
| Android | QuickJS-ng | true | - | not-required | `gdextension-shared-object` | `test:godot-android-embedded-export` | 已有真机验收 |
| Windows | V8 | 由目标证据决定 | `test:native-v8-target-evidence` | closed 或 pending-target-evidence | `gdextension-dynamic-library` | `test:native-v8-runtime` | 适配类和 selector 已接入，仍需对应目标运行证据闭合 |
| Android | V8 | 由目标证据决定 | `test:native-v8-target-evidence` | closed 或 pending-target-evidence | `gdextension-shared-object` | `test:native-v8-runtime` | 适配类和 selector 已接入，仍需对应目标运行证据闭合 |
| iOS | QuickJS-ng | 由目标证据决定 | `test:native-target-platform-evidence` | closed 或 pending-target-evidence | `gdextension-static-or-framework-library` | `test:godot-ios-embedded-export` | 仍需 iOS 目标设备证据 |
| macOS | QuickJS-ng | 由目标证据决定 | `test:native-target-platform-evidence` | closed 或 pending-target-evidence | `gdextension-dynamic-library` | `test:godot-macos-embedded-export` | 仍需 macOS runner 证据 |
| iOS | JavaScriptCore | 由目标证据决定 | `test:native-jsc-target-evidence` | closed 或 pending-target-evidence | `system-framework` | `test:native-javascriptcore-runtime` | 适配类和 Apple framework 构建接入已存在，仍需目标设备证据 |
| macOS | JavaScriptCore | 由目标证据决定 | `test:native-jsc-target-evidence` | closed 或 pending-target-evidence | `system-framework` | `test:native-javascriptcore-runtime` | 适配类和 Apple framework 构建接入已存在，仍需 macOS runner 证据 |
| Editor | Node.js | false | - | not-required | `external-dev-process` | `test:node-dev-backend-contract` | 仅开发诊断边界，不作为内嵌商业后端 |

Node.js 开发后端只允许通过 `dist/js-core/editor-dev.js` 或源码侧 `js-core/editor-dev.ts` 显式导入。正式业务 SDK 主入口 `dist/js-core/index.js` 不导出 `NodeDevBackend` / `createNodeDevBackend`，避免商业项目误把外部 Node 进程当成编辑器、Windows 或 Android 的内嵌运行时。

## ABI 边界

每个原生后端必须实现 `NativeJsRuntimeBackend`，并提供 `get_backend_descriptor()`。描述符至少包含：

- `engine`
- `implemented`
- `active`
- `selectionStatus`
- `selectionPolicy`
- `commercialSelectable`
- `artifactKind`
- `buildGate`
- `targetEvidenceRequired`
- `targetEvidenceClosed`
- `targetEvidenceGate`
- `targetEvidenceStatus`
- `fallbackAllowed`
- `fallbackApplied`
- `embeddedJsEngineIncluded`
- `runtimeContract`

`JsBradgeRuntime::select_runtime_backend()` 可以补充平台字段，例如 `platform`、`runtimePlatform`、`availableEngines`、`artifactKind`、`buildGate` 和目标证据字段，但不能替代后端自身的描述符。需要目标证据的后端即使已实现 adapter class，也必须在目标证据未闭合时保持 `commercialSelectable=false`。

当前仓库内的真实后端适配类为 `QuickJsRuntime`、`V8Runtime` 和 `JavaScriptCoreRuntime`。未嵌入的开发诊断后端使用 `UnsupportedNativeRuntimeBackend` 表达结构化错误，不作为商业可选运行时。

## 源码结构

原生运行时代码按 Puerts-like 结构分层：

- `native/jsbradge_runtime/include/jsbradge/`：公共 `NativeJsRuntimeBackend` contract。
- `native/jsbradge_runtime/core/`：`JsBradgeRuntime`、后端选择、运行时聚合和 unsupported backend。
- `native/jsbradge_runtime/godot/`：Godot GDExtension 注册、脚本语言、脚本实例和资源加载保存。
- `native/jsbradge_runtime/backends/quickjs/`：QuickJS-ng 后端。
- `native/jsbradge_runtime/backends/v8/`：V8/wee8 后端。
- `native/jsbradge_runtime/backends/javascriptcore/`：JavaScriptCore 后端。
- `native/jsbradge_runtime/build/scons/`：显式源文件清单、V8 SDK 解析和输出路径规则。
- `native/jsbradge_runtime/third_party/quickjs-ng/`：随仓库提交的 QuickJS-ng 第三方源码。

`native/jsbradge_runtime/SConstruct` 保留为兼容入口，但不得重新使用 `Glob("src/*.cpp")` 聚合源码；新增后端必须通过 `build/scons/runtime_sources.py` 接入构建清单。

## V8 SDK 构建参数

`native/jsbradge_runtime/SConstruct` 支持三种 V8 SDK 配置方式。

普通 V8 SDK 显式路径：

```powershell
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=C:\v8\include v8_lib_dir=C:\v8\win64\lib v8_libs=v8.dll.lib
python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_include_dir=/v8/include v8_lib_dir=/v8/android/arm64-v8a v8_libs=v8_monolith
```

普通 V8 SDK 环境变量：

- `JSBRADGE_V8_INCLUDE_DIR`
- `JSBRADGE_V8_LIB_DIR`
- `JSBRADGE_V8_WINDOWS_LIB_DIR`
- `JSBRADGE_V8_ANDROID_LIB_DIR`
- `JSBRADGE_V8_LIBS`

Puerts `backend-v8` 临时第三方包根目录：

```powershell
$env:JSBRADGE_V8_BACKEND_ROOT="D:\third_party\puerts-backend-v8\v8_13.6.233.17"
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=$env:JSBRADGE_V8_BACKEND_ROOT
python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_backend_root=$env:JSBRADGE_V8_BACKEND_ROOT
```

Puerts 模式会自动推导：

- include：`<root>/Inc`
- Windows lib：`<root>/Lib/Win64`，链接库名 `wee8`
- Android lib：`<root>/Lib/Android/arm64-v8a`，链接库名 `wee8`
- 编译宏：`V8_94_OR_NEWER`、`V8_118_OR_NEWER`、`V8_129_OR_NEWER`、`V8_136_OR_NEWER`

只有显式提供 V8 include 路径，并提供 lib 路径或 lib 列表时，构建才会定义 `JSBRADGE_WITH_V8`。默认构建不启用 V8，不会静默 fallback，也不会把缺失 SDK 伪装成商业可选后端。

## 仍需闭合

- V8：需要真实 V8 SDK 依赖、目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 和调试一致性证据。
- JavaScriptCore：需要 iOS/macOS runner 或目标设备完成构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 和人工验收。
- iOS/macOS：没有目标设备或 runner 证据前，不得声明完整最终商业级全平台闭合。
