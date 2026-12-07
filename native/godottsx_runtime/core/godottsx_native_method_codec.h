#pragma once

#include "godottsx_native_method_kernel.h"

namespace godot {

// A single semantic source for compact dispatch and optional specialization.
template <uint32_t Kind> struct GodotTSXNativeCodecType;

template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_BOOL> {
  using Type = bool;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::BOOL;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_INT> {
  using Type = int64_t;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::INT;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_STRING> {
  using Type = String;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::STRING;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2> {
  using Type = Vector2;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR2;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I> {
  using Type = Vector2i;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR2I;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3> {
  using Type = Vector3;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR3;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I> {
  using Type = Vector3i;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR3I;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4> {
  using Type = Vector4;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR4;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I> {
  using Type = Vector4i;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VECTOR4I;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION> {
  using Type = Quaternion;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::QUATERNION;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PLANE> {
  using Type = Plane;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::PLANE;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_BASIS> {
  using Type = Basis;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::BASIS;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D> {
  using Type = Transform2D;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::TRANSFORM2D;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D> {
  using Type = Transform3D;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::TRANSFORM3D;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_RECT2> {
  using Type = Rect2;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::RECT2;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_RECT2I> {
  using Type = Rect2i;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::RECT2I;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_AABB> {
  using Type = AABB;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::AABB;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_COLOR> {
  using Type = Color;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::COLOR;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION> {
  using Type = Projection;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::PROJECTION;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_FLOAT> {
  using Type = double;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::FLOAT;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME> {
  using Type = StringName;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::STRING;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH> {
  using Type = NodePath;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::STRING;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_RID> {
  using Type = RID;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::RID;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE> {
  using Type = Callable;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::VARIANT;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT> {
  using Type = void *;
  static constexpr bool input = true;
  static constexpr GodotTSXTypedValueKind source_kind = GodotTSXTypedValueKind::OBJECT;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VOID> {
  using Type = std::monostate;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_VARIANT> {
  using Type = Variant;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_ARRAY> {
  using Type = Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_DICTIONARY> {
  using Type = Dictionary;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_TYPED_ARRAY> {
  using Type = Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_TYPED_DICTIONARY> {
  using Type = Dictionary;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_BYTE_ARRAY> {
  using Type = PackedByteArray;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT32_ARRAY> {
  using Type = PackedInt32Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_INT64_ARRAY> {
  using Type = PackedInt64Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT32_ARRAY> {
  using Type = PackedFloat32Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_FLOAT64_ARRAY> {
  using Type = PackedFloat64Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_STRING_ARRAY> {
  using Type = PackedStringArray;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR2_ARRAY> {
  using Type = PackedVector2Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR3_ARRAY> {
  using Type = PackedVector3Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_VECTOR4_ARRAY> {
  using Type = PackedVector4Array;
  static constexpr bool input = false;
};
template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_PACKED_COLOR_ARRAY> {
  using Type = PackedColorArray;
  static constexpr bool input = false;
};

#if GODOTTSX_NATIVE_CALL_SPEED
template <uint32_t Kind, typename ValidatedObjects>
#else
template <uint32_t Kind>
#endif
void *godottsx_prepare_native_argument(
    uint32_t class_id,
    int argument_index,
#if GODOTTSX_NATIVE_CALL_SPEED
    const ValidatedObjects &validated,
#else
    const GodotTSXNativeValidatedCall &validated,
#endif
    GodotTSXNativeValue &value) {
  using Codec = GodotTSXNativeCodecType<Kind>;
  using T = typename Codec::Type;
  static_assert(Codec::input, "Transaction-only kinds cannot enter native-slot preparation.");
  if (value.prepared) {
    return value.prepared_kind == Kind ? value.get_if<T>() : nullptr;
  }
  if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) {
    if (value.kind == GodotTSXTypedValueKind::INT && value.get_if<int64_t>() != nullptr) {
      value.set_native<double>(Kind, double(*value.get_if<int64_t>()));
    } else if (value.kind != GodotTSXTypedValueKind::FLOAT || value.get_if<double>() == nullptr) {
      return nullptr;
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME ||
                       Kind == GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH) {
    if (value.kind != GodotTSXTypedValueKind::STRING || value.get_if<String>() == nullptr) return nullptr;
    value.set_native<T>(Kind, T(*value.get_if<String>()));
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_RID) {
    if (!(value.kind == GodotTSXTypedValueKind::RID && value.get_if<RID>() != nullptr)) {
      if (value.kind != GodotTSXTypedValueKind::VARIANT || value.get_if<Variant>() == nullptr ||
          value.get_if<Variant>()->get_type() != Variant::RID) return nullptr;
      value.set_native<RID>(Kind, RID(*value.get_if<Variant>()));
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE) {
    if (value.kind != GodotTSXTypedValueKind::VARIANT) return nullptr;
    if (const Variant *variant = value.get_if<Variant>()) {
      if (variant->get_type() != Variant::CALLABLE) return nullptr;
      value.set_native<Callable>(Kind, Callable(*variant));
    } else if (value.get_if<Callable>() == nullptr) {
      return nullptr;
    }
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    if (value.kind != GodotTSXTypedValueKind::OBJECT || validated.registry == nullptr ||
        argument_index < 0 || size_t(argument_index) >= validated.arguments.size()) return nullptr;
    const GodotTSXValidatedObject &object = validated.arguments[argument_index];
    if (!object.resolved || !validated.registry->is_typed_class_compatible(object.class_id, class_id)) return nullptr;
    void *engine_object = godottsx_validated_engine_object(object);
    if (engine_object == nullptr) return nullptr;
    value.set_native<void *>(Kind, engine_object);
  } else {
    if (value.kind != Codec::source_kind || value.get_if<T>() == nullptr) return nullptr;
  }
  value.prepared_kind = Kind;
  value.prepared = true;
  return value.get_if<T>();
}

template <uint32_t Kind, GodotTSXNativeReturnOwnership Ownership = GodotTSXNativeReturnOwnership::VALUE>
bool godottsx_initialize_native_result(GodotTSXNativeCallResult &result) {
  if (result.owns_ptrcall_ref) return false;
  if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID) {
    result.value.prepared_kind = Kind;
    result.value.prepared = true;
  } else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) {
    result.object_value = nullptr;
    result.owns_ptrcall_ref = Ownership == GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER;
    result.value.prepared_kind = Kind;
    result.value.prepared = true;
  } else {
    using T = typename GodotTSXNativeCodecType<Kind>::Type;
    result.value.set_native<T>(Kind, T());
  }
  return true;
}

template <uint32_t Kind>
void *godottsx_native_result_pointer(GodotTSXNativeCallResult &result) {
  if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID) return nullptr;
  else if constexpr (Kind == GODOTTSX_ENGINE_TYPED_VALUE_OBJECT) return &result.object_value;
  else return result.value.get_if<typename GodotTSXNativeCodecType<Kind>::Type>();
}

} // namespace godot
