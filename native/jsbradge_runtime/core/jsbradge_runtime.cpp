#include "jsbradge_runtime.h"

#include "native_godot_variant_codec.h"
#include "jsbradge_typed_call_frame.h"
#include "jsbradge_typed_class_id.h"
#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_builtin_method_bindings.h"
#include "../generated/godot_ptrcall_bindings.h"
#include "../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/classes/input_event_mouse_button.hpp>
#include <godot_cpp/classes/input_event_screen_touch.hpp>
#include <godot_cpp/classes/java_script_bridge.hpp>
#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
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
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/typed_array.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <array>
#include <cstdio>
#include <cstdlib>
#include <vector>

namespace godot {

namespace {
constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
constexpr int64_t JSB_TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
constexpr int64_t JSB_TYPED_INPUT_GET_TOUCH_COUNT = 6004;

HashMap<String, Callable> typed_signal_callable_cache;
HashMap<String, Callable> typed_callable_cache;
HashMap<String, GDExtensionPtrBuiltInMethod> typed_builtin_method_cache;

void jsbradge_native_trace(const char *message) {
  const char *enabled = std::getenv("JSBRADGE_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[jsbradge-native-trace] %s\n", message);
  std::fflush(stderr);
}

String lifecycle_event_type_for_method_id(uint32_t method_id) {
  switch (method_id) {
    case 1:
      return "godot.behaviour.start";
    case 2:
      return "godot.behaviour.update";
    case 3:
      return "godot.behaviour.physics_update";
    case 4:
      return "godot.behaviour.input";
    case 5:
      return "godot.behaviour.dispose";
    default:
      return "godot.behaviour.unknown";
  }
}

uint64_t typed_binding_key(uint32_t class_id, uint32_t member_id) {
  return (uint64_t(class_id) << 32) | uint64_t(member_id);
}

void record_generated_typed_method_name(const JsBradgeGeneratedTypedMethodInfo &info, void *user_data) {
  HashMap<uint64_t, StringName> *method_names = static_cast<HashMap<uint64_t, StringName> *>(user_data);
  if (method_names == nullptr || info.godot_name == nullptr || info.godot_name[0] == '\0') {
    return;
  }
  method_names->insert(typed_binding_key(info.declaring_class_id, info.method_id), StringName(info.godot_name));
}

bool has_complex_typed_api_argument(const Variant &value) {
  switch (value.get_type()) {
    case Variant::ARRAY:
    case Variant::DICTIONARY:
    case Variant::CALLABLE:
    case Variant::SIGNAL:
    case Variant::RID:
      return true;
    default:
      return false;
  }
}

void increment_input_edge(Dictionary &edges, int64_t key) {
  edges[key] = int64_t(edges.get(key, 0)) + 1;
}

bool consume_input_edge(Dictionary &edges, int64_t key) {
  const int64_t count = int64_t(edges.get(key, 0));
  if (count <= 0) {
    return false;
  }
  if (count == 1) {
    edges.erase(key);
  } else {
    edges[key] = count - 1;
  }
  return true;
}

Dictionary make_typed_api_error(const String &op, const String &code, const String &message) {
  Dictionary error;
  error["ok"] = false;
  error["op"] = op;
  error["error"] = code;
  error["errorCode"] = code;
  error["message"] = message;
  error["dispatcherContract"] = "native-typed-binding";
  return error;
}

Dictionary make_typed_api_ok(const String &op, const Variant &value = Variant()) {
  Dictionary result;
  result["ok"] = true;
  result["op"] = op;
  result["value"] = value;
  result["dispatcherContract"] = "native-typed-binding";
  return result;
}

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
  PackedColorArray packed_color_array_value;
  PackedVector4Array packed_vector4_array_value;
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

Ref<JavaScriptObject> find_web_js_root_with_property(const StringName &property_name) {
  JavaScriptBridge *bridge = JavaScriptBridge::get_singleton();
  if (bridge == nullptr) {
    return Ref<JavaScriptObject>();
  }
  const String roots[] = { "window", "globalThis", "GameGlobal" };
  for (const String &root_name : roots) {
    Ref<JavaScriptObject> root = bridge->get_interface(root_name);
    if (!root.is_valid()) {
      continue;
    }
    Variant value = root->get(property_name);
    if (value.get_type() != Variant::NIL) {
      return root;
    }
  }
  return Ref<JavaScriptObject>();
}

String typed_error_code(JsBradgeTypedError error, const String &not_bound_code = "typed_method_not_bound") {
  switch (error) {
    case JsBradgeTypedError::JSB_OBJECT_DISPOSED:
      return "typed_object_not_found";
    case JsBradgeTypedError::JSB_TYPE_MISMATCH:
      return "typed_arg_type_mismatch";
    case JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND:
      return "typed_property_not_bound";
    case JsBradgeTypedError::JSB_METHOD_NOT_BOUND:
      return not_bound_code;
    case JsBradgeTypedError::OK:
    default:
      return "";
  }
}

bool encode_runtime_typed_value(
    NativeGodotObjectStore &object_store,
    JsBradgeTypedBindingRegistry &typed_registry,
    const Variant &value,
    JsBradgeTypedValue &out_value) {
  (void)object_store;
  if (value.get_type() == Variant::DICTIONARY) {
    Dictionary dictionary = value;
    const int64_t object_handle = int64_t(dictionary.get(
        "typedObjectHandle",
        dictionary.get("objectHandle", dictionary.get("handle", int64_t(0)))));
    if (object_handle > 0) {
      const uint32_t class_id = static_cast<uint32_t>(int64_t(dictionary.get(
          "typedClassId",
          dictionary.get("classId", int64_t(JSB_CLASS_OBJECT)))));
      out_value = JsBradgeTypedValueCodec::encode_object(class_id, static_cast<uint64_t>(object_handle));
      return true;
    }
  }
  if (value.get_type() == Variant::OBJECT) {
    Object *object = value;
    if (object == nullptr) {
      out_value = JsBradgeTypedValue();
      return false;
    }
    const uint32_t class_id = jsbradge_typed_class_id_for_object(object);
    const uint64_t object_handle = typed_registry.bind_object(object, class_id, false);
    out_value = JsBradgeTypedValueCodec::encode_object(class_id, object_handle);
    return true;
  }
  return JsBradgeTypedValueCodec::from_variant(value, out_value);
}

Variant encode_typed_return_value(NativeGodotObjectStore &object_store, const JsBradgeTypedReturnValue &value) {
  switch (value.kind) {
    case JsBradgeTypedReturnKind::BOOL:
    case JsBradgeTypedReturnKind::INT:
    case JsBradgeTypedReturnKind::FLOAT:
    case JsBradgeTypedReturnKind::STRING:
    case JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_INT32_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_INT64_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_STRING_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY:
    case JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY:
      return JsBradgeTypedValueCodec::to_variant(value.typed);
    case JsBradgeTypedReturnKind::VECTOR2: {
      Dictionary vector;
      vector["__godotType"] = "Vector2";
      vector["x"] = value.typed.vector2.x;
      vector["y"] = value.typed.vector2.y;
      return vector;
    }
    case JsBradgeTypedReturnKind::VECTOR2I: {
      Dictionary vector;
      vector["__godotType"] = "Vector2i";
      vector["x"] = value.typed.vector2i.x;
      vector["y"] = value.typed.vector2i.y;
      return vector;
    }
    case JsBradgeTypedReturnKind::VECTOR3: {
      Dictionary vector;
      vector["__godotType"] = "Vector3";
      vector["x"] = value.typed.vector3.x;
      vector["y"] = value.typed.vector3.y;
      vector["z"] = value.typed.vector3.z;
      return vector;
    }
    case JsBradgeTypedReturnKind::VECTOR3I: {
      Dictionary vector;
      vector["__godotType"] = "Vector3i";
      vector["x"] = value.typed.vector3i.x;
      vector["y"] = value.typed.vector3i.y;
      vector["z"] = value.typed.vector3i.z;
      return vector;
    }
    case JsBradgeTypedReturnKind::VECTOR4: {
      Dictionary vector;
      vector["__godotType"] = "Vector4";
      vector["x"] = value.typed.vector4.x;
      vector["y"] = value.typed.vector4.y;
      vector["z"] = value.typed.vector4.z;
      vector["w"] = value.typed.vector4.w;
      return vector;
    }
    case JsBradgeTypedReturnKind::VECTOR4I: {
      Dictionary vector;
      vector["__godotType"] = "Vector4i";
      vector["x"] = value.typed.vector4i.x;
      vector["y"] = value.typed.vector4i.y;
      vector["z"] = value.typed.vector4i.z;
      vector["w"] = value.typed.vector4i.w;
      return vector;
    }
    case JsBradgeTypedReturnKind::QUATERNION: {
      Dictionary quaternion;
      quaternion["__godotType"] = "Quaternion";
      quaternion["x"] = value.typed.quaternion.x;
      quaternion["y"] = value.typed.quaternion.y;
      quaternion["z"] = value.typed.quaternion.z;
      quaternion["w"] = value.typed.quaternion.w;
      return quaternion;
    }
    case JsBradgeTypedReturnKind::PLANE: {
      Dictionary normal;
      normal["__godotType"] = "Vector3";
      normal["x"] = value.typed.plane.normal.x;
      normal["y"] = value.typed.plane.normal.y;
      normal["z"] = value.typed.plane.normal.z;
      Dictionary plane;
      plane["__godotType"] = "Plane";
      plane["normal"] = normal;
      plane["d"] = value.typed.plane.d;
      return plane;
    }
    case JsBradgeTypedReturnKind::BASIS: {
      Dictionary x;
      x["__godotType"] = "Vector3";
      x["x"] = value.typed.basis.x.x;
      x["y"] = value.typed.basis.x.y;
      x["z"] = value.typed.basis.x.z;
      Dictionary y;
      y["__godotType"] = "Vector3";
      y["x"] = value.typed.basis.y.x;
      y["y"] = value.typed.basis.y.y;
      y["z"] = value.typed.basis.y.z;
      Dictionary z;
      z["__godotType"] = "Vector3";
      z["x"] = value.typed.basis.z.x;
      z["y"] = value.typed.basis.z.y;
      z["z"] = value.typed.basis.z.z;
      Dictionary basis;
      basis["__godotType"] = "Basis";
      basis["x"] = x;
      basis["y"] = y;
      basis["z"] = z;
      return basis;
    }
    case JsBradgeTypedReturnKind::TRANSFORM2D: {
      Dictionary x;
      x["__godotType"] = "Vector2";
      x["x"] = value.typed.transform2d.x.x;
      x["y"] = value.typed.transform2d.x.y;
      Dictionary y;
      y["__godotType"] = "Vector2";
      y["x"] = value.typed.transform2d.y.x;
      y["y"] = value.typed.transform2d.y.y;
      Dictionary origin;
      origin["__godotType"] = "Vector2";
      origin["x"] = value.typed.transform2d.origin.x;
      origin["y"] = value.typed.transform2d.origin.y;
      Dictionary transform;
      transform["__godotType"] = "Transform2D";
      transform["x"] = x;
      transform["y"] = y;
      transform["origin"] = origin;
      return transform;
    }
    case JsBradgeTypedReturnKind::TRANSFORM3D: {
      Dictionary x;
      x["__godotType"] = "Vector3";
      x["x"] = value.typed.transform3d.basis.x.x;
      x["y"] = value.typed.transform3d.basis.x.y;
      x["z"] = value.typed.transform3d.basis.x.z;
      Dictionary y;
      y["__godotType"] = "Vector3";
      y["x"] = value.typed.transform3d.basis.y.x;
      y["y"] = value.typed.transform3d.basis.y.y;
      y["z"] = value.typed.transform3d.basis.y.z;
      Dictionary z;
      z["__godotType"] = "Vector3";
      z["x"] = value.typed.transform3d.basis.z.x;
      z["y"] = value.typed.transform3d.basis.z.y;
      z["z"] = value.typed.transform3d.basis.z.z;
      Dictionary basis;
      basis["__godotType"] = "Basis";
      basis["x"] = x;
      basis["y"] = y;
      basis["z"] = z;
      Dictionary origin;
      origin["__godotType"] = "Vector3";
      origin["x"] = value.typed.transform3d.origin.x;
      origin["y"] = value.typed.transform3d.origin.y;
      origin["z"] = value.typed.transform3d.origin.z;
      Dictionary transform;
      transform["__godotType"] = "Transform3D";
      transform["basis"] = basis;
      transform["origin"] = origin;
      return transform;
    }
    case JsBradgeTypedReturnKind::RECT2: {
      Dictionary position;
      position["__godotType"] = "Vector2";
      position["x"] = value.typed.rect2.position.x;
      position["y"] = value.typed.rect2.position.y;
      Dictionary size;
      size["__godotType"] = "Vector2";
      size["x"] = value.typed.rect2.size.x;
      size["y"] = value.typed.rect2.size.y;
      Dictionary rect;
      rect["__godotType"] = "Rect2";
      rect["position"] = position;
      rect["size"] = size;
      return rect;
    }
    case JsBradgeTypedReturnKind::RECT2I: {
      Dictionary position;
      position["__godotType"] = "Vector2i";
      position["x"] = value.typed.rect2i.position.x;
      position["y"] = value.typed.rect2i.position.y;
      Dictionary size;
      size["__godotType"] = "Vector2i";
      size["x"] = value.typed.rect2i.size.x;
      size["y"] = value.typed.rect2i.size.y;
      Dictionary rect;
      rect["__godotType"] = "Rect2i";
      rect["position"] = position;
      rect["size"] = size;
      return rect;
    }
    case JsBradgeTypedReturnKind::AABB: {
      Dictionary position;
      position["__godotType"] = "Vector3";
      position["x"] = value.typed.aabb.position.x;
      position["y"] = value.typed.aabb.position.y;
      position["z"] = value.typed.aabb.position.z;
      Dictionary size;
      size["__godotType"] = "Vector3";
      size["x"] = value.typed.aabb.size.x;
      size["y"] = value.typed.aabb.size.y;
      size["z"] = value.typed.aabb.size.z;
      Dictionary aabb;
      aabb["__godotType"] = "AABB";
      aabb["position"] = position;
      aabb["size"] = size;
      return aabb;
    }
    case JsBradgeTypedReturnKind::COLOR: {
      Dictionary color;
      color["__godotType"] = "Color";
      color["r"] = value.typed.color.r;
      color["g"] = value.typed.color.g;
      color["b"] = value.typed.color.b;
      color["a"] = value.typed.color.a;
      return color;
    }
    case JsBradgeTypedReturnKind::PROJECTION: {
      Dictionary x;
      x["__godotType"] = "Vector4";
      x["x"] = value.typed.projection.x.x;
      x["y"] = value.typed.projection.x.y;
      x["z"] = value.typed.projection.x.z;
      x["w"] = value.typed.projection.x.w;
      Dictionary y;
      y["__godotType"] = "Vector4";
      y["x"] = value.typed.projection.y.x;
      y["y"] = value.typed.projection.y.y;
      y["z"] = value.typed.projection.y.z;
      y["w"] = value.typed.projection.y.w;
      Dictionary z;
      z["__godotType"] = "Vector4";
      z["x"] = value.typed.projection.z.x;
      z["y"] = value.typed.projection.z.y;
      z["z"] = value.typed.projection.z.z;
      z["w"] = value.typed.projection.z.w;
      Dictionary w;
      w["__godotType"] = "Vector4";
      w["x"] = value.typed.projection.w.x;
      w["y"] = value.typed.projection.w.y;
      w["z"] = value.typed.projection.w.z;
      w["w"] = value.typed.projection.w.w;
      Dictionary projection;
      projection["__godotType"] = "Projection";
      projection["x"] = x;
      projection["y"] = y;
      projection["z"] = z;
      projection["w"] = w;
      return projection;
    }
    case JsBradgeTypedReturnKind::RID: {
      Dictionary rid;
      rid["__godotType"] = "RID";
      rid["valid"] = value.typed.rid_value.is_valid();
      return rid;
    }
    case JsBradgeTypedReturnKind::OBJECT_HANDLE: {
      Dictionary object_ref;
      object_ref["__godotType"] = "TypedObjectRef";
      object_ref["typedClassId"] = static_cast<int64_t>(value.typed.object_class_id);
      object_ref["typedObjectHandle"] = static_cast<int64_t>(value.typed.object_handle);
      object_ref["objectHandle"] = static_cast<int64_t>(value.typed.object_handle);
      object_ref["handle"] = static_cast<int64_t>(value.typed.object_handle);
      object_ref["valid"] = value.typed.object_handle != 0;
      return object_ref;
    }
    case JsBradgeTypedReturnKind::VARIANT_SLOW_PATH: {
      NativeGodotVariantCodec codec(&object_store);
      return codec.encode_variant(value.variant_slow_path);
    }
    case JsBradgeTypedReturnKind::NIL:
    default:
      return Variant();
  }
}

Dictionary make_typed_registry_result(
    NativeGodotObjectStore &object_store,
    const String &op,
    const JsBradgeTypedCallResult &call_result,
    const String &not_bound_code) {
  if (call_result.error != JsBradgeTypedError::OK) {
    return make_typed_api_error(op, typed_error_code(call_result.error, not_bound_code), call_result.message);
  }
  return make_typed_api_ok(op, encode_typed_return_value(object_store, call_result.value));
}

int64_t get_typed_signal_argument_count(Object *target, const StringName &signal_name) {
  if (target == nullptr || String(signal_name).is_empty()) {
    return 0;
  }

  const TypedArray<Dictionary> signal_list = target->get_signal_list();
  for (int64_t index = 0; index < signal_list.size(); index += 1) {
    const Dictionary signal_info = signal_list[index];
    if (String(signal_info.get("name", "")) != String(signal_name)) {
      continue;
    }
    const Variant args = signal_info.get("args", Array());
    return args.get_type() == Variant::ARRAY ? int64_t(Array(args).size()) : 0;
  }
  return 0;
}

String typed_signal_callable_cache_key(
    JsBradgeRuntime *runtime,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  return String::num_uint64(reinterpret_cast<uint64_t>(runtime)) +
      "|" +
      String::num_uint64(static_cast<uint64_t>(target->get_instance_id())) +
      "|" +
      String(signal_name) +
      "|" +
      callback_id +
      "|" +
      String::num_int64(argument_count);
}

Callable get_or_create_typed_signal_callable(
    JsBradgeRuntime *runtime,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  const String key = typed_signal_callable_cache_key(runtime, target, signal_name, callback_id, argument_count);
  Callable *cached = typed_signal_callable_cache.getptr(key);
  if (cached != nullptr && !cached->is_null()) {
    return *cached;
  }

  const int64_t clamped_arg_count = argument_count < 0 ? 0 : (argument_count > 4 ? 4 : argument_count);
  const StringName method_name = StringName(String("_on_api_signal_") + String::num_int64(clamped_arg_count));
  const Callable callable = Callable(runtime, method_name).bind(callback_id, String(signal_name));
  typed_signal_callable_cache.insert(key, callable);
  return callable;
}

void clear_typed_signal_callable_cache_for_runtime(JsBradgeRuntime *runtime) {
  const String prefix = String::num_uint64(reinterpret_cast<uint64_t>(runtime)) + "|";
  std::vector<String> keys_to_remove;
  for (const KeyValue<String, Callable> &item : typed_signal_callable_cache) {
    if (item.key.begins_with(prefix)) {
      keys_to_remove.push_back(item.key);
    }
  }
  for (const String &key : keys_to_remove) {
    typed_signal_callable_cache.erase(key);
  }
}

void clear_typed_callable_cache_for_runtime(JsBradgeRuntime *runtime) {
  const String prefix = String::num_uint64(reinterpret_cast<uint64_t>(runtime)) + "|";
  std::vector<String> keys_to_remove;
  for (const KeyValue<String, Callable> &item : typed_callable_cache) {
    if (item.key.begins_with(prefix)) {
      keys_to_remove.push_back(item.key);
    }
  }
  for (const String &key : keys_to_remove) {
    typed_callable_cache.erase(key);
  }
}

String typed_callable_cache_key(JsBradgeRuntime *runtime, const String &callback_id, int64_t argument_count) {
  return String::num_uint64(reinterpret_cast<uint64_t>(runtime)) +
      "|" +
      callback_id +
      "|" +
      String::num_int64(argument_count);
}

Callable make_typed_callable_callback(JsBradgeRuntime *runtime, const String &callback_id, int64_t argument_count) {
  if (runtime == nullptr || callback_id.is_empty()) {
    return Callable();
  }

  const int64_t clamped_arg_count = argument_count < 0 ? 0 : (argument_count > 4 ? 4 : argument_count);
  const String key = typed_callable_cache_key(runtime, callback_id, clamped_arg_count);
  Callable *cached = typed_callable_cache.getptr(key);
  if (cached != nullptr && !cached->is_null()) {
    return *cached;
  }

  const StringName method_name = StringName(String("_on_api_callable_") + String::num_int64(clamped_arg_count));
  const Callable callable = Callable(runtime, method_name).bind(callback_id);
  typed_callable_cache.insert(key, callable);
  return callable;
}

Variant decode_typed_api_argument(JsBradgeRuntime *runtime, NativeGodotVariantCodec &codec, const Variant &raw_arg) {
  if (raw_arg.get_type() == Variant::DICTIONARY) {
    const Dictionary dictionary = raw_arg;
    if (String(dictionary.get("__godotType", "")) == "Callable") {
      const String callback_id = String(dictionary.get("callbackId", ""));
      if (!callback_id.is_empty()) {
        return make_typed_callable_callback(runtime, callback_id, int64_t(dictionary.get("argumentCount", 0)));
      }
    }
  }
  return codec.decode_variant(raw_arg);
}

Callable make_typed_signal_callable(
    JsBradgeRuntime *runtime,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) {
  if (runtime == nullptr || target == nullptr || callback_id.is_empty()) {
    return Callable();
  }

  const int64_t arg_count = argument_count >= 0 ? argument_count : get_typed_signal_argument_count(target, signal_name);
  return get_or_create_typed_signal_callable(runtime, target, signal_name, callback_id, arg_count);
}

JsBradgeTypedError connect_runtime_typed_signal(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message) {
  JsBradgeRuntime *runtime = static_cast<JsBradgeRuntime *>(user_data);
  if (runtime == nullptr) {
    out_message = "Typed signal connector runtime is not available.";
    return JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (target == nullptr) {
    out_message = "Typed signal target object is not valid.";
    return JsBradgeTypedError::JSB_OBJECT_DISPOSED;
  }
  if (callback_id.is_empty()) {
    out_message = "Typed signal callbackId is required.";
    return JsBradgeTypedError::JSB_TYPE_MISMATCH;
  }
  if (argument_count < 0 && !target->has_signal(signal_name)) {
    out_message = "Typed signal was not found on the target object.";
    return JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  }

  const Callable callable = make_typed_signal_callable(runtime, target, signal_name, callback_id, argument_count);
  if (callable.is_null()) {
    out_message = "Typed signal callable is not available.";
    return JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  }
  if (!target->is_connected(signal_name, callable)) {
    const Error error = target->connect(signal_name, callable);
    if (error != OK) {
      out_message = String("Object.connect failed for typed signal: ") + String::num_int64(static_cast<int64_t>(error));
      return JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
    }
  }
  return JsBradgeTypedError::OK;
}
} // namespace

JsBradgeRuntime::JsBradgeRuntime() :
    nodejs_backend("nodejs", "node_dev_backend_not_embedded") {
  typed_binding_registry.set_signal_connector(connect_runtime_typed_signal, this);
  register_generated_godot_typed_bindings(typed_binding_registry);
  register_generated_godot_ptrcall_bindings(typed_binding_registry);
  visit_generated_godot_typed_methods(record_generated_typed_method_name, &typed_method_godot_names);
}
JsBradgeRuntime::~JsBradgeRuntime() {
  dispose_runtime();
}

JsBradgeRuntime::ScriptLanguageDebugSnapshotProvider JsBradgeRuntime::script_language_debug_snapshot_provider = nullptr;
JsBradgeRuntime::ScriptLanguageDebugSnapshotUpdater JsBradgeRuntime::script_language_debug_snapshot_updater = nullptr;
JsBradgeRuntime::ScriptLanguageDebugSnapshotClearer JsBradgeRuntime::script_language_debug_snapshot_clearer = nullptr;

void JsBradgeRuntime::set_script_language_debug_bridge(
    ScriptLanguageDebugSnapshotProvider provider,
    ScriptLanguageDebugSnapshotUpdater updater,
    ScriptLanguageDebugSnapshotClearer clearer) {
  script_language_debug_snapshot_provider = provider;
  script_language_debug_snapshot_updater = updater;
  script_language_debug_snapshot_clearer = clearer;
}

Dictionary JsBradgeRuntime::make_dispatcher_stats() const {
  Dictionary stats;
  stats["dispatcherBackend"] = dispatcher_backend;
  stats["dispatcherContract"] = "native-typed-binding";
  stats["dispatchCount"] = static_cast<int64_t>(dispatch_count);
  stats["failedDispatchCount"] = static_cast<int64_t>(failed_dispatch_count);
  stats["objectStore"] = object_store.get_store_stats();
  return stats;
}

void JsBradgeRuntime::register_builtin_typed_objects() {
  object_store.register_object("Input", Input::get_singleton(), "Input");
  object_store.register_object("Engine", Engine::get_singleton(), "Engine");
  object_store.register_object("ResourceLoader", ResourceLoader::get_singleton(), "ResourceLoader");
}

NativeJsRuntimeBackend &JsBradgeRuntime::runtime_backend() {
  return *active_runtime_backend;
}

const NativeJsRuntimeBackend &JsBradgeRuntime::runtime_backend() const {
  return *active_runtime_backend;
}

String JsBradgeRuntime::normalize_requested_runtime_engine(const Dictionary &options) const {
  String engine = requested_runtime_engine;
  if (options.has("requestedEngine")) {
    engine = String(options["requestedEngine"]);
  }
  if (engine.is_empty()) {
    engine = "quickjs-ng";
  }
  return engine;
}

String JsBradgeRuntime::normalize_native_runtime_platform(const Dictionary &options) const {
  String platform = native_runtime_platform;
  if (options.has("runtimePlatform")) {
    platform = String(options["runtimePlatform"]);
  } else if (options.has("platform")) {
    platform = String(options["platform"]);
  } else if (options.has("targetPlatform")) {
    platform = String(options["targetPlatform"]);
  }
  if (platform.is_empty()) {
    platform = "editor";
  }
  if (platform != "editor" && platform != "windows" && platform != "android" && platform != "ios" && platform != "macos" && platform != "web") {
    return "editor";
  }
  return platform;
}

NativeJsRuntimeBackend *JsBradgeRuntime::select_runtime_backend_instance(const String &engine) {
  if (!runtime_engine_supported_for_platform(native_runtime_platform, engine)) {
    backend_selection_error = "unsupported_native_engine";
    return active_runtime_backend;
  }
  if (engine == "quickjs-ng") {
    backend_selection_error = "";
    return &quickjs;
  }
  if (engine == "v8") {
    backend_selection_error = "";
    return &v8_backend;
  }
  if (engine == "javascriptcore") {
    backend_selection_error = "";
    return &javascriptcore_backend;
  }
  if (engine == "nodejs") {
    backend_selection_error = nodejs_backend.get_error_code();
    backend_selection_error = "native_engine_not_implemented";
    return &nodejs_backend;
  }
  backend_selection_error = "unsupported_native_engine";
  return active_runtime_backend;
}

Array JsBradgeRuntime::available_engines_for_runtime_platform(const String &platform) const {
  Array available_engines;
  available_engines.push_back("quickjs-ng");
  if (platform == "editor") {
    available_engines.push_back("nodejs");
  }
  if (platform == "windows" || platform == "android") {
    available_engines.push_back("v8");
  }
  if (platform == "ios" || platform == "macos") {
    available_engines.push_back("javascriptcore");
  }
  return available_engines;
}

bool JsBradgeRuntime::runtime_engine_supported_for_platform(const String &platform, const String &engine) const {
  Array available_engines = available_engines_for_runtime_platform(platform);
  for (int64_t index = 0; index < available_engines.size(); index += 1) {
    if (String(available_engines[index]) == engine) {
      return true;
    }
  }
  return false;
}

String JsBradgeRuntime::build_gate_for_runtime_backend(const String &platform, const String &engine) const {
  if (engine == "v8") {
    return "test:native-v8-runtime";
  }
  if (engine == "javascriptcore") {
    return "test:native-javascriptcore-runtime";
  }
  if (engine == "nodejs") {
    return "test:node-dev-backend-contract";
  }
  if (platform == "windows") {
    return "test:godot-windows-embedded-export";
  }
  if (platform == "android") {
    return "test:godot-android-embedded-export";
  }
  if (platform == "ios") {
    return "test:godot-ios-embedded-export";
  }
  if (platform == "macos") {
    return "test:godot-macos-embedded-export";
  }
  return "test:godot-editor-commercial-runtime";
}

String JsBradgeRuntime::artifact_kind_for_runtime_backend(const String &platform, const String &engine) const {
  if (engine == "nodejs") {
    return "external-dev-process";
  }
  if (engine == "javascriptcore") {
    return "system-framework";
  }
  if (platform == "android") {
    return "gdextension-shared-object";
  }
  if (platform == "ios") {
    return "gdextension-static-or-framework-library";
  }
  return "gdextension-dynamic-library";
}

String JsBradgeRuntime::target_evidence_gate_for_runtime_backend(const String &platform, const String &engine) const {
  if ((platform == "windows" || platform == "android") && engine == "v8") {
    return "test:native-v8-target-evidence";
  }
  if ((platform == "ios" || platform == "macos") && engine == "javascriptcore") {
    return "test:native-jsc-target-evidence";
  }
  if ((platform == "ios" || platform == "macos") && engine == "quickjs-ng") {
    return "test:native-target-platform-evidence";
  }
  return "";
}

bool JsBradgeRuntime::target_evidence_required_for_runtime_backend(const String &platform, const String &engine) const {
  return !target_evidence_gate_for_runtime_backend(platform, engine).is_empty();
}

bool JsBradgeRuntime::target_evidence_matches_runtime_backend(const Dictionary &manifest, const String &platform, const String &engine) const {
  const String manifest_platform = String(manifest.get("runtimePlatform", manifest.get("platform", "")));
  const String manifest_engine = String(manifest.get("requestedEngine", manifest.get("engine", "")));
  if (!manifest_platform.is_empty() && manifest_platform != platform) {
    return false;
  }
  if (!manifest_engine.is_empty() && manifest_engine != engine) {
    return false;
  }
  return true;
}

bool JsBradgeRuntime::target_evidence_closed_for_runtime_backend(const String &platform, const String &engine, const Dictionary &backend) const {
  if (!target_evidence_required_for_runtime_backend(platform, engine)) {
    return true;
  }
  if (backend.has("targetEvidenceClosed") && bool(Variant(backend["targetEvidenceClosed"]))) {
    return true;
  }
  if (target_evidence_matches_runtime_backend(runtime_selection_options, platform, engine) &&
      runtime_selection_options.has("targetEvidenceClosed") && bool(Variant(runtime_selection_options["targetEvidenceClosed"]))) {
    return true;
  }
  if (runtime_selection_options.has("runtimeBackend") &&
      Variant(runtime_selection_options["runtimeBackend"]).get_type() == Variant::DICTIONARY) {
    Dictionary runtime_backend_options = runtime_selection_options["runtimeBackend"];
    if (target_evidence_matches_runtime_backend(runtime_backend_options, platform, engine) &&
        runtime_backend_options.has("targetEvidenceClosed") && bool(Variant(runtime_backend_options["targetEvidenceClosed"]))) {
      return true;
    }
  }
  if (target_evidence_matches_runtime_backend(loaded_bundle_manifest, platform, engine) &&
      loaded_bundle_manifest.has("targetEvidenceClosed") && bool(Variant(loaded_bundle_manifest["targetEvidenceClosed"]))) {
    return true;
  }
  if (loaded_bundle_manifest.has("runtimeBackend") &&
      Variant(loaded_bundle_manifest["runtimeBackend"]).get_type() == Variant::DICTIONARY) {
    Dictionary runtime_backend_manifest = loaded_bundle_manifest["runtimeBackend"];
    if (target_evidence_matches_runtime_backend(runtime_backend_manifest, platform, engine) &&
        runtime_backend_manifest.has("targetEvidenceClosed") && bool(Variant(runtime_backend_manifest["targetEvidenceClosed"]))) {
      return true;
    }
  }
  return false;
}

String JsBradgeRuntime::target_evidence_status_for_runtime_backend(const String &platform, const String &engine, bool target_evidence_closed) const {
  if (!target_evidence_required_for_runtime_backend(platform, engine)) {
    return "not-required";
  }
  return target_evidence_closed ? String("closed") : String("pending-target-evidence");
}

Dictionary JsBradgeRuntime::make_backend_selection_diagnostic() const {
  Dictionary diagnostic;
  Dictionary backend_for_evidence;
  const bool target_evidence_closed = target_evidence_closed_for_runtime_backend(native_runtime_platform, requested_runtime_engine, backend_for_evidence);
  diagnostic["code"] = backend_selection_error;
  diagnostic["severity"] = "error";
  diagnostic["phase"] = "runtime.backend.select";
  diagnostic["message"] = backend_selection_error == "unsupported_native_engine"
                              ? String("Requested unsupported native JS runtime engine for platform.")
                              : String("Requested native JS runtime engine is not implemented.");
  diagnostic["requestedEngine"] = requested_runtime_engine;
  diagnostic["runtimePlatform"] = native_runtime_platform;
  diagnostic["selectionPolicy"] = "no-fallback";
  diagnostic["fallbackAllowed"] = false;
  diagnostic["fallbackApplied"] = false;
  diagnostic["commercialSelectable"] = false;
  diagnostic["artifactKind"] = artifact_kind_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["buildGate"] = build_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceRequired"] = target_evidence_required_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceClosed"] = target_evidence_closed;
  diagnostic["targetEvidenceGate"] = target_evidence_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  diagnostic["targetEvidenceStatus"] = target_evidence_status_for_runtime_backend(native_runtime_platform, requested_runtime_engine, target_evidence_closed);
  diagnostic["availableEngines"] = available_engines_for_runtime_platform(native_runtime_platform);
  return diagnostic;
}

void JsBradgeRuntime::_bind_methods() {
  ClassDB::bind_method(D_METHOD("initialize_runtime", "options"), &JsBradgeRuntime::initialize_runtime);
  ClassDB::bind_method(D_METHOD("load_bundle_manifest", "manifest"), &JsBradgeRuntime::load_bundle_manifest);
  ClassDB::bind_method(D_METHOD("is_bundle_manifest_loaded", "manifest_path"), &JsBradgeRuntime::is_bundle_manifest_loaded);
  ClassDB::bind_method(D_METHOD("dispatch_behaviour_event", "event"), &JsBradgeRuntime::dispatch_behaviour_event);
  ClassDB::bind_method(D_METHOD("register_ts_instance", "payload"), &JsBradgeRuntime::register_ts_instance);
  ClassDB::bind_method(D_METHOD("call_ts_instance", "event_type", "payload"), &JsBradgeRuntime::call_ts_instance);
  ClassDB::bind_method(D_METHOD("reload_bundle"), &JsBradgeRuntime::reload_bundle);
  ClassDB::bind_method(D_METHOD("get_runtime_snapshot"), &JsBradgeRuntime::get_runtime_snapshot);
  ClassDB::bind_method(D_METHOD("get_runtime_health"), &JsBradgeRuntime::get_runtime_health);
  ClassDB::bind_method(D_METHOD("get_runtime_stability_report"), &JsBradgeRuntime::get_runtime_stability_report);
  ClassDB::bind_method(D_METHOD("get_methodbind_ptrcall_report"), &JsBradgeRuntime::get_methodbind_ptrcall_report);
  ClassDB::bind_method(D_METHOD("run_runtime_gc"), &JsBradgeRuntime::run_runtime_gc);
  ClassDB::bind_method(D_METHOD("debug_snapshot"), &JsBradgeRuntime::debug_snapshot);
  ClassDB::bind_method(D_METHOD("set_debug_breakpoint", "breakpoint"), &JsBradgeRuntime::set_debug_breakpoint);
  ClassDB::bind_method(D_METHOD("clear_debug_breakpoint", "breakpoint"), &JsBradgeRuntime::clear_debug_breakpoint);
  ClassDB::bind_method(D_METHOD("clear_debug_breakpoints"), &JsBradgeRuntime::clear_debug_breakpoints);
  ClassDB::bind_method(D_METHOD("get_debug_protocol_snapshot"), &JsBradgeRuntime::get_debug_protocol_snapshot);
  ClassDB::bind_method(D_METHOD("pause_debugger", "reason"), &JsBradgeRuntime::pause_debugger);
  ClassDB::bind_method(D_METHOD("resume_debugger"), &JsBradgeRuntime::resume_debugger);
  ClassDB::bind_method(D_METHOD("step_debugger"), &JsBradgeRuntime::step_debugger);
  ClassDB::bind_method(D_METHOD("inspect_debug_variables", "query"), &JsBradgeRuntime::inspect_debug_variables);
  ClassDB::bind_method(D_METHOD("evaluate_debug_expression", "query"), &JsBradgeRuntime::evaluate_debug_expression);
  ClassDB::bind_method(D_METHOD("enable_quickjs_vm_debug_hook"), &JsBradgeRuntime::enable_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("disable_quickjs_vm_debug_hook"), &JsBradgeRuntime::disable_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("step_quickjs_vm_debug_hook"), &JsBradgeRuntime::step_quickjs_vm_debug_hook);
  ClassDB::bind_method(D_METHOD("step_quickjs_vm_source_line"), &JsBradgeRuntime::step_quickjs_vm_source_line);
  ClassDB::bind_method(D_METHOD("drain_quickjs_vm_debug_hook_events"), &JsBradgeRuntime::drain_quickjs_vm_debug_hook_events);
  ClassDB::bind_method(D_METHOD("get_script_language_debug_snapshot"), &JsBradgeRuntime::get_script_language_debug_snapshot);
  ClassDB::bind_method(D_METHOD("record_runtime_diagnostic", "diagnostic"), &JsBradgeRuntime::record_runtime_diagnostic);
  ClassDB::bind_method(D_METHOD("get_recent_diagnostics"), &JsBradgeRuntime::get_recent_diagnostics);
  ClassDB::bind_method(D_METHOD("get_recent_console_entries"), &JsBradgeRuntime::get_recent_console_entries);
  ClassDB::bind_method(D_METHOD("dispatch_api_call", "op", "params"), &JsBradgeRuntime::dispatch_api_call);
  ClassDB::bind_method(D_METHOD("prepare_typed_abi_dispatcher", "options"), &JsBradgeRuntime::prepare_typed_abi_dispatcher);
  ClassDB::bind_method(D_METHOD("register_external_object", "handle", "object", "type_hint"), &JsBradgeRuntime::register_external_object, DEFVAL(String()));
  ClassDB::bind_method(D_METHOD("_on_api_signal_0", "callback_id", "signal_name"), &JsBradgeRuntime::_on_api_signal_0);
  ClassDB::bind_method(D_METHOD("_on_api_signal_1", "arg0", "callback_id", "signal_name"), &JsBradgeRuntime::_on_api_signal_1);
  ClassDB::bind_method(D_METHOD("_on_api_signal_2", "arg0", "arg1", "callback_id", "signal_name"), &JsBradgeRuntime::_on_api_signal_2);
  ClassDB::bind_method(D_METHOD("_on_api_signal_3", "arg0", "arg1", "arg2", "callback_id", "signal_name"), &JsBradgeRuntime::_on_api_signal_3);
  ClassDB::bind_method(D_METHOD("_on_api_signal_4", "arg0", "arg1", "arg2", "arg3", "callback_id", "signal_name"), &JsBradgeRuntime::_on_api_signal_4);
  ClassDB::bind_method(D_METHOD("_on_api_callable_0", "callback_id"), &JsBradgeRuntime::_on_api_callable_0);
  ClassDB::bind_method(D_METHOD("_on_api_callable_1", "arg0", "callback_id"), &JsBradgeRuntime::_on_api_callable_1);
  ClassDB::bind_method(D_METHOD("_on_api_callable_2", "arg0", "arg1", "callback_id"), &JsBradgeRuntime::_on_api_callable_2);
  ClassDB::bind_method(D_METHOD("_on_api_callable_3", "arg0", "arg1", "arg2", "callback_id"), &JsBradgeRuntime::_on_api_callable_3);
  ClassDB::bind_method(D_METHOD("_on_api_callable_4", "arg0", "arg1", "arg2", "arg3", "callback_id"), &JsBradgeRuntime::_on_api_callable_4);
  ClassDB::bind_method(D_METHOD("_on_web_typed_abi_dispatch_json", "args"), &JsBradgeRuntime::_on_web_typed_abi_dispatch_json);
  ClassDB::bind_method(
      D_METHOD("record_commercial_script_diagnostic", "diagnostic"),
      &JsBradgeRuntime::record_commercial_script_diagnostic);
  ClassDB::bind_method(D_METHOD("register_script_instance"), &JsBradgeRuntime::register_script_instance);
  ClassDB::bind_method(D_METHOD("unregister_script_instance"), &JsBradgeRuntime::unregister_script_instance);
  ClassDB::bind_method(D_METHOD("dispose_runtime"), &JsBradgeRuntime::dispose_runtime);
}

void JsBradgeRuntime::initialize_runtime(const Dictionary &options) {
  jsbradge_native_trace("initialize_runtime:begin");
  runtime_selection_options = options.duplicate(true);
  requested_runtime_engine = normalize_requested_runtime_engine(options);
  native_runtime_platform = normalize_native_runtime_platform(options);
  dispatcher_backend = String(options.get("dispatcherBackend", default_dispatcher_backend()));
  if (dispatcher_backend != "native-typed-binding" && dispatcher_backend != "native-cpp" && dispatcher_backend != "gd-reference" && dispatcher_backend != "web-wasm-typed-abi") {
    dispatcher_backend = default_dispatcher_backend();
  }
  register_builtin_typed_objects();
  set_process_input(true);
  if (is_host_js_dispatcher()) {
    requested_runtime_engine = String(options.get("requestedEngine", "minigame-host-jsvm"));
    bundle_name = String(options.get("bundleName", "minigame-host"));
    backend_selection_error = "";
    initialized = true;
    ensure_web_typed_abi_dispatcher();
    jsbradge_native_trace("initialize_runtime:host-js-dispatcher");
    return;
  }
  active_runtime_backend = select_runtime_backend_instance(requested_runtime_engine);
  runtime_backend().set_bridge_dispatcher(this);
  if (!backend_selection_error.is_empty()) {
    initialized = false;
    record_diagnostic(make_backend_selection_diagnostic());
    jsbradge_native_trace("initialize_runtime:backend-selection-error");
    return;
  }
  jsbradge_native_trace("initialize_runtime:backend-initialize-before");
  initialized = runtime_backend().initialize();
  jsbradge_native_trace("initialize_runtime:backend-initialize-after");
  install_typed_bindings_if_initialized();
  if (initialized && bool(Variant(options.get("enableQuickJsVmDebugHook", false)))) {
    runtime_backend().enable_debug_hook();
  }
  if (options.has("bundleName")) {
    bundle_name = String(options["bundleName"]);
  }
  jsbradge_native_trace("initialize_runtime:end");
}

bool JsBradgeRuntime::is_bundle_manifest_loaded(const String &manifest_path) const {
  if (!bundle_loaded) {
    return false;
  }
  if (manifest_path.is_empty()) {
    return true;
  }
  return String(loaded_bundle_manifest.get("manifestPath", "")) == manifest_path;
}

void JsBradgeRuntime::prepare_typed_abi_dispatcher(const Dictionary &options) {
  jsbradge_native_trace("prepare_typed_abi_dispatcher:begin");
  runtime_selection_options = options.duplicate(true);
  native_runtime_platform = normalize_native_runtime_platform(options);
  dispatcher_backend = String(options.get("dispatcherBackend", "web-wasm-typed-abi"));
  if (dispatcher_backend != "native-cpp" && dispatcher_backend != "web-wasm-typed-abi") {
    dispatcher_backend = "web-wasm-typed-abi";
  }
  requested_runtime_engine = String(options.get("requestedEngine", "minigame-host-jsvm"));
  bundle_name = String(options.get("bundleName", "minigame-host"));
  backend_selection_error = "";
  register_builtin_typed_objects();
  set_process_input(true);
  initialized = true;
  bundle_loaded = false;
  ensure_web_typed_abi_dispatcher();
  jsbradge_native_trace("prepare_typed_abi_dispatcher:end");
}

void JsBradgeRuntime::_ready() {
  register_builtin_typed_objects();
  ensure_web_typed_abi_dispatcher();
}

String JsBradgeRuntime::_on_web_typed_abi_dispatch_json(const Array &args) {
  if (args.is_empty()) {
    Dictionary error = make_typed_api_error("json", "missing_web_dispatch_json", "Web dispatch JSON payload is missing.");
    return JSON::stringify(error);
  }
  Variant parsed = JSON::parse_string(String(args[0]));
  if (parsed.get_type() != Variant::DICTIONARY) {
    Dictionary error = make_typed_api_error("json", "invalid_json", "Web dispatch JSON payload is invalid.");
    return JSON::stringify(error);
  }
  Dictionary command = parsed;
  const String command_type = String(command.get("type", ""));
  if (command_type != "api_call") {
    Dictionary error = make_typed_api_error(command_type.is_empty() ? String("unknown") : command_type, "unknown_command", "Unknown Web dispatch command.");
    return JSON::stringify(error);
  }
  if (!command.has("payload") || Variant(command["payload"]).get_type() != Variant::DICTIONARY) {
    Dictionary error = make_typed_api_error(command_type, "payload_must_be_dictionary", "Web dispatch payload must be a dictionary.");
    return JSON::stringify(error);
  }
  Dictionary payload = command["payload"];
  const String op = String(payload.get("op", ""));
  Dictionary params;
  if (payload.has("params") && Variant(payload["params"]).get_type() == Variant::DICTIONARY) {
    params = payload["params"];
  }
  Dictionary result = dispatch_api_call(op, params);
  return JSON::stringify(result);
}

void JsBradgeRuntime::ensure_web_typed_abi_dispatcher() {
  if (web_typed_abi_dispatcher_registered) {
    return;
  }
  JavaScriptBridge *bridge = JavaScriptBridge::get_singleton();
  if (bridge == nullptr) {
    return;
  }
  web_dispatch_callback = bridge->create_callback(Callable(this, "_on_web_typed_abi_dispatch_json"));
  const String roots[] = { "window", "globalThis", "GameGlobal" };
  bool registered = false;
  for (const String &root_name : roots) {
    Ref<JavaScriptObject> root = bridge->get_interface(root_name);
    if (!root.is_valid()) {
      continue;
    }
    root->set("__jsbradgeDispatchJson", web_dispatch_callback);
    root->set("__jsbradgeGodotTypedAbiReady", true);
    root->set("__jsbradgeGodotTypedAbiDispatcherBackend", dispatcher_backend);
    registered = true;
  }
  web_typed_abi_dispatcher_registered = registered;
}

void JsBradgeRuntime::emit_web_ts_lifecycle_event(const String &event_type, const Dictionary &payload) {
  ensure_web_typed_abi_dispatcher();
  Ref<JavaScriptObject> receiver_root = find_web_js_root_with_property("__jsbradgeReceiveGodotEvent");
  if (!receiver_root.is_valid()) {
    return;
  }
  Dictionary event;
  event["type"] = event_type;
  event["payload"] = payload.duplicate(true);
  event["timestamp"] = Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : uint64_t(0);
  receiver_root->call("__jsbradgeReceiveGodotEvent", JSON::stringify(event));
}

Dictionary JsBradgeRuntime::register_external_object(const String &handle, Object *object, const String &type_hint) {
  Dictionary object_ref = attach_typed_object_metadata(object_store.register_object(handle, object, type_hint), object);
  if (!bool(Variant(object_ref.get("ok", false)))) {
    Dictionary error;
    error["ok"] = false;
    error["command"] = "typed.object.register_external";
    error["error"] = "external_object_register_failed";
    error["errorCode"] = "external_object_register_failed";
    error["handle"] = handle;
    error["dispatcherBackend"] = dispatcher_backend;
    return error;
  }

  Dictionary result;
  result["ok"] = true;
  result["command"] = "typed.object.register_external";
  result["op"] = "typed.object.register_external";
  result["dispatcherBackend"] = dispatcher_backend;
  result["dispatcherContract"] = "native-typed-binding";
  result["value"] = object_ref;
  return result;
}

Dictionary JsBradgeRuntime::attach_typed_object_metadata(Dictionary ref, Object *object) {
  if (object == nullptr) {
    return ref;
  }
  const uint32_t class_id = jsbradge_typed_class_id_for_object(object);
  const uint64_t object_handle = typed_binding_registry.bind_object(object, class_id, false);
  ref["typedClassId"] = static_cast<int64_t>(class_id);
  ref["typedObjectHandle"] = static_cast<int64_t>(object_handle);
  ref["dispatcherContract"] = "native-typed-binding";
  return ref;
}

Variant JsBradgeRuntime::encode_typed_api_variant(const Variant &value) {
  if (value.get_type() == Variant::OBJECT) {
    Object *object = value;
    if (object == nullptr) {
      return Variant();
    }
    return attach_typed_object_metadata(object_store.register_object(String(), object), object);
  }
  NativeGodotVariantCodec codec(&object_store);
  return codec.encode_variant(value);
}

void JsBradgeRuntime::record_api_signal(const String &callback_id, const String &signal_name, const Array &args) {
  Dictionary payload;
  payload["callbackId"] = callback_id;
  payload["signalName"] = signal_name;
  payload["args"] = args.duplicate(true);

  Dictionary event;
  event["type"] = "godot.signal";
  event["payload"] = payload;
  event["timestampUnixMs"] = int64_t(Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : 0);
  recent_events.push_back(event.duplicate(true));
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }

