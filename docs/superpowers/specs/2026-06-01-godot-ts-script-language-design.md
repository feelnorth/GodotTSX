# Godot TS/JS 原生脚本挂载设计

## 背景

当前项目已经完成 Puerts-like 双运行时主链路：

- Godot 编辑器、Windows、Android 使用内嵌 QuickJS-ng。
- iOS 导出门禁已经设计完成，但需要 macOS runner 真实验收。
- 微信、抖音小游戏使用宿主 JS VM。
- TS 业务通过 `JsScriptComponent` 挂到节点，小游戏侧不写游戏业务逻辑，也不做 canvas 业务重绘。

这条链路能证明 TS 业务可以驱动 Godot 节点，但它仍然不是 Godot 用户最自然的“脚本资源挂载”体验。商业项目里，开发者希望像挂 GDScript 一样，把 `.ts` 或 `.js` 文件直接放到节点 Inspector 的 `Script` 槽位，而不是必须手动加一个桥接组件。

Godot 官方 `Script` 文档说明脚本是 Resource，用来扩展实例化它的对象；`Object.set_script()` 会把脚本附加到兼容的对象上。Godot 的 `ResourceFormatLoader` 文档也说明自定义加载器需要声明扩展名并把路径转换成资源。`ScriptLanguageExtension` 暴露 `_get_extension`、`_get_recognized_extensions`、`_create_script`、`_validate` 等语言扩展入口。该阶段以这些 Godot 扩展点为主线，而不是继续包装组件。

参考：

- Godot Script 文档：https://docs.godotengine.org/en/4.6/classes/class_script.html
- Godot ResourceFormatLoader 文档：https://docs.godotengine.org/en/4.6/engine_details/engine_api/custom_resource_format_loaders.html
- Godot ScriptLanguageExtension 文档：https://docs.godotengine.org/en/4.4/classes/class_scriptlanguageextension.html

## 目标

实现 Godot 原生脚本槽位挂载体验：

1. `.ts` 和 `.js` 文件能作为 Godot `Script` 资源挂到节点 `script` 属性上。
2. 节点运行时由 `JsBradgeScriptInstance` 把 Godot 生命周期转发到同一套 TS behaviour runtime。
3. 编辑器、Windows、Android、iOS 继续使用内嵌 JS 引擎后端；小游戏导出继续使用微信/抖音宿主 JS VM。
4. 同一份 TS 业务代码不能因为原生脚本挂载而变成 Godot-only 入口。
5. 现有 `JsScriptComponent` 保留为兼容层，但本阶段验收必须以原生 `script` 槽位挂载为准。

## 非目标

1. 不在本阶段实现完整 TypeScript 编译器、类型检查器或语言服务器。
2. 不在本阶段实现完整断点调试、堆栈变量检查、代码补全和 Inspector 导出属性自动映射。
3. 不把 Godot 业务逻辑迁回 GDScript。
4. 不在微信、抖音侧写游戏业务逻辑。
5. 不把 `JsScriptComponent` 自动添加到节点后宣称完成原生脚本挂载。

这些能力可以后续扩展，但本阶段先闭合真实脚本资源、实例生命周期、导出契约和验收门禁。

## 设计原则

- **Puerts-like 主路径**：开发者写 TS/JS 业务，Godot 和小游戏只提供运行时与引擎 API 桥。
- **单一业务入口**：脚本资源只描述 TS/JS 类和 bundle，不分裂出 Godot 专用业务入口。
- **渐进 ScriptLanguage**：先闭合 Godot `Script` 资源和生命周期实例，再扩展编辑器补全、导出属性、调试等能力。
- **可被机器验收**：不能只靠编辑器肉眼观察，必须有 headless Godot 验收和 package guard。
- **失败要硬失败**：缺运行时、缺 manifest、脚本类型错误、小游戏包混入内嵌 JS 引擎产物都必须失败。

## 架构

新增三个原生层对象：

1. `JsBradgeScriptLanguage`
   - 注册脚本语言名称 `JsBradgeTS`。
   - 识别 `.ts` 和 `.js`。
   - 创建 `JsBradgeScript`。
   - 提供基础校验、注释分隔符和编辑器可见语言元数据。

2. `JsBradgeScript`
   - 继承 Godot `ScriptExtension` 或当前 godot-cpp 可用的脚本扩展基类。
   - 保存 `source_path`、`source_code`、`class_name`、`bundle_manifest_path`、`runtime_path`、`auto_process_updates` 等元数据。
   - 声明可挂载基类为 `Node`，本阶段先限制在 Node 派生对象上。
   - 创建 `JsBradgeScriptInstance`。

3. `JsBradgeScriptInstance`
   - 持有目标 `Object` / `Node`、脚本资源、runtime 节点引用。
   - 在生命周期回调中转发：
     - `_ready` -> `godot.behaviour.start`
     - `_process(delta)` -> `godot.behaviour.update`
     - `_physics_process(delta)` -> `godot.behaviour.physics_update`
     - `_input(event)` -> `godot.behaviour.input`
     - `_exit_tree` -> `godot.behaviour.dispose`
   - 调用现有 `JsBradgeRuntime.dispatch_behaviour_event`，不另起一套 JS 后端。

原有 `JsBradgeRuntime` 继续作为 native embedded runtime 节点存在。脚本实例默认查找：

1. 脚本资源配置的 `runtime_path`。
2. 当前场景根节点下名为 `JsBradgeRuntime` 的节点。
3. `/root/Main/JsBradgeRuntime`。

