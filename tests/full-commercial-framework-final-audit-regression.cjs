#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const auditPath = path.join(root, "docs/project/full-commercial-framework-final-audit.md");
assert.ok(fs.existsSync(auditPath), "final audit report must exist");

const audit = fs.readFileSync(auditPath, "utf8");

for (const heading of [
  "阶段 1：全量 Godot API 通用层",
  "阶段 2：自动 typed fast path",
  "阶段 3：复杂类型补齐",
  "阶段 4：ptrcall/direct call 高性能路径",
  "阶段 5：小游戏 typed ABI 全量同步",
  "与 GodotJS/C# 的同机性能差异",
  "最终完成判定",
]) {
  assert.match(audit, new RegExp(escapeRegExp(heading)), `missing heading: ${heading}`);
}

assert.doesNotMatch(audit, /最终完整商业级：是/);
assert.match(audit, /autoEvidenceClosed=(true|false)/);
assert.match(audit, /真实 runner 接入：/);
assert.match(audit, /JsBradge runner=.*真实 direct runner/);
assert.match(audit, /GodotJS runner=.*真实 direct runner/);
assert.match(audit, /godotVersionCompatibility=/);
assert.match(audit, /warnings=/);
assert.match(audit, /enumCount=\d+/);
assert.match(audit, /bitfieldEnumCount=\d+/);
assert.match(audit, /constantCount=\d+/);
assert.match(audit, /globalEnums=\d+/);
assert.match(audit, /globalConstants=\d+/);
assert.match(audit, /utilityFunctions=\d+/);
assert.match(audit, /builtinClasses=\d+/);
assert.match(audit, /totalBuiltinMethods=\d+/);
assert.match(audit, /totalBuiltinMembers=\d+/);
assert.match(audit, /generatedBuiltinMethodIds=\d+/);
assert.match(audit, /generatedBuiltinMethodFacades=\d+/);
assert.match(audit, /builtinMethodFacadeEvidence=true/);
assert.match(audit, /builtinMethodNativePtrcallEvidence=true/);
assert.match(audit, /builtinMethodGeneratedNativeTableEvidence=true/);
assert.match(audit, /Vector2\.length\/normalized\/dot、Vector3\.normalized\/dot 和 Color\.lerp/);
assert.match(audit, /GODOT_FULL_BUILTIN_METHOD_IDS 已覆盖 registry 中 builtin class method 的稳定 ID/);
assert.match(audit, /typed\.builtin\.call 使用 Godot GDExtension `variant_get_ptr_builtin_method`/);
assert.match(audit, /methodId -> generated native table -> ptr builtin method/);
assert.match(audit, /String\.length/);
assert.match(audit, /Vector2\.length/);
assert.match(audit, /Vector3\.normalized\/dot/);
assert.match(audit, /Rect2\.has_point/);
assert.match(audit, /Color\.lerp/);
assert.match(audit, /Quaternion\.normalized/);
assert.match(audit, /Transform3D\.translated/);
assert.match(audit, /GODOT_FULL_ENUM_IDS/);
assert.match(audit, /GODOT_FULL_CONSTANT_IDS/);
assert.match(audit, /GODOT_FULL_ENUM_BITFIELD_FLAGS/);
assert.match(audit, /GODOT_FULL_GLOBAL_ENUM_IDS/);
assert.match(audit, /GODOT_FULL_GLOBAL_CONSTANT_IDS/);
assert.match(audit, /GODOT_FULL_UTILITY_FUNCTION_IDS/);
assert.match(audit, /GODOT_FULL_BUILTIN_CLASS_IDS/);
assert.match(audit, /utility function 运行时入口已进入 typed bridge 协议/);
assert.match(audit, /utilityNativeFastPathFunctions=\d+/);
assert.match(audit, /utilityPtrcallCandidates=\d+/);
assert.match(audit, /nativeDirectCallMembers=\d+/);
assert.match(audit, /nativeDirectPropertyMembers=\d+/);
assert.match(audit, /profilePtrcallCandidates=\d+/);
assert.match(audit, /profilePtrcallCandidates=.*(hot|热点)/);
assert.match(audit, /methodBindPtrcallHotspots=\d+/);
assert.match(audit, /methodBindSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindSignatureFamilyCandidateSignatures=/);
assert.match(audit, /methodBindSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindMultiArgSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindMultiArgSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindMultiArgSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindMultiArgSignatureFamilyMaxArgs=14/);
assert.match(audit, /methodBindSignatureFamilyMaxArgs=14/);
assert.match(audit, /methodBindExtendedArgSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindExtendedArgSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindExtendedArgSignatureFamilyCandidates=\d+/);
assert.match(audit, /TextEdit\.search\(String,int,int,int\): Vector2i/);
assert.match(audit, /methodBindObjectHandleSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindObjectHandleSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindObjectHandleSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindObjectHandleSignatureFamilyMembers=Node\.add_child, Node\.get_node/);
assert.match(audit, /methodBindRidSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindRidSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindRidSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindRidSignatureFamilyMembers=CanvasLayer\.get_canvas, NavigationAgent3D\.set_navigation_map, NavigationAgent3D\.get_navigation_map/);
assert.match(audit, /RID 签名族覆盖 MethodBind::ptrcall 的 RID 参数和 RID 返回值/);
assert.match(audit, /RID 通过真实 Variant::RID 编码，不伪装成 int handle/);
assert.match(audit, /methodBindVariantContainerSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindVariantContainerSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindVariantContainerSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindVariantContainerSignatureFamilyMembers=Object\.set_meta, Object\.get_meta, LineEdit\.set_structured_text_bidi_override_options, LineEdit\.get_structured_text_bidi_override_options, GraphEdit\.set_type_names, GraphEdit\.get_type_names/);
assert.match(audit, /methodBindPackedArraySignatureFamilyDispatch=true/);
assert.match(audit, /methodBindPackedArraySignatureFamilyExpansion=true/);
assert.match(audit, /methodBindPackedArraySignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindPackedArraySignatureFamilyMembers=Gradient\.set_offsets, Gradient\.get_offsets, Gradient\.set_colors, Gradient\.get_colors, Polygon2D\.set_polygon, Polygon2D\.get_polygon, NavigationObstacle3D\.set_vertices, NavigationObstacle3D\.get_vertices, VisualShaderNodeFrame\.set_attached_nodes, VisualShaderNodeFrame\.get_attached_nodes, VisualShaderNodeIntParameter\.set_enum_names, VisualShaderNodeIntParameter\.get_enum_names, GLTFAccessor\.set_min, GLTFAccessor\.get_min, OggPacketSequence\.set_packet_granule_positions, OggPacketSequence\.get_packet_granule_positions, AudioStreamWAV\.set_data, AudioStreamWAV\.get_data/);
assert.match(audit, /methodBindPackedArraySignatureFamilyBoundary=.*Packed\*Array/);
assert.match(audit, /PackedArray 使用真实 Godot Packed\*Array Variant 值，不伪装成 JSON 或普通 Array/);
assert.match(audit, /methodBindCallableSignatureFamilyDispatch=true/);
assert.match(audit, /methodBindCallableSignatureFamilyExpansion=true/);
assert.match(audit, /methodBindCallableSignatureFamilyCandidates=\d+/);
assert.match(audit, /methodBindCallableSignatureFamilyMembers=MultiplayerSpawner\.set_spawn_function, MultiplayerSpawner\.get_spawn_function, SceneMultiplayer\.set_auth_callback, SceneMultiplayer\.get_auth_callback/);
assert.match(audit, /Callable 签名族覆盖 MethodBind::ptrcall 的 Callable 参数和 Callable 返回值/);
assert.match(audit, /Callable 通过真实 Godot Variant::CALLABLE 编码，不伪装成字符串、JSON 或 int handle/);
assert.match(audit, /methodBindVariantCallDispatch=true/);
assert.match(audit, /methodBindVariantCallCandidates=\d+/);
assert.match(audit, /methodBindVariantCallMembers=Object\.call, Object\.emit_signal, Node\.rpc, Node\.rpc_id, SceneTree\.call_group, SceneTree\.call_group_flags/);
assert.match(audit, /vararg 方法不伪装成 ptrcall/);
assert.match(audit, /GDExtension `object_method_bind_call` 走 MethodBind Variant call/);
assert.match(audit, /避免退回字符串 `Object::callv\(StringName\)` 查找/);
assert.match(audit, /Variant\/Array\/Dictionary 签名族覆盖 MethodBind::ptrcall 的真实 Variant 容器参数和返回值/);
assert.match(audit, /容器通过 Variant slow path 编码，不伪装成 JSON 字符串/);
assert.match(audit, /Object handle 签名族覆盖 Godot Object 参数\/返回值与 enum-as-int 参数/);
assert.match(audit, /methodBindMultiArgSignatureFamilyBoundary=.*PackedArray、Callable/);
assert.match(audit, /vararg 已用 MethodBind Variant call 单独覆盖/);
assert.match(audit, /Signal 没有 MethodBind 签名样本/);
assert.doesNotMatch(audit, /Object 参数\/返回值、Variant 容器、Callable、Signal、RID、PackedArray 和 vararg 仍/);
assert.match(audit, /methodBindStaticResolvedMarkers=\d+/);
assert.doesNotMatch(audit, /Signal、RID、PackedArray/);
assert.doesNotMatch(audit, /Variant 容器、Callable、Signal/);
assert.doesNotMatch(audit, /Callable、Signal 和 vararg 仍/);
assert.doesNotMatch(audit, /Signal 和 vararg 仍按已声明边界/);
assert.match(audit, /真实 resolved 证据来自 Godot headless 运行时验证/);
assert.match(audit, /methodBindResolverEntrypoint=true/);
assert.match(audit, /methodBindRuntimeValidationScript=true/);
assert.match(audit, /methodBindDispatchEntrypoint=true/);
assert.match(audit, /methodBindDispatchValidationScript=true/);
assert.match(audit, /methodBindSignatureFamilyDispatch=true/);
assert.match(audit, /classdb_get_method_bind/);
assert.match(audit, /object_method_bind_ptrcall/);
assert.match(audit, /profilePtrcallDispatchClosed=true/);
assert.match(audit, /当前 11 个 profile 热点已全部接入真实 `object_method_bind_ptrcall` dispatch/);
assert.match(audit, /RigidBody3D\.linear_velocity/);
assert.match(audit, /CharacterBody3D\.velocity/);
assert.match(audit, /AnimationPlayer\.is_playing/);
assert.match(audit, /Object\.get_class/);
assert.match(audit, /Object\.has_signal/);
assert.match(audit, /非 profile typed API 仍走 generated typed native thunk 或 generic Variant path/);
assert.match(audit, /本阶段不声明全量 MethodBind ptrcall 完成/);
assert.doesNotMatch(audit, /下一阶段进入 `object_method_bind_ptrcall` dispatch 替换/);
assert.match(audit, /typed\.utility\.call native fast path 已生成/);
assert.match(audit, /Variant .*native fast path.*floor, ceil, round, abs, sign, snapped, lerp, wrap, clamp/);
assert.match(audit, /Variant 查询\/转换 utility native fast path.*typeof, type_convert, var_to_str, str_to_var, hash/);
assert.match(audit, /UtilityFunctions::type_of/);
assert.match(audit, /utilityVariantQueryRuntimeEvidence=true/);
assert.match(audit, /Godot headless 已通过 typed\.utility\.call 验证 typeof、type_convert、var_to_str、str_to_var、hash/);
assert.match(audit, /Packed\/RID utility native fast path.*rand_from_seed, var_to_bytes, bytes_to_var, var_to_bytes_with_objects, bytes_to_var_with_objects, rid_from_int64/);
assert.match(audit, /utilityPackedRidRuntimeEvidence=true/);
assert.match(audit, /utilityObjectLifecycleRuntimeEvidence=true/);
assert.match(audit, /weakref.*instance_from_id.*is_instance_valid.*is_same/);
assert.match(audit, /WeakRef\.get_ref/);
assert.match(audit, /TypedObjectRef/);
assert.match(audit, /vararg utility native fast path/i);
assert.match(audit, /max.*min.*str.*print/);
assert.match(audit, /Godot headless 已通过 typed\.utility\.call 验证 rand_from_seed、var_to_bytes、bytes_to_var、var_to_bytes_with_objects、bytes_to_var_with_objects、rid_from_int64/);
assert.match(audit, /utilityGenericVariantFunctions=0/);
assert.match(audit, /utilityGenericVariantFunctions=\d+.*Array\/Dictionary\/Callable/);
assert.doesNotMatch(audit, /utilityGenericVariantFunctions=\d+.*对象生命周期/);
assert.doesNotMatch(audit, /utilityGenericVariantFunctions=\d+.*vararg.*不伪装/);
assert.doesNotMatch(audit, /utility function 热点 ptrcall 仍是后续性能化边界/);
assert.match(audit, /complexFacadeEvidence=true/);
assert.match(audit, /编码型 typedarray descriptor/);
assert.match(audit, /嵌套容器显式泛型/);
assert.match(audit, /builtinValueFacadeEvidence=true/);
assert.match(audit, /Vector4\/Quaternion\/Basis\/Transform3D\/Rect2/);
assert.match(audit, /PackedVector4Array/);
assert.match(audit, /GraphEdit Rect2 signal payload/);
assert.match(audit, /signalCallbackFacadeEvidence=true/);
assert.match(audit, /signalPayloadNormalizerEvidence=true/);
assert.match(audit, /recursiveSignalPayloadNormalizerEvidence=true/);
assert.match(audit, /Array\/Dictionary\/Variant signal payload/);
assert.match(audit, /Rect2/);
assert.match(audit, /Quaternion/);
assert.match(audit, /Transform3D/);
assert.match(audit, /v8_builtin_object_to_typed_value/);
assert.match(audit, /quickjs_builtin_object_to_typed_value/);
assert.match(audit, /typed ABI slot/);
assert.match(audit, /Vector4 被 x\/y\/z 形状误判为 Vector3/);
assert.match(audit, /typedClassId/);
assert.match(audit, /Signal payload handler/);
assert.match(audit, /connect 方法支持 handler 函数或 callbackId 字符串/);
assert.match(audit, /信号 handler 函数对象自动注册到 callbackId 的运行时闭环：已完成/);
assert.match(audit, /signal payload 自动转换：对象引用、Vector2、Vector3、Color 已接入 Full API generated facade/);
assert.match(audit, /Native complex Variant slot：nativeComplexVariantSlotEvidence=true/);
assert.match(audit, /V8 direct native wrapper 复杂参数：nativeV8ComplexArgumentEvidence=true/);
assert.match(audit, /QuickJS direct native wrapper 复杂参数：nativeQuickJsComplexArgumentEvidence=true/);
assert.match(audit, /JS Function 通过 `V8JsFunctionCallable` 转 Godot `CallableCustom`/);
assert.match(audit, /JS Function 通过 `QuickJsFunctionCallable` 转 Godot `CallableCustom`/);
assert.match(audit, /Callable 方法参数：TS 函数、CallableVariant、V8\/QuickJS raw JS Function 已分别接入 native\/web 字典调度和 direct native wrapper 闭环/);
assert.match(audit, /Builtin value method 已有 generated facade 与 methodId 查 generated native table 后的 native ptrcall 样本闭环/);
assert.doesNotMatch(audit, /复杂 utility\/builtin\/更多 class ptrcall 性能化/);
assert.doesNotMatch(audit, /signal payload.*JSC\/Node\.js/);
assert.doesNotMatch(audit, /Direct native wrapper 的复杂参数路径仍需要下一阶段 complex slot/);
assert.match(audit, /TypedArray、Dictionary、Callable、Signal、PackedArray/);
assert.match(audit, /最终人工验收结论必须由人工验收文档和用户确认给出/);

assert.match(audit, /PURE_BUILTIN_METHOD_JS_FAST_PATHS/);
assert.match(audit, /Vector2\/Vector3\/Vector4/);
assert.match(audit, /abs\/sign\/floor\/ceil\/is_finite/);
assert.match(audit, /Vector2i\/Vector3i\/Vector4i/);
assert.match(audit, /Quaternion\.length\/length_squared\/normalized\/dot/);
assert.match(audit, /Rect2\/Rect2i\.get_center\/get_area\/has_area/);
assert.match(audit, /AABB\.get_center\/get_volume\/has_volume\/has_surface/);
assert.match(audit, /structuredDictionaryFacadeEvidence=true/);
assert.match(audit, /GodotGraphEditConnectionDictionary/);
assert.match(audit, /GodotPropertyInfoDictionary/);
assert.match(audit, /Object\/ClassDB\/Script\/ScriptExtension 反射元数据字典/);

console.log("Full commercial framework final audit regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
