# Apple 目标离线证据导入

适用场景：iOS 或 macOS 目标机可以运行 JsBradge 包，但当前开发机无法直接执行目标设备采集脚本。

离线导入只负责把真实目标运行证据接入最终商业门禁，不会替代设备运行验收。导入前必须先在目标设备或目标机器上启动对应包，并保存启动日志。

## 必需材料

- 当前提交生成的 iOS `ipa` 或 macOS `zip` 产物。
- 对应平台启动日志。
- 日志内必须包含 `[jsbradge-startup-summary]`。
- 日志内必须包含 TS dispatch smoke。
- 日志内必须包含 typed binding smoke。

## JavaScriptCore 证据

JSC 路线用于 Apple 平台系统运行时。启动日志必须包含：

```text
runtimeBackend=javascriptcore
runtimeKind=embedded-js
dispatcherBackend=native-typed-binding
```

iOS 导入命令：

```powershell
npm.cmd run import:native-jsc-apple-target-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-jsc-startup.log> --target-architecture arm64
npm.cmd run validate:native-jsc-target-evidence-closed
```

macOS 导入命令：

```powershell
npm.cmd run import:native-jsc-apple-target-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-jsc-startup.log> --target-architecture universal
npm.cmd run validate:native-jsc-target-evidence-closed
```

## QuickJS-ng 证据

QuickJS-ng 路线用于 Apple 平台内嵌 JS 运行时。启动日志必须包含：

```text
runtimeBackend=quickjs-ng
runtimeKind=embedded-js
dispatcherBackend=native-typed-binding
```

iOS 导入命令：

```powershell
npm.cmd run import:native-target-apple-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-quickjs-startup.log> --target-architecture arm64
npm.cmd run validate:native-target-platform-evidence-closed
```

macOS 导入命令：

```powershell
npm.cmd run import:native-target-apple-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-quickjs-startup.log> --target-architecture universal
npm.cmd run validate:native-target-platform-evidence-closed
```

## 拒绝条件

- `--platform` 不是 `ios` 或 `macos`。
- `--artifact` 指向的文件不存在。
- `--startup-log` 指向的文件不存在。
- JSC 导入日志缺少 `runtimeBackend=javascriptcore`。
- QuickJS-ng 导入日志缺少 `runtimeBackend=quickjs-ng`。
- 日志缺少 TS dispatch smoke。
- 日志缺少 typed binding smoke。

最终发布前仍必须运行：

```powershell
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```
