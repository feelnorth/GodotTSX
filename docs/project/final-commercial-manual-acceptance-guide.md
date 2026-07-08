# JsBradge 最终商业级人工验收指南

验收日期：2026-07-09

适用分支：`codex/full-commercial-framework`

适用提交：以当前 `HEAD` 为准。验收前先执行第 1 节确认。

验收范围：Godot 编辑器、微信小游戏、抖音小游戏、Windows、Android、Windows/Android V8 可选后端、QuickJS-ng 默认后端、小游戏宿主 JSVM、`native-typed-binding`、`web-wasm-typed-abi`。

不纳入本轮验收：iOS、macOS、Apple JavaScriptCore、Node.js 目标运行，以及 Puerts/Unity 跨引擎性能胜负。GodotJS 直连同机 benchmark 纳入本轮，当前覆盖 `object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback` 六个核心桥接 case；该结论不能外推为 GodotJS 全 API、全场景或全项目性能胜负。

## 0. 验收记录格式

建议每一项按下面格式记录，后续定位问题时直接引用章节号：

```text
验收项：
执行时间：
执行命令或打开路径：
结果：通过 / 未通过 / 阻塞
截图或日志：
异常现象：
```

拒收原则：

- 任何平台出现“能打开但业务逻辑绕过 Godot/TS”的情况，拒收。
- 任何商业热路径回退到 PAPI 字符串 op、小游戏侧业务重写或 GDScript 业务兜底，拒收。
- 自动门禁失败时，不用继续做人工视觉验收，先把失败日志发回。
- iOS/macOS/JSC 缺少设备不算本轮拒收项，但不能把它们写成已验收通过。

## 1. 仓库状态确认

在 PowerShell 中执行：

```powershell
cd E:\project\cocos\workspace\godot\JsBradge
git status --short --branch
git log -1 --oneline --decorate
```

通过标准：

- 当前分支是 `codex/full-commercial-framework`。
- 工作区无未提交修改。
- 最新提交包含高性能 typed binding 商业闭合和最新审计报告。

记录：

```text
当前分支：
当前提交：
工作区是否干净：
```

拒收条件：

- 分支不是待验收分支。
- 工作区有你不清楚的修改。
- `HEAD` 与审计报告或最终证据报告绑定提交不一致。

## 2. 验收前环境检查

执行：

```powershell
node -v
npm -v
adb version
adb devices
```

通过标准：

- `node`、`npm`、`adb` 都能输出版本。
- Android 验收时至少有一个设备状态为 `device`。
- 如果验收 Android V8，目标设备或模拟器的 ABI 必须是 `x86_64`：

```powershell
adb -s 127.0.0.1:16384 shell getprop ro.product.cpu.abi
```

期望：

```text
x86_64
```

如果 `adb devices` 显示 `offline`：

```powershell
adb connect 127.0.0.1:16384
adb devices
```

拒收条件：

- Android V8 目标不是 `x86_64`，但仍尝试作为 V8 证据验收。
- `offline` 设备被当成通过。

## 3. 自动总门禁

先执行轻量最终门禁：

```powershell
npm.cmd run test:commercial-source-chinese-readability
npm.cmd run test:commercial-acceptance-index
npm.cmd run test:puerts-godotjs-final-comparison
npm.cmd run validate:commercial-final-closure
```

通过标准：

- 中文可读性门禁通过。
- 验收索引是最新的。
- Puerts/GodotJS 对比门禁通过。
- 最终闭合输出包含：

```text
最终商业闭合已就绪
原生 V8 目标证据已闭合
小游戏 web-wasm-typed-abi runtime 证据已闭合
```

完整商业门禁可选执行，耗时较长：

```powershell
npm.cmd run test:commercial
```

### 3.1 全量 Godot API 与 ptrcall 五阶段门禁

执行：

```powershell
npm.cmd run test:full-commercial-framework-v2
```

通过标准：

