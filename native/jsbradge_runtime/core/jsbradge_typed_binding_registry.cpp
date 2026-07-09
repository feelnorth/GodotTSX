#include "jsbradge_typed_binding_registry.h"

#include "../generated/godot_builtin_method_bindings.h"
#include "../generated/godot_typed_binding_ids.h"
#include "jsbradge_typed_class_id.h"
#include "jsbradge_typed_return.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/method_ptrcall.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/char_string.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <array>
#include <vector>

namespace godot {

namespace {

constexpr int kMaxMethodBindPtrcallArgs = JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS;

bool has_text(const char *value) {
  return value != nullptr && value[0] != '\0';
}

GDExtensionMethodBindPtr resolve_godot_method_bind(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash) {
  if (!has_text(class_name) || !has_text(method_name) || method_hash == 0 || gdextension_interface::classdb_get_method_bind == nullptr) {
    return nullptr;
  }
  return gdextension_interface::classdb_get_method_bind(
      StringName(class_name)._native_ptr(),
      StringName(method_name)._native_ptr(),
      method_hash);
}

String stable_text(const char *value) {
  return has_text(value) ? String(value) : String();
}

HashMap<String, GDExtensionPtrBuiltInMethod> typed_builtin_method_cache;

Variant::Type builtin_variant_type_for_class(const String &builtin_class) {
  if (builtin_class == "bool") return Variant::BOOL;
  if (builtin_class == "int") return Variant::INT;
  if (builtin_class == "float") return Variant::FLOAT;
  if (builtin_class == "String") return Variant::STRING;
  if (builtin_class == "Vector2") return Variant::VECTOR2;
  if (builtin_class == "Vector2i") return Variant::VECTOR2I;
  if (builtin_class == "Rect2") return Variant::RECT2;
  if (builtin_class == "Rect2i") return Variant::RECT2I;
  if (builtin_class == "Vector3") return Variant::VECTOR3;
  if (builtin_class == "Vector3i") return Variant::VECTOR3I;
  if (builtin_class == "Transform2D") return Variant::TRANSFORM2D;
  if (builtin_class == "Vector4") return Variant::VECTOR4;
  if (builtin_class == "Vector4i") return Variant::VECTOR4I;
  if (builtin_class == "Plane") return Variant::PLANE;
  if (builtin_class == "Quaternion") return Variant::QUATERNION;
  if (builtin_class == "AABB") return Variant::AABB;
  if (builtin_class == "Basis") return Variant::BASIS;
  if (builtin_class == "Transform3D") return Variant::TRANSFORM3D;
  if (builtin_class == "Projection") return Variant::PROJECTION;
  if (builtin_class == "Color") return Variant::COLOR;
  if (builtin_class == "StringName") return Variant::STRING_NAME;
  if (builtin_class == "NodePath") return Variant::NODE_PATH;
  if (builtin_class == "RID") return Variant::RID;
  if (builtin_class == "Callable") return Variant::CALLABLE;
  if (builtin_class == "Signal") return Variant::SIGNAL;
  if (builtin_class == "Dictionary") return Variant::DICTIONARY;
  if (builtin_class == "Array") return Variant::ARRAY;
  if (builtin_class == "PackedByteArray") return Variant::PACKED_BYTE_ARRAY;
  if (builtin_class == "PackedInt32Array") return Variant::PACKED_INT32_ARRAY;
  if (builtin_class == "PackedInt64Array") return Variant::PACKED_INT64_ARRAY;
  if (builtin_class == "PackedFloat32Array") return Variant::PACKED_FLOAT32_ARRAY;
  if (builtin_class == "PackedFloat64Array") return Variant::PACKED_FLOAT64_ARRAY;
  if (builtin_class == "PackedStringArray") return Variant::PACKED_STRING_ARRAY;
  if (builtin_class == "PackedVector2Array") return Variant::PACKED_VECTOR2_ARRAY;
  if (builtin_class == "PackedVector3Array") return Variant::PACKED_VECTOR3_ARRAY;
  if (builtin_class == "PackedColorArray") return Variant::PACKED_COLOR_ARRAY;
  if (builtin_class == "PackedVector4Array") return Variant::PACKED_VECTOR4_ARRAY;
  return Variant::NIL;
}

struct BuiltinCallValueStorage {
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  StringName string_name_value;
  NodePath node_path_value;
  RID rid_value;
  Callable callable_value;
  Signal signal_value;
  Dictionary dictionary_value;
  Array array_value;
  PackedByteArray packed_byte_array_value;
  PackedInt32Array packed_int32_array_value;
  PackedInt64Array packed_int64_array_value;
  PackedFloat32Array packed_float32_array_value;
  PackedFloat64Array packed_float64_array_value;
  PackedStringArray packed_string_array_value;
  PackedVector2Array packed_vector2_array_value;
  PackedVector3Array packed_vector3_array_value;
  PackedVector4Array packed_vector4_array_value;
  PackedColorArray packed_color_array_value;
  Vector2 vector2_value;
  Vector2i vector2i_value;
  Rect2 rect2_value;
  Rect2i rect2i_value;
  Vector3 vector3_value;
  Vector3i vector3i_value;
  Transform2D transform2d_value;
  Vector4 vector4_value;
  Vector4i vector4i_value;
  Plane plane_value;
  Quaternion quaternion_value;
  AABB aabb_value;
  Basis basis_value;
  Transform3D transform3d_value;
  Projection projection_value;
  Color color_value;
  Variant variant_value;
  GDExtensionTypePtr ptr = nullptr;

