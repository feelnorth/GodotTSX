---
name: api-overview
title: "JsBradge API 概览"
tags: ["project", "api", "overview"]
---

# API 概览

## Godot Typed 商业 JS API

- `createJsBradgeRuntime(options)`：创建商业运行时，默认暴露 `typed` Godot API 与平台适配能力。
- `GodotTypedApi`：typed binding 入口，通过 `NativeTypedBindingBridge` 包装 Godot 对象 handle。
- `TypedGodotObject.callTypedMethod(methodId, args)`：生成类调用 Godot 方法的统一热路径，业务层不直接拼字符串操作。
- `NativeTypedBindingBridge.wrapTypedObject(classId, objectHandle)`：把 Godot 对象 handle 包装为 JS typed object。
- `NativeTypedBindingBridge.callTypedMethod(classId, objectHandle, methodId, args)`：用于测试、内存桥和宿主桥的 typed method 调用入口。
- 原生/编辑器商业链路是 `TS -> Native JS Runtime -> native-typed-binding -> Godot MethodBind/ptrcall`。
- 小游戏商业链路是 `TS -> 宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct`。
- 旧 PAPI facade、GDScript dispatcher 和字符串 op 只作为历史基线、诊断和迁移对照，不属于商业热路径。

## 生成 API

- Full API Registry 是 API 可用性来源。旧 `commercial-typed-api.exposure.json` 仅作为 fast path profile 的迁移输入。
- 项目组新增 Godot API 使用需求时默认面向全量 Godot API；只有需要性能裁剪、包体裁剪或强制 typed/ptrcall 时才调整 profile。
- `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`：从 Godot `extension_api.json` 风格数据生成 TypeScript typed API、method id、class id 和 C++ typed binding 注册表。
- `js-core/generated/godot.typed.generated.ts`：生成类入口，业务代码通过强类型类调用 Godot。
- `js-core/generated/godot.typed.ids.ts`：生成 Godot class/method/signal id，避免运行时字符串 op 分发。
- `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`：生成原生 typed binding 注册表，连接 Godot `MethodBind` 与 JS typed 参数。
- `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`：生成 MethodBind::ptrcall hotspot metadata；当前固定容量签名族支持 0-14 参数槽，`TextEdit.search(String,int,int,int): Vector2i` 与 `GraphNode.set_slot` 10 参数调用已作为真实 Godot headless 验证样本。
- PackedArray typed value family 已纳入生成器、native codec、typed return、QuickJS/V8/JSC direct wrapper 和小游戏 typed ABI；覆盖 `PackedByteArray`、`PackedInt32Array`、`PackedInt64Array`、`PackedFloat32Array`、`PackedFloat64Array`、`PackedStringArray`、`PackedVector2Array`、`PackedVector3Array`、`PackedVector4Array`、`PackedColorArray`。MethodBind::ptrcall 的 PackedArray 参数/返回主路径使用 typed codec 与 typed return，不以 Variant slow path 作为高性能主路径。
- `tools/godot-structured-dictionary-schema/structured-dictionary-schema.json`：结构化 Dictionary schema 的单一来源。项目组新增 API 专属 Dictionary 时，先在 `js-core/godot-variant-types.ts` 增加可证明的类型别名，再在该 schema 中登记 property、method return、method argument 或 signal argument 映射；两个生成器会同步消费同一份 schema，避免 Full API 与 typed API 漏改一边。
- 生成类会展开 Godot 继承链，例如 UI、节点、输入、资源等 API 可以通过 typed facade 逐步暴露。
- 属性统一生成 `setXProperty(value)`；当不与手写便捷 API 冲突时，也生成 `setX(value)` 这种更适合业务代码的 setter。
- 方法返回 Godot 对象时会按 typed object handle 包装成生成 API 类。
- 生成器已通过 Godot API fixture 和真实 API dump 回归，覆盖 class wrapper、singleton accessor、method id 和 C++ 注册表生成。
- 生成器会在 TypeScript 侧重命名 Godot 参数/成员撞名，例如 `class`、`default`、`arguments`、`args`、`_get_rid`/`get_rid` 和 `release` 属性；桥接调用仍保留原始 Godot 方法名与参数顺序。
- `InputApi` 提供商业常用输入 facade：鼠标按钮 down/up/pressed、鼠标位置、触点数量、触点位置列表、键盘 down/up/pressed、物理按键 pressed、action pressed 和 vector。
- 当前 Full API facade 覆盖 classes、继承成员、properties、methods、signals、singletons、global enums、utility functions、builtin class metadata 和 builtin method 稳定 ID；Godot 编码型 `typedarray::VariantType/ClassId:ClassName` descriptor 已映射为 TS 泛型类型，例如 `GraphEdit.connections: GodotArray<GodotGraphEditConnectionDictionary>`、`Compositor.compositorEffects: GodotArray<CompositorEffect>`、`RichTextLabel.customEffects: GodotArray<RichTextEffect>`、`Font.fallbacks: GodotArray<Font>`、`Shortcut.events: GodotArray<InputEvent>`；结构化 Dictionary 类型已覆盖 GraphEdit/VisualShader 连接字典、NavigationAgent waypoint/link details、JSONRPC 请求/响应、Time 日期时间字典、CodeHighlighter 颜色字典、RegExMatch names、HTTPClient response headers、AudioStreamOggVorbis/AudioStreamWAV tags、PhysicsDirectSpaceState2D/3D 查询结果字典、RenderingServer shader 参数列表与 surface data、IP 本地网卡列表、XR/TextServerManager 接口列表、TextServer glyph/cache 字典、AStarGrid2D 点数据、DisplayServer TTS voice 列表、DisplayServer 文件对话框 options、CodeEdit 补全字典、JavaClass 方法列表、AudioStream 参数列表、OpenXR composition layer 属性列表、ScriptLanguage 模板/堆栈/公共函数/公共注解，以及 `Object`/`ClassDB`/`Script`/`ScriptExtension` 的反射与文档元数据字典（`GodotPropertyInfoDictionary`、`GodotMethodInfoDictionary`、`GodotSignalInfoDictionary`、`GodotSignalConnectionInfoDictionary`、`GodotHttpHeadersDictionary`、`GodotAudioTagsDictionary`、`GodotPhysicsIntersection2D/3D`、`GodotPhysicsRayResult2D/3D`、`GodotPhysicsRestInfo2D/3D`、`GodotNetworkInterfaceDictionary`、`GodotTextToSpeechVoiceDictionary`、`GodotVisualShaderNodeConnectionDictionary`、`GodotTextServerGlyphDictionary`、`GodotTextServerFontSizeCacheInfoDictionary`、`GodotAStarGridPointDataDictionary`、`GodotCodeCompletionOptionDictionary`、`GodotJavaMethodInfoDictionary`、`GodotAudioStreamParameterInfoDictionary`、`GodotScriptDocumentationClassDictionary`、`GodotRenderingServerSurfaceDataDictionary`）；当前 `js-core/generated/*.d.ts` 已无 `GodotArray<GodotDictionary<string, GodotVariant>>` 或 `GodotDictionary<string, GodotVariant>` 命中，仍保留的 `GodotArray<GodotArray<GodotVariant>>` 是 blend shape/packet 这类 Godot 本身未给出元素静态结构的数组；utility function 已具备 typed bridge 调度入口，静态签名、Variant 数学、Variant 查询/转换、Packed/RID、对象生命周期和 vararg utility function 已生成 native fast path；builtin value method 已生成 prototype facade，`Vector2.length/normalized/dot`、`Vector3.normalized/dot` 和 `Color.lerp` 已进入 JS 本地快路径，`typed.builtin.call` 的 `methodId -> generated native table -> variant_get_ptr_builtin_method` 链路完成 `String.length`、`Vector2.length`、`Vector3.normalized/dot`、`Rect2.has_point`、`Color.lerp`、`Quaternion.normalized`、`Transform3D.translated` 多类型 headless 验证，JS 侧不再传方法名、hash、返回类型或参数类型；MethodBind::ptrcall 已扩展到 0-14 参数固定容量签名族，剩余重点是更多 builtin/class method 性能覆盖和无法用固定签名表达的 API。

