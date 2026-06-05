# Godot 侧商业级能力审计报告

日期：2026-06-04

## 1. 当前结论

不考虑 iOS/macOS 设备验收时，Godot 侧编辑器/Windows/Android 的 TS 商业开发链路已经达到“商业化基线可验收”：

- `.ts/.js` 可以作为 Godot 原生 Script 资源挂到节点 script 槽位。
- 原生 QuickJS-ng runtime 已加载 bundle manifest 和 JS entry。
- Godot 生命周期已真实 dispatch 到 TS class instance 方法，不再返回 `native_runtime_scaffold`。
- `@jsbradge exports` 已映射为 Godot Inspector property list，并支持实例 get/set。
- runtime snapshot 已包含 dispatch result、diagnostics、backend selector。
- Windows/Android 原生导出继续使用内嵌 QuickJS-ng。
- 微信/抖音小游戏继续使用宿主 JS VM，不混入原生 JS 引擎 artifact。

仍未闭合：

- iOS/macOS 设备验收。
- V8/JSC 后端实装。
- 完整断点、单步、变量查看级别的 TS 调试器。
- 编辑器补全、跳转、source map 的完整产品化体验。

## 2. 已闭合能力

### Godot API 导出

- 默认生成器：`tools/generate-godot-api/generate-godot-api.cjs`
- 商业 exposure：`tools/generate-godot-api/commercial-api.exposure.json`
- 真实 Godot API dump 验证：`tests/real-godot-api-generation.cjs`

当前状态：默认商业 facade 和真实 Godot 4.6.2 API dump 生成链路均纳入聚合门禁。

### TS 脚本挂载

- `JsBradgeScriptLanguage` 注册 `JsBradgeTS`。
- `JsBradgeScriptResourceLoader` 识别 `.ts/.js`。
- `JsBradgeScript` 可作为节点 Script。
- `editor_commercial_runtime_demo.tscn` 使用 `EditorCommercialRuntimeDemo.ts` 作为 Script 槽位资源。

当前状态：不是 `JsScriptComponent` 子节点，也不是小游戏侧重绘。

### QuickJS-ng 原生运行时

- `JsBradgeRuntime::load_bundle_manifest()` 加载 manifest 和 entry JS。
- `JsBradgeRuntime::register_ts_instance()` 注册每个 Godot script instance 对应的 TS class instance。
- `JsBradgeRuntime::dispatch_behaviour_event()` 调用 QuickJS 中的 `__jsbradgeNativeDispatch`。
- 构造函数缺失、bundle 缺失等情况按错误返回，不创建占位成功实例。

当前状态：TS 方法真实执行，dispatch result 包含 JS 返回值、耗时和 lastError。

### Inspector exports

- `@jsbradge exports speed:number=4.5,enabled:boolean=true` 已解析默认值。
- `_get_script_property_list()` 返回 Godot property metadata。
- `JsBradgeScriptInstance` 支持 exported property get/set。

当前状态：编辑器 Inspector 可展示、运行时可读写。

### 诊断与 reload

- QuickJS exception 记录 `stack`。
- dispatch 失败写入 `recentDiagnostics`，包含 `sourcePath`、`className`、`eventType`、`line`、`column`、`stack`。
- `reload_bundle()` 可重新加载当前 manifest。

当前状态：具备商业运行诊断基线，但还不是完整断点调试器。

### 后端选择

- 小游戏平台：微信使用 `wechat-jsvm`，抖音使用 `douyin-jsvm`。
- 原生平台：editor/windows/android 默认 `quickjs-ng`。
- selector 已记录 `requestedEngine` 和 `availableEngines`。
- 原生 runtime 已记录 `selectionStatus`、`fallbackApplied` 和 `backend_selection_error`：请求未实装的 `v8`/`javascriptcore` 等后端时返回 `native_engine_not_implemented`，不会静默降级到 `quickjs-ng`。
- iOS/macOS manifest 语义允许 `quickjs-ng/javascriptcore`，但设备验收未闭合。

## 3. 自动验证

聚合门禁：

```powershell
npm run test:godot-editor-commercial-authoring-flow
```

该门禁包含：

- `npm run test:generator`
- `npm run test:real-godot-api`
- `npm run test:native-editor-runtime-dispatch`
- `npm run test:native-inspector-exports`
- `npm run test:native-editor-debug-diagnostics`
- `npm run test:native-runtime-backend-selector`
- `npm run test:godot-editor-commercial-runtime`
- `npm run test:godot-windows-embedded-export`
- `npm run test:godot-android-embedded-export`

## 4. 后续商业增强项

1. iOS/macOS native artifact 构建和设备验收。
2. V8/JSC 后端实装及平台选择策略。
3. source map、断点、单步、变量查看、runtime console。
4. TS 编辑器补全、跳转、文档索引。
5. 长时间运行、GC、异常隔离和热重载状态迁移压测。