  Variant to_variant(const String &type_name) const {
    if (type_name == "void") return Variant();
    if (type_name == "bool") return bool_value;
    if (type_name == "int") return int_value;
    if (type_name == "float") return float_value;
    if (type_name == "String") return string_value;
    if (type_name == "StringName") return string_name_value;
    if (type_name == "NodePath") return node_path_value;
    if (type_name == "RID") return rid_value;
    if (type_name == "Callable") return callable_value;
    if (type_name == "Signal") return signal_value;
    if (type_name == "Dictionary") return dictionary_value;
    if (type_name == "Array") return array_value;
    if (type_name == "PackedByteArray") return packed_byte_array_value;
    if (type_name == "PackedInt32Array") return packed_int32_array_value;
    if (type_name == "PackedInt64Array") return packed_int64_array_value;
    if (type_name == "PackedFloat32Array") return packed_float32_array_value;
    if (type_name == "PackedFloat64Array") return packed_float64_array_value;
    if (type_name == "PackedStringArray") return packed_string_array_value;
    if (type_name == "PackedVector2Array") return packed_vector2_array_value;
    if (type_name == "PackedVector3Array") return packed_vector3_array_value;
    if (type_name == "PackedColorArray") return packed_color_array_value;
    if (type_name == "PackedVector4Array") return packed_vector4_array_value;
    if (type_name == "Vector2") return vector2_value;
    if (type_name == "Vector2i") return vector2i_value;
    if (type_name == "Rect2") return rect2_value;
    if (type_name == "Rect2i") return rect2i_value;
    if (type_name == "Vector3") return vector3_value;
    if (type_name == "Vector3i") return vector3i_value;
    if (type_name == "Transform2D") return transform2d_value;
    if (type_name == "Vector4") return vector4_value;
    if (type_name == "Vector4i") return vector4i_value;
    if (type_name == "Plane") return plane_value;
    if (type_name == "Quaternion") return quaternion_value;
    if (type_name == "AABB") return aabb_value;
    if (type_name == "Basis") return basis_value;
    if (type_name == "Transform3D") return transform3d_value;
    if (type_name == "Projection") return projection_value;
    if (type_name == "Color") return color_value;
    return variant_value;
  }
};

bool prepare_builtin_call_value(const Variant &value, const String &type_name, BuiltinCallValueStorage &storage) {
  if (type_name == "Variant") {
    storage.variant_value = value;
    storage.ptr = &storage.variant_value;
    return true;
  }
  if (type_name == "bool") {
    storage.bool_value = bool(value);
    storage.ptr = &storage.bool_value;
    return true;
  }
  if (type_name == "int") {
    storage.int_value = int64_t(value);
    storage.ptr = &storage.int_value;
    return true;
  }
  if (type_name == "float") {
    storage.float_value = double(value);
    storage.ptr = &storage.float_value;
    return true;
  }
  if (type_name == "String") {
    storage.string_value = String(value);
    storage.ptr = storage.string_value._native_ptr();
    return true;
  }
  if (type_name == "StringName") {
    storage.string_name_value = value.get_type() == Variant::STRING_NAME ? StringName(value) : StringName(String(value));
    storage.ptr = storage.string_name_value._native_ptr();
    return true;
  }
  if (type_name == "NodePath") {
    storage.node_path_value = value.get_type() == Variant::NODE_PATH ? NodePath(value) : NodePath(String(value));
    storage.ptr = storage.node_path_value._native_ptr();
    return true;
  }
  if (type_name == "RID" && value.get_type() == Variant::RID) {
    storage.rid_value = RID(value);
    storage.ptr = storage.rid_value._native_ptr();
    return true;
  }
  if (type_name == "Callable" && value.get_type() == Variant::CALLABLE) {
    storage.callable_value = Callable(value);
    storage.ptr = storage.callable_value._native_ptr();
    return true;
  }
  if (type_name == "Signal" && value.get_type() == Variant::SIGNAL) {
    storage.signal_value = Signal(value);
    storage.ptr = storage.signal_value._native_ptr();
    return true;
  }
  if (type_name == "Dictionary" && value.get_type() == Variant::DICTIONARY) {
    storage.dictionary_value = Dictionary(value);
    storage.ptr = storage.dictionary_value._native_ptr();
    return true;
  }
  if (type_name == "Array" && value.get_type() == Variant::ARRAY) {
    storage.array_value = Array(value);
    storage.ptr = storage.array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedByteArray" && value.get_type() == Variant::PACKED_BYTE_ARRAY) {
    storage.packed_byte_array_value = PackedByteArray(value);
    storage.ptr = storage.packed_byte_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedInt32Array" && value.get_type() == Variant::PACKED_INT32_ARRAY) {
    storage.packed_int32_array_value = PackedInt32Array(value);
    storage.ptr = storage.packed_int32_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedInt64Array" && value.get_type() == Variant::PACKED_INT64_ARRAY) {
    storage.packed_int64_array_value = PackedInt64Array(value);
    storage.ptr = storage.packed_int64_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedFloat32Array" && value.get_type() == Variant::PACKED_FLOAT32_ARRAY) {
    storage.packed_float32_array_value = PackedFloat32Array(value);
    storage.ptr = storage.packed_float32_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedFloat64Array" && value.get_type() == Variant::PACKED_FLOAT64_ARRAY) {
    storage.packed_float64_array_value = PackedFloat64Array(value);
    storage.ptr = storage.packed_float64_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedStringArray" && value.get_type() == Variant::PACKED_STRING_ARRAY) {
    storage.packed_string_array_value = PackedStringArray(value);
    storage.ptr = storage.packed_string_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector2Array" && value.get_type() == Variant::PACKED_VECTOR2_ARRAY) {
    storage.packed_vector2_array_value = PackedVector2Array(value);
    storage.ptr = storage.packed_vector2_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector3Array" && value.get_type() == Variant::PACKED_VECTOR3_ARRAY) {
    storage.packed_vector3_array_value = PackedVector3Array(value);
    storage.ptr = storage.packed_vector3_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedColorArray" && value.get_type() == Variant::PACKED_COLOR_ARRAY) {
    storage.packed_color_array_value = PackedColorArray(value);
    storage.ptr = storage.packed_color_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector4Array" && value.get_type() == Variant::PACKED_VECTOR4_ARRAY) {
    storage.packed_vector4_array_value = PackedVector4Array(value);
    storage.ptr = storage.packed_vector4_array_value._native_ptr();
    return true;
  }
  if (type_name == "Vector2" && value.get_type() == Variant::VECTOR2) {
    storage.vector2_value = Vector2(value);
    storage.ptr = &storage.vector2_value;
    return true;
  }
  if (type_name == "Vector2i" && value.get_type() == Variant::VECTOR2I) {
    storage.vector2i_value = Vector2i(value);
    storage.ptr = &storage.vector2i_value;
    return true;
  }
  if (type_name == "Rect2" && value.get_type() == Variant::RECT2) {
    storage.rect2_value = Rect2(value);
    storage.ptr = &storage.rect2_value;
    return true;
  }
  if (type_name == "Rect2i" && value.get_type() == Variant::RECT2I) {
    storage.rect2i_value = Rect2i(value);
    storage.ptr = &storage.rect2i_value;
    return true;
  }
  if (type_name == "Vector3" && value.get_type() == Variant::VECTOR3) {
    storage.vector3_value = Vector3(value);
    storage.ptr = &storage.vector3_value;
    return true;
  }
  if (type_name == "Vector3i" && value.get_type() == Variant::VECTOR3I) {
    storage.vector3i_value = Vector3i(value);
    storage.ptr = &storage.vector3i_value;
    return true;
  }
  if (type_name == "Transform2D" && value.get_type() == Variant::TRANSFORM2D) {
    storage.transform2d_value = Transform2D(value);
    storage.ptr = &storage.transform2d_value;
    return true;
  }
  if (type_name == "Vector4" && value.get_type() == Variant::VECTOR4) {
    storage.vector4_value = Vector4(value);
    storage.ptr = &storage.vector4_value;
    return true;
  }
  if (type_name == "Vector4i" && value.get_type() == Variant::VECTOR4I) {
    storage.vector4i_value = Vector4i(value);
    storage.ptr = &storage.vector4i_value;
    return true;
  }
  if (type_name == "Plane" && value.get_type() == Variant::PLANE) {
    storage.plane_value = Plane(value);
    storage.ptr = &storage.plane_value;
    return true;
  }
  if (type_name == "Quaternion" && value.get_type() == Variant::QUATERNION) {
    storage.quaternion_value = Quaternion(value);
    storage.ptr = &storage.quaternion_value;
    return true;
  }
  if (type_name == "AABB" && value.get_type() == Variant::AABB) {
    storage.aabb_value = AABB(value);
    storage.ptr = &storage.aabb_value;
    return true;
  }
  if (type_name == "Basis" && value.get_type() == Variant::BASIS) {
    storage.basis_value = Basis(value);
    storage.ptr = &storage.basis_value;
    return true;
  }
  if (type_name == "Transform3D" && value.get_type() == Variant::TRANSFORM3D) {
    storage.transform3d_value = Transform3D(value);
    storage.ptr = &storage.transform3d_value;
    return true;
  }
  if (type_name == "Projection" && value.get_type() == Variant::PROJECTION) {
    storage.projection_value = Projection(value);
    storage.ptr = &storage.projection_value;
    return true;
  }
  if (type_name == "Color" && value.get_type() == Variant::COLOR) {
    storage.color_value = Color(value);
    storage.ptr = &storage.color_value;
    return true;
  }
  return false;
}

bool prepare_builtin_return_value(const String &type_name, BuiltinCallValueStorage &storage) {
  if (type_name == "void") return true;
  if (type_name == "Variant") {
    storage.ptr = &storage.variant_value;
    return true;
  }
  if (type_name == "bool") {
    storage.ptr = &storage.bool_value;
    return true;
  }
  if (type_name == "int") {
    storage.ptr = &storage.int_value;
    return true;
  }
  if (type_name == "float") {
    storage.ptr = &storage.float_value;
    return true;
  }
  if (type_name == "String") {
    storage.ptr = storage.string_value._native_ptr();
    return true;
  }
  if (type_name == "StringName") {
    storage.ptr = storage.string_name_value._native_ptr();
    return true;
  }
  if (type_name == "NodePath") {
    storage.ptr = storage.node_path_value._native_ptr();
    return true;
  }
  if (type_name == "RID") {
    storage.ptr = storage.rid_value._native_ptr();
    return true;
  }
  if (type_name == "Callable") {
    storage.ptr = storage.callable_value._native_ptr();
    return true;
  }
  if (type_name == "Signal") {
    storage.ptr = storage.signal_value._native_ptr();
    return true;
  }
  if (type_name == "Dictionary") {
    storage.ptr = storage.dictionary_value._native_ptr();
    return true;
  }
  if (type_name == "Array") {
    storage.ptr = storage.array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedByteArray") {
    storage.ptr = storage.packed_byte_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedInt32Array") {
    storage.ptr = storage.packed_int32_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedInt64Array") {
    storage.ptr = storage.packed_int64_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedFloat32Array") {
    storage.ptr = storage.packed_float32_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedFloat64Array") {
    storage.ptr = storage.packed_float64_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedStringArray") {
    storage.ptr = storage.packed_string_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector2Array") {
    storage.ptr = storage.packed_vector2_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector3Array") {
    storage.ptr = storage.packed_vector3_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedColorArray") {
    storage.ptr = storage.packed_color_array_value._native_ptr();
    return true;
  }
  if (type_name == "PackedVector4Array") {
    storage.ptr = storage.packed_vector4_array_value._native_ptr();
    return true;
  }
  if (type_name == "Vector2") {
    storage.ptr = &storage.vector2_value;
    return true;
  }
  if (type_name == "Vector2i") {
    storage.ptr = &storage.vector2i_value;
    return true;
  }
  if (type_name == "Rect2") {
    storage.ptr = &storage.rect2_value;
    return true;
  }
  if (type_name == "Rect2i") {
    storage.ptr = &storage.rect2i_value;
    return true;
  }
  if (type_name == "Vector3") {
    storage.ptr = &storage.vector3_value;
    return true;
  }
  if (type_name == "Vector3i") {
    storage.ptr = &storage.vector3i_value;
    return true;
  }
  if (type_name == "Transform2D") {
    storage.ptr = &storage.transform2d_value;
    return true;
  }
  if (type_name == "Vector4") {
    storage.ptr = &storage.vector4_value;
    return true;
  }
  if (type_name == "Vector4i") {
    storage.ptr = &storage.vector4i_value;
    return true;
  }
  if (type_name == "Plane") {
    storage.ptr = &storage.plane_value;
    return true;
  }
  if (type_name == "Quaternion") {
    storage.ptr = &storage.quaternion_value;
    return true;
  }
  if (type_name == "AABB") {
    storage.ptr = &storage.aabb_value;
    return true;
  }
  if (type_name == "Basis") {
    storage.ptr = &storage.basis_value;
    return true;
  }
  if (type_name == "Transform3D") {
    storage.ptr = &storage.transform3d_value;
    return true;
  }
  if (type_name == "Projection") {
    storage.ptr = &storage.projection_value;
    return true;
  }
  if (type_name == "Color") {
    storage.ptr = &storage.color_value;
    return true;
  }
  return false;
}

String builtin_method_cache_key(const String &builtin_class, const String &method_name, uint32_t method_hash) {
  return builtin_class + String("::") + method_name + String("#") + String::num_uint64(method_hash);
}

GDExtensionPtrBuiltInMethod resolve_builtin_method_ptr(
    Variant::Type builtin_type,
    const String &builtin_class,
    const String &method_name,
    uint32_t method_hash) {
  const String cache_key = builtin_method_cache_key(builtin_class, method_name, method_hash);
  GDExtensionPtrBuiltInMethod *cached = typed_builtin_method_cache.getptr(cache_key);
  if (cached != nullptr) {
    return *cached;
  }
  if (gdextension_interface::variant_get_ptr_builtin_method == nullptr) {
    return nullptr;
  }
  StringName method_string_name(method_name);
  GDExtensionPtrBuiltInMethod method = gdextension_interface::variant_get_ptr_builtin_method(
      static_cast<GDExtensionVariantType>(builtin_type),
      method_string_name._native_ptr(),
      static_cast<GDExtensionInt>(method_hash));
  if (method != nullptr) {
    typed_builtin_method_cache.insert(cache_key, method);
  }
  return method;
}

JsBradgeTypedReturnKind typed_return_kind_for_typed_value(const JsBradgeTypedValue &value) {
  switch (value.kind) {
    case JsBradgeTypedValueKind::BOOL:
      return JsBradgeTypedReturnKind::BOOL;
    case JsBradgeTypedValueKind::INT:
      return JsBradgeTypedReturnKind::INT;
    case JsBradgeTypedValueKind::FLOAT:
      return JsBradgeTypedReturnKind::FLOAT;
    case JsBradgeTypedValueKind::STRING:
      return JsBradgeTypedReturnKind::STRING;
    case JsBradgeTypedValueKind::VECTOR2:
      return JsBradgeTypedReturnKind::VECTOR2;
    case JsBradgeTypedValueKind::VECTOR2I:
      return JsBradgeTypedReturnKind::VECTOR2I;
    case JsBradgeTypedValueKind::VECTOR3:
      return JsBradgeTypedReturnKind::VECTOR3;
    case JsBradgeTypedValueKind::VECTOR3I:
      return JsBradgeTypedReturnKind::VECTOR3I;
    case JsBradgeTypedValueKind::VECTOR4:
      return JsBradgeTypedReturnKind::VECTOR4;
    case JsBradgeTypedValueKind::VECTOR4I:
      return JsBradgeTypedReturnKind::VECTOR4I;
    case JsBradgeTypedValueKind::QUATERNION:
      return JsBradgeTypedReturnKind::QUATERNION;
    case JsBradgeTypedValueKind::PLANE:
      return JsBradgeTypedReturnKind::PLANE;
    case JsBradgeTypedValueKind::BASIS:
      return JsBradgeTypedReturnKind::BASIS;
    case JsBradgeTypedValueKind::TRANSFORM2D:
      return JsBradgeTypedReturnKind::TRANSFORM2D;
    case JsBradgeTypedValueKind::TRANSFORM3D:
      return JsBradgeTypedReturnKind::TRANSFORM3D;
    case JsBradgeTypedValueKind::RECT2:
      return JsBradgeTypedReturnKind::RECT2;
    case JsBradgeTypedValueKind::RECT2I:
      return JsBradgeTypedReturnKind::RECT2I;
    case JsBradgeTypedValueKind::AABB:
      return JsBradgeTypedReturnKind::AABB;
    case JsBradgeTypedValueKind::COLOR:
      return JsBradgeTypedReturnKind::COLOR;
    case JsBradgeTypedValueKind::PROJECTION:
      return JsBradgeTypedReturnKind::PROJECTION;
    case JsBradgeTypedValueKind::RID:
      return JsBradgeTypedReturnKind::RID;
    case JsBradgeTypedValueKind::NIL:
      return JsBradgeTypedReturnKind::NIL;
    case JsBradgeTypedValueKind::OBJECT:
      return JsBradgeTypedReturnKind::OBJECT_HANDLE;
    case JsBradgeTypedValueKind::VARIANT:
    default:
      return JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
  }
}

JsBradgeTypedReturnValue typed_return_from_builtin_variant(const String &return_type, const Variant &value) {
  JsBradgeTypedReturnValue typed_return;
  if (return_type == "void") {
    return typed_return;
  }

  JsBradgeTypedValue typed_value;
  if (JsBradgeTypedValueCodec::from_variant(value, typed_value)) {
    typed_return.kind = typed_return_kind_for_typed_value(typed_value);
    if (typed_return.kind == JsBradgeTypedReturnKind::VARIANT_SLOW_PATH) {
      typed_return.variant_slow_path = value;
    } else {
      typed_return.typed = typed_value;
    }
    return typed_return;
  }

  if (value.get_type() == Variant::NIL) {
    return typed_return;
  }
  typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
  typed_return.variant_slow_path = value;
  return typed_return;
}

bool is_methodbind_dispatch_interface_available() {
  return gdextension_interface::object_method_bind_ptrcall != nullptr;
}

bool is_methodbind_variant_call_interface_available() {
  return gdextension_interface::object_method_bind_call != nullptr;
}

JsBradgeTypedCallResult make_ptrcall_error(JsBradgeTypedError error, const String &message) {
  JsBradgeTypedCallResult result;
  result.error = error;
  result.message = message;
  return result;
}

JsBradgeTypedCallResult make_ptrcall_type_mismatch() {
  return make_ptrcall_error(
      JsBradgeTypedError::JSB_TYPE_MISMATCH,
      JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
}

struct PtrcallArgSlot {
  PtrToArg<bool>::EncodeT bool_value = 0;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  StringName string_name_value;
  NodePath node_path_value;
  Vector2 vector2_value;
  Vector2i vector2i_value;
  Vector3 vector3_value;
  Vector3i vector3i_value;
  Vector4 vector4_value;
  Vector4i vector4i_value;
  Quaternion quaternion_value;
  Plane plane_value;
  Basis basis_value;
  Transform2D transform2d_value;
  Transform3D transform3d_value;
  Rect2 rect2_value;
  Rect2i rect2i_value;
  AABB aabb_value;
  Color color_value;
  Projection projection_value;
  RID rid_value;
  Callable callable_value;
  Variant variant_value;
  Array array_value;
  Dictionary dictionary_value;
  PackedByteArray packed_byte_array_value;
  PackedInt32Array packed_int32_array_value;
  PackedInt64Array packed_int64_array_value;
  PackedFloat32Array packed_float32_array_value;
  PackedFloat64Array packed_float64_array_value;
  PackedStringArray packed_string_array_value;
  PackedVector2Array packed_vector2_array_value;
  PackedVector3Array packed_vector3_array_value;
  PackedVector4Array packed_vector4_array_value;
  PackedColorArray packed_color_array_value;
  GDExtensionObjectPtr object_value = nullptr;
  GDExtensionConstTypePtr ptr = nullptr;
};

struct PtrcallReturnSlot {
  PtrToArg<bool>::EncodeT bool_value = 0;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  StringName string_name_value;
  NodePath node_path_value;
  Vector2 vector2_value;
  Vector2i vector2i_value;
  Vector3 vector3_value;
  Vector3i vector3i_value;
  Vector4 vector4_value;
  Vector4i vector4i_value;
  Quaternion quaternion_value;
  Plane plane_value;
  Basis basis_value;
  Transform2D transform2d_value;
  Transform3D transform3d_value;
  Rect2 rect2_value;
  Rect2i rect2i_value;
  AABB aabb_value;
  Color color_value;
  Projection projection_value;
  RID rid_value;
  Callable callable_value;
  Variant variant_value;
  Array array_value;
  Dictionary dictionary_value;
  PackedByteArray packed_byte_array_value;
  PackedInt32Array packed_int32_array_value;
  PackedInt64Array packed_int64_array_value;
  PackedFloat32Array packed_float32_array_value;
  PackedFloat64Array packed_float64_array_value;
  PackedStringArray packed_string_array_value;
  PackedVector2Array packed_vector2_array_value;
  PackedVector3Array packed_vector3_array_value;
  PackedVector4Array packed_vector4_array_value;
  PackedColorArray packed_color_array_value;
  GDExtensionObjectPtr object_value = nullptr;
  GDExtensionTypePtr ptr = nullptr;
};

struct PtrcallMethodSignature {
  String return_type;
  String argument_types[kMaxMethodBindPtrcallArgs];
  int argument_count = 0;
};

String method_signature_return_type(const String &signature_key) {
  static const String prefix = "method:";
  const int open = signature_key.find("(");
  if (!signature_key.begins_with(prefix) || open <= prefix.length()) {
    return String();
  }
  return signature_key.substr(prefix.length(), open - prefix.length());
}

bool is_ptrcall_value_type(const String &type) {
  return type == "bool" ||
      type == "int" ||
      type == "float" ||
      type == "String" ||
      type == "StringName" ||
      type == "NodePath" ||
      type == "Vector2" ||
      type == "Vector2i" ||
      type == "Vector3" ||
      type == "Vector3i" ||
      type == "Vector4" ||
      type == "Vector4i" ||
      type == "Quaternion" ||
      type == "Plane" ||
      type == "Basis" ||
      type == "Transform2D" ||
      type == "Transform3D" ||
      type == "Rect2" ||
      type == "Rect2i" ||
      type == "AABB" ||
      type == "Color" ||
      type == "Projection";
}

bool is_ptrcall_enum_type(const String &type) {
  return type.begins_with("enum::");
}

bool is_ptrcall_rid_type(const String &type) {
  return type == "RID";
}

bool is_ptrcall_callable_type(const String &type) {
  return type == "Callable";
}

bool is_ptrcall_variant_container_type(const String &type) {
  return type == "Variant" || type == "Array" || type == "Dictionary";
}

bool is_ptrcall_packed_array_type(const String &type) {
  return type == "PackedByteArray" ||
      type == "PackedInt32Array" ||
      type == "PackedInt64Array" ||
      type == "PackedFloat32Array" ||
      type == "PackedFloat64Array" ||
      type == "PackedStringArray" ||
      type == "PackedVector2Array" ||
      type == "PackedVector3Array" ||
      type == "PackedVector4Array" ||
      type == "PackedColorArray";
}

bool is_ptrcall_object_type(const String &type, uint32_t class_id) {
  return !type.is_empty() &&
      class_id != 0 &&
      !is_ptrcall_value_type(type) &&
      !is_ptrcall_enum_type(type) &&
      !is_ptrcall_rid_type(type) &&
      !is_ptrcall_callable_type(type) &&
      !is_ptrcall_variant_container_type(type) &&
      !is_ptrcall_packed_array_type(type);
}

bool is_ptrcall_return_type(const String &type, uint32_t class_id) {
  return type == "void" ||
      type == "Nil" ||
      is_ptrcall_value_type(type) ||
      is_ptrcall_rid_type(type) ||
      is_ptrcall_callable_type(type) ||
      is_ptrcall_variant_container_type(type) ||
      is_ptrcall_packed_array_type(type) ||
      is_ptrcall_object_type(type, class_id);
}

bool is_ptrcall_argument_type(const String &type, uint32_t class_id) {
  return is_ptrcall_value_type(type) ||
      is_ptrcall_enum_type(type) ||
      is_ptrcall_rid_type(type) ||
      is_ptrcall_callable_type(type) ||
      is_ptrcall_variant_container_type(type) ||
      is_ptrcall_packed_array_type(type) ||
      is_ptrcall_object_type(type, class_id);
}

bool parse_method_signature(const String &signature_key, PtrcallMethodSignature &out_signature) {
  static const String prefix = "method:";
  out_signature = PtrcallMethodSignature();
  const int open = signature_key.find("(");
  const int close = signature_key.find(")");
  if (!signature_key.begins_with(prefix) || open <= prefix.length() || close < open) {
    return false;
  }

  out_signature.return_type = signature_key.substr(prefix.length(), open - prefix.length());
  if (out_signature.return_type.is_empty()) {
    return false;
  }

  const String args = signature_key.substr(open + 1, close - open - 1);
  if (args.is_empty()) {
    return true;
  }

  int start = 0;
  while (start <= args.length()) {
    if (out_signature.argument_count >= kMaxMethodBindPtrcallArgs) {
      return false;
    }
    const int comma = args.find(",", start);
    const int end = comma < 0 ? args.length() : comma;
    const String type = args.substr(start, end - start).strip_edges();
    if (type.is_empty()) {
      return false;
    }
    out_signature.argument_types[out_signature.argument_count] = type;
    out_signature.argument_count += 1;
    if (comma < 0) {
      break;
    }
    start = comma + 1;
    if (start > args.length()) {
      return false;
    }
  }

  return true;
}

bool is_signature_family_key_supported(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  const String signature_key = stable_text(hotspot.signature_key);
  PtrcallMethodSignature signature;
  if (!parse_method_signature(signature_key, signature) || !is_ptrcall_return_type(signature.return_type, hotspot.return_class_id)) {
    return false;
  }
  for (int index = 0; index < signature.argument_count; index += 1) {
    if (!is_ptrcall_argument_type(signature.argument_types[index], hotspot.argument_class_ids[index])) {
      return false;
    }
  }
  return true;
}

bool decode_ptrcall_object_arg(
    JsBradgeTypedHandleStore &handle_store,
    const JsBradgeTypedValue &value,
    const String &expected_type,
    uint32_t expected_class_id,
    PtrcallArgSlot &slot) {
  if (value.kind != JsBradgeTypedValueKind::OBJECT) {
    return false;
  }

  if (value.object_handle == 0) {
    slot.object_value = nullptr;
    slot.ptr = &slot.object_value;
    return true;
  }

  JsBradgeTypedObjectHandle *handle = handle_store.resolve(value.object_handle, 0);
  Object *object = handle == nullptr ? nullptr : handle->native_ptr;
  if (object == nullptr) {
    return false;
  }
  if (expected_class_id != 0 && !expected_type.is_empty() && !object->is_class(StringName(expected_type))) {
    return false;
  }

  slot.object_value = object->_owner;
  slot.ptr = &slot.object_value;
  return true;
}

bool decode_ptrcall_rid_arg(const JsBradgeTypedValue &value, PtrcallArgSlot &slot) {
  if (!JsBradgeTypedValueCodec::decode_rid(value, slot.rid_value)) {
    return false;
  }
  slot.ptr = &slot.rid_value;
  return true;
}

bool decode_ptrcall_callable_arg(const JsBradgeTypedValue &value, PtrcallArgSlot &slot) {
  if (value.kind != JsBradgeTypedValueKind::VARIANT || value.variant_value.get_type() != Variant::CALLABLE) {
    return false;
  }

  const Callable decoded = value.variant_value;
  slot.callable_value = decoded;
  slot.ptr = &slot.callable_value;
  return true;
}

bool decode_ptrcall_variant_container_arg(
    JsBradgeTypedHandleStore &handle_store,
    const JsBradgeTypedValue &value,
    const String &type,
    PtrcallArgSlot &slot) {
  if (type == "Variant") {
    if (value.kind == JsBradgeTypedValueKind::OBJECT) {
      JsBradgeTypedObjectHandle *handle = handle_store.resolve(value.object_handle, value.object_class_id);
      if (handle == nullptr || handle->native_ptr == nullptr) {
        return false;
      }
      slot.variant_value = Variant(handle->native_ptr);
    } else {
      slot.variant_value = JsBradgeTypedValueCodec::to_variant(value);
    }
    slot.ptr = &slot.variant_value;
    return true;
  }
  if (value.kind != JsBradgeTypedValueKind::VARIANT) {
    return false;
  }
  if (type == "Array") {
    if (value.variant_value.get_type() != Variant::ARRAY) {
      return false;
    }
    slot.array_value = Array(value.variant_value);
    slot.ptr = &slot.array_value;
    return true;
  }
  if (type == "Dictionary") {
    if (value.variant_value.get_type() != Variant::DICTIONARY) {
      return false;
    }
    slot.dictionary_value = Dictionary(value.variant_value);
    slot.ptr = &slot.dictionary_value;
    return true;
  }
  return false;
}

bool decode_ptrcall_packed_array_arg(const JsBradgeTypedValue &value, const String &type, PtrcallArgSlot &slot) {
  if (type == "PackedByteArray") {
    if (!JsBradgeTypedValueCodec::decode_packed_byte_array(value, slot.packed_byte_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_byte_array_value;
    return true;
  }
  if (type == "PackedInt32Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_int32_array(value, slot.packed_int32_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_int32_array_value;
    return true;
  }
  if (type == "PackedInt64Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_int64_array(value, slot.packed_int64_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_int64_array_value;
    return true;
  }
  if (type == "PackedFloat32Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_float32_array(value, slot.packed_float32_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_float32_array_value;
    return true;
  }
  if (type == "PackedFloat64Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_float64_array(value, slot.packed_float64_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_float64_array_value;
    return true;
  }
  if (type == "PackedStringArray") {
    if (!JsBradgeTypedValueCodec::decode_packed_string_array(value, slot.packed_string_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_string_array_value;
    return true;
  }
  if (type == "PackedVector2Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_vector2_array(value, slot.packed_vector2_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector2_array_value;
    return true;
  }
  if (type == "PackedVector3Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_vector3_array(value, slot.packed_vector3_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector3_array_value;
    return true;
  }
  if (type == "PackedVector4Array") {
    if (!JsBradgeTypedValueCodec::decode_packed_vector4_array(value, slot.packed_vector4_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector4_array_value;
    return true;
  }
  if (type == "PackedColorArray") {
    if (!JsBradgeTypedValueCodec::decode_packed_color_array(value, slot.packed_color_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_color_array_value;
    return true;
  }
  return false;
}

bool decode_ptrcall_arg(
    JsBradgeTypedHandleStore &handle_store,
    const JsBradgeTypedValue &value,
    const String &type,
    uint32_t argument_class_id,
    PtrcallArgSlot &slot) {
  if (is_ptrcall_object_type(type, argument_class_id)) {
    return decode_ptrcall_object_arg(handle_store, value, type, argument_class_id, slot);
  }
  if (is_ptrcall_enum_type(type)) {
    if (!JsBradgeTypedValueCodec::decode_int(value, slot.int_value)) {
      return false;
    }
    slot.ptr = &slot.int_value;
    return true;
  }
  if (is_ptrcall_rid_type(type)) {
    return decode_ptrcall_rid_arg(value, slot);
  }
  if (is_ptrcall_callable_type(type)) {
    return decode_ptrcall_callable_arg(value, slot);
  }
  if (is_ptrcall_variant_container_type(type)) {
    return decode_ptrcall_variant_container_arg(handle_store, value, type, slot);
  }
  if (is_ptrcall_packed_array_type(type)) {
    return decode_ptrcall_packed_array_arg(value, type, slot);
  }
  if (type == "bool") {
    bool decoded = false;
    if (!JsBradgeTypedValueCodec::decode_bool(value, decoded)) {
      return false;
    }
    PtrToArg<bool>::encode(decoded, &slot.bool_value);
    slot.ptr = &slot.bool_value;
    return true;
  }
  if (type == "int") {
    if (!JsBradgeTypedValueCodec::decode_int(value, slot.int_value)) {
      return false;
    }
    slot.ptr = &slot.int_value;
    return true;
  }
  if (type == "float") {
    if (!JsBradgeTypedValueCodec::decode_float(value, slot.float_value)) {
      return false;
    }
    slot.ptr = &slot.float_value;
    return true;
  }
  if (type == "String") {
    if (!JsBradgeTypedValueCodec::decode_string(value, slot.string_value)) {
      return false;
    }
    slot.ptr = &slot.string_value;
    return true;
  }
  if (type == "StringName") {
    String text;
    if (!JsBradgeTypedValueCodec::decode_string(value, text)) {
      return false;
    }
    slot.string_name_value = StringName(text);
    slot.ptr = &slot.string_name_value;
    return true;
  }
  if (type == "NodePath") {
    String text;
    if (!JsBradgeTypedValueCodec::decode_string(value, text)) {
      return false;
    }
    slot.node_path_value = NodePath(text);
    slot.ptr = &slot.node_path_value;
    return true;
  }
  if (type == "Vector2") {
    if (!JsBradgeTypedValueCodec::decode_vector2(value, slot.vector2_value)) {
      return false;
    }
    slot.ptr = &slot.vector2_value;
    return true;
  }
  if (type == "Vector2i") {
    if (!JsBradgeTypedValueCodec::decode_vector2i(value, slot.vector2i_value)) {
      return false;
    }
    slot.ptr = &slot.vector2i_value;
    return true;
  }
  if (type == "Vector3") {
    if (!JsBradgeTypedValueCodec::decode_vector3(value, slot.vector3_value)) {
      return false;
    }
    slot.ptr = &slot.vector3_value;
    return true;
  }
  if (type == "Vector3i") {
    if (!JsBradgeTypedValueCodec::decode_vector3i(value, slot.vector3i_value)) {
      return false;
    }
    slot.ptr = &slot.vector3i_value;
    return true;
  }
  if (type == "Vector4") {
    if (!JsBradgeTypedValueCodec::decode_vector4(value, slot.vector4_value)) {
      return false;
    }
    slot.ptr = &slot.vector4_value;
    return true;
  }
  if (type == "Vector4i") {
    if (!JsBradgeTypedValueCodec::decode_vector4i(value, slot.vector4i_value)) {
      return false;
    }
    slot.ptr = &slot.vector4i_value;
    return true;
  }
  if (type == "Quaternion") {
    if (!JsBradgeTypedValueCodec::decode_quaternion(value, slot.quaternion_value)) {
      return false;
    }
    slot.ptr = &slot.quaternion_value;
    return true;
  }
  if (type == "Plane") {
    if (!JsBradgeTypedValueCodec::decode_plane(value, slot.plane_value)) {
      return false;
    }
    slot.ptr = &slot.plane_value;
    return true;
  }
  if (type == "Basis") {
    if (!JsBradgeTypedValueCodec::decode_basis(value, slot.basis_value)) {
      return false;
    }
    slot.ptr = &slot.basis_value;
    return true;
  }
  if (type == "Transform2D") {
    if (!JsBradgeTypedValueCodec::decode_transform2d(value, slot.transform2d_value)) {
      return false;
    }
    slot.ptr = &slot.transform2d_value;
    return true;
  }
  if (type == "Transform3D") {
    if (!JsBradgeTypedValueCodec::decode_transform3d(value, slot.transform3d_value)) {
      return false;
    }
    slot.ptr = &slot.transform3d_value;
    return true;
  }
  if (type == "Rect2") {
    if (!JsBradgeTypedValueCodec::decode_rect2(value, slot.rect2_value)) {
      return false;
    }
    slot.ptr = &slot.rect2_value;
    return true;
  }
  if (type == "Rect2i") {
    if (!JsBradgeTypedValueCodec::decode_rect2i(value, slot.rect2i_value)) {
      return false;
    }
    slot.ptr = &slot.rect2i_value;
    return true;
  }
  if (type == "AABB") {
    if (!JsBradgeTypedValueCodec::decode_aabb(value, slot.aabb_value)) {
      return false;
    }
    slot.ptr = &slot.aabb_value;
    return true;
  }
  if (type == "Color") {
    if (!JsBradgeTypedValueCodec::decode_color(value, slot.color_value)) {
      return false;
    }
    slot.ptr = &slot.color_value;
    return true;
  }
  if (type == "Projection") {
    if (!JsBradgeTypedValueCodec::decode_projection(value, slot.projection_value)) {
      return false;
    }
    slot.ptr = &slot.projection_value;
    return true;
  }
  return false;
}

bool prepare_ptrcall_return_slot(const String &type, uint32_t return_class_id, PtrcallReturnSlot &slot) {
  if (type == "void" || type == "Nil") {
    slot.ptr = nullptr;
    return true;
  }
  if (is_ptrcall_object_type(type, return_class_id)) {
    slot.object_value = nullptr;
    slot.ptr = &slot.object_value;
    return true;
  }
  if (is_ptrcall_rid_type(type)) {
    slot.rid_value = RID();
    slot.ptr = &slot.rid_value;
    return true;
  }
  if (is_ptrcall_callable_type(type)) {
    slot.callable_value = Callable();
    slot.ptr = &slot.callable_value;
    return true;
  }
  if (type == "Variant") {
    slot.variant_value = Variant();
    slot.ptr = &slot.variant_value;
    return true;
  }
  if (type == "Array") {
    slot.array_value = Array();
    slot.ptr = &slot.array_value;
    return true;
  }
  if (type == "Dictionary") {
    slot.dictionary_value = Dictionary();
    slot.ptr = &slot.dictionary_value;
    return true;
  }
  if (type == "PackedByteArray") {
    slot.packed_byte_array_value = PackedByteArray();
    slot.ptr = &slot.packed_byte_array_value;
    return true;
  }
  if (type == "PackedInt32Array") {
    slot.packed_int32_array_value = PackedInt32Array();
    slot.ptr = &slot.packed_int32_array_value;
    return true;
  }
  if (type == "PackedInt64Array") {
    slot.packed_int64_array_value = PackedInt64Array();
    slot.ptr = &slot.packed_int64_array_value;
    return true;
  }
  if (type == "PackedFloat32Array") {
    slot.packed_float32_array_value = PackedFloat32Array();
    slot.ptr = &slot.packed_float32_array_value;
    return true;
  }
  if (type == "PackedFloat64Array") {
    slot.packed_float64_array_value = PackedFloat64Array();
    slot.ptr = &slot.packed_float64_array_value;
    return true;
  }
  if (type == "PackedStringArray") {
    slot.packed_string_array_value = PackedStringArray();
    slot.ptr = &slot.packed_string_array_value;
    return true;
  }
  if (type == "PackedVector2Array") {
    slot.packed_vector2_array_value = PackedVector2Array();
    slot.ptr = &slot.packed_vector2_array_value;
    return true;
  }
  if (type == "PackedVector3Array") {
    slot.packed_vector3_array_value = PackedVector3Array();
    slot.ptr = &slot.packed_vector3_array_value;
    return true;
  }
  if (type == "PackedVector4Array") {
    slot.packed_vector4_array_value = PackedVector4Array();
    slot.ptr = &slot.packed_vector4_array_value;
    return true;
  }
  if (type == "PackedColorArray") {
    slot.packed_color_array_value = PackedColorArray();
    slot.ptr = &slot.packed_color_array_value;
    return true;
  }
  if (type == "bool") {
    slot.bool_value = 0;
    slot.ptr = &slot.bool_value;
    return true;
  }
  if (type == "int") {
    slot.int_value = 0;
    slot.ptr = &slot.int_value;
    return true;
  }
  if (type == "float") {
    slot.float_value = 0.0;
    slot.ptr = &slot.float_value;
    return true;
  }
  if (type == "String") {
    slot.string_value = String();
    slot.ptr = &slot.string_value;
    return true;
  }
  if (type == "StringName") {
    slot.string_name_value = StringName();
    slot.ptr = &slot.string_name_value;
    return true;
  }
  if (type == "NodePath") {
    slot.node_path_value = NodePath();
    slot.ptr = &slot.node_path_value;
    return true;
  }
  if (type == "Vector2") {
    slot.vector2_value = Vector2();
    slot.ptr = &slot.vector2_value;
    return true;
  }
  if (type == "Vector2i") {
    slot.vector2i_value = Vector2i();
    slot.ptr = &slot.vector2i_value;
    return true;
  }
  if (type == "Vector3") {
    slot.vector3_value = Vector3();
    slot.ptr = &slot.vector3_value;
    return true;
  }
  if (type == "Vector3i") {
    slot.vector3i_value = Vector3i();
    slot.ptr = &slot.vector3i_value;
    return true;
  }
  if (type == "Vector4") {
    slot.vector4_value = Vector4();
    slot.ptr = &slot.vector4_value;
    return true;
  }
  if (type == "Vector4i") {
    slot.vector4i_value = Vector4i();
    slot.ptr = &slot.vector4i_value;
    return true;
  }
  if (type == "Quaternion") {
    slot.quaternion_value = Quaternion();
    slot.ptr = &slot.quaternion_value;
    return true;
  }
  if (type == "Plane") {
    slot.plane_value = Plane();
    slot.ptr = &slot.plane_value;
    return true;
  }
  if (type == "Basis") {
    slot.basis_value = Basis();
    slot.ptr = &slot.basis_value;
    return true;
  }
  if (type == "Transform2D") {
    slot.transform2d_value = Transform2D();
    slot.ptr = &slot.transform2d_value;
    return true;
  }
  if (type == "Transform3D") {
    slot.transform3d_value = Transform3D();
    slot.ptr = &slot.transform3d_value;
    return true;
  }
  if (type == "Rect2") {
    slot.rect2_value = Rect2();
    slot.ptr = &slot.rect2_value;
    return true;
  }
  if (type == "Rect2i") {
    slot.rect2i_value = Rect2i();
    slot.ptr = &slot.rect2i_value;
    return true;
  }
  if (type == "AABB") {
    slot.aabb_value = AABB();
    slot.ptr = &slot.aabb_value;
    return true;
  }
  if (type == "Color") {
    slot.color_value = Color();
    slot.ptr = &slot.color_value;
    return true;
  }
  if (type == "Projection") {
    slot.projection_value = Projection();
    slot.ptr = &slot.projection_value;
    return true;
  }
  return false;
}

bool encode_ptrcall_object_return(
    JsBradgeTypedHandleStore &handle_store,
    uint32_t fallback_class_id,
    const PtrcallReturnSlot &slot,
    JsBradgeTypedReturnValue &out_return) {
  Object *object = slot.object_value == nullptr
      ? nullptr
      : reinterpret_cast<Object *>(internal::get_object_instance_binding(slot.object_value));
  uint32_t class_id = object == nullptr ? fallback_class_id : jsbradge_typed_class_id_for_object(object);
  if (class_id == 0) {
    class_id = JSB_CLASS_OBJECT;
  }

  out_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  out_return.typed = JsBradgeTypedValueCodec::encode_object(
      class_id,
      object == nullptr ? 0 : handle_store.bind_object(object, class_id, false));
  return true;
}

bool encode_ptrcall_rid_return(const PtrcallReturnSlot &slot, JsBradgeTypedReturnValue &out_return) {
  out_return.kind = JsBradgeTypedReturnKind::RID;
  out_return.typed = JsBradgeTypedValueCodec::encode_rid(slot.rid_value);
  return true;
}

bool encode_ptrcall_callable_return(const PtrcallReturnSlot &slot, JsBradgeTypedReturnValue &out_return) {
  out_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
  out_return.variant_slow_path = Variant(slot.callable_value);
  return true;
}

bool encode_ptrcall_variant_container_return(const String &type, const PtrcallReturnSlot &slot, JsBradgeTypedReturnValue &out_return) {
  out_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
  if (type == "Variant") {
    out_return.variant_slow_path = slot.variant_value;
    return true;
  }
  if (type == "Array") {
    out_return.variant_slow_path = Variant(slot.array_value);
    return true;
  }
  if (type == "Dictionary") {
    out_return.variant_slow_path = Variant(slot.dictionary_value);
    return true;
  }
  return false;
}

bool encode_ptrcall_packed_array_return(const String &type, const PtrcallReturnSlot &slot, JsBradgeTypedReturnValue &out_return) {
  if (type == "PackedByteArray") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_byte_array(slot.packed_byte_array_value);
    return true;
  }
  if (type == "PackedInt32Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_INT32_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_int32_array(slot.packed_int32_array_value);
    return true;
  }
  if (type == "PackedInt64Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_INT64_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_int64_array(slot.packed_int64_array_value);
    return true;
  }
  if (type == "PackedFloat32Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_float32_array(slot.packed_float32_array_value);
    return true;
  }
  if (type == "PackedFloat64Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_float64_array(slot.packed_float64_array_value);
    return true;
  }
  if (type == "PackedStringArray") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_STRING_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_string_array(slot.packed_string_array_value);
    return true;
  }
  if (type == "PackedVector2Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_vector2_array(slot.packed_vector2_array_value);
    return true;
  }
  if (type == "PackedVector3Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_vector3_array(slot.packed_vector3_array_value);
    return true;
  }
  if (type == "PackedVector4Array") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_vector4_array(slot.packed_vector4_array_value);
    return true;
  }
  if (type == "PackedColorArray") {
    out_return.kind = JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY;
    out_return.typed = JsBradgeTypedValueCodec::encode_packed_color_array(slot.packed_color_array_value);
    return true;
  }
  return false;
}

bool encode_ptrcall_return(
    JsBradgeTypedHandleStore &handle_store,
    const String &type,
    uint32_t return_class_id,
    const PtrcallReturnSlot &slot,
    JsBradgeTypedReturnValue &out_return) {
  if (type == "void" || type == "Nil") {
    out_return = JsBradgeTypedReturnValue();
    return true;
  }
  if (is_ptrcall_object_type(type, return_class_id)) {
    return encode_ptrcall_object_return(handle_store, return_class_id, slot, out_return);
  }
  if (is_ptrcall_rid_type(type)) {
    return encode_ptrcall_rid_return(slot, out_return);
  }
  if (is_ptrcall_callable_type(type)) {
    return encode_ptrcall_callable_return(slot, out_return);
  }
  if (is_ptrcall_variant_container_type(type)) {
    return encode_ptrcall_variant_container_return(type, slot, out_return);
  }
  if (is_ptrcall_packed_array_type(type)) {
    return encode_ptrcall_packed_array_return(type, slot, out_return);
  }
  if (type == "bool") {
    out_return.kind = JsBradgeTypedReturnKind::BOOL;
    out_return.typed = JsBradgeTypedValueCodec::encode_bool(PtrToArg<bool>::convert(&slot.bool_value));
    return true;
  }
  if (type == "int") {
    out_return.kind = JsBradgeTypedReturnKind::INT;
    out_return.typed = JsBradgeTypedValueCodec::encode_int(slot.int_value);
    return true;
  }
  if (type == "float") {
    out_return.kind = JsBradgeTypedReturnKind::FLOAT;
    out_return.typed = JsBradgeTypedValueCodec::encode_float(slot.float_value);
    return true;
  }
  if (type == "String") {
    out_return.kind = JsBradgeTypedReturnKind::STRING;
    out_return.typed = JsBradgeTypedValueCodec::encode_string(slot.string_value);
    return true;
  }
  if (type == "StringName") {
    out_return.kind = JsBradgeTypedReturnKind::STRING;
    out_return.typed = JsBradgeTypedValueCodec::encode_string(String(slot.string_name_value));
    return true;
  }
  if (type == "NodePath") {
    out_return.kind = JsBradgeTypedReturnKind::STRING;
    out_return.typed = JsBradgeTypedValueCodec::encode_string(String(slot.node_path_value));
    return true;
  }
  if (type == "Vector2") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR2;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector2(slot.vector2_value);
    return true;
  }
  if (type == "Vector2i") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR2I;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector2i(slot.vector2i_value);
    return true;
  }
  if (type == "Vector3") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR3;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector3(slot.vector3_value);
    return true;
  }
  if (type == "Vector3i") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR3I;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector3i(slot.vector3i_value);
    return true;
  }
  if (type == "Vector4") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR4;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector4(slot.vector4_value);
    return true;
  }
  if (type == "Vector4i") {
    out_return.kind = JsBradgeTypedReturnKind::VECTOR4I;
    out_return.typed = JsBradgeTypedValueCodec::encode_vector4i(slot.vector4i_value);
    return true;
  }
  if (type == "Quaternion") {
    out_return.kind = JsBradgeTypedReturnKind::QUATERNION;
    out_return.typed = JsBradgeTypedValueCodec::encode_quaternion(slot.quaternion_value);
    return true;
  }
  if (type == "Plane") {
    out_return.kind = JsBradgeTypedReturnKind::PLANE;
    out_return.typed = JsBradgeTypedValueCodec::encode_plane(slot.plane_value);
    return true;
  }
  if (type == "Basis") {
    out_return.kind = JsBradgeTypedReturnKind::BASIS;
    out_return.typed = JsBradgeTypedValueCodec::encode_basis(slot.basis_value);
    return true;
  }
  if (type == "Transform2D") {
    out_return.kind = JsBradgeTypedReturnKind::TRANSFORM2D;
    out_return.typed = JsBradgeTypedValueCodec::encode_transform2d(slot.transform2d_value);
    return true;
  }
  if (type == "Transform3D") {
    out_return.kind = JsBradgeTypedReturnKind::TRANSFORM3D;
    out_return.typed = JsBradgeTypedValueCodec::encode_transform3d(slot.transform3d_value);
    return true;
  }
  if (type == "Rect2") {
    out_return.kind = JsBradgeTypedReturnKind::RECT2;
    out_return.typed = JsBradgeTypedValueCodec::encode_rect2(slot.rect2_value);
    return true;
  }
  if (type == "Rect2i") {
    out_return.kind = JsBradgeTypedReturnKind::RECT2I;
    out_return.typed = JsBradgeTypedValueCodec::encode_rect2i(slot.rect2i_value);
    return true;
  }
  if (type == "AABB") {
    out_return.kind = JsBradgeTypedReturnKind::AABB;
    out_return.typed = JsBradgeTypedValueCodec::encode_aabb(slot.aabb_value);
    return true;
  }
  if (type == "Color") {
    out_return.kind = JsBradgeTypedReturnKind::COLOR;
    out_return.typed = JsBradgeTypedValueCodec::encode_color(slot.color_value);
    return true;
  }
  if (type == "Projection") {
    out_return.kind = JsBradgeTypedReturnKind::PROJECTION;
    out_return.typed = JsBradgeTypedValueCodec::encode_projection(slot.projection_value);
    return true;
  }
  return false;
}

bool dispatch_signature_family_methodbind_ptrcall(
    const JsBradgeMethodBindPtrcallHotspot &hotspot,
    JsBradgeTypedHandleStore &handle_store,
    Object *target,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  if (!is_signature_family_key_supported(hotspot) || target == nullptr) {
    return false;
  }

  PtrcallMethodSignature signature;
  if (!parse_method_signature(stable_text(hotspot.signature_key), signature)) {
    return false;
  }

  const int expected_arg_count = signature.argument_count;
  if (arg_count != expected_arg_count || int(hotspot.argument_count) != expected_arg_count || (expected_arg_count > 0 && args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }

  PtrcallArgSlot arg_slots[kMaxMethodBindPtrcallArgs];
  GDExtensionConstTypePtr active_args[kMaxMethodBindPtrcallArgs] = {};
  for (int index = 0; index < expected_arg_count; index += 1) {
    if (!decode_ptrcall_arg(handle_store, args[index], signature.argument_types[index], hotspot.argument_class_ids[index], arg_slots[index])) {
      out_result = make_ptrcall_type_mismatch();
      return true;
    }
    active_args[index] = arg_slots[index].ptr;
  }

  PtrcallReturnSlot return_slot;
  if (!prepare_ptrcall_return_slot(signature.return_type, hotspot.return_class_id, return_slot)) {
    return false;
  }

  gdextension_interface::object_method_bind_ptrcall(
      hotspot.method_bind,
      target->_owner,
      expected_arg_count == 0 ? nullptr : active_args,
      return_slot.ptr);

  JsBradgeTypedReturnValue typed_return;
  if (!encode_ptrcall_return(handle_store, signature.return_type, hotspot.return_class_id, return_slot, typed_return)) {
    return false;
  }

  out_result = JsBradgeTypedCallResult();
  out_result.value = typed_return;
  return true;
}

bool is_vector3_property_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "property" &&
      stable_text(hotspot.return_kind) == "Vector3" &&
      has_text(hotspot.getter_name) &&
      has_text(hotspot.setter_name);
}

bool is_int_no_arg_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "Object" &&
      stable_text(hotspot.member_name) == "get_instance_id" &&
      stable_text(hotspot.return_kind) == "int" &&
      hotspot.argument_count == 0 &&
      has_text(hotspot.method_bind_name);
}

bool is_void_vector3_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "RigidBody3D" &&
      stable_text(hotspot.member_name) == "apply_central_impulse" &&
      stable_text(hotspot.return_kind) == "void" &&
      hotspot.argument_count == 1 &&
      has_text(hotspot.method_bind_name);
}

bool is_basic_method_signature_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (stable_text(hotspot.kind) != "method" || !has_text(hotspot.method_bind_name)) {
    return false;
  }

