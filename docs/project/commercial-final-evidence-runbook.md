# 最终商业外部证据执行手册

本文档用于把最终商业级闭合前的自动门禁、人工复核和外部证据采集步骤拆成可执行流程。当前结论仍以 `docs/project/final-commercial-acceptance-index.md` 为准：微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可复核；最终阻断项闭合前，不得通知最终验收。所有阻断项闭合后，再运行最终闭合门禁并进入最终验收通知。

## 总顺序

1. 在干净工作区运行当前状态门禁，确认最终报告、阻断诊断和证据交接包绑定当前提交。

```powershell
npm run test:commercial-final-current-state
```

2. 运行最终证据预检，查看哪些环境变量或目录仍缺失。

```powershell
npm run preflight:commercial-final-evidence-package
```

3. 查看最终证据下一步计划。该脚本默认只打印诊断、人工证据要求和命令；显式传入 `-RunChecks` 才会执行确定性检查。

```powershell
. .generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1
. .generated-checks/commercial-final-acceptance/final-evidence-next-actions.ps1 -RunChecks
```

4. 生成 Apple 目标证据执行器。该执行器会先导出 iOS/macOS 的 JSC 与默认 QuickJS-ng 真实构建产物，再把目标启动和证据采集串成可复跑脚本；在真实 Apple 目标证据闭合前，仍不能通知最终验收。

```powershell
npm run generate:commercial-final-apple-target-runner
```

生成文件：

- `.generated-checks/commercial-final-acceptance/apple-target-evidence-runner.json`
- `.generated-checks/commercial-final-acceptance/apple-target-evidence-runner.md`
- `.generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh`
- `.generated-checks/commercial-final-acceptance/apple-target-evidence-runner.env.example`

推荐同时生成 Apple 目标证据交接包。该交接包把当前提交绑定的 Apple runner、环境变量模板、执行手册、最终报告和证据交接包复制到一个可搬运目录，并用 manifest 记录 SHA256，便于在真实 Apple 目标环境复核输入是否来自同一提交：

```powershell
npm run generate:commercial-final-apple-evidence-transfer
```

生成目录：

- `.generated-checks/commercial-final-acceptance/apple-target-evidence-transfer/`
- `.generated-checks/commercial-final-acceptance/apple-target-evidence-transfer/apple-target-evidence-transfer-manifest.json`
- `.generated-checks/commercial-final-acceptance/apple-target-evidence-transfer/README.md`

该目录仍不能替代真实 iOS/macOS 目标证据；它只负责把执行材料、报告和 hash 清单交给 Apple 目标机器。

Apple 目标环境完整执行完成后，必须把下列证据输入目录原样带回 Windows 工作区对应路径：

- `.generated-checks/native-jsc-target-evidence/input`
- `.generated-checks/native-target-platform-evidence/input`

回填后必须在 Windows 工作区按顺序执行：

```powershell
npm run validate:native-jsc-target-evidence
npm run validate:native-target-platform-evidence
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
npm run test:commercial-final-current-state
```

只有上述复验通过，并且最终报告显示 `finalFullPlatformCommercialClosed=true` 与 `finalBlockers=[]`，才允许通知最终验收。

执行器可以从任意工作目录执行；它会根据自身路径切回仓库根目录后再运行 `git`、`npm` 和证据采集命令。执行前会预检 `git`、`npm`、`xcodebuild`、`unzip`、`strings` 和 `plutil`，缺失任一命令都不能进入最终证据采集。

`apple-target-evidence-runner.env.example` 是 Apple runner 环境变量模板。执行前按真实 iOS 设备、真实 macOS 目标机、真实启动 runner 和必要的产物路径覆盖填写当前 shell 环境；模板本身不替代真实目标启动证据。

在 Apple 目标环境可以先执行预检模式。预检模式只检查命令、工作区和环境变量，不要求构建产物已存在，不执行导出或证据采集命令：

```bash
bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh --preflight-only
```

Apple 目标环境执行前必须设置：

