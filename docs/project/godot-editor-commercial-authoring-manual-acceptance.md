# Godot 编辑器商业 TS 开发流程人工验收

日期：2026-06-04

## 1. 前置条件

- 关闭正在运行的 Godot 编辑器，再执行构建或导出命令，避免 Windows 锁住 GDExtension DLL。
- 确认当前代码已通过 `npm run test:godot-editor-commercial-authoring-flow`。
- 本验收覆盖编辑器、Windows、Android。iOS/macOS 因设备条件另行验收。

## 2. 编辑器内验收

1. 打开 `godot-js-bridge-demo/project.godot`。
2. 打开场景 `res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn`。
3. 选中 `CommercialScriptedNode`。
4. Inspector 的 Script 槽位应显示 `EditorCommercialRuntimeDemo.ts`。
5. Inspector 中应看到 `speed` 和 `enabled` 两个由 `@jsbradge exports` 映射出的属性。
6. 修改 `speed` 为 `7.25`，保存场景，重新打开场景，值应保留。
7. 运行场景，Godot 输出中应出现 `quickjs-ng` backend 信息。

## 3. 运行时验收

1. 点击运行 `editor_commercial_runtime_demo.tscn`。
2. 确认输出中没有 `native_runtime_scaffold`。
3. 确认 runtime snapshot 的 `backend.kind` 为 `native-embedded`。
4. 确认 runtime snapshot 的 `backend.engine` 为 `quickjs-ng`。
5. 确认 `recentDispatchResults` 包含 `godot.behaviour.start`、`godot.behaviour.update`、`godot.behaviour.input`。
6. 确认 dispatch result 中的 JS 返回值包含 `event=start/update/input`。
7. 调用 `reload_bundle()` 后应返回 `{ ok: true, code: "runtime.backend.reload" }`。

## 4. Windows/Android 验收

1. 执行 `npm run test:godot-windows-embedded-export`。
2. 打开生成目录 `godot-js-bridge-demo/build/windows-embedded-js`，确认存在 `JsBradge.exe`、`JsBradge.pck`、`jsbradge_runtime.dll`。
3. 执行 `npm run test:godot-android-embedded-export`。
4. Android 真机安装 APK，确认启动正常。

## 5. 不通过条件

- Script 槽位变空。
- TS 生命周期只记录事件但没有真实执行 TS 方法。
- 输出中仍出现 `native_runtime_scaffold`。
- Inspector 看不到 `@jsbradge exports` 属性。
- 后端 snapshot 没有 `engine=quickjs-ng`。
- 微信/抖音包混入 QuickJS、V8、JSC 或 native artifact。
