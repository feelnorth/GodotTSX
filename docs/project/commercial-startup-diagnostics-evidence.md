# 商业启动诊断验收记录

本文记录当前已完成的启动诊断采样范围。结论只覆盖微信、抖音、Windows、Android；iOS/macOS 仍等待目标设备或 macOS runner。

| 平台 | runtime backend | 证据 | 状态 |
| --- | --- | --- | --- |
| 微信小游戏 | `wechat-jsvm` | 微信开发者工具 Console 已输出 `jsbradge-startup-summary`，画面正常，点击篮球正常。 | 通过 |
| 抖音小游戏 | `douyin-jsvm` | 抖音开发者工具篮球场景人工验收通过，包体门禁校验 `jsbradge-startup-summary`、`douyin-jsvm`、`typescript`、`godot-webgl-direct`。 | 通过 |
| Windows | `quickjs-ng` | `test:windows-embedded-runtime` 与 `test:godot-windows-embedded-export` 覆盖内嵌 JS runtime 与 Windows 导出包。 | 通过 |
| Android | `quickjs-ng` | `test:godot-android-embedded-export` 输出启动诊断，APK 已完成真机运行验收。 | 通过 |

## 当前结论

商业启动诊断已在微信、抖音、Windows、Android 范围内通过自动门禁与目标平台人工采样。

iOS/macOS 不计入当前闭合，后续具备目标平台环境后补充同类启动摘要、导出包和设备运行证据。