- `JSBRADGE_APPLE_IOS_DEVICE_MODEL`
- `JSBRADGE_APPLE_IOS_OS_VERSION`
- `JSBRADGE_APPLE_MACOS_DEVICE_MODEL`
- `JSBRADGE_APPLE_MACOS_OS_VERSION`
- `JSBRADGE_APPLE_RUNNER`
- `JSBRADGE_IOS_JSC_TARGET_RUNNER`
- `JSBRADGE_MACOS_JSC_TARGET_RUNNER`
- `JSBRADGE_IOS_TARGET_RUNNER`
- `JSBRADGE_MACOS_TARGET_RUNNER`

执行器默认使用下列真实构建产物路径；如果 Apple runner 有独立产物目录，可以用环境变量覆盖：

- `JSBRADGE_IOS_JSC_ARTIFACT`：默认 `godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa`
- `JSBRADGE_MACOS_JSC_ARTIFACT`：默认 `godot-js-bridge-demo/build/macos-jsc/JsBradge.zip`
- `JSBRADGE_IOS_ARTIFACT`：默认 `godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa`
- `JSBRADGE_MACOS_ARTIFACT`：默认 `godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip`

完整执行模式会先导出四组 Apple 目标产物，再检查上述 `JSBRADGE_*_ARTIFACT` 指向的文件是否真实存在，避免旧产物或缺失产物提前混入证据链。

macOS 产物必须始终显式绑定对应启动 runner，避免采集到的 zip 产物与默认 `macos-inspect` 启动路径不一致，也避免把默认本地检查路径误判为真实目标机启动证据：

- 必须设置 `JSBRADGE_MACOS_JSC_TARGET_RUNNER`，并指向该 JSC zip 产物解包后的实际可执行程序或等价目标 runner。
- 必须设置 `JSBRADGE_MACOS_TARGET_RUNNER`，并指向该默认原生 runtime zip 产物解包后的实际可执行程序或等价目标 runner。
- 这只保证证据一致性，不替代真实 macOS 目标机启动、日志诊断、TS dispatch smoke 和 typed binding smoke。

在 Apple 目标环境执行：

```bash
bash .generated-checks/commercial-final-acceptance/apple-target-evidence-runner.sh
```

5. 生成 Android V8 目标证据执行器。该执行器会在 Windows 环境中串联 Windows V8 复验、Android V8 目标设备或模拟器采集、V8 聚合证据验证和最终证据包门禁；当前 Android V8 闭合目标必须走 x86_64 目标 ABI 同构，设备 primary ABI、APK runtime entry、runtime artifact、V8 SDK targetArchitecture 和 evidence targetArchitecture 必须一致。

```powershell
npm run generate:commercial-final-android-v8-target-runner
```

生成文件：

- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.json`
- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.md`
- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1`
- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1`

推荐同时生成 Android V8 目标证据交接包。该交接包把当前提交绑定的 Android V8 runner、环境变量模板、执行手册、最终报告和证据交接包复制到一个可搬运目录，并用 manifest 记录 SHA256，便于在 Android V8 目标环境复核输入是否来自同一提交：

```powershell
npm run generate:commercial-final-android-v8-evidence-transfer
```

生成目录：

- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-transfer/`
- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-transfer/android-v8-target-evidence-transfer-manifest.json`
- `.generated-checks/commercial-final-acceptance/android-v8-target-evidence-transfer/README.md`

Android V8 目标环境完整执行完成后，必须把下列证据输入目录原样带回 Windows 工作区对应路径：

- `.generated-checks/native-v8-target-evidence/input`

回填后必须在 Windows 工作区按顺序执行：

```powershell
npm run validate:native-v8-target-evidence
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
npm run test:commercial-final-current-state
```

只有上述复验通过，并且最终报告显示 `finalFullPlatformCommercialClosed=true` 与 `finalBlockers=[]`，才允许通知最终验收。

