# TS 开发链路人工验收文档

本文档用于人工验收 JsBradge 的 TS 开发链路。验收目标是确认同一套 TS 源码与 bundle manifest 可以进入 Godot 编辑器、Windows、Android、微信小游戏和抖音小游戏链路；iOS/macOS 因目标设备或 runner 条件限制，暂不纳入当前闭合结论。

## 1. 验收范围

本次验收覆盖：

- Godot 编辑器内嵌 JS runtime 与 TS 脚本槽位。
- 商业 TS Authoring 的模板、metadata、bundle manifest、诊断报告和包体资源。
- 微信小游戏包与抖音小游戏包的宿主 JS VM 资源链路。
- Windows 与 Android 的内嵌 JS 引擎导出链路。
- 启动日志中的 runtime backend、平台标识、诊断状态和异常采集流程。

本次不覆盖：

- iOS/macOS runner 或目标设备最终验收。
- 新业务项目的完整玩法验收。
- 未在目标平台实际完成的最终商业级全平台闭合声明。

## 2. 验收目录

所有 npm 命令都在仓库根目录执行：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
```

Godot 工程目录只用于打开项目、运行场景和观察日志：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

不要在 `godot-js-bridge-demo` 目录内执行仓库级 npm 命令。

## 3. 环境准备

在 PowerShell 中记录基础环境：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
git status --short --branch
node -v
npm -v
```

验收前确认：

- 当前分支和本地改动已记录。
- 如存在其他人的未提交改动，只记录状态，不覆盖、不回滚。
- Node.js 和 npm 可执行。
- Godot 编辑器如占用 GDExtension DLL，应先关闭后再执行小游戏或原生导出包检查。

## 4. 自动门禁验收

在仓库根目录依次执行：

```powershell
npm run test:embedded-js-runtime-commercial-acceptance
npm run test:native-ts-script-slot-commercial-acceptance
npm run test:commercial-ts-authoring-acceptance
npm run test:wechat-minigame-package
npm run test:douyin-minigame-package
npm run test:windows-embedded-runtime
npm run test:godot-windows-embedded-export
npm run test:godot-android-embedded-export
```

通过标准：

- 每条命令退出码为 0。
- 原生链路输出能说明编辑器、Windows、Android 使用内嵌 JS runtime。
- 微信与抖音包检查通过，且包体 manifest 中 runtime backend 与平台一致。
- Android 导出产物和真机验收记录可追溯。

失败时不要继续宣布 TS 链路通过，先按“启动日志验收”的异常采集要求保留证据。

## 5. Godot 编辑器人工检查

使用 Godot 打开：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

检查场景：

```text
res://scenes/native_script_slot/native_ts_script_slot_demo.tscn
res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn
```

人工检查点：

- 场景可以打开，没有资源丢失或脚本类找不到错误。
- 节点上能看到 TS/JS 脚本槽位资源。
- `CommercialAuthoringDemo.ts` 的 metadata 指向商业 TS bundle manifest。
- 运行场景时没有 TS runtime 初始化错误、bundle manifest 缺失错误或 runtime path 缺失错误。
- Godot 侧只负责节点、生命周期、渲染、物理和桥接，不在 GDScript 中重写业务逻辑。

## 6. TS 源码形态人工检查

检查目录：

```text
E:\project\cocos\workspace\godot\JsBradge\sample-game\commercial-ts-authoring
E:\project\cocos\workspace\godot\JsBradge\sample-game\puerts-basketball
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\scripts\ts
```

人工检查点：

- TS 业务代码按 class、manifest、behaviour 组织。
- `jsbradge.bundle.json` 是商业 TS 资源入口。
- 微信和抖音侧没有单独重写一套业务逻辑。
- 篮球示例业务逻辑位于 `sample-game/puerts-basketball`，不是写在小游戏宿主侧。
- 平台包只承载启动、资源加载、宿主 VM 适配和日志采集职责。

通过记录建议：

```text
TS 源码结构符合 Puerts-like authoring，未发现平台侧业务重写。
```

## 7. 微信小游戏包人工检查

执行：

```powershell
npm run test:wechat-minigame-package
```

包目录：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\wechatgame
```

人工检查文件：

```text
godot-js-bridge-demo\build\wechatgame\jsbradge.package.json
godot-js-bridge-demo\build\wechatgame\game.js
godot-js-bridge-demo\build\wechatgame\puerts_minigame_js_resources\godot-script-slots
```

检查点：

- `jsbradge.package.json` 中存在 `profile.scriptSlotResources`。
- `runtimeBackend.backend.kind` 为 `minigame-host`。
- `runtimeBackend.backend.engine` 为 `wechat-jsvm`。
- `game.js` 或启动日志中包含 `jsbradge-startup-summary`。
- 包内存在商业 TS authoring 资源和 bundle manifest。
- 微信包不包含 Windows DLL、Android SO、iOS framework 等原生内嵌 JS runtime artifact。

## 8. 抖音小游戏包人工检查

执行：

```powershell
npm run test:douyin-minigame-package
```

包目录：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\douyingame
```

人工检查文件：

```text
godot-js-bridge-demo\build\douyingame\jsbradge.package.json
godot-js-bridge-demo\build\douyingame\game.js
godot-js-bridge-demo\build\douyingame\puerts_minigame_js_resources\godot-script-slots
```

检查点：

- `jsbradge.package.json` 中存在 `profile.scriptSlotResources`。
- `runtimeBackend.backend.kind` 为 `minigame-host`。
- `runtimeBackend.backend.engine` 为 `douyin-jsvm`。
- `godot.renderStrategy.mode` 为 `godot-webgl-direct`。
- `game.js` 或启动日志中包含 `jsbradge-startup-summary`。
- 抖音包不应出现业务重写 fallback 作为商业验收结果。

