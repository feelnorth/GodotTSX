# 当前商业基线证据复核手册（不含 iOS/macOS）

> 本文档用于人工逐项复核当前 JsBradge 商业基线证据。复核范围明确排除 iOS/macOS。
> 当前范围商业基线复核结论：Godot 编辑器、微信、抖音、Windows、Android 当前默认 QuickJS-ng / 小游戏 JSVM 链路可复核；Windows V8 与 Android V8 目标证据已闭合。
> iOS/macOS 与依赖 Apple 目标运行环境的 JavaScriptCore 不纳入本轮最终商业级验证范围；后续有设备或 runner 后作为扩展闭合。

高性能 typed runtime 分支的补充验收文档见：

```text
docs/project/high-performance-runtime-commercial-acceptance.md
```

## 1. 验收范围

本次验收覆盖：

| 范围 | 验收目标 |
| --- | --- |
| Godot 编辑器 | 能用 TS/JS 脚本资源挂载节点，Inspector exports、调试面板、Profile/Session 工作流可用 |
| TS 业务链路 | 篮球业务由 TypeScript 持有，不回退到小游戏侧业务重绘或 GDScript 业务兜底 |
| 微信小游戏 | 宿主 JS VM，Godot WebGL direct 渲染，输入进入 Godot/TS 链路 |
| 抖音小游戏 | 宿主 JS VM，Godot WebGL direct 渲染，输入进入 Godot/TS 链路 |
| Windows | 原生内嵌 QuickJS-ng 当前商业默认后端，导出可运行 |
| Android | 原生内嵌 QuickJS-ng 当前商业默认后端，APK 可运行 |
| V8 目标证据 | V8 实现与依赖已接入，Windows V8 target evidence 与 Android V8 标准 `input/android.json` 已闭合，不能静默 fallback 或伪造闭合 |
| 商业报告 | 自动门禁、人工验收边界、iOS/macOS/JSC 延期边界清晰 |

本次不验收：

| 范围 | 原因 |
| --- | --- |
| iOS | 缺少目标设备运行证据 |
| macOS | 缺少 macOS runner 或目标机运行证据 |
| JavaScriptCore 完整闭合 | 依赖 iOS/macOS 目标运行证据 |
| iOS/macOS 当前最终范围 | 当前没有目标设备或 runner，不纳入本轮最终商业级验证范围 |

## 2. 验收前准备

### 2.1 工作目录

所有命令默认在仓库根目录执行：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
```

### 2.2 必要工具

请确认以下工具可用：

```powershell
node -v
npm -v
adb version
```

期望：

- `node` 和 `npm` 可正常输出版本。
- `adb version` 可正常输出 Android Debug Bridge 版本。

### 2.3 避免导出文件锁

执行自动门禁或重新构建前，建议关闭：

- Godot 编辑器
- 微信开发者工具
- 抖音开发者工具
- 正在运行的 `JsBradge.exe`
- 正在安装或运行旧 APK 的 Android 设备窗口

如果你只是打开已有包做人工验收，可以不关闭开发工具；如果要重新构建包，建议先关闭。

### 2.4 当前证据基线检查

执行：

```powershell
npm.cmd run test:commercial-acceptance-index
npm.cmd run test:commercial-final-acceptance-report
```

单独执行 V8 严格闭合命令：

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
```

当前标准：

- `Commercial acceptance index regression passed.`
- `Commercial final acceptance report regression passed.`
- V8 严格闭合命令当前应通过，并打印“原生 V8 目标证据已闭合”。
- 最终报告中 `native-v8-target-evidence` 当前必须为已闭合，不能出现在最终证据阻断项中。

拒收条件：

- 前两个自动门禁任一失败。
- V8 严格闭合命令在缺少 Android 标准证据时错误通过。
- V8 严格闭合命令成功但证据中缺少 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 或 typed binding smoke。
- 最终报告在 Android V8 证据已闭合时仍把 `native-v8-target-evidence` 列为最终阻断项。

### 2.5 最终闭合口径检查

执行：

```powershell
npm.cmd run validate:commercial-final-closure
```

当前 Android V8 标准证据已闭合，该命令应当通过。通过标准为 `native-v8-target-evidence` 与 `minigame-typed-abi-performance-report` 均已闭合、当前范围内的最终阻断为空；iOS/macOS 与依赖 Apple 目标运行环境的 JavaScriptCore 作为延期扩展项记录，不纳入本轮 current final 阻断链路。

期望看到：

```text
最终商业闭合已就绪
finalBlockers = []
finalEvidenceBlockers = []
nativeV8TargetEvidence.closed=true
minigameTypedAbiPerformanceReport.closed=true
```

拒收条件：