  if (initialized && bundle_loaded) {
    runtime_backend().call_function("__jsbradgeNativeReceiveGodotEvent", event);
    collect_console_entries();
  }
}

void JsBradgeRuntime::record_api_callable(const String &callback_id, const Array &args) {
  Dictionary payload;
  payload["callbackId"] = callback_id;
  payload["args"] = args.duplicate(true);

  Dictionary event;
  event["type"] = "godot.callable";
  event["payload"] = payload;
  event["timestampUnixMs"] = int64_t(Time::get_singleton() != nullptr ? Time::get_singleton()->get_ticks_msec() : 0);
  recent_events.push_back(event.duplicate(true));
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }

  if (initialized && bundle_loaded) {
    runtime_backend().call_function("__jsbradgeNativeReceiveGodotEvent", event);
    collect_console_entries();
  }
}

void JsBradgeRuntime::_on_api_signal_0(const String &callback_id, const String &signal_name) {
  record_api_signal(callback_id, signal_name, Array());
}

void JsBradgeRuntime::_on_api_signal_1(const Variant &arg0, const String &callback_id, const String &signal_name) {
  Array args;
  args.push_back(arg0);
  record_api_signal(callback_id, signal_name, args);
}

void JsBradgeRuntime::_on_api_signal_2(const Variant &arg0, const Variant &arg1, const String &callback_id, const String &signal_name) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  record_api_signal(callback_id, signal_name, args);
}

