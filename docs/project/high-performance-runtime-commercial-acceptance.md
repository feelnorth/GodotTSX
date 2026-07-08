# 高性能 Typed Runtime 商业验收文档

本文档用于验收高性能分支的 typed binding / typed ABI 商业链路。当前验收范围仍排除 iOS/macOS；Apple JavaScriptCore 目标运行证据后续另行闭合。

原生高性能热路径定义为：TS 业务代码 -> 内嵌 JS runtime native callback / `JsBradgeRuntime::dispatch_typed_object_call` -> 固定容量 typed call frame -> `JsBradgeTypedBindingRegistry` -> Godot `MethodBind::ptrcall`。该路径不得把参数重新装箱为 `const Variant **args`、`std::vector<Variant> typed_values`、`std::vector<JsBradgeTypedValue>`，或通过 `JsBradgeTypedValueCodec::from_variant` 二次解码。

当前常用返回值已经迁移到 typed return ABI；对象返回值使用 typed object handle，Vector3、RID、int、float、bool 等常用类型不再默认经由 `Variant` 慢路径。RID 返回必须走 typed return ABI 或明确登记为不可闭合边界，不允许在已支持签名中退回 generic Variant slow path。复杂返回值仍可显式标记为慢路径，但不得成为商业热路径默认行为。

下一阶段高性能验收必须同时满足：

1. 当前提交 V8 Windows/Android 目标证据闭合。
2. callback 参数不使用 `std::vector` 动态分配。
3. 常用返回值走 typed return ABI。
4. property/signal 进入 generated typed binding。
5. 小游戏 typed ABI 支持 WASM memory 和批处理。
6. 没有同机 GodotJS/Puerts benchmark 时，不允许声明外部性能领先。
7. 发布场景业务逻辑不写 GDScript；GDScript 仅允许作为测试、工具、编辑器插件或非发布辅助脚本。

GDScript 运行时代码收敛要求：

1. 商业发布场景业务逻辑不写 GDScript。
2. GDScript 仅允许作为测试、工具、编辑器插件或非发布辅助脚本。
3. 篮球输入、蓄力、发球、重生、计分必须由 TypeScript behaviour 链路驱动。
4. 高频商业路径不得依赖 GDScript PAPI 字符串分发。

## 1. 自动门禁

在仓库根目录执行：

```powershell
npm.cmd run test:high-performance-runtime-commercial
npm.cmd run test:high-performance-runtime-commercial-docs
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:high-performance-benchmark
npm.cmd run test:commercial-gdscript-boundary
npm.cmd run test:basketball-business-ts-owned
npm.cmd run test:no-papi-hotpath-commercial-scenes
npm.cmd run test:web-commercial-gdscript-free-runtime
npm.cmd run test:gdscript-runtime-convergence
```

通过标准：

- 所有 typed binding、typed ABI、性能报告和 no-PAPI 热路径门禁通过。
- `native-typed-binding` 和 `web-wasm-typed-abi` 报告均生成并绑定当前 `sourceCommit`。
- 商业入口和默认构建路径不包含 PAPI 热路径。
- 原生 typed binding 参数 ABI 必须保持 `JsBradgeTypedValue` 连续数组，生成器、生成产物和 QuickJS/V8/JSC adapter 不得退回 `Variant**` 参数数组。
- 原生 callback 参数和 `typed.object.call` runtime dispatcher 参数必须使用固定容量 typed call frame，不允许回到 `std::vector<JsBradgeTypedValue>` 热路径分配。
- 常用返回值必须走 typed return ABI，RID 入参/返回不得重新成为 `requires-generic-variant-types:RID` blocker，property get/set 和 signal connect 必须进入 generated typed binding。
- 微信/抖音小游戏 typed ABI 必须支持 WASM memory 视图和 batch payload；PAPI 只能作为 baselinePapi 对照。
- benchmark 报告必须绑定当前 Git 提交；没有 GodotJS/Puerts 同机输入时，报告必须保持 `externalPerformanceClaimAllowed=false`。

拒收条件：

