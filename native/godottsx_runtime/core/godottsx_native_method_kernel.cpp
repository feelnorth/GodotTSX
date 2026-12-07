#include "godottsx_native_method_kernel.h"
#include "godottsx_call_local_array.h"
#include "godottsx_native_method_codec.h"

#if GODOTTSX_ENABLE_TEST_PROBES
#include "godottsx_native_method_specialization.h"
#include "../generated/godot_native_method_plans.h"
#endif

#include "godottsx_engine_typed_host_client.h"
#include "godottsx_typed_binding_registry.h"
#include "../generated/godot_typed_binding_ids.h"

#include <godot_cpp/core/defs.hpp>
#include <godot_cpp/godot.hpp>

#include <type_traits>
#include <algorithm>

namespace godot {

#define JSB_NATIVE_SOURCE_ENCODER(suffix, type, source_kind) \
  GodotTSXNativeValue GodotTSXNativeValueEncoder::encode_##suffix(const type &value) { \
    GodotTSXNativeValue encoded; \
    encoded.set_source<type>(GodotTSXTypedValueKind::source_kind, value); \
    return encoded; \
  }

GodotTSXNativeValue GodotTSXNativeValueEncoder::encode_bool(bool value) {
  GodotTSXNativeValue encoded;
  encoded.set_source<bool>(GodotTSXTypedValueKind::BOOL, value);
  return encoded;
}
GodotTSXNativeValue GodotTSXNativeValueEncoder::encode_int(int64_t value) {
  GodotTSXNativeValue encoded;
  encoded.set_source<int64_t>(GodotTSXTypedValueKind::INT, value);
  return encoded;
}
GodotTSXNativeValue GodotTSXNativeValueEncoder::encode_float(double value) {
  GodotTSXNativeValue encoded;
  encoded.set_source<double>(GodotTSXTypedValueKind::FLOAT, value);
  return encoded;
}
JSB_NATIVE_SOURCE_ENCODER(string, String, STRING)
JSB_NATIVE_SOURCE_ENCODER(vector2, Vector2, VECTOR2)
JSB_NATIVE_SOURCE_ENCODER(vector2i, Vector2i, VECTOR2I)
JSB_NATIVE_SOURCE_ENCODER(vector3, Vector3, VECTOR3)
JSB_NATIVE_SOURCE_ENCODER(vector3i, Vector3i, VECTOR3I)
JSB_NATIVE_SOURCE_ENCODER(vector4, Vector4, VECTOR4)
JSB_NATIVE_SOURCE_ENCODER(vector4i, Vector4i, VECTOR4I)
JSB_NATIVE_SOURCE_ENCODER(quaternion, Quaternion, QUATERNION)
JSB_NATIVE_SOURCE_ENCODER(plane, Plane, PLANE)
JSB_NATIVE_SOURCE_ENCODER(basis, Basis, BASIS)
JSB_NATIVE_SOURCE_ENCODER(transform2d, Transform2D, TRANSFORM2D)
JSB_NATIVE_SOURCE_ENCODER(transform3d, Transform3D, TRANSFORM3D)
JSB_NATIVE_SOURCE_ENCODER(rect2, Rect2, RECT2)
JSB_NATIVE_SOURCE_ENCODER(rect2i, Rect2i, RECT2I)
JSB_NATIVE_SOURCE_ENCODER(aabb, AABB, AABB)
JSB_NATIVE_SOURCE_ENCODER(color, Color, COLOR)
JSB_NATIVE_SOURCE_ENCODER(projection, Projection, PROJECTION)
JSB_NATIVE_SOURCE_ENCODER(rid, RID, RID)
JSB_NATIVE_SOURCE_ENCODER(variant, Variant, VARIANT)
JSB_NATIVE_SOURCE_ENCODER(packed_byte_array, PackedByteArray, PACKED_BYTE_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_int32_array, PackedInt32Array, PACKED_INT32_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_int64_array, PackedInt64Array, PACKED_INT64_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_float32_array, PackedFloat32Array, PACKED_FLOAT32_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_float64_array, PackedFloat64Array, PACKED_FLOAT64_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_string_array, PackedStringArray, PACKED_STRING_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_vector2_array, PackedVector2Array, PACKED_VECTOR2_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_vector3_array, PackedVector3Array, PACKED_VECTOR3_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_vector4_array, PackedVector4Array, PACKED_VECTOR4_ARRAY)
JSB_NATIVE_SOURCE_ENCODER(packed_color_array, PackedColorArray, PACKED_COLOR_ARRAY)
#undef JSB_NATIVE_SOURCE_ENCODER