- `minigame-typed-abi-performance-report` 重新出现在 `blockingEvidence`，说明微信/抖音 Web/WASM typed ABI 运行证据链发生回退。
- Android V8 标准证据已闭合时 `native-v8-target-evidence` 仍出现在 `blockingEvidence`，说明报告错误阻断。
- `native-runtime-backend-dependencies` 未闭合。
- `native-runtime-backend-implementation` 未闭合。
- 微信、抖音、Windows、Android 当前基线未闭合。

## 3. Puerts-like 商业化总检查

本节用于确认方向是否对标 Puerts，而不是只看篮球 demo 能不能跑。

### 3.1 TS 业务归属

检查源码：

```powershell
Get-ChildItem sample-game\puerts-basketball
Get-Content sample-game\puerts-basketball\JSGameManager.ts
Get-Content sample-game\puerts-basketball\JSBallBehaviour.ts
```

通过标准：

- 篮球业务存在于 `sample-game/puerts-basketball/JSGameManager.ts`。
- 球触发和计分相关逻辑存在于 `sample-game/puerts-basketball/JSBallBehaviour.ts`。
- 业务逻辑使用 Godot typed API 暴露能力，不在微信/抖音侧重写。

拒收条件：

- 小游戏侧出现篮球业务重绘或业务计算主实现。
- 篮球发射、触发、计分完全依赖 GDScript 业务兜底。

### 3.2 Godot 工程内 TS 资源

检查构建后的 Godot 工程资源：

```powershell
Get-ChildItem godot-js-bridge-demo\native-js\puerts-basketball
```

通过标准：

- 存在 `JSGameManager.js`。
- 存在 `JSBallBehaviour.js`。
- Godot 工程可以加载这些 JS 资源作为运行时业务脚本。

拒收条件：

- `native-js/puerts-basketball` 目录缺失。
- 只有 GDScript 业务脚本，没有 TS/JS 业务产物。

### 3.3 自动门禁

执行：

```powershell
npm.cmd run test:godot-ts-commercial-dev-workflow
```

通过标准：

- 命令通过。
- 输出过程中不出现 TS 挂载、Inspector exports、调试面板、native runtime hardening、soak 等关键门禁失败。

拒收条件：

- `test:godot-ts-commercial-dev-workflow` 失败。
- 失败原因不是本机环境缺少目标设备，而是商业开发链路自身失败。

## 4. Godot 编辑器验收

### 4.1 打开工程

用 Godot 打开：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

通过标准：

- 工程可打开。
- 插件和 GDExtension 不报阻断性错误。
- 项目树能看到篮球场景和 `native-js` 资源。

拒收条件：

- 工程打开即报阻断性错误。
- GDExtension 加载失败导致 JS runtime 不可用。

### 4.2 打开篮球场景

打开场景：

```text
godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn
```

通过标准：

- 篮球场景可见。
- 篮球、篮框、场地、摄像机表现与当前已验收基线一致。
- 运行场景后不是黑屏。

拒收条件：

- 编辑器显示正常但运行黑屏。
- 场景主逻辑不是篮球验收场景。

### 4.3 运行和输入

在 Godot 中运行场景，点击或触摸窗口。

通过标准：

- 点击后篮球朝篮框方向发射。
- 球发出后再次点击按当前设计产生新一轮可控发射，不应持续操控空中旧球。
- 输出日志不出现 TS dispatch 失败。

拒收条件：

- 点击无响应。
- 球朝错误方向稳定发射。
- 多次点击只操控空中旧球。
- 控制台出现 JS runtime 崩溃、脚本类构造失败、bundle 缺失等错误。

### 4.4 TS 脚本挂载能力

在编辑器中检查 TS/JS 脚本资源是否能作为脚本槽位资源被识别。

辅助门禁：

```powershell
npm.cmd run test:native-ts-script-slot-commercial-acceptance
npm.cmd run test:godot-editor-commercial-authoring-flow
```

通过标准：

- `.ts/.js` 可作为 Godot Script 资源挂载链路的一部分。
- Inspector exports、脚本元数据、资源收集门禁通过。

拒收条件：

- 只能通过额外 GDScript wrapper 才能表达业务脚本。
- TS 脚本无法被编辑器链路识别。

### 4.5 调试和诊断能力

执行：

```powershell
npm.cmd run test:godot-ts-editor-debugger-commercial
npm.cmd run test:godot-ts-debugger-editor-panel
npm.cmd run test:editor-repl-runtime
npm.cmd run test:hot-reload-runtime-observed
npm.cmd run test:v8-inspector-target-evidence
```

通过标准：