  return is_signature_family_key_supported(hotspot);
}

bool is_object_base_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.class_name) == "Object";
}

bool is_profile_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return is_int_no_arg_method_hotspot(hotspot) ||
      is_void_vector3_method_hotspot(hotspot) ||
      is_basic_method_signature_hotspot(hotspot);
}

bool is_property_getter_signature_family_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  const String property_type = stable_text(hotspot.return_kind);
  if (stable_text(hotspot.kind) != "property" || property_type.is_empty()) {
    return false;
  }
  return has_text(hotspot.getter_name) &&
      is_ptrcall_return_type(property_type, hotspot.return_class_id);
}

bool is_property_setter_signature_family_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  const String property_type = stable_text(hotspot.return_kind);
  if (stable_text(hotspot.kind) != "property" || property_type.is_empty()) {
    return false;
  }
  return has_text(hotspot.setter_name) &&
      is_ptrcall_argument_type(property_type, hotspot.return_class_id);
}

bool dispatch_property_getter_methodbind_ptrcall(
    const JsBradgeMethodBindPtrcallHotspot &hotspot,
    JsBradgeTypedHandleStore &handle_store,
    Object *target,
    JsBradgeTypedCallResult &out_result) {
  if (!is_property_getter_signature_family_hotspot(hotspot) || hotspot.getter_method_bind == nullptr) {
    return false;
  }

  JsBradgeTypedValue indexed_property_args[1];
  const bool indexed_property = hotspot.has_property_index;
  const String signature_key = indexed_property
      ? String("method:") + stable_text(hotspot.return_kind) + "(int)"
      : String("method:") + stable_text(hotspot.return_kind) + "()";
  const CharString signature_key_utf8 = signature_key.utf8();
  JsBradgeMethodBindPtrcallHotspot getter_hotspot = hotspot;
  getter_hotspot.kind = "method";
  getter_hotspot.signature_key = signature_key_utf8.get_data();
  getter_hotspot.method_bind = hotspot.getter_method_bind;
  getter_hotspot.method_bind_name = hotspot.getter_name;
  getter_hotspot.method_bind_hash = hotspot.getter_hash;
  getter_hotspot.argument_count = indexed_property ? 1 : 0;
  if (indexed_property) {
    indexed_property_args[0] = JsBradgeTypedValueCodec::encode_int(hotspot.property_index);
    getter_hotspot.argument_class_ids[0] = 0;
  }
  return dispatch_signature_family_methodbind_ptrcall(
      getter_hotspot,
      handle_store,
      target,
      indexed_property ? indexed_property_args : nullptr,
      indexed_property ? 1 : 0,
      out_result);
}

