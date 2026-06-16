# V8 目标运行证据包

该证据包用于闭合 V8 原生后端的商业运行证据。它不替代 iOS/macOS 目标设备验收，也不改变小游戏平台使用宿主 JS VM 的边界。

## 证据范围

必须同时提供 Windows 和 Android 两个平台的证据：

- V8 SDK include 目录，且包含 `v8.h`、`v8-inspector.h`，以及 `libplatform.h` 或 `libplatform/libplatform.h`。
- V8 SDK lib 目录和参与链接的库名，并在证据中填写 `v8Sdk.targetArchitecture`。
- Windows 证据必须使用 `v8Sdk.targetArchitecture=x64`，且 lib 目录应指向 `win64` / `x64` 目录，不能使用 `win32` / `x86` V8 SDK。
- Android 证据必须使用 `v8Sdk.targetArchitecture=arm64-v8a`，且 lib 目录应指向 `android/arm64-v8a`、`android/arm64` 或 `android/aarch64` 目录。
- Android V8 目标运行证据必须来自具备 `arm64-v8a` runtime ABI 的设备或目标环境；真机可以是 `ro.product.cpu.abi=arm64-v8a`，MuMu 等模拟器可以是 `ro.product.cpu.abi=x86_64` 且 `ro.dalvik.vm.native.bridge=libnb.so`，但 `ro.product.cpu.abilist` 必须包含 `arm64-v8a`，并且必须采集到 APK 真实运行、`runtimeBackend=v8`、`dispatcherBackend=native-cpp`、TS dispatch smoke 和 PAPI dispatch smoke。
- Android 证据 JSON 必须写入 `targetDevice.serial`、`targetDevice.primaryAbi`、`targetDevice.abiList` 和 `targetDevice.nativeBridge`；其中 `primaryAbi` 必须为 `arm64-v8a`，`nativeBridge` 必须为空。
- Android 目标 APK 必须包含 `lib/arm64-v8a/libjsbradge_runtime.so`；证据 JSON 必须写入 `apkRuntimeEntry.apkPath`、`apkRuntimeEntry.apkSha256`、`apkRuntimeEntry.apkBytes`、`apkRuntimeEntry.path`、`apkRuntimeEntry.sha256`、`apkRuntimeEntry.artifactSha256` 和 `apkRuntimeEntry.matchesRuntimeArtifact`，验证器会重新读取 APK 并比对 APK 本体 hash、entry hash 与 artifact hash；只存在项目目录里的 `.so` 不能作为 Android 目标运行证据。
- 使用 V8 参数构建出的 native runtime artifact。
- artifact SHA256。
- 目标启动日志，且日志中明确 `runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-cpp`。
- TS dispatch smoke，必须证明篮球点击事件 `basketball-shoot` 进入 `BasketballController.onPointerPressed`。
- PAPI dispatch smoke，必须证明 `papi.node.get` 经由 `dispatcherBackend=native-cpp` 访问 `BasketballController`，且 `result=ok`。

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

## 普通 V8 SDK 采集

真实目标启动后，优先用采集器生成 evidence JSON，再交给校验器闭合：

```powershell
npm run collect:native-v8-target-evidence -- --platform windows --artifact path\to\jsbradge_runtime.dll --startup-log path\to\v8-startup.log --v8-include-dir path\to\v8\include --v8-lib-dir path\to\v8\win64\lib --v8-libs v8.dll.lib --target-architecture x64 --build-command "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_include_dir=... v8_lib_dir=... v8_libs=v8.dll.lib" --output-dir path\to\v8-evidence
npm run collect:native-v8-target-evidence -- --platform android --artifact path\to\libjsbradge_runtime.so --apk path\to\JsBradge.apk --startup-log path\to\v8-startup.log --v8-include-dir path\to\v8\include --v8-lib-dir path\to\v8\android\arm64-v8a --v8-libs v8_monolith --target-architecture arm64-v8a --build-command "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_include_dir=... v8_lib_dir=... v8_libs=v8_monolith" --output-dir path\to\v8-evidence
npm run validate:native-v8-target-evidence -- path\to\v8-evidence
```

## Puerts backend-v8 临时接入

在 JsBradge 自己编译并托管 V8 SDK 之前，可以使用 Puerts `backend-v8` release 包作为真实 V8 后端测试源。该包必须按临时第三方依赖处理，证据中必须保留 `provider=puerts-backend-v8`、`sourceUrl`、`version`、`packageName` 和 `temporaryThirdPartyBackend=true`，不得声明为 JsBradge 自有 SDK。

Puerts 当前参考包：

```text
https://github.com/puerts/backend-v8/releases/download/V8_13.6.233.17__260113/v8_bin_13.6.233.17.tar.gz
```

解压后的包根目录形如 `v8_13.6.233.17`，JsBradge 支持直接传入该根目录：

```powershell
$env:JSBRADGE_V8_BACKEND_ROOT="D:\third_party\puerts-backend-v8\v8_13.6.233.17"
python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=$env:JSBRADGE_V8_BACKEND_ROOT
python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_backend_root=$env:JSBRADGE_V8_BACKEND_ROOT
```

采集 evidence 时也可以直接使用包根目录：

```powershell
npm run collect:native-v8-target-evidence -- --platform windows --artifact path\to\jsbradge_runtime.dll --startup-log path\to\v8-startup.log --v8-backend-root D:\third_party\puerts-backend-v8\v8_13.6.233.17 --target-architecture x64 --build-command "python -m SCons -C native/jsbradge_runtime platform=windows target=template_release runtime_variant=v8 v8_backend_root=D:\third_party\puerts-backend-v8\v8_13.6.233.17" --output-dir path\to\v8-evidence
npm run collect:native-v8-target-evidence -- --platform android --artifact path\to\libjsbradge_runtime.so --apk path\to\JsBradge.apk --startup-log path\to\v8-startup.log --v8-backend-root D:\third_party\puerts-backend-v8\v8_13.6.233.17 --target-architecture arm64-v8a --build-command "python -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release runtime_variant=v8 v8_backend_root=D:\third_party\puerts-backend-v8\v8_13.6.233.17" --output-dir path\to\v8-evidence
```

该模式会自动推导：

- include：`Inc`
- Windows x64 lib：`Lib/Win64/wee8.lib`
- Android arm64-v8a lib：`Lib/Android/arm64-v8a/libwee8.a`
- 链接库名：`wee8`

如果 `wee8.lib` 或 `libwee8.a` 没有携带 Puerts provider 来源字段，校验器会拒绝该证据。这样可以保证临时复用 Puerts 后端时仍然保留真实依赖边界，后续切换为 JsBradge 自己托管的 V8 SDK 时也能明确对比差异。

## 启动日志要求

启动日志必须包含三类商业证据行：

- `[jsbradge-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-cpp ...`
- `[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed`
- `[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok`

采集器会自动计算 artifact SHA256，并从日志中提取 runtime backend、TS dispatch smoke 和 PAPI dispatch smoke；它不替代目标设备运行，也不会把模板、QuickJS 日志或 headless 静态检查当作 V8 闭合证据。

## 不可作为闭合证据

- 只有 `V8Runtime` 源码或 selector 接入。
- 只有 V8 SDK 文件但没有目标 artifact。
- 只有构建产物但启动日志仍显示 `quickjs-ng`。
- 只有 headless 静态检查，没有目标启动、TS dispatch smoke 和 PAPI dispatch smoke。
- 模板文件或示例 JSON。
