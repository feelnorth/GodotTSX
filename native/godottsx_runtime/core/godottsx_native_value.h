#pragma once

#include "godottsx_native_method_plan.h"
#include "godottsx_typed_value_codec.h"

#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string_name.hpp>

#include <utility>
#include <variant>

namespace godot {

// supplied 实参记录实际 JS 分类；默认值和 signature prepare 后直接存
// PtrToArg 所需 native 类型。std::variant 不构造未选中的 String/PackedArray。
struct GodotTSXNativeValue {
  using Storage = std::variant<
      std::monostate, bool, int64_t, double, String, StringName, NodePath,
      RID, Callable, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i,
      Quaternion, Plane, Basis, Transform2D, Transform3D, Rect2, Rect2i,
      AABB, Color, Projection, Variant, Array, Dictionary, PackedByteArray,
      PackedInt32Array, PackedInt64Array, PackedFloat32Array,
      PackedFloat64Array, PackedStringArray, PackedVector2Array,
      PackedVector3Array, PackedVector4Array, PackedColorArray, void *>;

  GodotTSXTypedValueKind kind = GodotTSXTypedValueKind::NIL;
  uint32_t prepared_kind = GODOTTSX_ENGINE_TYPED_VALUE_VOID;
  bool prepared = false;
  Storage storage;

  template <typename T>
  void set_source(GodotTSXTypedValueKind source_kind, T value) {
    kind = source_kind;
    prepared = false;
    storage.template emplace<T>(std::move(value));
  }

  template <typename T>
  void set_native(uint32_t native_kind, T value) {
    prepared_kind = native_kind;
    prepared = true;
    storage.template emplace<T>(std::move(value));
  }

  template <typename T>
  const T *get_if() const { return std::get_if<T>(&storage); }

  template <typename T>
  T *get_if() { return std::get_if<T>(&storage); }
};

// 与旧编码器共享 JS 分类模板；这些入口不经过旧 GodotTSXTypedValue 载体。
struct GodotTSXNativeValueEncoder {
  using Value = GodotTSXNativeValue;
  static Value encode_bool(bool value);
  static Value encode_int(int64_t value);
  static Value encode_float(double value);
  static Value encode_string(const String &value);
  static Value encode_vector2(const Vector2 &value);
  static Value encode_vector2i(const Vector2i &value);
  static Value encode_vector3(const Vector3 &value);
  static Value encode_vector3i(const Vector3i &value);
  static Value encode_vector4(const Vector4 &value);
  static Value encode_vector4i(const Vector4i &value);
  static Value encode_quaternion(const Quaternion &value);
  static Value encode_plane(const Plane &value);
  static Value encode_basis(const Basis &value);
  static Value encode_transform2d(const Transform2D &value);
  static Value encode_transform3d(const Transform3D &value);
  static Value encode_rect2(const Rect2 &value);
  static Value encode_rect2i(const Rect2i &value);
  static Value encode_aabb(const AABB &value);
  static Value encode_color(const Color &value);
  static Value encode_projection(const Projection &value);
  static Value encode_rid(const RID &value);
  static Value encode_variant(const Variant &value);
  static Value encode_packed_byte_array(const PackedByteArray &value);
  static Value encode_packed_int32_array(const PackedInt32Array &value);
  static Value encode_packed_int64_array(const PackedInt64Array &value);
  static Value encode_packed_float32_array(const PackedFloat32Array &value);
  static Value encode_packed_float64_array(const PackedFloat64Array &value);
  static Value encode_packed_string_array(const PackedStringArray &value);
  static Value encode_packed_vector2_array(const PackedVector2Array &value);
  static Value encode_packed_vector3_array(const PackedVector3Array &value);
  static Value encode_packed_vector4_array(const PackedVector4Array &value);
  static Value encode_packed_color_array(const PackedColorArray &value);
};

} // namespace godot