- source map、console、diagnostics、debug protocol、ScriptLanguage 调试快照门禁通过。
- 调试面板 Profile/Session/watch expression 工作流通过。
- 编辑器 REPL runtime 证据闭合。
- 热重载 runtime observed 证据闭合。
- V8 Inspector 目标调试能力证据闭合。

拒收条件：

- 调试面板无法生成快照。
- Profile/Session 导入导出失败。
- TS 错误无法回源到可读诊断。
- REPL、热重载或 V8 Inspector 只停留在静态声明，没有 runtime observed 证据。

## 5. 微信小游戏验收

### 5.1 构建包检查

执行：

```powershell
npm.cmd run test:wechat-minigame-package
```

通过标准：

- 命令通过。
- 构建目录存在：

```text
godot-js-bridge-demo/build/wechatgame
```

### 5.2 manifest 检查

执行：

```powershell
node -e "const fs=require('fs'); const m=JSON.parse(fs.readFileSync('godot-js-bridge-demo/build/wechatgame/jsbradge.package.json','utf8')); console.log({engine:m.runtimeBackend&&m.runtimeBackend.engine, kind:m.runtimeBackend&&m.runtimeBackend.kind, embedded:m.runtimeBackend&&m.runtimeBackend.embeddedJsEngineIncluded, renderStrategy:m.renderStrategy, scriptBusinessOwner:m.scriptBusinessOwner, mainScene:m.mainScene});"
```

通过标准：

```text
engine: 'wechat-jsvm'
kind: 'minigame-host'
embedded: false
renderStrategy: 'godot-webgl-direct'
scriptBusinessOwner: 'typescript'
mainScene: 'res://scenes/basketball/basketball_demo_web.tscn'
```

拒收条件：

- `embeddedJsEngineIncluded` 为 `true`。
- `renderStrategy` 不是 `godot-webgl-direct`。
- `scriptBusinessOwner` 不是 `typescript`。
- 主场景不是篮球商业场景。

### 5.3 微信开发者工具打开

用微信开发者工具导入：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\wechatgame
```

步骤：

1. 导入项目。
2. 使用你自己的微信测试 AppID 或开发者工具允许的测试配置。
3. 点击编译。
4. 等待首帧出现。
5. 打开调试器 Console。

通过标准：

- 篮球场景可见。
- 没有黑屏。
- Console 中没有 Wasm 加载失败、JS runtime 初始化失败、主场景加载失败。
- 启动日志能看到 JsBradge/Godot 相关诊断。

拒收条件：

- 黑屏。
- 需要小游戏侧重绘篮球画面才能显示。
- Console 出现资源加载失败且无法恢复。

### 5.4 微信输入和玩法

在微信开发者工具模拟器中点击或触摸画面。

通过标准：

- 篮球朝篮框方向发射。
- 多次点击可以进行后续投篮。
- 输入链路进入 Godot，再进入 TS 业务逻辑。
- 不出现小游戏侧手写业务输入绕过 Godot 的迹象。

拒收条件：

- 点击无响应。
- 球稳定朝错误方向发射。
- 只能通过小游戏侧 JS 手动控制篮球。
- 出现 fallback 或降级渲染日志。

### 5.5 微信通过记录

验收通过后记录：

```text
微信小游戏：通过
开发者工具版本：
AppID：
是否看到篮球场景：是
点击投篮是否正常：是
Console 是否有阻断错误：否
备注：
```

## 6. 抖音小游戏验收

### 6.1 构建包检查

执行：

```powershell
npm.cmd run test:douyin-minigame-package
```

通过标准：

- 命令通过。
- 构建目录存在：

```text
godot-js-bridge-demo/build/douyingame
```

### 6.2 manifest 检查

执行：

```powershell
node -e "const fs=require('fs'); const m=JSON.parse(fs.readFileSync('godot-js-bridge-demo/build/douyingame/jsbradge.package.json','utf8')); console.log({engine:m.runtimeBackend&&m.runtimeBackend.engine, kind:m.runtimeBackend&&m.runtimeBackend.kind, embedded:m.runtimeBackend&&m.runtimeBackend.embeddedJsEngineIncluded, renderStrategy:m.renderStrategy, scriptBusinessOwner:m.scriptBusinessOwner, mainScene:m.mainScene});"
```

通过标准：

```text
engine: 'douyin-jsvm'
kind: 'minigame-host'
embedded: false
renderStrategy: 'godot-webgl-direct'
scriptBusinessOwner: 'typescript'
mainScene: 'res://scenes/basketball/basketball_demo_web.tscn'
```

拒收条件：

- `embeddedJsEngineIncluded` 为 `true`。
- `renderStrategy` 不是 `godot-webgl-direct`。
- `scriptBusinessOwner` 不是 `typescript`。

### 6.3 抖音开发者工具打开

用抖音开发者工具导入：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\douyingame
```

