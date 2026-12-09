#include "javascriptcore_typed_bindings.h"

#include "../../core/godottsx_bundle_crypto.h"
#include "../../core/godottsx_typed_call_frame.h"
#include "../../core/godottsx_typed_class_id.h"
#include "../../generated/godot_typed_bindings.h"
#include "../../generated/godot_typed_binding_ids.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <algorithm>
#include <mutex>
#include <vector>

namespace godot {

namespace {

std::mutex g_jsc_bootstrap_mutex;
std::vector<GodotTSXTypedBindingRegistry *> g_jsc_bootstrapped_registries;

void ensure_generated_bindings_registered(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_jsc_bootstrap_mutex);
  for (GodotTSXTypedBindingRegistry *bootstrapped : g_jsc_bootstrapped_registries) {
    if (bootstrapped == registry) {
      return;
    }
  }

  register_generated_godot_typed_bindings(*registry);
  g_jsc_bootstrapped_registries.push_back(registry);
}

#if defined(__APPLE__)

JSClassRef g_jsc_typed_godot_object_class = nullptr;
JSClassRef g_jsc_typed_rid_class = nullptr;

struct JavaScriptCoreTypedRidPrivate {
  RID rid;
};

JSClassRef get_jsc_typed_godot_class();
JSClassRef get_jsc_typed_rid_class();
JSValueRef jsc_typed_method_call(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_typed_property_get(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_typed_property_set(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_typed_signal_connect(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSObjectRef jsc_construct_typed_godot_object(
    JSContextRef context,
    JSObjectRef constructor,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_construct_typed_godot_object_from_namespace(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_free_typed_godot_object(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_call_singleton_typed_method(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef jsc_call_builtin_typed_method(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception);
JSValueRef make_jsc_typed_godot_object(
    JSContextRef ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false);
JSObjectRef make_jsc_typed_rid_object(JSContextRef context, const RID &rid);

JSStringRef make_js_string(const String &value) {
  CharString utf8 = value.utf8();
  return JSStringCreateWithUTF8CString(utf8.get_data());
}

String js_string_to_godot(JSStringRef value) {
  if (value == nullptr) {
    return "";
  }
  const size_t capacity = JSStringGetMaximumUTF8CStringSize(value);
  std::vector<char> buffer(capacity);
  JSStringGetUTF8CString(value, buffer.data(), capacity);
  return String(buffer.data());
}

String js_value_to_string(JSContextRef context, JSValueRef value) {
  if (value == nullptr) {
    return "";
  }
  JSStringRef text = JSValueToStringCopy(context, value, nullptr);
  String result = js_string_to_godot(text);
  if (text != nullptr) {
    JSStringRelease(text);
  }
  return result;
}

bool read_jsc_number(JSContextRef context, JSObjectRef object, const char *name, double &out_value) {
  JSStringRef property_name = JSStringCreateWithUTF8CString(name);
  JSValueRef value = JSObjectGetProperty(context, object, property_name, nullptr);
  JSStringRelease(property_name);
  if (value == nullptr || !JSValueIsNumber(context, value)) {
    return false;
  }
  out_value = JSValueToNumber(context, value, nullptr);
  return true;
}

bool read_jsc_string_property(JSContextRef context, JSObjectRef object, const char *name, String &out_value) {
  JSStringRef property_name = JSStringCreateWithUTF8CString(name);
  JSValueRef value = JSObjectGetProperty(context, object, property_name, nullptr);
  JSStringRelease(property_name);
  if (value == nullptr || !JSValueIsString(context, value)) {
    return false;
  }
  out_value = js_value_to_string(context, value);
  return true;
}

bool read_jsc_object_property(JSContextRef context, JSObjectRef object, const char *name, JSObjectRef &out_value) {
  JSStringRef property_name = JSStringCreateWithUTF8CString(name);
  JSValueRef value = JSObjectGetProperty(context, object, property_name, nullptr);
  JSStringRelease(property_name);
  if (value == nullptr || !JSValueIsObject(context, value)) {
    return false;
  }
  out_value = JSValueToObject(context, value, nullptr);
  return out_value != nullptr;
}

bool read_jsc_vector2_object(JSContextRef context, JSObjectRef object, Vector2 &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return true;
}

bool read_jsc_vector3_object(JSContextRef context, JSObjectRef object, Vector3 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y) ||
      !read_jsc_number(context, object, "z", z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

bool read_jsc_vector2i_object(JSContextRef context, JSObjectRef object, Vector2i &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y)) {
    return false;
  }
  out_value = Vector2i(int32_t(x), int32_t(y));
  return true;
}

bool read_jsc_vector3i_object(JSContextRef context, JSObjectRef object, Vector3i &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y) ||
      !read_jsc_number(context, object, "z", z)) {
    return false;
  }
  out_value = Vector3i(int32_t(x), int32_t(y), int32_t(z));
  return true;
}

bool read_jsc_color_object(JSContextRef context, JSObjectRef object, Color &out_value) {
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 1.0;
  if (!read_jsc_number(context, object, "r", r) ||
      !read_jsc_number(context, object, "g", g) ||
      !read_jsc_number(context, object, "b", b)) {
    return false;
  }
  read_jsc_number(context, object, "a", a);
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return true;
}

bool read_jsc_vector4_object(JSContextRef context, JSObjectRef object, Vector4 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y) ||
      !read_jsc_number(context, object, "z", z) ||
      !read_jsc_number(context, object, "w", w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_jsc_vector4i_object(JSContextRef context, JSObjectRef object, Vector4i &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_jsc_number(context, object, "x", x) ||
      !read_jsc_number(context, object, "y", y) ||
      !read_jsc_number(context, object, "z", z) ||
      !read_jsc_number(context, object, "w", w)) {
    return false;
  }
  out_value = Vector4i(int32_t(x), int32_t(y), int32_t(z), int32_t(w));
  return true;
}

bool read_jsc_quaternion_object(JSContextRef context, JSObjectRef object, Quaternion &out_value) {
  Vector4 vector;
  if (!read_jsc_vector4_object(context, object, vector)) {
    return false;
  }
  out_value = Quaternion(vector.x, vector.y, vector.z, vector.w);
  return true;
}

bool read_jsc_basis_object(JSContextRef context, JSObjectRef object, Basis &out_value) {
  JSObjectRef x_object = nullptr;
  JSObjectRef y_object = nullptr;
  JSObjectRef z_object = nullptr;
  Vector3 x;
  Vector3 y;
  Vector3 z;
  if (!read_jsc_object_property(context, object, "x", x_object) ||
      !read_jsc_object_property(context, object, "y", y_object) ||
      !read_jsc_object_property(context, object, "z", z_object) ||
      !read_jsc_vector3_object(context, x_object, x) ||
      !read_jsc_vector3_object(context, y_object, y) ||
      !read_jsc_vector3_object(context, z_object, z)) {
    return false;
  }
  out_value = Basis(x, y, z);
  return true;
}

bool read_jsc_plane_object(JSContextRef context, JSObjectRef object, Plane &out_value) {
  JSObjectRef normal_object = nullptr;
  Vector3 normal;
  double d = 0.0;
  if (!read_jsc_object_property(context, object, "normal", normal_object) ||
      !read_jsc_vector3_object(context, normal_object, normal) ||
      !read_jsc_number(context, object, "d", d)) {
    return false;
  }
  out_value = Plane(normal, real_t(d));
  return true;
}

bool read_jsc_transform2d_object(JSContextRef context, JSObjectRef object, Transform2D &out_value) {
  JSObjectRef x_object = nullptr;
  JSObjectRef y_object = nullptr;
  JSObjectRef origin_object = nullptr;
  Vector2 x;
  Vector2 y;
  Vector2 origin;
  if (!read_jsc_object_property(context, object, "x", x_object) ||
      !read_jsc_object_property(context, object, "y", y_object) ||
      !read_jsc_object_property(context, object, "origin", origin_object) ||
      !read_jsc_vector2_object(context, x_object, x) ||
      !read_jsc_vector2_object(context, y_object, y) ||
      !read_jsc_vector2_object(context, origin_object, origin)) {
    return false;
  }
  out_value = Transform2D(x, y, origin);
  return true;
}

bool read_jsc_transform3d_object(JSContextRef context, JSObjectRef object, Transform3D &out_value) {
  JSObjectRef basis_object = nullptr;
  JSObjectRef origin_object = nullptr;
  Basis basis;
  Vector3 origin;
  if (!read_jsc_object_property(context, object, "basis", basis_object) ||
      !read_jsc_object_property(context, object, "origin", origin_object) ||
      !read_jsc_basis_object(context, basis_object, basis) ||
      !read_jsc_vector3_object(context, origin_object, origin)) {
    return false;
  }
  out_value = Transform3D(basis, origin);
  return true;
}

bool read_jsc_rect2_object(JSContextRef context, JSObjectRef object, Rect2 &out_value) {
  JSObjectRef position_object = nullptr;
  JSObjectRef size_object = nullptr;
  Vector2 position;
  Vector2 size;
  if (!read_jsc_object_property(context, object, "position", position_object) ||
      !read_jsc_object_property(context, object, "size", size_object) ||
      !read_jsc_vector2_object(context, position_object, position) ||
      !read_jsc_vector2_object(context, size_object, size)) {
    return false;
  }
  out_value = Rect2(position, size);
  return true;
}

bool read_jsc_rect2i_object(JSContextRef context, JSObjectRef object, Rect2i &out_value) {
  JSObjectRef position_object = nullptr;
  JSObjectRef size_object = nullptr;
  Vector2i position;
  Vector2i size;
  if (!read_jsc_object_property(context, object, "position", position_object) ||
      !read_jsc_object_property(context, object, "size", size_object) ||
      !read_jsc_vector2i_object(context, position_object, position) ||
      !read_jsc_vector2i_object(context, size_object, size)) {
    return false;
  }
  out_value = Rect2i(position, size);
  return true;
}

bool read_jsc_aabb_object(JSContextRef context, JSObjectRef object, AABB &out_value) {
  JSObjectRef position_object = nullptr;
  JSObjectRef size_object = nullptr;
  Vector3 position;
  Vector3 size;
  if (!read_jsc_object_property(context, object, "position", position_object) ||
      !read_jsc_object_property(context, object, "size", size_object) ||
      !read_jsc_vector3_object(context, position_object, position) ||
      !read_jsc_vector3_object(context, size_object, size)) {
    return false;
  }
  out_value = AABB(position, size);
  return true;
}

bool read_jsc_projection_object(JSContextRef context, JSObjectRef object, Projection &out_value) {
  JSObjectRef x_object = nullptr;
  JSObjectRef y_object = nullptr;
  JSObjectRef z_object = nullptr;
  JSObjectRef w_object = nullptr;
  Vector4 x;
  Vector4 y;
  Vector4 z;
  Vector4 w;
  if (!read_jsc_object_property(context, object, "x", x_object) ||
      !read_jsc_object_property(context, object, "y", y_object) ||
      !read_jsc_object_property(context, object, "z", z_object) ||
      !read_jsc_object_property(context, object, "w", w_object) ||
      !read_jsc_vector4_object(context, x_object, x) ||
      !read_jsc_vector4_object(context, y_object, y) ||
      !read_jsc_vector4_object(context, z_object, z) ||
      !read_jsc_vector4_object(context, w_object, w)) {
    return false;
  }
  out_value = Projection(x, y, z, w);
  return true;
}

bool read_jsc_array_length(JSContextRef context, JSObjectRef object, uint32_t &out_length) {
  JSStringRef length_name = JSStringCreateWithUTF8CString("length");
  JSValueRef length_value = JSObjectGetProperty(context, object, length_name, nullptr);
  JSStringRelease(length_name);
  if (length_value == nullptr || !JSValueIsNumber(context, length_value)) {
    return false;
  }
  const double length = JSValueToNumber(context, length_value, nullptr);
  if (length < 0.0) {
    return false;
  }
  out_length = uint32_t(length);
  return true;
}

bool read_jsc_values_array_property(JSContextRef context, JSObjectRef object, JSObjectRef &out_values, uint32_t &out_length) {
  if (!read_jsc_object_property(context, object, "values", out_values)) {
    return false;
  }
  return read_jsc_array_length(context, out_values, out_length);
}

bool read_jsc_packed_byte_array_object(JSContextRef context, JSObjectRef object, PackedByteArray &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedByteArray array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsNumber(context, item)) {
      return false;
    }
    array.push_back(uint8_t(JSValueToNumber(context, item, nullptr)));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_int32_array_object(JSContextRef context, JSObjectRef object, PackedInt32Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedInt32Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsNumber(context, item)) {
      return false;
    }
    array.push_back(int32_t(JSValueToNumber(context, item, nullptr)));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_int64_array_object(JSContextRef context, JSObjectRef object, PackedInt64Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedInt64Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsNumber(context, item)) {
      return false;
    }
    array.push_back(int64_t(JSValueToNumber(context, item, nullptr)));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_float32_array_object(JSContextRef context, JSObjectRef object, PackedFloat32Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedFloat32Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsNumber(context, item)) {
      return false;
    }
    array.push_back(float(JSValueToNumber(context, item, nullptr)));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_float64_array_object(JSContextRef context, JSObjectRef object, PackedFloat64Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedFloat64Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsNumber(context, item)) {
      return false;
    }
    array.push_back(JSValueToNumber(context, item, nullptr));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_string_array_object(JSContextRef context, JSObjectRef object, PackedStringArray &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedStringArray array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsString(context, item)) {
      return false;
    }
    array.push_back(js_value_to_string(context, item));
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_vector2_array_object(JSContextRef context, JSObjectRef object, PackedVector2Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedVector2Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsObject(context, item)) {
      return false;
    }
    JSObjectRef item_object = JSValueToObject(context, item, nullptr);
    Vector2 vector;
    if (item_object == nullptr || !read_jsc_vector2_object(context, item_object, vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_vector3_array_object(JSContextRef context, JSObjectRef object, PackedVector3Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedVector3Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsObject(context, item)) {
      return false;
    }
    JSObjectRef item_object = JSValueToObject(context, item, nullptr);
    Vector3 vector;
    if (item_object == nullptr || !read_jsc_vector3_object(context, item_object, vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_vector4_array_object(JSContextRef context, JSObjectRef object, PackedVector4Array &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedVector4Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsObject(context, item)) {
      return false;
    }
    JSObjectRef item_object = JSValueToObject(context, item, nullptr);
    Vector4 vector;
    if (item_object == nullptr || !read_jsc_vector4_object(context, item_object, vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_jsc_packed_color_array_object(JSContextRef context, JSObjectRef object, PackedColorArray &out_value) {
  JSObjectRef values = nullptr;
  uint32_t length = 0;
  if (!read_jsc_values_array_property(context, object, values, length)) {
    return false;
  }
  PackedColorArray array;
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, values, index, nullptr);
    if (item == nullptr || !JSValueIsObject(context, item)) {
      return false;
    }
    JSObjectRef item_object = JSValueToObject(context, item, nullptr);
    Color color;
    if (item_object == nullptr || !read_jsc_color_object(context, item_object, color)) {
      return false;
    }
    array.push_back(color);
  }
  out_value = array;
  return true;
}

bool jsc_builtin_object_to_typed_value(JSContextRef context, JSObjectRef object, const String &godot_type, GodotTSXTypedValue &out_value) {
  if (godot_type == "Vector2i") {
    Vector2i value;
    if (!read_jsc_vector2i_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector2i(value);
    return true;
  }
  if (godot_type == "Vector3i") {
    Vector3i value;
    if (!read_jsc_vector3i_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector3i(value);
    return true;
  }
  if (godot_type == "Vector4") {
    Vector4 value;
    if (!read_jsc_vector4_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector4(value);
    return true;
  }
  if (godot_type == "Vector4i") {
    Vector4i value;
    if (!read_jsc_vector4i_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_vector4i(value);
    return true;
  }
  if (godot_type == "Quaternion") {
    Quaternion value;
    if (!read_jsc_quaternion_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_quaternion(value);
    return true;
  }
  if (godot_type == "Plane") {
    Plane value;
    if (!read_jsc_plane_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_plane(value);
    return true;
  }
  if (godot_type == "Basis") {
    Basis value;
    if (!read_jsc_basis_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_basis(value);
    return true;
  }
  if (godot_type == "Transform2D") {
    Transform2D value;
    if (!read_jsc_transform2d_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_transform2d(value);
    return true;
  }
  if (godot_type == "Transform3D") {
    Transform3D value;
    if (!read_jsc_transform3d_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_transform3d(value);
    return true;
  }
  if (godot_type == "Rect2") {
    Rect2 value;
    if (!read_jsc_rect2_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_rect2(value);
    return true;
  }
  if (godot_type == "Rect2i") {
    Rect2i value;
    if (!read_jsc_rect2i_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_rect2i(value);
    return true;
  }
  if (godot_type == "AABB") {
    AABB value;
    if (!read_jsc_aabb_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_aabb(value);
    return true;
  }
  if (godot_type == "Projection") {
    Projection value;
    if (!read_jsc_projection_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_projection(value);
    return true;
  }
  if (godot_type == "PackedByteArray") {
    PackedByteArray value;
    if (!read_jsc_packed_byte_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_byte_array(value);
    return true;
  }
  if (godot_type == "PackedInt32Array") {
    PackedInt32Array value;
    if (!read_jsc_packed_int32_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int32_array(value);
    return true;
  }
  if (godot_type == "PackedInt64Array") {
    PackedInt64Array value;
    if (!read_jsc_packed_int64_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_int64_array(value);
    return true;
  }
  if (godot_type == "PackedFloat32Array") {
    PackedFloat32Array value;
    if (!read_jsc_packed_float32_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_float32_array(value);
    return true;
  }
  if (godot_type == "PackedFloat64Array") {
    PackedFloat64Array value;
    if (!read_jsc_packed_float64_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_float64_array(value);
    return true;
  }
  if (godot_type == "PackedStringArray") {
    PackedStringArray value;
    if (!read_jsc_packed_string_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_string_array(value);
    return true;
  }
  if (godot_type == "PackedVector2Array") {
    PackedVector2Array value;
    if (!read_jsc_packed_vector2_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector2_array(value);
    return true;
  }
  if (godot_type == "PackedVector3Array") {
    PackedVector3Array value;
    if (!read_jsc_packed_vector3_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector3_array(value);
    return true;
  }
  if (godot_type == "PackedVector4Array") {
    PackedVector4Array value;
    if (!read_jsc_packed_vector4_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_vector4_array(value);
    return true;
  }
  if (godot_type == "PackedColorArray") {
    PackedColorArray value;
    if (!read_jsc_packed_color_array_object(context, object, value)) {
      return false;
    }
    out_value = GodotTSXTypedValueCodec::encode_packed_color_array(value);
    return true;
  }
  return false;
}

GodotTSXTypedValue jsc_value_to_typed_value(JSContextRef context, JSValueRef value) {
  if (value == nullptr || JSValueIsUndefined(context, value) || JSValueIsNull(context, value)) {
    return GodotTSXTypedValue();
  }
  if (JSValueIsBoolean(context, value)) {
    return GodotTSXTypedValueCodec::encode_bool(JSValueToBoolean(context, value));
  }
  if (JSValueIsNumber(context, value)) {
    const double number = JSValueToNumber(context, value, nullptr);
    const int64_t integer = int64_t(number);
    if (double(integer) == number) {
      return GodotTSXTypedValueCodec::encode_int(integer);
    }
    return GodotTSXTypedValueCodec::encode_float(number);
  }
  if (JSValueIsString(context, value)) {
    return GodotTSXTypedValueCodec::encode_string(js_value_to_string(context, value));
  }
  if (JSValueIsObject(context, value)) {
    JSObjectRef object = JSValueToObject(context, value, nullptr);
    if (object != nullptr && JSValueIsObjectOfClass(context, value, get_jsc_typed_godot_class())) {
      JavaScriptCoreTypedGodotObjectPrivate *typed_object =
          static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(object));
      if (typed_object != nullptr && typed_object->object_handle != 0) {
        return GodotTSXTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
      }
    }
    if (object != nullptr && JSValueIsObjectOfClass(context, value, get_jsc_typed_rid_class())) {
      JavaScriptCoreTypedRidPrivate *typed_rid =
          static_cast<JavaScriptCoreTypedRidPrivate *>(JSObjectGetPrivate(object));
      if (typed_rid != nullptr) {
        return GodotTSXTypedValueCodec::encode_rid(typed_rid->rid);
      }
    }

    String godot_type;
    GodotTSXTypedValue typed_builtin;
    if (object != nullptr &&
        read_jsc_string_property(context, object, "__godotType", godot_type) &&
        jsc_builtin_object_to_typed_value(context, object, godot_type, typed_builtin)) {
      return typed_builtin;
    }

    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    if (object != nullptr &&
        read_jsc_number(context, object, "x", x) &&
        read_jsc_number(context, object, "y", y) &&
        read_jsc_number(context, object, "z", z)) {
      return GodotTSXTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
    }
  }

  return GodotTSXTypedValue();
}

void set_jsc_property_number(JSContextRef context, JSObjectRef object, const char *name, double value) {
  JSStringRef property_name = JSStringCreateWithUTF8CString(name);
  JSObjectSetProperty(context, object, property_name, JSValueMakeNumber(context, value), kJSPropertyAttributeNone, nullptr);
  JSStringRelease(property_name);
}

void set_jsc_property_value(JSContextRef context, JSObjectRef object, const char *name, JSValueRef value) {
  JSStringRef property_name = JSStringCreateWithUTF8CString(name);
  JSObjectSetProperty(context, object, property_name, value, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(property_name);
}

void set_jsc_godot_type(JSContextRef context, JSObjectRef object, const char *type) {
  JSStringRef type_text = JSStringCreateWithUTF8CString(type);
  JSValueRef type_value = JSValueMakeString(context, type_text);
  JSStringRelease(type_text);
  set_jsc_property_value(context, object, "__godotType", type_value);
}

JSObjectRef make_jsc_vector2_object(JSContextRef context, real_t x, real_t y) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector2");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  return object;
}

JSObjectRef make_jsc_vector2i_object(JSContextRef context, int32_t x, int32_t y) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector2i");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  return object;
}

JSObjectRef make_jsc_vector3_object(JSContextRef context, real_t x, real_t y, real_t z) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector3");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  set_jsc_property_number(context, object, "z", z);
  return object;
}

JSObjectRef make_jsc_vector3i_object(JSContextRef context, int32_t x, int32_t y, int32_t z) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector3i");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  set_jsc_property_number(context, object, "z", z);
  return object;
}

JSObjectRef make_jsc_vector4_object(JSContextRef context, real_t x, real_t y, real_t z, real_t w) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector4");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  set_jsc_property_number(context, object, "z", z);
  set_jsc_property_number(context, object, "w", w);
  return object;
}

JSObjectRef make_jsc_vector4i_object(JSContextRef context, int32_t x, int32_t y, int32_t z, int32_t w) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Vector4i");
  set_jsc_property_number(context, object, "x", x);
  set_jsc_property_number(context, object, "y", y);
  set_jsc_property_number(context, object, "z", z);
  set_jsc_property_number(context, object, "w", w);
  return object;
}

JSObjectRef make_jsc_quaternion_object(JSContextRef context, real_t x, real_t y, real_t z, real_t w) {
  JSObjectRef object = make_jsc_vector4_object(context, x, y, z, w);
  set_jsc_godot_type(context, object, "Quaternion");
  return object;
}

JSObjectRef make_jsc_color_object(JSContextRef context, real_t r, real_t g, real_t b, real_t a) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Color");
  set_jsc_property_number(context, object, "r", r);
  set_jsc_property_number(context, object, "g", g);
  set_jsc_property_number(context, object, "b", b);
  set_jsc_property_number(context, object, "a", a);
  return object;
}

JSObjectRef make_jsc_basis_object(JSContextRef context, const GodotTSXTypedBasis &basis) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Basis");
  set_jsc_property_value(context, object, "x", make_jsc_vector3_object(context, basis.x.x, basis.x.y, basis.x.z));
  set_jsc_property_value(context, object, "y", make_jsc_vector3_object(context, basis.y.x, basis.y.y, basis.y.z));
  set_jsc_property_value(context, object, "z", make_jsc_vector3_object(context, basis.z.x, basis.z.y, basis.z.z));
  return object;
}

JSObjectRef make_jsc_plane_object(JSContextRef context, const GodotTSXTypedPlane &plane) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Plane");
  set_jsc_property_value(context, object, "normal", make_jsc_vector3_object(context, plane.normal.x, plane.normal.y, plane.normal.z));
  set_jsc_property_number(context, object, "d", plane.d);
  return object;
}

JSObjectRef make_jsc_transform2d_object(JSContextRef context, const GodotTSXTypedTransform2D &transform) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Transform2D");
  set_jsc_property_value(context, object, "x", make_jsc_vector2_object(context, transform.x.x, transform.x.y));
  set_jsc_property_value(context, object, "y", make_jsc_vector2_object(context, transform.y.x, transform.y.y));
  set_jsc_property_value(context, object, "origin", make_jsc_vector2_object(context, transform.origin.x, transform.origin.y));
  return object;
}

JSObjectRef make_jsc_transform3d_object(JSContextRef context, const GodotTSXTypedTransform3D &transform) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Transform3D");
  set_jsc_property_value(context, object, "basis", make_jsc_basis_object(context, transform.basis));
  set_jsc_property_value(context, object, "origin", make_jsc_vector3_object(context, transform.origin.x, transform.origin.y, transform.origin.z));
  return object;
}

JSObjectRef make_jsc_rect2_object(JSContextRef context, const GodotTSXTypedRect2 &rect) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Rect2");
  set_jsc_property_value(context, object, "position", make_jsc_vector2_object(context, rect.position.x, rect.position.y));
  set_jsc_property_value(context, object, "size", make_jsc_vector2_object(context, rect.size.x, rect.size.y));
  return object;
}

JSObjectRef make_jsc_rect2i_object(JSContextRef context, const GodotTSXTypedRect2i &rect) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Rect2i");
  set_jsc_property_value(context, object, "position", make_jsc_vector2i_object(context, rect.position.x, rect.position.y));
  set_jsc_property_value(context, object, "size", make_jsc_vector2i_object(context, rect.size.x, rect.size.y));
  return object;
}

JSObjectRef make_jsc_aabb_object(JSContextRef context, const GodotTSXTypedAABB &aabb) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "AABB");
  set_jsc_property_value(context, object, "position", make_jsc_vector3_object(context, aabb.position.x, aabb.position.y, aabb.position.z));
  set_jsc_property_value(context, object, "size", make_jsc_vector3_object(context, aabb.size.x, aabb.size.y, aabb.size.z));
  return object;
}

JSObjectRef make_jsc_projection_object(JSContextRef context, const GodotTSXTypedProjection &projection) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  set_jsc_godot_type(context, object, "Projection");
  set_jsc_property_value(context, object, "x", make_jsc_vector4_object(context, projection.x.x, projection.x.y, projection.x.z, projection.x.w));
  set_jsc_property_value(context, object, "y", make_jsc_vector4_object(context, projection.y.x, projection.y.y, projection.y.z, projection.y.w));
  set_jsc_property_value(context, object, "z", make_jsc_vector4_object(context, projection.z.x, projection.z.y, projection.z.z, projection.z.w));
  set_jsc_property_value(context, object, "w", make_jsc_vector4_object(context, projection.w.x, projection.w.y, projection.w.z, projection.w.w));
  return object;
}

JSObjectRef make_jsc_packed_byte_array_object(JSContextRef context, const PackedByteArray &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedByteArray");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeNumber(context, double(array[index])), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_int32_array_object(JSContextRef context, const PackedInt32Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedInt32Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeNumber(context, double(array[index])), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_int64_array_object(JSContextRef context, const PackedInt64Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedInt64Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeNumber(context, double(array[index])), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_float32_array_object(JSContextRef context, const PackedFloat32Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedFloat32Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeNumber(context, double(array[index])), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_float64_array_object(JSContextRef context, const PackedFloat64Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedFloat64Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeNumber(context, double(array[index])), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_string_array_object(JSContextRef context, const PackedStringArray &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedStringArray");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    JSStringRef text = make_js_string(String(array[index]));
    JSObjectSetPropertyAtIndex(context, values, index, JSValueMakeString(context, text), nullptr);
    JSStringRelease(text);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_vector2_array_object(JSContextRef context, const PackedVector2Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedVector2Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    const Vector2 value = array[index];
    JSObjectSetPropertyAtIndex(context, values, index, make_jsc_vector2_object(context, value.x, value.y), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_vector3_array_object(JSContextRef context, const PackedVector3Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedVector3Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    const Vector3 value = array[index];
    JSObjectSetPropertyAtIndex(context, values, index, make_jsc_vector3_object(context, value.x, value.y, value.z), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_vector4_array_object(JSContextRef context, const PackedVector4Array &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedVector4Array");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    const Vector4 value = array[index];
    JSObjectSetPropertyAtIndex(context, values, index, make_jsc_vector4_object(context, value.x, value.y, value.z, value.w), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_packed_color_array_object(JSContextRef context, const PackedColorArray &array) {
  JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
  JSObjectRef values = JSObjectMakeArray(context, 0, nullptr, nullptr);
  set_jsc_godot_type(context, object, "PackedColorArray");
  for (uint32_t index = 0; index < uint32_t(array.size()); index += 1) {
    const Color value = array[index];
    JSObjectSetPropertyAtIndex(context, values, index, make_jsc_color_object(context, value.r, value.g, value.b, value.a), nullptr);
  }
  set_jsc_property_value(context, object, "values", values);
  return object;
}

JSObjectRef make_jsc_typed_rid_object(JSContextRef context, const RID &rid) {
  JavaScriptCoreTypedRidPrivate *private_data = new JavaScriptCoreTypedRidPrivate;
  private_data->rid = rid;
  JSObjectRef object = JSObjectMake(context, get_jsc_typed_rid_class(), private_data);
  set_jsc_godot_type(context, object, "RID");
  set_jsc_property_number(context, object, "id", static_cast<double>(rid.get_id()));
  set_jsc_property_value(context, object, "valid", JSValueMakeBoolean(context, rid.is_valid()));
  return object;
}

JSValueRef variant_to_jsc_value(JSContextRef context, GodotTSXTypedBindingRegistry *registry, const Variant &value) {
  switch (value.get_type()) {
    case Variant::NIL:
      return JSValueMakeUndefined(context);
    case Variant::BOOL:
      return JSValueMakeBoolean(context, bool(value));
    case Variant::INT:
      return JSValueMakeNumber(context, double(int64_t(value)));
    case Variant::FLOAT:
      return JSValueMakeNumber(context, double(value));
    case Variant::STRING: {
      JSStringRef text = make_js_string(String(value));
      JSValueRef result = JSValueMakeString(context, text);
      JSStringRelease(text);
      return result;
    }
    case Variant::VECTOR2: {
      Vector2 vector = value;
      return make_jsc_vector2_object(context, vector.x, vector.y);
    }
    case Variant::VECTOR2I: {
      Vector2i vector = value;
      return make_jsc_vector2i_object(context, vector.x, vector.y);
    }
    case Variant::VECTOR3: {
      Vector3 vector = value;
      return make_jsc_vector3_object(context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR3I: {
      Vector3i vector = value;
      return make_jsc_vector3i_object(context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR4: {
      Vector4 vector = value;
      return make_jsc_vector4_object(context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::VECTOR4I: {
      Vector4i vector = value;
      return make_jsc_vector4i_object(context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::QUATERNION: {
      Quaternion quaternion = value;
      return make_jsc_quaternion_object(context, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    case Variant::PLANE: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_plane(Plane(value));
      return make_jsc_plane_object(context, typed.plane);
    }
    case Variant::BASIS: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_basis(Basis(value));
      return make_jsc_basis_object(context, typed.basis);
    }
    case Variant::TRANSFORM2D: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_transform2d(Transform2D(value));
      return make_jsc_transform2d_object(context, typed.transform2d);
    }
    case Variant::TRANSFORM3D: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_transform3d(Transform3D(value));
      return make_jsc_transform3d_object(context, typed.transform3d);
    }
    case Variant::RECT2: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_rect2(Rect2(value));
      return make_jsc_rect2_object(context, typed.rect2);
    }
    case Variant::RECT2I: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_rect2i(Rect2i(value));
      return make_jsc_rect2i_object(context, typed.rect2i);
    }
    case Variant::AABB: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_aabb(AABB(value));
      return make_jsc_aabb_object(context, typed.aabb);
    }
    case Variant::COLOR: {
      Color color = value;
      return make_jsc_color_object(context, color.r, color.g, color.b, color.a);
    }
    case Variant::PROJECTION: {
      const GodotTSXTypedValue typed = GodotTSXTypedValueCodec::encode_projection(Projection(value));
      return make_jsc_projection_object(context, typed.projection);
    }
    case Variant::RID: {
      return make_jsc_typed_rid_object(context, RID(value));
    }
    case Variant::PACKED_BYTE_ARRAY:
      return make_jsc_packed_byte_array_object(context, PackedByteArray(value));
    case Variant::PACKED_INT32_ARRAY:
      return make_jsc_packed_int32_array_object(context, PackedInt32Array(value));
    case Variant::PACKED_INT64_ARRAY:
      return make_jsc_packed_int64_array_object(context, PackedInt64Array(value));
    case Variant::PACKED_FLOAT32_ARRAY:
      return make_jsc_packed_float32_array_object(context, PackedFloat32Array(value));
    case Variant::PACKED_FLOAT64_ARRAY:
      return make_jsc_packed_float64_array_object(context, PackedFloat64Array(value));
    case Variant::PACKED_STRING_ARRAY:
      return make_jsc_packed_string_array_object(context, PackedStringArray(value));
    case Variant::PACKED_VECTOR2_ARRAY:
      return make_jsc_packed_vector2_array_object(context, PackedVector2Array(value));
    case Variant::PACKED_VECTOR3_ARRAY:
      return make_jsc_packed_vector3_array_object(context, PackedVector3Array(value));
    case Variant::PACKED_VECTOR4_ARRAY:
      return make_jsc_packed_vector4_array_object(context, PackedVector4Array(value));
    case Variant::PACKED_COLOR_ARRAY:
      return make_jsc_packed_color_array_object(context, PackedColorArray(value));
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return JSValueMakeNull(context);
      }
      const uint32_t class_id = godottsx_typed_class_id_for_object(object);
      const uint64_t object_handle = registry->bind_object(object, class_id, false);
      return make_jsc_typed_godot_object(context, registry, class_id, object_handle, true);
    }
    default:
      return JSValueMakeNull(context);
  }
}

JSValueRef typed_return_to_jsc_value(
    JSContextRef context,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXTypedReturnValue &value) {
  const GodotTSXTypedValue &typed = value.typed;
  switch (value.kind) {
    case GodotTSXTypedReturnKind::NIL:
      return JSValueMakeUndefined(context);
    case GodotTSXTypedReturnKind::BOOL:
      return JSValueMakeBoolean(context, typed.bool_value);
    case GodotTSXTypedReturnKind::INT:
      return JSValueMakeNumber(context, double(typed.int_value));
    case GodotTSXTypedReturnKind::FLOAT:
      return JSValueMakeNumber(context, typed.float_value);
    case GodotTSXTypedReturnKind::STRING: {
      JSStringRef text = make_js_string(typed.string_value);
      JSValueRef result = JSValueMakeString(context, text);
      JSStringRelease(text);
      return result;
    }
    case GodotTSXTypedReturnKind::VECTOR2: {
      return make_jsc_vector2_object(context, typed.vector2.x, typed.vector2.y);
    }
    case GodotTSXTypedReturnKind::VECTOR2I: {
      return make_jsc_vector2i_object(context, typed.vector2i.x, typed.vector2i.y);
    }
    case GodotTSXTypedReturnKind::VECTOR3: {
      return make_jsc_vector3_object(context, typed.vector3.x, typed.vector3.y, typed.vector3.z);
    }
    case GodotTSXTypedReturnKind::VECTOR3I: {
      return make_jsc_vector3i_object(context, typed.vector3i.x, typed.vector3i.y, typed.vector3i.z);
    }
    case GodotTSXTypedReturnKind::VECTOR4: {
      return make_jsc_vector4_object(context, typed.vector4.x, typed.vector4.y, typed.vector4.z, typed.vector4.w);
    }
    case GodotTSXTypedReturnKind::VECTOR4I: {
      return make_jsc_vector4i_object(context, typed.vector4i.x, typed.vector4i.y, typed.vector4i.z, typed.vector4i.w);
    }
    case GodotTSXTypedReturnKind::QUATERNION: {
      return make_jsc_quaternion_object(context, typed.quaternion.x, typed.quaternion.y, typed.quaternion.z, typed.quaternion.w);
    }
    case GodotTSXTypedReturnKind::PLANE: {
      return make_jsc_plane_object(context, typed.plane);
    }
    case GodotTSXTypedReturnKind::BASIS: {
      return make_jsc_basis_object(context, typed.basis);
    }
    case GodotTSXTypedReturnKind::TRANSFORM2D: {
      return make_jsc_transform2d_object(context, typed.transform2d);
    }
    case GodotTSXTypedReturnKind::TRANSFORM3D: {
      return make_jsc_transform3d_object(context, typed.transform3d);
    }
    case GodotTSXTypedReturnKind::RECT2: {
      return make_jsc_rect2_object(context, typed.rect2);
    }
    case GodotTSXTypedReturnKind::RECT2I: {
      return make_jsc_rect2i_object(context, typed.rect2i);
    }
    case GodotTSXTypedReturnKind::AABB: {
      return make_jsc_aabb_object(context, typed.aabb);
    }
    case GodotTSXTypedReturnKind::COLOR: {
      return make_jsc_color_object(context, typed.color.r, typed.color.g, typed.color.b, typed.color.a);
    }
    case GodotTSXTypedReturnKind::PROJECTION: {
      return make_jsc_projection_object(context, typed.projection);
    }
    case GodotTSXTypedReturnKind::RID:
      return make_jsc_typed_rid_object(context, typed.rid_value);
    case GodotTSXTypedReturnKind::PACKED_BYTE_ARRAY:
      return make_jsc_packed_byte_array_object(context, typed.packed_byte_array_value);
    case GodotTSXTypedReturnKind::PACKED_INT32_ARRAY:
      return make_jsc_packed_int32_array_object(context, typed.packed_int32_array_value);
    case GodotTSXTypedReturnKind::PACKED_INT64_ARRAY:
      return make_jsc_packed_int64_array_object(context, typed.packed_int64_array_value);
    case GodotTSXTypedReturnKind::PACKED_FLOAT32_ARRAY:
      return make_jsc_packed_float32_array_object(context, typed.packed_float32_array_value);
    case GodotTSXTypedReturnKind::PACKED_FLOAT64_ARRAY:
      return make_jsc_packed_float64_array_object(context, typed.packed_float64_array_value);
    case GodotTSXTypedReturnKind::PACKED_STRING_ARRAY:
      return make_jsc_packed_string_array_object(context, typed.packed_string_array_value);
    case GodotTSXTypedReturnKind::PACKED_VECTOR2_ARRAY:
      return make_jsc_packed_vector2_array_object(context, typed.packed_vector2_array_value);
    case GodotTSXTypedReturnKind::PACKED_VECTOR3_ARRAY:
      return make_jsc_packed_vector3_array_object(context, typed.packed_vector3_array_value);
    case GodotTSXTypedReturnKind::PACKED_VECTOR4_ARRAY:
      return make_jsc_packed_vector4_array_object(context, typed.packed_vector4_array_value);
    case GodotTSXTypedReturnKind::PACKED_COLOR_ARRAY:
      return make_jsc_packed_color_array_object(context, typed.packed_color_array_value);
    case GodotTSXTypedReturnKind::OBJECT_HANDLE:
      return make_jsc_typed_godot_object(context, registry, typed.object_class_id, typed.object_handle, true);
    case GodotTSXTypedReturnKind::OBJECT_POINTER: {
      if (typed.object_ptr == nullptr) return JSValueMakeNull(context);
      const uint64_t object_handle = registry->bind_object(
          typed.object_ptr,
          typed.object_class_id,
          false);
      return object_handle == 0
          ? JSValueMakeNull(context)
          : make_jsc_typed_godot_object(
                context,
                registry,
                typed.object_class_id,
                object_handle,
                true);
    }
    case GodotTSXTypedReturnKind::VARIANT_SLOW_PATH:
      return variant_to_jsc_value(context, registry, value.variant_slow_path);
    default:
      return JSValueMakeNull(context);
  }
}

void throw_typed_error(JSContextRef context, JSValueRef *exception, const String &code, const String &message) {
  if (exception == nullptr) {
    return;
  }
  JSStringRef text = make_js_string(String("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + String(":") + message);
  *exception = JSValueMakeString(context, text);
  JSStringRelease(text);
}

void jsc_typed_godot_object_finalize(JSObjectRef object) {
  JavaScriptCoreTypedGodotObjectPrivate *private_data =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(object));
  if (private_data != nullptr &&
      private_data->owns_handle &&
      private_data->registry != nullptr &&
      private_data->object_handle != 0) {
    private_data->registry->release_object(private_data->object_handle);
    private_data->object_handle = 0;
    private_data->owns_handle = false;
  }
  delete private_data;
}

void jsc_typed_rid_finalize(JSObjectRef object) {
  JavaScriptCoreTypedRidPrivate *private_data =
      static_cast<JavaScriptCoreTypedRidPrivate *>(JSObjectGetPrivate(object));
  delete private_data;
}

JSClassRef get_jsc_typed_godot_class() {
  if (g_jsc_typed_godot_object_class != nullptr) {
    return g_jsc_typed_godot_object_class;
  }

  JSClassDefinition class_definition = kJSClassDefinitionEmpty;
  class_definition.className = "GodotTSXTypedGodotObject";
  class_definition.finalize = jsc_typed_godot_object_finalize;
  g_jsc_typed_godot_object_class = JSClassCreate(&class_definition);
  return g_jsc_typed_godot_object_class;
}

JSClassRef get_jsc_typed_rid_class() {
  if (g_jsc_typed_rid_class != nullptr) {
    return g_jsc_typed_rid_class;
  }

  JSClassDefinition class_definition = kJSClassDefinitionEmpty;
  class_definition.className = "GodotTSXTypedRid";
  class_definition.finalize = jsc_typed_rid_finalize;
  g_jsc_typed_rid_class = JSClassCreate(&class_definition);
  return g_jsc_typed_rid_class;
}

JSValueRef jsc_typed_method_call(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *private_data =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (private_data == nullptr || private_data->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot Private registry is missing.");
    return JSValueMakeUndefined(context);
  }
  if (private_data->object_handle == 0) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 1 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot method id must be numeric.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t method_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  GodotTSXTypedCallFrame typed_args;
  for (size_t index = 1; index < argument_count; index += 1) {
    if (!typed_args.push(jsc_value_to_typed_value(context, arguments[index]))) {
      throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
      return JSValueMakeUndefined(context);
    }
  }

  GodotTSXTypedCallResult result = private_data->registry->call_typed_method(
      private_data->class_id,
      method_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }

  return typed_return_to_jsc_value(context, private_data->registry, result.value);
}

JSValueRef jsc_typed_property_get(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *private_data =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (private_data == nullptr || private_data->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot Private registry is missing.");
    return JSValueMakeUndefined(context);
  }
  if (private_data->object_handle == 0) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 1 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t property_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  GodotTSXTypedCallResult result = private_data->registry->call_typed_property_get(
      private_data->class_id,
      property_id,
      private_data->object_handle);
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }

  return typed_return_to_jsc_value(context, private_data->registry, result.value);
}

JSValueRef jsc_typed_property_set(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *private_data =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (private_data == nullptr || private_data->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot Private registry is missing.");
    return JSValueMakeUndefined(context);
  }
  if (private_data->object_handle == 0) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 2 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot property id and value are required.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t property_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  GodotTSXTypedCallFrame typed_args;
  if (!typed_args.push(jsc_value_to_typed_value(context, arguments[1]))) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    return JSValueMakeUndefined(context);
  }

  GodotTSXTypedCallResult result = private_data->registry->call_typed_property_set(
      private_data->class_id,
      property_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }

  return typed_return_to_jsc_value(context, private_data->registry, result.value);
}

JSValueRef jsc_typed_signal_connect(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *private_data =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (private_data == nullptr || private_data->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot Private registry is missing.");
    return JSValueMakeUndefined(context);
  }
  if (private_data->object_handle == 0) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 2 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t signal_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  GodotTSXTypedCallFrame typed_args;
  if (!typed_args.push(jsc_value_to_typed_value(context, arguments[1]))) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
    return JSValueMakeUndefined(context);
  }

  GodotTSXTypedCallResult result = private_data->registry->call_typed_signal_connect(
      private_data->class_id,
      signal_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }

  return typed_return_to_jsc_value(context, private_data->registry, result.value);
}

JSValueRef make_jsc_typed_godot_object(
    JSContextRef ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle) {
  if (registry == nullptr || object_handle == 0) {
    return JSValueMakeNull(ctx);
  }

  JavaScriptCoreTypedGodotObjectPrivate *object_private = new JavaScriptCoreTypedGodotObjectPrivate;
  object_private->registry = registry;
  object_private->class_id = class_id;
  object_private->object_handle = object_handle;
  object_private->owns_handle = owns_handle;

  JSObjectRef object = JSObjectMake(ctx, get_jsc_typed_godot_class(), object_private);
  JSObjectSetPrivate(object, object_private);

#if GODOTTSX_SHIPPING
  JSB_SCOPED_OBF_STR(call_by_id, "__godottsxCallById", 0x61a2b30bu);
  const char *call_by_id_name = call_by_id.c_str();
#else
  const char *call_by_id_name = "__godottsxCallById";
#endif
  JSStringRef call_name = JSStringCreateWithUTF8CString(call_by_id_name);
  JSObjectRef call_function = JSObjectMakeFunctionWithCallback(ctx, call_name, jsc_typed_method_call);
  JSObjectSetProperty(ctx, object, call_name, call_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(call_name);
  JSStringRef dynamic_name = JSStringCreateWithUTF8CString("call");
  JSObjectRef dynamic_function = JSObjectMakeFunctionWithCallback(ctx, dynamic_name,
      [](JSContextRef ctx, JSObjectRef fn, JSObjectRef receiver, size_t argc, const JSValueRef argv[], JSValueRef *exception) -> JSValueRef {
        if (argc == 0 || !JSValueIsString(ctx, argv[0])) {
          throw_typed_error(ctx, exception, "JSB_TYPE_MISMATCH", "Object.call requires a Godot method name.");
          return JSValueMakeUndefined(ctx);
        }
        auto *target = static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(receiver));
        if (target == nullptr || target->registry == nullptr || target->object_handle == 0) {
          throw_typed_error(ctx, exception, "JSB_OBJECT_DISPOSED", "Object.call requires a live Godot object.");
          return JSValueMakeUndefined(ctx);
        }
        Array values;
        for (size_t i = 1; i < argc; ++i) {
          const auto arg = jsc_value_to_typed_value(ctx, argv[i]);
          if (arg.kind == GodotTSXTypedValueKind::OBJECT) {
            values.push_back(target->registry->resolve_object_ptr(arg.object_handle, arg.object_class_id));
          } else {
            values.push_back(GodotTSXTypedValueCodec::to_variant(arg));
          }
        }
        const GodotTSXTypedValue params[] = {
            jsc_value_to_typed_value(ctx, argv[0]), GodotTSXTypedValueCodec::encode_variant(values)};
        const auto result = target->registry->call_typed_method(
            target->class_id, JSB_METHOD_OBJECT_CALLV, target->object_handle, params, 2);
        if (result.error != GodotTSXTypedError::OK) {
          const String code = GodotTSXTypedHandleStore::error_message(result.error);
          throw_typed_error(ctx, exception, code, result.message.is_empty() ? code : result.message);
          return JSValueMakeUndefined(ctx);
        }
        return typed_return_to_jsc_value(ctx, target->registry, result.value);
      });
  JSObjectSetProperty(ctx, object, dynamic_name, dynamic_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(dynamic_name);

  JSStringRef get_property_name = JSStringCreateWithUTF8CString("getProperty");
  JSObjectRef get_property_function = JSObjectMakeFunctionWithCallback(ctx, get_property_name, jsc_typed_property_get);
  JSObjectSetProperty(ctx, object, get_property_name, get_property_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(get_property_name);

  JSStringRef set_property_name = JSStringCreateWithUTF8CString("setProperty");
  JSObjectRef set_property_function = JSObjectMakeFunctionWithCallback(ctx, set_property_name, jsc_typed_property_set);
  JSObjectSetProperty(ctx, object, set_property_name, set_property_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(set_property_name);

  JSStringRef connect_signal_name = JSStringCreateWithUTF8CString("connectSignal");
  JSObjectRef connect_signal_function = JSObjectMakeFunctionWithCallback(ctx, connect_signal_name, jsc_typed_signal_connect);
  JSObjectSetProperty(ctx, object, connect_signal_name, connect_signal_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(connect_signal_name);
  return object;
}

bool jsc_array_to_typed_call_frame(JSContextRef context, JSValueRef value, GodotTSXTypedCallFrame &out_frame) {
  if (value == nullptr || JSValueIsUndefined(context, value) || JSValueIsNull(context, value)) {
    return true;
  }
  if (!JSValueIsObject(context, value)) {
    return false;
  }
  JSObjectRef object = JSValueToObject(context, value, nullptr);
  if (object == nullptr) {
    return false;
  }

  JSStringRef length_name = JSStringCreateWithUTF8CString("length");
  JSValueRef length_value = JSObjectGetProperty(context, object, length_name, nullptr);
  JSStringRelease(length_name);
  if (length_value == nullptr || !JSValueIsNumber(context, length_value)) {
    return false;
  }

  const uint32_t length = uint32_t(JSValueToNumber(context, length_value, nullptr));
  for (uint32_t index = 0; index < length; index += 1) {
    JSValueRef item = JSObjectGetPropertyAtIndex(context, object, index, nullptr);
    if (!out_frame.push(jsc_value_to_typed_value(context, item))) {
      return false;
    }
  }
  return true;
}

JSValueRef jsc_construct_typed_godot_object_for_class(
    JSContextRef context,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    JSValueRef *exception) {
  if (registry == nullptr || class_id == 0) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
    return JSValueMakeUndefined(context);
  }

  GodotTSXTypedCallResult result = registry->call_constructor(class_id);
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }
  return typed_return_to_jsc_value(context, registry, result.value);
}

JSObjectRef jsc_construct_typed_godot_object(
    JSContextRef context,
    JSObjectRef constructor,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)argument_count;
  (void)arguments;
  JavaScriptCoreTypedGodotObjectPrivate *constructor_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(constructor));
  JSValueRef value = jsc_construct_typed_godot_object_for_class(
      context,
      constructor_private == nullptr ? nullptr : constructor_private->registry,
      constructor_private == nullptr ? 0 : constructor_private->class_id,
      exception);
  return JSValueToObject(context, value, exception);
}

JSValueRef jsc_construct_typed_godot_object_from_namespace(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (namespace_private == nullptr || namespace_private->registry == nullptr || argument_count < 1 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor requires a class id.");
    return JSValueMakeUndefined(context);
  }
  return jsc_construct_typed_godot_object_for_class(
      context,
      namespace_private->registry,
      uint32_t(JSValueToNumber(context, arguments[0], nullptr)),
      exception);
}

JSValueRef jsc_free_typed_godot_object(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (namespace_private == nullptr || namespace_private->registry == nullptr || argument_count < 1 || !JSValueIsNumber(context, arguments[0])) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot free requires an object handle.");
    return JSValueMakeUndefined(context);
  }
  namespace_private->registry->release_object(uint64_t(JSValueToNumber(context, arguments[0], nullptr)));
  return JSValueMakeUndefined(context);
}

JSValueRef jsc_call_singleton_typed_method(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (namespace_private == nullptr || namespace_private->registry == nullptr || argument_count < 2 ||
      !JSValueIsNumber(context, arguments[0]) || !JSValueIsNumber(context, arguments[1])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton call requires class and method ids.");
    return JSValueMakeUndefined(context);
  }

  GodotTSXTypedCallFrame typed_args;
  if (argument_count >= 3 && !jsc_array_to_typed_call_frame(context, arguments[2], typed_args)) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array.");
    return JSValueMakeUndefined(context);
  }

  GodotTSXTypedCallResult result = namespace_private->registry->call_typed_method(
      uint32_t(JSValueToNumber(context, arguments[0], nullptr)),
      uint32_t(JSValueToNumber(context, arguments[1], nullptr)),
      0,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }
  return typed_return_to_jsc_value(context, namespace_private->registry, result.value);
}

JSValueRef jsc_call_builtin_typed_method(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (namespace_private == nullptr || namespace_private->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin namespace is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 3 || !JSValueIsNumber(context, arguments[0]) || !JSValueIsNumber(context, arguments[1])) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin call requires builtin class id, method id and base value.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t builtin_class_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  const uint32_t method_id = uint32_t(JSValueToNumber(context, arguments[1], nullptr));
  GodotTSXTypedCallFrame typed_args;
  if (argument_count >= 4 && !jsc_array_to_typed_call_frame(context, arguments[3], typed_args)) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed builtin arguments must be an array.");
    return JSValueMakeUndefined(context);
  }

  const GodotTSXTypedValue base = jsc_value_to_typed_value(context, arguments[2]);
  GodotTSXTypedCallResult result = namespace_private->registry->call_builtin_method(
      builtin_class_id,
      method_id,
      base,
      typed_args.data(),
      typed_args.size());
  if (result.error != GodotTSXTypedError::OK) {
    const String code = GodotTSXTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }
  return typed_return_to_jsc_value(context, namespace_private->registry, result.value);
}

JSValueRef jsc_wrap_typed_godot_object(
    JSContextRef context,
    JSObjectRef function,
    JSObjectRef this_object,
    size_t argument_count,
    const JSValueRef arguments[],
    JSValueRef *exception) {
  (void)function;
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private =
      static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(this_object));
  if (namespace_private == nullptr || namespace_private->registry == nullptr) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot Private namespace registry is missing.");
    return JSValueMakeUndefined(context);
  }
  if (argument_count < 2 || !JSValueIsNumber(context, arguments[0]) || !JSValueIsNumber(context, arguments[1])) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot wrapper requires numeric class and handle ids.");
    return JSValueMakeUndefined(context);
  }

  const uint32_t class_id = uint32_t(JSValueToNumber(context, arguments[0], nullptr));
  const uint64_t object_handle = uint64_t(JSValueToNumber(context, arguments[1], nullptr));
  if (object_handle == 0) {
    throw_typed_error(context, exception, "JSB_OBJECT_DISPOSED", "Typed Godot wrapper received an invalid handle.");
    return JSValueMakeUndefined(context);
  }

  return make_jsc_typed_godot_object(context, namespace_private->registry, class_id, object_handle);
}

struct JavaScriptCoreGeneratedClassRegistrationContext {
  JSContextRef context = nullptr;
  JSObjectRef namespace_object = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
};

void register_jsc_generated_class_constructor(
    const GodotTSXGeneratedTypedClassInfo &info,
    void *user_data) {
  JavaScriptCoreGeneratedClassRegistrationContext *context =
      static_cast<JavaScriptCoreGeneratedClassRegistrationContext *>(user_data);
  if (context == nullptr || context->context == nullptr || context->namespace_object == nullptr ||
      context->registry == nullptr || !info.constructible) {
    return;
  }

  JavaScriptCoreTypedGodotObjectPrivate *constructor_private = new JavaScriptCoreTypedGodotObjectPrivate;
  constructor_private->registry = context->registry;
  constructor_private->class_id = info.class_id;
  JSObjectRef constructor = JSObjectMakeConstructor(
      context->context,
      get_jsc_typed_godot_class(),
      jsc_construct_typed_godot_object);
  JSObjectSetPrivate(constructor, constructor_private);
  JSStringRef name = JSStringCreateWithUTF8CString(info.name);
  JSObjectSetProperty(context->context, context->namespace_object, name, constructor, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(name);
}

#endif

} // namespace

void register_typed_godot_bindings(JSContextRef ctx, GodotTSXTypedBindingRegistry *registry) {
  ensure_generated_bindings_registered(registry);

#if defined(__APPLE__)
  if (ctx == nullptr || registry == nullptr) {
    return;
  }

  JSObjectRef global = JSContextGetGlobalObject(ctx);
  JavaScriptCoreTypedGodotObjectPrivate *namespace_private = new JavaScriptCoreTypedGodotObjectPrivate;
  namespace_private->registry = registry;
  JSObjectRef typed_namespace = JSObjectMake(ctx, get_jsc_typed_godot_class(), namespace_private);
  JSObjectSetPrivate(typed_namespace, namespace_private);

  JSStringRef call_name = JSStringCreateWithUTF8CString("call");
  JSObjectRef call_function = JSObjectMakeFunctionWithCallback(ctx, call_name, jsc_typed_method_call);
  JSObjectSetProperty(ctx, typed_namespace, call_name, call_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(call_name);

  JSStringRef wrap_name = JSStringCreateWithUTF8CString("wrap");
  JSObjectRef wrap_function = JSObjectMakeFunctionWithCallback(ctx, wrap_name, jsc_wrap_typed_godot_object);
  JSObjectSetProperty(ctx, typed_namespace, wrap_name, wrap_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(wrap_name);

  JSStringRef construct_name = JSStringCreateWithUTF8CString("constructObject");
  JSObjectRef construct_function = JSObjectMakeFunctionWithCallback(ctx, construct_name, jsc_construct_typed_godot_object_from_namespace);
  JSObjectSetProperty(ctx, typed_namespace, construct_name, construct_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(construct_name);

  JSStringRef free_name = JSStringCreateWithUTF8CString("freeObject");
  JSObjectRef free_function = JSObjectMakeFunctionWithCallback(ctx, free_name, jsc_free_typed_godot_object);
  JSObjectSetProperty(ctx, typed_namespace, free_name, free_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(free_name);

  JSStringRef queue_free_name = JSStringCreateWithUTF8CString("queueFreeObject");
  JSObjectSetProperty(ctx, typed_namespace, queue_free_name, free_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(queue_free_name);

  JSStringRef singleton_name = JSStringCreateWithUTF8CString("callSingletonTypedMethod");
  JSObjectRef singleton_function = JSObjectMakeFunctionWithCallback(ctx, singleton_name, jsc_call_singleton_typed_method);
  JSObjectSetProperty(ctx, typed_namespace, singleton_name, singleton_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(singleton_name);

  JSStringRef builtin_name = JSStringCreateWithUTF8CString("callBuiltinMethod");
  JSObjectRef builtin_function = JSObjectMakeFunctionWithCallback(ctx, builtin_name, jsc_call_builtin_typed_method);
  JSObjectSetProperty(ctx, typed_namespace, builtin_name, builtin_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(builtin_name);

  JavaScriptCoreGeneratedClassRegistrationContext class_registration;
  class_registration.context = ctx;
  class_registration.namespace_object = typed_namespace;
  class_registration.registry = registry;
  visit_generated_godot_typed_classes(register_jsc_generated_class_constructor, &class_registration);

  JSStringRef namespace_name = JSStringCreateWithUTF8CString("__godottsxTypedGodot");
  JSObjectSetProperty(ctx, global, namespace_name, typed_namespace, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(namespace_name);
#else
  (void)ctx;
#endif
}

void dispose_javascriptcore_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_jsc_bootstrap_mutex);
  g_jsc_bootstrapped_registries.erase(
      std::remove(g_jsc_bootstrapped_registries.begin(), g_jsc_bootstrapped_registries.end(), registry),
      g_jsc_bootstrapped_registries.end());
}

} // namespace godot