void JsBradgeRuntime::_on_api_signal_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id, const String &signal_name) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  record_api_signal(callback_id, signal_name, args);
}

void JsBradgeRuntime::_on_api_signal_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id, const String &signal_name) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  args.push_back(arg3);
  record_api_signal(callback_id, signal_name, args);
}

void JsBradgeRuntime::_on_api_callable_0(const String &callback_id) {
  record_api_callable(callback_id, Array());
}

void JsBradgeRuntime::_on_api_callable_1(const Variant &arg0, const String &callback_id) {
  Array args;
  args.push_back(arg0);
  record_api_callable(callback_id, args);
}

void JsBradgeRuntime::_on_api_callable_2(const Variant &arg0, const Variant &arg1, const String &callback_id) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  record_api_callable(callback_id, args);
}

void JsBradgeRuntime::_on_api_callable_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  record_api_callable(callback_id, args);
}

void JsBradgeRuntime::_on_api_callable_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id) {
  Array args;
  args.push_back(arg0);
  args.push_back(arg1);
  args.push_back(arg2);
  args.push_back(arg3);
  record_api_callable(callback_id, args);
}

void JsBradgeRuntime::_input(const Ref<InputEvent> &event) {
  InputEventMouseButton *mouse_button = Object::cast_to<InputEventMouseButton>(event.ptr());
  if (mouse_button != nullptr) {
    const int64_t button = int64_t(mouse_button->get_button_index());
    if (mouse_button->is_pressed()) {
      increment_input_edge(input_mouse_down_edges, button);
    } else {
      increment_input_edge(input_mouse_up_edges, button);
    }
    return;
  }

  InputEventScreenTouch *screen_touch = Object::cast_to<InputEventScreenTouch>(event.ptr());
  if (screen_touch != nullptr) {
    const int64_t touch_index = int64_t(screen_touch->get_index());
    if (screen_touch->is_pressed()) {
      input_touch_start_edges += 1;
      input_touches[touch_index] = true;
    } else {
      input_touches.erase(touch_index);
    }
  }
}

