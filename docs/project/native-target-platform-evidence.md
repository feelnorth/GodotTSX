# 原生目标平台证据包

本文档定义 iOS/macOS 最终商业闭合所需的真实目标机证据。模板和静态导出只能说明流程存在，不能替代目标设备或目标机器启动验收。

## 适用范围

- iOS：必须使用真实 iOS 设备，不接受 `simulator-only`。
- macOS：必须在目标 macOS 机器或 macOS runner 上启动应用，不接受 `headless` 或 `static-only`。
- 两个平台都必须使用内嵌 `quickjs-ng`，`runtimeKind` 必须为 `embedded-js`。
- 两个平台都必须证明 `dispatcherBackend=native-typed-binding`，目标平台启动日志和证据 JSON 不能回退到 `gd-reference`。
- iOS 证据必须声明 `targetArchitecture=arm64`，导出产物必须是 `.ipa`，证据 JSON 必须包含 `packagedExecutable.path`、`packagedExecutable.sha256`、`packagedExecutable.sizeBytes` 和 `packagedExecutable.architectures`。
- macOS 证据必须声明 `targetArchitecture=universal`，导出产物必须是 `.zip`，证据 JSON 必须包含 `packagedExecutable.path`、`packagedExecutable.sha256`、`packagedExecutable.sizeBytes` 和 `packagedExecutable.architectures`。
- macOS 证据必须显式提供 `--launch-command` 或 `JSBRADGE_MACOS_TARGET_RUNNER`，并绑定到该默认原生 runtime `.zip` 解包后的实际可执行程序或等价目标 runner；不能依赖默认 `macos-inspect` 路径冒充目标机启动证据。

## 采集步骤

1. 在目标平台执行对应导出门禁。
   - iOS：`npm run test:godot-ios-embedded-export`
   - macOS：`npm run test:godot-macos-embedded-export`
2. 确认导出产物类型和目标架构：iOS 使用 `JsBradge.ipa` 与 `targetArchitecture=arm64`，macOS 使用 `JsBradge.zip` 与 `targetArchitecture=universal`。
3. 计算导出产物 SHA256，并记录到 `artifact.sha256`。
4. 在目标设备或目标机器启动导出产物。
5. 保留启动日志，日志摘要必须包含 `quickjs-ng`、`embedded-js` 和 `dispatcherBackend=native-typed-binding`。
6. 执行 TS dispatch smoke，必须确认篮球点击事件 `basketball-shoot` 进入 `BasketballController.onPointerPressed`。
7. 执行 typed binding smoke，必须确认 `BasketballController` 经由 `native-typed-binding` 访问 Godot 对象句柄，且 `objectStore=ok`、`result=ok`。
8. 按 `docs/project/native-target-platform-evidence-template.json` 创建 iOS/macOS 证据 JSON。
9. 执行 `npm run validate:native-target-platform-evidence -- <evidence-file-or-dir>`。

## 证据采集命令

真实目标启动后，优先使用采集器生成 evidence JSON，再交给校验器闭合：

```powershell
npm run collect:native-target-platform-evidence -- --platform ios --artifact path\to\JsBradge.ipa --startup-log path\to\ios-startup.log --device-kind physical-device --device-model "iPhone model" --os-version "iOS version" --runner "macOS runner identity" --target-architecture arm64 --output-dir path\to\native-target-evidence
npm run collect:native-target-platform-evidence -- --platform macos --artifact path\to\JsBradge.zip --startup-log path\to\macos-startup.log --device-kind target-machine --device-model "Mac model" --os-version "macOS version" --runner "macOS runner identity" --target-architecture universal --output-dir path\to\native-target-evidence
npm run validate:native-target-platform-evidence -- path\to\native-target-evidence
```

启动日志必须包含两类商业证据行：

- `[jsbradge-startup-summary] runtimeBackend=quickjs-ng runtimeKind=embedded-js dispatcherBackend=native-typed-binding ...`
- `[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed`
- `[jsbradge-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok`

采集器会自动计算 artifact SHA256，提取包内 `.app` 可执行文件的 `packagedExecutable` 指纹，并提取 runtime backend、TS dispatch smoke 和 typed binding smoke。它不替代真实 iOS 设备或 macOS 目标机运行；`simulator-only`、`headless`、`static-only` 仍不能作为最终商业闭合证据。
不传 `--target-architecture` 时，采集器会按平台默认写入 iOS `arm64`、macOS `universal`；校验器仍会拒绝错误或空的 `targetArchitecture`。

## 不接受的证据

- 只提交模板。
- iOS 只跑模拟器。
- 只跑 headless、静态扫描或导出检查。
- iOS 产物不是 `.ipa`，或 `targetArchitecture` 不是 `arm64`。
- macOS 产物不是 `.zip`，或 `targetArchitecture` 为空/不等于 `universal`。
- 缺少 artifact SHA256 或 `packagedExecutable` 指纹。
- 缺少启动日志摘要。
- runtime backend 不是 `quickjs-ng`。
- runtime kind 不是 `embedded-js`。
- dispatcher backend 不是 `native-typed-binding`。
- 没有 TS dispatch smoke，或 smoke 没有证明 `basketball-shoot -> BasketballController.onPointerPressed`。
- 没有 typed binding smoke，或 smoke 没有证明 `BasketballController` 经由 `native-typed-binding` 访问 Godot 对象句柄。

## 当前边界

当前仓库已提供证据包格式、模板检查和自动验证器。没有真实 iOS/macOS 证据包时，验证器会生成未闭合报告，不会把最终商业级全平台闭合误判为完成。
