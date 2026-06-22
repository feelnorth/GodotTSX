# JavaScriptCore 目标运行证据

该证据包用于闭合 iOS/macOS 使用内嵌 JavaScriptCore 运行 TS 游戏逻辑的商业验收边界。它不是静态导出检查，必须来自目标设备或目标机器启动日志。

## 闭合条件

- iOS 必须提供 `.ipa`，包内应用可执行文件必须包含 `arm64` Mach-O，证据 JSON 必须包含 `packagedExecutable.path`、`packagedExecutable.sha256`、`packagedExecutable.sizeBytes` 和 `packagedExecutable.architectures`。
- macOS 必须提供 `.zip`，包内应用可执行文件必须包含 `x64 + arm64` universal Mach-O，证据 JSON 必须包含 `packagedExecutable.path`、`packagedExecutable.sha256`、`packagedExecutable.sizeBytes` 和 `packagedExecutable.architectures`。
- macOS 证据必须显式提供 `--launch-command` 或 `JSBRADGE_MACOS_JSC_TARGET_RUNNER`，并绑定到该 JSC `.zip` 解包后的实际可执行程序或等价目标 runner；不能依赖默认 `macos-inspect` 路径冒充目标机启动证据。
- 启动日志必须包含 `[jsbradge-startup-summary] runtimeBackend=javascriptcore runtimeKind=embedded-js dispatcherBackend=native-typed-binding`。
- 启动日志必须包含 `[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed`。
- 启动日志必须包含 `[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok`。
- 证据 JSON 必须包含 `startupDiagnostics.dispatcherBackend=native-typed-binding`，证明 TS 进入原生 C++ Godot typed bindinger，而不是回退到 `gd-reference`。
- 证据 JSON 必须包含 `typedBindingSmoke`，证明至少一次真实 PAPI 调用经由 `native-cpp` dispatcher 到达 Godot。
- iOS 证据必须来自真机，macOS 证据必须来自目标机器。

## 采集命令

```powershell
npm run collect:native-jsc-target-evidence -- --platform ios --artifact path\to\JsBradge.ipa --startup-log path\to\ios.log --device-model "iPhone model" --os-version "iOS version" --runner "macOS runner" --output-dir evidence\native-jsc
npm run collect:native-jsc-target-evidence -- --platform macos --artifact path\to\JsBradge.zip --startup-log path\to\macos.log --device-model "Mac model" --os-version "macOS version" --runner "macOS runner" --output-dir evidence\native-jsc
npm run validate:native-jsc-target-evidence -- evidence\native-jsc
```

## 严格门禁

`npm run validate:native-jsc-target-evidence-closed` 默认读取 `JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR`。未提供完整 iOS/macOS 证据时必须失败，不能把模板检查或 headless 导出当作商业闭合。
