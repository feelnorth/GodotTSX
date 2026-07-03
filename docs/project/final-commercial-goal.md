# Godot TS Commercial Core 最终目标

本文档重置 JsBradge 的最终商业目标。后续说明、自动门禁、人工验收和提交说明都以 `docs/superpowers/specs/2026-06-30-godot-ts-commercial-core-design.md` 与 `docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md` 为准。

## 目标定义

JsBradge 的最终目标是成为可用于新 Godot 项目的 TypeScript 商业运行时框架，而不是只让篮球样例在多个平台运行。

目标形态：

- TypeScript 业务代码可以直接从 `jsbradge/godot` 导入 Godot class。
- TypeScript 可以用 `new Node3D()`、`new RigidBody3D()` 创建 Godot native object。
- TypeScript wrapper 持有 native handle，并由 runtime 统一管理生命周期、失效保护和错误上报。
- 编辑器、Windows、Android 使用内嵌 JS runtime。
- 微信、抖音使用宿主 JSVM，并通过 Godot Web/WASM typed ABI 调用同一套 Godot API 表面。
- 平台 adapter 只做宿主适配、资源装载、生命周期转发、输入转发和诊断，不承接游戏业务。

## 商业主路径

- 原生/编辑器商业链路：`TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`。
- 微信/抖音小游戏商业链路：`TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct`。
- `PAPI 不属于商业热路径`；旧 PAPI、字符串 op 分发和 GDScript 对照路径只能作为历史兼容、诊断或基准对照，不能作为发布主路径。

## 当前真实状态

- 微信、抖音、Windows、Android 的篮球样例已有历史运行和人工体验证据。
- typed binding、typed ABI、ScriptLanguage、QuickJS/V8 后端、小游戏 Godot WebGL direct 路线都有可复用基础。
- 这些证据还不能证明新 Godot 项目可以直接用 TypeScript 完成对象创建、资源加载、信号连接、节点生命周期和发布构建。
- 当前阶段必须继续按 Godot TS Commercial Core 计划推进，不能再把样例可运行写成最终结论。

## 当前阻断项

| 阻断项 | 要求 | 对应计划 |
| --- | --- | --- |
| TS 构造 Godot 对象 | `new Node3D()` 和 `new RigidBody3D()` 必须成为普通业务写法 | Task 2 |
| native object model | handle、class id、generation、ownership、RefCounted 和 ObjectDB 失效保护必须统一 | Task 3 |
| 生成式 API | Godot class、method、property、signal、singleton、d.ts 和 coverage report 必须由 generator 输出 | Task 4 |
| JS 后端 class binding | QuickJS、V8、JSC 源码接口必须能注册 JS class、internal handle 和 finalizer | Task 5 |
| 小游戏平台同构 | 微信、抖音必须复用同一份 typed object model manifest | Task 6 |
| 样例业务归属 | 篮球样例必须通过通用 Godot API 实现，不进入 runtime 或 adapter | Task 7 |
| 新项目体验 | 必须提供不含篮球业务的 starter 和编辑器开发流程 | Task 8 |
| 性能声明 | 与 GodotJS 的性能关系只能来自真实同机样本 | Task 9 |
| 最终审计 | 自动门禁和人工验收边界必须由新审计报告给出 | Task 10 |

## 完成口径

只有 `docs/project/godot-ts-commercial-core-final-audit.md` 生成后，且其中列出的自动门禁、四端构建证据和人工验收边界都满足，才允许通知最终验收。

在上述证据闭合前，不能把当前状态表述为完整最终商业级。

在此之前，只能报告阶段进展、已通过命令、剩余阻断项和下一步任务。

## 执行原则

- 不为单个样例写 runtime 特判。
- 不在微信或抖音 adapter 中写游戏业务。
- 不把 PAPI、字符串 op 分发或 GDScript 对照路径作为发布主路径。
- 不用 fixture 性能数据声明超过 GodotJS 或 Puerts。
- 文档必须说明证据边界，不能用历史验收结论替代当前架构证据。