Dictionary JsBradgeRuntime::load_bundle_manifest(const Dictionary &manifest) {
  jsbradge_native_trace("load_bundle_manifest:begin");
  loaded_bundle_manifest = manifest.duplicate(true);
  requested_runtime_engine = normalize_requested_runtime_engine(manifest);
  native_runtime_platform = normalize_native_runtime_platform(manifest);
  dispatcher_backend = String(manifest.get("dispatcherBackend", default_dispatcher_backend()));
  if (dispatcher_backend != "native-typed-binding" && dispatcher_backend != "native-cpp" && dispatcher_backend != "gd-reference" && dispatcher_backend != "web-wasm-typed-abi") {
    dispatcher_backend = default_dispatcher_backend();
  }
  register_builtin_typed_objects();
  set_process_input(true);
  if (is_host_js_dispatcher()) {
    requested_runtime_engine = String(manifest.get("requestedEngine", "minigame-host-jsvm"));
    native_runtime_platform = String(manifest.get("runtimePlatform", native_runtime_platform));
    backend_selection_error = "";
    initialized = true;
    bundle_loaded = true;
    if (manifest.has("name")) {
      bundle_name = String(manifest["name"]);
    }
    ensure_web_typed_abi_dispatcher();
    Dictionary result;
    result["ok"] = true;
    result["manifestPath"] = String(manifest.get("manifestPath", ""));
    result["backend"] = select_runtime_backend();
    result["dispatcherBackend"] = dispatcher_backend;
    result["runtimeKind"] = "minigame-host";
    jsbradge_native_trace("load_bundle_manifest:host-js-dispatcher");
    return result;
  }
  active_runtime_backend = select_runtime_backend_instance(requested_runtime_engine);
  runtime_backend().set_bridge_dispatcher(this);
  if (!backend_selection_error.is_empty()) {
    initialized = false;
    bundle_loaded = false;
    record_diagnostic(make_backend_selection_diagnostic());

    Dictionary result;
    result["ok"] = false;
    result["errorCode"] = backend_selection_error;
    result["requestedEngine"] = requested_runtime_engine;
    result["runtimePlatform"] = native_runtime_platform;
    result["selectionPolicy"] = "no-fallback";
    result["fallbackAllowed"] = false;
    result["fallbackApplied"] = false;
    result["backend"] = select_runtime_backend();
    jsbradge_native_trace("load_bundle_manifest:backend-selection-error");
    return result;
  }
  jsbradge_native_trace("load_bundle_manifest:backend-initialize-before");
  initialized = runtime_backend().initialize();
  jsbradge_native_trace("load_bundle_manifest:backend-initialize-after");
  install_typed_bindings_if_initialized();
  if (initialized && bool(Variant(manifest.get("enableQuickJsVmDebugHook", false)))) {
    runtime_backend().enable_debug_hook();
  }
  runtime_backend().clear_source_maps();
  if (manifest.has("name")) {
    bundle_name = String(manifest["name"]);
  }
  const String bootstrap =
      "globalThis.__jsbradgeNativeRuntimeReady = true;"
      "globalThis.__jsbradgeNativeBundleManifest = globalThis.__jsbradgeNativeBundleManifest || {};"
      "globalThis.__jsbradgeNativeInstances = globalThis.__jsbradgeNativeInstances || {};"
      "globalThis.__jsbradgeNativeRegisterInstance = function(payload) {"
      "  const className = payload && payload.className;"
      "  const Ctor = globalThis[className];"
      "  if (typeof Ctor !== 'function') return { ok:false, errorCode:'ts_class_constructor_missing', className: className || '' };"
      "  globalThis.__jsbradgeNativeInstances[payload.handle] = new Ctor();"
      "  return { ok:true, className };"
      "};"
      "globalThis.__jsbradgeNativeDebugState = globalThis.__jsbradgeNativeDebugState || { breakpoints: [] };"
      "globalThis.__jsbradgeNativeDebugInspect = function(payload) {"
      "  const instances = globalThis.__jsbradgeNativeInstances || {};"
      "  const handle = payload && payload.handle;"
      "  const instance = instances[handle];"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const variables = {};"
      "  const variableTree = [];"
      "  Object.keys(instance).forEach(function(key) {"
      "    const value = instance[key];"
      "    if (typeof value === 'function') return;"
      "    let inspected = value;"
      "    try { JSON.stringify(value); } catch (_) { inspected = String(value); }"
      "    variables[key] = inspected;"
      "    variableTree.push({ name:key, kind:Array.isArray(inspected) ? 'array' : typeof inspected, value:inspected });"
      "  });"
      "  const locals = {"
      "    handle: handle || '',"
      "    className: payload.className || '',"
      "    sourcePath: payload.sourcePath || '',"
      "    eventType: payload.eventType || payload.type || ''"
      "  };"
      "  return { ok:true, handle, className: payload.className || '', variables, locals, members:variables, variableTree };"
      "};"
      "globalThis.__jsbradgeNativeDebugEvaluate = function(payload) {"
      "  const expression = String(payload && payload.expression || '').trim();"
      "  if (!expression) return { ok:false, errorCode:'debug_expression_empty', readOnly:true, sideEffectsAllowed:false };"
      "  if (expression.length > 512) return { ok:false, errorCode:'debug_expression_too_long', readOnly:true, sideEffectsAllowed:false };"
      "  const sideEffectPattern = /(^|[^=!<>])=(?!=)|\\+\\+|--|\\bdelete\\b|\\bnew\\b|\\bfunction\\b|=>|\\bawait\\b|\\bimport\\b|\\bwhile\\b|\\bfor\\b|\\bthrow\\b|\\btry\\b|\\bcatch\\b/;"
      "  const callPattern = /(^|[^A-Za-z0-9_$])(?!Number\\s*\\(|String\\s*\\(|Boolean\\s*\\(|Math\\.[A-Za-z_$][\\w$]*\\s*\\()[A-Za-z_$][\\w$\\.]*\\s*\\(/;"
      "  if (sideEffectPattern.test(expression) || callPattern.test(expression)) {"
      "    return { ok:false, errorCode:'debug_expression_side_effect_rejected', expression, readOnly:true, sideEffectsAllowed:false };"
      "  }"
      "  const inspect = globalThis.__jsbradgeNativeDebugInspect(payload);"
      "  if (!inspect || inspect.ok === false) return inspect || { ok:false, errorCode:'debug_expression_inspect_failed', readOnly:true, sideEffectsAllowed:false };"
      "  const variables = Object.assign({}, inspect.variables || {});"
      "  const locals = Object.assign({}, inspect.locals || {});"
      "  const instances = globalThis.__jsbradgeNativeInstances || {};"
      "  const instance = instances[payload && payload.handle];"
      "  try {"
      "    const evaluator = Function('variables', 'locals', 'instance', 'with (locals) { with (variables) { return (' + expression + '); } }');"
      "    const value = evaluator.call(instance, variables, locals, instance);"
      "    let inspected = value;"
      "    try { JSON.stringify(value); } catch (_) { inspected = String(value); }"
      "    return { ok:true, expression, value: inspected === undefined ? null : inspected, kind: Array.isArray(inspected) ? 'array' : typeof inspected, readOnly:true, sideEffectsAllowed:false, variableCompleteness: inspect.variableCompleteness || 'ts-instance-snapshot' };"
      "  } catch (error) {"
      "    return { ok:false, errorCode:'debug_expression_evaluation_failed', expression, message: String(error && error.message || error), readOnly:true, sideEffectsAllowed:false };"
      "  }"
      "};"
      "globalThis.__jsbradgeNativeDebugProbe = function(probe) {"
      "  const state = globalThis.__jsbradgeNativeDebugState || {};"
      "  const event = globalThis.__jsbradgeNativeActiveEvent || {};"
      "  const payload = event.payload || {};"
      "  const breakpoints = Array.isArray(state.breakpoints) ? state.breakpoints : [];"
      "  for (let index = 0; index < breakpoints.length; index += 1) {"
      "    const breakpoint = breakpoints[index] || {};"
      "    if (breakpoint.enabled === false || breakpoint.probeRequired !== true) continue;"
      "    if (String(breakpoint.sourcePath || breakpoint.path || '') !== String(probe.sourcePath || payload.sourcePath || '')) continue;"
      "    if (Number(breakpoint.line || 0) > 0 && Number(breakpoint.line || 0) !== Number(probe.line || 0)) continue;"
      "    if (String(breakpoint.eventType || '') && String(breakpoint.eventType || '') !== String(event.type || '')) continue;"
      "    const hit = Object.assign({}, breakpoint, {"
      "      code: 'debugger_source_line_probe_pause',"
      "      eventType: String(event.type || ''),"
      "      sourcePath: String(probe.sourcePath || payload.sourcePath || ''),"
      "      sourceMapIdentity: String(probe.sourceMapIdentity || probe.sourcePath || payload.sourcePath || ''),"
      "      line: Number(probe.line || breakpoint.line || 0),"
      "      column: Number(probe.column || breakpoint.column || 0),"
      "      handle: String(payload.handle || ''),"
      "      functionName: String(probe.functionName || ''),"
      "      sourceLineBreakpoint: true,"
      "      instrumentation: 'source-line-probe',"
      "      pauseOnHit: breakpoint.pauseOnHit !== false,"
      "      timestampUnixMs: Date.now ? Date.now() : 0"
      "    });"
      "    const error = new Error('JsBradge debugger source line probe pause.');"
      "    error.__jsbradgeDebuggerPause = true;"
      "    error.debugHit = hit;"
      "    throw error;"
      "  }"
      "  return { ok:true, skipped:true };"
      "};"
      "globalThis.__jsbradgeNativeDispatch = function(event) {"
      "  const instances = globalThis.__jsbradgeNativeInstances || {};"
      "  const payload = event && event.payload || {};"
      "  const handle = payload.handle;"
      "  const instance = instances[handle];"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const type = event && event.type || '';"
      "  const method = type === 'godot.behaviour.start' ? 'start' :"
      "    type === 'godot.behaviour.update' ? 'update' :"
      "    type === 'godot.behaviour.physics_update' ? 'physicsUpdate' :"
      "    type === 'godot.behaviour.input' ? 'input' :"
      "    type === 'godot.behaviour.debug_probe' ? 'throwDiagnosticsProbe' :"
      "    type === 'godot.behaviour.dispose' ? 'dispose' : '';"
      "  if (!method || typeof instance[method] !== 'function') return { ok:true, skipped:true, method };"
      "  globalThis.__jsbradgeNativeActiveEvent = event;"
      "  try {"
      "    const value = instance[method](payload);"
      "    return { ok:true, method, value: value === undefined ? null : value };"
      "  } catch (error) {"
      "    if (error && error.__jsbradgeDebuggerPause) {"
      "      return { ok:true, paused:true, errorCode:'debugger_source_line_probe_pause', method, debugHit:error.debugHit || {} };"
      "    }"
      "    throw error;"
      "  } finally {"
      "    globalThis.__jsbradgeNativeActiveEvent = null;"
      "  }"
      "};"
      "globalThis.__jsbradgeNativeDispatchTypedLifecycle = function(payload) {"
      "  const instances = globalThis.__jsbradgeNativeInstances || {};"
      "  const handle = payload && payload.handle;"
      "  const instance = instances[handle];"
      "  if (!instance) return { ok:false, errorCode:'ts_instance_missing', handle: handle || '' };"
      "  const methodId = Number(payload && payload.methodId || 0);"
      "  const args = Array.isArray(payload && payload.args) ? payload.args : [];"
      "  const method = methodId === 1 ? '_ready' :"
      "    methodId === 2 ? '_process' :"
      "    methodId === 3 ? '_physics_process' :"
      "    methodId === 4 ? '_input' : '';"
      "  const legacyMethod = methodId === 1 ? 'start' :"
      "    methodId === 2 ? 'update' :"
      "    methodId === 3 ? 'physicsUpdate' :"
      "    methodId === 4 ? 'input' :"
      "    methodId === 5 ? 'dispose' : '';"
      "  const selected = method && typeof instance[method] === 'function' ? method : legacyMethod;"
      "  const legacyContext = Object.assign({}, payload || {});"
      "  if (legacyMethod === 'update' || legacyMethod === 'physicsUpdate') legacyContext.delta = Number(args[0] === undefined ? (legacyContext.delta || 0) : args[0]);"
      "  if (legacyMethod === 'input') legacyContext.input = args[0] === undefined ? (legacyContext.input || null) : args[0];"
      "  const legacyArgs = legacyMethod === 'start' || legacyMethod === 'update' || legacyMethod === 'physicsUpdate' || legacyMethod === 'input' ? [legacyContext] : [];"
      "  if (!selected || typeof instance[selected] !== 'function') return { ok:true, skipped:true, methodId: methodId };"
      "  globalThis.__jsbradgeNativeActiveEvent = { type: payload && payload.eventType || '', payload: payload || {} };"
      "  try {"
      "    const value = instance[selected].apply(instance, selected === method ? args : legacyArgs);"
      "    return { ok:true, method:selected, value: value === undefined ? null : value };"
      "  } catch (error) {"
      "    if (error && error.__jsbradgeDebuggerPause) {"
      "      return { ok:true, paused:true, errorCode:'debugger_source_line_probe_pause', method:selected, debugHit:error.debugHit || {} };"
      "    }"
      "    throw error;"
      "  } finally {"
      "    globalThis.__jsbradgeNativeActiveEvent = null;"
      "  }"
      "};";
  jsbradge_native_trace("load_bundle_manifest:evaluate-bootstrap-before");
  runtime_backend().evaluate(bootstrap, "jsbradge-native-bootstrap.js");
  jsbradge_native_trace("load_bundle_manifest:evaluate-bootstrap-after");
  const String puerts_host_bootstrap =
      "globalThis.__jsbradgeNativeRecordedEvents = globalThis.__jsbradgeNativeRecordedEvents || [];"
      "globalThis.__jsbradgeNativeReceiveGodotEvent = globalThis.__jsbradgeNativeReceiveGodotEvent || function(event) {"
      "  globalThis.__jsbradgeNativeRecordedEvents.push(event);"
      "  const host = globalThis.__jsbradgeNativeBehaviourHost;"
      "  if (host && typeof host.receiveEvent === 'function') return host.receiveEvent(event);"
      "  if (host && host.apiClient && typeof host.apiClient.handleSignalEvent === 'function' && event && event.type === 'godot.signal') {"
      "    return host.apiClient.handleSignalEvent(event.payload || {});"
      "  }"
      "  return { ok:true, stored:true };"
      "};"
      "globalThis.__jsbradgeNativeTimers = globalThis.__jsbradgeNativeTimers || { nextId: 1, callbacks: {} };"
      "globalThis.__jsbradgeNativeBridgeCallJson = globalThis.__jsbradgeNativeBridgeCallJson || function() {"
      "  return { ok:false, errorCode:'native_bridge_callback_missing', message:'Native bridge callback is not installed.' };"
      "};"
      "globalThis.__jsbradgeNativeBridge = globalThis.__jsbradgeNativeBridge || {"
      "  call: function(op, params) {"
      "    const response = globalThis.__jsbradgeNativeBridgeCallJson(JSON.stringify({ op: op, params: params || {} }));"
      "    if (!response || response.ok === false) {"
      "      const detail = response && response.message ? response.message : response && response.errorCode ? response.errorCode : 'native_bridge_call_failed';"
      "      let paramText = '';"
      "      try { paramText = JSON.stringify(params || {}); } catch (_) { paramText = '[unserializable]'; }"
      "      const error = new Error(String(op || 'unknown') + ':' + String(detail) + ':' + paramText);"
      "      error.op = op;"
      "      error.params = params || {};"
      "      error.response = response || null;"
      "      throw error;"
      "    }"
      "    return response.value === undefined ? null : response.value;"
      "  }"
      "};"
      "globalThis.__jsbradgeNativeBehaviourContext = globalThis.__jsbradgeNativeBehaviourContext || {"
      "  bridge: globalThis.__jsbradgeNativeBridge,"
      "  now: function() { return Date.now ? Date.now() : 0; },"
      "  setTimeout: function(callback, ms) {"
      "    const id = globalThis.__jsbradgeNativeTimers.nextId++;"
      "    globalThis.__jsbradgeNativeTimers.callbacks[id] = { callback: callback, dueAt: (Date.now ? Date.now() : 0) + Number(ms || 0) };"
      "    return id;"
      "  },"
      "  recordEvent: function(type, detail) {"
      "    const event = { type: String(type || ''), detail: detail === undefined ? null : detail, timestamp: Date.now ? Date.now() : 0 };"
      "    globalThis.__jsbradgeNativeRecordedEvents.push(event);"
      "    if (globalThis.console && typeof console.log === 'function') console.log(type, detail === undefined ? '' : detail);"
      "  }"
      "};"
      "globalThis.__jsbradgeNativePumpTimers = function() {"
      "  const timers = globalThis.__jsbradgeNativeTimers;"
      "  const callbacks = timers && timers.callbacks || {};"
      "  const now = Date.now ? Date.now() : 0;"
      "  Object.keys(callbacks).forEach(function(id) {"
      "    const timer = callbacks[id];"
      "    if (!timer || Number(timer.dueAt || 0) > now) return;"
      "    delete callbacks[id];"
      "    if (typeof timer.callback === 'function') timer.callback();"
      "  });"
      "};"
      "globalThis.__jsbradgeNativeAwaitSync = function(value) {"
      "  if (value && typeof value.then === 'function') {"
      "    const promiseKind = typeof Promise === 'function' ? 'Promise' : 'thenable';"
      "    const box = { ok:true, pending:true, value:null };"
      "    box.promiseKind = promiseKind;"
      "    value.then(function(resolved) { box.pending = false; box.value = resolved === undefined ? null : resolved; },"
      "      function(error) { box.pending = false; box.ok = false; box.errorCode = 'native_promise_rejected'; box.message = String(error && error.message || error); });"
      "    return box;"
      "  }"
      "  return { ok:true, pending:false, value: value === undefined ? null : value };"
      "};"
      "globalThis.__jsbradgeNativeNormalizeModuleId = function(request, parent) {"
      "  let id = String(request || '').replace(/\\\\/g, '/');"
      "  if (id.startsWith('./') || id.startsWith('../')) {"
      "    const base = parent ? String(parent).replace(/\\\\/g, '/').split('/').slice(0, -1) : [];"
      "    for (const part of id.split('/')) {"
      "      if (!part || part === '.') continue;"
      "      if (part === '..') base.pop(); else base.push(part);"
      "    }"
      "    id = base.join('/');"
      "  }"
      "  return id.endsWith('.js') ? id : id + '.js';"
      "};"
      "globalThis.__jsbradgeNativeInstallCommonJsBundle = function(moduleSources, manifest) {"
      "  const sources = moduleSources || {};"
      "  const cache = {};"
      "  const normalize = globalThis.__jsbradgeNativeNormalizeModuleId;"
      "  function load(request, parent) {"
      "    const id = normalize(request, parent || '');"
      "    if (cache[id]) return cache[id].exports;"
      "    const source = sources[id] || sources[id.replace(/\\.js$/, '')];"
      "    if (typeof source !== 'string') throw new Error('native_module_missing:' + id);"
      "    const module = { id: id, exports: {} };"
      "    cache[id] = module;"
      "    const localRequire = function(child) { return load(child, id); };"
      "    const fn = Function('require', 'module', 'exports', source + '\\n//# sourceURL=' + id);"
      "    fn(localRequire, module, module.exports);"
      "    return module.exports;"
      "  }"
      "  const entry = String((manifest && manifest.entry) || 'entry.js');"
      "  const entryModule = load(entry, '');"
      "  globalThis.__jsbradgeNativeModuleCache = cache;"
      "  globalThis.__jsbradgeNativeEntryModule = entryModule;"
      "  if (entryModule && typeof entryModule.createGodotJsBehaviourHost === 'function') {"
      "    globalThis.__jsbradgeNativeBehaviourHost = entryModule.createGodotJsBehaviourHost("
      "      globalThis.__jsbradgeNativeBridge,"
      "      globalThis.__jsbradgeNativeBehaviourContext"
      "    );"
      "  }"
      "  return { ok:true, entry: entry, hasBehaviourHost: !!globalThis.__jsbradgeNativeBehaviourHost };"
      "};"
      "globalThis.__jsbradgeNativeLegacyDispatch = globalThis.__jsbradgeNativeDispatch;"
      "globalThis.__jsbradgeNativeDispatch = function(event) {"
      "  const host = globalThis.__jsbradgeNativeBehaviourHost;"
      "  if (typeof globalThis.__jsbradgeNativePumpTimers === 'function') globalThis.__jsbradgeNativePumpTimers();"
      "  if (host && typeof host.dispatchEvent === 'function') {"
      "    const dispatchResult = globalThis.__jsbradgeNativeAwaitSync(host.dispatchEvent(event));"
      "    if (typeof globalThis.__jsbradgeNativePumpTimers === 'function') globalThis.__jsbradgeNativePumpTimers();"
      "    return dispatchResult;"
      "  }"
      "  return globalThis.__jsbradgeNativeLegacyDispatch(event);"
      "};"
      "globalThis.__jsbradgeNativeLegacyDispatchTypedLifecycle = globalThis.__jsbradgeNativeDispatchTypedLifecycle;"
      "globalThis.__jsbradgeNativeDispatchTypedLifecycle = function(payload) {"
      "  const host = globalThis.__jsbradgeNativeBehaviourHost;"
      "  if (typeof globalThis.__jsbradgeNativePumpTimers === 'function') globalThis.__jsbradgeNativePumpTimers();"
      "  if (host && typeof host.dispatchTypedLifecycle === 'function') {"
      "    const args = Array.isArray(payload && payload.args) ? payload.args : [];"
      "    const dispatchResult = globalThis.__jsbradgeNativeAwaitSync(host.dispatchTypedLifecycle("
      "      String(payload && payload.handle || ''),"
      "      Number(payload && payload.methodId || 0),"
      "      args,"
      "      payload || {}"
      "    ));"
      "    if (typeof globalThis.__jsbradgeNativePumpTimers === 'function') globalThis.__jsbradgeNativePumpTimers();"
      "    return dispatchResult;"
      "  }"
      "  if (typeof globalThis.__jsbradgeNativeLegacyDispatchTypedLifecycle === 'function') {"
      "    return globalThis.__jsbradgeNativeLegacyDispatchTypedLifecycle(payload);"
      "  }"
      "  return { ok:false, errorCode:'typed_lifecycle_dispatcher_missing' };"
      "};";
  jsbradge_native_trace("load_bundle_manifest:evaluate-host-bootstrap-before");
  runtime_backend().evaluate(puerts_host_bootstrap, "jsbradge-native-puerts-host-bootstrap.js");
  jsbradge_native_trace("load_bundle_manifest:evaluate-host-bootstrap-after");
  collect_console_entries();

  const String manifest_path = String(manifest.get("manifestPath", ""));
  if (!manifest_path.is_empty()) {
    Ref<FileAccess> manifest_file = FileAccess::open(manifest_path, FileAccess::READ);
    if (manifest_file.is_valid()) {
      Variant parsed_manifest = JSON::parse_string(manifest_file->get_as_text());
      if (parsed_manifest.get_type() == Variant::DICTIONARY) {
        Dictionary parsed_dictionary = parsed_manifest;
        loaded_bundle_manifest = parsed_dictionary.duplicate(true);
        loaded_bundle_manifest["manifestPath"] = manifest_path;
        if (parsed_dictionary.has("name")) {
          bundle_name = String(parsed_dictionary["name"]);
        }
        load_source_maps_from_manifest(parsed_dictionary, manifest_path);
        const String entry = String(parsed_dictionary.get("entry", "entry.js"));
        Dictionary module_sources;
        if (parsed_dictionary.has("modules") && Variant(parsed_dictionary["modules"]).get_type() == Variant::ARRAY) {
          Array modules = parsed_dictionary["modules"];
          for (int64_t module_index = 0; module_index < modules.size(); module_index += 1) {
            const String module_path = String(modules[module_index]);
            if (module_path.is_empty()) {
              continue;
            }
            const String resolved_module_path = manifest_path.get_base_dir().path_join(module_path);
            Ref<FileAccess> module_file = FileAccess::open(resolved_module_path, FileAccess::READ);
            if (!module_file.is_valid()) {
              Dictionary diagnostic;
              diagnostic["code"] = "bundle_module_missing";
              diagnostic["severity"] = "error";
              diagnostic["phase"] = "bundle.load";
              diagnostic["message"] = "Bundle module file cannot be opened.";
              diagnostic["sourcePath"] = resolved_module_path;
              diagnostic["module"] = module_path;
              record_diagnostic(diagnostic);
              continue;
            }
            module_sources[module_path] = module_file->get_as_text();
            if (module_path.ends_with(".js")) {
              module_sources[module_path.trim_suffix(".js")] = module_sources[module_path];
            }
          }
        }
        if (!module_sources.is_empty()) {
          runtime_backend().set_global_json("__jsbradgeNativeModuleSources", module_sources);
          runtime_backend().set_global_json("__jsbradgeNativeBundleManifest", parsed_dictionary);
          jsbradge_native_trace("load_bundle_manifest:install-commonjs-before");
          runtime_backend().evaluate(
              "__jsbradgeNativeInstallCommonJsBundle(__jsbradgeNativeModuleSources, __jsbradgeNativeBundleManifest);",
              "jsbradge-native-install-commonjs-bundle.js");
          jsbradge_native_trace("load_bundle_manifest:install-commonjs-after");
          collect_console_entries();
        } else {
          const String entry_path = manifest_path.get_base_dir().path_join(entry);
          Ref<FileAccess> entry_file = FileAccess::open(entry_path, FileAccess::READ);
          if (entry_file.is_valid()) {
            jsbradge_native_trace("load_bundle_manifest:evaluate-entry-before");
            runtime_backend().evaluate(entry_file->get_as_text(), entry_path);
            jsbradge_native_trace("load_bundle_manifest:evaluate-entry-after");
            collect_console_entries();
          } else {
            Dictionary diagnostic;
            diagnostic["code"] = "bundle_entry_missing";
            diagnostic["severity"] = "error";
            diagnostic["phase"] = "bundle.load";
            diagnostic["message"] = "Bundle entry file cannot be opened.";
            diagnostic["sourcePath"] = entry_path;
            record_diagnostic(diagnostic);
          }
        }
      }
    } else {
      Dictionary diagnostic;
      diagnostic["code"] = "bundle_manifest_missing";
      diagnostic["severity"] = "error";
      diagnostic["phase"] = "bundle.load";
      diagnostic["message"] = "Bundle manifest cannot be opened.";
      diagnostic["sourcePath"] = manifest_path;
      record_diagnostic(diagnostic);
    }
  } else {
    load_source_maps_from_manifest(manifest, "");
  }

  bundle_loaded = true;
  sample_runtime_memory();
  Dictionary result;
  result["ok"] = true;
  result["bundleName"] = bundle_name;
  result["runtimeContract"] = String(manifest.get("runtimeContract", "jsbradge-jsenv-v1"));
  jsbradge_native_trace("load_bundle_manifest:end");
  return result;
}