`android-v8-target-evidence-runner.env.example.ps1` 是 Android V8 runner 环境变量模板。执行前必须设置 `JSBRADGE_ANDROID_V8_SERIAL` 指向真实 Android 目标设备；可选设置 `ADB_BIN`、`JSBRADGE_ANDROID_V8_PACKAGE`、`JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR`、`JSBRADGE_ANDROID_V8_LOGCAT_ATTEMPTS`、`JSBRADGE_ANDROID_V8_LOGCAT_DELAY_MS` 和 `JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS`。`JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS` 使用逗号分隔多个模拟器 ADB endpoint，例如 `127.0.0.1:16384,127.0.0.1:7555`；runner 会把每个 endpoint 转成 `--adb-connect-endpoint` 传给采集器，只用于在 `adb devices` 暂时无授权设备时尝试连接模拟器，不替代 `primaryAbi=x86_64`、APK 真实启动、TS dispatch smoke 和 typed binding smoke 证据。

在 Android V8 目标环境可以先执行预检模式。预检模式会检查 `git`、`npm`、`adb`、干净工作区、当前提交绑定，并确认 `ro.product.cpu.abi=x86_64`；不执行证据采集命令。如果设置了 `JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS`，预检会先尝试 `adb connect`，再读取 `getprop`。

```powershell
. .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.env.example.ps1
powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1 -PreflightOnly
```

完整执行模式会依次运行：

```powershell
powershell -ExecutionPolicy Bypass -File .generated-checks/commercial-final-acceptance/android-v8-target-evidence-runner.ps1
```

Android V8 目标证据必须来自 `ro.product.cpu.abi=x86_64` 的目标环境，并且 APK 内必须包含 `lib/x86_64/libjsbradge_runtime.so`。证据中必须满足 `targetArchitecture=x86_64`、`runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke；typed binding smoke 必须包含 `typedBindingSmoke.dispatcherContract=native-typed-binding`、`typedBindingSmoke.objectStore=ok` 和 `typedBindingSmoke.result=ok`。本轮 Android V8 证据不允许通过 native bridge 或其他 ABI 代替 x86_64 runtime 证据。

6. 按下文依次补齐证据组，再运行严格闭合命令。

7. 所有证据组闭合后，运行最终证据包和最终声明门禁。

```powershell
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
```

## 当前基线复核

证据组：`current-baseline-manual-recheck`

目的：复核当前已经可人工复查的平台，不把它扩大解释为完整最终商业级。

```powershell
npm run test:commercial-final-acceptance-report
npm run test:commercial-final-current-state
```

人工复核范围：

- 微信：打开 `godot-js-bridge-demo/build/wechatgame`，确认篮球场景画面、点击投篮、启动日志和 `runtimeBackend.engine=wechat-jsvm`。
- 抖音：打开 `godot-js-bridge-demo/build/douyingame`，确认篮球场景画面、触摸投篮、启动日志和 `runtimeBackend.engine=douyin-jsvm`。
- Windows：运行 `godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe`，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。
- Android：安装 `godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk`，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。

## V8/JSC 依赖证据

证据组：`native-runtime-backend-dependencies`

目的：证明本项目能扫描到真实可构建的 V8/JSC SDK。V8/JSC 已有真实适配实现，但缺少依赖和目标运行证据前不能声明为商业可选后端。

需要设置：

- `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS`：使用系统路径分隔符分隔的 V8/JSC SDK 根目录列表。
- `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR`：可选，重定向依赖扫描报告输出目录。

V8 SDK 必须包含：

- `v8.h`
- `libplatform.h`
- Windows x64 COFF/PE 可链接库，证据中应满足 `targetArchitecture=x64`。
- Android x86_64 ar/ELF 可链接库，证据中应满足 `targetArchitecture=x86_64`。

JavaScriptCore SDK 必须包含：

- `JavaScriptCore.framework`
- `JavaScriptCore.h`
- `JSContextRef.h`
- x64 + arm64 Mach-O framework binary。

执行：

```powershell
npm run generate:native-runtime-backend-dependencies
npm run validate:native-runtime-backend-dependencies-closed
```

## V8 目标运行证据

证据组：`native-v8-target-evidence`

目的：证明 Windows/Android 目标平台实际以 `runtimeBackend=v8` 启动，并且 TypeScript 业务链路真实进入 `basketball-shoot` 和 `BasketballController.onPointerPressed`。

通用输入：

- `JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR`：V8 目标证据输入目录。
- `JSBRADGE_V8_INCLUDE_DIR`：V8 include 目录。
- `JSBRADGE_V8_LIBS`：V8 链接库名称列表。

Windows 输入：

- `JSBRADGE_V8_WINDOWS_LIB_DIR`：Windows x64 V8 库目录。
- 可选参数：`--project`、`--output-dir`、`--launch-command`、`--launch-arg`、`--timeout-ms`。

Windows 采集：

```powershell
npm run collect:native-v8-windows-target-evidence
npm run validate:native-v8-target-evidence-closed
```

Android 输入：

- `JSBRADGE_V8_ANDROID_LIB_DIR`：Android x86_64 V8 库目录。
- `ADB_BIN`：可选，指定 adb 路径。
- `JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS`：可选，逗号分隔多个模拟器 ADB endpoint；也可以直接传 `--adb-connect-endpoint`，该参数可重复。
- 可选参数：`--project`、`--output-dir`、`--adb`、`--adb-arg`、`--adb-connect-endpoint`、`--serial`、`--package`、`--logcat-attempts`、`--logcat-delay-ms`。

Android V8 目标证据必须来自 `ro.product.cpu.abi=x86_64` 的目标环境。APK 内必须存在 `lib/x86_64/libjsbradge_runtime.so`，runtime artifact、V8 SDK 库目录和 evidence JSON 都必须声明 `targetArchitecture=x86_64`。无论真机还是模拟器，都必须采集到 APK 真实运行、`runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke；typed binding smoke 必须证明 `BasketballController` 通过 `native-typed-binding` 合同进入原生对象存储并返回 `result=ok`。native bridge、其他 ABI 或手写日志不能作为 Android V8 商业目标证据。

