# Puerts / GodotJS 对比审计报告

审计日期：2026-06-30

## 结论

当前 JsBradge 已经具备若干可复用基础，但还不能按 Puerts 或 GodotJS 的成熟度给出最终发布结论。后续必须以 Godot TS Commercial Core 的对象模型、生成式绑定、小游戏平台同构 ABI 和真实性能样本为准。

## Puerts 参考点

Puerts 的关键价值不是某个示例能运行，而是：

- 业务代码用 TypeScript 编写。
- 发布期通过生成 wrapper 降低反射和动态分发成本。
- 绑定列表由项目配置控制。
- d.ts 与 runtime binding 同源生成。
- WebGL/小游戏平台使用宿主 JSVM，但引擎仍负责渲染、资源、物理和场景。

JsBradge 后续需要对齐的是这些职责边界，而不是复制 Unity API 名称。

## GodotJS 参考点

GodotJS 的关键价值是：

- 接入 Godot `ScriptLanguage`。
- 遍历 Godot ClassDB 或 API 元数据暴露 Godot class。
- JS object 持有 native handle。
- ObjectDB、RefCounted、GC finalizer 和 `free()` 语义形成统一对象模型。
- JS 可以创建 Godot class，并调用 method、property、signal。

JsBradge 后续必须补齐同类对象模型，否则不能称为新项目可用的 Godot TS 框架。

## 当前 JsBradge 基础

- 编辑器、Windows、Android、微信、抖音已有历史运行链路。
- QuickJS-ng、V8、JSC 后端接口有基础。
- `ScriptLanguage`、`.ts` 资源挂载、Inspector exports、调试面板和 source map 相关能力有基础。
- typed binding、typed return、typed call frame、小游戏 typed ABI 有基础。
- 微信、抖音 Godot WebGL direct 路线已经证明不需要小游戏侧重绘游戏。

## 当前关键缺口

| 对比维度 | 当前差距 |
| --- | --- |
| JS/TS 构造 Godot class | 需要完成 `new Node3D()`、`new RigidBody3D()` 等普通业务写法 |
| native object store | 需要 generation、ownership、RefCounted、ObjectDB 失效保护和 finalizer 证据 |
| 生成式 API | 需要统一输出 TS facade、d.ts、C++ ids、typed wrapper、小游戏 manifest 和 coverage |
| 小游戏平台 | 需要证明微信/抖音共享同一 typed object model，不写平台业务特判 |
| 样例业务 | 篮球只能是 sample，不能定义 runtime 或 adapter |
| 性能声明 | 性能声明必须来自真实同机样本；fixture 只能做内部回归 |

## 性能口径

当前不得声明 JsBradge 快于 GodotJS 或 Puerts。允许记录的内容只有：

- typed binding 相对旧 PAPI 或字符串分发的内部趋势。
- GodotJS direct benchmark 工具是否能采集同机样本。
- 每个 case 的语义是否一致：object create/free、method call、property get/set、Vector3 write、signal callback。

只有真实同机样本齐全，且报告允许外部声明后，才能评价性能关系。

## 后续执行依据

后续执行以 `docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md` 为准。最终对比报告应由 `docs/project/godot-ts-commercial-core-final-audit.md` 承接，本文件只作为 Puerts/GodotJS 参考边界。
## 性能声明口径

性能声明必须来自真实同机样本。GodotJS 对比只承认 `object_create_free`、`method_call`、`property_get_set`、`vector3_write`、`signal_callback` 五个核心 case 的真实测量结果；缺少 JsBradge 或 GodotJS 任一真实样本时，只能说明 benchmark 工具链已接入，不能作外部性能结论。
