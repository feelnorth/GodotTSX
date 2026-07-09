#include "quickjs_typed_bindings.h"

#include "../../core/jsbradge_typed_call_frame.h"
#include "../../core/jsbradge_typed_class_id.h"
#include "../../core/native_godot_variant_codec.h"
#include "../../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/callable_custom.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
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

JSClassID g_quickjs_typed_godot_object_class_id = 0;
JSClassID g_quickjs_typed_rid_class_id = 0;
std::mutex g_quickjs_bootstrap_mutex;
std::vector<JsBradgeTypedBindingRegistry *> g_quickjs_bootstrapped_registries;
std::vector<JSRuntime *> g_quickjs_registered_runtimes;
struct QuickJsContextRegistry {
  JSContext *context = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
};
struct QuickJsTypedRidOpaque {
  RID rid;
};
std::vector<QuickJsContextRegistry> g_quickjs_context_registries;

void ensure_quickjs_typed_class(JSContext *ctx);
JsBradgeTypedValue quickjs_value_to_typed_value(JSContext *ctx, JSValueConst value);
JSValue variant_to_quickjs_value(JSContext *ctx, JsBradgeTypedBindingRegistry *registry, const Variant &value);
bool quickjs_value_to_variant_slow_path(JSContext *ctx, JSValueConst value, Variant &out_value);
JSValue make_quickjs_typed_rid_object(JSContext *ctx, const RID &rid);

void ensure_generated_bindings_registered(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (JsBradgeTypedBindingRegistry *bootstrapped : g_quickjs_bootstrapped_registries) {
    if (bootstrapped == registry) {
      return;
    }
  }

  register_generated_godot_typed_bindings(*registry);
  g_quickjs_bootstrapped_registries.push_back(registry);
}

void remember_quickjs_context_registry(JSContext *ctx, JsBradgeTypedBindingRegistry *registry) {
  if (ctx == nullptr || registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (QuickJsContextRegistry &entry : g_quickjs_context_registries) {
    if (entry.context == ctx) {
      entry.registry = registry;
      return;
    }
  }

  QuickJsContextRegistry entry;
  entry.context = ctx;
  entry.registry = registry;
  g_quickjs_context_registries.push_back(entry);
}

JsBradgeTypedBindingRegistry *quickjs_registry_for_context(JSContext *ctx) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (const QuickJsContextRegistry &entry : g_quickjs_context_registries) {
    if (entry.context == ctx) {
      return entry.registry;
    }
  }
  return nullptr;
}

void forget_quickjs_registry(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  g_quickjs_context_registries.erase(
      std::remove_if(
          g_quickjs_context_registries.begin(),
          g_quickjs_context_registries.end(),
          [registry](const QuickJsContextRegistry &entry) { return entry.registry == registry; }),
      g_quickjs_context_registries.end());
}

String typed_error_code(JsBradgeTypedError error) {
  return JsBradgeTypedHandleStore::error_message(error);
}

JSValue throw_typed_error(JSContext *ctx, const String &code, const String &message) {
  CharString code_utf8 = code.utf8();
  CharString message_utf8 = message.utf8();
  return JS_ThrowTypeError(
      ctx,
      "JSB_TYPED_BINDING_CALLBACK_FAILED:%s:%s",
      code_utf8.get_data(),
      message_utf8.get_data());
}

JSValue throw_typed_call_error(JSContext *ctx, const JsBradgeTypedCallResult &result) {
  const String code = typed_error_code(result.error);
  const String message = result.message.is_empty() ? code : result.message;
  return throw_typed_error(ctx, code, message);
}

bool quickjs_array_to_typed_call_frame(JSContext *ctx, JSValueConst value, JsBradgeTypedCallFrame &out_frame) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    return true;
  }
  if (!JS_IsArray(value)) {
    return false;
  }

  int64_t length = 0;
  if (JS_GetLength(ctx, value, &length) != 0 || length < 0) {
    return false;
  }
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
    const bool pushed = out_frame.push(quickjs_value_to_typed_value(ctx, item));
    JS_FreeValue(ctx, item);
    if (!pushed) {
      return false;
    }
  }
  return true;
}

bool read_quickjs_number(JSContext *ctx, JSValueConst value, double &out_value) {
  return JS_ToFloat64(ctx, &out_value, value) == 0;
}

String quickjs_value_to_godot_string(JSContext *ctx, JSValueConst value) {
  const char *text = JS_ToCString(ctx, value);
  String result = text == nullptr ? String() : String(text);
  JS_FreeCString(ctx, text);
  return result;
}

class QuickJsFunctionCallable : public CallableCustom {
public:
  QuickJsFunctionCallable(JSContext *p_ctx, JsBradgeTypedBindingRegistry *p_registry, JSValueConst p_function) :
      ctx(p_ctx),
      registry(p_registry),
      function(JS_UNDEFINED) {
    if (ctx != nullptr) {
      function = JS_DupValue(ctx, p_function);
    }
  }

  ~QuickJsFunctionCallable() override {
    if (ctx != nullptr) {
      JS_FreeValue(ctx, function);
    }
  }

  uint32_t hash() const override {
    return uint32_t(reinterpret_cast<uintptr_t>(this));
  }

  String get_as_text() const override {
    return "JsBradge QuickJS JS Function Callable";
  }

  CompareEqualFunc get_compare_equal_func() const override {
    return nullptr;
  }

  CompareLessFunc get_compare_less_func() const override {
    return nullptr;
  }

  ObjectID get_object() const override {
    return ObjectID();
  }

  void call(
      const Variant **p_arguments,
      int p_argcount,
      Variant &r_return_value,
      GDExtensionCallError &r_call_error) const override {
    r_call_error.error = GDEXTENSION_CALL_OK;
    r_call_error.argument = 0;
    r_call_error.expected = 0;
    r_return_value = Variant();

    if (ctx == nullptr || JS_IsUndefined(function) || !JS_IsFunction(ctx, function)) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    std::vector<JSValue> argv;
    argv.reserve(p_argcount > 0 ? size_t(p_argcount) : 0);
    for (int index = 0; index < p_argcount; index += 1) {
      const Variant argument = p_arguments[index] == nullptr ? Variant() : *p_arguments[index];
      argv.push_back(variant_to_quickjs_value(ctx, registry, argument));
    }

    JSValue global = JS_GetGlobalObject(ctx);
    JSValue result = JS_Call(ctx, function, global, p_argcount, argv.empty() ? nullptr : argv.data());
    JS_FreeValue(ctx, global);
    for (JSValue &argument : argv) {
      JS_FreeValue(ctx, argument);
    }
    if (JS_IsException(result)) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    Variant converted_result;
    if (quickjs_value_to_variant_slow_path(ctx, result, converted_result)) {
      r_return_value = converted_result;
    }
    JS_FreeValue(ctx, result);
  }

private:
  JSContext *ctx = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  JSValue function;
};

bool quickjs_typed_object_to_variant(JSContext *ctx, JSValueConst value, Variant &out_value) {
  QuickJsTypedGodotObjectOpaque *typed_object =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (typed_object == nullptr || typed_object->registry == nullptr || typed_object->object_handle == 0) {
    return false;
  }
  Object *object = typed_object->registry->resolve_object_ptr(typed_object->object_handle, typed_object->class_id);
  if (object == nullptr) {
    return false;
  }
  out_value = Variant(object);
  (void)ctx;
  return true;
}

bool read_quickjs_string_property(JSContext *ctx, JSValueConst object, const char *name, String &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  if (!JS_IsString(value)) {
    JS_FreeValue(ctx, value);
    return false;
  }
  out_value = quickjs_value_to_godot_string(ctx, value);
  JS_FreeValue(ctx, value);
  return true;
}

bool read_quickjs_int_property(JSContext *ctx, JSValueConst object, const char *name, int64_t &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  const bool ok = JS_ToInt64Ext(ctx, &out_value, value) == 0;
  JS_FreeValue(ctx, value);
  return ok;
}

bool read_quickjs_number_property(JSContext *ctx, JSValueConst object, const char *name, double &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  const bool ok = read_quickjs_number(ctx, value, out_value);
  JS_FreeValue(ctx, value);
  return ok;
}

