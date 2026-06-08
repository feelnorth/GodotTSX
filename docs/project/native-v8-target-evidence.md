# V8 目标运行证据包

该证据包用于闭合 V8 原生后端的商业运行证据。它不替代 iOS/macOS 目标设备验收，也不改变小游戏平台使用宿主 JS VM 的边界。

## 证据范围

必须同时提供 Windows 和 Android 两个平台的证据：

- V8 SDK include 目录，且包含 `v8.h` 与 `libplatform.h`。
- V8 SDK lib 目录和参与链接的库名，并在证据中填写 `v8Sdk.targetArchitecture`。
- Windows 证据必须使用 `v8Sdk.targetArchitecture=x64`，且 lib 目录应指向 `win64` / `x64` 目录，不能使用 `win32` / `x86` V8 SDK。
- Android 证据必须使用 `v8Sdk.targetArchitecture=arm64-v8a`，且 lib 目录应指向 `android/arm64-v8a`、`android/arm64` 或 `android/aarch64` 目录。
- 使用 V8 参数构建出的 native runtime artifact。
- artifact SHA256。
- 目标启动日志，且日志中明确 `runtimeBackend=v8`、`runtimeKind=embedded-js`。
- TS dispatch smoke，必须证明篮球点击事件 `basketball-shoot` 进入 `BasketballController.onPointerPressed`。

## 校验命令

模板检查：

```powershell
npm run test:native-v8-target-evidence
```

真实证据检查：

```powershell
npm run validate:native-v8-target-evidence -- path\to\v8-evidence-dir
```

证据目录可以包含 `windows.json` 和 `android.json`。字段格式参考 `docs/project/native-v8-target-evidence-template.json`。

## 证据采集命令

真实目标启动后，优先用采集器生成 evidence JSON，再交给校验器闭合：

```powershell
npm run collect:native-v8-target-evidence -- --platform windows --artifact path\to\jsbradge_runtime.dll --startup-log path\to\v8-startup.log --v8-include-dir path\to\v8\include --v8-lib-dir path\to\v8\win64\lib --v8-libs v8.dll.lib --target-architecture x64 --build-command "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=... v8_lib_dir=... v8_libs=v8.dll.lib" --output-dir path\to\v8-evidence
npm run collect:native-v8-target-evidence -- --platform android --artifact path\to\libjsbradge_runtime.so --startup-log path\to\v8-startup.log --v8-include-dir path\to\v8\include --v8-lib-dir path\to\v8\android\arm64-v8a --v8-libs v8_monolith --target-architecture arm64-v8a --build-command "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_include_dir=... v8_lib_dir=... v8_libs=v8_monolith" --output-dir path\to\v8-evidence
npm run validate:native-v8-target-evidence -- path\to\v8-evidence
```

启动日志必须包含两类商业证据行：

- `[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js ...`
- `[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed`

采集器会自动计算 artifact SHA256，并从日志中提取 runtime backend 和 TS dispatch smoke；它不替代目标设备运行，也不会把模板、QuickJS 日志或 headless 静态检查当作 V8 闭合证据。

## 不可作为闭合证据

- 只有 `V8Runtime` 源码或 selector 接入。
- 只有 V8 SDK 文件但没有目标 artifact。
- 只有构建产物但启动日志仍显示 `quickjs-ng`。
- 只有 headless 静态检查，没有目标启动和 TS dispatch smoke。
- 模板文件或示例 JSON。
