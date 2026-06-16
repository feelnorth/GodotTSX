# Android V8 离线证据导入

适用场景：Android 真机已经人工运行 V8 APK 并确认表现正常，但当前开发机没有 adb 连接线，无法直接执行 `collect:native-v8-android-device-evidence`。

离线导入不是降低验收标准。它只是把真机侧采集到的设备信息和启动日志导入到同一套 `native-v8-target-evidence` 证据模型中，最终仍由 `validate:native-v8-target-evidence-closed` 判断是否闭合。

## 必须提供的文件

- `device.json`
- `android-v8-startup.log`
- 与当前提交匹配的 V8 APK
- 与 APK 内 `lib/arm64-v8a/libjsbradge_runtime.so` 匹配的 runtime artifact

`device.json` 必须包含：

```json
{
  "serial": "manual-arm64-device",
  "primaryAbi": "arm64-v8a",
  "abiList": "arm64-v8a,armeabi-v7a",
  "nativeBridge": "",
  "model": "device-model",
  "androidVersion": "android-version"
}
```

## 导入命令

使用默认 V8 APK 和默认 runtime artifact：

```powershell
npm.cmd run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log
npm.cmd run validate:native-v8-target-evidence-closed
```

显式指定 APK、runtime artifact 和 V8 后端：

```powershell
npm.cmd run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log --apk .generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk --artifact godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so --v8-backend-root native/jsbradge_runtime/.third_party/puerts-v8/v8_13.6.233.17
npm.cmd run validate:native-v8-target-evidence-closed
```

## 拒绝条件

- `primaryAbi` 不是 `arm64-v8a`
- `abiList` 不包含 `arm64-v8a`
- `nativeBridge` 非空
- 启动日志缺少 `runtimeBackend=v8`
- 启动日志缺少 `runtimeKind=embedded-js`
- 启动日志缺少 `dispatcherBackend=native-cpp`
- 启动日志缺少 TS dispatch smoke
- 启动日志缺少 PAPI dispatch smoke
- APK 内 runtime entry 与本地 runtime artifact hash 不一致

## 产物位置

导入成功后会生成：

```text
.generated-checks/native-v8-target-evidence/input/android.json
```

该文件与 adb 自动采集生成的 `android.json` 使用同一结构。后续最终商业闭合仍以以下命令为准：

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
npm.cmd run validate:commercial-final-closure
```