步骤：

1. 使用抖音小游戏 AppID：`ttd955afe847317fb202`。
2. 导入构建目录。
3. 点击编译或预览。
4. 等待首帧出现。
5. 打开调试日志。

通过标准：

- 篮球场景可见。
- 没有白屏。
- 没有主包资源缺失、Wasm 启动失败、canvas/context 创建失败等阻断错误。

拒收条件：

- 白屏。
- 触摸无响应。
- 需要手动改包才能显示。

### 6.4 抖音输入和玩法

在抖音开发者工具模拟器中点击或触摸画面。

通过标准：

- 篮球朝篮框方向发射。
- 多次触摸可以进行后续投篮。
- 输入进入 Godot/TS 链路。
- 不出现抖音侧业务重绘。

拒收条件：

- 触摸无响应。
- 球稳定朝右侧或错误方向发射。
- 只能依赖小游戏侧业务 JS 控制篮球。

### 6.5 抖音 typed ABI runtime observation 复核

`minigame-typed-abi-performance-report` 已闭合。当前复核目标是确认抖音 runtime observation 仍来自真实 `[JsBradge]` runtime 日志，并证明小游戏宿主 JSVM 经由 `dispatcherBackend=web-wasm-typed-abi` 访问 Godot Web/WASM typed ABI。若后续重新采集，仍必须使用抖音开发者工具或真机运行日志，不能用静态包校验、截图或旧 fixture 代替。

1. 如需重新采集，在抖音开发者工具 Console 中复制包含以下日志的文本，保存为本地文件，例如：

```text
.generated-checks/manual/douyin-console.txt
```

必须包含：

```text
[JsBradge][info][godot-started] ...
[JsBradge][info][godot-render-diagnostic] ...
[JsBradge][info][typed-abi-smoke-passed] ...
```

2. 保存一份画面/截图诊断 JSON，例如：

```text
.generated-checks/manual/douyin-console-screenshot.json
```

内容至少需要证明没有接受 fallback：

```json
{
  "status": "passed",
  "report": {
    "directVisualPresent": true,
    "godotBasketballScenePresent": true,
    "markerFallbackAccepted": false,
    "visualFrameChanged": true
  }
}
```

3. 执行导入命令：

```powershell
npm.cmd run test:minigame-typed-abi-performance-report
```

4. 用最终 gate 复核：

```powershell
npm.cmd run test:minigame-typed-abi-performance-report
```

复核通过标准：

- 已有或重新采集的 evidence 通过 typed ABI 性能和运行门禁。
- 生成的 evidence 中微信和抖音平台 `dispatcherBackend` 均为 `web-wasm-typed-abi`。
- `runtimeObserved` 为 `typed-abi-smoke-passed`。
- `typed.avgDispatchMs` 小于 `baselinePapi.avgDispatchMs`，且样本数满足门禁要求。

拒收条件：

- 缺少 `typed-abi-smoke-passed`。
- `markerFallbackAccepted` 不是 `false`。
- `dispatcherBackend` 不是 `web-wasm-typed-abi`。
- 只看到篮球场景但没有 runtime 日志。

### 6.6 抖音通过记录

```text
抖音小游戏：通过
开发者工具路径：D:\soft\@bytedminiprogram-ide
AppID：ttd955afe847317fb202
是否看到篮球场景：是
触摸投篮是否正常：是
Console 是否有阻断错误：否
runtime observation 是否已导入：是
备注：
```

## 7. Windows 验收

### 7.1 构建检查

执行：

```powershell
npm.cmd run test:godot-windows-embedded-export
```

通过标准：

- 命令通过。
- 产物存在：

```text
godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe
godot-js-bridge-demo/build/windows-embedded-js/jsbradge_runtime.dll
```

### 7.2 运行 Windows 包

运行：

```powershell
Start-Process .\godot-js-bridge-demo\build\windows-embedded-js\JsBradge.exe
```

通过标准：

- 窗口能启动。
- 篮球场景可见。
- 点击后篮球朝篮框发射。
- 多次点击逻辑正常。

拒收条件：

- 启动崩溃。
- 黑屏。
- 点击无响应。
- 篮球方向错误。

### 7.3 Windows runtime 口径

当前 Windows 普通商业包默认 runtime backend 为 `quickjs-ng`。V8 是 target evidence 闭合项，不代表普通商业包默认改为 V8。

通过标准：

- 普通 Windows 包可以稳定运行。
- 请求不可用后端时不允许静默 fallback。
- V8 evidence 另见第 9 节。

拒收条件：