找不到 runtime 时，脚本实例必须给出明确错误 `js_script_language_runtime_missing`，不能静默降级到 Node 或 GDScript。

## 脚本文件格式

本阶段支持两种 authoring 方式。

### 注释元数据

`.ts` / `.js` 文件顶部可以声明：

```ts
// @jsbradge class JSGameManager
// @jsbradge manifest res://../sample-game/puerts-basketball/jsbradge.bundle.json
// @jsbradge runtime ../../JsBradgeRuntime
// @jsbradge autoProcess true
```

解析规则：

- `class` 必须存在。
- `manifest` 可以省略；省略时 runtime 只用脚本路径和类名启动。
- `runtime` 可以省略；省略时使用默认 runtime 查找规则。
- `autoProcess` 缺省为 `true`。

### 旁路配置资源

后续可以加入 `.jsbradge.json` sidecar；本阶段不要求实现，但 spec 保留兼容空间。实现时不能破坏注释元数据。

## 编辑器体验

本阶段编辑器体验必须达到：

1. `.ts` / `.js` 文件能被 Godot 识别为脚本资源。
2. Inspector 的 `script` 属性可以保存这些资源。
3. 场景保存后 `.ts` / `.js` 引用留在 `.tscn` 中，而不是被替换成 `JsScriptComponent`。
4. 打开场景时不会因为脚本资源类型丢失而清空 `script` 槽位。
5. 校验错误能在 Godot 输出中看到明确错误码。

暂不承诺：

- Inspector 自动显示 TS 类导出属性。
- TypeScript 类型补全。
- 在 Godot Script Editor 中运行 TS 类型检查。

## 小游戏导出契约

小游戏包仍然只携带：

- Godot Web/WASM 导出产物。
- `puerts_minigame_js_resources` 中的 TS/JS bundle。
- 微信/抖音宿主 SDK 和平台 adapter。

小游戏包不得携带：

- QuickJS-ng 动态库、静态库或 xcframework。
- Windows/Android/iOS 的内嵌运行时二进制。
- 只为编辑器 ScriptLanguage 服务的 native artifact。

导出工具必须能从场景中的原生 `script` 资源收集 TS/JS source path、class name 和 manifest 信息，并把它们转成小游戏 runtime 可消费的 bundle manifest。小游戏侧只使用宿主 JS VM 执行业务。

## 验收标准

### 本地 Godot 验收

新增一个专用测试场景：

- 场景包含 `JsBradgeRuntime`。
- 一个 `Node3D` 的 `script` 槽位直接挂 `res://scripts/ts/JSNativeScriptDemo.ts`。
- 不添加 `JsScriptComponent`。
- Headless 运行后能看到：
  - `native_script_slot_attached=true`
  - `script_language=JsBradgeTS`
  - `godot.behaviour.start` 被 dispatch
  - 至少一次 `godot.behaviour.update` 被 dispatch
  - runtime snapshot 的 `backend.kind=native-embedded`

### 组件兼容验收

现有 `JsScriptComponent` 测试继续通过，证明旧场景不被破坏。

### 小游戏包验收

微信和抖音包验证必须新增断言：

- 原生脚本槽位场景中的 TS/JS 资源被纳入 `puerts_minigame_js_resources`。
- 包内没有 native embedded JS engine artifact。
- 运行时 manifest 表明业务 owner 仍然是 `typescript`。

### 导出验收

Windows 和 Android 导出 gate 必须继续通过。iOS gate 继续保持 macOS runner 硬门禁，不在 Windows 上伪造完成。

## 风险与处理

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| Godot `ScriptLanguageExtension` / `ScriptExtension` 的 godot-cpp 绑定在当前环境缺失 | 无法真正把 `.ts` 挂到 `script` 槽位 | 先用当前 Godot extension API 生成/固定 godot-cpp，再实现；如果 GDExtension 仍不可行，必须明确升级为 engine module 方案，不能回退成组件伪实现 |
| `.ts` 被 Godot 当普通文本，不导出 | 小游戏包缺业务脚本 | 通过 ResourceFormatLoader / export include guard 和 package validator 双重验收 |
| 生命周期重复触发 | TS 业务出现双 start/update | 原生脚本场景不得同时挂 `JsScriptComponent`；测试断言没有组件 |
| 运行时查找失败 | 场景运行无业务逻辑 | 硬错误 `js_script_language_runtime_missing`，headless gate 必须失败 |
| macOS iOS 验收缺失 | 最终商业闭合不完整 | 保留 `JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE=1` 的 macOS/iOS 硬门禁 |

## 交付清单

1. `native/jsbradge_runtime/src/jsbradge_script_language.*`
2. `native/jsbradge_runtime/src/jsbradge_script.*`
3. `native/jsbradge_runtime/src/jsbradge_script_instance.*`
4. `native/jsbradge_runtime/src/jsbradge_script_metadata.*`
5. Godot 测试场景和 TS fixture。
6. Headless Godot 验收 runner。
7. 微信/抖音 package validator 原生脚本资源断言。
8. 中文矩阵更新，标明 Level 2 原生脚本挂载状态。

## 完成定义

本阶段完成后，可以声明：

> Godot 编辑器内已经支持 `.ts` / `.js` 作为 Godot 原生脚本资源挂到节点 `script` 槽位，并通过内嵌 JS 引擎驱动同一套 TS 业务。微信/抖音小游戏导出仍使用宿主 JS VM 执行同一份业务 bundle。

不能声明：

> iOS 最终平台验收完成。

除非 macOS runner 上 `JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE=1 npm run test:cross-platform-commercial-acceptance` 真实通过。
