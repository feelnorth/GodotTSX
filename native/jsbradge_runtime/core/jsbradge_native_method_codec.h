#pragma once

#include "jsbradge_native_method_kernel.h"

namespace godot {

// A single semantic source for compact dispatch and optional specialization.
template <uint32_t Kind> struct JsBradgeNativeCodecType;

template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_BOOL> {
  using Type = bool;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::BOOL;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_INT> {
  using Type = int64_t;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::INT;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_STRING> {
  using Type = String;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::STRING;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2> {
  using Type = Vector2;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR2;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR2I> {
  using Type = Vector2i;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR2I;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3> {
  using Type = Vector3;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR3;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR3I> {
  using Type = Vector3i;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR3I;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4> {
  using Type = Vector4;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR4;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VECTOR4I> {
  using Type = Vector4i;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VECTOR4I;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_QUATERNION> {
  using Type = Quaternion;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::QUATERNION;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PLANE> {
  using Type = Plane;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::PLANE;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_BASIS> {
  using Type = Basis;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::BASIS;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM2D> {
  using Type = Transform2D;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::TRANSFORM2D;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_TRANSFORM3D> {
  using Type = Transform3D;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::TRANSFORM3D;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_RECT2> {
  using Type = Rect2;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::RECT2;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_RECT2I> {
  using Type = Rect2i;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::RECT2I;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_AABB> {
  using Type = AABB;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::AABB;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_COLOR> {
  using Type = Color;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::COLOR;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PROJECTION> {
  using Type = Projection;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::PROJECTION;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_FLOAT> {
  using Type = double;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::FLOAT;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME> {
  using Type = StringName;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::STRING;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_NODE_PATH> {
  using Type = NodePath;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::STRING;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_RID> {
  using Type = RID;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::RID;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE> {
  using Type = Callable;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::VARIANT;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_OBJECT> {
  using Type = void *;
  static constexpr bool input = true;
  static constexpr JsBradgeTypedValueKind source_kind = JsBradgeTypedValueKind::OBJECT;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VOID> {
  using Type = std::monostate;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_VARIANT> {
  using Type = Variant;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_ARRAY> {
  using Type = Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_DICTIONARY> {
  using Type = Dictionary;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_TYPED_ARRAY> {
  using Type = Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_TYPED_DICTIONARY> {
  using Type = Dictionary;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY> {
  using Type = PackedByteArray;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY> {
  using Type = PackedInt32Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY> {
  using Type = PackedInt64Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY> {
  using Type = PackedFloat32Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY> {
  using Type = PackedFloat64Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY> {
  using Type = PackedStringArray;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY> {
  using Type = PackedVector2Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY> {
  using Type = PackedVector3Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY> {
  using Type = PackedVector4Array;
  static constexpr bool input = false;
};
template <> struct JsBradgeNativeCodecType<JSBRADGE_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY> {
  using Type = PackedColorArray;
  static constexpr bool input = false;
};

#if JSBRADGE_NATIVE_CALL_SPEED
template <uint32_t Kind, typename ValidatedObjects>
#else
template <uint32_t Kind>
#endif
void *jsbradge_prepare_native_argument(
    uint32_t class_id,
    int argument_index,
#if JSBRADGE_NATIVE_CALL_SPEED
    const ValidatedObjects &validated,
#else
    const JsBradgeNativeValidatedCall &validated,
#endif
    JsBradgeNativeValue &value) {
  using Codec = JsBradgeNativeCodecType<Kind>;
  using T = typename Codec::Type;
  static_assert(Codec::input, "Transaction-only kinds cannot enter native-slot preparation.");
  if (value.prepared) {
    return value.prepared_kind == Kind ? value.get_if<T>() : nullptr;
  }
  if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_FLOAT) {
    if (value.kind == JsBradgeTypedValueKind::INT && value.get_if<int64_t>() != nullptr) {
      value.set_native<double>(Kind, double(*value.get_if<int64_t>()));
    } else if (value.kind != JsBradgeTypedValueKind::FLOAT || value.get_if<double>() == nullptr) {
      return nullptr;
    }
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_STRING_NAME ||
                       Kind == JSBRADGE_ENGINE_TYPED_VALUE_NODE_PATH) {
    if (value.kind != JsBradgeTypedValueKind::STRING || value.get_if<String>() == nullptr) return nullptr;
    value.set_native<T>(Kind, T(*value.get_if<String>()));
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_RID) {
    if (!(value.kind == JsBradgeTypedValueKind::RID && value.get_if<RID>() != nullptr)) {
      if (value.kind != JsBradgeTypedValueKind::VARIANT || value.get_if<Variant>() == nullptr ||
          value.get_if<Variant>()->get_type() != Variant::RID) return nullptr;
      value.set_native<RID>(Kind, RID(*value.get_if<Variant>()));
    }
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE) {
    if (value.kind != JsBradgeTypedValueKind::VARIANT) return nullptr;
    if (const Variant *variant = value.get_if<Variant>()) {
      if (variant->get_type() != Variant::CALLABLE) return nullptr;
      value.set_native<Callable>(Kind, Callable(*variant));
    } else if (value.get_if<Callable>() == nullptr) {
      return nullptr;
    }
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT) {
    if (value.kind != JsBradgeTypedValueKind::OBJECT || validated.registry == nullptr ||
        argument_index < 0 || size_t(argument_index) >= validated.arguments.size()) return nullptr;
    const JsBradgeValidatedObject &object = validated.arguments[argument_index];
    if (!object.resolved || !validated.registry->is_typed_class_compatible(object.class_id, class_id)) return nullptr;
    void *engine_object = jsbradge_validated_engine_object(object);
    if (engine_object == nullptr) return nullptr;
    value.set_native<void *>(Kind, engine_object);
  } else {
    if (value.kind != Codec::source_kind || value.get_if<T>() == nullptr) return nullptr;
  }
  value.prepared_kind = Kind;
  value.prepared = true;
  return value.get_if<T>();
}

template <uint32_t Kind, JsBradgeNativeReturnOwnership Ownership = JsBradgeNativeReturnOwnership::VALUE>
bool jsbradge_initialize_native_result(JsBradgeNativeCallResult &result) {
  if (result.owns_ptrcall_ref) return false;
  if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_VOID) {
    result.value.prepared_kind = Kind;
    result.value.prepared = true;
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT) {
    result.object_value = nullptr;
    result.owns_ptrcall_ref = Ownership == JsBradgeNativeReturnOwnership::PTRCALL_REF_TRANSFER;
    result.value.prepared_kind = Kind;
    result.value.prepared = true;
  } else {
    using T = typename JsBradgeNativeCodecType<Kind>::Type;
    result.value.set_native<T>(Kind, T());
  }
  return true;
}

template <uint32_t Kind>
void *jsbradge_native_result_pointer(JsBradgeNativeCallResult &result) {
  if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_VOID) return nullptr;
  else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT) return &result.object_value;
  else return result.value.get_if<typename JsBradgeNativeCodecType<Kind>::Type>();
}

} // namespace godot
