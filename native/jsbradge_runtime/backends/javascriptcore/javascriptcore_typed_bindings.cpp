#include "javascriptcore_typed_bindings.h"

#include "../../core/jsbradge_typed_call_frame.h"
#include "../../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector3.hpp>

#include <algorithm>
#include <mutex>
#include <vector>

namespace godot {

namespace {

std::mutex g_jsc_bootstrap_mutex;
std::vector<JsBradgeTypedBindingRegistry *> g_jsc_bootstrapped_registries;

void ensure_generated_bindings_registered(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_jsc_bootstrap_mutex);
  for (JsBradgeTypedBindingRegistry *bootstrapped : g_jsc_bootstrapped_registries) {
    if (bootstrapped == registry) {
      return;
    }
  }

  register_generated_godot_typed_bindings(*registry);
  g_jsc_bootstrapped_registries.push_back(registry);
}

#if defined(__APPLE__)

JSClassRef g_jsc_typed_godot_object_class = nullptr;

JSClassRef get_jsc_typed_godot_class();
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
JSValueRef make_jsc_typed_godot_object(
    JSContextRef ctx,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false);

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

JsBradgeTypedValue jsc_value_to_typed_value(JSContextRef context, JSValueRef value) {
  if (value == nullptr || JSValueIsUndefined(context, value) || JSValueIsNull(context, value)) {
    return JsBradgeTypedValue();
  }
  if (JSValueIsBoolean(context, value)) {
    return JsBradgeTypedValueCodec::encode_bool(JSValueToBoolean(context, value));
  }
  if (JSValueIsNumber(context, value)) {
    const double number = JSValueToNumber(context, value, nullptr);
    const int64_t integer = int64_t(number);
    if (double(integer) == number) {
      return JsBradgeTypedValueCodec::encode_int(integer);
    }
    return JsBradgeTypedValueCodec::encode_float(number);
  }
  if (JSValueIsString(context, value)) {
    return JsBradgeTypedValueCodec::encode_string(js_value_to_string(context, value));
  }
  if (JSValueIsObject(context, value)) {
    JSObjectRef object = JSValueToObject(context, value, nullptr);
    JavaScriptCoreTypedGodotObjectPrivate *typed_object =
        object == nullptr ? nullptr : static_cast<JavaScriptCoreTypedGodotObjectPrivate *>(JSObjectGetPrivate(object));
    if (typed_object != nullptr && typed_object->object_handle != 0) {
      return JsBradgeTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
    }

    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    if (object != nullptr &&
        read_jsc_number(context, object, "x", x) &&
        read_jsc_number(context, object, "y", y) &&
        read_jsc_number(context, object, "z", z)) {
      return JsBradgeTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
    }
  }

  return JsBradgeTypedValue();
}

uint32_t typed_class_id_for_object(Object *object) {
  if (Object::cast_to<RigidBody3D>(object) != nullptr) {
    return JSB_CLASS_RIGIDBODY3D;
  }
  if (Object::cast_to<Node3D>(object) != nullptr) {
    return JSB_CLASS_NODE3D;
  }
  if (Object::cast_to<Node>(object) != nullptr) {
    return JSB_CLASS_NODE;
  }
  return JSB_CLASS_OBJECT;
}

JSValueRef variant_to_jsc_value(JSContextRef context, JsBradgeTypedBindingRegistry *registry, const Variant &value) {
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
    case Variant::VECTOR3: {
      Vector3 vector = value;
      JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
      JSStringRef x_name = JSStringCreateWithUTF8CString("x");
      JSStringRef y_name = JSStringCreateWithUTF8CString("y");
      JSStringRef z_name = JSStringCreateWithUTF8CString("z");
      JSObjectSetProperty(context, object, x_name, JSValueMakeNumber(context, vector.x), kJSPropertyAttributeNone, nullptr);
      JSObjectSetProperty(context, object, y_name, JSValueMakeNumber(context, vector.y), kJSPropertyAttributeNone, nullptr);
      JSObjectSetProperty(context, object, z_name, JSValueMakeNumber(context, vector.z), kJSPropertyAttributeNone, nullptr);
      JSStringRelease(x_name);
      JSStringRelease(y_name);
      JSStringRelease(z_name);
      return object;
    }
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return JSValueMakeNull(context);
      }
      const uint32_t class_id = typed_class_id_for_object(object);
      const uint64_t object_handle = registry->bind_object(object, class_id, false);
      return make_jsc_typed_godot_object(context, registry, class_id, object_handle, true);
    }
    default:
      return JSValueMakeNull(context);
  }
}