本轮高性能路径新增 `PURE_BUILTIN_METHOD_JS_FAST_PATHS` 规则表：`Vector2`、`Vector3`、`Vector4` 的 `length`、`length_squared`、`distance_to`、`distance_squared_to`、`normalized`、`dot`、`abs/sign/floor/ceil/is_finite` 等纯值类型方法，`Vector2i`、`Vector3i`、`Vector4i` 的 `length`、`length_squared`、`distance_to`、`distance_squared_to`、`abs`、`sign`，`Vector2.cross`、`Vector3.cross`、`Quaternion.length/length_squared/normalized/dot`、`Rect2/Rect2i.get_center/get_area/has_area`、`AABB.get_center/get_volume/has_volume/has_surface`、`Color.lerp` 会在 JS facade 本地完成，不跨 typed bridge。涉及插值分支、角度符号、引擎状态或语义不易静态证明的方法仍走 native builtin bridge。

## JS typed 对象代理

- `TypedGodotObject`：Godot Object 的 typed 代理基类。
- `TypedObjectHandle`：Godot 对象在 JS 侧的 opaque handle。
- `NativeTypedGodotObject`：原生宿主注入的对象包装，暴露 `call(methodId, ...args)`。
- `Vector3` 等值类型进入 typed 参数 ABI 时按结构化 typed value 编码。
- `GodotTypedApi.wrapObject()`：把对象 handle 包装成生成类实例。
- `createMemoryTypedBindingBridge()`：用于自动门禁和纯 JS 回归的内存 typed bridge。

## Variant 类型