- 输出包含 `Godot full API registry regression passed`，证明 API 来源来自真实 Godot extension API，并生成全量 registry。
- 输出包含 `Godot full API TypeScript facade regression passed`，证明 TS facade、d.ts、稳定 ID 已覆盖全量 API。
- 输出包含 `Godot builtin method facade runtime validation passed`，证明 builtin value method 不只停留在类型声明。
- 输出包含 `Godot MethodBind ptrcall resolver runtime validation passed`，证明 MethodBind resolver 通过真实 Godot headless 验证。
- 输出包含 `Godot commercial benchmark regression passed`，证明 GodotJS/C# 同机 benchmark 证据结构闭合。
- 输出包含 `Mini-game full API ABI sync regression passed`，证明微信/抖音 full API typed/generic ABI 与同一 registry 同步。
- 输出包含 `Commercial fixture full API regression passed`，证明非篮球商业样例使用 generated full API。
- 输出包含 `Full commercial framework final audit regression passed`，证明最终五阶段审计报告由当前证据重新生成并通过断言。

拒收条件：

- 本节失败但继续只看篮球四端表现。
- `docs/project/full-commercial-framework-final-audit.md` 仍绑定旧证据或没有 `autoEvidenceClosed=true`。
- 任何输出把单个 benchmark case 外推成全 API、全项目或 Puerts/Unity 跨引擎整体性能胜负。

自动总门禁拒收条件：

- `validate:commercial-final-closure` 失败。
- `native-v8-target-evidence` 出现在当前最终阻断项。
- `minigame-typed-abi-performance-report` 出现在当前最终阻断项。
- 输出把 fixture 样本宣称为超过 Puerts/GodotJS。

## 4. 高性能热路径验收

执行：

```powershell
npm.cmd run test:high-performance-runtime-commercial
npm.cmd run test:high-performance-runtime-commercial-docs
```

通过标准：

- typed binding generator/source 通过。
- native typed object model 通过。
- native typed binding runtime 通过。
- native JS engine typed callbacks 通过。
- ScriptLanguage typed lifecycle 通过。
- minigame typed ABI 通过。
- native typed binding performance report 通过。
- minigame typed ABI performance report 通过。
- commercial no PAPI hotpath 通过。

重点检查：

```text
Commercial no PAPI hotpath regression passed.
Native typed binding runtime regression passed.
Mini-game typed ABI regression passed.
```

拒收条件：

- 商业入口出现 `papi.object.call/get/set`。
- 默认构建入口出现 `native_godot_papi_dispatcher.cpp`。
- 原生 typed binding 参数路径回退到 `const Variant **args`。
- 报告宣称已经超过 Puerts/GodotJS，但没有同机 benchmark；或把 GodotJS 六个直连 case 外推成全 API/全项目性能胜负。

## 5. 性能报告验收

本节分为两类性能证据：

- 内部 typed 性能门禁：证明当前 typed binding / typed ABI 相比旧 PAPI 或 baseline 路径更快，但不能用于对外声明超过 GodotJS、Puerts 或 C#。
- 真实同机对比：证明 JsBradge、GodotJS、C# 的同机场景样本已经闭合；允许按具体 case 陈述结果，但不能外推为全 API、全项目或 Puerts/Unity 跨引擎胜负。

### 5.1 内部 typed 性能门禁

执行：

```powershell
npm.cmd run test:native-typed-binding-performance-report
npm.cmd run test:minigame-typed-abi-performance-report
```

打开报告：

```powershell
Get-Content .generated-checks\native-typed-binding-performance\native-typed-binding-performance-report.json
Get-Content .generated-checks\minigame-typed-abi-performance\minigame-typed-abi-performance-report.json
```

当前基线应满足：

| 场景 | typed 平均耗时 | baseline 平均耗时 | 期望 |
| --- | ---: | ---: | --- |
| 原生 V8 typed binding | `0.004159 ms` | `0.012319 ms` | typed 更快 |
| 微信 typed ABI | `0.018478 ms` | `0.046638 ms` | typed 更快 |
| 抖音 typed ABI | `0.017478 ms` | `0.044638 ms` | typed 更快 |

通过标准：

- `finalExternalPerformanceClaimAllowed=false`，因为这两个报告是内部 typed 对 baseline 的门禁，不是 GodotJS/Puerts/C# 同机外部性能声明。
- `dispatcherBackend=native-typed-binding` 或 `dispatcherBackend=web-wasm-typed-abi`。
- `typed.avgDispatchMs < baselinePapi.avgDispatchMs`。
- `sourceCommit` 等于当前 `HEAD`。