namespace {

static_assert(sizeof(bool) == sizeof(uint8_t), "固定 Godot bool ptrcall 槽必须为一字节");
static_assert(sizeof(Ref<RefCounted>) == sizeof(void *), "固定 Ref ptrcall 槽必须为一个指针");
static_assert(alignof(Ref<RefCounted>) == alignof(void *), "固定 Ref ptrcall 槽对齐不匹配");

void *native_storage_pointer(GodotTSXNativeValue &value) {
  return std::visit([](auto &stored) -> void * {
    using T = std::decay_t<decltype(stored)>;
    if constexpr (std::is_same_v<T, std::monostate>) return nullptr;
    else return static_cast<void *>(&stored);
  }, value.storage);
}

bool native_storage_matches(uint32_t kind, const GodotTSXNativeValue &value) {
  switch (kind) {
#define JSB_NATIVE_STORAGE_KIND(native_kind, native_type) \
    case GODOTTSX_ENGINE_TYPED_VALUE_##native_kind: return value.get_if<native_type>() != nullptr;
    JSB_NATIVE_STORAGE_KIND(BOOL, bool)
    JSB_NATIVE_STORAGE_KIND(INT, int64_t)
    JSB_NATIVE_STORAGE_KIND(FLOAT, double)
    JSB_NATIVE_STORAGE_KIND(STRING, String)
    JSB_NATIVE_STORAGE_KIND(STRING_NAME, StringName)
    JSB_NATIVE_STORAGE_KIND(NODE_PATH, NodePath)
    JSB_NATIVE_STORAGE_KIND(RID, RID)
    JSB_NATIVE_STORAGE_KIND(CALLABLE, Callable)
    JSB_NATIVE_STORAGE_KIND(VECTOR2, Vector2)
    JSB_NATIVE_STORAGE_KIND(VECTOR2I, Vector2i)
    JSB_NATIVE_STORAGE_KIND(VECTOR3, Vector3)
    JSB_NATIVE_STORAGE_KIND(VECTOR3I, Vector3i)
    JSB_NATIVE_STORAGE_KIND(VECTOR4, Vector4)
    JSB_NATIVE_STORAGE_KIND(VECTOR4I, Vector4i)
    JSB_NATIVE_STORAGE_KIND(QUATERNION, Quaternion)
    JSB_NATIVE_STORAGE_KIND(PLANE, Plane)
    JSB_NATIVE_STORAGE_KIND(BASIS, Basis)
    JSB_NATIVE_STORAGE_KIND(TRANSFORM2D, Transform2D)
    JSB_NATIVE_STORAGE_KIND(TRANSFORM3D, Transform3D)
    JSB_NATIVE_STORAGE_KIND(RECT2, Rect2)
    JSB_NATIVE_STORAGE_KIND(RECT2I, Rect2i)
    JSB_NATIVE_STORAGE_KIND(AABB, AABB)
    JSB_NATIVE_STORAGE_KIND(COLOR, Color)
    JSB_NATIVE_STORAGE_KIND(PROJECTION, Projection)
    JSB_NATIVE_STORAGE_KIND(OBJECT, void *)
#undef JSB_NATIVE_STORAGE_KIND
    default: return false;
  }
}

bool prepare_argument(
    const GodotTSXNativeTypeSpec &type,
    int argument_index,
    const GodotTSXNativeValidatedCall &validated,
    GodotTSXNativeValue &value) {
  switch (type.kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_BOOL>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_INT:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_INT>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_STRING>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_PLANE:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_PLANE>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_BASIS:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_BASIS>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_RECT2>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2I:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_RECT2I>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_AABB:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_AABB>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_COLOR:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_COLOR>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_FLOAT>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_RID:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_RID>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(
          type.class_id, argument_index, validated, value) != nullptr;
    case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:
      return godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT>(
          type.class_id, argument_index, validated, value) != nullptr;
    default: return false;
  }
}

GodotTSXTypedCallResult native_error(GodotTSXTypedError error) {
  GodotTSXTypedCallResult result;
  result.error = error;
  result.message = GodotTSXTypedHandleStore::error_message(error);
  return result;
}

} // namespace

GodotTSXNativeCallResult::~GodotTSXNativeCallResult() {
  if (owns_ptrcall_ref) {
    // Godot PtrToArg<Ref<T>>::encode 已交付一次引用，所有退出路径恰好归还一次。
    gdextension_interface::ref_set_object(&object_value, nullptr);
  }
}

bool GodotTSXNativeCallResult::initialize(const GodotTSXNativeSignaturePlan &signature) {
  switch (signature.return_type.kind) {
    case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:
      if (signature.return_ownership == GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER) {
        return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT,
            GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER>(*this);
      }
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT,
          GodotTSXNativeReturnOwnership::BORROWED_OBJECT>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_BOOL>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_INT:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_INT>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_STRING>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PLANE:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PLANE>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_BASIS:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_BASIS>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_RECT2>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_RECT2I:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_RECT2I>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_AABB:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_AABB>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_COLOR:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_COLOR>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_FLOAT>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_RID:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_RID>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VOID:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VOID>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_VARIANT:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_VARIANT>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY>(*this);
    case GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY:
      return godottsx_initialize_native_result<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY>(*this);
    default: return false;
  }
}

void *GodotTSXNativeCallResult::return_pointer() {
  if (value.prepared_kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID) return nullptr;
  if (value.prepared_kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) return &object_value;
  return native_storage_pointer(value);
}

void *GodotTSXNativeCallResult::engine_object() const {
  return owns_ptrcall_ref ? gdextension_interface::ref_get_object(&object_value) : object_value;
}

bool godottsx_validate_native_method_call(
    const GodotTSXBoundNativeMethodPlan &plan, const GodotTSXNativeValidatedCall &validated,
    int supplied_argument_count, size_t argument_capacity, bool has_argument_storage,
    GodotTSXTypedError &error) {
  const GodotTSXNativeMethodSpec *spec = plan.spec;
  if (spec == nullptr || spec->signature == nullptr || plan.engine_method == nullptr) {
    error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    return false;
  }
  const GodotTSXNativeSignaturePlan &signature = *spec->signature;
  if (validated.registry == nullptr || !validated.receiver.resolved ||
      validated.method_call_kind != GodotTSXTypedMethodCallKind::INSTANCE ||
      godottsx_validated_engine_object(validated.receiver) == nullptr ||
      !validated.registry->is_typed_class_compatible(validated.receiver.class_id, spec->declaring_class_id) ||
      supplied_argument_count < 0 || supplied_argument_count < int(spec->required_argument_count) ||
      supplied_argument_count > int(signature.argument_count) || signature.argument_count > GODOTTSX_TYPED_MAX_ARGS ||
      argument_capacity < signature.argument_count ||
      (signature.argument_count > 0 && (!has_argument_storage || signature.arguments == nullptr))) {
    error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    return false;
  }
  return true;
}