JSValueRef typed_return_to_jsc_value(
    JSContextRef context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value) {
  const JsBradgeTypedValue &typed = value.typed;
  switch (value.kind) {
    case JsBradgeTypedReturnKind::NIL:
      return JSValueMakeUndefined(context);
    case JsBradgeTypedReturnKind::BOOL:
      return JSValueMakeBoolean(context, typed.bool_value);
    case JsBradgeTypedReturnKind::INT:
      return JSValueMakeNumber(context, double(typed.int_value));
    case JsBradgeTypedReturnKind::FLOAT:
      return JSValueMakeNumber(context, typed.float_value);
    case JsBradgeTypedReturnKind::STRING: {
      JSStringRef text = make_js_string(typed.string_value);
      JSValueRef result = JSValueMakeString(context, text);
      JSStringRelease(text);
      return result;
    }
    case JsBradgeTypedReturnKind::VECTOR3: {
      JSObjectRef object = JSObjectMake(context, nullptr, nullptr);
      JSStringRef x_name = JSStringCreateWithUTF8CString("x");
      JSStringRef y_name = JSStringCreateWithUTF8CString("y");
      JSStringRef z_name = JSStringCreateWithUTF8CString("z");
      JSObjectSetProperty(context, object, x_name, JSValueMakeNumber(context, typed.vector3.x), kJSPropertyAttributeNone, nullptr);
      JSObjectSetProperty(context, object, y_name, JSValueMakeNumber(context, typed.vector3.y), kJSPropertyAttributeNone, nullptr);
      JSObjectSetProperty(context, object, z_name, JSValueMakeNumber(context, typed.vector3.z), kJSPropertyAttributeNone, nullptr);
      JSStringRelease(x_name);
      JSStringRelease(y_name);
      JSStringRelease(z_name);
      return object;
    }
    case JsBradgeTypedReturnKind::OBJECT_HANDLE:
      return make_jsc_typed_godot_object(context, registry, typed.object_class_id, typed.object_handle, true);
    case JsBradgeTypedReturnKind::VARIANT_SLOW_PATH:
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

JSClassRef get_jsc_typed_godot_class() {
  if (g_jsc_typed_godot_object_class != nullptr) {
    return g_jsc_typed_godot_object_class;
  }

  JSClassDefinition class_definition = kJSClassDefinitionEmpty;
  class_definition.className = "JsBradgeTypedGodotObject";
  class_definition.finalize = jsc_typed_godot_object_finalize;
  g_jsc_typed_godot_object_class = JSClassCreate(&class_definition);
  return g_jsc_typed_godot_object_class;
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
  JsBradgeTypedCallFrame typed_args;
  for (size_t index = 1; index < argument_count; index += 1) {
    if (!typed_args.push(jsc_value_to_typed_value(context, arguments[index]))) {
      throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
      return JSValueMakeUndefined(context);
    }
  }

  JsBradgeTypedCallResult result = private_data->registry->call_typed_method(
      private_data->class_id,
      method_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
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
  JsBradgeTypedCallResult result = private_data->registry->call_typed_property_get(
      private_data->class_id,
      property_id,
      private_data->object_handle);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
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
  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(jsc_value_to_typed_value(context, arguments[1]))) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return JSValueMakeUndefined(context);
  }

  JsBradgeTypedCallResult result = private_data->registry->call_typed_property_set(
      private_data->class_id,
      property_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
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
  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(jsc_value_to_typed_value(context, arguments[1]))) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return JSValueMakeUndefined(context);
  }

  JsBradgeTypedCallResult result = private_data->registry->call_typed_signal_connect(
      private_data->class_id,
      signal_id,
      private_data->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(context, exception, code, result.message.is_empty() ? code : result.message);
    return JSValueMakeUndefined(context);
  }

  return typed_return_to_jsc_value(context, private_data->registry, result.value);
}

JSValueRef make_jsc_typed_godot_object(
    JSContextRef ctx,
    JsBradgeTypedBindingRegistry *registry,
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

  JSStringRef call_name = JSStringCreateWithUTF8CString("call");
  JSObjectRef call_function = JSObjectMakeFunctionWithCallback(ctx, call_name, jsc_typed_method_call);
  JSObjectSetProperty(ctx, object, call_name, call_function, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(call_name);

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

bool jsc_array_to_typed_call_frame(JSContextRef context, JSValueRef value, JsBradgeTypedCallFrame &out_frame) {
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
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    JSValueRef *exception) {
  if (registry == nullptr || class_id == 0) {
    throw_typed_error(context, exception, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
    return JSValueMakeUndefined(context);
  }

  JsBradgeTypedCallResult result = registry->call_constructor(class_id);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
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

  JsBradgeTypedCallFrame typed_args;
  if (argument_count >= 3 && !jsc_array_to_typed_call_frame(context, arguments[2], typed_args)) {
    throw_typed_error(context, exception, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array.");
    return JSValueMakeUndefined(context);
  }

  JsBradgeTypedCallResult result = namespace_private->registry->call_typed_method(
      uint32_t(JSValueToNumber(context, arguments[0], nullptr)),
      uint32_t(JSValueToNumber(context, arguments[1], nullptr)),
      0,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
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
  JsBradgeTypedBindingRegistry *registry = nullptr;
};

void register_jsc_generated_class_constructor(
    const JsBradgeGeneratedTypedClassInfo &info,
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

void register_typed_godot_bindings(JSContextRef ctx, JsBradgeTypedBindingRegistry *registry) {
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

  JavaScriptCoreGeneratedClassRegistrationContext class_registration;
  class_registration.context = ctx;
  class_registration.namespace_object = typed_namespace;
  class_registration.registry = registry;
  visit_generated_godot_typed_classes(register_jsc_generated_class_constructor, &class_registration);

  JSStringRef namespace_name = JSStringCreateWithUTF8CString("__jsbradgeTypedGodot");
  JSObjectSetProperty(ctx, global, namespace_name, typed_namespace, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(namespace_name);
#else
  (void)ctx;
#endif
}

void dispose_javascriptcore_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_jsc_bootstrap_mutex);
  g_jsc_bootstrapped_registries.erase(
      std::remove(g_jsc_bootstrapped_registries.begin(), g_jsc_bootstrapped_registries.end(), registry),
      g_jsc_bootstrapped_registries.end());
}

} // namespace godot
