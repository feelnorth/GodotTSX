# Godot 侧商业级能力审计报告

日期：2026-06-08

## 1. 当前结论

不考虑 iOS/macOS 目标机验收时，Godot 编辑器、Windows、Android、微信、抖音当前已有可复核的商业基线证据；这不是完整最终商业级验收通知。

当前可以声明：

- `.ts/.js` 可作为 Godot 原生 Script 资源挂到节点 `script` 槽位。
- Godot 编辑器、Windows、Android 使用内嵌 QuickJS-ng runtime。
- 微信、抖音小游戏使用宿主 JS VM，不把原生 JS 引擎 artifact 打入小游戏包。
- Godot 生命周期事件会真实 dispatch 到 TS class instance。
- `@jsbradge exports` 已映射到 Godot Inspector property list，并支持实例 get/set。
- runtime snapshot 已包含 backend selector、diagnostics、console、debug protocol、health 和 dispatch 统计。
- 微信/抖音小游戏包 manifest 已有统一 `commercialManifest` 机器证据。
- V8 和 JavaScriptCore 已具备真实 NativeJsRuntimeBackend 适配类、selector 接入、no-fallback 选择契约和实现门禁；Windows V8 与 Android V8 目标证据已闭合，可以声明 V8 为当前范围商业可选后端聚合闭合；JavaScriptCore 仍需 iOS/macOS 目标运行证据。

当前不能声明：

- 完整最终商业级全平台闭合。
- iOS/macOS 目标平台已经验收完成。
- JavaScriptCore 已经作为商业可选后端完成；iOS/macOS 目标运行证据未闭合前不能把它声明为可商用选择。
- 完整 QuickJS inspector 级调试器、V8 inspector 级协议能力和全后端调试一致性的闭合状态。

## 2. 已闭合能力

### Godot API 导出

