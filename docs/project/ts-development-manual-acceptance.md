# TS 开发链路人工验收文档

本文档用于人工验收 JsBradge 的 TS 开发链路。验收目标是确认业务可以用 TS 开发，并且同一套 TS 源码与 bundle manifest 可以进入 Godot 编辑器、Windows、Android、微信小游戏和抖音小游戏。iOS/macOS 因设备环境原因暂不纳入本次验收闭合。

## 1. 验收范围

本次验收覆盖：

- Godot 编辑器/headless 内嵌 JS runtime。
- Godot 原生 `.ts/.js` 脚本槽位。
- 商业 TS Authoring：脚手架、metadata、bundle manifest、诊断和包体资源。
- Windows 内嵌 JS runtime 导出链路。
- Android 内嵌 JS runtime 导出链路。
- 微信小游戏宿主 JS VM 包体资源链路。
- 抖音小游戏宿主 JS VM 包体资源链路。

本次不覆盖：

- iOS/macOS runner 最终验收。
- 启动监控商业化日志模块。
- 新业务项目的完整玩法验收。

## 2. 验收目录

所有 npm 命令都在仓库根目录执行：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
```

不要在 `godot-js-bridge-demo` 目录执行 npm 命令。`godot-js-bridge-demo` 是 Godot 工程目录，只用于用 Godot 编辑器打开项目和观察场景。

Godot 工程目录：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

## 3. 环境准备

在 PowerShell 中执行：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
git status --short --branch
node -v
npm -v
```

预期结果：

- `git status --short --branch` 显示当前在 `main...origin/master`。
- 没有未提交变更，除非正在验收本地修改。
- Node.js 可以执行。当前项目最近使用的是 Node `v22.12.0`。
- npm 可以执行。

如果 `git status` 显示有本地改动，先记录下来，不要直接覆盖或删除。

## 4. 自动门禁验收

下面三条是自动检测命令，全部在仓库根目录执行。

### 4.1 内嵌 JS runtime 商业聚合

```powershell
npm run test:embedded-js-runtime-commercial-acceptance
```

它验证：

- Godot 编辑器/headless 内嵌 JS runtime。
- Windows/Android 已接入内嵌 JS runtime 验收链路。
- Godot 原生 TS 脚本槽位和商业 TS Authoring 被纳入聚合。
- 当前非 macOS runner 下，iOS 会保持 pending，不作为失败。

通过标准：

- 命令退出码为 0。
- 输出包含类似：

```text
Embedded JS runtime commercial acceptance passed for editor/Windows/Android.
iOS is not closed on this non-macOS runner
```

如果失败：

- 记录失败命令。
- 复制最后 50 行错误日志。
- 不继续声明 TS 链路通过。

### 4.2 原生 TS 脚本槽位商业验收

```powershell
npm run test:native-ts-script-slot-commercial-acceptance
```

它验证：

- `.ts/.js` 脚本槽位基础结构。
- TS script metadata。
- Godot 原生 TS 脚本槽位运行验证。
- 脚本槽位资源收集。
- 微信小游戏包中包含脚本槽位 TS 资源。
- 抖音小游戏包中包含脚本槽位 TS 资源。

通过标准：

- 命令退出码为 0。
- 过程中 `test:godot-native-ts-script-slot` 通过。
- 过程中 `test:wechat-minigame-package` 通过。
- 过程中 `test:douyin-minigame-package` 通过。

如果失败：

- 如果失败在 Godot 验证阶段，优先检查 Godot 可执行文件和 GDExtension。
- 如果失败在微信/抖音包阶段，优先检查资源是否进入 `puerts_minigame_js_resources/godot-script-slots`。

### 4.3 商业 TS Authoring 闭环验收

```powershell
npm run test:commercial-ts-authoring-acceptance
```

它验证：

- 商业 TS 脚手架。
- `@jsbradge manifest` metadata。
- `jsbradge.bundle.json` bundle manifest。
- Godot 商业 TS Authoring 场景运行验证。
- 脚本槽位资源收集。
- 微信/抖音小游戏包资源链路。