- 任一门禁失败。
- 性能报告把 fixture 样本描述为已超过 Puerts/GodotJS 的真实同机 benchmark。
- 商业入口出现 `papi.object.call/get/set`、`jsbradge-papi-dispatch-v1` 或默认编译 `native_godot_papi_dispatcher.cpp`。
- 原生 typed binding 参数路径重新出现 `const Variant **args`、`std::vector<Variant> typed_values` 或 generated thunk 中的 `from_variant` 解码。
- callback 或 `typed.object.call` runtime dispatcher 热路径重新出现 `std::vector<JsBradgeTypedValue>` 参数收集。
- typed return ABI、generated property/signal、native object lifetime 或小游戏 batch ABI 任一门禁缺失。

## 2. 重新导出当前验收包

自动门禁不会重新导出人工验收包。执行第 1 节命令后，如果直接打开 `godot-js-bridge-demo/build/*`，看到的可能仍是旧包时间戳。

人工验收前必须先在仓库根目录重新导出当前包：

```powershell
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
npm.cmd run test:godot-windows-embedded-export
npm.cmd run test:godot-android-embedded-export
```

导出后确认目录时间已经刷新：

```powershell
Get-ChildItem godot-js-bridge-demo/build | Select-Object Name,LastWriteTime
```

如果 Windows 或 Android 导出命令报 `native_runtime_artifact_stale`，说明默认原生 runtime 产物早于当前 native 源码，必须先重建 runtime，再重跑对应导出命令。Windows 默认 QuickJS-ng runtime 重建命令：

```powershell
.\.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=windows target=template_release
```

Android 默认 QuickJS-ng arm64 runtime 重建命令：

```powershell
.\.tools\py-scons\Scripts\python.exe -m SCons -C native/jsbradge_runtime platform=android arch=arm64 target=template_release ANDROID_HOME=C:\Users\Administrator\AppData\Local\Android\Sdk ndk_version=28.1.13356709
```

重建后必须重新执行：

```powershell
npm.cmd run test:godot-windows-embedded-export
npm.cmd run test:godot-android-embedded-export
```

默认原生导出包路径：

- Windows 默认包：`godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe`，默认 runtime 为 QuickJS-ng。
- Android 默认包：`godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk`，默认 runtime 为 QuickJS-ng。
- 微信包：`godot-js-bridge-demo/build/wechatgame`，runtime 为微信宿主 JSVM。
- 抖音包：`godot-js-bridge-demo/build/douyingame`，runtime 为抖音宿主 JSVM。

V8 是可选原生 runtime 目标证据包，不使用 `godot-js-bridge-demo/build/windows-embedded-js` 和 `godot-js-bridge-demo/build/android-embedded-js` 这两个默认 QuickJS-ng 目录。V8 验收路径如下：

- Windows V8 包：`.generated-checks/native-runtime-variant/windows-v8-project/build/windows-embedded-js`
- Android V8 APK：`.generated-checks/native-runtime-variant/android-v8-project/build/android-embedded-js/JsBradge.apk`

如果需要刷新 V8 目标证据，执行：

```powershell
npm.cmd run collect:native-v8-windows-target-evidence
npm.cmd run collect:native-v8-android-device-evidence -- --target-architecture x86_64
npm.cmd run validate:native-v8-target-evidence-closed
```

拒收条件：

- 人工验收前没有重新导出对应平台包。
- 用旧时间戳的 `godot-js-bridge-demo/build/*` 目录当作当前提交验收结果。
- 把默认 QuickJS-ng 包误认为 V8 包，或把 V8 target evidence 包误认为默认导出包。

## 3. Windows V8 typed binding 验收

运行 Windows V8 包或 V8 target evidence 采集命令。Windows V8 包路径为：

```text
.generated-checks/native-runtime-variant/windows-v8-project/build/windows-embedded-js
```

启动日志必须包含：

```text
runtimeBackend=v8
dispatcherBackend=native-typed-binding
typedBindingSmoke=passed
```

通过标准：

- Windows 包可启动。
- 篮球场景可渲染、可点击发球。
- TS 业务脚本通过 typed binding 进入 Godot，不走 PAPI 字符串热路径。
- V8 callback 直接把 JS 参数写入 `JsBradgeTypedValue` 数组；Vector3、字符串/NodePath 和 typed object handle 不能先装箱为 Godot `Variant`。

## 4. Android V8 typed binding 验收

安装 Android V8 APK，必须使用 `primaryAbi=x86_64` 的目标设备或模拟器作为当前验收目标。

Android V8 APK 路径为：

```text
.generated-checks/native-runtime-variant/android-v8-project/build/android-embedded-js/JsBradge.apk
```

启动日志必须包含：