## 9. Windows 链路人工检查

执行：

```powershell
npm run test:windows-embedded-runtime
npm run test:godot-windows-embedded-export
```

检查点：

- Windows export preset 存在。
- Windows native runtime DLL 存在。
- Windows 导出包可生成：

```text
godot-js-bridge-demo\build\windows-embedded-js\JsBradge.exe
```

- 启动日志或诊断报告中的 runtime backend 为 `quickjs-ng`。
- 异常时保留导出日志、运行日志和 `.generated-checks` 下对应报告。

## 10. Android 链路人工检查

执行：

```powershell
npm run test:godot-android-embedded-export
```

检查点：

- Android export preset 存在。
- Android 测试签名配置可用。
- APK 可生成：

```text
godot-js-bridge-demo\build\android-embedded-js\JsBradge.apk
```

- 真机启动通过，并记录设备型号、系统版本和 APK 路径。
- 启动日志或诊断报告中的 runtime backend 为 `quickjs-ng`。

通过记录建议：

```text
Android 内嵌 JS runtime 导出链路通过，APK 已在真机启动验收，backend 为 quickjs-ng。
```

## 11. 启动日志验收

各平台期望 runtime backend：

| 平台 | 期望 backend | 说明 |
| --- | --- | --- |
| Godot 编辑器 | quickjs-ng | 内嵌 JS 引擎 |
| Windows | quickjs-ng | 内嵌 JS 引擎 |
| Android | quickjs-ng | 内嵌 JS 引擎，需真机运行通过 |
| 微信小游戏 | wechat-jsvm | 小游戏宿主 JS VM |
| 抖音小游戏 | douyin-jsvm | 小游戏宿主 JS VM |
| iOS/macOS | 待验收 | 不计入当前闭合 |

启动日志中应能追溯：

- `event` 为 `jsbradge-startup-summary`。
- `schemaVersion` 为 `1`。
- `status` 为 `ok` 或明确的异常状态。
- `platform.id` 与当前平台一致。
- `runtimeBackend.kind` 与宿主类型一致。
- `runtimeBackend.engine` 与上表期望 backend 一致。
- `typescript`、`render`、`package` 和 `diagnostics` 字段存在。

异常时至少保留：

- 控制台最后 50 行日志。
- `.generated-checks` 下对应 JSON/Markdown 报告。
- 对应包内 `jsbradge.package.json`。
- 微信/抖音开发者工具截图或真机录屏。
- Android 真机问题需要保留设备型号、系统版本和 APK 路径。

如果缺少启动日志或 backend 与平台不一致，只能记录为“启动诊断未通过”，不得把该平台计入商业闭合范围。

## 12. iOS/macOS 暂缓项

当前不验收 iOS/macOS。后续具备 macOS runner 或目标设备后再执行：

```powershell
npm run test:godot-ios-embedded-export
```

只有在 iOS/macOS 目标平台完成导出、启动、日志诊断和必要 smoke 检查后，才可以把 iOS/macOS 纳入最终商业级平台闭合结论。

## 13. 总体验收记录模板

人工验收时建议填写：

```text
验收日期：
验收人：
仓库路径：E:\project\cocos\workspace\godot\JsBradge
Git commit：

自动门禁：
1. embedded-js-runtime-commercial-acceptance：通过/不通过
2. native-ts-script-slot-commercial-acceptance：通过/不通过
3. commercial-ts-authoring-acceptance：通过/不通过
4. wechat-minigame-package：通过/不通过
5. douyin-minigame-package：通过/不通过
6. windows-embedded-runtime：通过/不通过
7. godot-windows-embedded-export：通过/不通过
8. godot-android-embedded-export：通过/不通过

人工检查：
1. Godot native_ts_script_slot_demo.tscn：通过/不通过
2. Godot commercial_ts_authoring_demo.tscn：通过/不通过
3. TS 源码形态检查：通过/不通过
4. 微信小游戏包检查：通过/不通过
5. 抖音小游戏包检查：通过/不通过
6. Windows 链路检查：通过/不通过
7. Android 链路检查：通过/不通过
8. 启动日志验收：通过/不通过
9. iOS/macOS：暂缓/已验收

Android 真机记录：
- 设备型号：
- 系统版本：
- APK 路径：
- 真机录屏或截图：

问题记录：
- 步骤编号：
- 现象：
- 控制台最后 50 行：
- .generated-checks 报告路径：
- jsbradge.package.json 路径：
- 截图或录屏：
- 期望：
- 实际：
```

## 14. 通过判定

本次 TS 开发链路人工验收可判定通过，当且仅当：

- 自动门禁验收全部通过。
- Godot 编辑器人工检查通过。
- TS 源码形态人工检查通过。
- 微信小游戏包人工检查通过，backend 为 `wechat-jsvm`。
- 抖音小游戏包人工检查通过，backend 为 `douyin-jsvm`。
- Windows 链路人工检查通过，backend 为 `quickjs-ng`。
- Android 链路人工检查通过，backend 为 `quickjs-ng`，并保留真机记录。
- 启动日志验收通过，异常采集材料完整。
- iOS/macOS 明确标记为暂缓或已在目标平台完成验收。

通过后可以声明：

```text
TS 开发链路已在编辑器、Windows、Android、微信、抖音范围内完成验收；iOS/macOS 保留后续目标平台验收。
```

启动日志验收已在微信、抖音、Windows、Android 范围内通过。

不得声明“完整最终商业级全平台闭合”，除非 iOS/macOS 也在目标平台完成验收。