通过标准：

- 命令退出码为 0。
- `sample-game/commercial-ts-authoring/jsbradge.bundle.json` 被识别。
- 微信和抖音包中都包含 commercial TS authoring 资源。

如果失败：

- 检查 `sample-game/commercial-ts-authoring/jsbradge.bundle.json`。
- 检查 `godot-js-bridge-demo/scripts/ts/CommercialAuthoringDemo.ts` 顶部 metadata。

## 5. Godot 编辑器人工检查

用 Godot 打开：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

### 5.1 检查原生 TS 脚本槽位场景

打开场景：

```text
res://scenes/native_script_slot/native_ts_script_slot_demo.tscn
```

人工检查：

- 场景可以打开，没有资源丢失报错。
- 相关节点上能看到 TS/JS 脚本槽位资源。
- TS 脚本指向：

```text
res://scripts/ts/JSNativeScriptDemo.ts
```

- 该 TS 文件包含或关联 bundle manifest metadata。
- 运行场景时没有 `class not found`、`bundle manifest missing`、`runtime path missing` 之类错误。

验收结论：

- 通过：记录“原生 TS 脚本槽位场景可打开，可运行，无 TS class/bundle/runtime 错误”。
- 不通过：截图 Godot 错误面板，并记录具体场景和节点。

### 5.2 检查商业 TS Authoring 场景

打开场景：

```text
res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn
```

人工检查：

- 场景可以打开。
- TS 脚本指向：

```text
res://scripts/ts/CommercialAuthoringDemo.ts
```

- `CommercialAuthoringDemo.ts` 顶部 metadata 指向：

```text
res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json
```

- 运行场景时没有 TS runtime 初始化错误。
- Godot 侧只负责节点、生命周期和桥接，不在 GDScript 中实现业务逻辑。

验收结论：

- 通过：记录“商业 TS Authoring 场景可打开，可运行，metadata/bundle 正确”。
- 不通过：截图 Godot 错误面板，并记录具体报错。

## 6. TS 源码形态人工检查

检查目录：

```text
E:\project\cocos\workspace\godot\JsBradge\sample-game\commercial-ts-authoring
E:\project\cocos\workspace\godot\JsBradge\sample-game\puerts-basketball
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\scripts\ts
```

人工检查点：

- TS 业务代码按 class / manifest / behaviour 组织。
- `jsbradge.bundle.json` 是资源入口。
- 微信/抖音侧没有单独写一套业务逻辑。
- 篮球示例业务逻辑在 `sample-game/puerts-basketball`，不是写在小游戏宿主侧。
- Godot 侧保留场景、节点、物理、PAPI 服务和生命周期分发职责。

验收结论：

- 通过：记录“TS 源码结构符合 Puerts-like authoring，未发现平台侧业务重写”。
- 不通过：记录具体文件路径和疑似平台侧业务逻辑。

## 7. 微信小游戏包人工检查

执行本节前先关闭 Godot 编辑器。Windows 会锁住 GDExtension DLL，如果编辑器仍在运行，Web 导出阶段会因为 `jsbradge_runtime.dll` 热加载副本无法复制而失败。

先执行：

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
godot-js-bridge-demo\build\wechatgame\puerts_minigame_js_resources\godot-script-slots
```

检查点：

- `jsbradge.package.json` 中存在 `profile.scriptSlotResources`。
- 包内存在：

```text
puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts
puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json
```

- 微信包使用小游戏宿主 JS VM。
- 微信包中不应包含 Windows DLL、Android SO、iOS framework 等原生内嵌 JS runtime artifact。
- 微信侧不应出现业务重绘 fallback 作为商业结果。

验收结论：

- 通过：记录“微信包包含同源 TS 脚本槽位资源，未发现平台侧业务重绘”。
- 不通过：记录缺失文件路径。

## 8. 抖音小游戏包人工检查

先执行：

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
godot-js-bridge-demo\build\douyingame\puerts_minigame_js_resources\godot-script-slots
```

检查点：

