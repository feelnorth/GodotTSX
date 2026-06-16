# JsBradge 商业发布检查清单

## 自动门禁

发布前必须执行：

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

`validate:commercial-final-closure` 必须通过，且最终报告中的 `finalFullPlatformCommercialClosed=true`、`finalBlockers=[]`。

## 发布包文件

发布包必须包含 Godot 插件、原生 runtime 二进制目录、微信小游戏打包工具、抖音小游戏打包工具、样例工程和产品文档。`.generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json` 是发布包结构的机器可读依据。

## 外部目标证据

Android V8、iOS JavaScriptCore、macOS JavaScriptCore 或 QuickJS-ng 目标证据不能用本地静态检查代替。没有目标设备或 runner 证据时，不允许声明完整商业发布。

