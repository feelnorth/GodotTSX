#include "godottsx_typed_binding_registry.h"

#include "../generated/godot_builtin_method_bindings.h"
#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_typed_bindings.h"
#include "godottsx_typed_class_id.h"
#include "godottsx_typed_return.h"
#include "godottsx_native_method_kernel.h"
#include "godottsx_engine_typed_host_client.h"
#include "godottsx_public_gdextension.h"
#include "godottsx_fast_singleton_ptrcall.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/method_ptrcall.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/utility_functions.hpp>
#include <godot_cpp/variant/variant_internal.hpp>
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

GodotTSXEngineObjectV1 godottsx_validated_engine_object(
    const GodotTSXValidatedObject &object) {
  if (object.engine_object_ptr != nullptr) return object.engine_object_ptr;
  Object *native = object.native_ptr;
  if (native == nullptr && object.native_ptr_slot != nullptr) {
    native = *object.native_ptr_slot;
  }
  return native == nullptr
      ? nullptr
      : reinterpret_cast<GodotTSXEngineObjectV1>(native->_owner);
}

Object *godottsx_require_validated_native_ptr(
    const GodotTSXValidatedObject &object) {
  if (object.native_ptr != nullptr) return object.native_ptr;
  if (object.native_ptr_slot != nullptr && *object.native_ptr_slot != nullptr) {
    return *object.native_ptr_slot;
  }
  const GodotTSXEngineObjectV1 engine_object =
      godottsx_validated_engine_object(object);
  if (!object.resolved || engine_object == nullptr) return nullptr;
  Object *wrapper = internal::get_object_instance_binding(
      static_cast<GodotObject *>(engine_object));
  if (wrapper != nullptr && object.native_ptr_slot != nullptr) {
    *object.native_ptr_slot = wrapper;
  }
  return wrapper;
}

