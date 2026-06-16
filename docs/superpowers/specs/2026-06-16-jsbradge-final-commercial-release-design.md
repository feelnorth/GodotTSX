# JsBradge 最终商业发布方案设计

## 目标

将 JsBradge 推进到可直接发布的完整商业化方案。完成后，项目必须能被清晰地描述为：

- Godot 编辑器、Windows、Android、iOS、macOS 使用内嵌 JS runtime。
- 微信、抖音等小游戏平台使用平台宿主 JSVM，不在小游戏侧重写游戏业务逻辑。
- TypeScript 是游戏业务脚本主路径，可挂载到 Godot 节点并参与编辑器、导出、调试、运行时热更新和性能验收。
- 原生平台主路径为 `TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> Native Godot PAPI Dispatcher -> Godot`。
- 小游戏平台主路径为 `TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct`。
- 最终商业门禁允许声明完整闭合：`finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。

当前基线可以复核，但还不能发布为最终商业版。当前权威报告来自：

- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
- `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.json`
- `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`
- `.generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json`
- `.generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json`

当前结论：

- 已闭合当前商业基线的平台：Godot 编辑器、微信、抖音、Windows、Android。
- 未闭合最终发布：Android V8 target evidence、iOS/macOS JavaScriptCore target evidence、iOS/macOS QuickJS-ng native target evidence、GodotJS 完整开发体验对齐、Puerts 级发布工程化。

## 对标原则

### 对标 Puerts

Puerts 的核心价值不是“把小游戏侧重绘一遍”，而是让 TypeScript/JavaScript 成为引擎内的业务开发语言，并通过成熟的 runtime 选择、宿主语言桥接、调试、性能和工程化流程支撑商业项目。

JsBradge 对标 Puerts 时必须满足：

- 可选 runtime 策略清晰：QuickJS-ng 用于小包体默认原生后端，V8 用于高性能和高级调试，JavaScriptCore 用于 Apple 平台。
- runtime 选择必须 no-fallback。选择 V8 就必须实际启动 V8，不能静默降级到 QuickJS-ng。
- TypeScript 业务逻辑必须在 Godot 节点生命周期中运行，不允许小游戏侧业务重写。
- PAPI 热路径必须走 C++ dispatcher 或 Web/WASM C++ dispatcher，不允许把 GDScript 参考实现当主路径。
- 发布包必须包含版本、依赖、平台、runtime、包体、性能和验收证据。

### 对标 GodotJS

GodotJS 的关键价值是 ScriptLanguage 级接入和 Godot 编辑器开发体验。JsBradge 当前已有 ScriptLanguage 基线，但报告明确显示 `finalGodotJsFullParityClosed=false`。

必须补齐：

- 编辑器 REPL runtime。
- 运行时热重载的真实运行证据。
- V8 inspector 级调试目标证据。
- 多 runtime 后端在真实目标上的启动证据。
- 与 Godot 节点脚本槽位、Inspector、生命周期、source map、诊断面板一致的开发体验。

## 发布级验收定义

最终发布不是“篮球示例可运行”，而是以下全部成立：

1. `npm.cmd run test:commercial-final-current-state` 通过，并且最终报告中 `finalFullPlatformCommercialClosed=true`。
2. `npm.cmd run validate:commercial-final-closure` 通过。
3. Android V8、Windows V8、iOS JSC、macOS JSC、iOS QuickJS-ng、macOS QuickJS-ng 都有目标运行证据。
4. 微信和抖音都有 runtime-observed Web/WASM PAPI 证据，且业务逻辑归属 TypeScript。
5. Godot 编辑器内 TS 脚本挂载、Inspector、生命周期、调试、REPL、热重载都有自动门禁或人工验收步骤。
6. SDK/插件发布包可复现构建，包含文档、示例、版本矩阵、性能报告、包体报告和发布说明。
7. 对外报告明确说明与 Puerts/GodotJS 的能力对比、已达成项、已知边界和平台限制。

## 现有能力

当前已经达到商业基线的能力：

- 微信/抖音小游戏使用宿主 JSVM 和 Godot WebGL direct。
- 小游戏侧不承载篮球业务重写。
- TypeScript 是篮球示例业务脚本归属。
- Godot 编辑器 TS 节点挂载和 ScriptLanguage 基线已闭合。
- Windows/Android QuickJS-ng 当前商业基线已闭合。
- 原生 C++ PAPI dispatcher 已作为主路径。
- Web/WASM C++ dispatcher 已作为小游戏热路径。
- V8、JavaScriptCore、QuickJS-ng 后端代码级实现已存在。
- Windows V8 目标证据已闭合。

这些能力只能支撑“当前商业基线可复核”，不能支撑“完整商业发布版完成”。

## 剩余差距

### P0：最终证据闭环

必须关闭所有最终证据阻断项。

1. Android V8 target evidence
   - 现状：V8 APK 已可在真机人工运行，但门禁还没有 Android V8 目标证据包。
   - 需要：支持 adb 自动采集和无 adb 线的离线证据导入。
   - 证据必须包含：APK hash、APK 内 `lib/arm64-v8a/libjsbradge_runtime.so` hash、runtime artifact hash、`runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-cpp`、TS dispatch smoke、PAPI dispatch smoke、设备 ABI、native bridge 状态。

2. iOS/macOS JavaScriptCore target evidence
   - 现状：JavaScriptCore 适配和静态门禁存在，真实目标证据缺失。
   - 需要：Apple runner 或目标机采集 iOS/macOS JSC 构建、启动、日志、TS dispatch、PAPI dispatch。

3. iOS/macOS QuickJS-ng native target evidence
   - 现状：Windows/Android QuickJS-ng 已闭合，Apple 目标证据缺失。
   - 需要：Apple runner 或目标机采集 iOS/macOS QuickJS-ng 构建、启动、日志、TS dispatch、PAPI dispatch。

### P1：GodotJS 开发体验闭环

必须把 ScriptLanguage 基线推进到 GodotJS 级开发体验。

1. 编辑器 REPL runtime
   - 编辑器内可执行 TS/JS 片段。
   - 能访问当前选中节点、场景树和 PAPI。
   - 输出 console、错误堆栈和 source map 定位。

2. 热重载 runtime observed
   - 修改 TS 文件后，不重启编辑器即可重新加载脚本。
   - 保留可控状态或明确重建策略。
   - 有自动门禁或 headless 运行证据证明热重载真的发生。

3. V8 inspector 目标证据
   - V8 后端启动时能暴露 inspector 调试能力。
   - 支持断点、step、console、异常暂停和 source map。
   - 有目标运行日志证明不是 QuickJS 调试协议伪装。

4. 多后端切换证据
   - QuickJS-ng、V8、JavaScriptCore 的选择、构建、启动、日志、失败诊断一致。
   - runtime 选择无静默 fallback。

### P2：Puerts 级 SDK 产品化

必须把工程从“项目内可用”整理为“可发布 SDK/插件”。

1. 发布包结构
   - Godot 插件包。
   - 原生 runtime 预编译包。
   - 小游戏导出模板/适配器包。
   - 示例工程包。
   - 调试工具和证据采集工具包。

2. 版本与依赖
   - Godot 版本矩阵。
   - Android NDK、iOS/macOS Xcode、V8 SDK、QuickJS-ng、JavaScriptCore 依赖矩阵。
   - 微信/抖音开发者工具版本说明。

3. API 文档
   - TS 脚本生命周期。
   - Godot PAPI。
   - 节点挂载、Inspector export、信号、资源、输入、计时器、网络、存储、日志。
   - runtime 选择和构建参数。

4. 示例工程
   - 篮球 3D 示例作为跨平台验收工程。
   - 最小 TS 节点脚本示例。
   - REPL/热重载/调试示例。
   - 微信/抖音发布示例。

5. 错误码和日志
   - 启动摘要。
   - runtime 后端选择日志。
   - bridge/PAPI 调用错误。
   - 资源缺失、脚本编译失败、source map 缺失、fallback 被拒绝。
   - 日志等级、过滤和导出规则。

### P3：性能与包体商业指标

必须给出可以对外解释的性能和包体数据。

1. 原生 PAPI 性能
   - QuickJS-ng、V8、JavaScriptCore 分别记录 dispatch 耗时、内存、GC、reload、异常成本。
   - 与 GDScript 参考路径、C++ 直调路径形成可解释对比。

2. 小游戏 Web/WASM 性能
   - 微信/抖音分别记录 `papi.node.get`、输入、场景加载、首帧、内存。
   - 不允许用静态包检查替代 runtime-observed 数据。

3. 包体策略
   - QuickJS-ng 默认小包。
   - V8 高性能/调试包。
   - JSC Apple 系统 runtime 包。
   - Godot export template 裁剪建议。
   - Android ABI 分包策略。

### P4：最终发布验收

必须生成最终发布报告，并允许用户按文档逐项验收。

发布报告必须包含：

- 当前提交 hash。
- 所有平台 artifact hash。
- runtime 后端矩阵。
- 自动门禁清单。
- 人工验收清单。
- Puerts 对标矩阵。
- GodotJS 对标矩阵。
- 性能与包体数据。
- 已知限制。
- 发布包路径。
- `finalFullPlatformCommercialClosed=true` 证据。

## 实施顺序

推荐顺序：

1. P0-A：Android V8 证据采集闭环，优先支持无 adb 线的离线导入。
2. P0-B：Apple runner 证据闭环，覆盖 iOS/macOS JSC 与 QuickJS-ng。
3. P1-A：编辑器 REPL runtime。
4. P1-B：热重载 runtime observed。
5. P1-C：V8 inspector 目标证据。
6. P2：SDK 发布包和文档。
7. P3：性能与包体报告。
8. P4：最终发布验收报告。

这个顺序的理由：

- 先关闭最终证据阻断项，避免继续堆功能但最终报告仍然不允许发布。
- 再补开发体验，保证对标 GodotJS 不是口头对齐。
- 最后做 SDK 产品化和性能文档，保证交付物能直接发布。

## 验收命令

最终发布前必须通过：

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

分项必须通过：

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
npm.cmd run validate:native-jsc-target-evidence-closed
npm.cmd run validate:native-target-platform-evidence-closed
npm.cmd run test:native-script-language-commercial-report
npm.cmd run test:web-wasm-papi-performance-report
npm.cmd run test:native-papi-performance-report
```