bool dispatch_property_setter_methodbind_ptrcall(
    const JsBradgeMethodBindPtrcallHotspot &hotspot,
    JsBradgeTypedHandleStore &handle_store,
    Object *target,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  if (!is_property_setter_signature_family_hotspot(hotspot) || hotspot.setter_method_bind == nullptr) {
    return false;
  }

  const String property_type = stable_text(hotspot.return_kind);
  JsBradgeTypedValue indexed_property_args[2];
  const bool indexed_property = hotspot.has_property_index;
  if (indexed_property && (arg_count != 1 || args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }
  const String signature_key = indexed_property
      ? String("method:void(int,") + property_type + ")"
      : String("method:void(") + property_type + ")";
  const CharString signature_key_utf8 = signature_key.utf8();
  JsBradgeMethodBindPtrcallHotspot setter_hotspot = hotspot;
  setter_hotspot.kind = "method";
  setter_hotspot.signature_key = signature_key_utf8.get_data();
  setter_hotspot.method_bind = hotspot.setter_method_bind;
  setter_hotspot.method_bind_name = hotspot.setter_name;
  setter_hotspot.method_bind_hash = hotspot.setter_hash;
  setter_hotspot.return_kind = "void";
  setter_hotspot.return_class_id = 0;
  setter_hotspot.argument_count = indexed_property ? 2 : 1;
  if (indexed_property) {
    indexed_property_args[0] = JsBradgeTypedValueCodec::encode_int(hotspot.property_index);
    indexed_property_args[1] = args[0];
    setter_hotspot.argument_class_ids[0] = 0;
    setter_hotspot.argument_class_ids[1] = hotspot.return_class_id;
  } else {
    setter_hotspot.argument_class_ids[0] = hotspot.return_class_id;
  }
  return dispatch_signature_family_methodbind_ptrcall(
      setter_hotspot,
      handle_store,
      target,
      indexed_property ? indexed_property_args : args,
      indexed_property ? 2 : arg_count,
      out_result);
}

bool is_methodbind_variant_call_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" && hotspot.variant_call && has_text(hotspot.method_bind_name);
}

