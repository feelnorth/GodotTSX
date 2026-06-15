# Godot TS 商业开发工作流人工验收

日期：2026-06-04

## 1. 自动门禁

执行：

```powershell
npm run test:godot-ts-commercial-dev-workflow
```

必须全部通过。

## 2. 调试诊断验收

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 运行 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
3. 执行 `npm run test:godot-editor-debug-diagnostics`。
4. 输出中应包含 `editor_debug_diagnostics_validation_passed`。
5. runtime diagnostics 应包含 `diagnosticSchemaVersion=jsbradge-diagnostic-v1`、`sourcePath`、`sourceMapIdentity`、`stack`、`stackFrames`。

## 3. 编辑器工具链验收

1. 执行：

```powershell
npm run create:commercial-ts-script DemoGeneratedController sample-game/editor-commercial-flow/generated-check
```

2. 确认生成 `.ts`、`entry.js`、`jsbradge.bundle.json`。
3. 执行 `npm run test:editor-commercial-tooling`。
4. 打开 Godot 编辑器，确认 `@jsbradge exports` 属性仍显示在 Inspector。
5. 验收后删除 `sample-game/editor-commercial-flow/generated-check`，避免样例目录混入人工临时文件。

## 4. 原生运行时硬化验收

1. 执行 `npm run test:godot-native-runtime-hardening`。
2. 确认 health 中 `dispatchCount` 增长。
3. 确认 `failedDispatchCount` 为 0。
4. 执行 `npm run test:godot-native-runtime-stability`。
5. 确认输出包含 `runtime_stability_validation_passed`，该步骤覆盖连续 dispatch、TS 异常隔离、GC、reload 后重新注册、稳定性报告容量断言，以及 QuickJS-ng `JS_ComputeMemoryUsage` 内存采样字段 `memorySampleCount`、`lastMemorySample`、`peakMemoryUsedSize`、`peakMallocSize`。
6. 执行 `npm run test:godot-native-runtime-soak`。
7. 确认输出包含 `runtime_soak_validation_passed`，该步骤覆盖 2000 次带 `stressItems` 的真实 TS 负载 dispatch、跨时间窗口内存趋势、峰值单调、recent buffer 容量、reload 后契约，以及可配置性能/内存预算。可通过 `JSBRADGE_SOAK_DISPATCH_COUNT`、`JSBRADGE_SOAK_SAMPLE_INTERVAL`、`JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS`、`JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES`、`JSBRADGE_SOAK_MIN_SAMPLES` 调整项目级门禁阈值；预算为 0 表示只采样不做上限失败。
8. 执行 `npm run test:native-platform-hardening`。
9. 执行 `npm run test:macos-embedded-runtime`，确认 macOS export preset、GDExtension dylib 映射、SCons macOS 分支和目标机导出 runner 规则通过静态门禁。

说明：
- `npm run test:godot-macos-embedded-export` 只能在 macOS runner 或目标机执行；在 Windows 上不能把它作为通过项。
- macOS 当前是“导出门禁已具备”，不是“目标平台验收已闭合”。

## 5. 后端矩阵验收

1. 执行 `npm run test:runtime-backend-extension-design`。
2. 确认 QuickJS-ng 标记为 `implemented=true`。
3. 确认 V8/JSC 的实现、依赖与目标平台验收边界分开记录：V8 依赖缺失时不能作为商业可选后端；JSC 缺少 Apple runner 证据时不能声明最终闭合。
4. 执行 `npm run test:native-runtime-backend-selector`。
5. 确认原生 runtime snapshot 暴露 `requestedEngine`、`availableEngines`、`selectionStatus`、`fallbackApplied`。
6. 确认请求未实装后端时错误码为 `native_engine_not_implemented`，且 `fallbackApplied=false`，不能静默切回 `quickjs-ng`。

## 6. 不通过条件

- 输出中出现 `native_runtime_scaffold`。
- TS 异常没有 `stack` 或 `stackFrames`。
- `@jsbradge exports` 不显示或无法 set/get。
- Windows/Android 导出包缺少 native runtime artifact。
- `get_runtime_stability_report()` 缺少 `jsbradge-runtime-stability-v1`、QuickJS-ng 内存采样字段，或稳定性/soak 压力门禁不通过。
- V8/JSC 被描述为已经进入完成状态。
- 请求 V8/JSC 后 runtime 自动 fallback 到 QuickJS-ng 且没有错误诊断。
- iOS/macOS 被描述为已设备验收。

## 6. 编辑器调试商业化验收

1. 执行：

```powershell
npm run test:godot-ts-editor-debugger-commercial
```

