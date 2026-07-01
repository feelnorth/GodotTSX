# JsBradge 完整商业框架设计

## 目标

本轮目标是在不包含 macOS、iOS、JavaScriptCore、Node.js 运行目标的范围内，把 JsBradge 补齐为可用于启动大型商业 Godot TypeScript 项目的框架。验收范围固定为 Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏。

本轮不再把篮球样例四端可跑作为完整商业级结论。篮球只作为回归样例。真正的完成标准是：新项目可以用 TypeScript 直接创建、持有、调用、释放商业常用 Godot 对象，并且同一份 TS 业务在五个目标范围内保持同构。

## 对标边界

GodotJS 的强项是 ScriptLanguage、较完整的 ClassDB/API codegen、编辑器 REPL、热重载、调试、多个 JS 引擎、Worker 和 async module。JsBradge 当前已经有 ScriptLanguage、小游戏 Godot WebGL direct、native typed binding、V8/QuickJS 目标证据和同机核心 benchmark，但 Godot API 覆盖仍明显不足。

本轮对标 GodotJS 的要求不是复制 GodotJS 源码，而是补齐同类商业能力：

- 商业常用 Godot API 集合不再停留在 7 个类。
- TS 侧对象模型支持 `new GodotClass()`、native handle、生命周期和失效保护。
- generated facade、d.ts、native binding、小游戏 typed ABI manifest 同源生成。
- 编辑器开发体验至少覆盖脚本创建、挂载、REPL、热重载、调试面板和源代码定位的门禁。
- Worker 与 async module 至少形成可验证的商业基线，不作为空白缺口。
- 性能声明只来自真实同机 GodotJS 对比样本，不用 fixture 外宣。

## 商业常用 API 集合

本轮最低商业常用集合覆盖下列类别：

- 核心对象：`Object`、`Node`、`Resource`
- 3D：`Node3D`、`Camera3D`、`MeshInstance3D`、`PhysicsBody3D`、`RigidBody3D`、`CharacterBody3D`、`RayCast3D`、`Area3D`
- 2D/UI：`CanvasItem`、`Control`、`Label`、`Button`、`Node2D`、`Sprite2D`、`ColorRect`
- 资源：`Texture2D`、`CompressedTexture2D`、`PackedScene`、`Material`、`StandardMaterial3D`、`ResourceLoader`
- 系统单例：`Engine`、`ProjectSettings`、`Input`、`Time`
- 常用值类型：`Vector2`、`Vector3`、`Color`

这不是 Godot 全 API 覆盖，但必须具备项目级扩展机制。业务实际使用的 API 必须能通过 exposure 配置加入；未支持成员必须在 coverage 报告里给出原因，不能静默失败。

## 调用路径

默认商业路径：

```text
TS generated facade -> JS native wrapper -> native object store -> generated typed binding -> Godot MethodBind/typed call
```

低频或复杂类型允许显式 Variant slow path：

```text
TS generated facade -> JS native wrapper -> generated slow path -> Godot Variant call/property
```

slow path 必须在 manifest 和 coverage 报告里计数，不能冒充 fast path。平台 adapter 不允许写具体游戏业务，不允许出现篮球 method id、篮球对象名或游戏逻辑快捷路径。

## Worker 与 async module

本轮先闭合商业基线：

- Worker 能加载 JsBradge TS runtime 的独立模块。
- Worker 不能直接持有 Godot 主线程对象。
- Worker 与主线程通过结构化消息通信。
- async module 能通过 manifest 声明、加载、失败诊断和热重载更新。
- 微信/抖音 host JSVM 使用同一套 manifest 语义；如果平台能力不支持 Worker，要给出明确 unsupported 诊断，不允许静默降级到另一套业务逻辑。

## 验收

自动门禁必须证明：

- generated API 覆盖达到商业常用集合门槛。
- `Vector2`、`Vector3`、`Color` 在 TS、native typed value、小游戏 typed ABI 中有一致表示。
- Worker/async module 有可验证基线。
- 编辑器、Windows、Android、微信、抖音仍能使用同一 TS 业务链路。
- GodotJS 对比报告明确列出优势、缺点、未完成项和性能边界。

人工验收仍聚焦五端：Godot 编辑器、Windows、Android、微信、抖音。不纳入 macOS、iOS、JSC、Node.js 运行目标。