bool is_dispatch_ready_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (!hotspot.methodbind_resolved) {
    return false;
  }
  if (is_methodbind_variant_call_hotspot(hotspot)) {
    return hotspot.method_bind != nullptr && is_methodbind_variant_call_interface_available();
  }
  if (!is_methodbind_dispatch_interface_available()) {
    return false;
  }
  if (is_property_getter_signature_family_hotspot(hotspot) || is_property_setter_signature_family_hotspot(hotspot)) {
    return hotspot.getter_method_bind != nullptr || hotspot.setter_method_bind != nullptr;
  }
  if (is_basic_method_signature_hotspot(hotspot)) {
    return hotspot.method_bind != nullptr;
  }
  return false;
}

bool methodbind_call_arg_to_variant(
    JsBradgeTypedHandleStore &handle_store,
    const JsBradgeTypedValue &value,
    Variant &out_variant) {
  if (value.kind == JsBradgeTypedValueKind::OBJECT) {
    if (value.object_handle == 0) {
      out_variant = Variant();
      return true;
    }
    JsBradgeTypedObjectHandle *handle = handle_store.resolve(value.object_handle, value.object_class_id);
    if (handle == nullptr || handle->native_ptr == nullptr) {
      return false;
    }
    out_variant = Variant(handle->native_ptr);
    return true;
  }

  out_variant = JsBradgeTypedValueCodec::to_variant(value);
  return true;
}

