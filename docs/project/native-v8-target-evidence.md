# V8 目标运行证据包

该证据包用于闭合 V8 原生后端的商业运行证据。它不替代 iOS/macOS 目标设备验收，也不改变小游戏平台使用宿主 JS VM 的边界。

## 证据范围

必须同时提供 Windows 和 Android 两个平台的证据：

- V8 SDK include 目录，且包含 `v8.h` 与 `libplatform.h`。
- V8 SDK lib 目录和参与链接的库名。
- 使用 V8 参数构建出的 native runtime artifact。
- artifact SHA256。
- 目标启动日志，且日志中明确 `runtimeBackend=v8`、`runtimeKind=embedded-js`。
- TS dispatch smoke，证明业务事件进入 Godot/TS 链路。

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

## 不可作为闭合证据

- 只有 `V8Runtime` 源码或 selector 接入。
- 只有 V8 SDK 文件但没有目标 artifact。
- 只有构建产物但启动日志仍显示 `quickjs-ng`。
- 只有 headless 静态检查，没有目标启动和 TS dispatch smoke。
- 模板文件或示例 JSON。
