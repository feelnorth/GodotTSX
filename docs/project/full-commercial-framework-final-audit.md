# JsBradge 全量 Godot API 与高性能 typed binding 最终审计

autoEvidenceClosed=true

## 阶段 1：全量 Godot API 通用层
- 证据文件：存在 `.generated/godot-full-api-registry/godot-full-api-registry.json`
- API 来源：real-godot-extension-api，.tools/godot-cpp/gdextension/extension_api.json
- 类数量：944
- 方法数量：15678
- 属性数量：4016
- 信号数量：414
- 空成员类：133，原因来自 Godot API dump，不作为手写占位符处理。
- TS facade：存在 `js-core/generated/godot.full.generated.ts`
- 枚举/常量：enumCount=718，bitfieldEnumCount=0，constantCount=153，TS facade 已生成类枚举、bitfield 枚举、类常量与稳定 ID，证据来自 `GODOT_FULL_ENUM_IDS`、`GODOT_FULL_CONSTANT_IDS`、`GODOT_FULL_ENUM_BITFIELD_FLAGS`。
- Non-class API：globalEnums=22，globalConstants=0，utilityFunctions=114，builtinClasses=38，totalBuiltinMethods=998，totalBuiltinMembers=62，nonClassFacadeEvidence=true。
- Non-class 稳定 ID：证据来自 `GODOT_FULL_GLOBAL_ENUM_IDS`、`GODOT_FULL_GLOBAL_CONSTANT_IDS`、`GODOT_FULL_UTILITY_FUNCTION_IDS`、`GODOT_FULL_BUILTIN_CLASS_IDS`。
- Builtin method facade：generatedBuiltinMethodIds=998，generatedBuiltinMethodFacades=273，builtinMethodFacadeEvidence=true，GODOT_FULL_BUILTIN_METHOD_IDS 已覆盖 registry 中 builtin class method 的稳定 ID；值类型 prototype facade 同时支持 callBuiltinMethod 桥接和 JS 本地快路径，基线覆盖 Vector2.length/normalized/dot、Vector3.normalized/dot 和 Color.lerp；当前本地快路径由 PURE_BUILTIN_METHOD_JS_FAST_PATHS 规则表生成，扩展覆盖 Vector2/Vector3/Vector4 的 length、length_squared、distance_to、distance_squared_to、normalized、dot、abs/sign/floor/ceil/is_finite 等 pure method，Vector2i/Vector3i/Vector4i 的 length、length_squared、distance_to、distance_squared_to、abs、sign，Vector2.cross、Vector3.cross、Quaternion.length/length_squared/normalized/dot、Rect2/Rect2i.get_center/get_area/has_area、AABB.get_center/get_volume/has_volume/has_surface 和 Color.lerp。
- Builtin method native ptrcall：builtinMethodNativePtrcallEvidence=true，builtinMethodGeneratedNativeTableEvidence=true，typed.builtin.call 使用 Godot GDExtension `variant_get_ptr_builtin_method`，签名来源为 methodId -> generated native table -> ptr builtin method，并通过 String.length、Vector2.length、Vector3.normalized/dot、Rect2.has_point、Color.lerp、Quaternion.normalized、Transform3D.translated 的 Godot headless 多类型验证闭合。
- utility function 运行时入口已进入 typed bridge 协议：TypeScript facade 通过 `NativeTypedBindingBridge.callUtilityFunction()` 发出 `typed.utility.call`，不再停留在 `.d.ts` 声明。
- Registry-first 对象构造模型：registryFirstObjectConstructorEvidence=true，constructibleClassCount=809，nonConstructibleClassCount=135，nonConstructibleConstructorSamples=AnimationMixer, Tweener, CollisionObject3D；不可实例化类只保留 protected handle-wrapper constructor，native 不注册 constructor。
- utility function native fast path：utilityNativeFastPathFunctions=114，utilityPtrcallCandidates=103，typed.utility.call native fast path 已生成；静态签名 utility function、9 个 Variant 数学 utility、5 个 Variant 查询/转换 utility、6 个 Packed/RID utility、4 个对象生命周期 utility、12 个 vararg utility 通过生成式 native thunk 调用 Godot UtilityFunctions。
- Variant 数学 utility native fast path：floor, ceil, round, abs, sign, snapped, lerp, wrap, clamp。返回值通过真实 Godot Variant slow-path 编码回传，不伪装成 number-only API。
- Variant 查询/转换 utility native fast path：typeof, type_convert, var_to_str, str_to_var, hash。其中 Godot C++ 绑定将 API 名称 `typeof` 映射为 `UtilityFunctions::type_of`，生成器显式记录该映射。
- Variant 查询/转换 utility runtime 验证：utilityVariantQueryRuntimeEvidence=true，Godot headless 已通过 typed.utility.call 验证 typeof、type_convert、var_to_str、str_to_var、hash 的 native thunk 语义。
- Packed/RID utility native fast path：rand_from_seed, var_to_bytes, bytes_to_var, var_to_bytes_with_objects, bytes_to_var_with_objects, rid_from_int64。PackedByteArray、PackedInt64Array、RID 返回值通过真实 Godot Variant slow-path 编码回传，不伪装成 JSON 或 int handle。
- Packed/RID utility runtime 验证：utilityPackedRidRuntimeEvidence=true，Godot headless 已通过 typed.utility.call 验证 rand_from_seed、var_to_bytes、bytes_to_var、var_to_bytes_with_objects、bytes_to_var_with_objects、rid_from_int64 的 native thunk 语义。
- 对象生命周期 utility native fast path：weakref, instance_from_id, is_instance_valid, is_same；utilityObjectLifecycleRuntimeEvidence=true。Godot headless 已通过 typed.utility.call 验证 weakref、instance_from_id、is_instance_valid、is_same，WeakRef.get_ref 通过 generated typed method 返回 TypedObjectRef；该类对象语义 Variant 返回禁止进入 MethodBind ptrcall hotspot。
- vararg utility native fast path：max, min, str, print, print_rich, printerr, printt, prints, printraw, print_verbose 等 12 项；utilityVarargRuntimeEvidence=true。Godot headless 已通过 typed.utility.call 验证 max、min、str 的变参 native thunk 语义；print/push 系列进入同一生成式固定容量 vararg thunk，不通过字符串 op 分发。
- 复杂 utility generic 边界：utilityGenericVariantFunctions=0；当前 registry 中 vararg/object/Packed/RID 等已闭合的 utility 已进入 native fast path，未来新增 Array/Dictionary/Callable 等复杂签名必须有语义证据后才能进入 fast path。