namespace {

constexpr int kMaxMethodBindPtrcallArgs = GODOTTSX_METHODBIND_PTRCALL_MAX_ARGS;

bool has_text(const char *value) {
  return value != nullptr && value[0] != '\0';
}

bool same_variant_cell_handle(
    const GodotTSXVariantCellHandle &left,
    const GodotTSXVariantCellHandle &right) {
  return left.runtime_id == right.runtime_id &&
      left.slot == right.slot &&
      left.generation == right.generation &&
      left.kind == right.kind;
}

bool same_mutation_alias_value(const Variant &left, const Variant &right) {
  if (left.get_type() == right.get_type() &&
      godottsx_is_packed_array_variant_type(left.get_type())) {
    return left == right;
  }
  return UtilityFunctions::is_same(left, right);
}

GodotTSXTypedCallResult mutation_cell_error(GodotTSXVariantCellError error) {
  GodotTSXTypedCallResult result;
  result.error = error == JSB_VARIANT_CELL_WRONG_KIND || error == JSB_VARIANT_CELL_WRONG_THREAD
      ? GodotTSXTypedError::JSB_TYPE_MISMATCH
      : GodotTSXTypedError::JSB_OBJECT_DISPOSED;
  result.message = GodotTSXTypedHandleStore::error_message(result.error);
  return result;
}

GodotTSXTypedCallResult packed_signature_error() {
  GodotTSXTypedCallResult result;
  result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  result.message = GodotTSXTypedHandleStore::error_message(result.error);
  return result;
}

bool variant_matches_cell_kind(const Variant &value, uint32_t kind) {
  if (kind == JSB_VARIANT_CELL_KIND_ARRAY) return value.get_type() == Variant::ARRAY;
  if (kind == JSB_VARIANT_CELL_KIND_DICTIONARY) return value.get_type() == Variant::DICTIONARY;
  if (kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY) return godottsx_is_packed_array_variant_type(value.get_type());
  return kind == JSB_VARIANT_CELL_KIND_VARIANT;
}

GDExtensionMethodBindPtr resolve_godot_method_bind(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash) {
  if (!has_text(class_name) || !has_text(method_name) || method_hash == 0 || gdextension_interface::classdb_get_method_bind == nullptr) {
    return nullptr;
  }
  const StringName class_name_value(class_name);
  const StringName method_name_value(method_name);
  if (!ClassDB::class_exists(class_name_value) || !ClassDB::class_has_method(class_name_value, method_name_value)) {
    return nullptr;
  }
  return gdextension_interface::classdb_get_method_bind(
      class_name_value._native_ptr(),
      method_name_value._native_ptr(),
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

bool prepare_generated_builtin_default(
    const GodotTSXGeneratedBuiltinDefaultArgument &argument,
    const String &type_name,
    BuiltinCallValueStorage &storage) {
  Variant value;
  switch (argument.kind) {
    case GodotTSXGeneratedBuiltinDefaultKind::NIL:
      value = Variant();
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::BOOL:
      value = argument.bool_value;
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::INT:
      value = argument.int_value;
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::FLOAT:
      value = argument.components[0];
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::STRING:
      value = String(argument.string_value == nullptr ? "" : argument.string_value);
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::VECTOR2:
      value = Vector2(argument.components[0], argument.components[1]);
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::VECTOR3:
      value = Vector3(
          argument.components[0],
          argument.components[1],
          argument.components[2]);
      break;
    case GodotTSXGeneratedBuiltinDefaultKind::COLOR:
      value = Color(
          argument.components[0],
          argument.components[1],
          argument.components[2],
          argument.components[3]);
      break;
    default:
      return false;
  }
  return prepare_builtin_call_value(value, type_name, storage);
}

const GodotTSXGeneratedBuiltinDefaultArgument *find_generated_builtin_default(
    const GodotTSXGeneratedBuiltinMethodBinding &binding,
    int argument_index) {
  for (int index = 0; index < binding.default_argument_count; index += 1) {
    const GodotTSXGeneratedBuiltinDefaultArgument &argument =
        binding.default_arguments[index];
    if (argument.argument_index == argument_index) return &argument;
  }
  return nullptr;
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

GodotTSXTypedReturnKind typed_return_kind_for_typed_value(const GodotTSXTypedValue &value) {
  switch (value.kind) {
    case GodotTSXTypedValueKind::BOOL:
      return GodotTSXTypedReturnKind::BOOL;
    case GodotTSXTypedValueKind::INT:
      return GodotTSXTypedReturnKind::INT;
    case GodotTSXTypedValueKind::FLOAT:
      return GodotTSXTypedReturnKind::FLOAT;
    case GodotTSXTypedValueKind::STRING:
      return GodotTSXTypedReturnKind::STRING;
    case GodotTSXTypedValueKind::VECTOR2:
      return GodotTSXTypedReturnKind::VECTOR2;
    case GodotTSXTypedValueKind::VECTOR2I:
      return GodotTSXTypedReturnKind::VECTOR2I;
    case GodotTSXTypedValueKind::VECTOR3:
      return GodotTSXTypedReturnKind::VECTOR3;
    case GodotTSXTypedValueKind::VECTOR3I:
      return GodotTSXTypedReturnKind::VECTOR3I;
    case GodotTSXTypedValueKind::VECTOR4:
      return GodotTSXTypedReturnKind::VECTOR4;
    case GodotTSXTypedValueKind::VECTOR4I:
      return GodotTSXTypedReturnKind::VECTOR4I;
    case GodotTSXTypedValueKind::QUATERNION:
      return GodotTSXTypedReturnKind::QUATERNION;
    case GodotTSXTypedValueKind::PLANE:
      return GodotTSXTypedReturnKind::PLANE;
    case GodotTSXTypedValueKind::BASIS:
      return GodotTSXTypedReturnKind::BASIS;
    case GodotTSXTypedValueKind::TRANSFORM2D:
      return GodotTSXTypedReturnKind::TRANSFORM2D;
    case GodotTSXTypedValueKind::TRANSFORM3D:
      return GodotTSXTypedReturnKind::TRANSFORM3D;
    case GodotTSXTypedValueKind::RECT2:
      return GodotTSXTypedReturnKind::RECT2;
    case GodotTSXTypedValueKind::RECT2I:
      return GodotTSXTypedReturnKind::RECT2I;
    case GodotTSXTypedValueKind::AABB:
      return GodotTSXTypedReturnKind::AABB;
    case GodotTSXTypedValueKind::COLOR:
      return GodotTSXTypedReturnKind::COLOR;
    case GodotTSXTypedValueKind::PROJECTION:
      return GodotTSXTypedReturnKind::PROJECTION;
    case GodotTSXTypedValueKind::RID:
      return GodotTSXTypedReturnKind::RID;
    case GodotTSXTypedValueKind::NIL:
      return GodotTSXTypedReturnKind::NIL;
    case GodotTSXTypedValueKind::OBJECT:
      return GodotTSXTypedReturnKind::OBJECT_HANDLE;
    case GodotTSXTypedValueKind::VARIANT:
    default:
      return GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
  }
}

GodotTSXTypedReturnValue typed_return_from_builtin_variant(const String &return_type, const Variant &value) {
  GodotTSXTypedReturnValue typed_return;
  if (return_type == "void") {
    return typed_return;
  }

  GodotTSXTypedValue typed_value;
  if (GodotTSXTypedValueCodec::from_variant(value, typed_value)) {
    typed_return.kind = typed_return_kind_for_typed_value(typed_value);
    if (typed_return.kind == GodotTSXTypedReturnKind::VARIANT_SLOW_PATH) {
      typed_return.variant_slow_path = value;
    } else {
      typed_return.typed = typed_value;
    }
    return typed_return;
  }

  if (value.get_type() == Variant::NIL) {
    return typed_return;
  }
  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
  typed_return.variant_slow_path = value;
  return typed_return;
}

bool is_methodbind_dispatch_interface_available() {
  return gdextension_interface::object_method_bind_ptrcall != nullptr;
}

bool is_methodbind_variant_call_interface_available() {
  return gdextension_interface::object_method_bind_call != nullptr;
}

GodotTSXTypedCallResult make_ptrcall_error(GodotTSXTypedError error, const String &message) {
  GodotTSXTypedCallResult result;
  result.error = error;
  result.message = message;
  return result;
}

GodotTSXTypedCallResult make_ptrcall_type_mismatch() {
  return make_ptrcall_error(
      GodotTSXTypedError::JSB_TYPE_MISMATCH,
      GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_TYPE_MISMATCH));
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

bool is_signature_family_key_supported(const GodotTSXMethodBindPtrcallBinding &binding) {
  const String signature_key = stable_text(binding.signature_key);
  PtrcallMethodSignature signature;
  if (!parse_method_signature(signature_key, signature) || !is_ptrcall_return_type(signature.return_type, binding.return_class_id)) {
    return false;
  }
  for (int index = 0; index < signature.argument_count; index += 1) {
    if (!is_ptrcall_argument_type(signature.argument_types[index], binding.argument_class_ids[index])) {
      return false;
    }
  }
  return true;
}

bool decode_ptrcall_object_arg(
    const GodotTSXTypedBindingRegistry &registry,
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    const String &expected_type,
    uint32_t expected_class_id,
    PtrcallArgSlot &slot) {
  if (value.kind != GodotTSXTypedValueKind::OBJECT) {
    return false;
  }

  if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS) {
    return false;
  }
  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];
  if (!argument.resolved ||
      (argument.native_ptr != nullptr && expected_class_id != 0 &&
       !registry.is_typed_object_compatible(
           argument.native_ptr,
           argument.class_id,
           expected_class_id))) {
    return false;
  }

  slot.object_value = argument.native_ptr == nullptr ? nullptr : argument.native_ptr->_owner;
  slot.ptr = &slot.object_value;
  return true;
}

bool decode_ptrcall_rid_arg(const GodotTSXTypedValue &value, PtrcallArgSlot &slot) {
  if (!GodotTSXTypedValueCodec::decode_rid(value, slot.rid_value)) {
    return false;
  }
  slot.ptr = &slot.rid_value;
  return true;
}

bool decode_ptrcall_callable_arg(const GodotTSXTypedValue &value, PtrcallArgSlot &slot) {
  if (value.kind != GodotTSXTypedValueKind::VARIANT || value.variant_value.get_type() != Variant::CALLABLE) {
    return false;
  }

  const Callable decoded = value.variant_value;
  slot.callable_value = decoded;
  slot.ptr = &slot.callable_value;
  return true;
}

bool decode_ptrcall_variant_container_arg(
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    const String &type,
    const GodotTSXNativeVariantView *native_view,
    PtrcallArgSlot &slot) {
  if (native_view != nullptr) {
    if (native_view->input == nullptr ||
        native_view->type != native_view->input->get_type()) {
      return false;
    }
    if (type == "Variant") {
      slot.ptr = native_view->input;
      return true;
    }
    if (type == "Array" && native_view->type == Variant::ARRAY) {
      slot.array_value = Array(*native_view->input);
      slot.ptr = &slot.array_value;
      return true;
    }
    if (type == "Dictionary" && native_view->type == Variant::DICTIONARY) {
      slot.dictionary_value = Dictionary(*native_view->input);
      slot.ptr = &slot.dictionary_value;
      return true;
    }
    return false;
  }
  if (type == "Variant") {
    if (value.kind == GodotTSXTypedValueKind::OBJECT) {
      if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||
          !validated.arguments[argument_index].resolved) {
        return false;
      }
      const GodotTSXValidatedObject &argument =
          validated.arguments[argument_index];
      Object *native = godottsx_require_validated_native_ptr(argument);
      if (native == nullptr &&
          godottsx_validated_engine_object(argument) != nullptr) {
        return false;
      }
      slot.variant_value = Variant(native);
    } else {
      slot.variant_value = GodotTSXTypedValueCodec::to_variant(value);
    }
    slot.ptr = &slot.variant_value;
    return true;
  }
  if (value.kind != GodotTSXTypedValueKind::VARIANT) {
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

bool decode_ptrcall_packed_array_arg(
    const GodotTSXTypedValue &value,
    const String &type,
    const GodotTSXNativeVariantView *native_view,
    PtrcallArgSlot &slot) {
  if (native_view != nullptr) {
    if (native_view->input == nullptr ||
        native_view->type != native_view->input->get_type() ||
        native_view->type != builtin_variant_type_for_class(type)) {
      return false;
    }
    if (type == "PackedByteArray") slot.packed_byte_array_value = PackedByteArray(*native_view->input);
    else if (type == "PackedInt32Array") slot.packed_int32_array_value = PackedInt32Array(*native_view->input);
    else if (type == "PackedInt64Array") slot.packed_int64_array_value = PackedInt64Array(*native_view->input);
    else if (type == "PackedFloat32Array") slot.packed_float32_array_value = PackedFloat32Array(*native_view->input);
    else if (type == "PackedFloat64Array") slot.packed_float64_array_value = PackedFloat64Array(*native_view->input);
    else if (type == "PackedStringArray") slot.packed_string_array_value = PackedStringArray(*native_view->input);
    else if (type == "PackedVector2Array") slot.packed_vector2_array_value = PackedVector2Array(*native_view->input);
    else if (type == "PackedVector3Array") slot.packed_vector3_array_value = PackedVector3Array(*native_view->input);
    else if (type == "PackedVector4Array") slot.packed_vector4_array_value = PackedVector4Array(*native_view->input);
    else if (type == "PackedColorArray") slot.packed_color_array_value = PackedColorArray(*native_view->input);
    else return false;

    if (type == "PackedByteArray") slot.ptr = &slot.packed_byte_array_value;
    else if (type == "PackedInt32Array") slot.ptr = &slot.packed_int32_array_value;
    else if (type == "PackedInt64Array") slot.ptr = &slot.packed_int64_array_value;
    else if (type == "PackedFloat32Array") slot.ptr = &slot.packed_float32_array_value;
    else if (type == "PackedFloat64Array") slot.ptr = &slot.packed_float64_array_value;
    else if (type == "PackedStringArray") slot.ptr = &slot.packed_string_array_value;
    else if (type == "PackedVector2Array") slot.ptr = &slot.packed_vector2_array_value;
    else if (type == "PackedVector3Array") slot.ptr = &slot.packed_vector3_array_value;
    else if (type == "PackedVector4Array") slot.ptr = &slot.packed_vector4_array_value;
    else slot.ptr = &slot.packed_color_array_value;
    return true;
  }
  if (type == "PackedByteArray") {
    if (!GodotTSXTypedValueCodec::decode_packed_byte_array(value, slot.packed_byte_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_byte_array_value;
    return true;
  }
  if (type == "PackedInt32Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_int32_array(value, slot.packed_int32_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_int32_array_value;
    return true;
  }
  if (type == "PackedInt64Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_int64_array(value, slot.packed_int64_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_int64_array_value;
    return true;
  }
  if (type == "PackedFloat32Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_float32_array(value, slot.packed_float32_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_float32_array_value;
    return true;
  }
  if (type == "PackedFloat64Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_float64_array(value, slot.packed_float64_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_float64_array_value;
    return true;
  }
  if (type == "PackedStringArray") {
    if (!GodotTSXTypedValueCodec::decode_packed_string_array(value, slot.packed_string_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_string_array_value;
    return true;
  }
  if (type == "PackedVector2Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_vector2_array(value, slot.packed_vector2_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector2_array_value;
    return true;
  }
  if (type == "PackedVector3Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_vector3_array(value, slot.packed_vector3_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector3_array_value;
    return true;
  }
  if (type == "PackedVector4Array") {
    if (!GodotTSXTypedValueCodec::decode_packed_vector4_array(value, slot.packed_vector4_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_vector4_array_value;
    return true;
  }
  if (type == "PackedColorArray") {
    if (!GodotTSXTypedValueCodec::decode_packed_color_array(value, slot.packed_color_array_value)) {
      return false;
    }
    slot.ptr = &slot.packed_color_array_value;
    return true;
  }
  return false;
}

bool decode_ptrcall_arg(
    const GodotTSXTypedBindingRegistry &registry,
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    const String &type,
    uint32_t argument_class_id,
    const GodotTSXNativeVariantView *native_view,
    PtrcallArgSlot &slot) {
  if (native_view != nullptr &&
      !is_ptrcall_variant_container_type(type) &&
      !is_ptrcall_packed_array_type(type)) {
    return false;
  }
  if (is_ptrcall_object_type(type, argument_class_id)) {
    return decode_ptrcall_object_arg(
        registry, validated, argument_index, value, type, argument_class_id, slot);
  }
  if (is_ptrcall_enum_type(type)) {
    if (!GodotTSXTypedValueCodec::decode_int(value, slot.int_value)) {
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
    return decode_ptrcall_variant_container_arg(
        validated, argument_index, value, type, native_view, slot);
  }
  if (is_ptrcall_packed_array_type(type)) {
    return decode_ptrcall_packed_array_arg(value, type, native_view, slot);
  }
  if (type == "bool") {
    bool decoded = false;
    if (!GodotTSXTypedValueCodec::decode_bool(value, decoded)) {
      return false;
    }
    PtrToArg<bool>::encode(decoded, &slot.bool_value);
    slot.ptr = &slot.bool_value;
    return true;
  }
  if (type == "int") {
    if (!GodotTSXTypedValueCodec::decode_int(value, slot.int_value)) {
      return false;
    }
    slot.ptr = &slot.int_value;
    return true;
  }
  if (type == "float") {
    if (!GodotTSXTypedValueCodec::decode_float(value, slot.float_value)) {
      return false;
    }
    slot.ptr = &slot.float_value;
    return true;
  }
  if (type == "String") {
    if (!GodotTSXTypedValueCodec::decode_string(value, slot.string_value)) {
      return false;
    }
    slot.ptr = &slot.string_value;
    return true;
  }
  if (type == "StringName") {
    String text;
    if (!GodotTSXTypedValueCodec::decode_string(value, text)) {
      return false;
    }
    slot.string_name_value = StringName(text);
    slot.ptr = &slot.string_name_value;
    return true;
  }
  if (type == "NodePath") {
    String text;
    if (!GodotTSXTypedValueCodec::decode_string(value, text)) {
      return false;
    }
    slot.node_path_value = NodePath(text);
    slot.ptr = &slot.node_path_value;
    return true;
  }
  if (type == "Vector2") {
    if (!GodotTSXTypedValueCodec::decode_vector2(value, slot.vector2_value)) {
      return false;
    }
    slot.ptr = &slot.vector2_value;
    return true;
  }
  if (type == "Vector2i") {
    if (!GodotTSXTypedValueCodec::decode_vector2i(value, slot.vector2i_value)) {
      return false;
    }
    slot.ptr = &slot.vector2i_value;
    return true;
  }
  if (type == "Vector3") {
    if (!GodotTSXTypedValueCodec::decode_vector3(value, slot.vector3_value)) {
      return false;
    }
    slot.ptr = &slot.vector3_value;
    return true;
  }
  if (type == "Vector3i") {
    if (!GodotTSXTypedValueCodec::decode_vector3i(value, slot.vector3i_value)) {
      return false;
    }
    slot.ptr = &slot.vector3i_value;
    return true;
  }
  if (type == "Vector4") {
    if (!GodotTSXTypedValueCodec::decode_vector4(value, slot.vector4_value)) {
      return false;
    }
    slot.ptr = &slot.vector4_value;
    return true;
  }
  if (type == "Vector4i") {
    if (!GodotTSXTypedValueCodec::decode_vector4i(value, slot.vector4i_value)) {
      return false;
    }
    slot.ptr = &slot.vector4i_value;
    return true;
  }
  if (type == "Quaternion") {
    if (!GodotTSXTypedValueCodec::decode_quaternion(value, slot.quaternion_value)) {
      return false;
    }
    slot.ptr = &slot.quaternion_value;
    return true;
  }
  if (type == "Plane") {
    if (!GodotTSXTypedValueCodec::decode_plane(value, slot.plane_value)) {
      return false;
    }
    slot.ptr = &slot.plane_value;
    return true;
  }
  if (type == "Basis") {
    if (!GodotTSXTypedValueCodec::decode_basis(value, slot.basis_value)) {
      return false;
    }
    slot.ptr = &slot.basis_value;
    return true;
  }
  if (type == "Transform2D") {
    if (!GodotTSXTypedValueCodec::decode_transform2d(value, slot.transform2d_value)) {
      return false;
    }
    slot.ptr = &slot.transform2d_value;
    return true;
  }
  if (type == "Transform3D") {
    if (!GodotTSXTypedValueCodec::decode_transform3d(value, slot.transform3d_value)) {
      return false;
    }
    slot.ptr = &slot.transform3d_value;
    return true;
  }
  if (type == "Rect2") {
    if (!GodotTSXTypedValueCodec::decode_rect2(value, slot.rect2_value)) {
      return false;
    }
    slot.ptr = &slot.rect2_value;
    return true;
  }
  if (type == "Rect2i") {
    if (!GodotTSXTypedValueCodec::decode_rect2i(value, slot.rect2i_value)) {
      return false;
    }
    slot.ptr = &slot.rect2i_value;
    return true;
  }
  if (type == "AABB") {
    if (!GodotTSXTypedValueCodec::decode_aabb(value, slot.aabb_value)) {
      return false;
    }
    slot.ptr = &slot.aabb_value;
    return true;
  }
  if (type == "Color") {
    if (!GodotTSXTypedValueCodec::decode_color(value, slot.color_value)) {
      return false;
    }
    slot.ptr = &slot.color_value;
    return true;
  }
  if (type == "Projection") {
    if (!GodotTSXTypedValueCodec::decode_projection(value, slot.projection_value)) {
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
    GodotTSXTypedHandleStore &handle_store,
    uint32_t fallback_class_id,
    const PtrcallReturnSlot &slot,
    GodotTSXTypedReturnValue &out_return) {
  Object *object = slot.object_value == nullptr
      ? nullptr
      : reinterpret_cast<Object *>(internal::get_object_instance_binding(slot.object_value));
  uint32_t class_id = object == nullptr ? fallback_class_id : godottsx_typed_class_id_for_object(object);
  if (class_id == 0) {
    class_id = JSB_CLASS_OBJECT;
  }

  (void)handle_store;
  out_return.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;
  out_return.typed = GodotTSXTypedValueCodec::encode_object_pointer(class_id, object);
  if (object != nullptr &&
      generated_godot_typed_class_compatibility(class_id, JSB_CLASS_REFCOUNTED) == 1) {
    out_return.object_lifetime_guard = Ref<RefCounted>(
        static_cast<RefCounted *>(object));
  }
  return true;
}

bool encode_ptrcall_rid_return(const PtrcallReturnSlot &slot, GodotTSXTypedReturnValue &out_return) {
  out_return.kind = GodotTSXTypedReturnKind::RID;
  out_return.typed = GodotTSXTypedValueCodec::encode_rid(slot.rid_value);
  return true;
}

bool encode_ptrcall_callable_return(const PtrcallReturnSlot &slot, GodotTSXTypedReturnValue &out_return) {
  out_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
  out_return.variant_slow_path = Variant(slot.callable_value);
  return true;
}

bool encode_ptrcall_variant_container_return(const String &type, const PtrcallReturnSlot &slot, GodotTSXTypedReturnValue &out_return) {
  out_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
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

bool encode_ptrcall_packed_array_return(const String &type, const PtrcallReturnSlot &slot, GodotTSXTypedReturnValue &out_return) {
  if (type == "PackedByteArray") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_BYTE_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_byte_array(slot.packed_byte_array_value);
    return true;
  }
  if (type == "PackedInt32Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_INT32_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_int32_array(slot.packed_int32_array_value);
    return true;
  }
  if (type == "PackedInt64Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_INT64_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_int64_array(slot.packed_int64_array_value);
    return true;
  }
  if (type == "PackedFloat32Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_FLOAT32_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_float32_array(slot.packed_float32_array_value);
    return true;
  }
  if (type == "PackedFloat64Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_FLOAT64_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_float64_array(slot.packed_float64_array_value);
    return true;
  }
  if (type == "PackedStringArray") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_STRING_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_string_array(slot.packed_string_array_value);
    return true;
  }
  if (type == "PackedVector2Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_VECTOR2_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_vector2_array(slot.packed_vector2_array_value);
    return true;
  }
  if (type == "PackedVector3Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_VECTOR3_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_vector3_array(slot.packed_vector3_array_value);
    return true;
  }
  if (type == "PackedVector4Array") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_VECTOR4_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_vector4_array(slot.packed_vector4_array_value);
    return true;
  }
  if (type == "PackedColorArray") {
    out_return.kind = GodotTSXTypedReturnKind::PACKED_COLOR_ARRAY;
    out_return.typed = GodotTSXTypedValueCodec::encode_packed_color_array(slot.packed_color_array_value);
    return true;
  }
  return false;
}

bool encode_ptrcall_return(
    GodotTSXTypedHandleStore &handle_store,
    const String &type,
    uint32_t return_class_id,
    const PtrcallReturnSlot &slot,
    GodotTSXTypedReturnValue &out_return) {
  if (type == "void" || type == "Nil") {
    out_return = GodotTSXTypedReturnValue();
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
    out_return.kind = GodotTSXTypedReturnKind::BOOL;
    out_return.typed = GodotTSXTypedValueCodec::encode_bool(PtrToArg<bool>::convert(&slot.bool_value));
    return true;
  }
  if (type == "int") {
    out_return.kind = GodotTSXTypedReturnKind::INT;
    out_return.typed = GodotTSXTypedValueCodec::encode_int(slot.int_value);
    return true;
  }
  if (type == "float") {
    out_return.kind = GodotTSXTypedReturnKind::FLOAT;
    out_return.typed = GodotTSXTypedValueCodec::encode_float(slot.float_value);
    return true;
  }
  if (type == "String") {
    out_return.kind = GodotTSXTypedReturnKind::STRING;
    out_return.typed = GodotTSXTypedValueCodec::encode_string(slot.string_value);
    return true;
  }
  if (type == "StringName") {
    out_return.kind = GodotTSXTypedReturnKind::STRING;
    out_return.typed = GodotTSXTypedValueCodec::encode_string(String(slot.string_name_value));
    return true;
  }
  if (type == "NodePath") {
    out_return.kind = GodotTSXTypedReturnKind::STRING;
    out_return.typed = GodotTSXTypedValueCodec::encode_string(String(slot.node_path_value));
    return true;
  }
  if (type == "Vector2") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR2;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector2(slot.vector2_value);
    return true;
  }
  if (type == "Vector2i") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR2I;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector2i(slot.vector2i_value);
    return true;
  }
  if (type == "Vector3") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR3;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector3(slot.vector3_value);
    return true;
  }
  if (type == "Vector3i") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR3I;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector3i(slot.vector3i_value);
    return true;
  }
  if (type == "Vector4") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR4;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector4(slot.vector4_value);
    return true;
  }
  if (type == "Vector4i") {
    out_return.kind = GodotTSXTypedReturnKind::VECTOR4I;
    out_return.typed = GodotTSXTypedValueCodec::encode_vector4i(slot.vector4i_value);
    return true;
  }
  if (type == "Quaternion") {
    out_return.kind = GodotTSXTypedReturnKind::QUATERNION;
    out_return.typed = GodotTSXTypedValueCodec::encode_quaternion(slot.quaternion_value);
    return true;
  }
  if (type == "Plane") {
    out_return.kind = GodotTSXTypedReturnKind::PLANE;
    out_return.typed = GodotTSXTypedValueCodec::encode_plane(slot.plane_value);
    return true;
  }
  if (type == "Basis") {
    out_return.kind = GodotTSXTypedReturnKind::BASIS;
    out_return.typed = GodotTSXTypedValueCodec::encode_basis(slot.basis_value);
    return true;
  }
  if (type == "Transform2D") {
    out_return.kind = GodotTSXTypedReturnKind::TRANSFORM2D;
    out_return.typed = GodotTSXTypedValueCodec::encode_transform2d(slot.transform2d_value);
    return true;
  }
  if (type == "Transform3D") {
    out_return.kind = GodotTSXTypedReturnKind::TRANSFORM3D;
    out_return.typed = GodotTSXTypedValueCodec::encode_transform3d(slot.transform3d_value);
    return true;
  }
  if (type == "Rect2") {
    out_return.kind = GodotTSXTypedReturnKind::RECT2;
    out_return.typed = GodotTSXTypedValueCodec::encode_rect2(slot.rect2_value);
    return true;
  }
  if (type == "Rect2i") {
    out_return.kind = GodotTSXTypedReturnKind::RECT2I;
    out_return.typed = GodotTSXTypedValueCodec::encode_rect2i(slot.rect2i_value);
    return true;
  }
  if (type == "AABB") {
    out_return.kind = GodotTSXTypedReturnKind::AABB;
    out_return.typed = GodotTSXTypedValueCodec::encode_aabb(slot.aabb_value);
    return true;
  }
  if (type == "Color") {
    out_return.kind = GodotTSXTypedReturnKind::COLOR;
    out_return.typed = GodotTSXTypedValueCodec::encode_color(slot.color_value);
    return true;
  }
  if (type == "Projection") {
    out_return.kind = GodotTSXTypedReturnKind::PROJECTION;
    out_return.typed = GodotTSXTypedValueCodec::encode_projection(slot.projection_value);
    return true;
  }
  return false;
}

bool dispatch_signature_family_methodbind_ptrcall(
    const GodotTSXMethodBindPtrcallBinding &binding,
    const GodotTSXTypedBindingRegistry &registry,
    GodotTSXTypedHandleStore &handle_store,
    const GodotTSXValidatedObjectCall &validated,
    Object *target,
    const GodotTSXTypedValue *args,
    int arg_count,
    const GodotTSXTypedCallFrame *call_frame,
    GodotTSXTypedCallResult &out_result) {
  if (!is_signature_family_key_supported(binding) || target == nullptr) {
    return false;
  }

  PtrcallMethodSignature signature;
  if (!parse_method_signature(stable_text(binding.signature_key), signature)) {
    return false;
  }

  const int expected_arg_count = signature.argument_count;
  if (arg_count != expected_arg_count || int(binding.argument_count) != expected_arg_count || (expected_arg_count > 0 && args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }

  PtrcallArgSlot arg_slots[kMaxMethodBindPtrcallArgs];
  GDExtensionConstTypePtr active_args[kMaxMethodBindPtrcallArgs] = {};
  for (int index = 0; index < expected_arg_count; index += 1) {
    const GodotTSXNativeVariantView *native_view = call_frame == nullptr
        ? nullptr
        : call_frame->native_variant_view(index);
    if (!decode_ptrcall_arg(
            registry,
            validated,
            index,
            args[index],
            signature.argument_types[index],
            binding.argument_class_ids[index],
            native_view,
            arg_slots[index])) {
      out_result = make_ptrcall_type_mismatch();
      return true;
    }
    active_args[index] = arg_slots[index].ptr;
  }

  PtrcallReturnSlot return_slot;
  if (!prepare_ptrcall_return_slot(signature.return_type, binding.return_class_id, return_slot)) {
    return false;
  }

  gdextension_interface::object_method_bind_ptrcall(
      binding.method_bind,
      target->_owner,
      expected_arg_count == 0 ? nullptr : active_args,
      return_slot.ptr);

  GodotTSXTypedReturnValue typed_return;
  if (!encode_ptrcall_return(handle_store, signature.return_type, binding.return_class_id, return_slot, typed_return)) {
    return false;
  }

  out_result = GodotTSXTypedCallResult();
  out_result.value = typed_return;
  return true;
}

bool is_basic_method_signature_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  if (stable_text(binding.kind) != "method" || !has_text(binding.method_bind_name)) {
    return false;
  }

  return is_signature_family_key_supported(binding);
}

bool is_object_base_method_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  return stable_text(binding.class_name) == "Object";
}

bool is_property_getter_signature_family_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  const String property_type = stable_text(binding.return_kind);
  if (stable_text(binding.kind) != "property" || property_type.is_empty()) {
    return false;
  }
  return has_text(binding.getter_name) &&
      is_ptrcall_return_type(property_type, binding.return_class_id);
}

bool is_property_setter_signature_family_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  const String property_type = stable_text(binding.return_kind);
  if (stable_text(binding.kind) != "property" || property_type.is_empty()) {
    return false;
  }
  return has_text(binding.setter_name) &&
      is_ptrcall_argument_type(property_type, binding.return_class_id);
}

bool dispatch_property_getter_methodbind_ptrcall(
    const GodotTSXMethodBindPtrcallBinding &binding,
    const GodotTSXTypedBindingRegistry &registry,
    GodotTSXTypedHandleStore &handle_store,
    const GodotTSXValidatedObjectCall &validated,
    Object *target,
    GodotTSXTypedCallResult &out_result) {
  if (!is_property_getter_signature_family_binding(binding) || binding.getter_method_bind == nullptr) {
    return false;
  }

  GodotTSXTypedValue indexed_property_args[1];
  const bool indexed_property = binding.has_property_index;
  const String signature_key = indexed_property
      ? String("method:") + stable_text(binding.return_kind) + "(int)"
      : String("method:") + stable_text(binding.return_kind) + "()";
  const CharString signature_key_utf8 = signature_key.utf8();
  GodotTSXMethodBindPtrcallBinding getter_binding = binding;
  getter_binding.kind = "method";
  getter_binding.signature_key = signature_key_utf8.get_data();
  getter_binding.method_bind = binding.getter_method_bind;
  getter_binding.method_bind_name = binding.getter_name;
  getter_binding.method_bind_hash = binding.getter_hash;
  getter_binding.argument_count = indexed_property ? 1 : 0;
  if (indexed_property) {
    indexed_property_args[0] = GodotTSXTypedValueCodec::encode_int(binding.property_index);
    getter_binding.argument_class_ids[0] = 0;
  }
  return dispatch_signature_family_methodbind_ptrcall(
      getter_binding,
      registry,
      handle_store,
      validated,
      target,
      indexed_property ? indexed_property_args : nullptr,
      indexed_property ? 1 : 0,
      nullptr,
      out_result);
}

bool dispatch_property_setter_methodbind_ptrcall(
    const GodotTSXMethodBindPtrcallBinding &binding,
    const GodotTSXTypedBindingRegistry &registry,
    GodotTSXTypedHandleStore &handle_store,
    const GodotTSXValidatedObjectCall &validated,
    Object *target,
    const GodotTSXTypedValue *args,
    int arg_count,
    GodotTSXTypedCallResult &out_result) {
  if (!is_property_setter_signature_family_binding(binding) || binding.setter_method_bind == nullptr) {
    return false;
  }

  const String property_type = stable_text(binding.return_kind);
  GodotTSXTypedValue indexed_property_args[2];
  const bool indexed_property = binding.has_property_index;
  if (indexed_property && (arg_count != 1 || args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }
  const String signature_key = indexed_property
      ? String("method:void(int,") + property_type + ")"
      : String("method:void(") + property_type + ")";
  const CharString signature_key_utf8 = signature_key.utf8();
  GodotTSXMethodBindPtrcallBinding setter_binding = binding;
  setter_binding.kind = "method";
  setter_binding.signature_key = signature_key_utf8.get_data();
  setter_binding.method_bind = binding.setter_method_bind;
  setter_binding.method_bind_name = binding.setter_name;
  setter_binding.method_bind_hash = binding.setter_hash;
  setter_binding.return_kind = "void";
  setter_binding.return_class_id = 0;
  setter_binding.argument_count = indexed_property ? 2 : 1;
  if (indexed_property) {
    indexed_property_args[0] = GodotTSXTypedValueCodec::encode_int(binding.property_index);
    indexed_property_args[1] = args[0];
    setter_binding.argument_class_ids[0] = 0;
    setter_binding.argument_class_ids[1] = binding.return_class_id;
  } else {
    setter_binding.argument_class_ids[0] = binding.return_class_id;
  }
  GodotTSXValidatedObjectCall indexed_validated = validated;
  if (indexed_property) {
    indexed_validated.arguments[1] = validated.arguments[0];
    indexed_validated.arguments[0] = GodotTSXValidatedObject();
  }
  return dispatch_signature_family_methodbind_ptrcall(
      setter_binding,
      registry,
      handle_store,
      indexed_validated,
      target,
      indexed_property ? indexed_property_args : args,
      indexed_property ? 2 : arg_count,
      nullptr,
      out_result);
}

bool is_methodbind_variant_call_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  return stable_text(binding.kind) == "method" && binding.variant_call && has_text(binding.method_bind_name);
}

bool is_dispatch_ready_binding(const GodotTSXMethodBindPtrcallBinding &binding) {
  if (!binding.methodbind_resolved) {
    return false;
  }
  if (is_methodbind_variant_call_binding(binding)) {
    return binding.method_bind != nullptr && is_methodbind_variant_call_interface_available();
  }
  if (!is_methodbind_dispatch_interface_available()) {
    return false;
  }
  if (is_property_getter_signature_family_binding(binding) || is_property_setter_signature_family_binding(binding)) {
    return binding.getter_method_bind != nullptr || binding.setter_method_bind != nullptr;
  }
  if (is_basic_method_signature_binding(binding)) {
    return binding.method_bind != nullptr;
  }
  return false;
}

bool methodbind_call_arg_to_variant(
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    Variant &out_variant) {
  if (value.kind == GodotTSXTypedValueKind::OBJECT) {
    if (argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS ||
        !validated.arguments[argument_index].resolved) {
      return false;
    }
    const GodotTSXValidatedObject &argument =
        validated.arguments[argument_index];
    Object *native = godottsx_require_validated_native_ptr(argument);
    if (native == nullptr &&
        godottsx_validated_engine_object(argument) != nullptr) {
      return false;
    }
    out_variant = Variant(native);
    return true;
  }

  out_variant = GodotTSXTypedValueCodec::to_variant(value);
  return true;
}

bool dispatch_methodbind_variant_call(
    const GodotTSXMethodBindPtrcallBinding &binding,
    const GodotTSXValidatedObjectCall &validated,
    Object *target,
    const GodotTSXTypedValue *args,
    int arg_count,
    const GodotTSXTypedCallFrame *call_frame,
    GodotTSXTypedCallResult &out_result) {
  if (!is_methodbind_variant_call_binding(binding) || target == nullptr || binding.method_bind == nullptr) {
    return false;
  }
  if (!is_methodbind_variant_call_interface_available()) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_call is unavailable.");
    return true;
  }
  if (arg_count < int(binding.argument_count) || (arg_count > 0 && args == nullptr)) {
    out_result = make_ptrcall_type_mismatch();
    return true;
  }

  std::vector<Variant> variant_args;
  variant_args.reserve(arg_count);
  for (int index = 0; index < arg_count; index += 1) {
    Variant value;
    const GodotTSXNativeVariantView *native_view = call_frame == nullptr
        ? nullptr
        : call_frame->native_variant_view(index);
    if (native_view != nullptr) {
      if (native_view->input == nullptr ||
          native_view->type != native_view->input->get_type()) {
        out_result = make_ptrcall_type_mismatch();
        return true;
      }
      value = *native_view->input;
    } else if (!methodbind_call_arg_to_variant(validated, index, args[index], value)) {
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
      binding.method_bind,
      target->_owner,
      arg_count == 0 ? nullptr : arg_ptrs.data(),
      arg_count,
      &ret,
      &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    out_result = make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        String("Godot object_method_bind_call failed: ") + String::num_int64(int64_t(call_error.error)));
    return true;
  }

  GodotTSXTypedReturnValue typed_return;
  typed_return.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
  typed_return.variant_slow_path = ret;
  out_result = GodotTSXTypedCallResult();
  out_result.value = typed_return;
  return true;
}

std::atomic<uint64_t> g_singleton_fast_cache_epoch{1};

struct FastSingletonMethodCacheSlot {
  const GodotTSXTypedBindingRegistry *registry = nullptr;
  uint64_t epoch = 0;
  uint32_t class_id = 0;
  uint32_t method_id = 0;
  uint64_t packed_sig = UINT64_MAX;
  GodotTSXTypedMethodThunk thunk = nullptr;
};

inline size_t fast_singleton_cache_index(uint32_t class_id, uint32_t method_id) noexcept {
  uint64_t h = (uint64_t(class_id) * UINT64_C(0x9e3779b97f4a7c15)) ^ uint64_t(method_id);
  return size_t((h ^ (h >> 17)) & 63u);
}

thread_local FastSingletonMethodCacheSlot g_tl_singleton_cache[64];

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
std::mutex g_fast_singleton_ptrcall_mutex;
HashMap<uint64_t, GodotTSXMethodBindPtrcallBinding> g_fast_singleton_ptrcall_bindings;
HashMap<uint64_t, GodotTSXMethodBindPtrcallBinding> g_fast_string_property_bindings;
HashMap<uint64_t, bool> g_static_typed_methods;

inline uint64_t fast_singleton_member_key(uint32_t class_id, uint32_t method_id) noexcept {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

inline size_t fast_singleton_ptrcall_cache_index(uint32_t class_id, uint32_t method_id) noexcept {
  uint64_t h = (uint64_t(class_id) * UINT64_C(0x9e3779b97f4a7c15)) ^ uint64_t(method_id);
  return size_t((h ^ (h >> 17)) & 127u);
}

thread_local GodotTSXFastSingletonPlan g_tl_fast_singleton_ptrcall_cache[128];
thread_local GodotTSXFastStringPropertyPlan g_tl_fast_string_property_cache[128];

GodotTSXFastSingletonSig classify_fast_singleton_signature(
    const PtrcallMethodSignature &sig,
    uint32_t class_id,
    uint32_t method_id,
    uint32_t return_class_id,
    const GodotTSXTypedBindingRegistry *registry,
    uint8_t &out_min_args,
    uint8_t &out_max_args) {
  out_min_args = uint8_t(sig.argument_count);
  out_max_args = uint8_t(sig.argument_count);
  const auto is_int_like = [](const String &t) -> bool {
    return t == "int" || is_ptrcall_enum_type(t) || t.begins_with("bitfield::");
  };
  const String &ret = sig.return_type;
  const bool is_ref_obj_return =
      return_class_id != 0 &&
      registry != nullptr &&
      is_ptrcall_object_type(ret, return_class_id) &&
      registry->is_typed_class_compatible(return_class_id, JSB_CLASS_REFCOUNTED);
  if (sig.argument_count == 0) {
    if (ret == "void" || ret == "Nil") return GodotTSXFastSingletonSig::VOID_0;
    if (ret == "bool") return GodotTSXFastSingletonSig::BOOL_0;
    if (is_int_like(ret)) return GodotTSXFastSingletonSig::INT_0;
    if (ret == "float") return GodotTSXFastSingletonSig::FLOAT_0;
    if (ret == "String") return GodotTSXFastSingletonSig::STRING_0;
    return GodotTSXFastSingletonSig::UNSUPPORTED;
  }
  if (sig.argument_count == 1) {
    const String &a0 = sig.argument_types[0];
    if (is_ref_obj_return && a0 == "String") {
      return GodotTSXFastSingletonSig::REF_OBJ_STR1;
    }
    if (ret == "bool") {
      if (is_int_like(a0)) return GodotTSXFastSingletonSig::BOOL_INT1;
      if (a0 == "String") return GodotTSXFastSingletonSig::BOOL_STRING1;
      if (a0 == "StringName") return GodotTSXFastSingletonSig::BOOL_STRINGNAME1;
      return GodotTSXFastSingletonSig::UNSUPPORTED;
    }
    if (ret == "void" || ret == "Nil") {
      if (a0 == "bool") return GodotTSXFastSingletonSig::VOID_BOOL1;
      if (is_int_like(a0)) return GodotTSXFastSingletonSig::VOID_INT1;
      if (a0 == "float") return GodotTSXFastSingletonSig::VOID_FLOAT1;
      return GodotTSXFastSingletonSig::UNSUPPORTED;
    }
    if (is_int_like(ret) && is_int_like(a0)) return GodotTSXFastSingletonSig::INT_INT1;
    if (ret == "float" && is_int_like(a0)) return GodotTSXFastSingletonSig::FLOAT_INT1;
    return GodotTSXFastSingletonSig::UNSUPPORTED;
  }
  if (sig.argument_count == 2) {
    const String &a0 = sig.argument_types[0];
    const String &a1 = sig.argument_types[1];
    if (ret == "bool" && is_int_like(a0) && is_int_like(a1)) {
      return GodotTSXFastSingletonSig::BOOL_INT2;
    }
    if (is_int_like(ret) && is_int_like(a0) && is_int_like(a1)) {
      return GodotTSXFastSingletonSig::INT_INT2;
    }
    if (ret == "float" && a0 == "StringName" && a1 == "StringName") {
      return GodotTSXFastSingletonSig::FLOAT_STRINGNAME2;
    }
  }
  return GodotTSXFastSingletonSig::UNSUPPORTED;
}
#endif

} // namespace

GodotTSXTypedBindingRegistry::GodotTSXTypedBindingRegistry()
    : handle_store(this), native_variant_arena(this) {
  g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
}

void GodotTSXTypedBindingRegistry::register_constructor(uint32_t class_id, GodotTSXTypedConstructorThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  constructors.insert(class_id, thunk);
}

void GodotTSXTypedBindingRegistry::register_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXTypedMethodThunk thunk,
    uint64_t packed_array_signature,
    uint32_t declaring_class_id,
    GodotTSXTypedDisposalMode disposal_mode,
    bool is_static,
    bool container_transaction) {
  if (thunk == nullptr) {
    return;
  }

  if (declaring_class_id == 0) declaring_class_id = class_id;
  if (!is_typed_class_compatible(class_id, declaring_class_id)) return;

  TypedMethodEntry entry;
  entry.thunk = thunk;
  entry.declaring_class_id = declaring_class_id;
  entry.disposal_mode = disposal_mode;
  entry.is_static = is_static;
  entry.container_transaction = container_transaction;
  methods.insert(key(class_id, method_id), entry);
  if (disposal_mode != GodotTSXTypedDisposalMode::NONE) {
    method_disposal_modes_by_id.insert(method_id, disposal_mode);
  }
  method_packed_array_signatures.insert(key(class_id, method_id), packed_array_signature);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (is_static) {
    std::lock_guard<std::mutex> lock(g_fast_singleton_ptrcall_mutex);
    g_static_typed_methods.insert(fast_singleton_member_key(class_id, method_id), true);
  }
#endif
  g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
}