2. 确认输出包含：

```text
Native source map console regression passed.
Native editor language services regression passed.
Native debug protocol regression passed.
Native ScriptLanguage debugger bridge regression passed.
editor_debugger_commercial_validation_passed
Godot editor debugger commercial validation passed.
```

3. 在 Godot 编辑器中打开 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
4. 确认 TS 脚本资源仍能挂载在节点 script 槽位，Inspector 中 `@jsbradge exports` 属性仍可见。
5. 执行 headless 验收脚本 `res://tests/headless_editor_debugger_commercial_validation.gd`，确认 runtime snapshot 中包含：
   - `recentConsoleEntries`
   - `recentDiagnostics`
   - `debugBreakpoints`
   - `protocolVersion=jsbradge-debug-v1`

验收边界：
- 该步骤验证的是商业调试协议基础能力，不等同于完整断点暂停、单步执行和变量树 UI。
- iOS/macOS、V8/JSC 不纳入本步骤完成结论。

## 7. 生命周期边界调试验收

1. 执行：

```powershell
npm run test:godot-ts-debugger-boundary-controls
```

2. 确认输出包含：

```text
Native debug boundary controls regression passed.
editor_debug_boundary_controls_validation_passed
Godot editor debug boundary controls validation passed.
```

3. 该验收会自动验证：
- 设置 `pauseOnHit=true` 的生命周期边界断点。
- dispatch `godot.behaviour.start` 时暂停且不执行 TS 方法。
- `inspect_debug_variables()` 能读取 TS 实例公开字段。
- `resume_debugger()` 后再次 dispatch 可以继续执行。
- `step_debugger()` 后下一次生命周期事件会暂停。

验收边界：
- 这是生命周期边界调试，不是 QuickJS 源码行级单步。
- 当前变量快照是 TS 实例公开字段，不是完整调用栈局部变量树。
- 当前能力通过 runtime API 暴露，编辑器 UI 面板已由第 8 节闭合。

## 8. 编辑器调试面板验收

1. 执行：

```powershell
npm run test:godot-ts-debugger-editor-panel
```

2. 确认输出包含：

```text
Godot editor debugger panel regression passed.
editor_debugger_panel_validation_passed
Godot editor debugger panel validation passed.
editor_debug_boundary_controls_validation_passed
```

