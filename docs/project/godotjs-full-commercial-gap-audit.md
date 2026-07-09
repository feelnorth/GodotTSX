# JsBradge 与 GodotJS 完整商业能力对比审计

本报告用于说明当前 JsBradge 在不包含 macOS、iOS、JavaScriptCore、Node.js 运行目标的范围内，与 GodotJS 的能力差异。结论只基于当前仓库门禁和生成报告。

## 已对齐或已形成商业基线

| 能力 | 当前状态 | 证据 |
| --- | --- | --- |
| TypeScript 脚本挂载 Godot 节点 | 已形成商业基线 | `test:native-ts-script-slot-commercial-acceptance`、`test:godot-ts-commercial-dev-workflow` |
| ScriptLanguage/编辑器开发链路 | 已形成商业基线 | 脚本模板、metadata、REPL、热重载、调试面板、源代码定位门禁 |
| Native embedded JS runtime | Windows/Android 已纳入当前范围 | QuickJS/V8 后端、Windows/Android 导出和 V8 目标证据 |
| 小游戏宿主 JSVM | 微信/抖音已纳入当前范围 | Godot WebGL direct、typed ABI、平台 package 门禁 |
| Godot 对象模型 | 已形成商业基线 | native object store、object handle、lifetime、generated object model |
| Godot 全 API 覆盖 | 已由 Full API Registry 生成当前运行时 API，并补齐 non-class API 入口 | `generatedClasses=944`、`generatedMethods=15678`、`generatedProperties=4016`、`generatedSignals=414`、`globalEnums=22`、`utilityFunctions=114`、`builtinClasses=38` |
| 值类型 | 已覆盖 `Vector2`、`Vector3`、`Color`，并补齐 `Vector4`、`Quaternion`、`Basis`、`Transform3D`、`Rect2` 等 builtin value 的一等 TS class、Full API facade 返回值、signal payload 归一化和 native typed ABI slot | TS、native codec、QuickJS/V8/JSC direct wrapper、小游戏 typed ABI |
| Worker 与 async module | 已形成协议基线 | `test:worker-async-module-commercial` |
| 性能路径 | 高频成员走 typed fast path，utility function 静态签名、Variant 数学、Variant 查询/转换、Packed/RID、对象生命周期和 vararg 均已进入 native fast path；RID 已从 generic Variant blocker 推进为 typed value/direct path，`CanvasLayer.get_canvas`、`RayCast3D.add_exception_rid` 等签名已有回归和 headless 证据；Godot 对象/RefCounted 参数与返回已通过对象 handle safety proof 自动进入 native direct binding，RefCounted 派生类按 `Ref<T>` 生成，Node/Object 派生类按 `T*` 生成；基础值类型属性可通过 getter/setter 签名证明时自动进入 native direct property fast path；属性 setter 返回 `enum::Error` 或 `bool` 且返回值只表示写入状态时，已按 Godot property 元数据进入 setter-return ignored typed/direct proof；MethodBind::ptrcall 已扩展到 0-14 参数固定容量签名族并通过 `TextEdit.search(String,int,int,int): Vector2i` 与 `GraphNode.set_slot` 10 参数调用真实 headless 验证；PackedArray typed value family 已补齐 `PackedByteArray`、`PackedInt32Array`、`PackedInt64Array`、`PackedFloat32Array`、`PackedFloat64Array`、`PackedStringArray`、`PackedVector2Array`、`PackedVector3Array`、`PackedVector4Array`、`PackedColorArray`，ptrcall PackedArray 参数/返回走 typed codec 与 typed return 主路径；builtin value method 已生成稳定 ID 与 prototype facade，`Vector2.length/normalized/dot`、`Vector3.normalized/dot` 和 `Color.lerp` 已进入 JS 本地快路径，并通过 `methodId -> generated native table -> variant_get_ptr_builtin_method` 的 `String.length`、`Vector2.length`、`Vector3.normalized/dot`、`Rect2.has_point`、`Color.lerp`、`Quaternion.normalized`、`Transform3D.translated` 多类型真实 headless 验证，JS 侧不传方法名、hash、返回类型或参数类型；复杂容器、复杂 RID 混合签名与未覆盖签名仍按 slow path 边界处理 | `typedFastPathMembers=18094`、`nativeDirectCallMembers=13617`、`nativeDirectPropertyMembers=3763`、`utilityNativeFastPathFunctions=114`、`utilityPtrcallCandidates=103`、`methodBindSignatureFamilyMaxArgs=14`、`generatedBuiltinMethodIds=998`、`generatedBuiltinMethodFacades=273`、`genericVariantMembers=2014`、`unsupportedMembers=0` |