void GodotTSXTypedBindingRegistry::register_native_method(
    uint32_t class_id,
    const GodotTSXNativeMethodSpec &spec) {
  if (spec.declaring_class_id == 0 || spec.method_id == 0 || spec.method_hash == 0 ||
      spec.signature == nullptr || spec.engine_descriptor == nullptr ||
      spec.class_name == nullptr || spec.method_name == nullptr ||
      spec.signature->argument_count > GODOTTSX_METHODBIND_PTRCALL_MAX_ARGS ||
      spec.required_argument_count > spec.signature->argument_count ||
      spec.default_count != spec.signature->argument_count - spec.required_argument_count ||
      !is_typed_class_compatible(class_id, spec.declaring_class_id)) return;
  const uint64_t plan_key = key(spec.declaring_class_id, spec.method_id);
  GodotTSXBoundNativeMethodPlan *plan = nullptr;
  GodotTSXBoundNativeMethodPlan *const *existing = native_method_plans.getptr(plan_key);
  if (existing != nullptr) {
    plan = *existing;
    if (plan == nullptr || plan->spec != &spec) return;
  } else {
    std::unique_ptr<GodotTSXBoundNativeMethodPlan> owned(new GodotTSXBoundNativeMethodPlan);
    owned->spec = &spec;
    plan = owned.get();
    native_method_plan_storage.push_back(std::move(owned));
    native_method_plans.insert(plan_key, plan);
  }
  // Runtime 构造早于 Host enable；此处仅注册 spec，callback 发布前才
  // 解析完整签名。解析失败不能静默恢复旧逐 API thunk。
  const uint64_t method_key = key(class_id, spec.method_id);
  const TypedMethodEntry *previous = methods.getptr(method_key);
  if (previous != nullptr && (!previous->native_slot || previous->native_plan != plan)) return;
  TypedMethodEntry entry;
  entry.native_plan = plan;
  entry.declaring_class_id = spec.declaring_class_id;
  entry.native_slot = true;
  methods.insert(method_key, entry);
  method_packed_array_signatures.insert(method_key, uint64_t(0));
  g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
}