Android 采集：

```powershell
npm run collect:native-v8-android-device-evidence
npm run validate:native-v8-target-evidence-closed
```

完整 V8 证据组验证：

```powershell
npm run collect:native-v8-target-evidence
npm run validate:native-v8-target-evidence
npm run validate:native-v8-target-evidence-closed
```

## JavaScriptCore 目标运行证据

证据组：`native-jsc-target-evidence`

目的：证明 iOS/macOS 目标平台实际以 `runtimeBackend=javascriptcore` 启动，Godot API 主路径为 `dispatcherBackend=native-typed-binding`，TypeScript 业务链路真实进入 `basketball-shoot` 和 `BasketballController.onPointerPressed`，并且 typed binding smoke 真实执行 `native-typed-binding -> BasketballController`。

通用输入：

- `JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR`：JavaScriptCore 目标证据输入目录。
- `--artifact`：目标平台构建产物。
- `--launch-command`：目标启动命令或 runner。
- `--device-model`：设备或目标机型号。
- `--os-version`：系统版本。
- `--runner`：执行采集的 runner 标识。
- `--timeout-ms`：可选，启动超时。

iOS 可选环境变量：

- `JSBRADGE_IOS_JSC_TARGET_RUNNER`：iOS JavaScriptCore 目标启动命令。

macOS 必填环境变量：

- `JSBRADGE_MACOS_JSC_TARGET_RUNNER`：macOS JavaScriptCore 目标启动命令，必须指向 JSC zip 产物解包后的实际可执行程序或等价目标 runner，不能依赖默认 `macos-inspect` 路径冒充目标启动证据。

iOS 采集：

```powershell
npm run test:godot-ios-jsc-export
npm run collect:native-jsc-ios-target-evidence
npm run validate:native-jsc-target-evidence-closed
```

macOS 采集：

```powershell
npm run test:godot-macos-jsc-export
npm run collect:native-jsc-macos-target-evidence
npm run validate:native-jsc-target-evidence-closed
```

完整 JavaScriptCore 证据组验证：