3. 打开 Godot 编辑器，进入 `Project -> Project Settings -> Plugins`。
4. 启用 `JsBradge TS Debugger`。
5. 底部面板应出现 `JsBradge TS`。
6. 打开 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
7. 在面板点击 `查找 Runtime`，应能找到 `JsBradgeRuntime`。
8. 点击 `刷新 Snapshot`，应看到状态栏显示 `protocolVersion`、backend、paused/step、dispatch/failed dispatch 计数。
9. 左侧 `TS Script Instances` 应列出 TS instance，包含 className、sourcePath、nodePath。
10. 选中一个 TS instance，若该实例包含 `sourceMemberLines`，面板应能显示 `start/update/physicsUpdate/input/dispose` 的源码行号摘要。
11. 设置 `eventType=godot.behaviour.update` 后点击 `使用选中脚本行号`，`sourcePath` 和 `line` 应自动填充为选中 TS 脚本的 `update` 成员行号。
12. 点击 `打开脚本`，Godot 编辑器应打开该 TS 资源，并尽量定位到当前生命周期方法行。
13. 设置 `pauseOnHit=true` 后点击 `设置断点`。
14. `Breakpoints` 列表应出现刚设置的源码行断点。
15. 点击 `清除选中断点` 或 `清空断点` 后，断点列表应同步刷新。
16. 点击 `调试配置`，`Summary` 应显示 `jsbradge-debug-config-v1` 快照，内容包含 backend、sourcePath、line、eventType、pauseOnHit、watchExpression、watchExpressions、breakpoints、scriptRecords 和 runtimeHealth；支持复制给其他开发者复现当前调试状态。
17. 清空或修改 sourcePath、eventType、line、column、pauseOnHit、watch expression 后，点击 `应用配置`，应从剪贴板中的 `jsbradge-debug-config-v1` 恢复这些调试字段；多条 watch expressions 使用 `;` 分隔并恢复到输入框。
18. 在 `profile` 输入框填写名称后点击 `保存 Profile`，应把当前调试配置保存到本机 `jsbradge-debug-profile-store-v1`。
19. 清空或修改调试字段后点击 `加载 Profile`，应按 profile 名称恢复 sourcePath、eventType、line、column、pauseOnHit、watch expression/watchExpressions 等字段。
20. 点击 `列出 Profile`，`Summary` 应显示当前本机已保存 profile 名称列表。
21. 点击 `删除 Profile` 后，再用相同名称点击 `加载 Profile` 应返回 `profile_not_found`，不会恢复已删除配置。
22. 在 `Profile 文件路径` 输入框填写 `user://jsbradge-debug-profile.json` 或项目约定路径，点击 `导出 Profile 文件` 应生成 `jsbradge-debug-profile-file-v1` 文件；删除本地同名 Profile 后点击 `导入 Profile 文件` 应恢复配置。导入损坏 JSON 应返回 `profile_file_invalid_json` 且不污染本地 store。
23. 在 `Session 文件路径` 输入框填写 `user://jsbradge-debug-session.json` 或项目约定路径，点击 `导出 Session 文件` 应生成 `jsbradge-debug-session-file-v1` 文件，文件中应包含 `debugConfig.schemaVersion=jsbradge-debug-config-v1` 和 `debugProtocolSnapshot.protocolVersion=jsbradge-debug-v1`；修改当前字段后点击 `导入 Session 文件` 应恢复 debugConfig 字段和最近一次 `watchResults`。导入错误 schema 应返回 `debug_session_file_schema_invalid`。
24. 运行场景或触发生命周期事件后，可通过 `刷新 Snapshot` 查看暂停状态和命中记录。
25. 切换分栏确认 `Summary`、`Console`、`Diagnostics`、`Debug Hits`、`Variables`、`Source Lines`、`Raw Snapshot` 均可显示对应协议数据。
26. 选中一个 TS instance 后点击 `变量快照`，`Variables` 分栏应显示 `inspect_debug_variables` 返回值。
27. 在 `watch expression` 输入 `startCount + 1; className` 或多个 TS 实例公开字段表达式后点击 `Evaluate`，`Variables` 分栏应显示批量结果，整体结果包含 `debugProtocolFeature=watch-expression-batch-readonly-evaluate` 和 `watchExpressions`，单条结果包含 `debugProtocolFeature=watch-expression-readonly-evaluate`、`readOnly=true`、`sideEffectsAllowed=false`。
28. 调用或通过 headless 验收触发面板 `_build_debug_protocol_snapshot` 时，快照应包含 `protocolVersion=jsbradge-debug-v1`、当前 `watchExpressions`、最近一次 `watchResults`，并标注 `panelProtocolFeature=editor-panel-watch-expression-snapshot`。
29. 输入 `startCount = 100` 这类赋值表达式后点击 `Evaluate`，应返回 `debug_expression_side_effect_rejected`，再次点击 `变量快照` 时原字段值不应被修改。

验收边界：
- 面板是 runtime 调试协议工作台，已支持从 TS instance 的 `sourceMemberLines` 辅助设置源码行生命周期断点、打开对应 TS 源脚本、批量只读 watch expressions、导出 watch 结果面板协议快照、导入/导出调试配置快照，并保存、加载、列出、删除本机 Profile，且支持 Profile 文件迁移和 Session 文件复现；但不是完整源码编辑器内行号断点 UI。
- 当前 step 是生命周期事件边界级 step。
- 当前变量快照和 watch expression 主要面向 TS 实例公开字段；watch expression 是只读辅助能力，不是任意 JS eval，也不允许副作用表达式。

## 8.1 生命周期边界断点与插桩源码行断点验收

1. 执行：

```powershell
npm run test:debug-instrumenter
npm run test:native-source-line-debugger
npm run test:godot-source-line-debugger
```

2. 确认输出包含：

```text
Debug source-line instrumenter regression passed.
Native source-line debugger regression passed.
source_line_debugger_validation_passed
Godot source-line debugger validation passed.
```