- `Vector2(x, y)`
- `Vector2i(x, y)`
- `Vector3(x, y, z)`
- `Vector3i(x, y, z)`
- `Vector4(x, y, z, w)`
- `Vector4i(x, y, z, w)`
- `Rect2(x, y, width, height)`
- `Rect2i(x, y, width, height)`
- `Color(r, g, b, a)`
- `Quaternion(x, y, z, w)`
- `Plane(normal, d)`
- `Basis(x, y, z)`
- `Transform2D(x, y, origin)`
- `Transform3D(basis, origin)`
- `Projection(x, y, z, w)`
- `PackedByteArray(values)`
- `PackedInt32Array(values)`
- `PackedInt64Array(values)`
- `PackedFloat32Array(values)`
- `PackedFloat64Array(values)`
- `PackedStringArray(values)`
- `PackedVector2Array(values)`
- `PackedVector3Array(values)`
- `PackedVector4Array(values)`
- `PackedColorArray(values)`
- `RID(id, valid)`
- `CallableVariant(target, method)`
- `SignalVariant(target, signalName)`
- `ObjectRef.toVariant()`
- `toGodotVariant(value)`
- 数组和字典会递归规范化；typed binding 热路径优先使用 `JsBradgeTypedValue`，返回值边界仍可复用 Godot `Variant` 包装层。
- 小游戏 complex variant kind 与 native 保持一致：`PACKED_BYTE_ARRAY=109`、`PACKED_FLOAT32_ARRAY=110`、`PACKED_FLOAT64_ARRAY=111`、`PACKED_INT32_ARRAY=112`、`PACKED_VECTOR2_ARRAY=113`、`PACKED_VECTOR3_ARRAY=114`、`PACKED_COLOR_ARRAY=115`、`PACKED_INT64_ARRAY=116`、`PACKED_STRING_ARRAY=117`、`PACKED_VECTOR4_ARRAY=118`。这些编号是跨微信/抖音 typed ABI 的兼容边界，后续新增 kind 只能追加，不能重排。
- `RID` 在跨 VM 场景中作为 opaque 描述/内部 handle 往返，不从裸 id 伪造真实引擎 RID；`Callable` / `Signal` 后续通过 typed callback 与 signal binding 产品化。

## Typed bridge 命令

- `typed.method.call`：小游戏 typed ABI 与原生 typed binding 的统一语义事件。
- `typed.object.wrap`：包装 Godot 对象 handle。
- `typed.signal.connect`：后续 signal typed callback 能力边界。
- 商业协议只接受 typed ABI / typed binding 主路径；旧 demo 业务命令和字符串 PAPI op 不作为商业验收目标。

## 旧 GDScript reference

- `BridgeRuntime.dispatch(command: Dictionary)`：历史 reference 命令入口。
- `BridgeRuntime.dispatch_json(json_text: String)`：历史 reference JSON 命令入口。
- `BridgeRuntime._handle_api_call(payload: Dictionary)`：历史通用 API dispatcher。
- 旧 `papi.*` 操作仅用于 baseline、诊断和兼容回归；商业入口、发布包主路径和最终验收报告不得依赖它。

## 商业运行时与平台

- `createJsBradgeRuntime(options)`：创建商业运行时，包含 `typed` API 和 platform。
- `createMiniGamePlatform(wx)`：创建微信或内存平台适配。
- `MemoryMiniGamePlatform` / `WeChatMiniGamePlatform`：生命周期、存储、触摸、音频、资源路径和能力检测。
- `WeChatGodotWasmBridgeTransport.send(command)`：向 Godot dispatcher/module 发送桥接命令；返回 `BridgeResult` 或 `Promise<BridgeResult>`。
- `WeChatGodotWasmBridgeTransport.attachDispatcher(dispatcher)` / `attachModule(module)`：绑定 Godot 侧 dispatcher 或 WASM module，并自动 replay pending command。
- `WeChatGodotWasmBridgeTransport.waitUntilReady(timeoutMs)` / `isReady()` / `pendingCount()`：暴露 WASM ready 与队列状态。
- `WeChatGodotWasmBridgeTransport.receiveEvent(event)` / `addEventListener(listener)` / `takeEvents()`：接收 Godot JSON event/signal，并可转发给 runtime host。
- `WeChatGodotWasmBridgeTransport.debugSnapshot()`：输出 ready、pending、event 和 dispatch 入口状态，便于微信开发者工具接入时排查。

## 商业示例

- `sample-game/commercial-mini-game.mjs`：用 generated typed binding 创建 `RigidBody3D` 和 `Node3D`，通过 `Node.add_child` 挂到根节点，设置 `Node3D.position`，调用 `RigidBody3D.apply_central_impulse`，并连接 `Node.ready` typed signal。
- `tests/commercial-validation.mjs`：验证商业示例产生的 Godot API 操作能通过 typed facade 到达桥接层。
- `tests/wechat-wasm-transport-regression.mjs`：验证 ready/pending replay、direct module、`ccall`、异步返回、timeout 和 Godot event 回灌。
- `tests/export-interface-regression.mjs` / `tests/export-interface-types.ts`：验证每一个运行时导出接口和类型/interface 导出。
- `tests/real-godot-api-generation.cjs`：复用或导出真实 Godot 4.6.2 API dump，在 `.generated-checks/` 中生成 full wrapper 并执行 strict 编译。
- `godot-js-bridge-demo/tests/headless_native_runtime_*_validation.gd`：在真实 Godot headless 工程中验证原生 runtime、typed lifecycle、稳定性和 soak。
