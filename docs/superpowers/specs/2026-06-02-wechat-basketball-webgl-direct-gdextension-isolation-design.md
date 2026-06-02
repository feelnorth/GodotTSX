# 微信篮球 Godot WebGL Direct 与 GDExtension 隔离设计

## 背景

微信篮球最终验收被用户指出不能把 Godot WebGL direct 与小游戏侧重绘混为一谈。最新 runtime 证据显示，微信包已经使用 `godot-webgl-direct`，Godot Web/WASM 已启动，WebGL draw calls 持续出现，篮球 TS 事件链路也在运行；它不是微信侧重绘。

当前真实阻断点是 Web 包仍携带原生平台使用的 `JsBradgeRuntime` GDExtension 配置和原生节点引用，导致 Godot Web/WASM 启动时尝试寻找 `web.wasm32` 原生库并打印红错：

- `No GDExtension library found for current OS and architecture (web.wasm32)`
- `GDExtension dynamic library not found`
- `Cannot get class 'JsBradgeRuntime'`

## 目标

1. 微信/抖音小游戏继续使用小游戏平台自带 JS 引擎，不加载内嵌原生 JS 引擎。
2. 编辑器、Windows、Android、iOS 继续保留 `JsBradgeRuntime` 原生节点与内嵌 JS 引擎路线。
3. 微信篮球 Web 导出保持 Godot WebGL direct，由 Godot 场景和 TS 业务驱动，不允许小游戏侧业务重绘、marker 或 fallback 冒充验收。
4. 商业矩阵纠正旧结论：历史 uniform limit 探针不再作为当前篮球 profile 的默认阻断原因；微信篮球 direct runtime gate 已通过，但最终商业闭合仍需归档 Puerts reference parity 证据和补齐目标平台证据。

## 方案

- 新增 `res://scenes/basketball/basketball_demo_web.tscn`：
  - 复制篮球商业场景的相机、光照、材质、物理触发器、模型引用和 `BasketballDemo` 业务节点。
  - 移除 `JsBradgeRuntime` 原生节点。
  - 移除 `JsScriptComponent`，避免 Web 场景引用原生 runtime path。
  - 保留 `BridgeRuntime`、`EditorTsHostClient` 和 `JSGameManagerHost`；`runtime_backend_path` 置空，让事件进入小游戏平台 JS 引擎。
- Web 导出 profile 的篮球主场景切到 `basketball_demo_web.tscn`。
- Web preset 排除 `addons/jsbradge_runtime/jsbradge_runtime.gdextension`，防止 Web/WASM 包启动时扫描并加载原生扩展配置。
- 新增 `test:web-minigame-native-runtime-isolation`，确保编辑器原生场景保留内嵌 JS 路线，小游戏 Web 场景不引用原生 runtime。
- 更新商业矩阵和校准测试，记录微信篮球 direct runtime gate 的真实状态，同时保留最终商业未闭合边界。

## 验收边界

本阶段可以声明：

- 微信篮球不是小游戏侧重绘。
- 微信篮球 Godot WebGL direct runtime gate 已通过。
- Web/GDExtension 红错已被隔离修复。

本阶段不能声明：

- 整个 Puerts-like 跨平台商业方案最终闭合。
- 抖音 Renderer runtime 已闭合。
- Puerts reference parity 证据已归档，除非本地证据目录存在并通过最终对比脚本。