拒收条件：

- 性能报告把 fixture 样本当成 Puerts/GodotJS 同机胜负，或把 GodotJS 直连六个核心 case 泛化成全 API/全项目性能胜负。
- typed 耗时不小于 baseline。
- 报告绑定旧提交。

### 5.2 GodotJS/C# 真实同机对比

执行：

```powershell
npm.cmd run test:godot-commercial-benchmark
```

打开报告：

```powershell
Get-Content .generated\godot-commercial-benchmark\comparison.json
```

通过标准：

- `sampleSource=same-device-benchmark`。
- `externalPerformanceClaimAllowed=true`。
- `hasFixtureSample=false`。
- `blockers=[]`。
- JsBradge、GodotJS、C# 三个 runner 均为真实样本。
- 六个核心 case 都存在：`object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback`。
- `sourceCommit` 等于当前 `HEAD`。
- 允许存在 `godot-patch-version-mismatch` warning，前提是 `sameGodotMajorMinor=true` 且报告没有 blocker。

拒收条件：

- 缺少 JsBradge、GodotJS 或 C# 任一真实样本。
- 使用 fixture 样本。
- 任一核心 case 缺失或不可比较。
- 把单个 case 的结果外推为全 API、全项目、跨引擎整体胜负。

### 5.3 GodotJS 直连 benchmark

执行：

```powershell
npm.cmd run test:godotjs-direct-benchmark
```

打开报告：

```powershell
Get-Content .generated-checks\godotjs-direct-benchmark\godotjs-direct-comparison.json
```

通过标准：

- `finalGodotJsDirectComparisonClosed=true`。
- `finalGodotJsPerformanceClaimAllowed=true`。
- `summary.totalCoreScenarios=6`。
- `summary.comparableScenarios=6`。
- `summary.jsbradgeNotSlowerScenarios=6`。
- `blockers=[]`。
- 六个核心 case 都存在：`object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback`。

拒收条件：

- 缺少 `builtin_vector_method` 或任一核心 case。
- `finalGodotJsPerformanceClaimAllowed=false`。
- 把本节结论写成“JsBradge 全 API/全项目整体超过 GodotJS”。

## 6. Godot 编辑器验收

打开工程：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo
```

打开场景：

```text
godot-js-bridge-demo/scenes/basketball/basketball_demo.tscn
```

人工操作：

1. 打开工程，观察是否有 GDExtension 或脚本加载阻断错误。
2. 打开篮球场景，确认能看到篮球、球场、篮框、摄像机画面。
3. 运行场景。
4. 点击窗口或触摸窗口。
5. 多次发球，观察新球控制逻辑。

通过标准：

- 工程打开不崩溃。
- 篮球场景不是黑屏。
- 点击后篮球朝篮框方向发射。
- 球发出后再次点击应进入新一轮发射，不应持续操控空中旧球。
- 控制台没有 JS runtime 崩溃、bundle 缺失、ScriptLanguage 初始化失败。

辅助自动门禁：

执行下面命令前先关闭 Godot 编辑器窗口。该命令链会重新导出 Windows/Android 包；Windows 会锁住已加载的 GDExtension DLL，编辑器打开时可能触发 `jsbradge_runtime.dll` 热加载失败。命令会重新生成 Web/微信/抖音资源，预计耗时 3 到 5 分钟，不要和微信/抖音打包命令并行执行。

```powershell
npm.cmd run test:native-ts-script-slot-commercial-acceptance
npm.cmd run test:godot-editor-commercial-authoring-flow
```

拒收条件：

- TS/JS 脚本不能作为 Godot Script 资源挂载。
- Inspector exports 不可见。
- 运行依赖 GDScript 业务兜底，而不是 TS 业务脚本。

## 7. 微信小游戏验收

构建或复验包：

```powershell
npm.cmd run test:wechat-minigame-package
```

微信开发者工具打开目录：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\wechatgame
```

检查 manifest：

```powershell
node -e "const m=require('./godot-js-bridge-demo/build/wechatgame/jsbradge.package.json'); console.log(JSON.stringify(m.runtimeBackend,null,2)); console.log(JSON.stringify(m.commercialManifest,null,2));"
```

人工操作：