bool read_quickjs_object_property(JSContext *ctx, JSValueConst object, const char *name, JSValue &out_value) {
  JSValue value = JS_GetPropertyStr(ctx, object, name);
  if (!JS_IsObject(value)) {
    JS_FreeValue(ctx, value);
    return false;
  }
  out_value = value;
  return true;
}

bool read_quickjs_vector2_object(JSContext *ctx, JSValueConst object, Vector2 &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return true;
}

bool read_quickjs_vector2i_object(JSContext *ctx, JSValueConst object, Vector2i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y)) {
    return false;
  }
  out_value = Vector2i(int32_t(x), int32_t(y));
  return true;
}

bool read_quickjs_vector3_object(JSContext *ctx, JSValueConst object, Vector3 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

bool read_quickjs_vector3i_object(JSContext *ctx, JSValueConst object, Vector3i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y) ||
      !read_quickjs_int_property(ctx, object, "z", z)) {
    return false;
  }
  out_value = Vector3i(int32_t(x), int32_t(y), int32_t(z));
  return true;
}

bool read_quickjs_color_object(JSContext *ctx, JSValueConst object, Color &out_value) {
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 1.0;
  if (!read_quickjs_number_property(ctx, object, "r", r) ||
      !read_quickjs_number_property(ctx, object, "g", g) ||
      !read_quickjs_number_property(ctx, object, "b", b)) {
    return false;
  }
  read_quickjs_number_property(ctx, object, "a", a);
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return true;
}

bool read_quickjs_vector4_object(JSContext *ctx, JSValueConst object, Vector4 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z) ||
      !read_quickjs_number_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_quickjs_vector4i_object(JSContext *ctx, JSValueConst object, Vector4i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  int64_t w = 0;
  if (!read_quickjs_int_property(ctx, object, "x", x) ||
      !read_quickjs_int_property(ctx, object, "y", y) ||
      !read_quickjs_int_property(ctx, object, "z", z) ||
      !read_quickjs_int_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Vector4i(int32_t(x), int32_t(y), int32_t(z), int32_t(w));
  return true;
}

bool read_quickjs_quaternion_object(JSContext *ctx, JSValueConst object, Quaternion &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 1.0;
  if (!read_quickjs_number_property(ctx, object, "x", x) ||
      !read_quickjs_number_property(ctx, object, "y", y) ||
      !read_quickjs_number_property(ctx, object, "z", z) ||
      !read_quickjs_number_property(ctx, object, "w", w)) {
    return false;
  }
  out_value = Quaternion(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_quickjs_basis_object(JSContext *ctx, JSValueConst object, Basis &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue z_value = JS_UNDEFINED;
  Vector3 x;
  Vector3 y;
  Vector3 z;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "z", z_value) &&
      read_quickjs_vector3_object(ctx, x_value, x) &&
      read_quickjs_vector3_object(ctx, y_value, y) &&
      read_quickjs_vector3_object(ctx, z_value, z);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, z_value);
  if (!ok) {
    return false;
  }
  out_value = Basis(x, y, z);
  return true;
}

bool read_quickjs_plane_object(JSContext *ctx, JSValueConst object, Plane &out_value) {
  JSValue normal_value = JS_UNDEFINED;
  Vector3 normal;
  double d = 0.0;
  const bool ok = read_quickjs_object_property(ctx, object, "normal", normal_value) &&
      read_quickjs_vector3_object(ctx, normal_value, normal) &&
      read_quickjs_number_property(ctx, object, "d", d);
  JS_FreeValue(ctx, normal_value);
  if (!ok) {
    return false;
  }
  out_value = Plane(normal, real_t(d));
  return true;
}

bool read_quickjs_transform2d_object(JSContext *ctx, JSValueConst object, Transform2D &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue origin_value = JS_UNDEFINED;
  Vector2 x;
  Vector2 y;
  Vector2 origin;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "origin", origin_value) &&
      read_quickjs_vector2_object(ctx, x_value, x) &&
      read_quickjs_vector2_object(ctx, y_value, y) &&
      read_quickjs_vector2_object(ctx, origin_value, origin);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, origin_value);
  if (!ok) {
    return false;
  }
  out_value = Transform2D(x, y, origin);
  return true;
}

bool read_quickjs_transform3d_object(JSContext *ctx, JSValueConst object, Transform3D &out_value) {
  JSValue basis_value = JS_UNDEFINED;
  JSValue origin_value = JS_UNDEFINED;
  Basis basis;
  Vector3 origin;
  const bool ok = read_quickjs_object_property(ctx, object, "basis", basis_value) &&
      read_quickjs_object_property(ctx, object, "origin", origin_value) &&
      read_quickjs_basis_object(ctx, basis_value, basis) &&
      read_quickjs_vector3_object(ctx, origin_value, origin);
  JS_FreeValue(ctx, basis_value);
  JS_FreeValue(ctx, origin_value);
  if (!ok) {
    return false;
  }
  out_value = Transform3D(basis, origin);
  return true;
}

bool read_quickjs_rect2_object(JSContext *ctx, JSValueConst object, Rect2 &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector2 position;
  Vector2 size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector2_object(ctx, position_value, position) &&
      read_quickjs_vector2_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = Rect2(position, size);
  return true;
}

bool read_quickjs_rect2i_object(JSContext *ctx, JSValueConst object, Rect2i &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector2i position;
  Vector2i size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector2i_object(ctx, position_value, position) &&
      read_quickjs_vector2i_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = Rect2i(position, size);
  return true;
}

bool read_quickjs_aabb_object(JSContext *ctx, JSValueConst object, AABB &out_value) {
  JSValue position_value = JS_UNDEFINED;
  JSValue size_value = JS_UNDEFINED;
  Vector3 position;
  Vector3 size;
  const bool ok = read_quickjs_object_property(ctx, object, "position", position_value) &&
      read_quickjs_object_property(ctx, object, "size", size_value) &&
      read_quickjs_vector3_object(ctx, position_value, position) &&
      read_quickjs_vector3_object(ctx, size_value, size);
  JS_FreeValue(ctx, position_value);
  JS_FreeValue(ctx, size_value);
  if (!ok) {
    return false;
  }
  out_value = AABB(position, size);
  return true;
}

bool read_quickjs_projection_object(JSContext *ctx, JSValueConst object, Projection &out_value) {
  JSValue x_value = JS_UNDEFINED;
  JSValue y_value = JS_UNDEFINED;
  JSValue z_value = JS_UNDEFINED;
  JSValue w_value = JS_UNDEFINED;
  Vector4 x;
  Vector4 y;
  Vector4 z;
  Vector4 w;
  const bool ok = read_quickjs_object_property(ctx, object, "x", x_value) &&
      read_quickjs_object_property(ctx, object, "y", y_value) &&
      read_quickjs_object_property(ctx, object, "z", z_value) &&
      read_quickjs_object_property(ctx, object, "w", w_value) &&
      read_quickjs_vector4_object(ctx, x_value, x) &&
      read_quickjs_vector4_object(ctx, y_value, y) &&
      read_quickjs_vector4_object(ctx, z_value, z) &&
      read_quickjs_vector4_object(ctx, w_value, w);
  JS_FreeValue(ctx, x_value);
  JS_FreeValue(ctx, y_value);
  JS_FreeValue(ctx, z_value);
  JS_FreeValue(ctx, w_value);
  if (!ok) {
    return false;
  }
  out_value = Projection(x, y, z, w);
  return true;
}

bool read_quickjs_values_array_property(JSContext *ctx, JSValueConst object, JSValue &out_values, int64_t &out_length) {
  out_values = JS_GetPropertyStr(ctx, object, "values");
  if (!JS_IsArray(out_values)) {
    JS_FreeValue(ctx, out_values);
    out_values = JS_UNDEFINED;
    return false;
  }
  if (JS_GetLength(ctx, out_values, &out_length) != 0 || out_length < 0) {
    JS_FreeValue(ctx, out_values);
    out_values = JS_UNDEFINED;
    return false;
  }
  return true;
}