- 普通包请求 V8/JSC 后静默 fallback 到 QuickJS-ng 并伪装成功。
- runtime 诊断缺失，无法判断实际 backend。

### 7.4 Windows 通过记录

```text
Windows：通过
运行文件：godot-js-bridge-demo/build/windows-embedded-js/JsBradge.exe
是否看到篮球场景：是
点击投篮是否正常：是
是否出现崩溃或黑屏：否
备注：
```

## 8. Android 验收

### 8.1 构建检查

执行：

```powershell
npm.cmd run test:godot-android-embedded-export
```

通过标准：

- 命令通过。
- 产物存在：

```text
godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk
```

### 8.2 连接设备或模拟器

执行：

```powershell
adb devices
```

通过标准：

- 至少一台设备状态为 `device`。

如果使用 MuMu，必要时执行：

```powershell
adb connect 127.0.0.1:16384
adb devices
```

如果有多台设备，后续命令加 `-s <serial>`。

### 8.3 安装和运行 APK

单设备：

```powershell
adb install -r godot-js-bridge-demo\build\android-embedded-js\JsBradge.apk
adb shell monkey -p org.godotengine.jsbradge 1
```

多设备示例：

```powershell
adb -s 127.0.0.1:16384 install -r godot-js-bridge-demo\build\android-embedded-js\JsBradge.apk
adb -s 127.0.0.1:16384 shell monkey -p org.godotengine.jsbradge 1
```

通过标准：

- APK 安装成功。
- 应用能启动。
- 篮球场景可见。
- 触摸后篮球朝篮框发射。

拒收条件：

- 安装失败。
- 启动崩溃。
- 黑屏。
- 触摸无响应。

### 8.4 Android 日志检查

单设备：

```powershell
adb logcat -d | Select-String "jsbradge-startup-summary|BasketballController.onPointerPressed|TS dispatch"
```

多设备示例：

```powershell
adb -s 127.0.0.1:16384 logcat -d | Select-String "jsbradge-startup-summary|BasketballController.onPointerPressed|TS dispatch"
```

通过标准：

- 能看到 JsBradge/Godot 启动诊断。
- 普通 Android 商业包 runtime backend 为 `quickjs-ng`。
- 没有 JS runtime 初始化失败或 dispatch 崩溃。

拒收条件：

- runtime backend 无法辨认。
- 日志出现 bundle 缺失、构造 TS class 失败、dispatch 异常后不可恢复。

### 8.5 Android 通过记录

```text
Android：通过
设备/模拟器 serial：
APK：godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk
是否看到篮球场景：是
触摸投篮是否正常：是
是否出现崩溃或黑屏：否
备注：
```

## 9. V8 目标证据验收

V8 验收不是普通玩法包验收，而是证明 Windows/Android 的 V8 target evidence 可闭合，且 TS dispatch 与 typed binding smoke 真正进入业务/引擎链路。当前 Windows V8 target evidence 与 Android V8 标准证据均已闭合，状态以 `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 为准。

Android V8 target evidence 必须来自 `primaryAbi=x86_64` 的目标设备或模拟器。`nativeBridge` 或 `abiList` 中存在其他 ABI 不能替代 x86_64 runtime 证据；必须证明 APK 真实运行，并采集到 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。采集前先确认：

```powershell
adb -s <serial> shell getprop ro.product.cpu.abi
adb -s <serial> shell getprop ro.product.cpu.abilist
adb -s <serial> shell getprop ro.dalvik.vm.native.bridge
```

通过标准：`ro.product.cpu.abi` 必须为 `x86_64`。必须在启动日志和证据 JSON 中同时证明 APK 真实运行、runtime artifact 匹配、TS dispatch smoke 与 typed binding smoke 均通过。

### 9.1 验证已有 V8 证据

执行：

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
```

当前标准：

```text
原生 V8 目标证据已闭合。
```

拒收条件：

- 命令在 Android 标准证据缺失时成功。
- 报告缺少 Windows 或 Android V8 目标证据时仍显示闭合。
- Android 证据缺少 `typedBindingSmoke.result=ok` 或 `dispatcherBackend=native-typed-binding`。

### 9.2 重新采集 Android V8 证据

如果需要重新采集 Android V8 证据，先确认设备：

```powershell
adb devices
```

如果是 MuMu：

```powershell
adb connect 127.0.0.1:16384
adb devices
```

如果仍显示 `offline`，先运行一次采集命令，让采集器生成设备诊断：

```powershell
npm.cmd run collect:native-v8-android-device-evidence -- --adb D:\soft\MuMu\MuMuPlayer\nx_device\12.0\shell\adb.exe --adb-connect-endpoint 127.0.0.1:16384 --logcat-attempts 6 --logcat-delay-ms 1000
Get-Content .generated-checks/native-v8-target-evidence/input/_diagnostics/android-device-diagnostics.json
```