1. 清缓存后打开微信开发者工具项目。
2. 等待 Godot WebGL 画面出现。
3. 点击画面。
4. 多次点击，观察篮球发射。
5. 查看控制台日志。
6. 如需人工确认 runtime 内部 typed ABI 状态，在 Console 执行：

```javascript
(() => {
  const roots = [globalThis, typeof window !== "undefined" ? window : null, typeof GameGlobal !== "undefined" ? GameGlobal : null].filter(Boolean);
  return roots.map((root, index) => ({
    index,
    hasTypedDispatcher: Boolean(root.__jsbradgeGodotTypedDispatcher),
    typedAbiSmoke: root.__jsbradgeTypedAbiSmoke,
    typedAbiLogs: (root.__jsbradgeRuntimeLogs || []).filter(entry => String(entry.source || "").includes("typed-abi"))
  }));
})()
```

通过标准：

- 篮球场景可见，不是黑屏。
- 点击可发球。
- 发球方向朝篮框。
- 普通人工运行时 Console 可见 Godot 侧 typed ABI dispatcher 注册日志，例如 `web_wasm_typed_abi_dispatcher_registered`。
- `typed-abi-smoke-passed` 属于第 4 节高性能热路径门禁或运行时证据采集信号；普通人工运行为了避免自动修改篮球玩法状态，允许 `__jsbradgeTypedAbiSmoke.status` 为 `skipped` 且 `reason` 为 `manual-commercial-runtime`。
- manifest 中 runtime 后端是微信宿主 JSVM。
- 小游戏侧没有承载篮球业务重写。

拒收条件：

- 点击无响应。
- 黑屏或白屏。
- 控制台出现 wasm 初始化失败、remote asset 缺失、typed ABI smoke 失败。
- 第 4 节高性能热路径门禁未通过，或运行时证据采集缺少 `typed-abi-smoke-passed`。
- 只有小游戏 JS 侧业务重绘，没有 Godot WebGL direct。

## 8. 抖音小游戏验收

构建或复验包：

```powershell
npm.cmd run test:douyin-minigame-package
```

抖音开发者工具打开目录：

```text
E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\douyingame
```

检查 manifest：

```powershell
node -e "const m=require('./godot-js-bridge-demo/build/douyingame/jsbradge.package.json'); console.log(JSON.stringify(m.runtimeBackend,null,2)); console.log(JSON.stringify(m.commercialManifest,null,2));"
```

人工操作：

1. 打开抖音开发者工具项目。
2. 确认 AppID 使用你的抖音小游戏 AppID。
3. 等待 Godot WebGL 画面出现。
4. 点击或触摸画面。
5. 多次发球。
6. 查看控制台日志。

通过标准：

- 篮球场景可见，不是白屏。
- 点击或触摸可发球。
- 发球方向朝篮框。
- 控制台包含 `dispatcherBackend=web-wasm-typed-abi`。
- 控制台包含 `typed-abi-smoke-passed`。
- 普通验收时 Console 不应持续刷 `godot-render-diagnostic` / `webgl.commit_frame` 逐帧诊断日志；逐帧诊断只允许在显式 debug 或证据采集链路中使用。
- manifest 中 runtime 后端是抖音宿主 JSVM。

拒收条件：

- 白屏。
- 点击无响应。
- 发球方向稳定错误。
- 抖音包误用微信 AppID 或微信目录资源。
- 控制台没有 typed ABI smoke。
- Console 持续刷 `godot-render-diagnostic` / `webgl.commit_frame` 逐帧日志。

## 9. Windows QuickJS-ng 默认包验收

说明：

- Windows/Android/V8 构建或证据采集命令会先执行 native artifact 新鲜度门禁。
- 如果出现 `native_runtime_artifact_stale:*`，说明 DLL/SO 旧于 `native/jsbradge_runtime` 源码，不能继续验收，也不应通过清缓存解决。
- 处理方式是重编对应 `native/jsbradge_runtime` artifact 后重新执行本节命令。

构建或复验：

```powershell
npm.cmd run test:godot-windows-embedded-export
```

运行：

```powershell
.\godot-js-bridge-demo\build\windows-embedded-js\JsBradge.exe
```

通过标准：