```powershell
npm run collect:native-jsc-target-evidence
npm run validate:native-jsc-target-evidence
npm run validate:native-jsc-target-evidence-closed
```

验收要求：

- iOS 证据必须为 `targetArchitecture=arm64`。
- macOS 证据必须为 `targetArchitecture=universal`。
- 启动日志必须包含 `runtimeBackend=javascriptcore`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke，且不能出现静默回退到 `quickjs-ng`、`gd-reference` 或其他后端的证据。
- typed binding smoke 必须包含 `typedBindingSmoke.dispatcherContract=native-typed-binding`、`typedBindingSmoke.objectStore=ok` 和 `typedBindingSmoke.result=ok`。

## iOS/macOS 目标平台证据

证据组：`native-target-platform-evidence`

目的：证明 iOS/macOS 目标设备或目标机可以运行当前默认原生 runtime，启动日志中为 `runtimeBackend=quickjs-ng`，Godot API 主路径为 `dispatcherBackend=native-typed-binding`，TypeScript 业务链路真实进入 `basketball-shoot` 和 `BasketballController.onPointerPressed`，并且 typed binding smoke 真实执行 `native-typed-binding -> BasketballController`。

通用输入：

- `JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR`：iOS/macOS 目标平台证据输入目录。
- `--artifact`：目标平台构建产物。
- `--launch-command`：目标启动命令或 runner。
- `--device-model`：设备或目标机型号。
- `--os-version`：系统版本。
- `--runner`：执行采集的 runner 标识。
- `--timeout-ms`：可选，启动超时。

iOS 可选环境变量：

- `JSBRADGE_IOS_TARGET_RUNNER`：iOS 默认原生 runtime 目标启动命令。

macOS 必填环境变量：

- `JSBRADGE_MACOS_TARGET_RUNNER`：macOS 默认原生 runtime 目标启动命令，必须指向默认原生 runtime zip 产物解包后的实际可执行程序或等价目标 runner，不能依赖默认 `macos-inspect` 路径冒充目标启动证据。

iOS 采集：

```powershell
npm run collect:native-target-ios-evidence
npm run validate:native-target-platform-evidence-closed
```

macOS 采集：

```powershell
npm run collect:native-target-macos-evidence
npm run validate:native-target-platform-evidence-closed
```

完整 iOS/macOS 目标平台证据组验证：

```powershell
npm run collect:native-target-platform-evidence
npm run validate:native-target-platform-evidence
npm run validate:native-target-platform-evidence-closed
```

验收要求：

- iOS 证据必须来自真实 iOS 目标设备，且 `targetArchitecture=arm64`。
- macOS 证据必须来自 macOS 目标机，且 `targetArchitecture=universal`。
- 启动日志必须包含 `runtimeBackend=quickjs-ng`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。
- typed binding smoke 必须包含 `typedBindingSmoke.dispatcherContract=native-typed-binding`、`typedBindingSmoke.objectStore=ok` 和 `typedBindingSmoke.result=ok`。

## 最终闭合判断

当上述证据组全部闭合后，按顺序执行：

```powershell
npm run validate:commercial-final-evidence-package
npm run validate:commercial-final-closure
```

只有这两个命令通过，并且 `npm run test:commercial-final-current-state` 仍确认当前提交一致，才能进入最终验收通知。

## 失败处理

- 如果 `preflight:commercial-final-evidence-package` 报缺少输入，先补环境变量或证据目录。
- 如果 `validate:native-runtime-backend-dependencies-closed` 失败，先检查 SDK 目录是否包含正确架构的库和 framework。
- 如果 V8/JSC target evidence 失败，先检查启动日志是否包含期望的 `runtimeBackend`、`runtimeKind=embedded-js`、目标要求的 `dispatcherBackend`、TS dispatch smoke 和 typed binding smoke。
- 如果 iOS/macOS 目标平台证据失败，先确认目标产物架构、启动 runner、设备型号、系统版本和日志采集路径。
- 自动门禁只能证明本地规则和报告一致，不能替代真实 SDK、真机或目标机器运行证据。