Dictionary JsBradgeRuntime::dispatch_behaviour_event(const Dictionary &event) {
  const uint64_t started = Time::get_singleton()->get_ticks_usec();
  dispatch_count += 1;
  recent_events.push_back(event);
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }

  Dictionary payload;
  if (event.has("payload") && Variant(event["payload"]).get_type() == Variant::DICTIONARY) {
    payload = event["payload"];
  }
  const String event_type = String(event.get("type", ""));

  Dictionary debug_hit = check_debug_breakpoint_hit(event_type, payload);
  if (!debug_hit.is_empty()) {
    const bool should_pause = bool(Variant(debug_hit.get("pauseOnHit", false))) || debug_step_mode;
    debug_step_mode = false;
    if (should_pause) {
      Dictionary paused_result = make_debugger_paused_event(event_type, payload, debug_hit);
      const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
      Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
      recent_dispatch_results.push_back(dispatchResult);
      while (recent_dispatch_results.size() > 200) {
        recent_dispatch_results.remove_at(0);
      }
      sample_runtime_memory();
      return dispatchResult;
    }
  } else if (debug_step_mode) {
    Dictionary step_hit;
    step_hit["code"] = "debugger_step_boundary";
    step_hit["eventType"] = event_type;
    step_hit["sourcePath"] = String(payload.get("sourcePath", ""));
    step_hit["handle"] = String(payload.get("handle", ""));
    step_hit["pauseOnHit"] = true;
    recent_debug_hits.push_back(step_hit);
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    debug_step_mode = false;
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, step_hit);
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push_back(dispatchResult);
    while (recent_dispatch_results.size() > 200) {
      recent_dispatch_results.remove_at(0);
    }
    sample_runtime_memory();
    return dispatchResult;
  }

  if (debugger_paused) {
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, debug_pause_reason);
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push_back(dispatchResult);
    while (recent_dispatch_results.size() > 200) {
      recent_dispatch_results.remove_at(0);
    }
    sample_runtime_memory();
    return dispatchResult;
  }

  Dictionary js_result = call_ts_instance(event_type, payload);
  collect_console_entries();
  const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
  if (bool(Variant(js_result.get("ok", true))) &&
      js_result.has("value") &&
      Variant(js_result["value"]).get_type() == Variant::DICTIONARY) {
    Dictionary value = js_result["value"];
    if (bool(Variant(value.get("paused", false)))) {
      Dictionary probe_hit = value.get("debugHit", Dictionary());
      if (probe_hit.is_empty()) {
        probe_hit["code"] = "debugger_source_line_probe_pause";
        probe_hit["eventType"] = event_type;
        probe_hit["sourcePath"] = String(payload.get("sourcePath", ""));
        probe_hit["handle"] = String(payload.get("handle", ""));
        probe_hit["pauseOnHit"] = true;
        probe_hit["sourceLineBreakpoint"] = true;
        probe_hit["instrumentation"] = "source-line-probe";
      }
      recent_debug_hits.push_back(probe_hit.duplicate(true));
      while (recent_debug_hits.size() > 200) {
        recent_debug_hits.remove_at(0);
      }
      Dictionary paused_result = make_debugger_paused_event(event_type, payload, probe_hit);
      Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
      recent_dispatch_results.push_back(dispatchResult);
      while (recent_dispatch_results.size() > 200) {
        recent_dispatch_results.remove_at(0);
      }
      sample_runtime_memory();
      return dispatchResult;
    }
  }
  Dictionary vm_pause = runtime_backend().get_last_debug_hook_pause();
  if (!vm_pause.is_empty()) {
    Dictionary vm_error = runtime_backend().get_last_error();
    runtime_backend().clear_last_debug_hook_pause();
    Dictionary vm_hit = vm_pause.duplicate(true);
    vm_hit["code"] = String(vm_hit.get("code", "debugger_quickjs_vm_pause"));
    vm_hit["eventType"] = event_type;
    vm_hit["sourcePath"] = String(payload.get("sourcePath", ""));
    vm_hit["generatedSourcePath"] = String(vm_hit.get("filename", ""));
    vm_hit["handle"] = String(payload.get("handle", ""));
    vm_hit["pauseOnHit"] = true;
    vm_hit["quickjsVmDebugHook"] = true;
    if (vm_error.has("stackFrames") && Variant(vm_error["stackFrames"]).get_type() == Variant::ARRAY) {
      Array stack_frames = vm_error["stackFrames"];
      if (!stack_frames.is_empty()) {
        vm_hit["callStack"] = stack_frames.duplicate(true);
        vm_hit["callStackCompleteness"] = "quickjs-exception-stack";
        vm_hit["exceptionMessage"] = String(vm_error.get("message", ""));
      }
    }
    recent_debug_hits.push_back(vm_hit.duplicate(true));
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    Dictionary paused_result = make_debugger_paused_event(event_type, payload, vm_hit);
    Dictionary dispatchResult = make_dispatch_ok(event_type, payload, paused_result, duration);
    recent_dispatch_results.push_back(dispatchResult);
    while (recent_dispatch_results.size() > 200) {
      recent_dispatch_results.remove_at(0);
    }
    sample_runtime_memory();
    return dispatchResult;
  }
  Dictionary dispatchResult = make_dispatch_ok(event_type, payload, js_result, duration);
  recent_dispatch_results.push_back(dispatchResult);
  while (recent_dispatch_results.size() > 200) {
    recent_dispatch_results.remove_at(0);
  }
  const bool js_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
  if (!js_ok) {
    failed_dispatch_count += 1;
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.dispatch.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "dispatch_failed")));
    diagnostic["sourcePath"] = String(payload.get("sourcePath", ""));
    diagnostic["className"] = String(payload.get("className", ""));
    diagnostic["eventType"] = event_type;
    diagnostic["line"] = int64_t(js_result.get("line", 0));
    diagnostic["column"] = int64_t(js_result.get("column", 0));
    diagnostic["stack"] = String(js_result.get("stack", ""));
    diagnostic["stackFrames"] = js_result.get("stackFrames", Array());
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return dispatchResult;
}

Dictionary JsBradgeRuntime::register_ts_instance(const Dictionary &payload) {
  const String handle = String(payload.get("handle", ""));
  const String class_name = String(payload.get("className", ""));
  if (handle.is_empty() || class_name.is_empty()) {
    return make_dispatch_error("ts_instance_metadata_invalid", "TS instance handle or className is missing.", payload);
  }

  Dictionary record;
  record["handle"] = handle;
  record["className"] = class_name;
  record["manifestPath"] = String(payload.get("manifestPath", ""));
  record["sourcePath"] = String(payload.get("sourcePath", ""));
  record["owner"] = String(payload.get("owner", ""));
  record["nodePath"] = String(payload.get("nodePath", ""));
  record["object"] = payload.get("object", Dictionary());
  if (payload.has("sourceMemberLines") && Variant(payload["sourceMemberLines"]).get_type() == Variant::DICTIONARY) {
    Dictionary source_member_lines = payload["sourceMemberLines"];
    record["sourceMemberLines"] = source_member_lines.duplicate(true);
  }
  script_records[handle] = record;

  if (is_host_js_dispatcher()) {
    Dictionary result;
    result["ok"] = true;
    result["status"] = "registered";
    result["handle"] = handle;
    result["className"] = class_name;
    result["dispatcherBackend"] = dispatcher_backend;
    result["runtimeKind"] = "minigame-host";
    return result;
  }

  Dictionary result = runtime_backend().call_function("__jsbradgeNativeRegisterInstance", payload);
  const bool registered = !result.has("ok") || bool(Variant(result["ok"]));
  if (!registered) {
    record_diagnostic(make_dispatch_error(String(result.get("errorCode", "ts_instance_register_failed")), "Failed to register TS instance.", payload));
  }
  return result;
}

Dictionary JsBradgeRuntime::call_ts_instance(const String &event_type, const Dictionary &payload) {
  if (!bundle_loaded) {
    return make_dispatch_error("bundle_not_loaded", "Bundle manifest has not been loaded.", payload);
  }
  runtime_backend().set_global_json("__jsbradgeNativeDebugState", make_debug_probe_state(event_type, payload));
  Dictionary event;
  event["type"] = event_type;
  event["payload"] = payload.duplicate(true);
  runtime_backend().reset_debug_hook_turn_state();
  return runtime_backend().call_function("__jsbradgeNativeDispatch", event);
}

Dictionary JsBradgeRuntime::call_typed_lifecycle(const String &instance_handle, uint32_t method_id, const Variant **args, int arg_count) {
  Array typed_args;
  if (args != nullptr && arg_count > 0) {
    for (int index = 0; index < arg_count; index += 1) {
      typed_args.push_back(args[index] != nullptr ? *args[index] : Variant());
    }
  }
  return call_typed_lifecycle(instance_handle, static_cast<int64_t>(method_id), typed_args);
}

Dictionary JsBradgeRuntime::call_typed_lifecycle(const String &instance_handle, int64_t method_id, const Array &args) {
  const uint64_t started = Time::get_singleton()->get_ticks_usec();
  const String event_type = lifecycle_event_type_for_method_id(static_cast<uint32_t>(method_id));
  dispatch_count += 1;

  Dictionary payload;
  if (script_records.has(instance_handle) && Variant(script_records[instance_handle]).get_type() == Variant::DICTIONARY) {
    Dictionary record = script_records[instance_handle];
    payload = record.duplicate(true);
  }
  payload["handle"] = instance_handle;
  payload["methodId"] = method_id;
  payload["eventType"] = event_type;
  payload["args"] = args.duplicate(true);

  Dictionary event;
  event["type"] = event_type;
  event["typedLifecycleMethodId"] = method_id;
  event["payload"] = payload.duplicate(true);
  recent_events.push_back(event);
  while (recent_events.size() > 200) {
    recent_events.remove_at(0);
  }

  if (!bundle_loaded) {
    failed_dispatch_count += 1;
    return make_dispatch_error("bundle_not_loaded", "Bundle manifest has not been loaded.", payload);
  }

  if (is_host_js_dispatcher()) {
    if (method_id == 2 && args.size() > 0) {
      payload["delta"] = args[0];
    } else if (method_id == 3 && args.size() > 0) {
      payload["delta"] = args[0];
    } else if (method_id == 4 && args.size() > 0) {
      payload["event"] = args[0];
    }
    emit_web_ts_lifecycle_event(event_type, payload);
    Dictionary js_result;
    js_result["ok"] = true;
    js_result["status"] = "dispatched";
    js_result["dispatcherBackend"] = dispatcher_backend;
    js_result["runtimeKind"] = "minigame-host";
    const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
    Dictionary dispatch_result = make_dispatch_ok(event_type, payload, js_result, duration);
    recent_dispatch_results.push_back(dispatch_result);
    while (recent_dispatch_results.size() > 200) {
      recent_dispatch_results.remove_at(0);
    }
    return dispatch_result;
  }

  runtime_backend().set_global_json("__jsbradgeNativeDebugState", make_debug_probe_state(event_type, payload));
  runtime_backend().reset_debug_hook_turn_state();
  Dictionary js_result = runtime_backend().call_function("__jsbradgeNativeDispatchTypedLifecycle", payload);
  collect_console_entries();

  const uint64_t duration = Time::get_singleton()->get_ticks_usec() - started;
  Dictionary dispatch_result = make_dispatch_ok(event_type, payload, js_result, duration);
  recent_dispatch_results.push_back(dispatch_result);
  while (recent_dispatch_results.size() > 200) {
    recent_dispatch_results.remove_at(0);
  }

  const bool js_ok = !js_result.has("ok") || bool(Variant(js_result["ok"]));
  if (!js_ok) {
    failed_dispatch_count += 1;
    Dictionary diagnostic;
    diagnostic["code"] = "runtime.typed_lifecycle.exception";
    diagnostic["severity"] = "error";
    diagnostic["phase"] = "dispatch";
    diagnostic["message"] = String(js_result.get("message", js_result.get("errorCode", "typed_lifecycle_dispatch_failed")));
    diagnostic["sourcePath"] = String(payload.get("sourcePath", ""));
    diagnostic["className"] = String(payload.get("className", ""));
    diagnostic["eventType"] = event_type;
    diagnostic["methodId"] = method_id;
    record_runtime_diagnostic(diagnostic);
  }
  sample_runtime_memory();
  return dispatch_result;
}

Dictionary JsBradgeRuntime::reload_bundle() {
  Dictionary manifest = loaded_bundle_manifest.duplicate(true);
  if (manifest.is_empty()) {
    return make_dispatch_error("bundle_manifest_missing", "Cannot reload without a loaded manifest.", Dictionary());
  }
  const uint64_t previous_reload_count = reload_count;
  const uint64_t previous_gc_run_count = gc_run_count;
  const uint64_t previous_last_gc_unix_ms = last_gc_unix_ms;
  const uint64_t previous_memory_sample_count = memory_sample_count;
  const uint64_t previous_peak_memory_used_size = peak_memory_used_size;
  const uint64_t previous_peak_malloc_size = peak_malloc_size;
  const Dictionary previous_last_memory_sample = last_memory_sample.duplicate(true);
  dispose_runtime();
  reload_count = previous_reload_count + 1;
  gc_run_count = previous_gc_run_count;
  last_gc_unix_ms = previous_last_gc_unix_ms;
  memory_sample_count = previous_memory_sample_count;
  peak_memory_used_size = previous_peak_memory_used_size;
  peak_malloc_size = previous_peak_malloc_size;
  last_memory_sample = previous_last_memory_sample.duplicate(true);
  initialized = runtime_backend().initialize();
  install_typed_bindings_if_initialized();
  Dictionary load_result = load_bundle_manifest(manifest);
  const bool load_ok = !load_result.has("ok") || bool(Variant(load_result["ok"]));
  if (!load_ok) {
    return load_result;
  }
  Dictionary result;
  result["ok"] = true;
  result["code"] = "runtime.backend.reload";
  result["bundleName"] = bundle_name;
  result["engine"] = "quickjs-ng";
  last_reload_unix_ms = Time::get_singleton()->get_ticks_msec();
  return result;
}