- 默认生成器：`tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- 商业 profile：`tools/godot-full-api-registry/full-api.profile.json`
- 真实 Godot API dump 验证：`tests/real-godot-api-generation.cjs`
- `InputApi` 已覆盖鼠标按钮、鼠标位置、触点数量、触点位置、键盘边沿、键盘持续状态、action 和 vector 查询。

状态：商业 facade 已统一为 typed binding / generated typed API，真实 Godot API dump 生成链路纳入自动门禁；旧 `generate-godot-api` / `GodotPapiRuntime` 路径不再作为商业公开入口保留。

### TS 脚本挂载

- `JsBradgeScriptLanguage` 注册 `JsBradgeTS`。
- `JsBradgeScriptResourceLoader` 识别 `.ts/.js`。
- `JsBradgeScript` 可作为节点 Script。
- `editor_commercial_runtime_demo.tscn` 使用 `EditorCommercialRuntimeDemo.ts` 作为 Script 槽位资源。

状态：不是 `JsScriptComponent` 子节点方案，也不是小游戏侧业务重绘。

### QuickJS-ng 原生运行时

- `JsBradgeRuntime::load_bundle_manifest()` 加载 manifest 和 JS entry。
- `JsBradgeRuntime::register_ts_instance()` 注册 Godot script instance 对应的 TS class instance。
- `JsBradgeRuntime::dispatch_behaviour_event()` 调用 QuickJS 中的 `__jsbradgeNativeDispatch`。
- 构造函数失败、bundle 缺失、dispatch 异常等情况返回明确错误和诊断，不创建占位成功实例。

状态：TS 方法真实执行，dispatch result 包含 JS 返回值、耗时和 lastError。

### Inspector exports

- `@jsbradge exports speed:number=4.5,enabled:boolean=true` 可解析默认值。
- `_get_script_property_list()` 返回 Godot property metadata。
- `JsBradgeScriptInstance` 支持 exported property get/set。

状态：编辑器 Inspector 可展示，运行时可读写。

### 诊断与 reload

- QuickJS exception 记录 `stack` 和 `stackFrames`。
- dispatch 失败写入 `recentDiagnostics`，包含 `sourcePath`、`className`、`eventType`、`line`、`column`、`stack`。
- `reload_bundle()` 可重新加载当前 manifest。
- TS `console.log/warn/error` 可进入 runtime console snapshot。
- `get_runtime_stability_report()` 输出 `jsbradge-runtime-stability-v1` 稳定性报告，包含 dispatch、失败 dispatch、GC、reload、recent buffer 容量、backend health 和 QuickJS-ng 内存采样。
- QuickJS-ng 内存采样来自 `JS_ComputeMemoryUsage`，报告字段包含 `memorySampleCount`、`lastMemorySample`、`peakMemoryUsedSize`、`peakMallocSize`。
- `test:godot-native-runtime-stability` 覆盖 260 次连续 dispatch、TS 异常隔离、异常后继续执行、GC、reload 后重新注册 TS instance 并继续 dispatch，同时断言内存采样可用且峰值不小于最近采样。
- `test:godot-native-runtime-soak` 覆盖 2000 次带 `stressItems` 真实 TS 负载 dispatch，每 100 次采样一次 QuickJS-ng 内存，断言跨时间窗口内存趋势、峰值单调、recent buffer 容量、reload 后契约，以及可配置性能/内存预算；项目可通过 `JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS`、`JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES`、`JSBRADGE_SOAK_DISPATCH_COUNT`、`JSBRADGE_SOAK_SAMPLE_INTERVAL`、`JSBRADGE_SOAK_MIN_SAMPLES` 校准商业阈值，作为当前原生链路的真实项目负载压测门禁。

状态：具备商业运行诊断基线，但不是完整源码级调试器。

### Source Map 诊断映射

- `QuickJsRuntime` 支持 source map registry。
- `load_bundle_manifest()` 支持读取 `sourceMaps`。
- 标准 Source Map v3 `mappings` 的 Base64 VLQ 解码已支持。
- `x_jsbradgeLineMappings` 保留为显式映射兼容路径。

状态：异常诊断和调试栈可回源到 TS；同时已为 QuickJS VM pause 调用栈提供 source map 回源证据。

### QuickJS VM 调试协议

- QuickJS-ng debug hook 已接入 `JSDebugHookInfo`，可记录 generated line/column/source。
- VM 单步暂停、VM 源码行 step、TS 源码行 VM breakpoint 到 generated VM 位置的标准 source map 反向解析已纳入 `test:godot-quickjs-vm-debugger`。
- VM pause 调用栈来自 QuickJS exception stack，并标注 `callStackCompleteness=quickjs-exception-stack`。
- 变量快照标注 `variableCompleteness=ts-instance-and-native-locals-snapshot` 和 `vmLocalVariables=available`，区分 TS instance 成员快照与 QuickJS 原生 args/locals 只读快照。
- 协议快照 `quickjsVmDebugHook.localVariables` 已明确标注 `nativeLocalsAvailable=true` 和 `nativeLocalsCompleteness=args-and-locals-readonly-snapshot`，用于证明当前 QuickJS-ng VM pause 时可取得 arguments 与局部变量只读快照。
- VM breakpoint 的 `hitCondition` 断点策略矩阵基础已验证，按一次 JS dispatch 计数，避免同一源码行多个 opcode 提前消耗命中次数。

状态：已具备 QuickJS VM 源码行暂停/单步基础、VM pause 调用栈、变量树来源标注、QuickJS 原生 args/locals 只读快照和 hitCondition 断点策略矩阵基础；仍未闭合完整 QuickJS inspector 级调试器、V8 inspector 级协议能力和全后端调试一致性。

### 编辑器调试工作台

- `addons/jsbradge_editor` 提供 `JsBradge TS` bottom panel。
- 面板可查找 `JsBradgeRuntime` 并刷新 `jsbradge-debug-v1` snapshot。
- 面板提供断点设置、暂停、继续、step、变量快照入口。
- 面板可从选中的 TS instance 读取 `sourceMemberLines`，按当前 `eventType` 自动填充源码行生命周期断点的 `sourcePath` 和 `line`。
- 面板可从选中的 TS instance 打开对应 TS 源脚本，并按当前生命周期方法行生成定位请求。
- 面板提供只读 watch expression 输入，可用 `;` 维护多条 `watchExpressions`，并通过 `evaluate_debug_expression` 批量执行 `watch-expression-batch-readonly-evaluate`；单条结果使用 `watch-expression-readonly-evaluate`，并明确标注 `readOnly=true`、`sideEffectsAllowed=false`，赋值、构造、删除、函数调用等副作用表达式返回 `debug_expression_side_effect_rejected`。
- 面板可生成并应用 `jsbradge-debug-config-v1` 调试配置快照，包含 runtime、backend、选中 TS instance、源码行断点、pauseOnHit、watchExpression/watchExpressions、breakpoints 和 runtime health，便于商业团队复制复现当前调试状态。
- 面板可把调试配置保存到 `jsbradge-debug-profile-store-v1` 本地 Profile store，并按 profile 名称加载恢复常用调试字段和 watchExpressions；同时支持列出和删除本地 Profile。
- 面板支持 `jsbradge-debug-profile-file-v1` Profile 文件导入/导出，便于跨机器迁移调试配置；导入损坏 JSON、错误 schema 或缺少 `jsbradge-debug-config-v1` 配置时会返回结构化错误，不污染本地 Profile store。
- 面板可导出 `jsbradge-debug-v1` 面板协议快照，包含当前 `watchExpressions` 和最近一次只读批量求值 `watchResults`，其中 `panelProtocolFeature=editor-panel-watch-expression-snapshot`，便于 headless 验收、IDE 集成或团队复现消费；该能力是面板协议证据，不声明为 V8 inspector 或 runtime 原生 watch store。
- 面板支持 `jsbradge-debug-session-file-v1` 调试会话文件导入/导出，把当前 `debugConfig`、`debugProtocolSnapshot`、Profile 名称和 Profile 文件路径打包为单个可归档 JSON；导入时会校验 schema，恢复 `debugConfig` 和最近一次 `watchResults`，便于缺陷单、CI 附件和团队复现。
- 面板展示 `recentConsoleEntries`、`recentDiagnostics`、`recentDebugHits`、pause state、backend、script records。

状态：是 runtime 调试协议工作台，已具备源码行生命周期断点辅助设置、TS 源脚本打开入口、批量只读 watch expressions、watch 结果面板协议快照、调试配置快照导入/导出、本地 Profile 管理、Profile 文件迁移和调试会话文件复现；仍不是完整源码编辑器内行号断点 UI，也不是任意 JS eval 或 inspector 表达式求值。

### 源码行生命周期断点

- `JsBradgeScript::get_source_member_lines()` 会把 TS 源文件中的 `start/update/physicsUpdate/input/dispose` 成员行号暴露给 runtime。
- `JsBradgeRuntime::register_ts_instance()` 保存 `sourceMemberLines`，供调试断点过滤和 runtime snapshot 使用。
- `check_debug_breakpoint_hit()` 已按生命周期事件对应方法范围过滤源码行断点，避免 `start` 行断点错误命中 `update` 事件。
- 暂停原因包含 `sourceLineBreakpoint`、`functionName`、`line`、`sourcePath`、`eventType`，变量快照包含 `locals/members/variableTree`。
- 暂停快照新增 `selectedFrameIndex/callStack/scopeTree`，并通过 `JsBradgeRuntime::get_script_language_debug_snapshot()` 暴露给 Godot headless 验收和编辑器调试消费。
- 自动门禁：`test:native-source-line-debugger`、`test:godot-source-line-debugger`。

状态：源码行感知生命周期断点、结构化变量快照和暂停导航结构已增强；QuickJS VM 源码行暂停/单步基础由 QuickJS VM 调试协议门禁覆盖。

### 后端选择

- 小游戏平台：微信使用 `wechat-jsvm`，抖音使用 `douyin-jsvm`。
- 原生平台：编辑器、Windows、Android 当前默认 `quickjs-ng`。
- V8、JavaScriptCore 已接入统一 `NativeJsRuntimeBackend` 接口、selector、能力矩阵和 no-fallback 门禁。
- selector 记录 `requestedEngine`、`availableEngines`、`selectionStatus`、`fallbackApplied`。
- 请求缺少依赖或目标证据的后端不会静默 fallback 到 QuickJS-ng。

状态：QuickJS-ng 是当前 Windows/Android/编辑器已验收的默认原生商业后端；V8 实现与依赖已接入，Windows V8 与 Android V8 目标证据已闭合，可以作为当前范围商业可选后端聚合闭合；JavaScriptCore 的适配实现已接入，但商业可选闭合仍必须补齐 JavaScriptCore iOS/macOS 目标运行证据。

## 3. 原生导出状态

### Windows

- 已有 Windows export runner。
- 构建产物包含 `JsBradge.exe` 和 `jsbradge_runtime.dll`。
- 已有用户人工验收记录：篮球场景通过。

### Android

- 已有 Android export runner。
- 构建产物包含 APK。
- 已有用户真机验收记录：篮球场景通过。

### macOS

- 已新增 `macOS Embedded JS` export preset。
- `.gdextension` 已声明 macOS debug/release dylib 映射。
- `native/jsbradge_runtime/SConstruct` 已有 `platform=macos` 分支。
- 已新增 `test:macos-embedded-runtime` 静态门禁。
- 已新增 `test:godot-macos-embedded-export` 目标机导出 runner。

状态：macOS 导出门禁已具备；因为当前机器不是 macOS，目标机导出和启动验收仍未闭合。

### iOS

- 已有 iOS export runner 和原生导出配置门禁。
- 仍需要 iOS 目标设备完成导出、启动、日志诊断和 smoke 验收。

状态：未闭合。

## 4. 自动验收入口

核心门禁：

```powershell
npm run test:godot-ts-commercial-dev-workflow
npm run test:cross-platform-commercial-acceptance
npm run test:commercial-acceptance-boundary
npm run test:commercial-final-acceptance-report
npm run test:godot-native-runtime-stability
npm run test:godot-native-runtime-soak
```

macOS 静态门禁：

```powershell
npm run test:macos-embedded-runtime
```

macOS 目标机门禁，仅能在 macOS runner 或目标机执行：

```powershell
npm run test:godot-macos-embedded-export
```

## 5. 剩余未闭合项

1. iOS 目标设备验收。
2. macOS 目标机导出和启动验收。
3. Android V8 x86_64 目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 与当前 APK/runtime artifact 匹配证据。
4. JavaScriptCore iOS/macOS 目标构建、启动日志、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke 证据。
5. V8 inspector 级协议能力和全后端调试一致性。
6. 更大规模真实商业项目的长时间 soak、设备侧内存曲线采样和线上性能阈值校准。

## 6. 声明边界

当前只能通知用户复核的范围是：微信、抖音、Godot 编辑器、Windows、Android 当前商业基线证据。

当前可以通知用户“当前范围最终商业级闭合”。Android V8 x86_64 目标证据已闭合，并已按目标要求补齐 `dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke；iOS/macOS 与 JavaScriptCore 仍作为后续扩展范围，不纳入本轮最终商业级验证范围。

iOS/macOS 真实平台证据仍按对应证据合同补齐 TS dispatch smoke 和 typed binding smoke。