## 阶段 2：自动 typed fast path
- 证据文件：存在 `.generated/godot-typed-fast-path/godot-typed-fast-path-report.json`
- totalMembers=20108
- typedFastPathMembers=18187
- unsupportedMembers=0
- 结论边界：typed fast path 由 registry 和类型分析自动生成，不再以篮球样例或平台适配代码作为 API 可用性来源。

## 阶段 3：复杂类型补齐
- 证据文件：存在 `js-core/godot-variant-types.ts`
- 覆盖边界：复杂 Variant 类型进入 generic path；可静态证明的基础类型、Vector、NodePath、StringName 等进入 typed path。
- Full API facade 强类型：complexFacadeEvidence=true，覆盖 TypedArray、Dictionary、Callable、Signal、PackedArray 和 Godot 对象引用的 TS 类型入口。
- 结构化 Dictionary facade：structuredDictionaryFacadeEvidence=true；GraphEdit/VisualShader 连接字典、NavigationAgent waypoint/link details、JSONRPC 请求/响应、Time 日期时间字典、CodeHighlighter 颜色字典、RegExMatch names、Object/ClassDB/Script/ScriptExtension 反射元数据字典、PhysicsDirectSpaceState2D/3D 查询结果字典、RenderingServer shader 参数列表与 surface data、IP 本地网卡列表、XR/TextServerManager 接口列表、TextServer glyph/cache 字典、AStarGrid2D 点数据、DisplayServer TTS voice 列表、CodeEdit 补全字典、JavaClass 方法列表、AudioStream 参数列表、OpenXR composition layer 属性列表、ScriptLanguage 模板/堆栈/公共函数/公共注解、ScriptExtension 文档字典已进入 Full API 与 typed API 的 TS 类型入口。
- 结构化 Dictionary 新增证据：HTTPClient response headers 已映射为 GodotHttpHeadersDictionary；AudioStreamOggVorbis/AudioStreamWAV tags 已映射为 GodotAudioTagsDictionary；PhysicsDirectSpaceState2D/3D 的 intersect_point、intersect_shape、intersect_ray、get_rest_info 已映射为 GodotPhysicsIntersection2D/3D、GodotPhysicsRayResult2D/3D、GodotPhysicsRestInfo2D/3D；RenderingServer shader parameter list 复用 GodotPropertyInfoDictionary；IP.get_local_interfaces 映射为 GodotNetworkInterfaceDictionary；DisplayServer.tts_get_voices 映射为 GodotTextToSpeechVoiceDictionary；VisualShader.get_node_connections 映射为 GodotVisualShaderNodeConnectionDictionary；TextServer glyph 与 font cache 映射为 GodotTextServerGlyphDictionary、GodotTextServerFontSizeCacheInfoDictionary；AStarGrid2D.get_point_data_in_region 映射为 GodotAStarGridPointDataDictionary；Engine.get_copyright_info、ProjectSettings.get_global_class_list、DisplayServer.file_dialog_with_options_show options、CodeEdit completion、JavaClass.get_java_method_list 已映射为 GodotJavaMethodInfoDictionary/GodotJavaMethodArgumentInfoDictionary；AudioStream._get_parameter_list 已映射为 GodotAudioStreamParameterInfoDictionary；OpenXRExtensionWrapper._get_viewport_composition_layer_extension_properties 复用 GodotPropertyInfoDictionary；ScriptLanguageExtension 模板/堆栈/公共函数/公共注解已映射为 GodotScriptTemplateDictionary、GodotScriptStackInfoDictionary、GodotScriptDocumentationMethodDictionary、GodotScriptDocumentationSignalDictionary、GodotScriptDocumentationPropertyDictionary、GodotScriptDocumentationConstantDictionary、GodotScriptDocumentationAnnotationDictionary；ScriptExtension.get_documentation 已映射为 GodotScriptDocumentationClassDictionary；RenderingServer.mesh_create_from_surfaces 已升级为 GodotRenderingServerSurfaceDataDictionary，并包含 GodotRenderingServerSurfaceLodDictionary。
- Godot 编码型 typedarray descriptor 已进入 TS 泛型类型映射：例如 GraphEdit.connections 为 GodotArray<GodotGraphEditConnectionDictionary>，Compositor.compositorEffects 为 GodotArray<CompositorEffect>，RichTextLabel.customEffects 为 GodotArray<RichTextEffect>，Font.fallbacks 为 GodotArray<Font>，Shortcut.events 为 GodotArray<InputEvent>。
- 嵌套容器显式泛型：typedarray::Array 仍生成 GodotArray<GodotArray<GodotVariant>>，当前样本包括 Mesh.surface_get_blend_shape_arrays、OggPacketSequence.packet_data 和 RenderingServer.mesh_surface_get_blend_shape_arrays；RenderingServer.mesh_create_from_surfaces 已升级为 GodotRenderingServerSurfaceDataDictionary，不再保留泛型 Dictionary 参数。
- Builtin value facade：builtinValueFacadeEvidence=true，Vector4/Quaternion/Basis/Transform3D/Rect2 已作为一等 TS class 暴露；PackedVector4Array、Node3D quaternion/basis/transform 返回值和 GraphEdit Rect2 signal payload 已进入 generated facade。
- Signal payload handler：signalCallbackFacadeEvidence=true，Full API facade 已生成信号 payload handler 类型，例如 Timer、NavigationAgent3D、Area3D；connect 方法支持 handler 函数或 callbackId 字符串。
- Signal payload 自动转换：signalPayloadNormalizerEvidence=true；signal payload 自动转换：对象引用、Vector2、Vector3、Color 已接入 Full API generated facade。
- Signal payload 递归容器转换：recursiveSignalPayloadNormalizerEvidence=true；Array/Dictionary/Variant signal payload 已支持递归转换 Vector2、Vector3、Color、Rect2、Quaternion、Basis、Transform3D、Vector4 和携带 typedClassId 的 TypedObjectRef。
- Native complex Variant slot：nativeComplexVariantSlotEvidence=true，typed ABI 已提供 `VARIANT` 参数槽，复杂参数不再降级为 nil。
- PackedArray typed value family：packedArrayTypedValueFamilyEvidence=true，覆盖 PackedByteArray、PackedInt32Array、PackedInt64Array、PackedFloat32Array、PackedFloat64Array、PackedStringArray、PackedVector2Array、PackedVector3Array、PackedVector4Array、PackedColorArray；native typed codec、typed return、QuickJS/V8/JSC direct wrapper 与小游戏 typed ABI 均按真实 Godot Packed*Array 值编码，PackedVector4Array 已纳入完整类型族。
- V8 direct native wrapper 复杂参数：nativeV8ComplexArgumentEvidence=true，JS Function 通过 `V8JsFunctionCallable` 转 Godot `CallableCustom`；Array/Dictionary/TypedObjectRef/Callable target+method 仍进入 Godot Variant slow path；Vector4/Quaternion/Basis/Transform3D/Rect2 builtin value 已通过 `v8_builtin_object_to_typed_value` 进入 typed ABI slot，并通过 typed return builder 返回带 `__godotType` 的 JS 对象，避免 Vector4 被 x/y/z 形状误判为 Vector3。
- QuickJS direct native wrapper 复杂参数：nativeQuickJsComplexArgumentEvidence=true，JS Function 通过 `QuickJsFunctionCallable` 转 Godot `CallableCustom`；Array/Dictionary/TypedObjectRef/Callable target+method 仍进入 Godot Variant slow path；Vector4/Quaternion/Basis/Transform3D/Rect2 builtin value 已通过 `quickjs_builtin_object_to_typed_value` 进入 typed ABI slot，并通过 typed return builder 返回带 `__godotType` 的 JS 对象，避免 Vector4 被 x/y/z 形状误判为 Vector3。
- 运行时边界：信号 handler 函数对象自动注册到 callbackId 的运行时闭环：已完成；signal connect 的 native/mini-game 事件链路仍以 callbackId 作为跨帧注册标识。Callable 方法参数：TS 函数、CallableVariant、V8/QuickJS raw JS Function 已分别接入 native/web 字典调度和 direct native wrapper 闭环。Builtin value method 已有 generated facade 与 methodId 查 generated native table 后的 native ptrcall 样本闭环；更多 API 专属 Dictionary schema、复杂 utility、更多 class ptrcall 性能化、JSC/Node.js 运行目标仍是后续深化边界。