## 仍弱于 GodotJS 的地方

| 项目 | 当前差距 | 影响 |
| --- | --- | --- |
| GodotJS 生态成熟度 | JsBradge 已有全量 API 生成与 TS 脚本链路，但编辑器生态、社区插件和长期生产案例仍弱于 GodotJS | 大型项目可以进入验证，但仍需要项目级压测和真实业务覆盖 |
| ptrcall 覆盖深度 | typed fast path 已大范围生成，utility native fast path 已覆盖当前 registry 中可闭合的 utility，MethodBind::ptrcall 已覆盖 0-14 参数固定容量签名族；builtin value method 已进入 generated facade 与 native generated table 查表后的 builtin ptrcall 样本闭环；剩余重点是更多 builtin/class method 覆盖、更多真实 benchmark 场景和无法用固定签名表达的 API | 极限性能仍需要继续扩大 ptrcall 候选与真实 benchmark 场景 |
| 类型系统细粒度 | 类枚举、global enums、bitfield 枚举、类常量、global constants、utility functions、builtin class metadata、TypedArray、Dictionary、Callable、Signal、PackedArray、对象引用、Signal payload handler、信号函数对象自动注册到 callbackId 的运行时闭环，以及对象引用/Vector2/Vector3/Color/Rect2/Quaternion/Basis/Transform3D/Vector4 的 signal payload 自动转换已完成；完整 PackedArray typed value family 已覆盖 native typed codec、typed return、QuickJS/V8/JSC direct wrapper 与小游戏 typed ABI；`PackedVector4Array`、`Node3D.getQuaternion/getBasis/getGlobalTransform` 等返回值已进入 Full API facade；Godot 编码型 `typedarray::VariantType/ClassId:ClassName` descriptor 已进入 TS 泛型类型映射、typed fast path 判定、direct C++ `TypedArray<T>` thunk 与小游戏 typed ABI manifest；结构化 Dictionary 类型已覆盖 GraphEdit/VisualShader、NavigationAgent、JSONRPC、Time、CodeHighlighter、RegExMatch、HTTPClient、AudioStream、PhysicsDirectSpaceState、RenderingServer shader/surface data、IP、XR/TextServerManager、TextServer、AStarGrid2D、DisplayServer、CodeEdit、JavaClass、OpenXR、ScriptLanguage/ScriptExtension 反射与文档元数据；当前 generated d.ts 已无 `GodotArray<GodotDictionary<string, GodotVariant>>` 或 `GodotDictionary<string, GodotVariant>` 命中；`typedarray::Array`、未知 Variant、未结构化 Dictionary 仍保留 explicit slow path reason，不伪装成 typed；Array/Dictionary/Variant signal payload 已支持递归容器转换，嵌套对象引用可按 `typedClassId` 包装为 Full API TS wrapper；Callable 方法参数已支持 TS 函数和 CallableVariant 进入 native/web 字典调度闭环；V8/QuickJS direct native wrapper 已具备 complex Variant slot，raw JS Function 通过后端 `CallableCustom` 转 Godot `Callable`，`Vector4/Quaternion/Basis/Transform3D/Rect2` builtin value 已从 `NativeGodotVariantCodec` slow path 推进到 typed ABI slot；utility function native fast path 已覆盖当前可闭合集合，MethodBind::ptrcall 已扩展到 0-14 参数固定容量签名族，builtin value method 已有 generated facade、JS 本地快路径样本与 methodId 查 generated native table 后的 native ptrcall 样本闭环；更多 builtin/class method 性能覆盖仍需继续深化 | 大多数 Godot API 已有可补全类型入口，常规 `connectXxx(fn)` 可进入 native signal 事件链路；常见对象、值类型、PackedArray、编码型 typedarray 属性、已结构化的 Dictionary、显式嵌套 Array 容器以及 Array/Dictionary/Variant 嵌套 signal payload 已能得到 TS wrapper；utility function 已进入 typed bridge 调度协议，可闭合签名已走 native fast path；Callable 方法参数在字典调度和 V8/QuickJS direct wrapper 两条链路均有闭环；builtin value method 已有 prototype facade、局部 JS 本地快路径与 generated native table ptrcall 样本闭环，剩余重点是更多 builtin/class method ptrcall 性能化、JSC/Node.js 运行目标和长期商业项目验证 |
| Worker 真实平台能力 | 本轮提供协议基线；微信/抖音 Worker 明确 unsupported | 需要 Worker 的小游戏业务必须使用主线程任务或平台能力 |
| 性能外宣 | 已有 direct benchmark 工具，但本轮不声明整体超过 GodotJS | 对外发布时只能陈述已测场景，不能泛化 |

