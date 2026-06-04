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
4. 执行 `npm run test:native-platform-hardening`。

## 5. 后端矩阵验收

1. 执行 `npm run test:runtime-backend-extension-design`。
2. 确认 QuickJS-ng 标记为 `implemented=true`。
3. 确认 V8/JSC 未实装时不能被选择为商业完成后端。

## 6. 不通过条件

- 输出中出现 `native_runtime_scaffold`。
- TS 异常没有 `stack` 或 `stackFrames`。
- `@jsbradge exports` 不显示或无法 set/get。
- Windows/Android 导出包缺少 native runtime artifact。
- V8/JSC 被描述为已经进入完成状态。
- iOS/macOS 被描述为已设备验收。