Dictionary JsBradgeRuntime::get_runtime_snapshot() const {
  Dictionary snapshot;
  snapshot["backend"] = select_runtime_backend();
  snapshot["initialized"] = initialized;
  snapshot["bundleName"] = bundle_name;
  snapshot["instanceCount"] = instance_count;
  snapshot["recentEvents"] = recent_events.duplicate(true);
  snapshot["recentDispatchResults"] = recent_dispatch_results.duplicate(true);
  snapshot["recentDiagnostics"] = recent_diagnostics.duplicate(true);
  snapshot["recentConsoleEntries"] = recent_console_entries.duplicate(true);
  snapshot["commercialScriptDiagnostics"] = commercial_script_diagnostics.duplicate(true);
  snapshot["loadedBundleManifest"] = loaded_bundle_manifest.duplicate(true);
  snapshot["scriptRecords"] = script_records.duplicate(true);
  snapshot["debugBreakpoints"] = debug_breakpoints.duplicate(true);
  snapshot["recentDebugHits"] = recent_debug_hits.duplicate(true);
  snapshot["debuggerPaused"] = debugger_paused;
  snapshot["stepMode"] = debug_step_mode;
  snapshot["pauseReason"] = debug_pause_reason.duplicate(true);
  snapshot["dispatcherBackend"] = dispatcher_backend;
  snapshot["dispatcherStats"] = make_dispatcher_stats();
  snapshot["gdReferenceAvailable"] = resolve_bridge_runtime() != nullptr;
  Dictionary quickjs_stats = runtime_backend().get_runtime_stats();
  snapshot["quickjsVmDebugHook"] = quickjs_stats.get("quickjsVmDebugHook", Dictionary());
  return snapshot;
}

Dictionary JsBradgeRuntime::debug_snapshot() const {
  return get_runtime_snapshot();
}

Dictionary JsBradgeRuntime::set_debug_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_breakpoint_key(breakpoint);
  Dictionary normalized = breakpoint.duplicate(true);
  normalized["key"] = key;
  normalized["enabled"] = bool(Variant(normalized.get("enabled", true)));
  normalized["normalizedHitCondition"] = normalize_debug_hit_condition(normalized);
  if (!normalized.has("hitCount")) {
    normalized["hitCount"] = int64_t(0);
  }
  debug_breakpoints[key] = normalized;
  if (bool(Variant(normalized.get("vmHookRequired", false)))) {
    normalized = runtime_backend().resolve_source_location_to_generated(normalized);
    normalized["hitCondition"] = int64_t(normalized.get("normalizedHitCondition", 0));
    normalized["sourcePath"] = String(normalized.get("generatedSourcePath", normalized.get("sourcePath", "")));
    runtime_backend().set_debug_hook_breakpoint(normalized);
  }
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["breakpoint"] = normalized;
  return result;
}

Dictionary JsBradgeRuntime::clear_debug_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_breakpoint_key(breakpoint);
  const bool existed = debug_breakpoints.has(key);
  if (existed) {
    debug_breakpoints.erase(key);
  }
  if (bool(Variant(breakpoint.get("vmHookRequired", false))) || breakpoint.has("generatedSourcePath")) {
    Dictionary normalized = runtime_backend().resolve_source_location_to_generated(breakpoint);
    runtime_backend().clear_debug_hook_breakpoint(normalized);
  }
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["existed"] = existed;
  return result;
}

void JsBradgeRuntime::clear_debug_breakpoints() {
  debug_breakpoints.clear();
  runtime_backend().clear_debug_hook_breakpoints();
}

Dictionary JsBradgeRuntime::get_debug_protocol_snapshot() const {
  Dictionary snapshot;
  snapshot["protocolVersion"] = "jsbradge-debug-v1";
  snapshot["backend"] = select_runtime_backend();
  snapshot["breakpoints"] = debug_breakpoints.duplicate(true);
  snapshot["recentDiagnostics"] = recent_diagnostics.duplicate(true);
  snapshot["recentConsoleEntries"] = recent_console_entries.duplicate(true);
  snapshot["runtimeHealth"] = get_runtime_health();
  snapshot["scriptRecords"] = script_records.duplicate(true);
  snapshot["recentDebugHits"] = recent_debug_hits.duplicate(true);
  snapshot["debuggerPaused"] = debugger_paused;
  snapshot["stepMode"] = debug_step_mode;
  snapshot["pauseReason"] = debug_pause_reason.duplicate(true);
  Dictionary quickjs_stats = runtime_backend().get_runtime_stats();
  snapshot["quickjsVmDebugHook"] = quickjs_stats.get("quickjsVmDebugHook", Dictionary());
  return snapshot;
}

Dictionary JsBradgeRuntime::pause_debugger(const Dictionary &reason) {
  debugger_paused = true;
  debug_step_mode = false;
  debug_pause_reason = reason.duplicate(true);
  if (!debug_pause_reason.has("code")) {
    debug_pause_reason["code"] = "debugger_manual_pause";
  }
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["pauseReason"] = debug_pause_reason.duplicate(true);
  return result;
}

Dictionary JsBradgeRuntime::resume_debugger() {
  debugger_paused = false;
  debug_step_mode = false;
  runtime_backend().clear_debug_hook_pause_state();
  Dictionary previous_reason = debug_pause_reason.duplicate(true);
  debug_pause_reason.clear();
  if (script_language_debug_snapshot_clearer != nullptr) {
    script_language_debug_snapshot_clearer();
  }
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["previousPauseReason"] = previous_reason;
  return result;
}

Dictionary JsBradgeRuntime::step_debugger() {
  debugger_paused = false;
  debug_step_mode = true;
  Dictionary previous_reason = debug_pause_reason.duplicate(true);
  debug_pause_reason.clear();
  Dictionary result;
  result["ok"] = true;
  result["debuggerPaused"] = debugger_paused;
  result["stepMode"] = debug_step_mode;
  result["previousPauseReason"] = previous_reason;
  return result;
}

Dictionary JsBradgeRuntime::inspect_debug_variables(const Dictionary &query) {
  Dictionary payload = query.duplicate(true);
  if (!payload.has("className")) {
    const String handle = String(payload.get("handle", ""));
    if (script_records.has(handle)) {
      Dictionary record = script_records[handle];
      payload["className"] = String(record.get("className", ""));
      if (!payload.has("sourcePath")) {
        payload["sourcePath"] = String(record.get("sourcePath", ""));
      }
      if (!payload.has("sourceMemberLines") && record.has("sourceMemberLines")) {
        Dictionary source_member_lines = record["sourceMemberLines"];
        payload["sourceMemberLines"] = source_member_lines.duplicate(true);
      }
    }
  }
  Dictionary result = runtime_backend().call_function("__jsbradgeNativeDebugInspect", payload);
  const bool ok = !result.has("ok") || bool(Variant(result["ok"]));
  if (ok && result.has("value") && Variant(result["value"]).get_type() == Variant::DICTIONARY) {
    result = result["value"];
  }
  if (ok) {
    if (!result.has("variables") || Variant(result["variables"]).get_type() != Variant::DICTIONARY) {
      Dictionary variables;
      result["variables"] = variables;
    }
    Dictionary variables = result["variables"];
    if (!result.has("members") || Variant(result["members"]).get_type() != Variant::DICTIONARY) {
      result["members"] = variables.duplicate(true);
    }
    if (!result.has("locals") || Variant(result["locals"]).get_type() != Variant::DICTIONARY) {
      Dictionary locals;
      locals["handle"] = String(payload.get("handle", ""));
      locals["className"] = String(payload.get("className", ""));
      locals["sourcePath"] = String(payload.get("sourcePath", ""));
      locals["eventType"] = String(payload.get("eventType", payload.get("type", "")));
      result["locals"] = locals;
    }
    if (!result.has("variableTree") || Variant(result["variableTree"]).get_type() != Variant::ARRAY) {
      Array variable_tree;
      Array keys = variables.keys();
      for (int64_t index = 0; index < keys.size(); index += 1) {
        const Variant key = keys[index];
        Dictionary entry;
        entry["name"] = String(key);
        entry["kind"] = Variant::get_type_name(variables[key].get_type());
        entry["value"] = variables[key];
        variable_tree.push_back(entry);
      }
      result["variableTree"] = variable_tree;
    }
    if (!result.has("variableCompleteness")) {
      result["variableCompleteness"] = "ts-instance-snapshot";
    }
    if (!result.has("vmLocalVariables")) {
      result["vmLocalVariables"] = "unavailable";
    }
    return result;
  }
  return result;
}

Dictionary JsBradgeRuntime::evaluate_debug_expression(const Dictionary &query) {
  Dictionary payload = query.duplicate(true);
  if (!payload.has("className")) {
    const String handle = String(payload.get("handle", ""));
    if (script_records.has(handle)) {
      Dictionary record = script_records[handle];
      payload["className"] = String(record.get("className", ""));
      if (!payload.has("sourcePath")) {
        payload["sourcePath"] = String(record.get("sourcePath", ""));
      }
      if (!payload.has("sourceMemberLines") && record.has("sourceMemberLines")) {
        Dictionary source_member_lines = record["sourceMemberLines"];
        payload["sourceMemberLines"] = source_member_lines.duplicate(true);
      }
    }
  }
  Dictionary result = runtime_backend().call_function("__jsbradgeNativeDebugEvaluate", payload);
  const bool ok = !result.has("ok") || bool(Variant(result["ok"]));
  if (ok && result.has("value") && Variant(result["value"]).get_type() == Variant::DICTIONARY) {
    result = result["value"];
  }
  if (!result.has("expression")) {
    result["expression"] = String(payload.get("expression", ""));
  }
  result["readOnly"] = true;
  result["sideEffectsAllowed"] = false;
  if (!result.has("debugProtocolFeature")) {
    result["debugProtocolFeature"] = "watch-expression-readonly-evaluate";
  }
  return result;
}

Dictionary JsBradgeRuntime::enable_quickjs_vm_debug_hook() {
  if (!initialized) {
    initialized = runtime_backend().initialize();
    install_typed_bindings_if_initialized();
  }
  return runtime_backend().enable_debug_hook();
}

Dictionary JsBradgeRuntime::disable_quickjs_vm_debug_hook() {
  return runtime_backend().disable_debug_hook();
}

Dictionary JsBradgeRuntime::step_quickjs_vm_debug_hook() {
  debugger_paused = false;
  debug_step_mode = false;
  debug_pause_reason.clear();
  return runtime_backend().step_debug_hook();
}

Dictionary JsBradgeRuntime::step_quickjs_vm_source_line() {
  Dictionary result = runtime_backend().step_debug_hook_source_line(debug_pause_reason);
  debugger_paused = false;
  debug_step_mode = false;
  debug_pause_reason.clear();
  return result;
}

Array JsBradgeRuntime::drain_quickjs_vm_debug_hook_events() {
  return runtime_backend().drain_debug_hook_events();
}

Dictionary JsBradgeRuntime::get_script_language_debug_snapshot() const {
  if (script_language_debug_snapshot_provider == nullptr) {
    return Dictionary();
  }
  return script_language_debug_snapshot_provider();
}

Dictionary JsBradgeRuntime::get_runtime_health() const {
  Dictionary health;
  health["initialized"] = initialized;
  health["bundleLoaded"] = bundle_loaded;
  health["bundleName"] = bundle_name;
  health["dispatchCount"] = int64_t(dispatch_count);
  health["failedDispatchCount"] = int64_t(failed_dispatch_count);
  health["lastReloadUnixMs"] = int64_t(last_reload_unix_ms);
  health["reloadCount"] = int64_t(reload_count);
  health["gcRunCount"] = int64_t(gc_run_count);
  health["lastGcUnixMs"] = int64_t(last_gc_unix_ms);
  health["quickjs"] = runtime_backend().get_runtime_stats();
  health["dispatcherBackend"] = dispatcher_backend;
  health["dispatcherStats"] = make_dispatcher_stats();
  health["gdReferenceAvailable"] = resolve_bridge_runtime() != nullptr;
  return health;
}

Dictionary JsBradgeRuntime::get_runtime_stability_report() const {
  Dictionary report;
  report["stabilitySchemaVersion"] = "jsbradge-runtime-stability-v1";
  report["backend"] = select_runtime_backend();
  report["health"] = get_runtime_health();
  report["dispatchCount"] = int64_t(dispatch_count);
  report["failedDispatchCount"] = int64_t(failed_dispatch_count);
  report["reloadCount"] = int64_t(reload_count);
  report["gcRunCount"] = int64_t(gc_run_count);
  report["memorySampleCount"] = int64_t(memory_sample_count);
  report["lastMemorySample"] = last_memory_sample.duplicate(true);
  report["peakMemoryUsedSize"] = int64_t(peak_memory_used_size);
  report["peakMallocSize"] = int64_t(peak_malloc_size);
  report["lastReloadUnixMs"] = int64_t(last_reload_unix_ms);
  report["lastGcUnixMs"] = int64_t(last_gc_unix_ms);
  report["recentEventCount"] = int64_t(recent_events.size());
  report["recentDispatchResultCount"] = int64_t(recent_dispatch_results.size());
  report["recentDiagnosticCount"] = int64_t(recent_diagnostics.size());
  report["recentConsoleEntryCount"] = int64_t(recent_console_entries.size());
  report["eventCapacity"] = int64_t(200);
  report["dispatchResultCapacity"] = int64_t(200);
  report["diagnosticCapacity"] = int64_t(200);
  report["consoleCapacity"] = int64_t(200);
  report["initialized"] = initialized;
  report["bundleLoaded"] = bundle_loaded;
  report["lastError"] = runtime_backend().get_last_error();
  return report;
}

Dictionary JsBradgeRuntime::get_methodbind_ptrcall_report() const {
  return typed_binding_registry.get_methodbind_ptrcall_report();
}

void JsBradgeRuntime::run_runtime_gc() {
  runtime_backend().run_gc();
  gc_run_count += 1;
  last_gc_unix_ms = Time::get_singleton()->get_ticks_msec();
  sample_runtime_memory();
}

void JsBradgeRuntime::record_commercial_script_diagnostic(const Dictionary &diagnostic) {
  commercial_script_diagnostics.push_back(diagnostic);
  while (commercial_script_diagnostics.size() > 200) {
    commercial_script_diagnostics.remove_at(0);
  }
}

void JsBradgeRuntime::record_runtime_diagnostic(const Dictionary &diagnostic) {
  Dictionary normalized = diagnostic.duplicate(true);
  normalized["diagnosticSchemaVersion"] = "jsbradge-diagnostic-v1";
  if (!normalized.has("severity")) {
    normalized["severity"] = "error";
  }
  if (!normalized.has("sourceMapIdentity")) {
    normalized["sourceMapIdentity"] = String(normalized.get("sourcePath", ""));
  }
  record_diagnostic(normalized);
}

Array JsBradgeRuntime::get_recent_diagnostics() const {
  return recent_diagnostics.duplicate(true);
}

Array JsBradgeRuntime::get_recent_console_entries() {
  collect_console_entries();
  return recent_console_entries.duplicate(true);
}

void JsBradgeRuntime::sample_runtime_memory() {
  Dictionary memory = runtime_backend().get_memory_usage();
  if (!bool(Variant(memory.get("available", false)))) {
    return;
  }
  last_memory_sample = memory.duplicate(true);
  memory_sample_count += 1;
  const uint64_t memory_used_size = uint64_t(int64_t(memory.get("memoryUsedSize", 0)));
  const uint64_t malloc_size = uint64_t(int64_t(memory.get("mallocSize", 0)));
  if (memory_used_size > peak_memory_used_size) {
    peak_memory_used_size = memory_used_size;
  }
  if (malloc_size > peak_malloc_size) {
    peak_malloc_size = malloc_size;
  }
}

void JsBradgeRuntime::register_script_instance() {
  instance_count += 1;
}

void JsBradgeRuntime::unregister_script_instance() {
  if (instance_count > 0) {
    instance_count -= 1;
  }
}

void JsBradgeRuntime::dispose_runtime() {
  dispose_typed_bindings_if_installed();
  clear_typed_signal_callable_cache_for_runtime(this);
  clear_typed_callable_cache_for_runtime(this);
  runtime_backend().dispose();
  initialized = false;
  bundle_name = "";
  instance_count = 0;
  bundle_loaded = false;
  recent_events.clear();
  recent_dispatch_results.clear();
  recent_diagnostics.clear();
  recent_console_entries.clear();
  recent_debug_hits.clear();
  commercial_script_diagnostics.clear();
  loaded_bundle_manifest.clear();
  script_records.clear();
  debug_breakpoints.clear();
  debug_pause_reason.clear();
  requested_runtime_engine = "quickjs-ng";
  native_runtime_platform = "editor";
  dispatcher_backend = "native-typed-binding";
  backend_selection_error = "";
  object_store.clear();
  input_mouse_down_edges.clear();
  input_mouse_up_edges.clear();
  input_touches.clear();
  input_touch_start_edges = 0;
  debugger_paused = false;
  debug_step_mode = false;
  dispatch_count = 0;
  failed_dispatch_count = 0;
  reload_count = 0;
  gc_run_count = 0;
  last_gc_unix_ms = 0;
  last_reload_unix_ms = 0;
  memory_sample_count = 0;
  peak_memory_used_size = 0;
  peak_malloc_size = 0;
  last_memory_sample.clear();
  if (script_language_debug_snapshot_clearer != nullptr) {
    script_language_debug_snapshot_clearer();
  }
}

Dictionary JsBradgeRuntime::make_dispatch_error(const String &code, const String &message, const Dictionary &payload) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["error"] = code;
  error["message"] = message;
  error["payload"] = payload.duplicate(true);
  error["lastError"] = runtime_backend().get_last_error();
  return error;
}

Dictionary JsBradgeRuntime::make_dispatch_ok(const String &event_type, const Dictionary &payload, const Dictionary &js_result, uint64_t duration_usec) const {
  Dictionary result;
  result["ok"] = js_result.has("ok") ? bool(Variant(js_result["ok"])) : true;
  result["eventType"] = event_type;
  result["handle"] = String(payload.get("handle", ""));
  result["dispatchResult"] = js_result.duplicate(true);
  result["jsResult"] = js_result.duplicate(true);
  result["durationMs"] = double(duration_usec) / 1000.0;
  result["lastError"] = runtime_backend().get_last_error();
  return result;
}

String JsBradgeRuntime::default_dispatcher_backend() const {
#if defined(WEB_ENABLED)
  return "web-wasm-typed-abi";
#else
  return "native-typed-binding";
#endif
}