补充：`PURE_BUILTIN_METHOD_JS_FAST_PATHS` 已把一批数学定义明确的 builtin value pure method 下沉到 JS 本地执行，覆盖 `Vector2/Vector3/Vector4.length/length_squared/distance_to/distance_squared_to/normalized/dot/abs/sign/floor/ceil/is_finite`、`Vector2i/Vector3i/Vector4i.length/length_squared/distance_to/distance_squared_to/abs/sign`、`Vector2.cross`、`Vector3.cross`、`Quaternion.length/length_squared/normalized/dot`、`Rect2/Rect2i.get_center/get_area/has_area`、`AABB.get_center/get_volume/has_volume/has_surface` 和 `Color.lerp`。这类调用不会进入 typed bridge，属于比 generic Variant 和 native builtin bridge 更短的路径；但这不等价于“所有 builtin/class method 已全量 ptrcall 化”，剩余差距仍是更多 API 专属 Dictionary schema、更多 class/builtin method 覆盖、JSC/Node.js 目标和长期商业项目验证。

## 与 GodotJS 的架构差异

GodotJS 的优势是成熟 ScriptLanguage 体验、多 JS 引擎、Worker/async module 生态和更长时间的生产验证。JsBradge 当前路线是：

```text
TS generated facade -> native object handle -> generated typed binding -> Godot C++ API
```

小游戏平台使用：

```text
TS generated facade -> typed ABI manifest -> host JSVM -> Godot WebGL direct
```

这个路线的商业价值是：Windows/Android/编辑器走内嵌 JS 引擎，微信/抖音走宿主 JSVM，同一份 TS 业务不需要平台重写。性能优势只在 typed fast path 覆盖的成员上成立；进入 `variant-slow-path` 的成员不能按 fast path 口径外宣。

## 当前结论

在当前排除 macOS、iOS、JSC、Node.js 运行目标的范围内，JsBradge 已具备启动大型商业项目的框架基线：TS 脚本挂载、对象模型、Full API Registry 生成的 Godot 全 API、Windows/Android/微信/抖音链路、Worker/async module 协议和验收门禁已闭合。

它与 GodotJS 的主要差距不再是“是否有全量 API 入口”，也不再包含类枚举、global enums、bitfield 枚举、类常量、global constants、utility functions、builtin class metadata、TypedArray、Dictionary、Callable、Signal、PackedArray、对象引用、Signal payload handler 类型入口、常规 `connectXxx(fn)` 运行时注册、Callable 方法参数的 TS 函数/CallableVariant 字典调度闭环、V8/QuickJS direct native wrapper complex slot、`Vector4/Quaternion/Basis/Transform3D/Rect2` builtin value typed ABI slot、当前可闭合 utility function native fast path、builtin value method generated facade 与 methodId 查 generated native table 后的 native ptrcall 样本闭环、MethodBind::ptrcall 0-14 参数固定容量签名族、Godot 编码型 typedarray descriptor 的 TS 泛型映射、typed fast path 判定、direct C++ `TypedArray<T>` thunk、已完成的 GraphEdit/VisualShader/NavigationAgent/JSONRPC/Time/CodeHighlighter/RegExMatch/HTTPClient/AudioStream/PhysicsDirectSpaceState/RenderingServer/IP/XR/TextServer/TextServerManager/AStarGrid2D/DisplayServer/CodeEdit/JavaClass/OpenXR/ScriptLanguage/ScriptExtension 结构化 Dictionary facade，以及对象引用/Vector2/Vector3/Color/Rect2/Quaternion/Basis/Transform3D/Vector4 与 Array/Dictionary/Variant 嵌套 signal payload 自动转换的问题；这些内容已从 Full API Registry 生成到 TS facade 与稳定 ID，并在 native/web 字典调度、信号 callbackId 事件链路、V8/QuickJS direct wrapper、NativeGodotVariantCodec 兜底、生成式 utility thunk、builtin method generated table ptrcall 和 MethodBind ptrcall metadata 路径形成闭环。当前 generated d.ts 已无 `GodotArray<GodotDictionary<string, GodotVariant>>` 或 `GodotDictionary<string, GodotVariant>` 命中；剩余差距集中在更多 builtin/class method ptrcall/direct call 覆盖深度、JSC/Node.js 运行目标、编辑器生态成熟度、真实性能 benchmark 和长期商业项目验证。Full API Registry 是 API 可用性来源。旧 `commercial-typed-api.exposure.json` 仅作为 fast path profile 的迁移输入。大型商业项目落地时，默认面向全量 Godot API；只有需要性能裁剪、包体裁剪或强制 typed/ptrcall 时才调整 profile，并持续把 slow path 压缩为 typed fast path。