bool read_quickjs_packed_byte_array_object(JSContext *ctx, JSValueConst object, PackedByteArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedByteArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool ok = JS_ToInt64Ext(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(uint8_t(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_int32_array_object(JSContext *ctx, JSValueConst object, PackedInt32Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedInt32Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool ok = JS_ToInt64Ext(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(int32_t(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_int64_array_object(JSContext *ctx, JSValueConst object, PackedInt64Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedInt64Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    int64_t number = 0;
    const bool ok = JS_ToInt64Ext(ctx, &number, item) == 0;
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(number);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_float32_array_object(JSContext *ctx, JSValueConst object, PackedFloat32Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedFloat32Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    double number = 0.0;
    const bool ok = read_quickjs_number(ctx, item, number);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(float(number));
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_float64_array_object(JSContext *ctx, JSValueConst object, PackedFloat64Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedFloat64Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    double number = 0.0;
    const bool ok = read_quickjs_number(ctx, item, number);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(number);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_string_array_object(JSContext *ctx, JSValueConst object, PackedStringArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedStringArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    if (!JS_IsString(item)) {
      JS_FreeValue(ctx, item);
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(quickjs_value_to_godot_string(ctx, item));
    JS_FreeValue(ctx, item);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector2_array_object(JSContext *ctx, JSValueConst object, PackedVector2Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector2Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector2 vector;
    const bool ok = read_quickjs_vector2_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector3_array_object(JSContext *ctx, JSValueConst object, PackedVector3Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector3Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector3 vector;
    const bool ok = read_quickjs_vector3_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_vector4_array_object(JSContext *ctx, JSValueConst object, PackedVector4Array &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedVector4Array array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Vector4 vector;
    const bool ok = read_quickjs_vector4_object(ctx, item, vector);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(vector);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool read_quickjs_packed_color_array_object(JSContext *ctx, JSValueConst object, PackedColorArray &out_value) {
  JSValue values = JS_UNDEFINED;
  int64_t length = 0;
  if (!read_quickjs_values_array_property(ctx, object, values, length)) {
    return false;
  }
  PackedColorArray array;
  for (int64_t index = 0; index < length; index += 1) {
    JSValue item = JS_GetPropertyUint32(ctx, values, uint32_t(index));
    Color color;
    const bool ok = read_quickjs_color_object(ctx, item, color);
    JS_FreeValue(ctx, item);
    if (!ok) {
      JS_FreeValue(ctx, values);
      return false;
    }
    array.push_back(color);
  }
  JS_FreeValue(ctx, values);
  out_value = array;
  return true;
}

bool quickjs_builtin_object_to_typed_value(JSContext *ctx, JSValueConst object, const String &godot_type, JsBradgeTypedValue &out_value) {
  if (godot_type == "Vector2i") {
    Vector2i value;
    if (!read_quickjs_vector2i_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector2i(value);
    return true;
  }
  if (godot_type == "Vector3i") {
    Vector3i value;
    if (!read_quickjs_vector3i_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector3i(value);
    return true;
  }
  if (godot_type == "Vector4") {
    Vector4 value;
    if (!read_quickjs_vector4_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector4(value);
    return true;
  }
  if (godot_type == "Vector4i") {
    Vector4i value;
    if (!read_quickjs_vector4i_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector4i(value);
    return true;
  }
  if (godot_type == "Quaternion") {
    Quaternion value;
    if (!read_quickjs_quaternion_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_quaternion(value);
    return true;
  }
  if (godot_type == "Plane") {
    Plane value;
    if (!read_quickjs_plane_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_plane(value);
    return true;
  }
  if (godot_type == "Basis") {
    Basis value;
    if (!read_quickjs_basis_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_basis(value);
    return true;
  }
  if (godot_type == "Transform2D") {
    Transform2D value;
    if (!read_quickjs_transform2d_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_transform2d(value);
    return true;
  }
  if (godot_type == "Transform3D") {
    Transform3D value;
    if (!read_quickjs_transform3d_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_transform3d(value);
    return true;
  }
  if (godot_type == "Rect2") {
    Rect2 value;
    if (!read_quickjs_rect2_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_rect2(value);
    return true;
  }
  if (godot_type == "Rect2i") {
    Rect2i value;
    if (!read_quickjs_rect2i_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_rect2i(value);
    return true;
  }
  if (godot_type == "AABB") {
    AABB value;
    if (!read_quickjs_aabb_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_aabb(value);
    return true;
  }
  if (godot_type == "Projection") {
    Projection value;
    if (!read_quickjs_projection_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_projection(value);
    return true;
  }
  if (godot_type == "PackedByteArray") {
    PackedByteArray value;
    if (!read_quickjs_packed_byte_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_byte_array(value);
    return true;
  }
  if (godot_type == "PackedInt32Array") {
    PackedInt32Array value;
    if (!read_quickjs_packed_int32_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_int32_array(value);
    return true;
  }
  if (godot_type == "PackedInt64Array") {
    PackedInt64Array value;
    if (!read_quickjs_packed_int64_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_int64_array(value);
    return true;
  }
  if (godot_type == "PackedFloat32Array") {
    PackedFloat32Array value;
    if (!read_quickjs_packed_float32_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_float32_array(value);
    return true;
  }
  if (godot_type == "PackedFloat64Array") {
    PackedFloat64Array value;
    if (!read_quickjs_packed_float64_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_float64_array(value);
    return true;
  }
  if (godot_type == "PackedStringArray") {
    PackedStringArray value;
    if (!read_quickjs_packed_string_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_string_array(value);
    return true;
  }
  if (godot_type == "PackedVector2Array") {
    PackedVector2Array value;
    if (!read_quickjs_packed_vector2_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector2_array(value);
    return true;
  }
  if (godot_type == "PackedVector3Array") {
    PackedVector3Array value;
    if (!read_quickjs_packed_vector3_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector3_array(value);
    return true;
  }
  if (godot_type == "PackedVector4Array") {
    PackedVector4Array value;
    if (!read_quickjs_packed_vector4_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector4_array(value);
    return true;
  }
  if (godot_type == "PackedColorArray") {
    PackedColorArray value;
    if (!read_quickjs_packed_color_array_object(ctx, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_color_array(value);
    return true;
  }
  return false;
}

bool is_native_codec_builtin_godot_type(const String &godot_type) {
  return godot_type == "Vector2i" ||
      godot_type == "Vector3i" ||
      godot_type == "Vector4" ||
      godot_type == "Vector4i" ||
      godot_type == "Rect2" ||
      godot_type == "Rect2i" ||
      godot_type == "AABB" ||
      godot_type == "Quaternion" ||
      godot_type == "Plane" ||
      godot_type == "Basis" ||
      godot_type == "Transform2D" ||
      godot_type == "Transform3D" ||
      godot_type == "Projection";
}

bool quickjs_object_to_dictionary_slow_path(JSContext *ctx, JSValueConst value, Dictionary &out_dictionary) {
  JSPropertyEnum *properties = nullptr;
  uint32_t property_count = 0;
  if (JS_GetOwnPropertyNames(ctx, &properties, &property_count, value, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) != 0) {
    return false;
  }

  for (uint32_t index = 0; index < property_count; index += 1) {
    JSValue key_value = JS_AtomToString(ctx, properties[index].atom);
    JSValue item_value = JS_GetProperty(ctx, value, properties[index].atom);
    Variant item_variant;
    if (quickjs_value_to_variant_slow_path(ctx, item_value, item_variant)) {
      out_dictionary[quickjs_value_to_godot_string(ctx, key_value)] = item_variant;
    }
    JS_FreeValue(ctx, key_value);
    JS_FreeValue(ctx, item_value);
    JS_FreeAtom(ctx, properties[index].atom);
  }
  js_free(ctx, properties);
  return true;
}

bool quickjs_decode_native_codec_builtin_object(
    JSContext *ctx,
    JSValueConst value,
    const String &godot_type,
    Variant &out_value) {
  if (!is_native_codec_builtin_godot_type(godot_type)) {
    return false;
  }

  Dictionary dictionary;
  if (!quickjs_object_to_dictionary_slow_path(ctx, value, dictionary)) {
    return false;
  }
  dictionary["__godotType"] = godot_type;

  NativeGodotVariantCodec codec(nullptr);
  out_value = codec.decode_variant(dictionary);
  return true;
}

bool quickjs_value_to_variant_slow_path(JSContext *ctx, JSValueConst value, Variant &out_value) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    out_value = Variant();
    return true;
  }
  if (JS_IsBool(value)) {
    out_value = Variant(bool(JS_ToBool(ctx, value)));
    return true;
  }
  if (JS_IsNumber(value)) {
    double float_value = 0.0;
    int64_t int_value = 0;
    if (JS_ToFloat64(ctx, &float_value, value) == 0 &&
        JS_ToInt64Ext(ctx, &int_value, value) == 0 &&
        double(int_value) == float_value) {
      out_value = Variant(int_value);
      return true;
    }
    out_value = Variant(float_value);
    return true;
  }
  if (JS_IsString(value)) {
    out_value = Variant(quickjs_value_to_godot_string(ctx, value));
    return true;
  }
  if (JS_IsFunction(ctx, value)) {
    out_value = Callable(memnew(QuickJsFunctionCallable(ctx, quickjs_registry_for_context(ctx), value)));
    return true;
  }
  if (JS_IsArray(value)) {
    int64_t length = 0;
    if (JS_GetLength(ctx, value, &length) != 0 || length < 0) {
      return false;
    }
    Array array;
    for (int64_t index = 0; index < length; index += 1) {
      JSValue item = JS_GetPropertyUint32(ctx, value, uint32_t(index));
      Variant converted_item;
      if (quickjs_value_to_variant_slow_path(ctx, item, converted_item)) {
        array.push_back(converted_item);
      } else {
        array.push_back(Variant());
      }
      JS_FreeValue(ctx, item);
    }
    out_value = array;
    return true;
  }
  if (!JS_IsObject(value)) {
    return false;
  }
  if (quickjs_typed_object_to_variant(ctx, value, out_value)) {
    return true;
  }

  String godot_type;
  const bool has_godot_type = read_quickjs_string_property(ctx, value, "__godotType", godot_type);
  if (has_godot_type && godot_type == "Vector3") {
    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    JSValue z_value = JS_GetPropertyStr(ctx, value, "z");
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    const bool ok = read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y) &&
        read_quickjs_number(ctx, z_value, z);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    JS_FreeValue(ctx, z_value);
    if (ok) {
      out_value = Vector3(real_t(x), real_t(y), real_t(z));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Vector2") {
    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    double x = 0.0;
    double y = 0.0;
    const bool ok = read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    if (ok) {
      out_value = Vector2(real_t(x), real_t(y));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Color") {
    JSValue r_value = JS_GetPropertyStr(ctx, value, "r");
    JSValue g_value = JS_GetPropertyStr(ctx, value, "g");
    JSValue b_value = JS_GetPropertyStr(ctx, value, "b");
    JSValue a_value = JS_GetPropertyStr(ctx, value, "a");
    double r = 0.0;
    double g = 0.0;
    double b = 0.0;
    double a = 1.0;
    const bool has_alpha = read_quickjs_number(ctx, a_value, a);
    const bool ok = read_quickjs_number(ctx, r_value, r) &&
        read_quickjs_number(ctx, g_value, g) &&
        read_quickjs_number(ctx, b_value, b);
    JS_FreeValue(ctx, r_value);
    JS_FreeValue(ctx, g_value);
    JS_FreeValue(ctx, b_value);
    JS_FreeValue(ctx, a_value);
    if (ok) {
      out_value = Color(real_t(r), real_t(g), real_t(b), real_t(has_alpha ? a : 1.0));
      return true;
    }
  }
  if (has_godot_type && quickjs_decode_native_codec_builtin_object(ctx, value, godot_type, out_value)) {
    return true;
  }
  if (has_godot_type && godot_type == "TypedObjectRef") {
    int64_t handle = 0;
    int64_t class_id = 0;
    if ((!read_quickjs_int_property(ctx, value, "typedObjectHandle", handle) &&
            !read_quickjs_int_property(ctx, value, "objectHandle", handle) &&
            !read_quickjs_int_property(ctx, value, "handle", handle)) ||
        handle <= 0) {
      return false;
    }
    read_quickjs_int_property(ctx, value, "typedClassId", class_id);
    if (class_id == 0) {
      read_quickjs_int_property(ctx, value, "classId", class_id);
    }
    JsBradgeTypedBindingRegistry *registry = quickjs_registry_for_context(ctx);
    Object *target = registry == nullptr ? nullptr : registry->resolve_object_ptr(uint64_t(handle), uint32_t(class_id));
    if (target == nullptr) {
      return false;
    }
    out_value = Variant(target);
    return true;
  }
  if (has_godot_type && godot_type == "Callable") {
    JSValue target_value = JS_GetPropertyStr(ctx, value, "target");
    JSValue method_value = JS_GetPropertyStr(ctx, value, "method");
    Variant target_variant;
    const bool ok = JS_IsString(method_value) &&
        quickjs_value_to_variant_slow_path(ctx, target_value, target_variant) &&
        target_variant.get_type() == Variant::OBJECT;
    if (ok) {
      Object *target = target_variant;
      if (target != nullptr) {
        out_value = Callable(target, StringName(quickjs_value_to_godot_string(ctx, method_value)));
        JS_FreeValue(ctx, target_value);
        JS_FreeValue(ctx, method_value);
        return true;
      }
    }
    JS_FreeValue(ctx, target_value);
    JS_FreeValue(ctx, method_value);
    return false;
  }

  Dictionary dictionary;
  if (!quickjs_object_to_dictionary_slow_path(ctx, value, dictionary)) {
    return false;
  }
  out_value = dictionary;
  return true;
}

JsBradgeTypedValue quickjs_value_to_typed_value(JSContext *ctx, JSValueConst value) {
  if (JS_IsUndefined(value) || JS_IsNull(value)) {
    return JsBradgeTypedValue();
  }
  if (JS_IsBool(value)) {
    return JsBradgeTypedValueCodec::encode_bool(bool(JS_ToBool(ctx, value)));
  }
  if (JS_IsNumber(value)) {
    double float_value = 0.0;
    int64_t int_value = 0;
    if (JS_ToFloat64(ctx, &float_value, value) == 0 &&
        JS_ToInt64Ext(ctx, &int_value, value) == 0 &&
        double(int_value) == float_value) {
      return JsBradgeTypedValueCodec::encode_int(int_value);
    }
    return JsBradgeTypedValueCodec::encode_float(float_value);
  }
  if (JS_IsString(value)) {
    const char *text = JS_ToCString(ctx, value);
    String result = text == nullptr ? String() : String(text);
    JS_FreeCString(ctx, text);
    return JsBradgeTypedValueCodec::encode_string(result);
  }
  if (JS_IsObject(value)) {
    QuickJsTypedGodotObjectOpaque *typed_object =
        static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
    if (typed_object != nullptr && typed_object->object_handle != 0) {
      return JsBradgeTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
    }
    QuickJsTypedRidOpaque *typed_rid =
        static_cast<QuickJsTypedRidOpaque *>(JS_GetOpaque(value, g_quickjs_typed_rid_class_id));
    if (typed_rid != nullptr) {
      return JsBradgeTypedValueCodec::encode_rid(typed_rid->rid);
    }

    String godot_type;
    if (read_quickjs_string_property(ctx, value, "__godotType", godot_type)) {
      JsBradgeTypedValue typed_builtin;
      if (quickjs_builtin_object_to_typed_value(ctx, value, godot_type, typed_builtin)) {
        return typed_builtin;
      }
      if (is_native_codec_builtin_godot_type(godot_type)) {
        Variant variant_value;
        if (quickjs_value_to_variant_slow_path(ctx, value, variant_value)) {
          return JsBradgeTypedValueCodec::encode_variant(variant_value);
        }
      }
    }

    JSValue x_value = JS_GetPropertyStr(ctx, value, "x");
    JSValue y_value = JS_GetPropertyStr(ctx, value, "y");
    JSValue z_value = JS_GetPropertyStr(ctx, value, "z");
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    const bool is_vector3 =
        read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y) &&
        read_quickjs_number(ctx, z_value, z);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    JS_FreeValue(ctx, z_value);
    if (is_vector3) {
      return JsBradgeTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
    }

    JSValue r_value = JS_GetPropertyStr(ctx, value, "r");
    JSValue g_value = JS_GetPropertyStr(ctx, value, "g");
    JSValue b_value = JS_GetPropertyStr(ctx, value, "b");
    JSValue a_value = JS_GetPropertyStr(ctx, value, "a");
    double r = 0.0;
    double g = 0.0;
    double b = 0.0;
    double a = 1.0;
    const bool has_alpha = read_quickjs_number(ctx, a_value, a);
    const bool is_color =
        read_quickjs_number(ctx, r_value, r) &&
        read_quickjs_number(ctx, g_value, g) &&
        read_quickjs_number(ctx, b_value, b);
    JS_FreeValue(ctx, r_value);
    JS_FreeValue(ctx, g_value);
    JS_FreeValue(ctx, b_value);
    JS_FreeValue(ctx, a_value);
    if (is_color) {
      return JsBradgeTypedValueCodec::encode_color(Color(real_t(r), real_t(g), real_t(b), real_t(has_alpha ? a : 1.0)));
    }

    x_value = JS_GetPropertyStr(ctx, value, "x");
    y_value = JS_GetPropertyStr(ctx, value, "y");
    x = 0.0;
    y = 0.0;
    const bool is_vector2 =
        read_quickjs_number(ctx, x_value, x) &&
        read_quickjs_number(ctx, y_value, y);
    JS_FreeValue(ctx, x_value);
    JS_FreeValue(ctx, y_value);
    if (is_vector2) {
      return JsBradgeTypedValueCodec::encode_vector2(Vector2(real_t(x), real_t(y)));
    }

    Variant variant_value;
    if (quickjs_value_to_variant_slow_path(ctx, value, variant_value)) {
      return JsBradgeTypedValueCodec::encode_variant(variant_value);
    }
  }

  return JsBradgeTypedValue();
}

JSValue make_quickjs_typed_godot_object(
    JSContext *ctx,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false) {
  if (ctx == nullptr || registry == nullptr || object_handle == 0) {
    return JS_NULL;
  }
  ensure_quickjs_typed_class(ctx);
  JSValue object = JS_NewObjectClass(ctx, g_quickjs_typed_godot_object_class_id);
  if (JS_IsException(object)) {
    return object;
  }

  QuickJsTypedGodotObjectOpaque *object_opaque = new QuickJsTypedGodotObjectOpaque;
  object_opaque->registry = registry;
  object_opaque->class_id = class_id;
  object_opaque->object_handle = object_handle;
  object_opaque->owns_handle = owns_handle;
  JS_SetOpaque(object, object_opaque);
  return object;
}

JSValue make_quickjs_typed_rid_object(JSContext *ctx, const RID &rid) {
  ensure_quickjs_typed_class(ctx);
  JSValue object = JS_NewObjectClass(ctx, g_quickjs_typed_rid_class_id);
  if (JS_IsException(object)) {
    return object;
  }
  QuickJsTypedRidOpaque *rid_opaque = new QuickJsTypedRidOpaque;
  rid_opaque->rid = rid;
  JS_SetOpaque(object, rid_opaque);
  JS_SetPropertyStr(ctx, object, "__godotType", JS_NewString(ctx, "RID"));
  JS_SetPropertyStr(ctx, object, "id", JS_NewInt64(ctx, rid.get_id()));
  JS_SetPropertyStr(ctx, object, "valid", JS_NewBool(ctx, rid.is_valid()));
  return object;
}

void set_quickjs_godot_type(JSContext *ctx, JSValue object, const char *type) {
  JS_SetPropertyStr(ctx, object, "__godotType", JS_NewString(ctx, type));
}

JSValue make_quickjs_vector2_object(JSContext *ctx, real_t x, real_t y) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector2");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  return object;
}

JSValue make_quickjs_vector2i_object(JSContext *ctx, int32_t x, int32_t y) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector2i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  return object;
}

JSValue make_quickjs_vector3_object(JSContext *ctx, real_t x, real_t y, real_t z) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector3");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewFloat64(ctx, z));
  return object;
}

JSValue make_quickjs_vector3i_object(JSContext *ctx, int32_t x, int32_t y, int32_t z) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector3i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewInt32(ctx, z));
  return object;
}

JSValue make_quickjs_vector4_object(JSContext *ctx, real_t x, real_t y, real_t z, real_t w) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector4");
  JS_SetPropertyStr(ctx, object, "x", JS_NewFloat64(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewFloat64(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewFloat64(ctx, z));
  JS_SetPropertyStr(ctx, object, "w", JS_NewFloat64(ctx, w));
  return object;
}

JSValue make_quickjs_vector4i_object(JSContext *ctx, int32_t x, int32_t y, int32_t z, int32_t w) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Vector4i");
  JS_SetPropertyStr(ctx, object, "x", JS_NewInt32(ctx, x));
  JS_SetPropertyStr(ctx, object, "y", JS_NewInt32(ctx, y));
  JS_SetPropertyStr(ctx, object, "z", JS_NewInt32(ctx, z));
  JS_SetPropertyStr(ctx, object, "w", JS_NewInt32(ctx, w));
  return object;
}

JSValue make_quickjs_quaternion_object(JSContext *ctx, real_t x, real_t y, real_t z, real_t w) {
  JSValue object = make_quickjs_vector4_object(ctx, x, y, z, w);
  set_quickjs_godot_type(ctx, object, "Quaternion");
  return object;
}

JSValue make_quickjs_color_object(JSContext *ctx, real_t r, real_t g, real_t b, real_t a) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Color");
  JS_SetPropertyStr(ctx, object, "r", JS_NewFloat64(ctx, r));
  JS_SetPropertyStr(ctx, object, "g", JS_NewFloat64(ctx, g));
  JS_SetPropertyStr(ctx, object, "b", JS_NewFloat64(ctx, b));
  JS_SetPropertyStr(ctx, object, "a", JS_NewFloat64(ctx, a));
  return object;
}

JSValue make_quickjs_basis_object(JSContext *ctx, const JsBradgeTypedBasis &basis) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Basis");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector3_object(ctx, basis.x.x, basis.x.y, basis.x.z));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector3_object(ctx, basis.y.x, basis.y.y, basis.y.z));
  JS_SetPropertyStr(ctx, object, "z", make_quickjs_vector3_object(ctx, basis.z.x, basis.z.y, basis.z.z));
  return object;
}

JSValue make_quickjs_plane_object(JSContext *ctx, const JsBradgeTypedPlane &plane) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Plane");
  JS_SetPropertyStr(ctx, object, "normal", make_quickjs_vector3_object(ctx, plane.normal.x, plane.normal.y, plane.normal.z));
  JS_SetPropertyStr(ctx, object, "d", JS_NewFloat64(ctx, plane.d));
  return object;
}

JSValue make_quickjs_transform2d_object(JSContext *ctx, const JsBradgeTypedTransform2D &transform) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Transform2D");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector2_object(ctx, transform.x.x, transform.x.y));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector2_object(ctx, transform.y.x, transform.y.y));
  JS_SetPropertyStr(ctx, object, "origin", make_quickjs_vector2_object(ctx, transform.origin.x, transform.origin.y));
  return object;
}

JSValue make_quickjs_transform3d_object(JSContext *ctx, const JsBradgeTypedTransform3D &transform) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Transform3D");
  JS_SetPropertyStr(ctx, object, "basis", make_quickjs_basis_object(ctx, transform.basis));
  JS_SetPropertyStr(ctx, object, "origin", make_quickjs_vector3_object(ctx, transform.origin.x, transform.origin.y, transform.origin.z));
  return object;
}

JSValue make_quickjs_rect2_object(JSContext *ctx, const JsBradgeTypedRect2 &rect) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Rect2");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector2_object(ctx, rect.position.x, rect.position.y));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector2_object(ctx, rect.size.x, rect.size.y));
  return object;
}

JSValue make_quickjs_rect2i_object(JSContext *ctx, const JsBradgeTypedRect2i &rect) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Rect2i");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector2i_object(ctx, rect.position.x, rect.position.y));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector2i_object(ctx, rect.size.x, rect.size.y));
  return object;
}

JSValue make_quickjs_aabb_object(JSContext *ctx, const JsBradgeTypedAABB &aabb) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "AABB");
  JS_SetPropertyStr(ctx, object, "position", make_quickjs_vector3_object(ctx, aabb.position.x, aabb.position.y, aabb.position.z));
  JS_SetPropertyStr(ctx, object, "size", make_quickjs_vector3_object(ctx, aabb.size.x, aabb.size.y, aabb.size.z));
  return object;
}

JSValue make_quickjs_projection_object(JSContext *ctx, const JsBradgeTypedProjection &projection) {
  JSValue object = JS_NewObject(ctx);
  set_quickjs_godot_type(ctx, object, "Projection");
  JS_SetPropertyStr(ctx, object, "x", make_quickjs_vector4_object(ctx, projection.x.x, projection.x.y, projection.x.z, projection.x.w));
  JS_SetPropertyStr(ctx, object, "y", make_quickjs_vector4_object(ctx, projection.y.x, projection.y.y, projection.y.z, projection.y.w));
  JS_SetPropertyStr(ctx, object, "z", make_quickjs_vector4_object(ctx, projection.z.x, projection.z.y, projection.z.z, projection.z.w));
  JS_SetPropertyStr(ctx, object, "w", make_quickjs_vector4_object(ctx, projection.w.x, projection.w.y, projection.w.z, projection.w.w));
  return object;
}

JSValue make_quickjs_packed_byte_array_object(JSContext *ctx, const PackedByteArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedByteArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewInt32(ctx, int32_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_int32_array_object(JSContext *ctx, const PackedInt32Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedInt32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewInt32(ctx, int32_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_int64_array_object(JSContext *ctx, const PackedInt64Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedInt64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewInt64(ctx, int64_t(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_float32_array_object(JSContext *ctx, const PackedFloat32Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedFloat32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewFloat64(ctx, double(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_float64_array_object(JSContext *ctx, const PackedFloat64Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedFloat64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewFloat64(ctx, double(array[index])));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_string_array_object(JSContext *ctx, const PackedStringArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedStringArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    CharString text = String(array[index]).utf8();
    JS_SetPropertyUint32(ctx, values, uint32_t(index), JS_NewString(ctx, text.get_data()));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector2_array_object(JSContext *ctx, const PackedVector2Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector2Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector2 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector2_object(ctx, value.x, value.y));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector3_array_object(JSContext *ctx, const PackedVector3Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector3Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector3 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector3_object(ctx, value.x, value.y, value.z));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_vector4_array_object(JSContext *ctx, const PackedVector4Array &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedVector4Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector4 value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_vector4_object(ctx, value.x, value.y, value.z, value.w));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue make_quickjs_packed_color_array_object(JSContext *ctx, const PackedColorArray &array) {
  JSValue object = JS_NewObject(ctx);
  JSValue values = JS_NewArray(ctx);
  set_quickjs_godot_type(ctx, object, "PackedColorArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Color value = array[index];
    JS_SetPropertyUint32(ctx, values, uint32_t(index), make_quickjs_color_object(ctx, value.r, value.g, value.b, value.a));
  }
  JS_SetPropertyStr(ctx, object, "values", values);
  return object;
}

JSValue variant_to_quickjs_value(JSContext *ctx, JsBradgeTypedBindingRegistry *registry, const Variant &value) {
  switch (value.get_type()) {
    case Variant::NIL:
      return JS_UNDEFINED;
    case Variant::BOOL:
      return JS_NewBool(ctx, bool(value));
    case Variant::INT:
      return JS_NewInt64(ctx, int64_t(value));
    case Variant::FLOAT:
      return JS_NewFloat64(ctx, double(value));
    case Variant::STRING: {
      CharString text = String(value).utf8();
      return JS_NewString(ctx, text.get_data());
    }
    case Variant::VECTOR2: {
      Vector2 vector = value;
      return make_quickjs_vector2_object(ctx, vector.x, vector.y);
    }
    case Variant::VECTOR2I: {
      Vector2i vector = value;
      return make_quickjs_vector2i_object(ctx, vector.x, vector.y);
    }
    case Variant::VECTOR3: {
      Vector3 vector = value;
      return make_quickjs_vector3_object(ctx, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR3I: {
      Vector3i vector = value;
      return make_quickjs_vector3i_object(ctx, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR4: {
      Vector4 vector = value;
      return make_quickjs_vector4_object(ctx, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::VECTOR4I: {
      Vector4i vector = value;
      return make_quickjs_vector4i_object(ctx, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::QUATERNION: {
      Quaternion quaternion = value;
      return make_quickjs_quaternion_object(ctx, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    case Variant::PLANE: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_plane(Plane(value));
      return make_quickjs_plane_object(ctx, typed.plane);
    }
    case Variant::BASIS: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_basis(Basis(value));
      return make_quickjs_basis_object(ctx, typed.basis);
    }
    case Variant::TRANSFORM2D: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_transform2d(Transform2D(value));
      return make_quickjs_transform2d_object(ctx, typed.transform2d);
    }
    case Variant::TRANSFORM3D: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_transform3d(Transform3D(value));
      return make_quickjs_transform3d_object(ctx, typed.transform3d);
    }
    case Variant::RECT2: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_rect2(Rect2(value));
      return make_quickjs_rect2_object(ctx, typed.rect2);
    }
    case Variant::RECT2I: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_rect2i(Rect2i(value));
      return make_quickjs_rect2i_object(ctx, typed.rect2i);
    }
    case Variant::AABB: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_aabb(AABB(value));
      return make_quickjs_aabb_object(ctx, typed.aabb);
    }
    case Variant::COLOR: {
      Color color = value;
      return make_quickjs_color_object(ctx, color.r, color.g, color.b, color.a);
    }
    case Variant::PROJECTION: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_projection(Projection(value));
      return make_quickjs_projection_object(ctx, typed.projection);
    }
    case Variant::RID: {
      return make_quickjs_typed_rid_object(ctx, RID(value));
    }
    case Variant::PACKED_BYTE_ARRAY:
      return make_quickjs_packed_byte_array_object(ctx, PackedByteArray(value));
    case Variant::PACKED_INT32_ARRAY:
      return make_quickjs_packed_int32_array_object(ctx, PackedInt32Array(value));
    case Variant::PACKED_INT64_ARRAY:
      return make_quickjs_packed_int64_array_object(ctx, PackedInt64Array(value));
    case Variant::PACKED_FLOAT32_ARRAY:
      return make_quickjs_packed_float32_array_object(ctx, PackedFloat32Array(value));
    case Variant::PACKED_FLOAT64_ARRAY:
      return make_quickjs_packed_float64_array_object(ctx, PackedFloat64Array(value));
    case Variant::PACKED_STRING_ARRAY:
      return make_quickjs_packed_string_array_object(ctx, PackedStringArray(value));
    case Variant::PACKED_VECTOR2_ARRAY:
      return make_quickjs_packed_vector2_array_object(ctx, PackedVector2Array(value));
    case Variant::PACKED_VECTOR3_ARRAY:
      return make_quickjs_packed_vector3_array_object(ctx, PackedVector3Array(value));
    case Variant::PACKED_VECTOR4_ARRAY:
      return make_quickjs_packed_vector4_array_object(ctx, PackedVector4Array(value));
    case Variant::PACKED_COLOR_ARRAY:
      return make_quickjs_packed_color_array_object(ctx, PackedColorArray(value));
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return JS_NULL;
      }
      const uint32_t class_id = jsbradge_typed_class_id_for_object(object);
      const uint64_t object_handle = registry->bind_object(object, class_id, false);
      return make_quickjs_typed_godot_object(ctx, registry, class_id, object_handle, true);
    }
    default:
      return JS_NULL;
  }
}

JSValue typed_return_to_quickjs_value(
    JSContext *ctx,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value) {
  const JsBradgeTypedValue &typed = value.typed;
  switch (value.kind) {
    case JsBradgeTypedReturnKind::NIL:
      return JS_UNDEFINED;
    case JsBradgeTypedReturnKind::BOOL:
      return JS_NewBool(ctx, typed.bool_value);
    case JsBradgeTypedReturnKind::INT:
      return JS_NewInt64(ctx, typed.int_value);
    case JsBradgeTypedReturnKind::FLOAT:
      return JS_NewFloat64(ctx, typed.float_value);
    case JsBradgeTypedReturnKind::STRING: {
      CharString text = typed.string_value.utf8();
      return JS_NewString(ctx, text.get_data());
    }
    case JsBradgeTypedReturnKind::VECTOR2: {
      return make_quickjs_vector2_object(ctx, typed.vector2.x, typed.vector2.y);
    }
    case JsBradgeTypedReturnKind::VECTOR2I: {
      return make_quickjs_vector2i_object(ctx, typed.vector2i.x, typed.vector2i.y);
    }
    case JsBradgeTypedReturnKind::VECTOR3: {
      return make_quickjs_vector3_object(ctx, typed.vector3.x, typed.vector3.y, typed.vector3.z);
    }
    case JsBradgeTypedReturnKind::VECTOR3I: {
      return make_quickjs_vector3i_object(ctx, typed.vector3i.x, typed.vector3i.y, typed.vector3i.z);
    }
    case JsBradgeTypedReturnKind::VECTOR4: {
      return make_quickjs_vector4_object(ctx, typed.vector4.x, typed.vector4.y, typed.vector4.z, typed.vector4.w);
    }
    case JsBradgeTypedReturnKind::VECTOR4I: {
      return make_quickjs_vector4i_object(ctx, typed.vector4i.x, typed.vector4i.y, typed.vector4i.z, typed.vector4i.w);
    }
    case JsBradgeTypedReturnKind::QUATERNION: {
      return make_quickjs_quaternion_object(ctx, typed.quaternion.x, typed.quaternion.y, typed.quaternion.z, typed.quaternion.w);
    }
    case JsBradgeTypedReturnKind::PLANE: {
      return make_quickjs_plane_object(ctx, typed.plane);
    }
    case JsBradgeTypedReturnKind::BASIS: {
      return make_quickjs_basis_object(ctx, typed.basis);
    }
    case JsBradgeTypedReturnKind::TRANSFORM2D: {
      return make_quickjs_transform2d_object(ctx, typed.transform2d);
    }
    case JsBradgeTypedReturnKind::TRANSFORM3D: {
      return make_quickjs_transform3d_object(ctx, typed.transform3d);
    }
    case JsBradgeTypedReturnKind::RECT2: {
      return make_quickjs_rect2_object(ctx, typed.rect2);
    }
    case JsBradgeTypedReturnKind::RECT2I: {
      return make_quickjs_rect2i_object(ctx, typed.rect2i);
    }
    case JsBradgeTypedReturnKind::AABB: {
      return make_quickjs_aabb_object(ctx, typed.aabb);
    }
    case JsBradgeTypedReturnKind::COLOR: {
      return make_quickjs_color_object(ctx, typed.color.r, typed.color.g, typed.color.b, typed.color.a);
    }
    case JsBradgeTypedReturnKind::PROJECTION: {
      return make_quickjs_projection_object(ctx, typed.projection);
    }
    case JsBradgeTypedReturnKind::RID:
      return make_quickjs_typed_rid_object(ctx, typed.rid_value);
    case JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY:
      return make_quickjs_packed_byte_array_object(ctx, typed.packed_byte_array_value);
    case JsBradgeTypedReturnKind::PACKED_INT32_ARRAY:
      return make_quickjs_packed_int32_array_object(ctx, typed.packed_int32_array_value);
    case JsBradgeTypedReturnKind::PACKED_INT64_ARRAY:
      return make_quickjs_packed_int64_array_object(ctx, typed.packed_int64_array_value);
    case JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY:
      return make_quickjs_packed_float32_array_object(ctx, typed.packed_float32_array_value);
    case JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY:
      return make_quickjs_packed_float64_array_object(ctx, typed.packed_float64_array_value);
    case JsBradgeTypedReturnKind::PACKED_STRING_ARRAY:
      return make_quickjs_packed_string_array_object(ctx, typed.packed_string_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY:
      return make_quickjs_packed_vector2_array_object(ctx, typed.packed_vector2_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY:
      return make_quickjs_packed_vector3_array_object(ctx, typed.packed_vector3_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY:
      return make_quickjs_packed_vector4_array_object(ctx, typed.packed_vector4_array_value);
    case JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY:
      return make_quickjs_packed_color_array_object(ctx, typed.packed_color_array_value);
    case JsBradgeTypedReturnKind::OBJECT_HANDLE:
      return make_quickjs_typed_godot_object(ctx, registry, typed.object_class_id, typed.object_handle, true);
    case JsBradgeTypedReturnKind::VARIANT_SLOW_PATH:
      return variant_to_quickjs_value(ctx, registry, value.variant_slow_path);
    default:
      return JS_NULL;
  }
}

JSValue quickjs_construct_typed_godot_object_for_class(
    JSContext *ctx,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id) {
  if (registry == nullptr || class_id == 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
  }

  JsBradgeTypedCallResult result = registry->call_constructor(class_id);
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, registry, result.value);
}

JSValue quickjs_typed_construct_godot_object(
    JSContext *ctx,
    JSValueConst new_target,
    int argc,
    JSValueConst *argv,
    int magic) {
  (void)new_target;
  (void)argc;
  (void)argv;
  return quickjs_construct_typed_godot_object_for_class(ctx, quickjs_registry_for_context(ctx), uint32_t(magic));
}

JSValue quickjs_construct_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor namespace is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor class id is missing.");
  }

  uint32_t class_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor class id must be numeric.");
  }
  return quickjs_construct_typed_godot_object_for_class(ctx, namespace_opaque->registry, class_id);
}

JSValue quickjs_free_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot free namespace is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot free requires an object handle.");
  }

  int64_t object_handle = 0;
  if (JS_ToInt64Ext(ctx, &object_handle, argv[0]) != 0 || object_handle <= 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot free received an invalid object handle.");
  }
  namespace_opaque->registry->release_object(uint64_t(object_handle));
  return JS_UNDEFINED;
}

JSValue quickjs_call_singleton_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton call requires class and method ids.");
  }

  uint32_t class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton class and method ids must be numeric.");
  }

  JsBradgeTypedCallFrame typed_args;
  if (argc >= 3 && !quickjs_array_to_typed_call_frame(ctx, argv[2], typed_args)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array.");
  }

  JsBradgeTypedCallResult result = namespace_opaque->registry->call_typed_method(
      class_id,
      method_id,
      0,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

JSValue quickjs_call_builtin_typed_method(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *namespace_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin namespace is missing.");
  }
  if (argc < 3) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin call requires builtin class id, method id and base value.");
  }

  uint32_t builtin_class_id = 0;
  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &builtin_class_id, argv[0]) != 0 || JS_ToUint32(ctx, &method_id, argv[1]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin class and method ids must be numeric.");
  }

  JsBradgeTypedCallFrame typed_args;
  if (argc >= 4 && !quickjs_array_to_typed_call_frame(ctx, argv[3], typed_args)) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed builtin arguments must be an array.");
  }

  const JsBradgeTypedValue base = quickjs_value_to_typed_value(ctx, argv[2]);
  JsBradgeTypedCallResult result = namespace_opaque->registry->call_builtin_method(
      builtin_class_id,
      method_id,
      base,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }
  return typed_return_to_quickjs_value(ctx, namespace_opaque->registry, result.value);
}

void quickjs_typed_godot_object_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(value, g_quickjs_typed_godot_object_class_id));
  if (opaque != nullptr && opaque->owns_handle && opaque->registry != nullptr && opaque->object_handle != 0) {
    opaque->registry->release_object(opaque->object_handle);
    opaque->object_handle = 0;
    opaque->owns_handle = false;
  }
  delete opaque;
}

void quickjs_typed_rid_finalizer(JSRuntime *runtime, JSValueConst value) {
  (void)runtime;
  QuickJsTypedRidOpaque *opaque =
      static_cast<QuickJsTypedRidOpaque *>(JS_GetOpaque(value, g_quickjs_typed_rid_class_id));
  delete opaque;
}

JSValue quickjs_typed_method_call(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot method id is missing.");
  }

  uint32_t method_id = 0;
  if (JS_ToUint32(ctx, &method_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot method id must be numeric.");
  }

  JsBradgeTypedCallFrame typed_args;
  for (int index = 1; index < argc; index += 1) {
    if (!typed_args.push(quickjs_value_to_typed_value(ctx, argv[index]))) {
      return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    }
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_method(
      opaque->class_id,
      method_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_property_get(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 1) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id is missing.");
  }

  uint32_t property_id = 0;
  if (JS_ToUint32(ctx, &property_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_property_get(
      opaque->class_id,
      property_id,
      opaque->object_handle);
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_property_set(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id and value are required.");
  }

  uint32_t property_id = 0;
  if (JS_ToUint32(ctx, &property_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
  }

  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(quickjs_value_to_typed_value(ctx, argv[1]))) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_property_set(
      opaque->class_id,
      property_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_typed_signal_connect(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (opaque == nullptr || opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot callback registry is missing.");
  }
  if (opaque->object_handle == 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
  }

  uint32_t signal_id = 0;
  if (JS_ToUint32(ctx, &signal_id, argv[0]) != 0) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id must be numeric.");
  }

  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(quickjs_value_to_typed_value(ctx, argv[1]))) {
    return throw_typed_error(ctx, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_signal_connect(
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    return throw_typed_call_error(ctx, result);
  }

  return typed_return_to_quickjs_value(ctx, opaque->registry, result.value);
}

JSValue quickjs_wrap_typed_godot_object(JSContext *ctx, JSValueConst this_value, int argc, JSValueConst *argv) {
  QuickJsTypedGodotObjectOpaque *registry_opaque =
      static_cast<QuickJsTypedGodotObjectOpaque *>(JS_GetOpaque(this_value, g_quickjs_typed_godot_object_class_id));
  if (registry_opaque == nullptr || registry_opaque->registry == nullptr) {
    return throw_typed_error(ctx, "JSB_METHOD_NOT_BOUND", "Typed Godot registry namespace is missing.");
  }
  if (argc < 2) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object wrapper requires class and handle ids.");
  }

  uint32_t class_id = 0;
  int64_t object_handle = 0;
  if (JS_ToUint32(ctx, &class_id, argv[0]) != 0 || JS_ToInt64Ext(ctx, &object_handle, argv[1]) != 0 || object_handle <= 0) {
    return throw_typed_error(ctx, "JSB_OBJECT_DISPOSED", "Typed Godot object wrapper received an invalid handle.");
  }

  return make_quickjs_typed_godot_object(ctx, registry_opaque->registry, class_id, uint64_t(object_handle));
}

bool quickjs_runtime_has_typed_class(JSRuntime *runtime) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (JSRuntime *registered : g_quickjs_registered_runtimes) {
    if (registered == runtime) {
      return true;
    }
  }
  return false;
}

void mark_quickjs_runtime_has_typed_class(JSRuntime *runtime) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  for (JSRuntime *registered : g_quickjs_registered_runtimes) {
    if (registered == runtime) {
      return;
    }
  }
  g_quickjs_registered_runtimes.push_back(runtime);
}

void ensure_quickjs_typed_class(JSContext *ctx) {
  JSRuntime *runtime = JS_GetRuntime(ctx);
  if (g_quickjs_typed_godot_object_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_typed_godot_object_class_id);
  }
  if (g_quickjs_typed_rid_class_id == 0) {
    JS_NewClassID(runtime, &g_quickjs_typed_rid_class_id);
  }
  if (quickjs_runtime_has_typed_class(runtime)) {
    return;
  }

  JSClassDef class_definition = {};
  class_definition.class_name = "JsBradgeTypedGodotObject";
  class_definition.finalizer = quickjs_typed_godot_object_finalizer;
  JS_NewClass(runtime, g_quickjs_typed_godot_object_class_id, &class_definition);

  JSValue prototype = JS_NewObject(ctx);
  JS_SetPropertyStr(
      ctx,
      prototype,
      "call",
      JS_NewCFunction(ctx, quickjs_typed_method_call, "call", 1));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "getProperty",
      JS_NewCFunction(ctx, quickjs_typed_property_get, "getProperty", 1));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "setProperty",
      JS_NewCFunction(ctx, quickjs_typed_property_set, "setProperty", 2));
  JS_SetPropertyStr(
      ctx,
      prototype,
      "connectSignal",
      JS_NewCFunction(ctx, quickjs_typed_signal_connect, "connectSignal", 2));
  JS_SetClassProto(ctx, g_quickjs_typed_godot_object_class_id, prototype);

  JSClassDef rid_class_definition = {};
  rid_class_definition.class_name = "JsBradgeTypedRid";
  rid_class_definition.finalizer = quickjs_typed_rid_finalizer;
  JS_NewClass(runtime, g_quickjs_typed_rid_class_id, &rid_class_definition);
  JSValue rid_prototype = JS_NewObject(ctx);
  JS_SetClassProto(ctx, g_quickjs_typed_rid_class_id, rid_prototype);
  mark_quickjs_runtime_has_typed_class(runtime);
}

struct QuickJsGeneratedClassRegistrationContext {
  JSContext *ctx = nullptr;
  JSValue namespace_object;
};

void register_quickjs_generated_class_constructor(
    const JsBradgeGeneratedTypedClassInfo &info,
    void *user_data) {
  QuickJsGeneratedClassRegistrationContext *context =
      static_cast<QuickJsGeneratedClassRegistrationContext *>(user_data);
  if (context == nullptr || context->ctx == nullptr || !info.constructible) {
    return;
  }

  JSValue constructor = JS_NewCFunction2(
      context->ctx,
      reinterpret_cast<JSCFunction *>(quickjs_typed_construct_godot_object),
      info.name,
      0,
      JS_CFUNC_constructor_magic,
      int(info.class_id));
  JS_SetPropertyStr(context->ctx, context->namespace_object, info.name, constructor);
}

} // namespace

void register_typed_godot_bindings(JSContext *ctx, JsBradgeTypedBindingRegistry *registry) {
  ensure_generated_bindings_registered(registry);
  if (ctx == nullptr || registry == nullptr) {
    return;
  }

  ensure_quickjs_typed_class(ctx);
  remember_quickjs_context_registry(ctx, registry);

  JSValue global = JS_GetGlobalObject(ctx);
  JSValue typed_namespace = JS_NewObjectClass(ctx, g_quickjs_typed_godot_object_class_id);
  QuickJsTypedGodotObjectOpaque *namespace_opaque = new QuickJsTypedGodotObjectOpaque;
  namespace_opaque->registry = registry;
  JS_SetOpaque(typed_namespace, namespace_opaque);
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "wrap",
      JS_NewCFunction(ctx, quickjs_wrap_typed_godot_object, "wrap", 2));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "constructObject",
      JS_NewCFunction(ctx, quickjs_construct_typed_godot_object, "constructObject", 2));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "freeObject",
      JS_NewCFunction(ctx, quickjs_free_typed_godot_object, "freeObject", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "queueFreeObject",
      JS_NewCFunction(ctx, quickjs_free_typed_godot_object, "queueFreeObject", 1));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callSingletonTypedMethod",
      JS_NewCFunction(ctx, quickjs_call_singleton_typed_method, "callSingletonTypedMethod", 3));
  JS_SetPropertyStr(
      ctx,
      typed_namespace,
      "callBuiltinMethod",
      JS_NewCFunction(ctx, quickjs_call_builtin_typed_method, "callBuiltinMethod", 4));
  QuickJsGeneratedClassRegistrationContext class_registration;
  class_registration.ctx = ctx;
  class_registration.namespace_object = typed_namespace;
  visit_generated_godot_typed_classes(register_quickjs_generated_class_constructor, &class_registration);
  JS_SetPropertyStr(ctx, global, "__jsbradgeTypedGodot", typed_namespace);
  JS_FreeValue(ctx, global);
}

void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, JsBradgeTypedBindingRegistry *registry) {
  std::lock_guard<std::mutex> lock(g_quickjs_bootstrap_mutex);
  if (runtime != nullptr) {
    g_quickjs_registered_runtimes.erase(
        std::remove(g_quickjs_registered_runtimes.begin(), g_quickjs_registered_runtimes.end(), runtime),
        g_quickjs_registered_runtimes.end());
  }
  if (registry != nullptr) {
    forget_quickjs_registry(registry);
    g_quickjs_bootstrapped_registries.erase(
        std::remove(g_quickjs_bootstrapped_registries.begin(), g_quickjs_bootstrapped_registries.end(), registry),
        g_quickjs_bootstrapped_registries.end());
  }
}

} // namespace godot