## 阶段 4：ptrcall/direct call 高性能路径
- 证据文件：存在 `native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp`
- nativeDirectCallMembers=13710，nativeDirectPropertyMembers=3763，这些成员由 typed fast-path analyzer 从真实 Godot API registry 自动筛选；其中属性快路径通过 getter/setter 签名安全证明生成，代表当前可用 native direct call 覆盖，不是篮球样例特调。
- callableVariantSlotDirectEvidence=true
- callableVariantSlotDirectCount=93
- callableVariantSlotDirectMembers=MultiplayerSpawner.set_spawn_function, MultiplayerSpawner.get_spawn_function, SceneMultiplayer.set_auth_callback, SceneMultiplayer.get_auth_callback, JSONRPC.set_method, TextEdit.set_tooltip_request_func, RenderingServer.request_frame_drawn_callback
- callableVariantSlotDirectBoundary=Callable 参数和返回值通过真实 Variant::CALLABLE 槽进入 generated typed direct thunk；同时含 Variant、Array、Dictionary、typedarray 或虚方法的混合签名继续保留在显式边界中。
- profilePtrcallCandidates=11（热点 hot/profile 子集），ptrcallCandidates=11，用于标识需要优先做 MethodBind::ptrcall 或更细 native thunk 压测的热点，不代表完整 direct call 覆盖。
- methodBindPtrcallHotspots=16986，methodBindStaticResolvedMarkers=0。静态生成文件只登记热点元数据，不把 resolved 写死为 true；真实 resolved 证据来自 Godot headless 运行时验证。
- methodBindResolverEntrypoint=true
- methodBindRuntimeValidationScript=true
- methodBindDispatchEntrypoint=true
- methodBindDispatchValidationScript=true
- methodBindMethodDispatchValidationScript=true
- methodBindSignatureFamilyDispatch=true
- methodBindSignatureFamilyCandidates=13210
- methodBindSignatureFamilyCandidateSignatures=method:AABB(), method:AABB(RID), method:Animation(StringName), method:AnimationLibrary(StringName), method:AnimationNode(StringName), method:AnimationNodeStateMachineTransition(int), method:AnimationPlayer(int), method:AnimationRootNode(), method:AnimationRootNode(int), method:Array() 等 2145 项
- methodBindSignatureFamilyExpansion=true
- methodBindMultiArgSignatureFamilyDispatch=true
- methodBindMultiArgSignatureFamilyExpansion=true
- methodBindMultiArgSignatureFamilyCandidates=2682
- methodBindMultiArgSignatureFamilyMaxArgs=14
- methodBindSignatureFamilyMaxArgs=14
- methodBindExtendedArgSignatureFamilyDispatch=true
- methodBindExtendedArgSignatureFamilyExpansion=true
- methodBindExtendedArgSignatureFamilyCandidates=323
- methodBindExtendedArgSignatureFamilyBoundary=当前 MethodBind::ptrcall 固定容量参数槽已扩展到 0-14 参数，并通过 TextEdit.search(String,int,int,int): Vector2i 与 GraphNode.set_slot(10 参数) 真实 Godot headless 验证；这仍不代表全量 MethodBind ptrcall 完成。
- methodBindObjectHandleSignatureFamilyDispatch=true
- methodBindObjectHandleSignatureFamilyExpansion=true
- methodBindObjectHandleSignatureFamilyCandidates=1216
- methodBindObjectHandleSignatureFamilyMembers=Node.add_child, Node.get_node
- methodBindObjectHandleSignatureFamilyBoundary=当前 Object handle 签名族覆盖 Godot Object 参数/返回值与 enum-as-int 参数；Callable 已作为独立 Variant 类型进入签名族；Signal 在 Godot 4.6.2 registry 中没有 MethodBind 参数/返回值样本。
- methodBindRidSignatureFamilyDispatch=true
- methodBindRidSignatureFamilyExpansion=true
- methodBindRidSignatureFamilyCandidates=1539
- methodBindRidSignatureFamilyMembers=CanvasLayer.get_canvas, NavigationAgent3D.set_navigation_map, NavigationAgent3D.get_navigation_map
- methodBindRidSignatureFamilyBoundary=当前 RID 签名族覆盖 MethodBind::ptrcall 的 RID 参数和 RID 返回值；RID 通过真实 Variant::RID 编码，不伪装成 int handle。
- methodBindVariantContainerSignatureFamilyDispatch=true
- methodBindVariantContainerSignatureFamilyExpansion=true
- methodBindVariantContainerSignatureFamilyCandidates=415
- methodBindVariantContainerSignatureFamilyMembers=Object.set_meta, Object.get_meta, LineEdit.set_structured_text_bidi_override_options, LineEdit.get_structured_text_bidi_override_options, GraphEdit.set_type_names, GraphEdit.get_type_names
- methodBindVariantContainerSignatureFamilyBoundary=当前 Variant/Array/Dictionary 签名族覆盖 MethodBind::ptrcall 的真实 Variant 容器参数和返回值；容器通过 Variant slow path 编码，不伪装成 JSON 字符串。
- methodBindPackedArraySignatureFamilyDispatch=true
- methodBindPackedArraySignatureFamilyExpansion=true
- methodBindPackedArraySignatureFamilyCandidates=480
- methodBindPackedArraySignatureFamilyMembers=Gradient.set_offsets, Gradient.get_offsets, Gradient.set_colors, Gradient.get_colors, Polygon2D.set_polygon, Polygon2D.get_polygon, NavigationObstacle3D.set_vertices, NavigationObstacle3D.get_vertices, VisualShaderNodeFrame.set_attached_nodes, VisualShaderNodeFrame.get_attached_nodes, VisualShaderNodeIntParameter.set_enum_names, VisualShaderNodeIntParameter.get_enum_names, GLTFAccessor.set_min, GLTFAccessor.get_min, OggPacketSequence.set_packet_granule_positions, OggPacketSequence.get_packet_granule_positions, AudioStreamWAV.set_data, AudioStreamWAV.get_data
- methodBindPackedArraySignatureFamilyBoundary=当前 PackedArray 签名族覆盖 MethodBind::ptrcall 的 Packed*Array 参数和返回值；PackedArray 使用真实 Godot Packed*Array typed codec 与 typed return 编码，不伪装成 JSON、普通 Array 或 Variant slow path 主路径。
- methodBindCallableSignatureFamilyDispatch=true
- methodBindCallableSignatureFamilyExpansion=true
- methodBindCallableSignatureFamilyCandidates=104
- methodBindCallableSignatureFamilyMembers=MultiplayerSpawner.set_spawn_function, MultiplayerSpawner.get_spawn_function, SceneMultiplayer.set_auth_callback, SceneMultiplayer.get_auth_callback
- methodBindCallableSignatureFamilyBoundary=当前 Callable 签名族覆盖 MethodBind::ptrcall 的 Callable 参数和 Callable 返回值；Callable 通过真实 Godot Variant::CALLABLE 编码，不伪装成字符串、JSON 或 int handle。
- methodBindVariantCallDispatch=true
- methodBindVariantCallCandidates=13
- methodBindVariantCallMembers=Object.call, Object.emit_signal, Node.rpc, Node.rpc_id, SceneTree.call_group, SceneTree.call_group_flags
- methodBindVariantCallBoundary=当前 vararg 方法不伪装成 ptrcall；Object.call/Object.emit_signal/Node.rpc 等 vararg 通过真实 GDExtension `object_method_bind_call` 走 MethodBind Variant call，避免退回字符串 `Object::callv(StringName)` 查找。
- methodBindMultiArgSignatureFamilyBoundary=当前多参数 MethodBind::ptrcall 覆盖 ABI 安全值类型、Object handle、RID、Variant 容器、PackedArray、Callable 的 2-14 参数方法；vararg 已用 MethodBind Variant call 单独覆盖，Signal 没有 MethodBind 签名样本。
- methodBindSignatureFamilyBoundary=methodBindSignatureFamilyCandidates 是 ABI 安全签名族候选；profile/hot member 仍是性能优先列表；本阶段不把未进入 ABI-safe 签名族的复杂/虚方法伪装成 ptrcall。
- fullTypedMethodBindPtrcallDefault=true；ABI-safe typed method/property 默认先尝试 MethodBind::ptrcall 签名族，命中失败才回到 generated typed native thunk 或 generic Variant path；Node.get_child_count 与 Label.text 已作为非 profile 方法/非 Vector3 属性运行时样本闭合。
- indexedPropertyPtrcallEvidence=true
- indexedPropertyPtrcallMembers=TextureProgressBar.stretch_margin_left, NinePatchRect.patch_margin_left, Camera2D.limit_left
- compatiblePropertyAccessorEvidence=true
- compatiblePropertyAccessorMembers=TouchScreenButton.action, XRNode3D.tracker, NavigationMesh.geometry_source_group_name, BoneAttachment3D.bone_name
- objectCovariantPropertyAccessorEvidence=true
- objectCovariantPropertyAccessorCount=181
- objectCovariantPropertyAccessorMembers=Control.shortcut_context, GLTFMesh.mesh, AudioStreamOggVorbis.packet_sequence, XRServer.primary_interface
- readonlyPropertyAccessorEvidence=true
- readonlyPropertyAccessorCount=37
- readonlyPropertyAccessorMembers=Timer.time_left, SceneTree.root, Node.multiplayer, World3D.space
- propertySetterReturnAccessorEvidence=true
- propertySetterReturnAccessorCount=5
- propertySetterReturnAccessorMembers=CompressedTextureLayered.load_path, CompressedTexture3D.load_path, CompressedTexture2D.load_path, XRInterface.xr_play_area_mode, XRInterface.environment_blend_mode
- methodBindSignatureFamilyMembers=Object.get_class, Object.has_signal, AnimationPlayer.is_playing
- profilePtrcallDispatchClosed=true
- MethodBind resolver 已接入真实 GDExtension `classdb_get_method_bind`；Godot headless 验证脚本读取 `get_methodbind_ptrcall_report()` 作为运行时 resolved 证据。
- 当前 11 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch：CharacterBody3D.velocity, RigidBody3D.apply_central_impulse, RigidBody3D.linear_velocity, Node3D.look_at, Node3D.position, Node.add_child, Node.get_node, AnimationPlayer.is_playing, Object.get_class, Object.get_instance_id 等 11 项。运行时门禁通过 `ptrcallDispatchCount`、`propertyPtrcallDispatchCount`、`methodPtrcallDispatchCount` 和每个 hotspot `dispatchCount` 证明真实命中。
- 仍保留边界：虚方法、未进入 ABI-safe 签名族的复杂返回/复杂参数、以及无法解析 MethodBind 的成员不会伪装成 ptrcall；这些成员继续走 generated typed native thunk 或 generic Variant path。
- profileCandidates=CharacterBody3D.velocity, RigidBody3D.apply_central_impulse, RigidBody3D.linear_velocity, Node3D.look_at, Node3D.position, Node.add_child, Node.get_node, AnimationPlayer.is_playing, Object.get_class, Object.get_instance_id 等 11 项
- utilityPtrcallCandidates=103
- utilityCandidates=sin, cos, tan, asin, acos, atan, atan2, sqrt, fmod, fposmod 等 103 项