- Windows 程序能打开。
- 篮球场景可见。
- 点击可发球。
- 默认 runtime 是 QuickJS-ng，不是误打 V8。
- 没有启动即崩溃。

拒收条件：

- 打开崩溃。
- 篮球场景不是默认验收场景。
- 点击无响应。
- 默认包误用了 V8 变体。

## 10. Android QuickJS-ng 默认 APK 验收

构建或复验：

```powershell
npm.cmd run test:godot-android-embedded-export
```

安装：

```powershell
adb install -r .\godot-js-bridge-demo\build\android-embedded-js\JsBradge.apk
```

人工操作：

1. 在真机或模拟器启动 APK。
2. 观察篮球场景。
3. 触摸发球。
4. 多次触摸。

通过标准：

- APK 可安装。
- APK 可启动。
- 篮球场景可见。
- 触摸可发球。
- 默认 runtime 是 QuickJS-ng。

拒收条件：

- APK 安装失败且不是设备签名/存储问题。
- 启动崩溃。
- 触摸无响应。
- 默认包误用了 V8 变体。

## 11. Windows V8 目标证据验收

重新采集 Windows V8 证据：

```powershell
npm.cmd run collect:native-v8-windows-target-evidence
npm.cmd run validate:native-v8-target-evidence
```

查看证据：

```powershell
Get-Content .generated-checks\native-v8-target-evidence\input\windows.json
Get-Content .generated-checks\native-v8-target-evidence\input\logs\windows-v8-startup.log
```

通过标准：

- `platform=windows`。
- `runtimeBackend.engine=v8`。
- `dispatcherBackend=native-typed-binding`。
- `tsDispatchSmoke.ok=true`。
- `typedBindingSmoke.ok=true`。
- `typedBindingSmoke.dispatcherContract=native-typed-binding`。
- `sourceAudit.sourceCommit` 等于当前 `HEAD`。

拒收条件：

- V8 证据绑定旧提交。
- runtime 后端不是 V8。
- dispatcher 不是 `native-typed-binding`。
- typed binding smoke 缺失。

## 12. Android V8 目标证据验收

确认设备：

```powershell
adb connect 127.0.0.1:16384
adb devices
adb -s 127.0.0.1:16384 shell getprop ro.product.cpu.abi
```

采集 Android V8 证据：

```powershell
npm.cmd run collect:native-v8-android-device-evidence -- --serial 127.0.0.1:16384 --target-architecture x86_64 --output-dir .generated-checks/native-v8-target-evidence/input --logcat-attempts 240 --logcat-delay-ms 1000 --install-timeout-ms 900000
npm.cmd run validate:native-v8-target-evidence
npm.cmd run validate:native-v8-target-evidence-closed
```

查看证据：

```powershell
Get-Content .generated-checks\native-v8-target-evidence\input\android.json
Get-Content .generated-checks\native-v8-target-evidence\input\logs\android-v8-startup.log
```

通过标准：

- `targetDevice.primaryAbi=x86_64`。
- `runtimeBackend.engine=v8`。
- `dispatcherBackend=native-typed-binding`。
- `tsDispatchSmoke.ok=true`。
- `typedBindingSmoke.ok=true`。
- APK 内 `lib/x86_64/libjsbradge_runtime.so` 与 runtime artifact hash 匹配。
- `sourceAudit.sourceCommit` 等于当前 `HEAD`。

如果采集失败：

- `adb install failed`：先检查设备是否仍是 `device`，再重试 `adb connect 127.0.0.1:16384`。
- `offline`：重启 MuMu 或目标模拟器，打开 ADB 调试后重试。
- `primaryAbi` 不是 `x86_64`：不能作为当前 Android V8 证据验收。

拒收条件：

- 用 arm64 真机伪装成本轮 Android V8 x86_64 证据。
- 用 QuickJS APK 当 V8 APK 验收。
- 手写 `android.json` 或启动日志。

## 13. TS 业务归属和无重写验收

检查业务源码：

```powershell
Get-Content sample-game\puerts-basketball\JSGameManager.ts
Get-Content sample-game\puerts-basketball\JSBallBehaviour.ts
```

检查小游戏资源：

```powershell
Get-ChildItem godot-js-bridge-demo\build\wechatgame\puerts_minigame_js_resources
Get-ChildItem godot-js-bridge-demo\build\douyingame\puerts_minigame_js_resources
```