bool JsBradgeRuntime::is_host_js_dispatcher() const {
  return dispatcher_backend == "web-wasm-typed-abi";
}

Dictionary JsBradgeRuntime::select_runtime_backend() const {
  if (dispatcher_backend == "web-wasm-typed-abi") {
    Dictionary backend;
    backend["id"] = "web-minigame-host-jsvm";
    backend["kind"] = "minigame-host";
    backend["platform"] = native_runtime_platform;
    backend["engine"] = "minigame-host-jsvm";
    backend["requestedEngine"] = requested_runtime_engine;
    Array available_engines;
    available_engines.push_back("wechat-jsvm");
    available_engines.push_back("douyin-jsvm");
    backend["availableEngines"] = available_engines;
    backend["implemented"] = true;
    backend["active"] = true;
    backend["selectionStatus"] = "dispatcher-only";
    backend["selectionPolicy"] = "host-jsvm-no-embedded-engine";
    backend["commercialSelectable"] = true;
    backend["artifactKind"] = "web-gdextension-side-module";
    backend["buildGate"] = "test:minigame-typed-abi";
    backend["targetEvidenceRequired"] = false;
    backend["targetEvidenceClosed"] = true;
    backend["targetEvidenceGate"] = "";
    backend["targetEvidenceStatus"] = "not-required";
    backend["fallbackAllowed"] = false;
    backend["fallbackApplied"] = false;
    backend["embeddedJsEngineIncluded"] = false;
    backend["runtimeContract"] = "jsbradge-typed-abi-v1";
    backend["dispatcherBackend"] = dispatcher_backend;
    return backend;
  }

  Array available_engines = available_engines_for_runtime_platform(native_runtime_platform);
  const String selected_engine = backend_selection_error.is_empty() ? requested_runtime_engine : requested_runtime_engine;

  Dictionary backend = runtime_backend().get_backend_descriptor();
  const bool backend_implemented = bool(Variant(backend.get("implemented", backend_selection_error.is_empty())));
  const bool backend_commercial_selectable = bool(Variant(backend.get("commercialSelectable", backend_selection_error.is_empty())));
  const bool target_evidence_closed = target_evidence_closed_for_runtime_backend(native_runtime_platform, requested_runtime_engine, backend);
  backend["id"] = String(native_runtime_platform) + String("-") + selected_engine;
  backend["kind"] = "native-embedded";
  backend["platform"] = native_runtime_platform;
  backend["engine"] = backend_selection_error.is_empty() ? requested_runtime_engine : selected_engine;
  backend["requestedEngine"] = requested_runtime_engine;
  backend["runtimePlatform"] = native_runtime_platform;
  backend["availableEngines"] = available_engines;
  backend["implemented"] = backend_implemented;
  backend["active"] = bool(Variant(backend.get("active", backend_selection_error.is_empty())));
  backend["selectionStatus"] = String(backend.get("selectionStatus", backend_selection_error.is_empty() ? String("selected") : backend_selection_error));
  backend["selectionPolicy"] = String(backend.get("selectionPolicy", "no-fallback"));
  backend["commercialSelectable"] = backend_commercial_selectable && target_evidence_closed && backend_selection_error.is_empty();
  backend["artifactKind"] = artifact_kind_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["buildGate"] = build_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceRequired"] = target_evidence_required_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceClosed"] = target_evidence_closed;
  backend["targetEvidenceGate"] = target_evidence_gate_for_runtime_backend(native_runtime_platform, requested_runtime_engine);
  backend["targetEvidenceStatus"] = target_evidence_status_for_runtime_backend(native_runtime_platform, requested_runtime_engine, target_evidence_closed);
  backend["fallbackAllowed"] = false;
  backend["fallbackApplied"] = false;
  backend["embeddedJsEngineIncluded"] = bool(Variant(backend.get("embeddedJsEngineIncluded", backend_selection_error.is_empty())));
  backend["runtimeContract"] = String(backend.get("runtimeContract", "jsbradge-jsenv-v1"));
  if (!backend_selection_error.is_empty()) {
    backend["errorCode"] = backend_selection_error;
  }
  return backend;
}

void JsBradgeRuntime::install_typed_bindings_if_initialized() {
  if (!initialized) {
    return;
  }
  if (typed_bindings_installed && typed_bindings_backend == active_runtime_backend) {
    return;
  }
  dispose_typed_bindings_if_installed();
  runtime_backend().install_typed_godot_bindings(&typed_binding_registry);
  typed_bindings_installed = true;
  typed_bindings_backend = active_runtime_backend;
}

void JsBradgeRuntime::dispose_typed_bindings_if_installed() {
  if (!typed_bindings_installed) {
    return;
  }
  if (typed_bindings_backend == nullptr || typed_bindings_backend == active_runtime_backend) {
    runtime_backend().dispose_typed_godot_bindings(&typed_binding_registry);
  } else {
    typed_bindings_backend->dispose_typed_godot_bindings(&typed_binding_registry);
  }
  typed_bindings_installed = false;
  typed_bindings_backend = nullptr;
}

Node *JsBradgeRuntime::resolve_bridge_runtime() const {
  Node *parent = get_parent();
  if (parent == nullptr) {
    return nullptr;
  }
  Node *bridge = parent->get_node_or_null(NodePath("BridgeRuntime"));
  if (bridge != nullptr) {
    return bridge;
  }
  return parent->get_node_or_null(NodePath("../BridgeRuntime"));
}

Dictionary JsBradgeRuntime::dispatch_api_call(const String &op, const Dictionary &params) {
  if (op == "typed.object.call") {
    return dispatch_typed_object_call(params);
  }
  if (op == "typed.object.set") {
    return dispatch_typed_object_set(params);
  }
  if (op == "typed.object.get") {
    return dispatch_typed_object_get(params);
  }
  if (op == "typed.utility.call") {
    return dispatch_typed_utility_call(params);
  }
  if (op == "typed.builtin.call") {
    return dispatch_typed_builtin_call(params);
  }
  if (op == "typed.input.call") {
    return dispatch_typed_input_call(params);
  }

  if (dispatcher_backend == "gd-reference") {
    Dictionary payload;
    payload["op"] = op;
    payload["params"] = params.duplicate(true);

    Dictionary command;
    command["type"] = "api_call";
    command["payload"] = payload;

    Node *bridge = resolve_bridge_runtime();
    if (bridge == nullptr || !bridge->has_method("dispatch")) {
      Dictionary error;
      error["ok"] = false;
      error["errorCode"] = "bridge_runtime_missing";
      error["message"] = "BridgeRuntime.dispatch is unavailable for gd-reference dispatcher mode.";
      error["op"] = op;
      return error;
    }

    Variant result = bridge->call("dispatch", command);
    if (result.get_type() == Variant::DICTIONARY) {
      return Dictionary(result);
    }

    Dictionary error;
    error["ok"] = false;
    error["errorCode"] = "bridge_runtime_invalid_response";
    error["message"] = "BridgeRuntime.dispatch must return a Dictionary.";
    error["op"] = op;
    return error;
  }

  Dictionary error;
  error["ok"] = false;
  error["command"] = "api_call";
  error["op"] = op;
  error["error"] = "typed_binding_required";
  error["errorCode"] = "typed_binding_required";
  error["message"] = "Commercial runtime no longer exposes the legacy JSON dispatcher; use native typed bindings or web-wasm typed ABI.";
  error["dispatcherBackend"] = dispatcher_backend;
  error["params"] = params.duplicate(true);

  Dictionary snapshot;
  snapshot["dispatcherBackend"] = dispatcher_backend;
  snapshot["dispatcherStats"] = make_dispatcher_stats();
  error["snapshot"] = snapshot;
  return error;
}

Dictionary JsBradgeRuntime::dispatch_typed_object_call(const Dictionary &params) {
  const Variant raw_target = params.get("target", Variant());
  const uint32_t method_id = static_cast<uint32_t>(int64_t(params.get("methodId", 0)));
  uint32_t class_id = static_cast<uint32_t>(int64_t(params.get("typedClassId", params.get("classId", int64_t(0)))));
  uint64_t typed_target_handle = static_cast<uint64_t>(int64_t(params.get("typedObjectHandle", int64_t(0))));
  Object *target = nullptr;
  if (typed_target_handle == 0 && (raw_target.get_type() == Variant::INT || raw_target.get_type() == Variant::FLOAT)) {
    typed_target_handle = static_cast<uint64_t>(int64_t(raw_target));
  }
  if (typed_target_handle == 0) {
    const String target_handle = String(raw_target);
    target = object_store.resolve_object(target_handle);
    if (target == nullptr) {
      return make_typed_api_error("typed.object.call", "typed_object_not_found", "Typed object handle is not registered or no longer valid.");
    }
    class_id = jsbradge_typed_class_id_for_object(target);
    typed_target_handle = typed_binding_registry.bind_object(target, class_id, false);
  } else if (class_id == 0) {
    return make_typed_api_error("typed.object.call", "typed_class_id_required", "Numeric typed object handles require typedClassId.");
  }

  Array raw_args;
  if (Variant(params.get("args", Array())).get_type() == Variant::ARRAY) {
    raw_args = params.get("args", Array());
  }
  NativeGodotVariantCodec codec(&object_store);
  JsBradgeTypedCallFrame typed_args;
  Array decoded_args;
  bool has_complex_argument = false;
  for (int64_t index = 0; index < raw_args.size(); index += 1) {
    JsBradgeTypedValue typed_arg;
    const Variant decoded_arg = decode_typed_api_argument(this, codec, raw_args[index]);
    decoded_args.push_back(decoded_arg);
    if (!encode_runtime_typed_value(object_store, typed_binding_registry, decoded_arg, typed_arg) && decoded_arg.get_type() != Variant::NIL) {
      has_complex_argument = has_complex_typed_api_argument(decoded_arg);
      if (!has_complex_argument) {
        return make_typed_api_error("typed.object.call", "typed_arg_type_mismatch", "Typed argument is not supported by the commercial typed ABI.");
      }
      continue;
    }
    if (!typed_args.push(typed_arg)) {
      return make_typed_api_error("typed.object.call", "typed_arg_type_mismatch", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    }
  }

  if (has_complex_argument) {
    return dispatch_generic_typed_object_call(class_id, method_id, typed_target_handle, decoded_args);
  }

  const JsBradgeTypedCallResult call_result = typed_binding_registry.call_typed_method(
      class_id,
      method_id,
      typed_target_handle,
      typed_args.data(),
      typed_args.size());
  return make_typed_registry_result(object_store, "typed.object.call", call_result, "typed_method_not_bound");
}

Dictionary JsBradgeRuntime::dispatch_generic_typed_object_call(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t typed_target_handle,
    const Array &decoded_args) {
  Object *target = typed_binding_registry.resolve_object_ptr(typed_target_handle, class_id);
  if (target == nullptr) {
    return make_typed_api_error("typed.object.call", "typed_object_not_found", "Typed object handle is not registered or no longer valid.");
  }

  StringName *method_name = typed_method_godot_names.getptr(typed_binding_key(class_id, method_id));
  if (method_name == nullptr || String(*method_name).is_empty()) {
    return make_typed_api_error("typed.object.call", "typed_method_not_bound", "Typed method metadata is missing for complex Variant fallback.");
  }

  const JsBradgeGenericCallResult generic_result = generic_binding_registry.call_method(target, *method_name, decoded_args);
  if (!generic_result.ok) {
    return make_typed_api_error("typed.object.call", generic_result.error_code, generic_result.message);
  }

  NativeGodotVariantCodec codec(&object_store);
  return make_typed_api_ok("typed.object.call", codec.encode_variant(generic_result.value));
}

Dictionary JsBradgeRuntime::dispatch_typed_object_set(const Dictionary &params) {
  const Variant raw_target = params.get("target", Variant());
  const uint32_t property_id = static_cast<uint32_t>(int64_t(params.get("propertyId", 0)));
  uint32_t class_id = static_cast<uint32_t>(int64_t(params.get("typedClassId", params.get("classId", int64_t(0)))));
  uint64_t typed_target_handle = static_cast<uint64_t>(int64_t(params.get("typedObjectHandle", int64_t(0))));
  Object *target = nullptr;
  if (typed_target_handle == 0 && (raw_target.get_type() == Variant::INT || raw_target.get_type() == Variant::FLOAT)) {
    typed_target_handle = static_cast<uint64_t>(int64_t(raw_target));
  }
  if (typed_target_handle == 0) {
    const String target_handle = String(raw_target);
    target = object_store.resolve_object(target_handle);
    if (target == nullptr) {
      return make_typed_api_error("typed.object.set", "typed_object_not_found", "Typed object handle is not registered or no longer valid.");
    }
    class_id = jsbradge_typed_class_id_for_object(target);
    typed_target_handle = typed_binding_registry.bind_object(target, class_id, false);
  } else if (class_id == 0) {
    return make_typed_api_error("typed.object.set", "typed_class_id_required", "Numeric typed object handles require typedClassId.");
  }

  NativeGodotVariantCodec codec(&object_store);
  const Variant decoded_value = codec.decode_variant(params.get("value", Variant()));
  JsBradgeTypedValue typed_value;
  if (!encode_runtime_typed_value(object_store, typed_binding_registry, decoded_value, typed_value) && decoded_value.get_type() != Variant::NIL) {
    return make_typed_api_error("typed.object.set", "typed_arg_type_mismatch", "Typed property value is not supported by the commercial typed ABI.");
  }

  const JsBradgeTypedCallResult call_result = typed_binding_registry.call_typed_property_set(
      class_id,
      property_id,
      typed_target_handle,
      &typed_value,
      1);
  return make_typed_registry_result(object_store, "typed.object.set", call_result, "typed_property_not_bound");
}

Dictionary JsBradgeRuntime::dispatch_typed_object_get(const Dictionary &params) {
  const Variant raw_target = params.get("target", Variant());
  const uint32_t property_id = static_cast<uint32_t>(int64_t(params.get("propertyId", 0)));
  uint32_t class_id = static_cast<uint32_t>(int64_t(params.get("typedClassId", params.get("classId", int64_t(0)))));
  uint64_t typed_target_handle = static_cast<uint64_t>(int64_t(params.get("typedObjectHandle", int64_t(0))));
  Object *target = nullptr;
  if (typed_target_handle == 0 && (raw_target.get_type() == Variant::INT || raw_target.get_type() == Variant::FLOAT)) {
    typed_target_handle = static_cast<uint64_t>(int64_t(raw_target));
  }
  if (typed_target_handle == 0) {
    const String target_handle = String(raw_target);
    target = object_store.resolve_object(target_handle);
    if (target == nullptr) {
      return make_typed_api_error("typed.object.get", "typed_object_not_found", "Typed object handle is not registered or no longer valid.");
    }
    class_id = jsbradge_typed_class_id_for_object(target);
    typed_target_handle = typed_binding_registry.bind_object(target, class_id, false);
  } else if (class_id == 0) {
    return make_typed_api_error("typed.object.get", "typed_class_id_required", "Numeric typed object handles require typedClassId.");
  }

  const JsBradgeTypedCallResult call_result = typed_binding_registry.call_typed_property_get(
      class_id,
      property_id,
      typed_target_handle);
  return make_typed_registry_result(object_store, "typed.object.get", call_result, "typed_property_not_bound");
}

Dictionary JsBradgeRuntime::dispatch_typed_utility_call(const Dictionary &params) {
  const uint32_t function_id = static_cast<uint32_t>(int64_t(params.get("functionId", 0)));
  if (function_id == 0) {
    return make_typed_api_error("typed.utility.call", "typed_utility_function_id_required", "typed.utility.call requires a numeric functionId.");
  }

  Array raw_args;
  if (Variant(params.get("args", Array())).get_type() == Variant::ARRAY) {
    raw_args = params.get("args", Array());
  }

  NativeGodotVariantCodec codec(&object_store);
  JsBradgeTypedCallFrame typed_args;
  for (int64_t index = 0; index < raw_args.size(); index += 1) {
    JsBradgeTypedValue typed_arg;
    const Variant decoded_arg = decode_typed_api_argument(this, codec, raw_args[index]);
    if (!encode_runtime_typed_value(object_store, typed_binding_registry, decoded_arg, typed_arg) && decoded_arg.get_type() != Variant::NIL) {
      return make_typed_api_error("typed.utility.call", "typed_utility_arg_type_mismatch", "Typed utility argument is not supported by the commercial typed ABI.");
    }
    if (!typed_args.push(typed_arg)) {
      return make_typed_api_error("typed.utility.call", "typed_utility_arg_type_mismatch", "Typed utility argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    }
  }

  const JsBradgeTypedCallResult call_result = typed_binding_registry.call_utility_function(
      function_id,
      typed_args.data(),
      typed_args.size());
  return make_typed_registry_result(object_store, "typed.utility.call", call_result, "typed_utility_not_bound");
}

Dictionary JsBradgeRuntime::dispatch_typed_builtin_call(const Dictionary &params) {
  const uint32_t builtin_class_id = static_cast<uint32_t>(int64_t(params.get("builtinClassId", 0)));
  const uint32_t method_id = static_cast<uint32_t>(int64_t(params.get("methodId", 0)));
  if (builtin_class_id == 0 || method_id == 0) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_method_id_required", "typed.builtin.call requires builtinClassId and methodId.");
  }

  const JsBradgeGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_method_not_bound", "Generated builtin method binding was not found for builtinClassId/methodId.");
  }

  const String builtin_class = String(binding->builtin_class);
  const String method_name = String(binding->method_name);
  const uint32_t method_hash = binding->method_hash;
  const String return_type = String(binding->return_type == nullptr ? "void" : binding->return_type);
  const Variant::Type builtin_type = builtin_variant_type_for_class(builtin_class);
  if (builtin_type == Variant::NIL) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_class_not_supported", "Builtin class is not supported by the typed builtin method dispatcher.");
  }

  GDExtensionPtrBuiltInMethod method = resolve_builtin_method_ptr(builtin_type, builtin_class, method_name, method_hash);
  if (method == nullptr) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_method_not_bound", "Godot did not return a builtin method pointer for the requested signature.");
  }

  NativeGodotVariantCodec codec(&object_store);
  const Variant base_value = decode_typed_api_argument(this, codec, params.get("base", Variant()));
  BuiltinCallValueStorage base_storage;
  if (!prepare_builtin_call_value(base_value, builtin_class, base_storage) || base_storage.ptr == nullptr) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_base_type_mismatch", "Builtin method base value does not match builtinClass.");
  }

  Array raw_args;
  if (Variant(params.get("args", Array())).get_type() == Variant::ARRAY) {
    raw_args = params.get("args", Array());
  }
  if (raw_args.size() > JSBRADGE_TYPED_MAX_ARGS) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_arg_type_mismatch", "Typed builtin argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
  }
  if (binding->argument_count != raw_args.size()) {
    return make_typed_api_error("typed.builtin.call", "typed_builtin_arg_type_mismatch", "Builtin method argument count does not match the generated signature.");
  }

  std::array<BuiltinCallValueStorage, JSBRADGE_TYPED_MAX_ARGS> arg_storage;
  std::array<GDExtensionConstTypePtr, JSBRADGE_TYPED_MAX_ARGS> arg_ptrs = {};
  for (int64_t index = 0; index < raw_args.size(); index += 1) {
    const String arg_type = String(binding->argument_types[index] == nullptr ? "Variant" : binding->argument_types[index]);
    const Variant decoded_arg = decode_typed_api_argument(this, codec, raw_args[index]);
    if (!prepare_builtin_call_value(decoded_arg, arg_type, arg_storage[index]) || arg_storage[index].ptr == nullptr) {
      return make_typed_api_error("typed.builtin.call", "typed_builtin_arg_type_mismatch", "Builtin method argument does not match the generated signature.");
    }
    arg_ptrs[index] = arg_storage[index].ptr;
  }

  BuiltinCallValueStorage return_storage;
  GDExtensionTypePtr return_ptr = nullptr;
  if (return_type != "void") {
    if (!prepare_builtin_return_value(return_type, return_storage) || return_storage.ptr == nullptr) {
      return make_typed_api_error("typed.builtin.call", "typed_builtin_return_type_unsupported", "Builtin method return type is not supported by the typed builtin dispatcher.");
    }
    return_ptr = return_storage.ptr;
  }

  method(base_storage.ptr, arg_ptrs.data(), return_ptr, static_cast<int>(raw_args.size()));
  if (return_type == "void") {
    return make_typed_api_ok("typed.builtin.call", Variant());
  }
  return make_typed_api_ok("typed.builtin.call", codec.encode_variant(return_storage.to_variant(return_type)));
}