const GodotTSXBoundNativeMethodPlan *GodotTSXTypedBindingRegistry::resolve_native_method_plan(
    uint32_t class_id,
    uint32_t method_id,
    uint32_t declaring_class_id) {
  TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  if (entry == nullptr || !entry->native_slot || entry->declaring_class_id != declaring_class_id ||
      entry->native_plan == nullptr || entry->native_plan->spec == nullptr) return nullptr;
  GodotTSXBoundNativeMethodPlan *plan = entry->native_plan;
  if (!plan->resolution_attempted) {
    if (godottsx_engine_typed_host() == nullptr) return nullptr;
    const GodotTSXNativeMethodSpec &spec = *plan->spec;
    plan->resolution_attempted = true;
#if GODOTTSX_NATIVE_CALL_SPEED
    if (spec.signature == nullptr || spec.signature->executor == nullptr ||
        spec.signature->executor->matches == nullptr || spec.signature->executor->prepare == nullptr ||
        !spec.signature->executor->matches(*spec.signature)) return nullptr;
#endif
    plan->engine_method = godottsx_resolve_engine_typed_method_descriptor(
        spec.class_name, spec.method_name, spec.method_hash, *spec.engine_descriptor);
  }
  return plan->engine_method == nullptr ? nullptr : plan;
}

void GodotTSXTypedBindingRegistry::register_typed_property_getter(
    uint32_t class_id,
    uint32_t property_id,
    GodotTSXTypedPropertyThunk thunk,
    uint32_t declaring_class_id) {
  if (thunk == nullptr) {
    return;
  }

  if (declaring_class_id == 0) declaring_class_id = class_id;
  if (!is_typed_class_compatible(class_id, declaring_class_id)) return;

  property_getters.insert(key(class_id, property_id), {thunk, declaring_class_id});
}

void GodotTSXTypedBindingRegistry::register_typed_property_setter(
    uint32_t class_id,
    uint32_t property_id,
    GodotTSXTypedPropertyThunk thunk,
    GodotTSXPackedArrayKind packed_array_kind,
    uint32_t declaring_class_id) {
  if (thunk == nullptr) {
    return;
  }

  if (declaring_class_id == 0) declaring_class_id = class_id;
  if (!is_typed_class_compatible(class_id, declaring_class_id)) return;

  property_setters.insert(key(class_id, property_id), {thunk, declaring_class_id});
  property_packed_array_kinds.insert(
      key(class_id, property_id),
      godottsx_normalize_packed_array_kind(static_cast<uint8_t>(packed_array_kind)));
}

void GodotTSXTypedBindingRegistry::register_typed_signal(
    uint32_t class_id,
    uint32_t signal_id,
    GodotTSXTypedSignalThunk thunk,
    uint32_t declaring_class_id) {
  if (thunk == nullptr) {
    return;
  }

  if (declaring_class_id == 0) declaring_class_id = class_id;
  if (!is_typed_class_compatible(class_id, declaring_class_id)) return;

  signals.insert(
      key(class_id, signal_id),
      {thunk, default_signal_frame_thunk, declaring_class_id});
}

void GodotTSXTypedBindingRegistry::register_typed_signal_frame_thunk(
    GodotTSXTypedSignalFrameThunk thunk) {
  if (thunk == nullptr) return;
  default_signal_frame_thunk = thunk;
  for (KeyValue<uint64_t, TypedSignalEntry> &entry : signals) {
    entry.value.frame_thunk = thunk;
  }
}

void GodotTSXTypedBindingRegistry::register_typed_class(
    uint32_t class_id,
    uint32_t parent_class_id,
    const char *class_name) {
  if (class_id == 0 || class_name == nullptr || class_name[0] == '\0') return;
  typed_class_parents.insert(class_id, parent_class_id);
  typed_class_names.insert(class_id, StringName(class_name));
}

bool GodotTSXTypedBindingRegistry::is_typed_class_compatible(
    uint32_t class_id,
    uint32_t declaring_class_id) const {
  if (class_id == 0 || declaring_class_id == 0) return false;
  const int generated_compatibility =
      generated_godot_typed_class_compatibility(
          class_id,
          declaring_class_id);
  if (generated_compatibility >= 0) {
    return generated_compatibility != 0;
  }
  uint32_t current = class_id;
  for (int depth = 0; current != 0 && depth < 4096; depth += 1) {
    if (current == declaring_class_id) return true;
    const uint32_t *parent = typed_class_parents.getptr(current);
    if (parent == nullptr || *parent == current) return false;
    current = *parent;
  }
  return false;
}