3. 该步骤验证：
- TS Script 资源会把 `get_source_member_lines()` 解析出的 `sourceMemberLines` 传给原生 runtime。
- runtime 设置生命周期边界断点后，会按 `start/update/physicsUpdate/input/dispose` 的成员行号范围过滤生命周期事件。
- `start` 行号断点不会错误暂停 `godot.behaviour.update`。
- `update` 行号断点会暂停 `godot.behaviour.update`，pause reason 包含 `sourceLineBreakpoint=true`、`functionName`、`line`、`sourcePath` 和 `eventType`。
- 构建期插桩工具 `npm run instrument:debug-source-lines -- <manifestPath> --write` 会读取 bundle manifest 与 source map 的 `x_jsbradgeLineMappings`，只对 `debugInstrumentation.probes` 明确声明的源码行插入 `__jsbradgeNativeDebugProbe`，避免把所有 source map 映射都插成调试点。
- 插桩源码行断点通过 bundle 中的 `__jsbradgeNativeDebugProbe` 执行点进入 QuickJS，命中 `line=21` 时返回 `debugger_source_line_probe_pause`，证明暂停发生在 TS 方法内部执行点，而不是只在方法入口前。
- 插桩 bundle manifest 必须声明 `debugInstrumentation.schemaVersion=jsbradge-debug-instrumentation-v1`、`mode=source-line-probe`、`instrumented=true` 和 `probeCount`。
- 变量快照包含 `locals/members/variableTree`，其中 `members` 来自 TS instance 公开字段。
- ScriptLanguage 调试快照包含 `selectedFrameIndex/callStack/scopeTree`，编辑器调试面板和 headless 验收可消费同一份暂停导航结构。
- 生命周期边界断点支持 `hitCondition` 命中次数条件，runtime 会维护 `hitCount` 和 `normalizedHitCondition`；未达到条件时记录 pending debug hit 但不暂停，达到条件后才触发暂停。

验收边界：
- 生命周期边界断点与插桩源码行断点已经分开验证；插桩断点能证明 QuickJS 执行到插桩源码行后暂停。
- 当前仍不是 QuickJS VM 原生调试器协议级单步，不提供完整调用栈局部变量树。
- `locals/members/variableTree/scopeTree` 是 runtime 可观测变量与作用域快照，不是完整 QuickJS VM 调用栈局部变量树。
- 源码编辑器内行号断点 UI 仍属于后续增强项。

## 9. Godot ScriptLanguage 调试接口验收

1. 执行：
```powershell
npm run test:native-script-language-debugger
```

2. 确认输出包含：
```text
Native ScriptLanguage debugger bridge regression passed.
```

3. 该步骤验证：
- `JsBradgeRuntime` 会把 pause/diagnostic 转成 `jsbradge-debug-v1` 调试快照。
- `JsBradgeScriptLanguage` 的 `_debug_get_error()`、stack level、source、line、function、locals、members、globals 和 current stack info 不再是空实现。
- `resume_debugger()` 与 `dispose_runtime()` 会清理语言层调试快照，避免旧错误污染后续调试。

验收边界：
- 这是 Godot ScriptLanguage 调试接口桥接，不是 QuickJS VM 源码行级单步。
- locals/members 当前来自 TS instance 公开字段快照，不是完整调用栈局部变量树。

## 10. TS Script 源成员导航验收

1. 执行：
```powershell
npm run test:native-script-source-navigation
```

2. 确认输出包含：
```text
Native script source navigation regression passed.
```

3. 该步骤验证：
- `JsBradgeScript::_get_member_line()` 不再固定返回 `-1`。
- `JsBradgeScript::_get_members()` 和 `_get_script_method_list()` 不再固定返回空列表。
- TS 源文件中的 `@jsbradge class`、`@jsbradge exports`、`start/update/physicsUpdate/input/dispose` 会被扫描为成员行号。
- `get_source_member_lines()` 可供编辑器插件或诊断工具读取成员行号快照。

验收边界：
- 当前是 TS 源文件静态成员行号导航，不是 sourcemap 文件反查。
- 当前能力用于编辑器跳转和断点辅助，不代表 QuickJS VM 源码行级暂停/单步已完成。

## 11. Source Map 诊断映射验收

1. 执行：
```powershell
npm run test:native-source-map-resolution
```

2. 确认输出包含：
```text
Native source map resolution regression passed.
```

3. 执行聚合调试门禁：
```powershell
npm run test:godot-ts-editor-debugger-commercial
```

4. 该步骤验证：
- `sample-game/editor-commercial-flow/jsbradge.bundle.json` 声明 `sourceMap=true` 和 `sourceMaps=["entry.js.map"]`。
- `sample-game/editor-commercial-flow/entry.js.map` 存在，并把 `entry.js` 的 generated 行列映射回 `res://scripts/ts/EditorCommercialRuntimeDemo.ts`。
- QuickJS 异常 stack 解析会保留 generated 位置，同时输出映射后的 TS `sourcePath`、`sourceMapIdentity`、`line`、`column`。
- `test:godot-ts-editor-debugger-commercial` 同时覆盖 console、source map、语言服务、debug protocol、ScriptLanguage 调试桥接和 Godot headless 验收。

验收边界：
- 当前 source map 已支持标准 Source Map v3 `mappings` 的 Base64 VLQ 解码，并保留 `x_jsbradgeLineMappings` 作为显式映射兼容路径。
- 当前能力用于异常诊断和调试栈回源，不等同于 QuickJS VM 源码行级暂停/单步。