Dictionary JsBradgeRuntime::dispatch_typed_input_call(const Dictionary &params) {
  const int64_t method_id = int64_t(params.get("methodId", 0));
  Array raw_args;
  if (Variant(params.get("args", Array())).get_type() == Variant::ARRAY) {
    raw_args = params.get("args", Array());
  }
  const int64_t button = raw_args.size() > 0 ? int64_t(raw_args[0]) : 0;
  Variant value;
  Dictionary result;

  switch (method_id) {
    case JSB_TYPED_INPUT_GET_MOUSE_BUTTON_DOWN:
      value = consume_input_edge(input_mouse_down_edges, button);
      result = make_typed_api_ok("typed.input.call", value);
      break;
    case JSB_TYPED_INPUT_GET_MOUSE_BUTTON_UP:
      value = consume_input_edge(input_mouse_up_edges, button);
      result = make_typed_api_ok("typed.input.call", value);
      break;
    case JSB_TYPED_INPUT_GET_MOUSE_BUTTON: {
      Input *input = Input::get_singleton();
      const bool pressed = input != nullptr && input->is_mouse_button_pressed(MouseButton(button));
      value = pressed;
      result = make_typed_api_ok("typed.input.call", value);
      break;
    }
    case JSB_TYPED_INPUT_GET_TOUCH_COUNT: {
      if (input_touches.size() > 0) {
        input_touch_start_edges = 0;
        value = static_cast<int64_t>(input_touches.size());
        result = make_typed_api_ok("typed.input.call", value);
        break;
      }
      if (input_touch_start_edges > 0) {
        input_touch_start_edges -= 1;
        value = static_cast<int64_t>(1);
        result = make_typed_api_ok("typed.input.call", value);
        break;
      }
      value = static_cast<int64_t>(0);
      result = make_typed_api_ok("typed.input.call", value);
      break;
    }
    default:
      return make_typed_api_error("typed.input.call", "typed_input_method_not_bound", "Typed input method id is not in the commercial exposure whitelist.");
  }

  return result;
}

Dictionary JsBradgeRuntime::make_debug_probe_state(const String &event_type, const Dictionary &payload) const {
  Dictionary state;
  state["schemaVersion"] = "jsbradge-debug-probe-state-v1";
  state["eventType"] = event_type;
  state["sourcePath"] = String(payload.get("sourcePath", ""));
  state["handle"] = String(payload.get("handle", ""));

  Array breakpoints;
  Array keys = debug_breakpoints.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    if (Variant(debug_breakpoints[key]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary breakpoint = debug_breakpoints[key];
    if (!bool(Variant(breakpoint.get("enabled", true)))) {
      continue;
    }
    if (!bool(Variant(breakpoint.get("probeRequired", false)))) {
      continue;
    }
    breakpoints.push_back(breakpoint.duplicate(true));
  }
  state["breakpoints"] = breakpoints;
  return state;
}

String JsBradgeRuntime::make_debug_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get("sourcePath", breakpoint.get("path", "")));
  const int64_t line = int64_t(breakpoint.get("line", 0));
  const int64_t column = int64_t(breakpoint.get("column", 0));
  return source_path + String(":") + String::num_int64(line) + String(":") + String::num_int64(column);
}

String JsBradgeRuntime::debug_method_for_event(const String &event_type) const {
  if (event_type == "godot.behaviour.start") {
    return "start";
  }
  if (event_type == "godot.behaviour.update") {
    return "update";
  }
  if (event_type == "godot.behaviour.physics_update") {
    return "physicsUpdate";
  }
  if (event_type == "godot.behaviour.input") {
    return "input";
  }
  if (event_type == "godot.behaviour.dispose") {
    return "dispose";
  }
  return "";
}

bool JsBradgeRuntime::is_breakpoint_line_in_method_range(const Dictionary &breakpoint, const Dictionary &payload, const String &event_type) const {
  const int64_t breakpoint_line = int64_t(breakpoint.get("line", 0));
  if (breakpoint_line <= 0) {
    return true;
  }
  const String method = debug_method_for_event(event_type);
  if (method.is_empty()) {
    return true;
  }
  if (!payload.has("sourceMemberLines") || Variant(payload["sourceMemberLines"]).get_type() != Variant::DICTIONARY) {
    return true;
  }

  Dictionary source_member_lines = payload["sourceMemberLines"];
  const int64_t method_line = int64_t(source_member_lines.get(method, 0));
  if (method_line <= 0) {
    return true;
  }
  if (breakpoint_line < method_line) {
    return false;
  }

  int64_t next_method_line = 0;
  Array keys = source_member_lines.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    const String key_string = String(key);
    const int64_t candidate_line = int64_t(source_member_lines.get(key_string, 0));
    if (candidate_line > method_line && (next_method_line == 0 || candidate_line < next_method_line)) {
      next_method_line = candidate_line;
    }
  }
  return next_method_line <= 0 || breakpoint_line < next_method_line;
}

int64_t JsBradgeRuntime::normalize_debug_hit_condition(const Dictionary &breakpoint) const {
  if (!breakpoint.has("hitCondition")) {
    return int64_t(0);
  }

  const Variant raw = breakpoint.get("hitCondition", Variant());
  if (raw.get_type() == Variant::INT || raw.get_type() == Variant::FLOAT) {
    const int64_t value = int64_t(raw);
    return value > 0 ? value : int64_t(0);
  }

  const String text = String(raw).strip_edges();
  if (text.is_empty() || !text.is_valid_int()) {
    return int64_t(0);
  }

  const int64_t value = text.to_int();
  return value > 0 ? value : int64_t(0);
}

Dictionary JsBradgeRuntime::check_debug_breakpoint_hit(const String &event_type, const Dictionary &payload) {
  const String source_path = String(payload.get("sourcePath", ""));
  Dictionary hit;
  if (source_path.is_empty()) {
    return hit;
  }

  Array keys = debug_breakpoints.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    Dictionary breakpoint = debug_breakpoints[key];
    if (!bool(Variant(breakpoint.get("enabled", true)))) {
      continue;
    }
    if (bool(Variant(breakpoint.get("vmHookRequired", false)))) {
      continue;
    }
    if (bool(Variant(breakpoint.get("probeRequired", false)))) {
      continue;
    }
    const String breakpoint_source = String(breakpoint.get("sourcePath", breakpoint.get("path", "")));
    if (breakpoint_source != source_path) {
      continue;
    }
    const String breakpoint_event = String(breakpoint.get("eventType", ""));
    if (!breakpoint_event.is_empty() && breakpoint_event != event_type) {
      continue;
    }
    if (!is_breakpoint_line_in_method_range(breakpoint, payload, event_type)) {
      continue;
    }
    const int64_t hit_count = int64_t(breakpoint.get("hitCount", 0)) + 1;
    const int64_t hit_condition = normalize_debug_hit_condition(breakpoint);
    breakpoint["hitCount"] = hit_count;
    breakpoint["normalizedHitCondition"] = hit_condition;
    debug_breakpoints[key] = breakpoint;
    if (hit_condition > 0 && hit_count < hit_condition) {
      Dictionary pending_hit = breakpoint.duplicate(true);
      pending_hit["code"] = "debugger_breakpoint_hit_condition_pending";
      pending_hit["eventType"] = event_type;
      pending_hit["sourcePath"] = source_path;
      pending_hit["handle"] = String(payload.get("handle", ""));
      pending_hit["sourceLineBreakpoint"] = int64_t(pending_hit.get("line", 0)) > 0;
      pending_hit["functionName"] = debug_method_for_event(event_type);
      pending_hit["timestampUnixMs"] = Time::get_singleton()->get_ticks_msec();
      recent_debug_hits.push_back(pending_hit);
      while (recent_debug_hits.size() > 200) {
        recent_debug_hits.remove_at(0);
      }
      continue;
    }

    hit = breakpoint.duplicate(true);
    hit["code"] = "debugger_breakpoint_hit";
    hit["eventType"] = event_type;
    hit["sourcePath"] = source_path;
    hit["handle"] = String(payload.get("handle", ""));
    hit["sourceLineBreakpoint"] = int64_t(hit.get("line", 0)) > 0;
    hit["functionName"] = debug_method_for_event(event_type);
    hit["timestampUnixMs"] = Time::get_singleton()->get_ticks_msec();
    recent_debug_hits.push_back(hit);
    while (recent_debug_hits.size() > 200) {
      recent_debug_hits.remove_at(0);
    }
    return hit;
  }
  return hit;
}

Dictionary JsBradgeRuntime::make_debugger_paused_event(const String &event_type, const Dictionary &payload, const Dictionary &hit) {
  debugger_paused = true;
  debug_pause_reason = hit.duplicate(true);
  if (!debug_pause_reason.has("code")) {
    debug_pause_reason["code"] = "debugger_paused_event";
  }
  Dictionary variables = inspect_debug_variables(payload);
  if (hit.has("nativeLocalVariables") && Variant(hit["nativeLocalVariables"]).get_type() == Variant::ARRAY) {
    Array native_local_variables = hit["nativeLocalVariables"];
    if (!native_local_variables.is_empty()) {
      variables["nativeLocalVariables"] = native_local_variables.duplicate(true);
      variables["vmLocalVariables"] = "available";
      variables["variableCompleteness"] = "ts-instance-and-native-locals-snapshot";
    }
  }
  debug_pause_reason["variables"] = variables.duplicate(true);
  publish_debug_snapshot(make_debug_snapshot_from_pause(event_type, payload, hit, variables));
  Dictionary result;
  result["ok"] = true;
  result["paused"] = true;
  result["errorCode"] = "debugger_paused_event";
  result["eventType"] = event_type;
  result["handle"] = String(payload.get("handle", ""));
  result["debugHit"] = hit.duplicate(true);
  result["variables"] = variables.duplicate(true);
  return result;
}

void JsBradgeRuntime::record_diagnostic(const Dictionary &diagnostic) {
  recent_diagnostics.push_back(diagnostic);
  while (recent_diagnostics.size() > 200) {
    recent_diagnostics.remove_at(0);
  }
  publish_debug_snapshot(make_debug_snapshot_from_diagnostic(diagnostic));
}

void JsBradgeRuntime::collect_console_entries() {
  Array drained = runtime_backend().drain_console_entries();
  for (int64_t index = 0; index < drained.size(); index += 1) {
    recent_console_entries.push_back(drained[index]);
  }
  while (recent_console_entries.size() > 200) {
    recent_console_entries.remove_at(0);
  }
}

void JsBradgeRuntime::load_source_maps_from_manifest(const Dictionary &manifest, const String &manifest_path) {
  if (!manifest.has("sourceMaps") || Variant(manifest["sourceMaps"]).get_type() != Variant::ARRAY) {
    return;
  }
  const String manifest_dir = manifest_path.is_empty() ? "" : manifest_path.get_base_dir();
  Array source_maps = manifest["sourceMaps"];
  for (int64_t index = 0; index < source_maps.size(); index += 1) {
    const Variant entry = source_maps[index];
    if (entry.get_type() == Variant::DICTIONARY) {
      Dictionary source_map = entry;
      runtime_backend().register_source_map(source_map);
      continue;
    }
    const String map_path_value = String(entry);
    if (map_path_value.is_empty()) {
      continue;
    }
    const String map_path = manifest_dir.is_empty() ? map_path_value : manifest_dir.path_join(map_path_value);
    Ref<FileAccess> map_file = FileAccess::open(map_path, FileAccess::READ);
    if (!map_file.is_valid()) {
      Dictionary diagnostic;
      diagnostic["code"] = "source_map_missing";
      diagnostic["severity"] = "warning";
      diagnostic["phase"] = "bundle.load";
      diagnostic["message"] = "Source map file cannot be opened.";
      diagnostic["sourcePath"] = map_path;
      record_diagnostic(diagnostic);
      continue;
    }
    Variant parsed_map = JSON::parse_string(map_file->get_as_text());
    if (parsed_map.get_type() != Variant::DICTIONARY) {
      Dictionary diagnostic;
      diagnostic["code"] = "source_map_invalid";
      diagnostic["severity"] = "warning";
      diagnostic["phase"] = "bundle.load";
      diagnostic["message"] = "Source map file must parse to a Dictionary.";
      diagnostic["sourcePath"] = map_path;
      record_diagnostic(diagnostic);
      continue;
    }
    Dictionary source_map = parsed_map;
    if (!source_map.has("sourceMapPath")) {
      source_map["sourceMapPath"] = map_path;
    }
    runtime_backend().register_source_map(source_map);
  }
}

void JsBradgeRuntime::publish_debug_snapshot(const Dictionary &snapshot) const {
  if (script_language_debug_snapshot_updater != nullptr) {
    script_language_debug_snapshot_updater(snapshot);
  }
}

Dictionary JsBradgeRuntime::make_debug_snapshot_from_pause(
    const String &event_type,
    const Dictionary &payload,
    const Dictionary &hit,
    const Dictionary &variables) const {
  Dictionary frame;
  frame["sourcePath"] = String(hit.get("sourcePath", payload.get("sourcePath", "")));
  frame["sourceMapIdentity"] = String(hit.get("sourceMapIdentity", frame.get("sourcePath", "")));
  frame["file"] = String(frame.get("sourcePath", frame.get("sourceMapIdentity", "")));
  frame["line"] = int64_t(hit.get("line", payload.get("line", 0)));
  frame["column"] = int64_t(hit.get("column", payload.get("column", 0)));
  frame["functionName"] = String(hit.get("functionName", event_type));
  frame["function"] = String(frame.get("functionName", event_type));
  frame["eventType"] = event_type;
  frame["handle"] = String(payload.get("handle", ""));
  frame["className"] = String(payload.get("className", ""));

  Array frames;
  if (hit.has("callStack") && Variant(hit["callStack"]).get_type() == Variant::ARRAY && !Array(hit["callStack"]).is_empty()) {
    frames = Array(hit["callStack"]).duplicate(true);
  } else {
    frames.push_back(frame);
  }

  Array scope_tree;
  Dictionary locals = variables.get("locals", Dictionary());
  if (!locals.is_empty()) {
    Dictionary locals_scope;
    locals_scope["name"] = "locals";
    locals_scope["kind"] = "scope";
    locals_scope["completeness"] = "ts-dispatch-context";
    locals_scope["values"] = locals.duplicate(true);
    scope_tree.push_back(locals_scope);
  }
  Dictionary members = variables.get("members", Dictionary());
  if (!members.is_empty()) {
    Dictionary members_scope;
    members_scope["name"] = "members";
    members_scope["kind"] = "scope";
    members_scope["completeness"] = String(variables.get("variableCompleteness", "ts-instance-snapshot"));
    members_scope["values"] = members.duplicate(true);
    scope_tree.push_back(members_scope);
  }
  Array variable_tree = variables.get("variableTree", Array());
  if (!variable_tree.is_empty()) {
    Dictionary variables_scope;
    variables_scope["name"] = "variables";
    variables_scope["kind"] = "scope";
    variables_scope["completeness"] = String(variables.get("variableCompleteness", "ts-instance-snapshot"));
    variables_scope["children"] = variable_tree.duplicate(true);
    scope_tree.push_back(variables_scope);
  }

  Dictionary error;
  error["code"] = String(hit.get("code", "debugger_paused_event"));
  error["message"] = "JsBradge debugger paused at TypeScript lifecycle boundary.";

  Dictionary snapshot;
  snapshot["protocolVersion"] = "jsbradge-debug-v1";
  snapshot["reason"] = "pause";
  snapshot["error"] = error;
  snapshot["stackFrames"] = frames;
  snapshot["selectedFrameIndex"] = int64_t(0);
  snapshot["callStack"] = frames.duplicate(true);
  snapshot["scopeTree"] = scope_tree;
  snapshot["variables"] = variables.duplicate(true);
  snapshot["runtime"] = get_runtime_health();
  snapshot["backend"] = select_runtime_backend();
  return snapshot;
}

Dictionary JsBradgeRuntime::make_debug_snapshot_from_diagnostic(const Dictionary &diagnostic) const {
  Array frames = diagnostic.get("stackFrames", Array());
  if (frames.is_empty()) {
    Dictionary frame;
    frame["sourcePath"] = String(diagnostic.get("sourcePath", ""));
    frame["sourceMapIdentity"] = String(diagnostic.get("sourceMapIdentity", diagnostic.get("sourcePath", "")));
    frame["file"] = String(frame.get("sourcePath", frame.get("sourceMapIdentity", "")));
    frame["line"] = int64_t(diagnostic.get("line", 0));
    frame["column"] = int64_t(diagnostic.get("column", 0));
    frame["functionName"] = String(diagnostic.get("eventType", diagnostic.get("phase", "")));
    frame["function"] = String(frame.get("functionName", ""));
    frames.push_back(frame);
  }

  Dictionary error;
  error["code"] = String(diagnostic.get("code", "runtime.diagnostic"));
  error["message"] = String(diagnostic.get("message", diagnostic.get("code", "")));

  Dictionary snapshot;
  snapshot["protocolVersion"] = "jsbradge-debug-v1";
  snapshot["reason"] = "diagnostic";
  snapshot["error"] = error;
  snapshot["stackFrames"] = frames.duplicate(true);
  snapshot["variables"] = Dictionary();
  snapshot["runtime"] = get_runtime_health();
  snapshot["backend"] = select_runtime_backend();
  return snapshot;
}

} // namespace godot