bool dispatch_methodbind_variant_call(
    const JsBradgeMethodBindPtrcallHotspot &hotspot,
    JsBradgeTypedHandleStore &handle_store,
    Object *target,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  if (!is_methodbind_variant_call_hotspot(hotspot) || target == nullptr || hotspot.method_bind == nullptr) {
    return false;
  }
  if (!is_methodbind_variant_call_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_call is unavailable.");
    return true;
  }
  if (arg_count < int(hotspot.argument_count) || (arg_count > 0 && args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }

  std::vector<Variant> variant_args;
  variant_args.reserve(arg_count);
  for (int index = 0; index < arg_count; index += 1) {
    Variant value;
    if (!methodbind_call_arg_to_variant(handle_store, args[index], value)) {
      out_result = make_ptrcall_type_mismatch();
      return true;
    }
    variant_args.push_back(value);
  }

  std::vector<GDExtensionConstVariantPtr> arg_ptrs;
  arg_ptrs.reserve(arg_count);
  for (int index = 0; index < arg_count; index += 1) {
    arg_ptrs.push_back(&variant_args[index]);
  }

  Variant ret;
  GDExtensionCallError call_error = {};
  gdextension_interface::object_method_bind_call(
      hotspot.method_bind,
      target->_owner,
      arg_count == 0 ? nullptr : arg_ptrs.data(),
      arg_count,
      &ret,
      &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    out_result = make_ptrcall_error(
        JsBradgeTypedError::JSB_TYPE_MISMATCH,
        String("Godot object_method_bind_call failed: ") + String::num_int64(int64_t(call_error.error)));
    return true;
  }

  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
  typed_return.variant_slow_path = ret;
  out_result = JsBradgeTypedCallResult();
  out_result.value = typed_return;
  return true;
}

} // namespace