bool godottsx_invoke_native_method_plan(
    const GodotTSXBoundNativeMethodPlan &plan,
    const GodotTSXNativeValidatedCall &validated,
    std::span<GodotTSXNativeValue> arguments,
    int supplied_argument_count,
    GodotTSXNativeCallResult &result,
    bool numeric_frame_entry) {
  if (!godottsx_validate_native_method_call(plan, validated, supplied_argument_count,
          arguments.size(), arguments.data() != nullptr, result.error)) return false;
  const auto *spec = plan.spec;
  const auto &signature = *spec->signature;
  const void *native_arguments[GODOTTSX_TYPED_MAX_ARGS];
  void *native_return = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  if (signature.executor == nullptr || signature.executor->prepare == nullptr) {
    result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    return false;
  }
  if (!signature.executor->prepare(*spec, validated, arguments, supplied_argument_count,
          result, native_arguments, native_return)) return false;
#else
  for (int index = 0; index < supplied_argument_count; ++index) {
    if (!prepare_argument(signature.arguments[index], index, validated, arguments[index])) {
      result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    native_arguments[index] = native_storage_pointer(arguments[index]);
  }
  // 只有真正缺席的尾参数执行 initializer；显式 undefined/NIL 已走上面的拒绝。
  for (uint32_t index = uint32_t(supplied_argument_count); index < signature.argument_count; ++index) {
    const uint32_t default_index = index - spec->required_argument_count;
    if (spec->defaults == nullptr || default_index >= spec->default_count ||
        spec->defaults[default_index].argument_index != index || spec->defaults[default_index].initialize == nullptr) {
      result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
      return false;
    }
    spec->defaults[default_index].initialize(arguments[index]);
    if (!prepare_argument(signature.arguments[index], int(index), validated, arguments[index])) {
      result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    native_arguments[index] = native_storage_pointer(arguments[index]);
  }
  if (!result.initialize(signature)) {
    result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    return false;
  }
  native_return = result.return_pointer();
#endif
  return godottsx_invoke_prepared_native_method(plan, validated, native_arguments, native_return,
      uint32_t(arguments.size()), numeric_frame_entry, result.error);
}

#if GODOTTSX_NATIVE_CALL_SPEED
bool godottsx_invoke_prepared_native_method(
    const GodotTSXBoundNativeMethodPlan &plan, GodotTSXTypedBindingRegistry *registry,
    GodotTSXEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error) {
  const auto &signature = *plan.spec->signature;
  registry->note_generated_method_dispatch();
  registry->note_v8_method_plan_dispatch();
#if GODOTTSX_ENABLE_TEST_PROBES
  registry->note_native_slot_dispatch(signature.signature_id, numeric_frame_entry, argument_slot_count);
  registry->note_v8_native_host_ptrcall();
#else
  (void)numeric_frame_entry;
  (void)argument_slot_count;
#endif
  if (!godottsx_call_engine_typed_raw_ptrcall(
          plan.engine_method, engine_object,
          signature.argument_count == 0 ? nullptr : native_arguments, native_return)) {
    error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    return false;
  }
  return true;
}

bool godottsx_invoke_prepared_native_method_unfused(
    const GodotTSXBoundNativeMethodPlan &plan, GodotTSXTypedBindingRegistry *registry,
    GodotTSXEngineObjectV1 engine_object, const void **native_arguments,
    void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error) {
  const auto &signature = *plan.spec->signature;
  registry->note_generated_method_dispatch();
  registry->note_v8_method_plan_dispatch();
#if GODOTTSX_ENABLE_TEST_PROBES
  registry->note_native_slot_dispatch(signature.signature_id, numeric_frame_entry, argument_slot_count);
  registry->note_v8_native_host_ptrcall();
#else
  (void)numeric_frame_entry;
  (void)argument_slot_count;
#endif
  if (!godottsx_call_engine_typed_raw_ptrcall_unfused(
          plan.engine_method, engine_object,
          signature.argument_count == 0 ? nullptr : native_arguments, native_return)) {
    error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    return false;
  }
  return true;
}
#endif
bool godottsx_invoke_prepared_native_method(
    const GodotTSXBoundNativeMethodPlan &plan, const GodotTSXNativeValidatedCall &validated,
    const void **native_arguments, void *native_return, uint32_t argument_slot_count,
    bool numeric_frame_entry, GodotTSXTypedError &error) {
#if GODOTTSX_NATIVE_CALL_SPEED
  return godottsx_invoke_prepared_native_method(
      plan, validated.registry, godottsx_validated_engine_object(validated.receiver),
      native_arguments, native_return, argument_slot_count, numeric_frame_entry, error);
#else
  const auto &signature = *plan.spec->signature;
  validated.registry->note_generated_method_dispatch();
  validated.registry->note_v8_method_plan_dispatch();
#if GODOTTSX_ENABLE_TEST_PROBES
  validated.registry->note_native_slot_dispatch(signature.signature_id, numeric_frame_entry, argument_slot_count);
  validated.registry->note_v8_native_host_ptrcall();
#else
  (void)numeric_frame_entry;
  (void)argument_slot_count;
#endif
  if (!godottsx_call_engine_typed_raw_ptrcall(
          plan.engine_method, godottsx_validated_engine_object(validated.receiver),
          signature.argument_count == 0 ? nullptr : native_arguments, native_return)) {
    error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
    return false;
  }
  return true;
#endif
}

namespace {

bool compact_from_typed_value(const GodotTSXTypedValue &source, GodotTSXNativeValue &target) {
  switch (source.kind) {
    case GodotTSXTypedValueKind::NIL: target = GodotTSXNativeValue(); return true;
    case GodotTSXTypedValueKind::OBJECT:
      target.set_source<void *>(GodotTSXTypedValueKind::OBJECT, nullptr);
      return true;
    case GodotTSXTypedValueKind::VARIANT:
      target = GodotTSXNativeValueEncoder::encode_variant(source.variant_value);
      return true;
#define JSB_NATIVE_FROM_TYPED(source_kind, suffix, native_type) \
    case GodotTSXTypedValueKind::source_kind: { \
      native_type value; \
      if (!GodotTSXTypedValueCodec::decode_##suffix(source, value)) return false; \
      target = GodotTSXNativeValueEncoder::encode_##suffix(value); \
      return true; \
    }
    JSB_NATIVE_FROM_TYPED(BOOL, bool, bool)
    JSB_NATIVE_FROM_TYPED(INT, int, int64_t)
    JSB_NATIVE_FROM_TYPED(FLOAT, float, double)
    JSB_NATIVE_FROM_TYPED(STRING, string, String)
    JSB_NATIVE_FROM_TYPED(VECTOR2, vector2, Vector2)
    JSB_NATIVE_FROM_TYPED(VECTOR2I, vector2i, Vector2i)
    JSB_NATIVE_FROM_TYPED(VECTOR3, vector3, Vector3)
    JSB_NATIVE_FROM_TYPED(VECTOR3I, vector3i, Vector3i)
    JSB_NATIVE_FROM_TYPED(VECTOR4, vector4, Vector4)
    JSB_NATIVE_FROM_TYPED(VECTOR4I, vector4i, Vector4i)
    JSB_NATIVE_FROM_TYPED(QUATERNION, quaternion, Quaternion)
    JSB_NATIVE_FROM_TYPED(PLANE, plane, Plane)
    JSB_NATIVE_FROM_TYPED(BASIS, basis, Basis)
    JSB_NATIVE_FROM_TYPED(TRANSFORM2D, transform2d, Transform2D)
    JSB_NATIVE_FROM_TYPED(TRANSFORM3D, transform3d, Transform3D)
    JSB_NATIVE_FROM_TYPED(RECT2, rect2, Rect2)
    JSB_NATIVE_FROM_TYPED(RECT2I, rect2i, Rect2i)
    JSB_NATIVE_FROM_TYPED(AABB, aabb, AABB)
    JSB_NATIVE_FROM_TYPED(COLOR, color, Color)
    JSB_NATIVE_FROM_TYPED(PROJECTION, projection, Projection)
    JSB_NATIVE_FROM_TYPED(RID, rid, RID)
    JSB_NATIVE_FROM_TYPED(PACKED_BYTE_ARRAY, packed_byte_array, PackedByteArray)
    JSB_NATIVE_FROM_TYPED(PACKED_INT32_ARRAY, packed_int32_array, PackedInt32Array)
    JSB_NATIVE_FROM_TYPED(PACKED_INT64_ARRAY, packed_int64_array, PackedInt64Array)
    JSB_NATIVE_FROM_TYPED(PACKED_FLOAT32_ARRAY, packed_float32_array, PackedFloat32Array)
    JSB_NATIVE_FROM_TYPED(PACKED_FLOAT64_ARRAY, packed_float64_array, PackedFloat64Array)
    JSB_NATIVE_FROM_TYPED(PACKED_STRING_ARRAY, packed_string_array, PackedStringArray)
    JSB_NATIVE_FROM_TYPED(PACKED_VECTOR2_ARRAY, packed_vector2_array, PackedVector2Array)
    JSB_NATIVE_FROM_TYPED(PACKED_VECTOR3_ARRAY, packed_vector3_array, PackedVector3Array)
    JSB_NATIVE_FROM_TYPED(PACKED_VECTOR4_ARRAY, packed_vector4_array, PackedVector4Array)
    JSB_NATIVE_FROM_TYPED(PACKED_COLOR_ARRAY, packed_color_array, PackedColorArray)
#undef JSB_NATIVE_FROM_TYPED
    default: return false;
  }
}

GodotTSXTypedCallResult typed_result_from_native(
    const GodotTSXNativeMethodSpec &spec,
    const GodotTSXNativeCallResult &source) {
  GodotTSXTypedCallResult result;
  const uint32_t kind = spec.signature->return_type.kind;
  if (kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID) return result;
  if (kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    // 数字 ID 的返回载体要越过此栈帧；先取得自己的 guard，再由 raw 槽
    // 归还 ptrcall 临时引用。普通 V8 native-slot 返回不经过这个适配器。
    void *engine_object = source.engine_object();
    if (source.owns_ptrcall_ref && engine_object != nullptr) {
      Object *wrapper = internal::get_object_instance_binding(
          reinterpret_cast<GodotObject *>(engine_object));
      if (wrapper == nullptr) return native_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);
      result.value.object_lifetime_guard = Ref<RefCounted>(static_cast<RefCounted *>(wrapper));
    }
    result.value.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;
    result.value.typed = GodotTSXTypedValueCodec::encode_engine_object_pointer(
        spec.signature->return_type.class_id, engine_object);
    return result;
  }
  switch (kind) {
#define JSB_NATIVE_TO_TYPED(native_kind, return_kind, suffix, native_type) \
    case GODOTTSX_ENGINE_TYPED_VALUE_##native_kind: \
      result.value.kind = GodotTSXTypedReturnKind::return_kind; \
      result.value.typed = GodotTSXTypedValueCodec::encode_##suffix(*source.value.get_if<native_type>()); \
      return result;
    JSB_NATIVE_TO_TYPED(BOOL, BOOL, bool, bool)
    JSB_NATIVE_TO_TYPED(INT, INT, int, int64_t)
    JSB_NATIVE_TO_TYPED(FLOAT, FLOAT, float, double)
    JSB_NATIVE_TO_TYPED(STRING, STRING, string, String)
    JSB_NATIVE_TO_TYPED(VECTOR2, VECTOR2, vector2, Vector2)
    JSB_NATIVE_TO_TYPED(VECTOR2I, VECTOR2I, vector2i, Vector2i)
    JSB_NATIVE_TO_TYPED(VECTOR3, VECTOR3, vector3, Vector3)
    JSB_NATIVE_TO_TYPED(VECTOR3I, VECTOR3I, vector3i, Vector3i)
    JSB_NATIVE_TO_TYPED(VECTOR4, VECTOR4, vector4, Vector4)
    JSB_NATIVE_TO_TYPED(VECTOR4I, VECTOR4I, vector4i, Vector4i)
    JSB_NATIVE_TO_TYPED(QUATERNION, QUATERNION, quaternion, Quaternion)
    JSB_NATIVE_TO_TYPED(PLANE, PLANE, plane, Plane)
    JSB_NATIVE_TO_TYPED(BASIS, BASIS, basis, Basis)
    JSB_NATIVE_TO_TYPED(TRANSFORM2D, TRANSFORM2D, transform2d, Transform2D)
    JSB_NATIVE_TO_TYPED(TRANSFORM3D, TRANSFORM3D, transform3d, Transform3D)
    JSB_NATIVE_TO_TYPED(RECT2, RECT2, rect2, Rect2)
    JSB_NATIVE_TO_TYPED(RECT2I, RECT2I, rect2i, Rect2i)
    JSB_NATIVE_TO_TYPED(AABB, AABB, aabb, AABB)
    JSB_NATIVE_TO_TYPED(COLOR, COLOR, color, Color)
    JSB_NATIVE_TO_TYPED(PROJECTION, PROJECTION, projection, Projection)
    JSB_NATIVE_TO_TYPED(RID, RID, rid, RID)
    JSB_NATIVE_TO_TYPED(PACKED_BYTE_ARRAY, PACKED_BYTE_ARRAY, packed_byte_array, PackedByteArray)
    JSB_NATIVE_TO_TYPED(PACKED_INT32_ARRAY, PACKED_INT32_ARRAY, packed_int32_array, PackedInt32Array)
    JSB_NATIVE_TO_TYPED(PACKED_INT64_ARRAY, PACKED_INT64_ARRAY, packed_int64_array, PackedInt64Array)
    JSB_NATIVE_TO_TYPED(PACKED_FLOAT32_ARRAY, PACKED_FLOAT32_ARRAY, packed_float32_array, PackedFloat32Array)
    JSB_NATIVE_TO_TYPED(PACKED_FLOAT64_ARRAY, PACKED_FLOAT64_ARRAY, packed_float64_array, PackedFloat64Array)
    JSB_NATIVE_TO_TYPED(PACKED_STRING_ARRAY, PACKED_STRING_ARRAY, packed_string_array, PackedStringArray)
    JSB_NATIVE_TO_TYPED(PACKED_VECTOR2_ARRAY, PACKED_VECTOR2_ARRAY, packed_vector2_array, PackedVector2Array)
    JSB_NATIVE_TO_TYPED(PACKED_VECTOR3_ARRAY, PACKED_VECTOR3_ARRAY, packed_vector3_array, PackedVector3Array)
    JSB_NATIVE_TO_TYPED(PACKED_VECTOR4_ARRAY, PACKED_VECTOR4_ARRAY, packed_vector4_array, PackedVector4Array)
    JSB_NATIVE_TO_TYPED(PACKED_COLOR_ARRAY, PACKED_COLOR_ARRAY, packed_color_array, PackedColorArray)
#undef JSB_NATIVE_TO_TYPED
    case GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME:
      result.value.kind = GodotTSXTypedReturnKind::STRING;
      result.value.typed = GodotTSXTypedValueCodec::encode_string(String(*source.value.get_if<StringName>()));
      return result;
    case GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH:
      result.value.kind = GodotTSXTypedReturnKind::STRING;
      result.value.typed = GodotTSXTypedValueCodec::encode_string(String(*source.value.get_if<NodePath>()));
      return result;
#define JSB_NATIVE_VARIANT_RESULT(native_kind, native_type) \
    case GODOTTSX_ENGINE_TYPED_VALUE_##native_kind: \
      result.value.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH; \
      result.value.variant_slow_path = Variant(*source.value.get_if<native_type>()); \
      return result;
    JSB_NATIVE_VARIANT_RESULT(VARIANT, Variant)
    JSB_NATIVE_VARIANT_RESULT(ARRAY, Array)
    JSB_NATIVE_VARIANT_RESULT(DICTIONARY, Dictionary)
    JSB_NATIVE_VARIANT_RESULT(TYPED_ARRAY, Array)
    JSB_NATIVE_VARIANT_RESULT(TYPED_DICTIONARY, Dictionary)
    JSB_NATIVE_VARIANT_RESULT(CALLABLE, Callable)
#undef JSB_NATIVE_VARIANT_RESULT
    default: return native_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
}

} // namespace

GodotTSXTypedCallResult godottsx_invoke_native_method_frame(
    const GodotTSXBoundNativeMethodPlan &plan,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
  frame.clear_mutations();
  if (frame.size() > GODOTTSX_TYPED_MAX_ARGS) return native_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  if (plan.spec == nullptr || plan.spec->signature == nullptr) return native_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  GodotTSXCallLocalArray<GodotTSXNativeValue, GODOTTSX_TYPED_MAX_ARGS> argument_storage;
  if (!argument_storage.initialize(std::max(frame.size(), int(plan.spec->signature->argument_count)))) {
    return native_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  const std::span<GodotTSXNativeValue> arguments = argument_storage.span();
  for (int index = 0; index < frame.size(); ++index) {
    const GodotTSXTypedArgDescriptorV2 *descriptor = frame.descriptor(index);
    if (descriptor == nullptr ||
        (descriptor->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 ||
        !compact_from_typed_value(frame.data()[index], arguments[index])) {
      return native_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }
  GodotTSXNativeCallResult native_result;
  if (!godottsx_invoke_native_method_plan(plan, validated, arguments, frame.size(), native_result, true)) {
    return native_error(native_result.error);
  }
  return typed_result_from_native(*plan.spec, native_result);
}

#if GODOTTSX_ENABLE_TEST_PROBES
namespace {
struct alignas(64) NativeCallStorageTestElement {
  inline static int created = 0;
  inline static int destroyed = 0;
  inline static int throw_at = -1;
  inline static int destruction_order[GODOTTSX_TYPED_MAX_ARGS] = {};
  int serial = -1;
  NativeCallStorageTestElement() {
    if (created == throw_at) throw 7;
    serial = created++;
  }
  ~NativeCallStorageTestElement() {
    destruction_order[destroyed++] = serial;
  }
  static void reset() { created = destroyed = 0; throw_at = -1; }
};

Dictionary native_call_storage_self_test() {
  using Element = NativeCallStorageTestElement;
  using Storage = GodotTSXCallLocalArray<Element, GODOTTSX_TYPED_MAX_ARGS>;
  bool ok = true;
  Array counts;
  for (int count : {0, 1, 3, GODOTTSX_TYPED_MAX_ARGS}) {
    Element::reset();
    {
      Storage storage;
      ok = ok && !storage.initialize(-1) && !storage.initialize(GODOTTSX_TYPED_MAX_ARGS + 1);
      ok = ok && storage.initialize(count) && storage.size() == count &&
          Element::created == count && !storage.initialize(count);
      for (int index = 0; index < count; ++index) {
        ok = ok && storage.span()[index].serial == index &&
            reinterpret_cast<uintptr_t>(&storage[index]) % alignof(Element) == 0;
      }
    }
    ok = ok && Element::destroyed == count;
    for (int index = 0; index < count; ++index) {
      ok = ok && Element::destruction_order[index] == count - index - 1;
    }
    counts.push_back(count);
  }
  Element::reset();
  Element::throw_at = 2;
  bool caught = false;
  {
    Storage storage;
    try { storage.initialize(4); }
    catch (int value) { caught = value == 7; }
    ok = ok && storage.size() == 0;
  }
  const bool rollback = caught && Element::created == 2 && Element::destroyed == 2 &&
      Element::destruction_order[0] == 1 && Element::destruction_order[1] == 0;
  Element::reset();
  Dictionary report;
  report["ok"] = ok && rollback;
  report["constructedCounts"] = counts;
  report["alignment"] = int64_t(alignof(Element));
  report["partialConstructionRollback"] = rollback;
  return report;
}
} // namespace

Dictionary godottsx_native_method_kernel_self_test() {
  Dictionary report;
  Array failures;
  const auto check = [&failures](bool condition, const char *label) {
    if (!condition) failures.push_back(String(label));
  };
  const Dictionary storage_test = native_call_storage_self_test();
  uint32_t signatures_checked = 0;
  const bool signature_mapping_ok = validate_generated_godot_native_signature_executors(signatures_checked);
  check(signature_mapping_ok, "native_signature_executor_mapping_failed");
  report["nativeCallProfile"] = GODOTTSX_NATIVE_CALL_SPEED ? "speed" : "compact";
  report["nativeSpeedSignatureCount"] = int64_t(signatures_checked);
  report["nativeSpeedMappingValid"] = signature_mapping_ok;
  check(bool(storage_test["ok"]), "native_call_storage_self_test_failed");
  report["nativeCallStorageSelfTest"] = storage_test;
  GodotTSXNativeValue empty;
  check(std::holds_alternative<std::monostate>(empty.storage), "default_storage_not_monostate");
  check(!empty.prepared && empty.kind == GodotTSXTypedValueKind::NIL, "default_storage_has_kind");
  int return_kinds = 0;
  for (uint32_t kind = GODOTTSX_ENGINE_TYPED_VALUE_VOID; kind <= GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY; ++kind) {
    GodotTSXNativeSignaturePlan signature;
    signature.return_type.kind = kind;
    signature.return_ownership = kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT
        ? GodotTSXNativeReturnOwnership::BORROWED_OBJECT : GodotTSXNativeReturnOwnership::VALUE;
    GodotTSXNativeCallResult value;
    bool ok = value.initialize(signature) && value.value.prepared_kind == kind;
    switch (kind) {
      case GODOTTSX_ENGINE_TYPED_VALUE_VOID:
        ok = ok && value.return_pointer() == nullptr && std::holds_alternative<std::monostate>(value.value.storage);
        break;
      case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:
        ok = ok && value.return_pointer() == &value.object_value && value.engine_object() == nullptr && !value.owns_ptrcall_ref;
        break;
#define JSB_TEST_RETURN_STORAGE(native_kind, native_type) \
      case GODOTTSX_ENGINE_TYPED_VALUE_##native_kind: \
        ok = ok && value.value.get_if<native_type>() != nullptr && value.return_pointer() == value.value.get_if<native_type>(); \
        break;
      JSB_TEST_RETURN_STORAGE(BOOL, bool)
      JSB_TEST_RETURN_STORAGE(INT, int64_t)
      JSB_TEST_RETURN_STORAGE(FLOAT, double)
      JSB_TEST_RETURN_STORAGE(STRING, String)
      JSB_TEST_RETURN_STORAGE(STRING_NAME, StringName)
      JSB_TEST_RETURN_STORAGE(NODE_PATH, NodePath)
      JSB_TEST_RETURN_STORAGE(RID, RID)
      JSB_TEST_RETURN_STORAGE(CALLABLE, Callable)
      JSB_TEST_RETURN_STORAGE(VECTOR2, Vector2)
      JSB_TEST_RETURN_STORAGE(VECTOR2I, Vector2i)
      JSB_TEST_RETURN_STORAGE(VECTOR3, Vector3)
      JSB_TEST_RETURN_STORAGE(VECTOR3I, Vector3i)
      JSB_TEST_RETURN_STORAGE(VECTOR4, Vector4)
      JSB_TEST_RETURN_STORAGE(VECTOR4I, Vector4i)
      JSB_TEST_RETURN_STORAGE(QUATERNION, Quaternion)
      JSB_TEST_RETURN_STORAGE(PLANE, Plane)
      JSB_TEST_RETURN_STORAGE(BASIS, Basis)
      JSB_TEST_RETURN_STORAGE(TRANSFORM2D, Transform2D)
      JSB_TEST_RETURN_STORAGE(TRANSFORM3D, Transform3D)
      JSB_TEST_RETURN_STORAGE(RECT2, Rect2)
      JSB_TEST_RETURN_STORAGE(RECT2I, Rect2i)
      JSB_TEST_RETURN_STORAGE(AABB, AABB)
      JSB_TEST_RETURN_STORAGE(COLOR, Color)
      JSB_TEST_RETURN_STORAGE(PROJECTION, Projection)
      JSB_TEST_RETURN_STORAGE(VARIANT, Variant)
      JSB_TEST_RETURN_STORAGE(ARRAY, Array)
      JSB_TEST_RETURN_STORAGE(DICTIONARY, Dictionary)
      JSB_TEST_RETURN_STORAGE(TYPED_ARRAY, Array)
      JSB_TEST_RETURN_STORAGE(TYPED_DICTIONARY, Dictionary)
      JSB_TEST_RETURN_STORAGE(PACKED_BYTE_ARRAY, PackedByteArray)
      JSB_TEST_RETURN_STORAGE(PACKED_INT32_ARRAY, PackedInt32Array)
      JSB_TEST_RETURN_STORAGE(PACKED_INT64_ARRAY, PackedInt64Array)
      JSB_TEST_RETURN_STORAGE(PACKED_FLOAT32_ARRAY, PackedFloat32Array)
      JSB_TEST_RETURN_STORAGE(PACKED_FLOAT64_ARRAY, PackedFloat64Array)
      JSB_TEST_RETURN_STORAGE(PACKED_STRING_ARRAY, PackedStringArray)
      JSB_TEST_RETURN_STORAGE(PACKED_VECTOR2_ARRAY, PackedVector2Array)
      JSB_TEST_RETURN_STORAGE(PACKED_VECTOR3_ARRAY, PackedVector3Array)
      JSB_TEST_RETURN_STORAGE(PACKED_VECTOR4_ARRAY, PackedVector4Array)
      JSB_TEST_RETURN_STORAGE(PACKED_COLOR_ARRAY, PackedColorArray)
#undef JSB_TEST_RETURN_STORAGE
      default: ok = false; break;
    }
    check(ok, "return_storage_kind_mismatch");
    return_kinds += 1;
  }
  {
    GodotTSXNativeSignaturePlan signature;
    signature.return_type.kind = GODOTTSX_ENGINE_TYPED_VALUE_OBJECT;
    signature.return_ownership = GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER;
    GodotTSXNativeCallResult ref;
    check(ref.initialize(signature) && ref.owns_ptrcall_ref && ref.engine_object() == nullptr, "empty_ref_slot_guard_missing");
    // 离开此作用域实际执行空 Ref-slot 析构；非空返回由真实方法回归覆盖。
  }

  GodotTSXTypedBindingRegistry local_registry;
  local_registry.register_typed_class(JSB_CLASS_OBJECT, 0, "Object");
  Object *object = memnew(Object);
  GodotTSXValidatedObjectCall validated;
  validated.registry = &local_registry;
  if (object != nullptr) {
    validated.receiver = {object, JSB_CLASS_OBJECT, true};
    validated.arguments[0] = {object, JSB_CLASS_OBJECT, true};
  }
  int input_kinds = 0;
  const auto input_check = [&](uint32_t kind, GodotTSXNativeValue value) {
    const GodotTSXNativeTypeSpec spec{kind, kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT ? uint32_t(JSB_CLASS_OBJECT) : 0u};
    check(prepare_argument(spec, 0, validated, value) && value.prepared &&
        native_storage_matches(kind, value), "plain_input_prepare_failed");
    GodotTSXNativeValue nil;
    check(!prepare_argument(spec, 0, validated, nil), "supplied_nil_was_accepted");
    GodotTSXNativeValue wrong_prepared;
    wrong_prepared.prepared = true;
    wrong_prepared.prepared_kind = kind;
    check(!prepare_argument(spec, 0, validated, wrong_prepared), "prepared_monostate_was_accepted");
    input_kinds += 1;
  };
#define JSB_TEST_INPUT(native_kind, suffix, native_type) \
  input_check(GODOTTSX_ENGINE_TYPED_VALUE_##native_kind, GodotTSXNativeValueEncoder::encode_##suffix(native_type()));
  JSB_TEST_INPUT(BOOL, bool, bool)
  JSB_TEST_INPUT(INT, int, int64_t)
  JSB_TEST_INPUT(FLOAT, float, double)
  JSB_TEST_INPUT(STRING, string, String)
  JSB_TEST_INPUT(STRING_NAME, string, String)
  JSB_TEST_INPUT(NODE_PATH, string, String)
  JSB_TEST_INPUT(RID, rid, RID)
  JSB_TEST_INPUT(VECTOR2, vector2, Vector2)
  JSB_TEST_INPUT(VECTOR2I, vector2i, Vector2i)
  JSB_TEST_INPUT(VECTOR3, vector3, Vector3)
  JSB_TEST_INPUT(VECTOR3I, vector3i, Vector3i)
  JSB_TEST_INPUT(VECTOR4, vector4, Vector4)
  JSB_TEST_INPUT(VECTOR4I, vector4i, Vector4i)
  JSB_TEST_INPUT(QUATERNION, quaternion, Quaternion)
  JSB_TEST_INPUT(PLANE, plane, Plane)
  JSB_TEST_INPUT(BASIS, basis, Basis)
  JSB_TEST_INPUT(TRANSFORM2D, transform2d, Transform2D)
  JSB_TEST_INPUT(TRANSFORM3D, transform3d, Transform3D)
  JSB_TEST_INPUT(RECT2, rect2, Rect2)
  JSB_TEST_INPUT(RECT2I, rect2i, Rect2i)
  JSB_TEST_INPUT(AABB, aabb, AABB)
  JSB_TEST_INPUT(COLOR, color, Color)
  JSB_TEST_INPUT(PROJECTION, projection, Projection)
#undef JSB_TEST_INPUT
  input_check(GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE, GodotTSXNativeValueEncoder::encode_variant(Variant(Callable())));
  GodotTSXNativeValue object_input;
  object_input.set_source<void *>(GodotTSXTypedValueKind::OBJECT, nullptr);
  input_check(GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, object_input);
  {
    GodotTSXNativeValue number = GodotTSXNativeValueEncoder::encode_int(int64_t(42));
    check(prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_FLOAT, 0}, 0, validated, number) &&
        number.get_if<double>() != nullptr && *number.get_if<double>() == 42.0, "int_to_float_value_lost");
    GodotTSXNativeValue text = GodotTSXNativeValueEncoder::encode_string(String("slot_test"));
    check(prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME, 0}, 0, validated, text) &&
        text.get_if<StringName>() != nullptr && *text.get_if<StringName>() == StringName("slot_test"), "string_name_value_lost");
    text = GodotTSXNativeValueEncoder::encode_string(String("slot/child"));
    check(prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH, 0}, 0, validated, text) &&
        text.get_if<NodePath>() != nullptr && *text.get_if<NodePath>() == NodePath("slot/child"), "node_path_value_lost");
    GodotTSXNativeValue default_null;
    default_null.set_native<void *>(GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, nullptr);
    check(prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, JSB_CLASS_OBJECT}, 0, validated, default_null) &&
        default_null.get_if<void *>() != nullptr && *default_null.get_if<void *>() == nullptr,
        "omitted_default_null_was_rejected");
    GodotTSXNativeValue wrong = GodotTSXNativeValueEncoder::encode_bool(true);
    check(!prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_INT, 0}, 0, validated, wrong), "wrong_source_kind_was_accepted");
    wrong.set_native<String>(GODOTTSX_ENGINE_TYPED_VALUE_INT, String("not an int"));
    check(!prepare_argument({GODOTTSX_ENGINE_TYPED_VALUE_INT, 0}, 0, validated, wrong), "prepared_wrong_alternative_was_accepted");
  }
  if (object != nullptr) memdelete(object);
  report["ok"] = failures.is_empty();
  report["failures"] = failures;
  report["returnKindsChecked"] = return_kinds;
  report["inputKindsChecked"] = input_kinds;
  report["nativePtrcallExecuted"] = false;
  report["allMethodSignaturesValidated"] = false;
  report["timingCollected"] = false;
  report["valueBytes"] = int64_t(sizeof(GodotTSXNativeValue));
  report["resultBytes"] = int64_t(sizeof(GodotTSXNativeCallResult));
  return report;
}
#endif

} // namespace godot