检查禁止项：

```powershell
npm.cmd run test:commercial-no-papi-hotpath
```

通过标准：

- 篮球业务入口来自 TS。
- 微信/抖音资源中有 TS bundle 产物。
- 小游戏 adapter 只做平台适配和 typed ABI，不写篮球业务重绘。
- no-PAPI hotpath 门禁通过。

拒收条件：

- 发现小游戏侧单独写了篮球业务主逻辑。
- 发现商业路径依赖 `papi.object.call/get/set`。
- 发现默认构建编译 `native_godot_papi_dispatcher.cpp`。

## 14. 包体积验收

执行：

```powershell
npm.cmd run test:commercial-package-size-report
Get-Content .generated-checks\commercial-package-size\commercial-package-size-report.json
```

当前基线以 `.generated-checks/commercial-package-size/commercial-package-size-report.json` 为准：

| 字段 | 验收含义 |
| --- | --- |
| `android.quickjs.apkBytes` | Android QuickJS 默认 runtime APK 体积必须大于 0 |
| `android.v8.apkBytes` | Android V8 可选 runtime APK 体积必须大于 0 |
| `android.quickjs.nativeRuntimeBytes` | QuickJS runtime artifact 体积必须大于 0 |
| `android.v8.nativeRuntimeBytes` | V8 runtime artifact 体积必须大于 0 |
| `android.comparison.runtimeByteDelta` | 必须等于 `V8 runtime - QuickJS runtime` 的真实字节差值 |
| `android.comparison.apkByteDelta` | 必须等于 `V8 APK - QuickJS APK` 的真实字节差值 |

通过标准：

- QuickJS 是默认原生 runtime 策略。
- V8 是可选高性能策略。
- 包体积大小关系必须来自 `android.comparison`，不能假设 V8 或 QuickJS 必然更大。
- 小游戏平台不打入 QuickJS/V8/JSC 原生 runtime。

拒收条件：

- 默认 Android 包误打 V8，导致包体积异常。
- 小游戏包包含原生 JS runtime artifact。

## 15. 最终闭合确认

完成所有人工验收后执行：

```powershell
npm.cmd run validate:commercial-final-evidence-package
npm.cmd run validate:commercial-final-closure
npm.cmd run test:commercial-final-current-state
```

通过标准：

- 最终商业证据包已闭合。
- 最终商业闭合已就绪。
- 当前状态门禁通过。
- 工作区保持干净。

检查工作区：

```powershell
git status --short --branch
```

拒收条件：

- 最终报告显示 `finalBlockers` 非空。
- 当前状态门禁失败。
- 工作区有未解释的修改。

## 16. 出问题时给我的信息

如果任一项失败，请按下面格式发我，不需要再截图一堆无关窗口：

```text
失败章节：
执行命令：
完整错误输出：
截图：
是否清缓存/重启工具：
是否重新构建：
当前 git log -1：
当前 git status --short --branch：
```

平台问题请补充：

| 平台 | 需要补充 |
| --- | --- |
| 微信 | 控制台第一屏错误、`godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` |
| 抖音 | 控制台第一屏错误、AppID、`godot-js-bridge-demo/build/douyingame/jsbradge.package.json` |
| Windows | exe 路径、启动日志、是否默认 QuickJS 还是 V8 |
| Android QuickJS | APK 路径、设备型号、`adb logcat` 关键错误 |
| Android V8 | `adb devices`、`ro.product.cpu.abi`、`android-v8-startup.log`、`android.json` |

## 17. 最终验收结论模板

全部通过后可以记录：

```text
Godot 编辑器：通过
微信小游戏：通过
抖音小游戏：通过
Windows QuickJS-ng：通过
Android QuickJS-ng：通过
Windows V8 target evidence：通过
Android V8 target evidence：通过
typed binding / typed ABI 高性能门禁：通过
no-PAPI 商业热路径：通过
最终商业闭合门禁：通过

本轮不验收：iOS/macOS/JSC/Node.js 目标运行、Puerts/Unity 跨引擎性能胜负；GodotJS 只验收直连六个核心桥接 case：`object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback`。
结论：除上述延期项外，当前 JsBradge 可进入最终商业验收通过状态。
```