## 5. 本阶段新增闭合

- TS 异常诊断已标准化为 `jsbradge-diagnostic-v1`。
- QuickJS 异常已输出 `stack` 和 `stackFrames`。
- 编辑器工具链已提供 TS 脚本模板创建、manifest 校验、runtime snapshot 报告。
- 原生 QuickJS-ng runtime 已提供 health、GC、dispatch 统计和长时间 dispatch 验收。
- Backend capability matrix 已明确 QuickJS-ng 为当前已实装原生后端，V8/JSC 仍是后续实装项。
- 原生 backend selector 已阻断未实装后端静默 fallback：snapshot 会暴露请求后端、选择状态和 `fallbackApplied=false`。

仍未闭合：

- iOS/macOS 设备验收。
- V8/JSC 后端实装。
- 完整断点、单步、变量查看级别的 TS 调试器。

## 6. 编辑器调试商业化新增闭合

日期：2026-06-05

已闭合：
- QuickJS-ng 异常 stack frame 解析已包含 `sourcePath`、`sourceMapIdentity`、`line`、`column`，不再只输出 0 行列。
- 原生 runtime 已捕获 TS `console.log/warn/error`，并通过 `get_recent_console_entries()`、`get_runtime_snapshot().recentConsoleEntries` 暴露。
- `JsBradgeScriptLanguage` 已提供基础补全、lookup、public annotations 和 documentation 支持，覆盖 `@jsbradge` 元数据、生命周期方法、`Godot` facade、runtime console。
- `JsBradgeRuntime` 已提供 `jsbradge-debug-v1` 调试协议快照，包含 backend、breakpoints、recentDiagnostics、recentConsoleEntries、runtimeHealth、scriptRecords。
- Godot headless 验收 `test:godot-editor-debugger-commercial` 已覆盖断点注册、TS console 捕获、异常诊断和 debug protocol snapshot。

仍未闭合：
- 当前 debug protocol 具备断点注册和快照能力，但还不是完整暂停/继续/单步/变量树 UI 调试器。
- iOS/macOS 仍未进入设备验收闭合。
- V8/JSC 仍未实装为可选择的商业后端。

## 7. 生命周期边界调试新增闭合

日期：2026-06-05

已闭合：
- `JsBradgeRuntime` 已支持生命周期边界断点命中记录，断点条件覆盖 `sourcePath`、`eventType`、`line`、`column` 元数据。
- 调试协议已支持 `pause_debugger()`、`resume_debugger()`、`step_debugger()`。
- `inspect_debug_variables()` 已可从 QuickJS-ng 中读取 TS class instance 的公开字段快照。
- `get_debug_protocol_snapshot()` 已包含 `recentDebugHits`、`debuggerPaused`、`stepMode`、`pauseReason`。
- Godot headless 验收 `test:godot-ts-debugger-boundary-controls` 已覆盖断点暂停、变量读取、继续执行和下一生命周期事件 step 暂停。

仍未闭合：
- 当前 step 是 Godot 生命周期事件边界级 step，不是 QuickJS 源码行级 step。
- 当前变量快照覆盖 TS 实例公开字段，不等同于完整调用栈局部变量树。
- 编辑器 UI 面板已由第 8 节和第 9 节闭合；当前通过 runtime API、工作台 UI 和 headless 门禁验证协议能力。

## 8. 编辑器调试面板新增闭合

日期：2026-06-05

已闭合：
- 新增 `addons/jsbradge_editor` Godot 编辑器插件，提供 `JsBradge TS` bottom panel。
- 面板可查找 `JsBradgeRuntime`，刷新 `jsbradge-debug-v1` snapshot。
- 面板提供断点设置、暂停、继续、step、变量快照入口。
- 面板展示 `recentConsoleEntries`、`recentDiagnostics`、`recentDebugHits`、pause state 和 backend。
- 自动门禁 `test:godot-ts-debugger-editor-panel` 已覆盖插件静态结构、Godot headless 脚本加载和边界调试协议回归。

仍未闭合：
- 当前 step 仍是生命周期边界级 step，不是 QuickJS 源码行级 step。
- 变量展示仍是实例公开字段快照，不是完整调用栈局部变量树。

## 9. 编辑器调试工作台新增闭合

日期：2026-06-05

已闭合：
- `JsBradge TS` bottom panel 已升级为调试工作台，包含脚本实例列表、断点列表、状态栏和分栏输出。
- 工作台按 `scriptRecords` 展示 TS instance 的 handle、className、sourcePath、nodePath。
- 工作台按 `breakpoints` 展示断点，并支持清除选中断点、清空断点。
- 工作台把 `recentConsoleEntries`、`recentDiagnostics`、`recentDebugHits`、变量快照、raw snapshot 拆成独立分栏，避免商业调试时只能看一段 JSON。
- 自动门禁 `test:godot-editor-debugger-panel` 已覆盖工作台静态结构和 Godot headless 加载。