bool GodotTSXTypedBindingRegistry::is_typed_object_compatible(
    Object *object,
    uint32_t class_id,
    uint32_t declaring_class_id) const {
  if (object == nullptr ||
      !is_typed_class_compatible(class_id, declaring_class_id)) {
    return false;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  const StringName *class_name = typed_class_names.getptr(class_id);
  const StringName *declaring_class_name =
      typed_class_names.getptr(declaring_class_id);
  return class_name != nullptr && declaring_class_name != nullptr &&
      object->is_class(String(*class_name)) &&
      object->is_class(String(*declaring_class_name));
#else
  return true;
#endif
}

bool GodotTSXTypedBindingRegistry::is_typed_object_ref_counted(
    Object *object,
    uint32_t class_id) const {
  return is_typed_object_compatible(
      object,
      class_id,
      JSB_CLASS_REFCOUNTED);
}

bool GodotTSXTypedBindingRegistry::is_typed_object_class_consistent(
    Object *object,
    uint32_t class_id) const {
  if (object == nullptr || class_id == 0 || !typed_class_names.has(class_id)) return false;
  const uint32_t dynamic_class_id = godottsx_typed_class_id_for_object(object);
  return dynamic_class_id == class_id;
}

void GodotTSXTypedBindingRegistry::register_utility_function(
    uint32_t function_id,
    GodotTSXTypedUtilityThunk thunk,
    uint64_t packed_array_signature) {
  if (function_id == 0 || thunk == nullptr) {
    return;
  }

  utility_functions.insert(function_id, thunk);
  utility_packed_array_signatures.insert(function_id, packed_array_signature);
}

GodotTSXPackedArrayKind GodotTSXTypedBindingRegistry::typed_method_packed_array_kind(
    uint32_t class_id,
    uint32_t method_id,
    int argument_index) const {
  const uint64_t *signature = method_packed_array_signatures.getptr(key(class_id, method_id));
  return signature == nullptr
      ? GodotTSXPackedArrayKind::NONE
      : godottsx_packed_array_kind_at(*signature, argument_index);
}

uint64_t GodotTSXTypedBindingRegistry::typed_method_packed_array_signature(
    uint32_t class_id,
    uint32_t method_id) const {
  const uint64_t epoch = g_singleton_fast_cache_epoch.load(std::memory_order_acquire);
  const FastSingletonMethodCacheSlot &slot =
      g_tl_singleton_cache[fast_singleton_cache_index(class_id, method_id)];
  if (slot.registry == this && slot.epoch == epoch &&
      slot.class_id == class_id && slot.method_id == method_id &&
      slot.packed_sig != UINT64_MAX) {
    return slot.packed_sig;
  }
  const uint64_t *signature = method_packed_array_signatures.getptr(key(class_id, method_id));
  return signature == nullptr ? 0 : *signature;
}

GodotTSXTypedDisposalMode GodotTSXTypedBindingRegistry::typed_method_disposal_mode(
    uint32_t class_id,
    uint32_t method_id) const {
  const TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  return entry == nullptr
      ? GodotTSXTypedDisposalMode::NONE
      : entry->disposal_mode;
}

GodotTSXTypedDisposalMode GodotTSXTypedBindingRegistry::typed_method_disposal_mode(
    uint32_t method_id) const {
  const GodotTSXTypedDisposalMode *mode =
      method_disposal_modes_by_id.getptr(method_id);
  return mode == nullptr ? GodotTSXTypedDisposalMode::NONE : *mode;
}

GodotTSXTypedMethodThunk GodotTSXTypedBindingRegistry::resolve_typed_method_thunk(
    uint32_t class_id,
    uint32_t method_id,
    uint32_t declaring_class_id,
    GodotTSXTypedDisposalMode disposal_mode) const {
  const TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  if (entry == nullptr || entry->native_slot || entry->thunk == nullptr ||
      entry->declaring_class_id != declaring_class_id ||
      entry->disposal_mode != disposal_mode) {
    return nullptr;
  }
  return entry->thunk;
}

bool GodotTSXTypedBindingRegistry::resolve_typed_property_binding(
    uint32_t class_id,
    uint32_t property_id,
    GodotTSXTypedPropertyThunk &out_getter_thunk,
    GodotTSXTypedPropertyThunk &out_setter_thunk,
    uint32_t &out_declaring_class_id,
    GodotTSXPackedArrayKind &out_packed_array_kind) const {
  out_getter_thunk = nullptr;
  out_setter_thunk = nullptr;
  out_declaring_class_id = 0;
  out_packed_array_kind = GodotTSXPackedArrayKind::NONE;
  if (class_id == 0 || property_id == 0) return false;

  const uint64_t property_key = key(class_id, property_id);
  const TypedPropertyEntry *getter = property_getters.getptr(property_key);
  const TypedPropertyEntry *setter = property_setters.getptr(property_key);
  if (getter == nullptr || getter->thunk == nullptr ||
      getter->declaring_class_id == 0 ||
      !is_typed_class_compatible(class_id, getter->declaring_class_id)) {
    return false;
  }
  if (setter != nullptr &&
      (setter->thunk == nullptr ||
       setter->declaring_class_id != getter->declaring_class_id ||
       !is_typed_class_compatible(class_id, setter->declaring_class_id))) {
    return false;
  }

  GodotTSXPackedArrayKind packed_array_kind = GodotTSXPackedArrayKind::NONE;
  if (setter != nullptr) {
    const GodotTSXPackedArrayKind *registered_kind =
        property_packed_array_kinds.getptr(property_key);
    if (registered_kind == nullptr ||
        *registered_kind == GodotTSXPackedArrayKind::INVALID) {
      return false;
    }
    packed_array_kind = *registered_kind;
  }
  out_getter_thunk = getter->thunk;
  out_setter_thunk = setter == nullptr ? nullptr : setter->thunk;
  out_declaring_class_id = getter->declaring_class_id;
  out_packed_array_kind = packed_array_kind;
  return true;
}

GodotTSXPackedArrayKind GodotTSXTypedBindingRegistry::typed_property_packed_array_kind(
    uint32_t class_id,
    uint32_t property_id) const {
  const GodotTSXPackedArrayKind *kind = property_packed_array_kinds.getptr(key(class_id, property_id));
  return kind == nullptr
      ? GodotTSXPackedArrayKind::NONE
      : godottsx_normalize_packed_array_kind(static_cast<uint8_t>(*kind));
}

GodotTSXPackedArrayKind GodotTSXTypedBindingRegistry::utility_packed_array_kind(
    uint32_t function_id,
    int argument_index) const {
  const uint64_t *signature = utility_packed_array_signatures.getptr(function_id);
  return signature == nullptr
      ? GodotTSXPackedArrayKind::NONE
      : godottsx_packed_array_kind_at(*signature, argument_index);
}

uint64_t GodotTSXTypedBindingRegistry::utility_packed_array_signature(uint32_t function_id) const {
  const uint64_t *signature = utility_packed_array_signatures.getptr(function_id);
  return signature == nullptr ? 0 : *signature;
}

#ifdef DEBUG_ENABLED
bool GodotTSXTypedBindingRegistry::test_override_typed_method_packed_array_signature(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t packed_array_signature) {
  const uint64_t member_key = key(class_id, method_id);
  if (methods.getptr(member_key) == nullptr || method_packed_array_signatures.getptr(member_key) == nullptr) {
    return false;
  }
  method_packed_array_signatures[member_key] = packed_array_signature;
  g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
  return true;
}

bool GodotTSXTypedBindingRegistry::test_override_typed_property_packed_array_kind(
    uint32_t class_id,
    uint32_t property_id,
    uint8_t raw_kind) {
  const uint64_t member_key = key(class_id, property_id);
  if (property_setters.getptr(member_key) == nullptr || property_packed_array_kinds.getptr(member_key) == nullptr) {
    return false;
  }
  property_packed_array_kinds[member_key] = static_cast<GodotTSXPackedArrayKind>(raw_kind);
  g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
  return true;
}
#endif

void GodotTSXTypedBindingRegistry::register_methodbind_ptrcall_binding(
    const GodotTSXMethodBindPtrcallBinding &binding) {
  if (binding.class_name == nullptr || binding.member_name == nullptr || binding.member_name[0] == '\0') {
    return;
  }

  const String binding_key = String(binding.class_name) + "." + String(binding.member_name);
  GodotTSXMethodBindPtrcallBinding resolved_binding = binding;
  if (resolved_binding.declaring_class_id == 0) {
    resolved_binding.declaring_class_id = resolved_binding.class_id;
  }
  if (!is_typed_class_compatible(
          resolved_binding.class_id,
          resolved_binding.declaring_class_id)) {
    return;
  }
  resolve_methodbind_ptrcall_binding(resolved_binding);
  methodbind_ptrcall_bindings.insert(binding_key, resolved_binding);
  const String kind = stable_text(binding.kind);
  if (binding.member_id != 0) {
    if (kind == "property") {
      methodbind_property_bindings_by_member_id.insert(binding.member_id, binding_key);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
      if (resolved_binding.methodbind_resolved &&
          !resolved_binding.variant_call &&
          !resolved_binding.has_property_index &&
          resolved_binding.declaring_class_id != 0 &&
          resolved_binding.return_kind != nullptr &&
          (std::strcmp(resolved_binding.return_kind, "String") == 0 ||
           std::strcmp(resolved_binding.return_kind, "StringName") == 0)) {
        std::lock_guard<std::mutex> lock(g_fast_singleton_ptrcall_mutex);
        g_fast_string_property_bindings.insert(
            fast_singleton_member_key(resolved_binding.declaring_class_id, resolved_binding.member_id),
            resolved_binding);
        g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
      }
#endif
    } else {
      methodbind_method_bindings_by_member_id.insert(binding.member_id, binding_key);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
      if (resolved_binding.methodbind_resolved &&
          resolved_binding.method_bind != nullptr &&
          !resolved_binding.variant_call &&
          !resolved_binding.has_property_index &&
          resolved_binding.class_id != 0) {
        std::lock_guard<std::mutex> lock(g_fast_singleton_ptrcall_mutex);
        g_fast_singleton_ptrcall_bindings.insert(
            fast_singleton_member_key(resolved_binding.class_id, resolved_binding.member_id),
            resolved_binding);
        g_singleton_fast_cache_epoch.fetch_add(1, std::memory_order_release);
      }
#endif
    }
  }
}

bool GodotTSXTypedBindingRegistry::resolve_singleton_methodbind_ptrcall(
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXMethodBindPtrcallBinding &out_binding,
    GDExtensionObjectPtr &out_singleton_owner) const {
  out_binding = GodotTSXMethodBindPtrcallBinding();
  out_singleton_owner = nullptr;
  if (class_id == 0 || method_id == 0 ||
      gdextension_interface::global_get_singleton == nullptr ||
      gdextension_interface::object_method_bind_ptrcall == nullptr) {
    return false;
  }
#if !GODOTTSX_PUBLIC_GDEXTENSION || GODOTTSX_ENABLE_TEST_PROBES
  if (godottsx_engine_typed_host() != nullptr) {
    return false;
  }
#endif
  if (typed_method_packed_array_signature(class_id, method_id) != 0 ||
      typed_method_disposal_mode(class_id, method_id) != GodotTSXTypedDisposalMode::NONE) {
    return false;
  }
  const TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  if (entry == nullptr || entry->is_static) {
    return false;
  }
  const String *bkey = methodbind_method_bindings_by_member_id.getptr(method_id);
  if (bkey == nullptr) {
    return false;
  }
  const GodotTSXMethodBindPtrcallBinding *mb = methodbind_ptrcall_bindings.getptr(*bkey);
  if (mb == nullptr || mb->class_id != class_id ||
      !mb->methodbind_resolved || mb->method_bind == nullptr ||
      mb->variant_call || mb->has_property_index ||
      !has_text(mb->class_name) || !has_text(mb->member_name) ||
      !has_text(mb->signature_key)) {
    return false;
  }
  const uint32_t decl_id = mb->declaring_class_id == 0 ? mb->class_id : mb->declaring_class_id;
  if (!is_typed_class_compatible(class_id, decl_id)) {
    return false;
  }
  Engine *eng = Engine::get_singleton();
  const StringName singleton_sn(mb->class_name);
  if (eng == nullptr || !eng->has_singleton(singleton_sn)) {
    return false;
  }
  GDExtensionObjectPtr owner = gdextension_interface::global_get_singleton(singleton_sn._native_ptr());
  if (owner == nullptr) {
    return false;
  }
  out_binding = *mb;
  out_singleton_owner = owner;
  return true;
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
bool godottsx_resolve_fast_singleton_ptrcall_plan(
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXFastSingletonPlan &out_plan) {
  if (registry == nullptr || class_id == 0 || method_id == 0) {
    return false;
  }
#if !GODOTTSX_PUBLIC_GDEXTENSION || GODOTTSX_ENABLE_TEST_PROBES
  static const bool host_interposed = godottsx_engine_typed_host() != nullptr;
  if (host_interposed) {
    return false;
  }
#endif
  const uint64_t epoch = g_singleton_fast_cache_epoch.load(std::memory_order_acquire);
  GodotTSXFastSingletonPlan &slot =
      g_tl_fast_singleton_ptrcall_cache[fast_singleton_ptrcall_cache_index(class_id, method_id)];
  if (slot.registry == registry && slot.epoch == epoch &&
      slot.class_id == class_id && slot.method_id == method_id) {
    if (slot.sig == GodotTSXFastSingletonSig::UNSUPPORTED) {
      return false;
    }
    out_plan = slot;
    return true;
  }

  GodotTSXFastSingletonPlan resolved;
  resolved.registry = registry;
  resolved.epoch = epoch;
  resolved.class_id = class_id;
  resolved.method_id = method_id;
  resolved.sig = GodotTSXFastSingletonSig::UNSUPPORTED;

  if (registry->typed_method_packed_array_signature(class_id, method_id) != 0 ||
      registry->typed_method_disposal_mode(class_id, method_id) != GodotTSXTypedDisposalMode::NONE) {
    slot = resolved;
    return false;
  }

  GodotTSXMethodBindPtrcallBinding mb_binding;
  bool found = false;
  bool is_static = false;
  const uint64_t mkey = fast_singleton_member_key(class_id, method_id);
  {
    std::lock_guard<std::mutex> lock(g_fast_singleton_ptrcall_mutex);
    is_static = g_static_typed_methods.has(mkey);
    if (!is_static) {
      if (const GodotTSXMethodBindPtrcallBinding *ptr = g_fast_singleton_ptrcall_bindings.getptr(mkey)) {
        mb_binding = *ptr;
        found = true;
      }
    }
  }
  if (is_static || !found || mb_binding.method_bind == nullptr ||
      !has_text(mb_binding.class_name) || !has_text(mb_binding.signature_key)) {
    slot = resolved;
    return false;
  }

  const uint32_t decl_id = mb_binding.declaring_class_id == 0
      ? mb_binding.class_id
      : mb_binding.declaring_class_id;
  if (!registry->is_typed_class_compatible(class_id, decl_id) ||
      (registry->resolve_typed_method_thunk(
           class_id, method_id, decl_id, GodotTSXTypedDisposalMode::NONE) == nullptr &&
       registry->resolve_native_method_plan(class_id, method_id, decl_id) == nullptr)) {
    slot = resolved;
    return false;
  }

  PtrcallMethodSignature parsed_sig;
  uint8_t min_args = 0;
  uint8_t max_args = 0;
  if (!parse_method_signature(stable_text(mb_binding.signature_key), parsed_sig)) {
    slot = resolved;
    return false;
  }
  const GodotTSXFastSingletonSig fast_sig = classify_fast_singleton_signature(
      parsed_sig, class_id, method_id, mb_binding.return_class_id, registry, min_args, max_args);
  if (fast_sig == GodotTSXFastSingletonSig::UNSUPPORTED ||
      uint32_t(max_args) != mb_binding.argument_count ||
      min_args > max_args ||
      gdextension_interface::global_get_singleton == nullptr ||
      gdextension_interface::object_method_bind_ptrcall == nullptr) {
    slot = resolved;
    return false;
  }

  const StringName singleton_sn(mb_binding.class_name);
  GDExtensionObjectPtr singleton_owner =
      gdextension_interface::global_get_singleton(singleton_sn._native_ptr());
  if (singleton_owner == nullptr) {
    slot = resolved;
    return false;
  }

  resolved.sig = fast_sig;
  resolved.return_class_id = mb_binding.return_class_id;
  resolved.min_arg_count = min_args;
  resolved.max_arg_count = max_args;
  resolved.singleton_owner = singleton_owner;
  resolved.method_bind = mb_binding.method_bind;
  slot = resolved;
  out_plan = resolved;
  return true;
}

bool godottsx_resolve_fast_string_property_plan(
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint32_t property_id,
    uint32_t expected_declaring_class_id,
    GodotTSXFastStringPropertyPlan &out_plan) {
  if (registry == nullptr || class_id == 0 || property_id == 0 || expected_declaring_class_id == 0) {
    return false;
  }
#if !GODOTTSX_PUBLIC_GDEXTENSION || GODOTTSX_ENABLE_TEST_PROBES
  static const bool host_interposed = godottsx_engine_typed_host() != nullptr;
  if (host_interposed) {
    return false;
  }
#endif
  const uint64_t epoch = g_singleton_fast_cache_epoch.load(std::memory_order_acquire);
  GodotTSXFastStringPropertyPlan &slot =
      g_tl_fast_string_property_cache[fast_singleton_ptrcall_cache_index(class_id, property_id)];
  if (slot.registry == registry && slot.epoch == epoch &&
      slot.class_id == class_id && slot.property_id == property_id &&
      slot.declaring_class_id == expected_declaring_class_id) {
    if (!slot.valid) {
      return false;
    }
    out_plan = slot;
    return true;
  }

  GodotTSXFastStringPropertyPlan resolved;
  resolved.registry = registry;
  resolved.epoch = epoch;
  resolved.class_id = class_id;
  resolved.property_id = property_id;
  resolved.declaring_class_id = expected_declaring_class_id;
  resolved.valid = false;

  if (gdextension_interface::object_method_bind_ptrcall == nullptr ||
      !registry->is_typed_class_compatible(class_id, expected_declaring_class_id) ||
      registry->typed_property_packed_array_kind(class_id, property_id) != GodotTSXPackedArrayKind::NONE) {
    slot = resolved;
    return false;
  }

  GodotTSXMethodBindPtrcallBinding mb_binding;
  bool found = false;
  const uint64_t mkey = fast_singleton_member_key(expected_declaring_class_id, property_id);
  {
    std::lock_guard<std::mutex> lock(g_fast_singleton_ptrcall_mutex);
    if (const GodotTSXMethodBindPtrcallBinding *ptr = g_fast_string_property_bindings.getptr(mkey)) {
      mb_binding = *ptr;
      found = true;
    }
  }
  if (!found || mb_binding.return_kind == nullptr ||
      (mb_binding.getter_method_bind == nullptr && mb_binding.setter_method_bind == nullptr)) {
    slot = resolved;
    return false;
  }

  resolved.valid = true;
  resolved.is_string_name = (std::strcmp(mb_binding.return_kind, "StringName") == 0);
  resolved.getter_method_bind = mb_binding.getter_method_bind;
  resolved.setter_method_bind = mb_binding.setter_method_bind;
  slot = resolved;
  out_plan = resolved;
  return true;
}
#endif

bool GodotTSXTypedBindingRegistry::resolve_methodbind_ptrcall_binding(
    GodotTSXMethodBindPtrcallBinding &binding) const {
  binding.methodbind_resolved = false;
  binding.method_bind = nullptr;
  binding.getter_method_bind = nullptr;
  binding.setter_method_bind = nullptr;
  binding.resolution_error = nullptr;

  if (!has_text(binding.class_name) || !has_text(binding.member_name)) {
    binding.resolution_error = "missing_class_or_member";
    return false;
  }
  if (gdextension_interface::classdb_get_method_bind == nullptr) {
    binding.resolution_error = "classdb_get_method_bind_unavailable";
    return false;
  }

  const String kind = stable_text(binding.kind);
  if (kind == "property") {
    if (has_text(binding.getter_name) && binding.getter_hash != 0) {
      binding.getter_method_bind = resolve_godot_method_bind(
          binding.class_name,
          binding.getter_name,
          binding.getter_hash);
    }
    if (has_text(binding.setter_name) && binding.setter_hash != 0) {
      binding.setter_method_bind = resolve_godot_method_bind(
          binding.class_name,
          binding.setter_name,
          binding.setter_hash);
    }
    binding.methodbind_resolved = binding.getter_method_bind != nullptr || binding.setter_method_bind != nullptr;
    if (!binding.methodbind_resolved) {
      binding.resolution_error = "property_accessor_method_bind_not_found";
    }
    return binding.methodbind_resolved;
  }

  const char *method_name = has_text(binding.method_bind_name) ? binding.method_bind_name : binding.member_name;
  const uint32_t method_hash = binding.method_bind_hash != 0 ? binding.method_bind_hash : binding.member_id;
  binding.method_bind = resolve_godot_method_bind(binding.class_name, method_name, method_hash);
  binding.methodbind_resolved = binding.method_bind != nullptr;
  if (!binding.methodbind_resolved) {
    binding.resolution_error = "method_bind_not_found";
  }
  return binding.methodbind_resolved;
}

Dictionary GodotTSXTypedBindingRegistry::get_methodbind_ptrcall_report() const {
  Dictionary report;
  Array bindings;
  Array unresolved_bindings;
  int64_t resolved_count = 0;
  int64_t dispatch_ready_count = 0;

  for (const KeyValue<String, GodotTSXMethodBindPtrcallBinding> &item : methodbind_ptrcall_bindings) {
    const GodotTSXMethodBindPtrcallBinding &binding = item.value;
    const bool dispatch_ready = is_dispatch_ready_binding(binding);
    Dictionary entry;
    entry["member"] = item.key;
    entry["className"] = stable_text(binding.class_name);
    entry["memberName"] = stable_text(binding.member_name);
    entry["kind"] = stable_text(binding.kind);
    entry["classId"] = int64_t(binding.class_id);
    entry["memberId"] = int64_t(binding.member_id);
    entry["argumentCount"] = int64_t(binding.argument_count);
    entry["returnKind"] = stable_text(binding.return_kind);
    entry["signatureKey"] = stable_text(binding.signature_key);
    entry["resolved"] = binding.methodbind_resolved;
    entry["methodBindAvailable"] = binding.method_bind != nullptr;
    entry["methodBindName"] = stable_text(binding.method_bind_name);
    entry["methodBindHash"] = int64_t(binding.method_bind_hash);
    entry["getterName"] = stable_text(binding.getter_name);
    entry["getterHash"] = int64_t(binding.getter_hash);
    entry["getterResolved"] = binding.getter_method_bind != nullptr;
    entry["setterName"] = stable_text(binding.setter_name);
    entry["setterHash"] = int64_t(binding.setter_hash);
    entry["setterResolved"] = binding.setter_method_bind != nullptr;
    entry["hasPropertyIndex"] = binding.has_property_index;
    entry["propertyIndex"] = int64_t(binding.property_index);
    entry["variantCall"] = binding.variant_call;
    entry["dispatchReady"] = dispatch_ready;
    entry["dispatchCount"] = int64_t(binding.dispatch_count);
    entry["error"] = stable_text(binding.resolution_error);
    bindings.push_back(entry);
    if (binding.methodbind_resolved) {
      resolved_count += 1;
    } else {
      unresolved_bindings.push_back(entry);
    }
    if (dispatch_ready) {
      dispatch_ready_count += 1;
    }
  }

  report["schemaVersion"] = "godottsx-methodbind-ptrcall-bindings-v2";
  report["bindingCount"] = int64_t(methodbind_ptrcall_bindings.size());
  report["resolvedBindingCount"] = resolved_count;
  report["unresolvedBindingCount"] = int64_t(unresolved_bindings.size());
  report["bindings"] = bindings;
  report["unresolvedBindings"] = unresolved_bindings;
  report["resolverEntrypoint"] = "classdb_get_method_bind";
  report["dispatchEntrypoint"] = "object_method_bind_ptrcall";
  report["dispatchInstalled"] = is_methodbind_dispatch_interface_available();
  report["dispatchCoverageBindingCount"] = dispatch_ready_count;
  report["ptrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count + property_ptrcall_dispatch_count);
  report["methodPtrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count);
  report["propertyPtrcallDispatchCount"] = int64_t(property_ptrcall_dispatch_count);
  report["methodBindVariantCallDispatchCount"] = int64_t(method_bind_call_dispatch_count);
  report["generatedMethodDispatchCount"] = int64_t(generated_method_dispatch_count);
#if GODOTTSX_ENABLE_TEST_PROBES
  report["bindingPlanBuildCount"] = int64_t(v8_method_plan_build_count);
  report["bindingPlanDispatchCount"] = int64_t(v8_method_plan_dispatch_count);
  report["legacyCachedAdapterCallCount"] = int64_t(legacy_cached_adapter_call_count);
  report["nativeSlotPlanCount"] = int64_t(native_method_plan_storage.size());
  uint64_t native_resolved_plans = 0;
  uint64_t native_rejected_plans = 0;
  for (const std::unique_ptr<GodotTSXBoundNativeMethodPlan> &plan : native_method_plan_storage) {
    if (plan->engine_method != nullptr) native_resolved_plans += 1;
    else if (plan->resolution_attempted) native_rejected_plans += 1;
  }
  report["nativeSlotResolvedPlanCount"] = int64_t(native_resolved_plans);
  report["nativeSlotRejectedPlanCount"] = int64_t(native_rejected_plans);
  report["nativeSlotValueBytes"] = int64_t(sizeof(GodotTSXNativeValue));
  report["nativeSlotReturnBytes"] = int64_t(sizeof(GodotTSXNativeCallResult));
  report["nativeSlotMethodSpecBytes"] = int64_t(sizeof(GodotTSXNativeMethodSpec));
  report["nativeSlotBoundPlanLogicalBytes"] = int64_t(native_method_plan_storage.size() * sizeof(GodotTSXBoundNativeMethodPlan));
  report["nativeSlotDispatchCount"] = int64_t(native_slot_dispatch_count);
  report["v8NativeFullCallbackCount"] = int64_t(v8_native_full_callback_count);
  report["v8DirectZeroArgScalarDispatchCount"] = int64_t(v8_direct_zero_arg_scalar_dispatch_count);
  report["v8DirectSingleScalarArgVoidDispatchCount"] = int64_t(v8_direct_single_scalar_arg_void_dispatch_count);
  report["v8DirectRequiredObjectDispatchCount"] = int64_t(v8_direct_required_object_dispatch_count);
  report["v8DirectConstructorDispatchCount"] = int64_t(v8_direct_constructor_dispatch_count);
  report["v8NativeCompatibilityDecodeCount"] = int64_t(v8_native_compatibility_decode_count);
  report["v8NativeHostPtrcallCount"] = int64_t(v8_native_host_ptrcall_count);
  report["v8StringInputDirectCount"] = int64_t(v8_string_input_direct_count);
  report["v8StringInputLegacyCount"] = int64_t(v8_string_input_legacy_count);
  report["nativeCallProfile"] = GODOTTSX_NATIVE_CALL_SPEED ? "speed" : "compact";
  report["nativeSlotSpeedDispatchCount"] = int64_t(native_slot_speed_dispatch_count);
  report["nativeSlotArgumentStorageCount"] = int64_t(native_slot_argument_storage_count);
  report["nativeSlotNumericFrameDispatchCount"] = int64_t(native_slot_frame_dispatch_count);
  Dictionary native_signature_dispatches;
  for (const KeyValue<uint32_t, uint64_t> &entry : native_slot_signature_dispatch_counts) {
    native_signature_dispatches[String::num_uint64(entry.key)] = int64_t(entry.value);
  }
  report["nativeSlotSignatureDispatchCounts"] = native_signature_dispatches;
#endif
  report["generatedPropertyDispatchCount"] = int64_t(generated_property_dispatch_count);
  report["ptrcallDispatchMissCount"] = int64_t(ptrcall_dispatch_miss_count);
  report["activeHandleCount"] = int64_t(handle_store.active_handle_count());
  report["totalHandleLeaseCount"] = int64_t(handle_store.total_lease_count());
  report["handleAllocationExhausted"] = handle_store.allocation_exhausted();
  return report;
}

void GodotTSXTypedBindingRegistry::note_generated_property_dispatch() {
  generated_property_dispatch_count += 1;
}

void GodotTSXTypedBindingRegistry::note_generated_method_dispatch() {
  generated_method_dispatch_count += 1;
}

GodotTSXTypedHandleStore &GodotTSXTypedBindingRegistry::method_plan_handle_store() {
  return handle_store;
}

#if !defined(GODOTTSX_WITH_V8) || !GODOTTSX_NATIVE_CALL_SPEED || GODOTTSX_ENABLE_TEST_PROBES
void GodotTSXTypedBindingRegistry::note_v8_method_plan_build() {
#if GODOTTSX_ENABLE_TEST_PROBES
  v8_method_plan_build_count += 1;
#endif
}

void GodotTSXTypedBindingRegistry::note_v8_method_plan_dispatch() {
#if GODOTTSX_ENABLE_TEST_PROBES
  v8_method_plan_dispatch_count += 1;
#endif
}
#endif

void GodotTSXTypedBindingRegistry::note_native_slot_dispatch(
    uint32_t signature_id,
    bool numeric_frame_entry,
    uint32_t argument_slot_count) {
#if GODOTTSX_ENABLE_TEST_PROBES
  native_slot_dispatch_count += 1;
#if GODOTTSX_NATIVE_CALL_SPEED
  native_slot_speed_dispatch_count += 1;
#endif
  native_slot_argument_storage_count += argument_slot_count;
  if (numeric_frame_entry) native_slot_frame_dispatch_count += 1;
  uint64_t *count = native_slot_signature_dispatch_counts.getptr(signature_id);
  if (count == nullptr) native_slot_signature_dispatch_counts.insert(signature_id, uint64_t(1));
  else *count += 1;
#else
  (void)signature_id;
  (void)numeric_frame_entry;
  (void)argument_slot_count;
#endif
}

GodotTSXNativeVariantArena &GodotTSXTypedBindingRegistry::native_variants() {
  return native_variant_arena;
}

const GodotTSXNativeVariantArena &GodotTSXTypedBindingRegistry::native_variants() const {
  return native_variant_arena;
}

GodotTSXNativeVariantError GodotTSXTypedBindingRegistry::start_native_variant_session() {
  return native_variant_arena.start_session();
}

GodotTSXNativeVariantError GodotTSXTypedBindingRegistry::native_variant_safepoint() {
  return native_variant_arena.drain_gc_queue_at_safepoint();
}

GodotTSXNativeVariantError GodotTSXTypedBindingRegistry::teardown_native_variants() {
  return native_variant_arena.teardown();
}

void GodotTSXTypedBindingRegistry::set_signal_connector(GodotTSXTypedSignalConnector connector, void *user_data) {
  handle_store.set_signal_connector(connector, user_data);
}

void GodotTSXTypedBindingRegistry::set_signal_disconnector(
    GodotTSXTypedSignalDisconnector disconnector,
    void *user_data) {
  handle_store.set_signal_disconnector(disconnector, user_data);
}

void GodotTSXTypedBindingRegistry::set_signal_query(GodotTSXTypedSignalQuery query, void *user_data) {
  handle_store.set_signal_query(query, user_data);
}

#if GODOTTSX_ENABLE_TEST_PROBES
void GodotTSXTypedBindingRegistry::set_before_ref_release_hook_for_test(
    GodotTSXTypedBeforeRefReleaseTestHook hook,
    void *user_data) {
  handle_store.set_before_ref_release_hook_for_test(hook, user_data);
}
#endif

uint64_t GodotTSXTypedBindingRegistry::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  return handle_store.bind_object(object, class_id, js_owned);
}

uint64_t GodotTSXTypedBindingRegistry::bind_object_with_lifetime_guard(
    Object *object,
    uint32_t class_id,
    bool js_owned,
    const GodotTSXTypedObjectLifetimeGuard &lifetime_guard) {
  return handle_store.bind_object_with_lifetime_guard(
      object,
      class_id,
      js_owned,
      lifetime_guard);
}

bool GodotTSXTypedBindingRegistry::attach_object_lifetime_guard(
    uint64_t object_handle,
    const GodotTSXTypedObjectLifetimeGuard &lifetime_guard) {
  return handle_store.attach_lifetime_guard(object_handle, lifetime_guard);
}

Object *GodotTSXTypedBindingRegistry::resolve_object_ptr_for_lifetime_guard(
    uint64_t object_handle,
    uint32_t expected_class_id) {
  return handle_store.resolve_cached_object_for_lifetime_guard(
      object_handle,
      expected_class_id);
}

bool GodotTSXTypedBindingRegistry::retain_object(uint64_t object_handle) {
  return handle_store.retain(object_handle);
}

bool GodotTSXTypedBindingRegistry::release_object(uint64_t object_handle) {
  return handle_store.release(object_handle);
}

bool GodotTSXTypedBindingRegistry::release_validated_object(
    uint64_t object_handle,
    Object *validated_native_ptr,
    bool native_destroyed) {
  return handle_store.release_validated(
      object_handle,
      validated_native_ptr,
      native_destroyed);
}

bool GodotTSXTypedBindingRegistry::dispose_object(uint64_t object_handle) {
  return handle_store.dispose(object_handle);
}

void GodotTSXTypedBindingRegistry::clear_object_handles() {
  handle_store.clear();
}

Object *GodotTSXTypedBindingRegistry::resolve_object_ptr(uint64_t object_handle, uint32_t expected_class_id) {
  GodotTSXTypedObjectHandle *handle = handle_store.resolve(object_handle, expected_class_id);
  return handle == nullptr ? nullptr : handle->native_ptr;
}

bool GodotTSXTypedBindingRegistry::make_validated_call_from_handles(
    uint32_t class_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count,
    GodotTSXValidatedObjectCall &out) {
  out = GodotTSXValidatedObjectCall();
  out.registry = this;
  if (arg_count < 0 || arg_count > GODOTTSX_TYPED_MAX_ARGS ||
      (arg_count > 0 && args == nullptr)) {
    return false;
  }
  out.receiver.class_id = class_id;
  out.receiver.resolved = true;
  if (object_handle != 0) {
    GodotTSXTypedObjectHandle *receiver = handle_store.resolve(object_handle, 0);
    if (receiver == nullptr || receiver->native_ptr == nullptr ||
        receiver->class_id != class_id) {
      return false;
    }
    out.receiver.native_ptr = receiver->native_ptr;
    out.receiver.class_id = receiver->class_id;
    out.receiver.engine_object_ptr = reinterpret_cast<GodotTSXEngineObjectV1>(
        receiver->native_ptr->_owner);
  }
  for (int index = 0; index < arg_count; index += 1) {
    if (args[index].kind != GodotTSXTypedValueKind::OBJECT) continue;
    GodotTSXValidatedObject &argument = out.arguments[index];
    argument.resolved = true;
    argument.class_id = args[index].object_class_id;
    if (args[index].object_handle == 0) continue;
    GodotTSXTypedObjectHandle *handle =
        handle_store.resolve(args[index].object_handle, 0);
    if (handle == nullptr || handle->native_ptr == nullptr ||
        (argument.class_id != 0 && handle->class_id != argument.class_id)) {
      return false;
    }
    argument.native_ptr = handle->native_ptr;
    argument.class_id = handle->class_id;
    argument.engine_object_ptr = reinterpret_cast<GodotTSXEngineObjectV1>(
        handle->native_ptr->_owner);
  }
  return true;
}

bool GodotTSXTypedBindingRegistry::validate_receiver(
    uint32_t class_id,
    uint32_t declaring_class_id,
    const GodotTSXValidatedObjectCall &validated) const {
  if (validated.method_call_kind != GodotTSXTypedMethodCallKind::INSTANCE ||
      validated.registry != this || !validated.receiver.resolved ||
      validated.receiver.class_id != class_id ||
      !is_typed_class_compatible(class_id, declaring_class_id) ||
      godottsx_validated_engine_object(validated.receiver) == nullptr) {
    return false;
  }
  Object *native = validated.receiver.native_ptr;
  if (native == nullptr && validated.receiver.native_ptr_slot != nullptr) {
    native = *validated.receiver.native_ptr_slot;
  }
  return native == nullptr ||
      is_typed_object_compatible(native, class_id, declaring_class_id);
}

bool GodotTSXTypedBindingRegistry::validate_singleton_receiver(
    uint32_t class_id,
    uint32_t declaring_class_id,
    const GodotTSXValidatedObjectCall &validated) const {
  return validated.method_call_kind ==
          GodotTSXTypedMethodCallKind::SINGLETON &&
      validated.registry == this && validated.receiver.resolved &&
      validated.receiver.class_id == class_id &&
      is_typed_class_compatible(class_id, declaring_class_id) &&
      validated.receiver.native_ptr == nullptr &&
      validated.receiver.native_ptr_slot == nullptr &&
      godottsx_validated_engine_object(validated.receiver) == nullptr;
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_constructor(uint32_t class_id) {
  GodotTSXTypedConstructorThunk *thunk = constructors.getptr(class_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  GodotTSXTypedCallFrame frame;
  for (int index = 0; index < arg_count; index += 1) {
    if (args == nullptr || !frame.push(args[index])) {
      GodotTSXTypedCallResult error;
      error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      error.message = GodotTSXTypedHandleStore::error_message(error.error);
      return error;
    }
  }
  return call_typed_method_v2(class_id, method_id, object_handle, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_method_v2(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id,
          object_handle,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  validated.method_call_kind = GodotTSXTypedMethodCallKind::INSTANCE;
  return call_typed_method_v2_validated(class_id, method_id, validated, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_method_v2_validated(
    uint32_t class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
  return call_typed_method_v2_validated_internal(
      class_id,
      method_id,
      validated,
      frame,
      GodotTSXTypedMethodCallKind::INSTANCE);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_singleton_typed_method_v2(
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id,
          0,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  validated.method_call_kind = GodotTSXTypedMethodCallKind::SINGLETON;
  return call_singleton_typed_method_v2_validated(
      class_id, method_id, validated, frame);
}

bool GodotTSXTypedBindingRegistry::can_fast_call_non_packed_singleton(
    uint32_t class_id,
    uint32_t method_id) const {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  const uint64_t epoch = g_singleton_fast_cache_epoch.load(std::memory_order_acquire);
  const FastSingletonMethodCacheSlot &slot =
      g_tl_singleton_cache[fast_singleton_cache_index(class_id, method_id)];
  if (slot.registry == this && slot.epoch == epoch &&
      slot.class_id == class_id && slot.method_id == method_id &&
      slot.thunk != nullptr) {
    return slot.packed_sig == 0;
  }
#endif
  return typed_method_packed_array_signature(class_id, method_id) == 0;
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_singleton_typed_method_v2_validated(
    uint32_t class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (!frame.has_output_descriptors() &&
      validated.registry == this &&
      validated.method_call_kind == GodotTSXTypedMethodCallKind::SINGLETON &&
      validated.receiver.resolved &&
      validated.receiver.class_id == class_id &&
      validated.receiver.native_ptr == nullptr &&
      validated.receiver.native_ptr_slot == nullptr &&
      godottsx_validated_engine_object(validated.receiver) == nullptr) {
    const uint64_t epoch = g_singleton_fast_cache_epoch.load(std::memory_order_acquire);
    FastSingletonMethodCacheSlot &slot =
        g_tl_singleton_cache[fast_singleton_cache_index(class_id, method_id)];
    if (slot.registry == this && slot.epoch == epoch &&
        slot.class_id == class_id && slot.method_id == method_id &&
        slot.thunk != nullptr && slot.packed_sig == 0) {
      frame.clear_mutations();
      generated_method_dispatch_count += 1;
      return slot.thunk(handle_store, validated, frame);
    }
    TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
    const uint64_t *sig_ptr = method_packed_array_signatures.getptr(key(class_id, method_id));
    const uint64_t packed_sig = sig_ptr == nullptr ? 0 : *sig_ptr;
    if (entry != nullptr && !entry->native_slot && entry->thunk != nullptr &&
        !entry->is_static && entry->disposal_mode == GodotTSXTypedDisposalMode::NONE &&
        packed_sig == 0 &&
        validate_singleton_receiver(class_id, entry->declaring_class_id, validated)) {
      slot.registry = this;
      slot.epoch = epoch;
      slot.class_id = class_id;
      slot.method_id = method_id;
      slot.packed_sig = 0;
      slot.thunk = entry->thunk;
      frame.clear_mutations();
      generated_method_dispatch_count += 1;
      return entry->thunk(handle_store, validated, frame);
    }
  }
#endif
  return call_typed_method_v2_validated_internal(
      class_id,
      method_id,
      validated,
      frame,
      GodotTSXTypedMethodCallKind::SINGLETON);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_static_typed_method_v2(
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id,
          0,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  validated.method_call_kind = GodotTSXTypedMethodCallKind::STATIC;
  return call_static_typed_method_v2_validated(
      class_id, method_id, validated, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_static_typed_method_v2_validated(
    uint32_t class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
  return call_typed_method_v2_validated_internal(
      class_id,
      method_id,
      validated,
      frame,
      GodotTSXTypedMethodCallKind::STATIC);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_method_v2_validated_internal(
    uint32_t class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame,
    GodotTSXTypedMethodCallKind call_kind) {
  frame.clear_mutations();
  for (int index = 0; index < frame.size(); index += 1) {
    if (typed_method_packed_array_kind(class_id, method_id, index) == GodotTSXPackedArrayKind::INVALID) {
      return packed_signature_error();
    }
  }
  const bool has_output_descriptors = frame.has_output_descriptors();
  if (has_output_descriptors) {
    for (int index = 0; index < frame.size(); index += 1) {
      const GodotTSXTypedArgDescriptorV2 *descriptor = frame.descriptor(index);
      if (descriptor == nullptr || (descriptor->flags & GODOTTSX_TYPED_ARG_OUTPUT) == 0) {
        continue;
      }
      if ((descriptor->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0) {
        GodotTSXNativeVariantRecord *record =
            descriptor->native_variant_record;
        if (!native_variant_arena.owns_record(record) ||
            record->registry != this ||
            record->runtime_id != native_variant_arena.runtime_id() ||
            !record->active ||
            descriptor->native_variant_view.input != &record->value ||
            descriptor->native_variant_view.inout != &record->value ||
            descriptor->native_variant_view.type != record->value.get_type()) {
          GodotTSXTypedCallResult error;
          error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
          error.message = GodotTSXTypedHandleStore::error_message(error.error);
          return error;
        }
        continue;
      }
      if ((descriptor->flags & GODOTTSX_TYPED_ARG_HANDLE) == 0 || !descriptor->handle.is_valid()) {
        GodotTSXTypedCallResult error;
        error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
        error.message = GodotTSXTypedHandleStore::error_message(error.error);
        return error;
      }
      Variant current;
      const GodotTSXVariantCellError cell_error = variant_cell_store.read(descriptor->handle, current);
      if (cell_error != JSB_VARIANT_CELL_OK) {
        return mutation_cell_error(cell_error);
      }
      if (!variant_matches_cell_kind(current, descriptor->handle.kind)) {
        return mutation_cell_error(JSB_VARIANT_CELL_WRONG_KIND);
      }
    }
  }

  TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  if (entry == nullptr || (!entry->native_slot && entry->thunk == nullptr)) {
    return make_not_bound_error();
  }
  if (validated.method_call_kind != call_kind) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "JSB_METHOD_CALL_KIND_MISMATCH");
  }
  const bool static_call = call_kind == GodotTSXTypedMethodCallKind::STATIC;
  if (entry->is_static != static_call) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        static_call
            ? "JSB_STATIC_METHOD_REQUIRED"
            : "JSB_INSTANCE_METHOD_REQUIRED");
  }
  if (entry->disposal_mode != GodotTSXTypedDisposalMode::NONE) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "JSB_DESTRUCTIVE_METHOD_REQUIRES_DISPOSAL_TICKET");
  }

  if (entry->native_slot) {
    if (call_kind != GodotTSXTypedMethodCallKind::INSTANCE || has_output_descriptors ||
        !validate_receiver(class_id, entry->declaring_class_id, validated)) {
      return make_ptrcall_type_mismatch();
    }
    const GodotTSXBoundNativeMethodPlan *plan =
        resolve_native_method_plan(class_id, method_id, entry->declaring_class_id);
    if (plan == nullptr) return make_not_bound_error();
    return godottsx_invoke_native_method_frame(*plan, validated, frame);
  }

  GodotTSXTypedCallResult ptrcall_result;
  if (call_kind == GodotTSXTypedMethodCallKind::INSTANCE &&
      !entry->container_transaction && !has_output_descriptors && try_call_methodbind_ptrcall_method(
          class_id,
          method_id,
          validated,
          frame,
          ptrcall_result)) {
    return ptrcall_result;
  }

  bool receiver_valid = false;
  switch (call_kind) {
    case GodotTSXTypedMethodCallKind::INSTANCE:
      receiver_valid = validate_receiver(
          class_id, entry->declaring_class_id, validated);
      break;
    case GodotTSXTypedMethodCallKind::SINGLETON:
      receiver_valid = validate_singleton_receiver(
          class_id, entry->declaring_class_id, validated);
      break;
    case GodotTSXTypedMethodCallKind::STATIC:
      receiver_valid = validated.registry == this &&
          validated.receiver.resolved &&
          validated.receiver.class_id == class_id &&
          entry->declaring_class_id == class_id &&
          validated.receiver.native_ptr == nullptr &&
          validated.receiver.native_ptr_slot == nullptr &&
          godottsx_validated_engine_object(validated.receiver) == nullptr;
      break;
  }
  if (!receiver_valid) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_TYPE_MISMATCH));
  }

  generated_method_dispatch_count += 1;
  GodotTSXTypedCallResult result = entry->thunk(handle_store, validated, frame);
  if (result.error != GodotTSXTypedError::OK) {
    frame.clear_mutations();
    return result;
  }
  if (!has_output_descriptors) {
    return result;
  }
  GodotTSXTypedCallResult commit_result = commit_mutations(frame);
  if (commit_result.error != GodotTSXTypedError::OK) {
    frame.clear_mutations();
    return commit_result;
  }
  return result;
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_cached_typed_method_v2_validated(
    GodotTSXTypedMethodThunk thunk,
    uint32_t class_id,
    uint32_t declaring_class_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
#if GODOTTSX_ENABLE_TEST_PROBES
  legacy_cached_adapter_call_count += 1;
#endif
  frame.clear_mutations();
  // Direct V8 dispatch has already resolved the stable record. Keep this check
  // local so the hot path does not repeat the registry lookup/compatibility walk.
  if (thunk == nullptr || class_id == 0 || declaring_class_id == 0 ||
      validated.method_call_kind != GodotTSXTypedMethodCallKind::INSTANCE ||
      validated.registry != this || !validated.receiver.resolved ||
      validated.receiver.class_id != class_id ||
      godottsx_validated_engine_object(validated.receiver) == nullptr ||
      frame.has_output_descriptors()) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_TYPE_MISMATCH));
  }
  generated_method_dispatch_count += 1;
  return thunk(handle_store, validated, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_destructive_method_validated(
    uint32_t class_id,
    uint32_t method_id,
    GodotTSXTypedDisposalMode disposal_mode,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame) {
  frame.clear_mutations();
  TypedMethodEntry *entry = methods.getptr(key(class_id, method_id));
  if (entry == nullptr || entry->native_slot || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (disposal_mode == GodotTSXTypedDisposalMode::NONE ||
      entry->disposal_mode != disposal_mode || frame.has_output_descriptors()) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "JSB_DESTRUCTIVE_METHOD_DISPOSAL_MODE_MISMATCH");
  }
  for (int index = 0; index < frame.size(); index += 1) {
    if (typed_method_packed_array_kind(class_id, method_id, index) ==
        GodotTSXPackedArrayKind::INVALID) {
      return packed_signature_error();
    }
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_TYPE_MISMATCH));
  }

  generated_method_dispatch_count += 1;
  return entry->thunk(handle_store, validated, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::commit_mutations(GodotTSXTypedCallFrame &frame) {
  GodotTSXTypedCallResult error;
  if (!validate_mutation_batch(frame, error)) {
    return error;
  }
  if (!commit_mutation_batch(frame, error)) {
    return error;
  }
  return GodotTSXTypedCallResult();
}

bool GodotTSXTypedBindingRegistry::validate_mutation_batch(
    const GodotTSXTypedCallFrame &frame,
    GodotTSXTypedCallResult &out_error) const {
  std::array<bool, GODOTTSX_TYPED_MAX_ARGS> mutation_seen = {};
  for (int index = 0; index < frame.mutation_size(); index += 1) {
    const GodotTSXTypedMutationRecordV2 &mutation = frame.mutations()[index];
    if (mutation.argument_index >= uint32_t(frame.size()) ||
        mutation_seen[mutation.argument_index]) {
      out_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      out_error.message = GodotTSXTypedHandleStore::error_message(out_error.error);
      return false;
    }
    mutation_seen[mutation.argument_index] = true;
    const GodotTSXTypedArgDescriptorV2 *source = frame.descriptor(int(mutation.argument_index));
    const bool native_target = source != nullptr &&
        (source->flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0;
    const bool handle_target = source != nullptr &&
        (source->flags & GODOTTSX_TYPED_ARG_HANDLE) != 0;
    const bool same_target = native_target
        ? mutation.value.native_variant_record == source->native_variant_record
        : handle_target && same_variant_cell_handle(
            source->handle,
            mutation.value.handle);
    if (source == nullptr ||
        (source->flags & GODOTTSX_TYPED_ARG_OUTPUT) == 0 ||
        !same_target) {
      out_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      out_error.message = GodotTSXTypedHandleStore::error_message(out_error.error);
      return false;
    }
    Variant current;
    if (native_target) {
      GodotTSXNativeVariantRecord *record = source->native_variant_record;
      if (!native_variant_arena.owns_record(record) ||
          record->registry != this ||
          record->runtime_id != native_variant_arena.runtime_id() ||
          !record->active ||
          source->native_variant_view.input != &record->value ||
          source->native_variant_view.inout != &record->value ||
          source->native_variant_view.type != record->value.get_type()) {
        out_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
        out_error.message = GodotTSXTypedHandleStore::error_message(out_error.error);
        return false;
      }
      current = *source->native_variant_view.input;
    } else {
      const GodotTSXVariantCellError cell_error =
          variant_cell_store.read(source->handle, current);
      if (cell_error != JSB_VARIANT_CELL_OK) {
        out_error = mutation_cell_error(cell_error);
        return false;
      }
    }
    const Variant staged = native_target
        ? mutation.native_variant_value
        : GodotTSXTypedValueCodec::to_variant(mutation.value.value);
    if ((native_target && staged.get_type() != current.get_type()) ||
        (!native_target &&
         !variant_matches_cell_kind(staged, source->handle.kind))) {
      out_error = mutation_cell_error(JSB_VARIANT_CELL_WRONG_KIND);
      return false;
    }
    for (int previous = 0; previous < index; previous += 1) {
      const GodotTSXTypedMutationRecordV2 &candidate = frame.mutations()[previous];
      const bool same_alias = native_target
          ? candidate.value.native_variant_record ==
              mutation.value.native_variant_record
          : same_variant_cell_handle(
              candidate.value.handle,
              mutation.value.handle);
      if (!same_alias) {
        continue;
      }
      const Variant previous_value = native_target
          ? candidate.native_variant_value
          : GodotTSXTypedValueCodec::to_variant(candidate.value.value);
      if (!same_mutation_alias_value(previous_value, staged)) {
        out_error.error = GodotTSXTypedError::JSB_MUTATION_ALIAS_CONFLICT;
        out_error.message = "JSB_MUTATION_ALIAS_CONFLICT";
        return false;
      }
    }
  }
  for (int index = 0; index < frame.size(); index += 1) {
    const GodotTSXTypedArgDescriptorV2 *source = frame.descriptor(index);
    if (source != nullptr &&
        (source->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 &&
        !mutation_seen[size_t(index)]) {
      out_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
      out_error.message = GodotTSXTypedHandleStore::error_message(out_error.error);
      return false;
    }
  }
  return true;
}

bool GodotTSXTypedBindingRegistry::commit_mutation_batch(
    const GodotTSXTypedCallFrame &frame,
    GodotTSXTypedCallResult &out_error) {
  for (int index = 0; index < frame.mutation_size(); index += 1) {
    const GodotTSXTypedMutationRecordV2 &mutation = frame.mutations()[index];
    bool duplicate = false;
    const bool native_target =
        (mutation.value.flags & GODOTTSX_TYPED_ARG_NATIVE_VARIANT) != 0;
    for (int previous = 0; previous < index; previous += 1) {
      const GodotTSXTypedArgDescriptorV2 &previous_value =
          frame.mutations()[previous].value;
      const bool same_target = native_target
          ? previous_value.native_variant_record ==
              mutation.value.native_variant_record
          : same_variant_cell_handle(
              previous_value.handle,
              mutation.value.handle);
      if (same_target) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) {
      continue;
    }
    const Variant staged = native_target
        ? mutation.native_variant_value
        : GodotTSXTypedValueCodec::to_variant(mutation.value.value);
    if (native_target) {
      GodotTSXNativeVariantRecord *record =
          mutation.value.native_variant_record;
      if (!native_variant_arena.owns_record(record) ||
          record->registry != this ||
          record->runtime_id != native_variant_arena.runtime_id() ||
          !record->active ||
          mutation.value.native_variant_view.inout != &record->value ||
          mutation.value.native_variant_view.type != staged.get_type() ||
          record->value.get_type() != staged.get_type()) {
        out_error.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
        out_error.message = GodotTSXTypedHandleStore::error_message(out_error.error);
        return false;
      }
      *mutation.value.native_variant_view.inout = staged;
      continue;
    }
    const GodotTSXVariantCellError cell_error = variant_cell_store.write(mutation.value.handle, staged);
    if (cell_error != JSB_VARIANT_CELL_OK) {
      out_error = mutation_cell_error(cell_error);
      return false;
    }
  }
  return true;
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_property_get(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id, object_handle, nullptr, 0, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_typed_property_get_validated(class_id, property_id, validated);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_property_get_validated(
    uint32_t class_id,
    uint32_t property_id,
    const GodotTSXValidatedObjectCall &validated) {
  GodotTSXTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_get(class_id, property_id, validated, ptrcall_result)) {
    return ptrcall_result;
  }

  TypedPropertyEntry *entry = property_getters.getptr(key(class_id, property_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, "JSB_TYPE_MISMATCH");
  }

  return entry->thunk(handle_store, validated, nullptr, 0);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_cached_typed_property_get_validated(
    GodotTSXTypedPropertyThunk thunk,
    uint32_t class_id,
    uint32_t declaring_class_id,
    const GodotTSXValidatedObjectCall &validated) {
  if (thunk == nullptr || class_id == 0 || declaring_class_id == 0 ||
      !validate_receiver(class_id, declaring_class_id, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_TYPE_MISMATCH));
  }
  generated_property_dispatch_count += 1;
  return thunk(handle_store, validated, nullptr, 0);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_property_set(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id, object_handle, args, arg_count, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_typed_property_set_validated(
      class_id, property_id, validated, args, arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_property_set_validated(
    uint32_t class_id,
    uint32_t property_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (typed_property_packed_array_kind(class_id, property_id) == GodotTSXPackedArrayKind::INVALID) {
    return packed_signature_error();
  }
  GodotTSXTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_set(class_id, property_id, validated, args, arg_count, ptrcall_result)) {
    return ptrcall_result;
  }

  TypedPropertyEntry *entry = property_setters.getptr(key(class_id, property_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, "JSB_TYPE_MISMATCH");
  }

  return entry->thunk(handle_store, validated, args, arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_cached_typed_property_set_validated(
    GodotTSXTypedPropertyThunk thunk,
    uint32_t class_id,
    uint32_t declaring_class_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (thunk == nullptr || class_id == 0 || declaring_class_id == 0 ||
      !validate_receiver(class_id, declaring_class_id, validated) ||
      args == nullptr || arg_count != 1) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_TYPE_MISMATCH));
  }
  generated_property_dispatch_count += 1;
  return thunk(handle_store, validated, args, arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_connect(
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id, object_handle, args, arg_count, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_typed_signal_connect_validated(
      class_id, signal_id, validated, args, arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_connect_validated(
    uint32_t class_id,
    uint32_t signal_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count) {
  TypedSignalEntry *entry = signals.getptr(key(class_id, signal_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, "JSB_TYPE_MISMATCH");
  }

  return entry->thunk(
      handle_store,
      validated,
      signal_id,
      GodotTSXTypedSignalOperation::CONNECT,
      args,
      arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_frame_validated(
    uint32_t class_id,
    uint32_t signal_id,
    GodotTSXTypedSignalOperation operation,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &call_frame) {
  TypedSignalEntry *entry = signals.getptr(key(class_id, signal_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, "JSB_TYPE_MISMATCH");
  }
  if (entry->frame_thunk != nullptr) {
    return entry->frame_thunk(
        handle_store,
        validated,
        signal_id,
        operation,
        call_frame);
  }
  return entry->thunk(
      handle_store,
      validated,
      signal_id,
      operation,
      call_frame.data(),
      call_frame.size());
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_is_connected(
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id, object_handle, args, arg_count, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_typed_signal_is_connected_validated(
      class_id, signal_id, validated, args, arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_is_connected_validated(
    uint32_t class_id,
    uint32_t signal_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count) {
  TypedSignalEntry *entry = signals.getptr(key(class_id, signal_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, "JSB_TYPE_MISMATCH");
  }

  return entry->thunk(
      handle_store,
      validated,
      signal_id,
      GodotTSXTypedSignalOperation::IS_CONNECTED,
      args,
      arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_signal_disconnect(
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          class_id, object_handle, args, arg_count, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_typed_signal_disconnect_validated(
      class_id, signal_id, validated, args, arg_count);
}

GodotTSXTypedCallResult
GodotTSXTypedBindingRegistry::call_typed_signal_disconnect_validated(
    uint32_t class_id,
    uint32_t signal_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count) {
  TypedSignalEntry *entry = signals.getptr(key(class_id, signal_id));
  if (entry == nullptr || entry->thunk == nullptr) {
    return make_not_bound_error();
  }
  if (!validate_receiver(class_id, entry->declaring_class_id, validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "JSB_TYPE_MISMATCH");
  }

  return entry->thunk(
      handle_store,
      validated,
      signal_id,
      GodotTSXTypedSignalOperation::DISCONNECT,
      args,
      arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_utility_function(
    uint32_t function_id,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (arg_count < 0 || arg_count > GODOTTSX_TYPED_MAX_ARGS ||
      (arg_count > 0 && args == nullptr)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "Typed utility argument frame is invalid.");
  }
  GodotTSXTypedCallFrame frame;
  for (int index = 0; index < arg_count; index += 1) {
    if (!frame.push(args[index])) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Typed utility argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    }
  }
  return call_utility_function_v2(function_id, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_utility_function_v2(
    uint32_t function_id,
    const GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          0,
          0,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_utility_function_v2_validated(function_id, validated, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_utility_function_v2_validated(
    uint32_t function_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame) {
  const int arg_count = frame.size();
  if (validated.registry != this || arg_count < 0 ||
      arg_count > GODOTTSX_TYPED_MAX_ARGS || frame.overflowed()) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "Typed utility argument frame is invalid.");
  }

  GodotTSXTypedValue resolved_args[GODOTTSX_TYPED_MAX_ARGS];
  for (int index = 0; index < arg_count; index += 1) {
    const GodotTSXTypedArgDescriptorV2 *descriptor = frame.descriptor(index);
    if (descriptor == nullptr) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Typed utility argument descriptor is missing.");
    }
    const GodotTSXNativeVariantView *native_view = frame.native_variant_view(index);
    if (native_view != nullptr) {
      if (native_view->input == nullptr || native_view->input->get_type() != native_view->type) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Typed utility native Variant input is invalid.");
      }
      resolved_args[index] = GodotTSXTypedValueCodec::encode_variant(*native_view->input);
    } else {
      resolved_args[index] = descriptor->value;
    }
    if (resolved_args[index].kind == GodotTSXTypedValueKind::OBJECT &&
        !validated.arguments[index].resolved) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_OBJECT_DISPOSED,
          GodotTSXTypedHandleStore::error_message(
              GodotTSXTypedError::JSB_OBJECT_DISPOSED));
    }
    if (utility_packed_array_kind(function_id, index) ==
        GodotTSXPackedArrayKind::INVALID) {
      return packed_signature_error();
    }
  }
  GodotTSXTypedUtilityThunk *thunk = utility_functions.getptr(function_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }
  return (*thunk)(
      handle_store,
      validated,
      arg_count == 0 ? nullptr : resolved_args,
      arg_count);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_builtin_method(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXTypedValue &base,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (arg_count < 0 || arg_count > GODOTTSX_TYPED_MAX_ARGS || (arg_count > 0 && args == nullptr)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "Typed builtin argument frame is invalid.");
  }
  GodotTSXTypedCallFrame frame;
  for (int index = 0; index < arg_count; index += 1) {
    if (!frame.push(args[index])) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Typed builtin argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    }
  }
  return call_builtin_method_v2(builtin_class_id, method_id, base, frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_builtin_method_v2(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXTypedValue &base,
    const GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          0,
          0,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_builtin_method_v2_validated(
      builtin_class_id,
      method_id,
      base,
      validated,
      frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_builtin_method_v2_validated(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXTypedValue &base,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame) {
  return call_builtin_method_v2_validated_internal(
      builtin_class_id,
      method_id,
      &base,
      nullptr,
      validated,
      frame,
      false);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_builtin_method_v2_validated_native_base(
    uint32_t builtin_class_id,
    uint32_t method_id,
    Variant &base,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame) {
  return call_builtin_method_v2_validated_internal(
      builtin_class_id,
      method_id,
      nullptr,
      &base,
      validated,
      frame,
      false);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_static_builtin_method_v2(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXTypedCallFrame &frame) {
  GodotTSXValidatedObjectCall validated;
  if (!make_validated_call_from_handles(
          0,
          0,
          frame.data(),
          frame.size(),
          validated)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_OBJECT_DISPOSED,
        GodotTSXTypedHandleStore::error_message(
            GodotTSXTypedError::JSB_OBJECT_DISPOSED));
  }
  return call_static_builtin_method_v2_validated(
      builtin_class_id,
      method_id,
      validated,
      frame);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_static_builtin_method_v2_validated(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame) {
  return call_builtin_method_v2_validated_internal(
      builtin_class_id,
      method_id,
      nullptr,
      nullptr,
      validated,
      frame,
      true);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_builtin_method_v2_validated_internal(
    uint32_t builtin_class_id,
    uint32_t method_id,
    const GodotTSXTypedValue *base,
    Variant *native_base,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame,
    bool static_call) {
  const int arg_count = frame.size();
  if (validated.registry != this || builtin_class_id == 0 || method_id == 0) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "typed builtin call requires builtin class and method ids.");
  }
  if (arg_count < 0 || arg_count > GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "Typed builtin argument count exceeds GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS.");
  }

  const GodotTSXGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "Generated builtin method binding was not found for builtinClassId/methodId.");
  }
  if (binding->is_static != static_call) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        static_call
            ? "Builtin method requires an instance base value."
            : "Builtin method is static and must be called without a base value.");
  }
  if (arg_count < binding->minimum_argument_count ||
      (!binding->is_vararg && arg_count > binding->argument_count)) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_TYPE_MISMATCH,
        "Builtin method argument count does not match the generated signature.");
  }

  const String builtin_class = String(binding->builtin_class);
  const String method_name = String(binding->method_name);
  const String return_type = String(binding->return_type == nullptr ? "void" : binding->return_type);
  const Variant::Type builtin_type = builtin_variant_type_for_class(builtin_class);
  if (builtin_type == Variant::NIL) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "Builtin class is not supported by the typed builtin method dispatcher.");
  }

  GDExtensionPtrBuiltInMethod method = resolve_builtin_method_ptr(
      builtin_type,
      builtin_class,
      method_name,
      binding->method_hash);
  if (method == nullptr) {
    return make_ptrcall_error(
        GodotTSXTypedError::JSB_METHOD_NOT_BOUND,
        "Godot did not return a builtin method pointer for the requested signature.");
  }

  BuiltinCallValueStorage base_storage;
  GDExtensionTypePtr base_ptr = nullptr;
  if (!static_call) {
    if (native_base != nullptr) {
      if (native_base->get_type() != builtin_type) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Native builtin method base value does not match builtinClass.");
      }
      base_ptr = VariantInternal::get_opaque_pointer(native_base);
    } else {
      if (base == nullptr) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Builtin instance method requires a base value.");
      }
      const Variant base_variant = GodotTSXTypedValueCodec::to_variant(*base);
      if (!prepare_builtin_call_value(
              base_variant,
              builtin_class,
              base_storage)) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Builtin method base value does not match builtinClass.");
      }
      base_ptr = base_storage.ptr;
    }
    if (base_ptr == nullptr) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Builtin method base pointer is unavailable.");
    }
  }

  const int call_arg_count = arg_count > binding->argument_count
      ? arg_count
      : binding->argument_count;
  std::array<BuiltinCallValueStorage, GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS> arg_storage;
  std::array<GDExtensionConstTypePtr, GODOTTSX_GENERATED_BUILTIN_METHOD_MAX_ARGS> arg_ptrs = {};
  for (int index = 0; index < call_arg_count; index += 1) {
    const String arg_type = index < binding->argument_count
        ? String(binding->argument_types[index] == nullptr
              ? "Variant"
              : binding->argument_types[index])
        : String("Variant");
    if (index >= arg_count) {
      const GodotTSXGeneratedBuiltinDefaultArgument *default_argument =
          find_generated_builtin_default(*binding, index);
      if (default_argument == nullptr ||
          !prepare_generated_builtin_default(
              *default_argument,
              arg_type,
              arg_storage[index])) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Builtin method default argument could not be materialized.");
      }
    } else {
      const GodotTSXNativeVariantView *native_view =
          frame.native_variant_view(index);
      Variant decoded_arg;
      if (native_view != nullptr && native_view->input != nullptr) {
        decoded_arg = *native_view->input;
      } else if (frame.data()[index].kind == GodotTSXTypedValueKind::OBJECT) {
        if (!validated.arguments[index].resolved) {
          return make_ptrcall_error(
              GodotTSXTypedError::JSB_OBJECT_DISPOSED,
              GodotTSXTypedHandleStore::error_message(
                  GodotTSXTypedError::JSB_OBJECT_DISPOSED));
        }
        const GodotTSXValidatedObject &argument = validated.arguments[index];
        Object *native = godottsx_require_validated_native_ptr(argument);
        if (native == nullptr &&
            godottsx_validated_engine_object(argument) != nullptr) {
          return make_ptrcall_error(
              GodotTSXTypedError::JSB_OBJECT_DISPOSED,
              GodotTSXTypedHandleStore::error_message(
                  GodotTSXTypedError::JSB_OBJECT_DISPOSED));
        }
        decoded_arg = Variant(native);
      } else {
        decoded_arg = GodotTSXTypedValueCodec::to_variant(
            frame.data()[index]);
      }
      if (!prepare_builtin_call_value(
              decoded_arg,
              arg_type,
              arg_storage[index])) {
        return make_ptrcall_error(
            GodotTSXTypedError::JSB_TYPE_MISMATCH,
            "Builtin method argument does not match the generated signature.");
      }
    }
    if (arg_storage[index].ptr == nullptr) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Builtin method argument pointer is unavailable.");
    }
    arg_ptrs[index] = arg_storage[index].ptr;
  }

  BuiltinCallValueStorage return_storage;
  GDExtensionTypePtr return_ptr = nullptr;
  if (return_type != "void") {
    if (!prepare_builtin_return_value(return_type, return_storage) || return_storage.ptr == nullptr) {
      return make_ptrcall_error(
          GodotTSXTypedError::JSB_TYPE_MISMATCH,
          "Builtin method return type is not supported by the typed builtin dispatcher.");
    }
    return_ptr = return_storage.ptr;
  }

  method(base_ptr, arg_ptrs.data(), return_ptr, call_arg_count);

  GodotTSXTypedCallResult result;
  if (return_type != "void") {
    result.value = typed_return_from_builtin_variant(return_type, return_storage.to_variant(return_type));
  }
  return result;
}

bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_method(
    uint32_t class_id,
    uint32_t method_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedCallFrame &frame,
    GodotTSXTypedCallResult &out_result) {
  const GodotTSXTypedValue *args = frame.data();
  const int arg_count = frame.size();
  if (!validated.receiver.resolved) {
    // Handle-less calls are singleton thunks, not instance ptrcall targets.
    return false;
  }
  Object *receiver = validated.receiver.native_ptr;
  if (receiver == nullptr && validated.receiver.native_ptr_slot != nullptr) {
    receiver = *validated.receiver.native_ptr_slot;
  }
  if (receiver == nullptr) {
    // Keep wrapper materialization out of the hot path. Generated thunks can
    // dispatch directly through the raw Engine owner.
    return false;
  }
  String *binding_key = methodbind_method_bindings_by_member_id.getptr(method_id);
  if (binding_key == nullptr) {
    return false;
  }

  GodotTSXMethodBindPtrcallBinding *binding = methodbind_ptrcall_bindings.getptr(*binding_key);
  if (binding == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  const bool object_base_method = is_object_base_method_binding(*binding);
  if ((!object_base_method &&
       !is_typed_class_compatible(class_id, binding->declaring_class_id)) ||
      validated.receiver.class_id != class_id) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  if (!is_typed_object_compatible(
          receiver,
          class_id,
          binding->declaring_class_id)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
#endif
  if (binding->method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }

  // Generated thunks own Godot default-argument construction. Ptrcall remains
  // available when the caller supplied the complete signature.
  if ((!binding->variant_call && arg_count != int(binding->argument_count)) ||
      (binding->variant_call && arg_count < int(binding->argument_count))) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }

  if (is_methodbind_variant_call_binding(*binding)) {
    if (!dispatch_methodbind_variant_call(
            *binding,
            validated,
            receiver,
            args,
            arg_count,
            &frame,
            out_result)) {
      ptrcall_dispatch_miss_count += 1;
      return false;
    }
    if (out_result.error == GodotTSXTypedError::OK) {
      binding->dispatch_count += 1;
      method_bind_call_dispatch_count += 1;
    }
    return true;
  }

  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  if (is_basic_method_signature_binding(*binding)) {
    if (!dispatch_signature_family_methodbind_ptrcall(
            *binding,
            *this,
            handle_store,
            validated,
            receiver,
            args,
            arg_count,
            &frame,
            out_result)) {
      ptrcall_dispatch_miss_count += 1;
      return false;
    }
    if (out_result.error == GodotTSXTypedError::OK) {
      binding->dispatch_count += 1;
      method_ptrcall_dispatch_count += 1;
    }
    return true;
  }

  ptrcall_dispatch_miss_count += 1;
  return false;
}

bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_property_get(
    uint32_t class_id,
    uint32_t property_id,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallResult &out_result) {
  String *binding_key = methodbind_property_bindings_by_member_id.getptr(property_id);
  if (binding_key == nullptr) {
    return false;
  }

  GodotTSXMethodBindPtrcallBinding *binding = methodbind_ptrcall_bindings.getptr(*binding_key);
  if (binding == nullptr || !is_property_getter_signature_family_binding(*binding) || binding->getter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  Object *receiver = validated.receiver.native_ptr;
  if (receiver == nullptr && validated.receiver.native_ptr_slot != nullptr) {
    receiver = *validated.receiver.native_ptr_slot;
  }
  if (receiver == nullptr) {
    // Let the generated property thunk use the raw Engine owner.
    return false;
  }
  if (!validated.receiver.resolved || validated.receiver.class_id != class_id ||
      !is_typed_object_compatible(
          receiver,
          class_id,
          binding->declaring_class_id)) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED, "JSB_OBJECT_DISPOSED");
    return true;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  if (!dispatch_property_getter_methodbind_ptrcall(
          *binding,
          *this,
          handle_store,
          validated,
          receiver,
          out_result)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  binding->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
}

bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_property_set(
    uint32_t class_id,
    uint32_t property_id,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count,
    GodotTSXTypedCallResult &out_result) {
  String *binding_key = methodbind_property_bindings_by_member_id.getptr(property_id);
  if (binding_key == nullptr) {
    return false;
  }

  GodotTSXMethodBindPtrcallBinding *binding = methodbind_ptrcall_bindings.getptr(*binding_key);
  if (binding == nullptr || !is_property_setter_signature_family_binding(*binding) || binding->setter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }
  if (arg_count != 1 || args == nullptr) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_TYPE_MISMATCH, GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_TYPE_MISMATCH));
    return true;
  }
  Object *receiver = validated.receiver.native_ptr;
  if (receiver == nullptr && validated.receiver.native_ptr_slot != nullptr) {
    receiver = *validated.receiver.native_ptr_slot;
  }
  if (receiver == nullptr) {
    // Let the generated property thunk use the raw Engine owner.
    return false;
  }
  if (!validated.receiver.resolved || validated.receiver.class_id != class_id ||
      !is_typed_object_compatible(
          receiver,
          class_id,
          binding->declaring_class_id)) {
    out_result = make_ptrcall_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED, GodotTSXTypedHandleStore::error_message(GodotTSXTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  if (!dispatch_property_setter_methodbind_ptrcall(
          *binding,
          *this,
          handle_store,
          validated,
          receiver,
          args,
          arg_count,
          out_result)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  binding->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
}

uint64_t GodotTSXTypedBindingRegistry::key(uint32_t class_id, uint32_t method_id) const {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::make_not_bound_error() const {
  GodotTSXTypedCallResult result;
  result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
  result.message = GodotTSXTypedHandleStore::error_message(result.error);
  return result;
}

} // namespace godot