如果某个平台没有真实设备或 runner，不能把该平台标记为最终闭合。只能生成待验收交接包。

## 发布声明规则

允许声明：

- 当前 Godot 编辑器、微信、抖音、Windows、Android 商业基线可复核。
- QuickJS-ng 当前原生默认后端已闭合 Windows/Android 基线。
- V8 Windows target evidence 已闭合。

禁止声明：

- 禁止在 Android V8 target evidence 未闭合前声明 V8 Android 商业可选后端完整闭合。
- 禁止在 iOS/macOS evidence 未闭合前声明 Apple 平台最终商业发布。
- 禁止在 `finalGodotJsFullParityClosed=false` 时声明已完整对齐 GodotJS。
- 禁止在 `finalFullPlatformCommercialClosed=false` 时通知最终商业验收。

## 自检

- 无占位项：本文没有未决占位、未定义任务或空泛后续补充。
- 范围一致：目标保持“可直接发布的完整商业化方案”，没有缩小为篮球示例或当前基线。
- 证据优先：每个发布声明都绑定目标报告、运行日志或门禁。
- 对标明确：Puerts 对标聚焦 runtime、桥接、调试、性能和产品化；GodotJS 对标聚焦 ScriptLanguage、REPL、热重载、Inspector 调试和多后端目标证据。