如果诊断中出现：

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

说明 MuMu ADB 调试当前关闭。必须先在 MuMu 设置中开启 ADB 调试并完全重启模拟器，直到 `adb devices` 显示 `device` 后再采集；`offline` 设备不能作为 Android V8 target evidence。

采集：

```powershell
$env:JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS="127.0.0.1:16384,127.0.0.1:7555"
node tools\native-v8-target-evidence\collect-android-device-evidence.cjs --serial 127.0.0.1:16384 --adb-connect-endpoint 127.0.0.1:16384 --logcat-attempts 12 --logcat-delay-ms 1500
npm.cmd run validate:native-v8-target-evidence-closed
```

如果 `adb devices` 已能看到授权设备，可以不设置 `JSBRADGE_ANDROID_ADB_CONNECT_ENDPOINTS`，也可以不传 `--adb-connect-endpoint`。该参数只负责连接模拟器端口；最终仍必须由 `android.json` 证明 `primaryAbi=x86_64`、APK 真实启动、`runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。

Android V8 当前通过标准：

- 生成 `.generated-checks/native-v8-target-evidence/input/android.json`。
- `runtimeBackend.engine` 为 `v8`。
- `runtimeKind` 为 `embedded-js`。
- `tsDispatchSmoke.ok` 为 `true`。
- `observedTsHandler` 为 `BasketballController.onPointerPressed`。
- `typedBindingSmoke.dispatcherContract` 为 `native-typed-binding`。
- `typedBindingSmoke.objectStore` 为 `ok`。
- `typedBindingSmoke.result` 为 `ok`。

拒收条件：

- APK 安装失败。
- 启动日志没有 `runtimeBackend=v8`。
- TS dispatch smoke 没有命中 `BasketballController.onPointerPressed`。
- typed binding smoke 没有证明 `BasketballController` 经由 `native-typed-binding` 访问 Godot 对象句柄。

### 9.3 查看 Android V8 证据 JSON

执行：

```powershell
node -e "const fs=require('fs'); const e=JSON.parse(fs.readFileSync('.generated-checks/native-v8-target-evidence/input/android.json','utf8')); console.log({backend:e.startupDiagnostics.runtimeBackend, smoke:e.tsDispatchSmoke, apkRuntimeEntry:e.apkRuntimeEntry&&e.apkRuntimeEntry.matchesRuntimeArtifact});"
```

通过标准：

```text
backend.engine = v8
backend.runtimeKind = embedded-js
smoke.ok = true
smoke.observedTsHandler = BasketballController.onPointerPressed
apkRuntimeEntry = true
```

### 9.4 Android V8 离线证据导入

如果真机或模拟器能运行 V8 APK，但当前开发机不能直接 adb 采集，可以走离线导入。准备：

```text
.generated-checks/native-v8-target-evidence/manual/device.json
.generated-checks/native-v8-target-evidence/manual/android-v8-startup.log
```

`device.json` 必须证明目标具备 `x86_64` runtime ABI。模拟器可以作为验收目标，但不能用 native bridge 替代 x86_64 runtime 证据；启动日志必须证明 APK 真实运行、V8 后端与 smoke 证据齐全。

```json
{
  "serial": "manual-target-device-or-emulator",
  "primaryAbi": "x86_64",
  "abiList": "x86_64,x86",
  "nativeBridge": "",
  "model": "device-or-emulator-model",
  "androidVersion": "android-version"
}
```

导入：

```powershell
npm.cmd run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log
npm.cmd run validate:native-v8-target-evidence-closed
```

通过标准：

- `primaryAbi` 为 `x86_64`。
- 启动日志包含 `runtimeBackend=v8`。
- 启动日志包含 TS dispatch smoke 和 typed binding smoke。
- APK 内 `lib/x86_64/libjsbradge_runtime.so` 与本地 V8 runtime artifact hash 匹配。

拒收条件：

- `primaryAbi` 不是 `x86_64`。
- 只提供截图，没有启动日志和 device 信息。
- APK 和本地 runtime artifact 不匹配。

## 10. 平台包结构和资源验收

### 10.1 微信/抖音资源目录

执行：

```powershell
Get-ChildItem godot-js-bridge-demo\build\wechatgame\puerts_minigame_js_resources
Get-ChildItem godot-js-bridge-demo\build\douyingame\puerts_minigame_js_resources
```

通过标准：

- 微信和抖音包内都有 `puerts_minigame_js_resources`。
- 目录中存在篮球业务模块。

拒收条件：

- 小游戏包没有 TS/JS 业务资源。
- 业务资源只存在开发目录，未进入小游戏包。

### 10.2 小游戏宿主 JS VM 隔离

执行：

```powershell
npm.cmd run test:web-minigame-native-runtime-isolation
```

通过标准：

- 小游戏包不打入 QuickJS/V8/JSC 原生引擎 artifact。
- 微信/抖音使用宿主 JS VM。

拒收条件：

- 小游戏包包含原生 JS 引擎二进制。
- 小游戏 runtime kind 不是 `minigame-host`。

## 11. 启动诊断和商业日志验收

执行：

```powershell
npm.cmd run test:commercial-startup-diagnostics
```

通过标准：

- 启动诊断包含 runtime backend。
- 启动诊断包含平台和资源摘要。
- 不出现伪成功或静默 fallback。

拒收条件：

- 启动失败但报告成功。
- backend 选择失败后静默切换到其他 backend。
- 日志无法定位平台、runtime、业务脚本归属。

## 12. 稳定性和压力验收

执行：

```powershell
npm.cmd run test:godot-native-runtime-stability
npm.cmd run test:godot-native-runtime-soak
```

通过标准：

- 连续 dispatch 稳定。
- JS 异常隔离后 runtime 可继续执行。
- GC、reload、recent diagnostics、内存采样门禁通过。
- soak 负载门禁通过。

拒收条件：

- 一次 TS 异常导致 runtime 不可恢复。
- reload 后 TS instance 无法重新注册。
- 内存采样缺失或明显异常。

## 13. 最终报告验收

### 13.1 生成报告

执行：

```powershell
npm.cmd run test:commercial-final-acceptance-report
npm.cmd run test:commercial-acceptance-index
npm.cmd run test:puerts-godotjs-final-comparison
npm.cmd run test:commercial-release-package
npm.cmd run test:commercial-package-size-report
```

通过标准：

- 上述命令通过。
- `docs/project/final-commercial-acceptance-index.md` 中当前应显示：
  - Godot 编辑器、微信、抖音、Windows、Android 当前商业基线可复核。
  - `native-v8-target-evidence` 已闭合，不阻断最终验收通知。
  - iOS/macOS 与 JavaScriptCore 为延期扩展项，不阻断当前范围 final。
- Puerts/GodotJS 对比报告已生成，并且当前范围 final claim allowed。
- 商业发布包 manifest、产品文档、性能报告和包体积报告可复核。

### 13.2 检查当前最终报告 JSON

执行：

```powershell
node -e "const fs=require('fs'); const r=JSON.parse(fs.readFileSync('.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json','utf8')); console.log({baseline:r.conclusion.currentBaselineReadyForManualAcceptance, platforms:r.conclusion.closedBaselinePlatforms, evidenceBlockers:r.conclusion.finalEvidenceBlockers, finalBlockers:r.conclusion.finalBlockers, remainingWork:r.remainingWork.map(x=>x.id), minigameTypedAbi:r.computedFinalClosureReadiness.gates.minigameTypedAbiPerformanceReport.closed, v8:r.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed});"
```

通过标准：

```text
baseline = true
platforms includes godot-editor, wechat, douyin, windows, android
evidenceBlockers = []
finalBlockers = []
remainingWork excludes v8-target-validation
minigameTypedAbi = true
v8 = true
```

拒收条件：

- `baseline` 不是 `true`。
- `platforms` 缺少微信、抖音、Windows、Android、Godot 编辑器任一项。
- Android V8 已闭合时 `finalBlockers` 或 `evidenceBlockers` 仍包含 `native-v8-target-evidence`。
- Android V8 已闭合时 `v8` 不是 `true`。

### 13.3 发布包、性能和 Puerts/GodotJS 对比

执行：

```powershell
npm.cmd run test:commercial-release-package
npm.cmd run test:commercial-package-size-report
npm.cmd run test:native-typed-binding-performance-report
npm.cmd run test:minigame-typed-abi-performance-report
npm.cmd run test:puerts-godotjs-final-comparison
```

通过标准：

- `.generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json` 存在。
- `docs/product/README.md`、`runtime-backends.md`、`godot-editor-workflow.md`、`minigame-export.md`、`native-platforms.md`、`debugging.md`、`release-checklist.md` 存在。
- `.generated-checks/commercial-package-size/commercial-package-size-report.json` 同时记录 Android QuickJS-ng 和 V8 APK/runtime 大小。
- 性能报告明确标记当前数据不能冒充 Puerts 同机性能对比。
- `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` 存在。
- Puerts/GodotJS 对比中 REPL、热重载、V8 Inspector、ScriptLanguage 节点脚本槽位已闭合。
- Android V8 已闭合时 `finalClaimAllowed` 必须为 `true`；iOS/macOS/JSC 目标证据作为延期扩展项记录，不阻断当前范围 final。

拒收条件：

- 发布包 manifest 指向不存在的路径。
- 包体积报告缺少 QuickJS-ng 与 V8 差异。
- 性能报告把当前数据描述成已经优于或等同 Puerts 的同机 benchmark。
- Puerts/GodotJS 对比报告缺失，或在最终证据未闭合时允许最终声明。

### 13.4 iOS/macOS 与 JavaScriptCore 目标证据

本机没有 iOS/macOS 目标环境时，本节允许保持未闭合，但最终发布前必须完成。

JSC 目标证据导入：

```powershell
npm.cmd run import:native-jsc-apple-target-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-jsc-startup.log> --target-architecture arm64
npm.cmd run import:native-jsc-apple-target-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-jsc-startup.log> --target-architecture universal
npm.cmd run test:native-jsc-target-evidence
```

QuickJS-ng Apple 目标平台证据导入：

```powershell
npm.cmd run import:native-target-apple-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-quickjs-startup.log> --target-architecture arm64
npm.cmd run import:native-target-apple-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-quickjs-startup.log> --target-architecture universal
npm.cmd run test:native-target-platform-evidence
```

通过标准：

- iOS 和 macOS 都有真实目标运行日志。
- JSC 日志证明 `runtimeBackend=javascriptcore`。
- QuickJS-ng 日志证明 `runtimeBackend=quickjs-ng`。
- 两类日志都包含 TS dispatch smoke 和 typed binding smoke。
- 目标 artifact 与当前提交匹配。

拒收条件：

- 只提供构建成功，没有目标运行日志。
- iOS/macOS 只闭合其中一个平台。
- JSC 或 QuickJS-ng 任一路径缺少 TS dispatch/typed binding smoke。
- 证据 source commit 与当前提交不一致。

### 13.5 最终闭合命令

最终发布前执行：

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

最终通过标准：

- 三个命令全部 exit code 为 0。
- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` 中 `finalFullPlatformCommercialClosed=true`。
- `finalBlockers=[]`。
- `puertsGodotJsComparison.closed=true`。
- `puertsGodotJsComparison.finalClaimAllowed=true`。