## 阶段 5：小游戏 typed ABI 全量同步
- 证据文件：存在 `mini-game-host/shared-sdk/generated/godot-full-api-abi.manifest.json`
- sourceRegistry.classCount=944
- typedAbi.memberCount=18187
- genericVariantAbi.memberCount=1921
- 微信/抖音适配层使用同一 shared SDK full ABI manifest，平台侧不得写游戏业务逻辑。

## 多样例商业回归
- 证据文件：存在 `sample-game/commercial-fixtures/ui-resource-signal-audio.ts`
- 覆盖内容：Button、Label、ResourceLoader、PackedScene、AnimationPlayer、AudioStreamPlayer、Timer。
- 目的：证明 full API 不是篮球单样例特化。

## 与 GodotJS/C# 的同机性能差异
- benchmark 证据：存在 `.generated/godot-commercial-benchmark/comparison.json`
- sampleSource=same-device-benchmark
- sameDevice=true
- sameGodotVersion=false
- sameGodotMajorMinor=true
- godotVersionCompatibility=same-major-minor
- externalPerformanceClaimAllowed=true
- blockers=无
- warnings=godot-patch-version-mismatch
- 真实 runner 接入：JsBradge=true，GodotJS=true，C#=true
- JsBradge runner=真实 direct runner
- GodotJS runner=真实 direct runner
- C# runner=真实 .NET runner
- 性能结论边界：当 `externalPerformanceClaimAllowed=false` 时，不得对外声明 JsBradge 已领先或持平 GodotJS/C#；只能说明性能门禁、采样结构和阻断条件已建立。

## 最终完成判定
- 自动证据闭合：true
- 最终完整商业级：否（自动门禁报告不能替代人工验收结论）。
- 最终人工验收结论必须由人工验收文档和用户确认给出。
- 当前排除范围：macOS、iOS、JavaScriptCore、Node.js。