```text
runtimeBackend=v8
dispatcherBackend=native-typed-binding
typedBindingSmoke=passed
```

通过标准：

- APK 可安装并启动。
- 篮球场景可渲染、可触摸发球。
- 证据中能确认 V8 runtime artifact 与 APK 内 runtime 匹配。
- typed binding smoke 必须覆盖 `dispatcherContract=native-typed-binding`，并证明目标包使用 typed 参数 ABI。

### 4.1 MuMu ADB 调试检查

如果采集命令输出 `ADB 状态=offline`，先查看诊断文件：

```powershell
Get-Content .generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json
```

如果看到：

```json
{
  "mumuDiagnostics": {
    "adbDebugDisabled": true,
    "configs": [
      {
        "adbDebugMode": "0",
        "adbDebugEnabled": false
      }
    ]
  }
}
```

说明 MuMu 当前没有开启 ADB 调试。处理顺序：

1. 在 MuMu 设置中开启 ADB 调试。
2. 完全重启 MuMu 模拟器实例。
3. 确认 `adb devices` 中目标状态为 `device`，不是 `offline`。
4. 重新执行 Android V8 target evidence 采集命令。

拒收条件：

- `adb devices` 只有 `offline` 设备。
- `mumuDiagnostics.adbDebugDisabled=true` 时仍把该设备当成 Android V8 目标证据。
- 没有生成 `input/android.json` 却手动修改最终报告为闭合。

## 5. 微信小游戏 typed ABI 验收

打开微信开发者工具，导入：

```text
godot-js-bridge-demo/build/wechatgame
```

通过标准：

- 篮球场景可渲染。
- 点击可发球。
- 启动日志包含 `dispatcherBackend=web-wasm-typed-abi` 和 `typed-abi-smoke-passed`。
- 微信宿主 JSVM 只做平台适配和 typed ABI 编码，不承载篮球业务逻辑。

## 6. 抖音小游戏 typed ABI 验收

打开抖音开发者工具，导入：

```text
godot-js-bridge-demo/build/douyingame
```

通过标准：

- 篮球场景可渲染。
- 点击或触摸可发球。
- 启动日志包含 `dispatcherBackend=web-wasm-typed-abi` 和 `typed-abi-smoke-passed`。
- 抖音宿主 JSVM 只做平台适配和 typed ABI 编码，不承载篮球业务逻辑。

## 7. PAPI 边界

PAPI 不属于商业热路径。

允许保留：

- 历史基线测试。
- 审计报告中用于对比迁移前状态的 PAPI baseline。
- 非默认构建、非商业入口、非热路径的归档参考。

不允许出现在商业验收路径：

- `papi.object.call/get/set`
- `jsbradge-papi-dispatch-v1`
- 默认编译入口 `native_godot_papi_dispatcher.cpp`
- 任何把 PAPI fallback 当成商业结果的逻辑

## 8. 性能报告验收

执行：

```powershell
npm.cmd run test:native-typed-binding-performance-report
npm.cmd run test:minigame-typed-abi-performance-report
npm.cmd run test:high-performance-benchmark
```

通过标准：

- `native-typed-binding` 报告中 `typed.avgDispatchMs < baselinePapi.avgDispatchMs`。
- `web-wasm-typed-abi` 报告中微信、抖音 `typed.avgDispatchMs < baselinePapi.avgDispatchMs`。
- 报告包含 `GodotJS 对标 ratio` 和 `Puerts StaticWrapper 对标` 边界说明。
- fixture 样本必须明确不能用于外部性能优越声明。
- 原生报告应说明当前参数 ABI 已减少 Variant 装箱；同机 benchmark 之前只能声明本项目样本指标，不能声明超过 Puerts/GodotJS。
- 高性能 benchmark 框架只允许在同一设备、同一运行类别、同一场景输入齐备时开放外部性能声明；缺少 GodotJS 或 Puerts 输入时只能作为本项目内部性能门禁。

## 9. 最终验收口径

当前可验收结论只覆盖：

- Godot 编辑器
- 微信小游戏
- 抖音小游戏
- Windows
- Android
- V8 Windows/Android 目标证据
- typed binding / typed ABI 高性能商业热路径

当前不可声明：

- iOS/macOS 已闭合。
- JavaScriptCore 已完成目标机商业验收。
- JsBradge 已经通过真实同机 benchmark 超过 Puerts 或 GodotJS。