拒收条件：

- `validate:commercial-final-closure` 失败。
- `finalBlockers` 非空。
- Puerts/GodotJS 对比报告未闭合。
- 任何目标证据由截图、静态包结构或旧提交证据替代。

## 14. 通过结论模板

当第 3 到第 13 节全部通过后，使用下面证据复核结论：

```text
当前商业基线证据复核结论：

1. Godot 编辑器 TS 开发链路：通过
2. 微信小游戏：通过
3. 抖音小游戏：通过
4. Windows：通过
5. Android：通过
6. 小游戏 Web/WASM typed ABI runtime observation：微信/抖音双端 `typed-abi-smoke-passed` 样本均已闭合
7. V8 target evidence：Windows 已闭合；Android 标准 `input/android.json` 已闭合，来自 `primaryAbi=x86_64` 的目标模拟器
8. 商业报告和验收边界：通过

结论：
在排除 iOS/macOS 的范围内，JsBradge 当前范围最终商业级证据已闭合，可以进入最终验收通知。

限制：
iOS/macOS 与依赖 Apple 目标运行环境的 JavaScriptCore 不纳入本轮最终商业级验证范围；后续有设备或 runner 后作为扩展闭合。
```

## 15. 问题回填模板

如果任一项失败，请按下面格式回填：

```text
失败平台/模块：
执行步骤编号：
执行命令或操作：
实际现象：
控制台/日志关键错误：
截图路径：
是否可复现：
备注：
```

常见失败判定：

| 现象 | 归类 |
| --- | --- |
| 微信/抖音黑屏 | 小游戏包、Godot WebGL、资源加载或模板问题 |
| 微信/抖音点击无响应 | 输入进入 Godot 事件链或 TS dispatch 问题 |
| 篮球方向错误 | TS 业务参数、场景节点引用或输入坐标问题 |
| Windows/Android 崩溃 | 原生 runtime、GDExtension 或导出包问题 |
| V8 evidence 失败 | 目标证据采集、ABI、V8 backend 或 TS smoke 问题 |
| final closure 失败但只剩 iOS/macOS/JSC 延期项 | 本次验收拒收，应检查这些延期项是否被错误纳入 current final 阻断链路 |
| final closure 失败且包含 Android V8 聚合项 | 本次验收拒收；Android V8 target evidence 已闭合，不应再作为当前最终阻断项 |
| final closure 失败且包含微信/抖音/Windows/Android 当前基线 | 本次验收拒收 |