仍未闭合：
- 当前仍不是 QuickJS 源码行级调试器；断点命中和 step 以 Godot 生命周期事件边界为准。
- 当前变量快照仍是 TS instance 公开字段，不是调用栈局部变量树。
- 当前工作台不提供源码编辑器内行号断点点击 UI。

## 10. ScriptLanguage 调试快照桥接新增闭合

日期：2026-06-05

已闭合：
- `JsBradgeRuntime` 在断点暂停、step 暂停和运行时诊断时会发布 `jsbradge-debug-v1` 调试快照。
- `JsBradgeScriptLanguage` 的 Godot 调试接口不再返回空实现，已从当前快照暴露 `_debug_get_error()`、stack level count、source、line、function、locals、members、globals 和 current stack info。
- 断点暂停快照包含 `sourcePath`、`sourceMapIdentity`、`line`、`column`、`eventType`、`handle`、`className` 与 TS instance 公开字段变量。
- 异常诊断快照复用 QuickJS-ng 解析出的 `stackFrames`，可进入 Godot ScriptLanguage 调试信息通道。
- 自动门禁 `test:native-script-language-debugger` 已接入 `test:godot-ts-editor-debugger-commercial`。

仍未闭合：
- 这是 Godot ScriptLanguage 调试接口桥接，仍不是 QuickJS VM opcode/source line 级暂停器。
- 变量来源仍是 TS instance 公开字段和诊断快照，不是完整调用栈局部变量树。

## 11. TS Script 源成员导航新增闭合

日期：2026-06-05

已闭合：
- `JsBradgeScript` 会在 `_set_source_code()` 和 `_reload()` 时扫描 `.ts/.js` 源码，记录 `@jsbradge class`、`@jsbradge exports` 和 TS 生命周期方法的编辑器行号。
- `_get_member_line()` 不再固定返回 `-1`，可返回 class、export property、`start/update/physicsUpdate/input/dispose` 的源文件行号。
- `_get_members()` 和 `_get_script_method_list()` 不再固定返回空列表，Godot 编辑器可以获得 TS 脚本成员与生命周期方法列表。
- `get_source_member_lines()` 暴露当前脚本资源的成员行号快照，便于编辑器插件、诊断面板或自动化验收读取。
- 自动门禁 `test:native-script-source-navigation` 已接入 `test:godot-editor-commercial-authoring-flow`。

仍未闭合：
- 当前行号来自 TS 源文件静态扫描，不是 sourcemap 文件反查。
- 当前能力提升编辑器跳转、成员定位和断点辅助，不等同于 QuickJS VM 源码行级暂停/单步。

## 12. Source Map 诊断映射新增闭合

日期：2026-06-05

已闭合：
- `QuickJsRuntime` 已新增 source map registry，支持 `register_source_map()`、`clear_source_maps()`，并在热重载/销毁时清理旧映射。
- `JsBradgeRuntime.load_bundle_manifest()` 已支持读取 bundle manifest 的 `sourceMaps` 数组，可加载相对 manifest 的 `.map` 文件，也可接收内联 source map 字典。
- QuickJS 异常 stack 中的 generated `file:line:column` 会通过 `x_jsbradgeLineMappings` 映射回 TS 源文件，诊断帧包含 `sourcePath`、`sourceMapIdentity`、`line`、`column`、`generatedSourcePath`、`generatedLine`、`generatedColumn`、`sourceMapResolved`。
- `sample-game/editor-commercial-flow` 已提供 `entry.js.map`，`EditorCommercialRuntimeDemo.ts` 与 JS 诊断探针方法保持一致。
- 自动门禁 `test:native-source-map-resolution` 已接入 `test:godot-ts-editor-debugger-commercial`。
- `collect-godot-script-slot-resources` 已跟随 bundle manifest 的 `sourceMaps` 收集 `.map` 文件；微信/抖音包的 `godot-script-slots` 资源清单可以携带脚本槽位 TS 诊断映射文件。

新增闭合：
- `QuickJsRuntime` 已在源码中支持标准 Source Map v3 `mappings` 的 Base64 VLQ 解码，并按 generated line/column 选择最近的原始 TS source segment。
- `x_jsbradgeLineMappings` 仍保留为 JsBradge 显式映射兼容路径；标准 `mappings` 优先，显式映射作为兼容兜底。
- `sample-game/editor-commercial-flow/entry.js.map` 已提供非空标准 `mappings`，`test:native-source-map-resolution` 覆盖标准解码入口和资源声明。

仍未闭合：
- 当前能力用于异常诊断和调试栈回源，不等同于 QuickJS VM opcode/source line 级暂停/单步。
- 本机已通过 `.tools/godot-cpp` 重建 Windows debug/release `jsbradge_runtime.dll`；Android/iOS/macOS 原生库重建仍需对应平台工具链证据。