void JsBradgeTypedBindingRegistry::register_constructor(uint32_t class_id, JsBradgeTypedConstructorThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  constructors.insert(class_id, thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  methods.insert(key(class_id, method_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_property_getter(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  property_getters.insert(key(class_id, property_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_property_setter(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  property_setters.insert(key(class_id, property_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_signal(
    uint32_t class_id,
    uint32_t signal_id,
    JsBradgeTypedSignalThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  signals.insert(key(class_id, signal_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_utility_function(uint32_t function_id, JsBradgeTypedUtilityThunk thunk) {
  if (function_id == 0 || thunk == nullptr) {
    return;
  }

  utility_functions.insert(function_id, thunk);
}

void JsBradgeTypedBindingRegistry::register_methodbind_ptrcall_hotspot(
    const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (hotspot.class_name == nullptr || hotspot.member_name == nullptr || hotspot.member_name[0] == '\0') {
    return;
  }

  const String hotspot_key = String(hotspot.class_name) + "." + String(hotspot.member_name);
  JsBradgeMethodBindPtrcallHotspot resolved_hotspot = hotspot;
  resolve_methodbind_ptrcall_hotspot(resolved_hotspot);
  methodbind_ptrcall_hotspots.insert(hotspot_key, resolved_hotspot);
  const String kind = stable_text(hotspot.kind);
  if (hotspot.member_id != 0) {
    if (kind == "property") {
      methodbind_property_hotspots_by_member_id.insert(hotspot.member_id, hotspot_key);
    } else {
      methodbind_method_hotspots_by_member_id.insert(hotspot.member_id, hotspot_key);
    }
  }
  ptrcall_candidates.insert(hotspot_key, true);
}

bool JsBradgeTypedBindingRegistry::resolve_methodbind_ptrcall_hotspot(
    JsBradgeMethodBindPtrcallHotspot &hotspot) const {
  hotspot.methodbind_resolved = false;
  hotspot.method_bind = nullptr;
  hotspot.getter_method_bind = nullptr;
  hotspot.setter_method_bind = nullptr;
  hotspot.resolution_error = nullptr;

  if (!has_text(hotspot.class_name) || !has_text(hotspot.member_name)) {
    hotspot.resolution_error = "missing_class_or_member";
    return false;
  }
  if (gdextension_interface::classdb_get_method_bind == nullptr) {
    hotspot.resolution_error = "classdb_get_method_bind_unavailable";
    return false;
  }

  const String kind = stable_text(hotspot.kind);
  if (kind == "property") {
    if (has_text(hotspot.getter_name) && hotspot.getter_hash != 0) {
      hotspot.getter_method_bind = resolve_godot_method_bind(
          hotspot.class_name,
          hotspot.getter_name,
          hotspot.getter_hash);
    }
    if (has_text(hotspot.setter_name) && hotspot.setter_hash != 0) {
      hotspot.setter_method_bind = resolve_godot_method_bind(
          hotspot.class_name,
          hotspot.setter_name,
          hotspot.setter_hash);
    }
    hotspot.methodbind_resolved = hotspot.getter_method_bind != nullptr || hotspot.setter_method_bind != nullptr;
    if (!hotspot.methodbind_resolved) {
      hotspot.resolution_error = "property_accessor_method_bind_not_found";
    }
    return hotspot.methodbind_resolved;
  }

  const char *method_name = has_text(hotspot.method_bind_name) ? hotspot.method_bind_name : hotspot.member_name;
  const uint32_t method_hash = hotspot.method_bind_hash != 0 ? hotspot.method_bind_hash : hotspot.member_id;
  hotspot.method_bind = resolve_godot_method_bind(hotspot.class_name, method_name, method_hash);
  hotspot.methodbind_resolved = hotspot.method_bind != nullptr;
  if (!hotspot.methodbind_resolved) {
    hotspot.resolution_error = "method_bind_not_found";
  }
  return hotspot.methodbind_resolved;
}

Dictionary JsBradgeTypedBindingRegistry::get_methodbind_ptrcall_report() const {
  Dictionary report;
  Array hotspots;
  Array unresolved_hotspots;
  int64_t resolved_count = 0;
  int64_t dispatch_ready_count = 0;

  for (const KeyValue<String, JsBradgeMethodBindPtrcallHotspot> &item : methodbind_ptrcall_hotspots) {
    const JsBradgeMethodBindPtrcallHotspot &hotspot = item.value;
    const bool dispatch_ready = is_dispatch_ready_hotspot(hotspot);
    Dictionary entry;
    entry["member"] = item.key;
    entry["className"] = stable_text(hotspot.class_name);
    entry["memberName"] = stable_text(hotspot.member_name);
    entry["kind"] = stable_text(hotspot.kind);
    entry["classId"] = int64_t(hotspot.class_id);
    entry["memberId"] = int64_t(hotspot.member_id);
    entry["argumentCount"] = int64_t(hotspot.argument_count);
    entry["returnKind"] = stable_text(hotspot.return_kind);
    entry["signatureKey"] = stable_text(hotspot.signature_key);
    entry["resolved"] = hotspot.methodbind_resolved;
    entry["methodBindAvailable"] = hotspot.method_bind != nullptr;
    entry["methodBindName"] = stable_text(hotspot.method_bind_name);
    entry["methodBindHash"] = int64_t(hotspot.method_bind_hash);
    entry["getterName"] = stable_text(hotspot.getter_name);
    entry["getterHash"] = int64_t(hotspot.getter_hash);
    entry["getterResolved"] = hotspot.getter_method_bind != nullptr;
    entry["setterName"] = stable_text(hotspot.setter_name);
    entry["setterHash"] = int64_t(hotspot.setter_hash);
    entry["setterResolved"] = hotspot.setter_method_bind != nullptr;
    entry["hasPropertyIndex"] = hotspot.has_property_index;
    entry["propertyIndex"] = int64_t(hotspot.property_index);
    entry["variantCall"] = hotspot.variant_call;
    entry["dispatchReady"] = dispatch_ready;
    entry["dispatchCount"] = int64_t(hotspot.dispatch_count);
    entry["error"] = stable_text(hotspot.resolution_error);
    hotspots.push_back(entry);
    if (hotspot.methodbind_resolved) {
      resolved_count += 1;
    } else {
      unresolved_hotspots.push_back(entry);
    }
    if (dispatch_ready) {
      dispatch_ready_count += 1;
    }
  }

  report["schemaVersion"] = "jsbradge-methodbind-ptrcall-v1";
  report["hotspotCount"] = int64_t(methodbind_ptrcall_hotspots.size());
  report["resolvedHotspotCount"] = resolved_count;
  report["unresolvedHotspotCount"] = int64_t(unresolved_hotspots.size());
  report["hotspots"] = hotspots;
  report["unresolvedHotspots"] = unresolved_hotspots;
  report["resolverEntrypoint"] = "classdb_get_method_bind";
  report["dispatchEntrypoint"] = "object_method_bind_ptrcall";
  report["dispatchInstalled"] = is_methodbind_dispatch_interface_available();
  report["dispatchCoverageHotspotCount"] = dispatch_ready_count;
  report["ptrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count + property_ptrcall_dispatch_count);
  report["methodPtrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count);
  report["propertyPtrcallDispatchCount"] = int64_t(property_ptrcall_dispatch_count);
  report["methodBindVariantCallDispatchCount"] = int64_t(method_bind_call_dispatch_count);
  report["ptrcallDispatchMissCount"] = int64_t(ptrcall_dispatch_miss_count);
  return report;
}

void JsBradgeTypedBindingRegistry::mark_ptrcall_candidate(const char *member) {
  if (member == nullptr || member[0] == '\0') {
    return;
  }

  ptrcall_candidates.insert(String(member), true);
}

void JsBradgeTypedBindingRegistry::set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data) {
  handle_store.set_signal_connector(connector, user_data);
}

uint64_t JsBradgeTypedBindingRegistry::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  return handle_store.bind_object(object, class_id, js_owned);
}

bool JsBradgeTypedBindingRegistry::release_object(uint64_t object_handle) {
  return handle_store.release(object_handle);
}

Object *JsBradgeTypedBindingRegistry::resolve_object_ptr(uint64_t object_handle, uint32_t expected_class_id) {
  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, expected_class_id);
  return handle == nullptr ? nullptr : handle->native_ptr;
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_constructor(uint32_t class_id) {
  JsBradgeTypedConstructorThunk *thunk = constructors.getptr(class_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count) {
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_method(class_id, method_id, object_handle, args, arg_count, ptrcall_result)) {
    return ptrcall_result;
  }

  JsBradgeTypedMethodThunk *thunk = methods.getptr(key(class_id, method_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_property_get(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle) {
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_get(class_id, property_id, object_handle, ptrcall_result)) {
    return ptrcall_result;
  }

  JsBradgeTypedMethodThunk *thunk = property_getters.getptr(key(class_id, property_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, nullptr, 0);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_property_set(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_set(class_id, property_id, object_handle, args, arg_count, ptrcall_result)) {
    return ptrcall_result;
  }

  JsBradgeTypedMethodThunk *thunk = property_setters.getptr(key(class_id, property_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_signal_connect(
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedSignalThunk *thunk = signals.getptr(key(class_id, signal_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, signal_id, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_utility_function(
    uint32_t function_id,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedUtilityThunk *thunk = utility_functions.getptr(function_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_builtin_method(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const JsBradgeTypedValue &base,
    const JsBradgeTypedValue *args,
    int arg_count) {
  if (builtin_class_id == 0 || method_id == 0) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
        "typed builtin call requires builtin class and method ids.");
  }
  if (arg_count < 0 || arg_count > JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_TYPE_MISMATCH,
        "Typed builtin argument count exceeds JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS.");
  }

  const JsBradgeGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
        "Generated builtin method binding was not found for builtinClassId/methodId.");
  }
  if (binding->argument_count != arg_count) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_TYPE_MISMATCH,
        "Builtin method argument count does not match the generated signature.");
  }

  const String builtin_class = String(binding->builtin_class);
  const String method_name = String(binding->method_name);
  const String return_type = String(binding->return_type == nullptr ? "void" : binding->return_type);
  const Variant::Type builtin_type = builtin_variant_type_for_class(builtin_class);
  if (builtin_type == Variant::NIL) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
        "Builtin class is not supported by the typed builtin method dispatcher.");
  }

  GDExtensionPtrBuiltInMethod method = resolve_builtin_method_ptr(
      builtin_type,
      builtin_class,
      method_name,
      binding->method_hash);
  if (method == nullptr) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
        "Godot did not return a builtin method pointer for the requested signature.");
  }

  BuiltinCallValueStorage base_storage;
  const Variant base_variant = JsBradgeTypedValueCodec::to_variant(base);
  if (!prepare_builtin_call_value(base_variant, builtin_class, base_storage) || base_storage.ptr == nullptr) {
    return make_ptrcall_error(
        JsBradgeTypedError::JSB_TYPE_MISMATCH,
        "Builtin method base value does not match builtinClass.");
  }

  std::array<BuiltinCallValueStorage, JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS> arg_storage;
  std::array<GDExtensionConstTypePtr, JSBRADGE_GENERATED_BUILTIN_METHOD_MAX_ARGS> arg_ptrs = {};
  for (int index = 0; index < arg_count; index += 1) {
    const String arg_type = String(binding->argument_types[index] == nullptr ? "Variant" : binding->argument_types[index]);
    const Variant decoded_arg = JsBradgeTypedValueCodec::to_variant(args[index]);
    if (!prepare_builtin_call_value(decoded_arg, arg_type, arg_storage[index]) || arg_storage[index].ptr == nullptr) {
      return make_ptrcall_error(
          JsBradgeTypedError::JSB_TYPE_MISMATCH,
          "Builtin method argument does not match the generated signature.");
    }
    arg_ptrs[index] = arg_storage[index].ptr;
  }

  BuiltinCallValueStorage return_storage;
  GDExtensionTypePtr return_ptr = nullptr;
  if (return_type != "void") {
    if (!prepare_builtin_return_value(return_type, return_storage) || return_storage.ptr == nullptr) {
      return make_ptrcall_error(
          JsBradgeTypedError::JSB_TYPE_MISMATCH,
          "Builtin method return type is not supported by the typed builtin dispatcher.");
    }
    return_ptr = return_storage.ptr;
  }

  method(base_storage.ptr, arg_ptrs.data(), return_ptr, arg_count);

  JsBradgeTypedCallResult result;
  if (return_type != "void") {
    result.value = typed_return_from_builtin_variant(return_type, return_storage.to_variant(return_type));
  }
  return result;
}

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  String *hotspot_key = methodbind_method_hotspots_by_member_id.getptr(method_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  const bool object_base_method = is_object_base_method_hotspot(*hotspot);
  if (!object_base_method && class_id != hotspot->class_id) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (hotspot->method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }

  const uint32_t expected_class_id = object_base_method ? 0 : hotspot->class_id;
  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, expected_class_id);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  if (is_methodbind_variant_call_hotspot(*hotspot)) {
    if (!dispatch_methodbind_variant_call(*hotspot, handle_store, handle->native_ptr, args, arg_count, out_result)) {
      ptrcall_dispatch_miss_count += 1;
      return false;
    }
    if (out_result.error == JsBradgeTypedError::OK) {
      hotspot->dispatch_count += 1;
      method_bind_call_dispatch_count += 1;
    }
    return true;
  }

  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  if (is_basic_method_signature_hotspot(*hotspot)) {
    if (!dispatch_signature_family_methodbind_ptrcall(*hotspot, handle_store, handle->native_ptr, args, arg_count, out_result)) {
      ptrcall_dispatch_miss_count += 1;
      return false;
    }
    if (out_result.error == JsBradgeTypedError::OK) {
      hotspot->dispatch_count += 1;
      method_ptrcall_dispatch_count += 1;
    }
    return true;
  }

  if (is_void_vector3_method_hotspot(*hotspot)) {
    if (arg_count != 1 || args == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }
    RigidBody3D *target = Object::cast_to<RigidBody3D>(handle->native_ptr);
    if (target == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    Vector3 value;
    if (!JsBradgeTypedValueCodec::decode_vector3(args[0], value)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    const GDExtensionConstTypePtr ptrcall_args[1] = { &value };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        target->_owner,
        ptrcall_args,
        nullptr);

    out_result = JsBradgeTypedCallResult();
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  ptrcall_dispatch_miss_count += 1;
  return false;
}

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    JsBradgeTypedCallResult &out_result) {
  (void)class_id;

  String *hotspot_key = methodbind_property_hotspots_by_member_id.getptr(property_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr || !is_property_getter_signature_family_hotspot(*hotspot) || hotspot->getter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, 0);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  if (!dispatch_property_getter_methodbind_ptrcall(*hotspot, handle_store, handle->native_ptr, out_result)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  hotspot->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
}

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_set(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  (void)class_id;

  String *hotspot_key = methodbind_property_hotspots_by_member_id.getptr(property_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr || !is_property_setter_signature_family_hotspot(*hotspot) || hotspot->setter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }
  if (arg_count != 1 || args == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
    return true;
  }

  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, 0);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  if (!dispatch_property_setter_methodbind_ptrcall(*hotspot, handle_store, handle->native_ptr, args, arg_count, out_result)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  hotspot->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
}

uint64_t JsBradgeTypedBindingRegistry::key(uint32_t class_id, uint32_t method_id) const {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::make_not_bound_error() const {
  JsBradgeTypedCallResult result;
  result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  result.message = JsBradgeTypedHandleStore::error_message(result.error);
  return result;
}

} // namespace godot