- `jsbradge.package.json` 中存在 `profile.scriptSlotResources`。
- `jsbradge.package.json` 中存在：

```json
"runtimeBackend": {
  "backend": {
    "id": "douyin-minigame",
    "kind": "minigame-host",
    "engine": "douyin-jsvm"
  }
}
```

- `godot.renderStrategy.mode` 为：

```json
"godot-webgl-direct"
```

- 包内存在：

```text
puerts_minigame_js_resources/godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts
puerts_minigame_js_resources/godot-script-slots/_external/sample-game/commercial-ts-authoring/jsbradge.bundle.json
```

- 抖音包使用小游戏宿主 JS VM。
- 抖音侧不应出现业务重绘 fallback 作为商业结果。

验收结论：

- 通过：记录“抖音包包含同源 TS 脚本槽位资源，Renderer 与 TS 玩法链路已按 evidence 闭合”。
- 不通过：记录缺失文件路径或 manifest 字段。

## 9. Windows 链路人工检查

执行：

```powershell
npm run test:windows-embedded-runtime
npm run test:godot-windows-embedded-export
```

检查点：

- Windows export preset 存在。
- Windows native runtime DLL 存在。
- Windows 导出包可以生成：

```text
godot-js-bridge-demo\build\windows-embedded-js\JsBradge.exe
```

验收结论：

- 通过：记录“Windows 内嵌 JS runtime 导出链路通过”。
- 不通过：记录缺失 DLL、导出失败日志或 Godot export 错误。

## 10. Android 链路人工检查

执行：

```powershell
npm run test:godot-android-embedded-export
```

检查点：

- Android export preset 存在。
- Android 测试签名配置可用。
- APK 可以生成：

```text
godot-js-bridge-demo\build\android-embedded-js\JsBradge.apk
```

验收结论：

- 通过：记录“Android 内嵌 JS runtime 导出链路通过”。
- 不通过：记录 keystore、Android export template 或 Godot export 错误。

## 11. iOS/macOS 暂缓项

本次不验收 iOS/macOS。后续有 macOS runner 或目标设备后再执行：

```powershell
npm run test:godot-ios-embedded-export
```

只有在 macOS runner 上真实通过 iOS 导出和 smoke 后，才可以把 iOS 纳入最终商业闭合。

## 12. 总体验收记录模板

人工验收时建议逐项填写：

```text
验收日期：
验收人：
仓库路径：E:\project\cocos\workspace\godot\JsBradge
Git commit：

1. embedded-js-runtime-commercial-acceptance：通过/不通过
2. native-ts-script-slot-commercial-acceptance：通过/不通过
3. commercial-ts-authoring-acceptance：通过/不通过
4. Godot native_ts_script_slot_demo.tscn：通过/不通过
5. Godot commercial_ts_authoring_demo.tscn：通过/不通过
6. TS 源码形态检查：通过/不通过
7. 微信包 TS 资源检查：通过/不通过
8. 抖音包 TS 资源检查：通过/不通过
9. Windows 内嵌 JS runtime 导出：通过/不通过
10. Android 内嵌 JS runtime 导出：通过/不通过
11. iOS/macOS：暂缓

问题记录：
- 步骤编号：
- 现象：
- 截图/日志：
- 期望：
- 实际：
```

## 13. 通过判定

本次 TS 开发链路人工验收可以判定通过，当且仅当：

- 第 4 节三条自动门禁全部通过。
- 第 5 节两个 Godot 场景人工检查通过。
- 第 6 节 TS 源码形态检查通过。
- 第 7 节微信包资源检查通过。
- 第 8 节抖音包资源检查通过。
- 第 9 节 Windows 链路检查通过。
- 第 10 节 Android 链路检查通过。
- 第 11 节 iOS/macOS 明确标记为暂缓，而不是通过。

通过后可以声明：

```text
TS 开发链路在编辑器、Windows、Android、微信、抖音范围内验收通过；iOS/macOS 保留后续目标平台验收。
```

不得声明：

```text
完整最终商业级已经闭合。
```

除非后续 iOS/macOS 和启动监控商业化能力也完成验收。
