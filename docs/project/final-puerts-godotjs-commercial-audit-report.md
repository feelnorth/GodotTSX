# Puerts / GodotJS 对比审计报告

审计日期：2026-07-07

## 结论

当前 JsBradge 在本轮范围内已经补齐 Godot TS Commercial Core、生成式 Godot API、ScriptLanguage 脚本挂载、微信/抖音同构小游戏 ABI、Windows/Android 原生运行时与 GodotJS/C# 同机性能证据。最终发布结论仍必须以当前自动门禁和人工验收文档为准；iOS、macOS、JavaScriptCore、Node.js 不纳入本轮闭合范围。

## Puerts 参考点

Puerts 的关键价值不是某个示例能运行，而是：

- 业务代码用 TypeScript 编写。
- 发布期通过生成 wrapper 降低反射和动态分发成本。
- 绑定列表由项目配置控制。
- d.ts 与 runtime binding 同源生成。
- WebGL/小游戏平台使用宿主 JSVM，但引擎仍负责渲染、资源、物理和场景。

JsBradge 当前对齐的是这些职责边界，而不是复制 Unity API 名称。

## GodotJS 参考点

GodotJS 的关键价值是：

- 接入 Godot `ScriptLanguage`。
- 遍历 Godot ClassDB 或 API 元数据暴露 Godot class。
- JS object 持有 native handle。
- ObjectDB、RefCounted、GC finalizer 和 `free()` 语义形成统一对象模型。
- JS 可以创建 Godot class，并调用 method、property、signal。

JsBradge 当前已经建立同类对象模型和生成式 API 入口；与 GodotJS 的剩余差距主要是长期生态、更多真实商业项目覆盖、iOS/macOS/JSC/Node.js 目标运行证据，以及更深层的全量 ptrcall/direct call 性能覆盖。

## 当前 JsBradge 基础

- 编辑器、Windows、Android、微信、抖音已有当前商业范围门禁和人工验收边界。
- QuickJS-ng 是原生默认后端；V8 是 Windows/Android 可选高性能后端且目标证据已闭合。
- `ScriptLanguage`、`.ts/.js` 资源挂载、Inspector exports、调试面板、REPL、热重载、source map、V8 inspector 目标证据已纳入门禁。
- Full API Registry 生成 TS facade、d.ts、native binding IDs、typed fast path、小游戏 typed ABI manifest。
- 微信、抖音走 Godot WebGL direct 和宿主 JSVM，小游戏平台不承载篮球或游戏业务重写。

## 当前剩余边界

| 对比维度 | 当前边界 |
| --- | --- |
| iOS/macOS/JSC/Node.js | 不纳入本轮闭合范围，后续需要目标机证据 |
| GodotJS 生态成熟度 | JsBradge 已有框架能力，但社区生态、长期生产案例和插件生态仍弱于 GodotJS |
| 全量 ptrcall/direct call 覆盖深度 | 当前已有 typed fast path、MethodBind ptrcall 热点和签名族扩展；不声明所有 Godot API 都已经走 ptrcall |
| 复杂容器泛型 | Array/Dictionary/Variant 已有 runtime 转换和 slow path，类型系统表达仍可继续深化 |
| 性能声明 | 只允许按真实同机 benchmark 的具体 case 陈述，不外推为全 API、全项目或 Puerts/Unity 跨引擎胜负 |

## 性能口径

当前允许声明的性能内容必须来自真实同机样本。允许记录的内容包括：

- typed binding 相对旧 PAPI 或字符串分发的内部趋势。
- GodotJS direct benchmark 已采集同机样本并闭合六个核心 case。
- GodotJS/C# 综合 benchmark 已采集同机样本，允许逐 case 查看 JsBradge、GodotJS、C# 的差异。
- 每个 case 的语义是否一致：object create/free、method call、property get/set、Vector3 write、builtin Vector method、signal callback。

只有真实同机样本齐全，且报告允许外部声明后，才能评价具体性能关系。当前不声明整体超过 Puerts/Unity，也不声明全 API 或全项目整体超过 GodotJS。

## 后续执行依据

后续执行以 `docs/project/full-commercial-framework-final-audit.md`、`docs/project/godotjs-full-commercial-gap-audit.md`、`docs/project/final-commercial-manual-acceptance-guide.md` 为准。本文件只作为 Puerts/GodotJS 职责边界和性能声明边界参考。
## 性能声明口径

性能声明必须来自真实同机样本。GodotJS 对比只承认 `object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`builtin_vector_method`、`signal_callback` 六个核心 case 的真实测量结果；缺少 JsBradge 或 GodotJS 任一真实样本时，只能说明 benchmark 工具链已接入，不能作外部性能结论。
