#include "v8_typed_bindings.h"

#include "../../core/jsbradge_typed_call_frame.h"
#include "../../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector3.hpp>

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#endif

#include <algorithm>
#include <memory>
#include <mutex>
#include <vector>

namespace godot {

namespace {

std::mutex g_v8_bootstrap_mutex;
std::vector<JsBradgeTypedBindingRegistry *> g_v8_bootstrapped_registries;

void ensure_generated_bindings_registered(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_v8_bootstrap_mutex);
  for (JsBradgeTypedBindingRegistry *bootstrapped : g_v8_bootstrapped_registries) {
    if (bootstrapped == registry) {
      return;
    }
  }

  register_generated_godot_typed_bindings(*registry);
  g_v8_bootstrapped_registries.push_back(registry);
}

#if defined(JSBRADGE_WITH_V8)

struct V8OwnedTypedGodotObject {
  V8TypedGodotObjectOpaque opaque;
  v8::Global<v8::Object> js_object;
};

struct V8TypedConstructorData {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
};

std::vector<std::unique_ptr<V8OwnedTypedGodotObject>> g_v8_owned_opaques;
std::vector<std::unique_ptr<V8TypedConstructorData>> g_v8_constructor_data;
std::mutex g_v8_owned_opaques_mutex;

void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_get(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_set(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object_from_namespace(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_free_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_singleton_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data);
void watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object);
V8TypedGodotObjectOpaque *own_v8_typed_opaque(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false);
V8TypedConstructorData *own_v8_constructor_data(JsBradgeTypedBindingRegistry *registry, uint32_t class_id);
v8::Local<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate);

v8::Local<v8::String> make_v8_string(v8::Isolate *isolate, const String &value) {
  CharString utf8 = value.utf8();
  return v8::String::NewFromUtf8(isolate, utf8.get_data(), v8::NewStringType::kNormal).ToLocalChecked();
}

String v8_value_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String() : String(*text);
}

bool read_v8_number(v8::Local<v8::Context> context, v8::Local<v8::Value> value, double &out_value) {
  if (!value->IsNumber()) {
    return false;
  }
  v8::Maybe<double> number = value->NumberValue(context);
  if (number.IsNothing()) {
    return false;
  }
  out_value = number.FromJust();
  return true;
}

JsBradgeTypedValue v8_value_to_typed_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value) {
  if (value->IsUndefined() || value->IsNull()) {
    return JsBradgeTypedValue();
  }
  if (value->IsBoolean()) {
    return JsBradgeTypedValueCodec::encode_bool(value->BooleanValue(isolate));
  }
  if (value->IsInt32()) {
    return JsBradgeTypedValueCodec::encode_int(int64_t(value->Int32Value(context).FromMaybe(0)));
  }
  if (value->IsNumber()) {
    const double number = value->NumberValue(context).FromMaybe(0.0);
    const int64_t integer = int64_t(number);
    if (double(integer) == number) {
      return JsBradgeTypedValueCodec::encode_int(integer);
    }
    return JsBradgeTypedValueCodec::encode_float(number);
  }
  if (value->IsString()) {
    return JsBradgeTypedValueCodec::encode_string(v8_value_to_godot(isolate, value));
  }
  if (value->IsObject()) {
    v8::Local<v8::Object> object = value.As<v8::Object>();
    if (object->InternalFieldCount() >= 2 &&
        object->GetAlignedPointerFromInternalField(1) == registry) {
      V8TypedGodotObjectOpaque *typed_object =
          static_cast<V8TypedGodotObjectOpaque *>(object->GetAlignedPointerFromInternalField(0));
      if (typed_object != nullptr && typed_object->object_handle != 0) {
        return JsBradgeTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
      }
    }

    v8::Local<v8::Value> x_value;
    v8::Local<v8::Value> y_value;
    v8::Local<v8::Value> z_value;
    if (object->Get(context, make_v8_string(isolate, "x")).ToLocal(&x_value) &&
        object->Get(context, make_v8_string(isolate, "y")).ToLocal(&y_value) &&
        object->Get(context, make_v8_string(isolate, "z")).ToLocal(&z_value)) {
      double x = 0.0;
      double y = 0.0;
      double z = 0.0;
      if (read_v8_number(context, x_value, x) && read_v8_number(context, y_value, y) && read_v8_number(context, z_value, z)) {
        return JsBradgeTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
      }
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

v8::Local<v8::Value> make_v8_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false) {
  if (registry == nullptr || object_handle == 0) {
    return v8::Null(isolate);
  }

  v8::Local<v8::Object> typed_object;
  if (!make_v8_typed_object_template(isolate)->NewInstance(context).ToLocal(&typed_object)) {
    return v8::Null(isolate);
  }
  V8TypedGodotObjectOpaque *opaque = own_v8_typed_opaque(registry, class_id, object_handle, owns_handle);
  typed_object->SetAlignedPointerInInternalField(0, opaque);
  typed_object->SetAlignedPointerInInternalField(1, registry);
  watch_v8_typed_object(isolate, opaque, typed_object);
  return typed_object;
}

v8::Local<v8::Value> variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value) {
  switch (value.get_type()) {
    case Variant::NIL:
      return v8::Undefined(isolate);
    case Variant::BOOL:
      return v8::Boolean::New(isolate, bool(value));
    case Variant::INT:
      return v8::Number::New(isolate, double(int64_t(value)));
    case Variant::FLOAT:
      return v8::Number::New(isolate, double(value));
    case Variant::STRING:
      return make_v8_string(isolate, String(value));
    case Variant::VECTOR3: {
      Vector3 vector = value;
      v8::Local<v8::Object> object = v8::Object::New(isolate);
      object->Set(context, make_v8_string(isolate, "x"), v8::Number::New(isolate, vector.x)).Check();
      object->Set(context, make_v8_string(isolate, "y"), v8::Number::New(isolate, vector.y)).Check();
      object->Set(context, make_v8_string(isolate, "z"), v8::Number::New(isolate, vector.z)).Check();
      return object;
    }
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return v8::Null(isolate);
      }
      const uint32_t class_id = typed_class_id_for_object(object);
      const uint64_t object_handle = registry->bind_object(object, class_id, false);
      return make_v8_typed_godot_object(isolate, context, registry, class_id, object_handle, true);
    }
    default:
      return v8::Null(isolate);
  }
}

v8::Local<v8::Value> typed_return_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value) {
  const JsBradgeTypedValue &typed = value.typed;
  switch (value.kind) {
    case JsBradgeTypedReturnKind::NIL:
      return v8::Undefined(isolate);
    case JsBradgeTypedReturnKind::BOOL:
      return v8::Boolean::New(isolate, typed.bool_value);
    case JsBradgeTypedReturnKind::INT:
      return v8::Number::New(isolate, double(typed.int_value));
    case JsBradgeTypedReturnKind::FLOAT:
      return v8::Number::New(isolate, typed.float_value);
    case JsBradgeTypedReturnKind::STRING:
      return make_v8_string(isolate, typed.string_value);
    case JsBradgeTypedReturnKind::VECTOR3: {
      v8::Local<v8::Object> object = v8::Object::New(isolate);
      object->Set(context, make_v8_string(isolate, "x"), v8::Number::New(isolate, typed.vector3.x)).Check();
      object->Set(context, make_v8_string(isolate, "y"), v8::Number::New(isolate, typed.vector3.y)).Check();
      object->Set(context, make_v8_string(isolate, "z"), v8::Number::New(isolate, typed.vector3.z)).Check();
      return object;
    }
    case JsBradgeTypedReturnKind::OBJECT_HANDLE:
      return make_v8_typed_godot_object(isolate, context, registry, typed.object_class_id, typed.object_handle, true);
    case JsBradgeTypedReturnKind::VARIANT_SLOW_PATH:
      return variant_to_v8_value(isolate, context, registry, value.variant_slow_path);
    default:
      return v8::Null(isolate);
  }
}

void throw_typed_error(v8::Isolate *isolate, const String &code, const String &message) {
  isolate->ThrowException(v8::Exception::TypeError(make_v8_string(
      isolate,
      String("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + String(":") + message)));
}

V8TypedGodotObjectOpaque *own_v8_typed_opaque(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle) {
  std::unique_ptr<V8OwnedTypedGodotObject> record(new V8OwnedTypedGodotObject);
  record->opaque.registry = registry;
  record->opaque.class_id = class_id;
  record->opaque.object_handle = object_handle;
  record->opaque.owns_handle = owns_handle;
  V8TypedGodotObjectOpaque *raw = &record->opaque;
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  g_v8_owned_opaques.push_back(std::move(record));
  return raw;
}

V8TypedConstructorData *own_v8_constructor_data(JsBradgeTypedBindingRegistry *registry, uint32_t class_id) {
  std::unique_ptr<V8TypedConstructorData> data(new V8TypedConstructorData);
  data->registry = registry;
  data->class_id = class_id;
  V8TypedConstructorData *raw = data.get();
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  g_v8_constructor_data.push_back(std::move(data));
  return raw;
}

void watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object) {
  if (opaque == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8OwnedTypedGodotObject> &record : g_v8_owned_opaques) {
    if (record != nullptr && &record->opaque == opaque) {
      record->js_object.Reset(isolate, object);
      record->js_object.SetWeak(opaque, v8_typed_object_weak_callback, v8::WeakCallbackType::kParameter);
      return;
    }
  }
}

void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data) {
  V8TypedGodotObjectOpaque *opaque = data.GetParameter();
  if (opaque == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (auto it = g_v8_owned_opaques.begin(); it != g_v8_owned_opaques.end(); ++it) {
    V8OwnedTypedGodotObject *record = it->get();
    if (record != nullptr && &record->opaque == opaque) {
      if (opaque->owns_handle && opaque->registry != nullptr && opaque->object_handle != 0) {
        opaque->registry->release_object(opaque->object_handle);
      }
      record->js_object.Reset();
      g_v8_owned_opaques.erase(it);
      return;
    }
  }
}

v8::Local<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate) {
  v8::Local<v8::ObjectTemplate> object_template = v8::ObjectTemplate::New(isolate);
  object_template->SetInternalFieldCount(2);
  v8::Local<v8::FunctionTemplate> call_template = v8::FunctionTemplate::New(isolate, v8_typed_method_call);
  object_template->Set(make_v8_string(isolate, "call"), call_template);
  v8::Local<v8::FunctionTemplate> get_property_template = v8::FunctionTemplate::New(isolate, v8_typed_property_get);
  object_template->Set(make_v8_string(isolate, "getProperty"), get_property_template);
  v8::Local<v8::FunctionTemplate> set_property_template = v8::FunctionTemplate::New(isolate, v8_typed_property_set);
  object_template->Set(make_v8_string(isolate, "setProperty"), set_property_template);
  v8::Local<v8::FunctionTemplate> connect_signal_template = v8::FunctionTemplate::New(isolate, v8_typed_signal_connect);
  object_template->Set(make_v8_string(isolate, "connectSignal"), connect_signal_template);
  return object_template;
}

void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (opaque == nullptr || opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (opaque->object_handle == 0) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method id must be numeric.");
    return;
  }

  const uint32_t method_id = args[0]->Uint32Value(context).FromMaybe(0);
  JsBradgeTypedCallFrame typed_args;
  for (int index = 1; index < args.Length(); index += 1) {
    if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[index]))) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
      return;
    }
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_method(
      opaque->class_id,
      method_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
}

void v8_typed_property_get(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (opaque == nullptr || opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (opaque->object_handle == 0) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
    return;
  }

  const uint32_t property_id = args[0]->Uint32Value(context).FromMaybe(0);
  JsBradgeTypedCallResult result = opaque->registry->call_typed_property_get(
      opaque->class_id,
      property_id,
      opaque->object_handle);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
}

void v8_typed_property_set(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (opaque == nullptr || opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (opaque->object_handle == 0) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot property id and value are required.");
    return;
  }

  const uint32_t property_id = args[0]->Uint32Value(context).FromMaybe(0);
  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[1]))) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_property_set(
      opaque->class_id,
      property_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
}

void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (opaque == nullptr || opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (opaque->object_handle == 0) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
    return;
  }

  const uint32_t signal_id = args[0]->Uint32Value(context).FromMaybe(0);
  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[1]))) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_signal_connect(
      opaque->class_id,
      signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
}

bool v8_array_to_typed_call_frame(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgeTypedCallFrame &out_frame) {
  if (value->IsUndefined() || value->IsNull()) {
    return true;
  }
  if (!value->IsArray()) {
    return false;
  }

  v8::Local<v8::Array> array = value.As<v8::Array>();
  const uint32_t length = array->Length();
  for (uint32_t index = 0; index < length; index += 1) {
    v8::Local<v8::Value> item;
    if (!array->Get(context, index).ToLocal(&item) ||
        !out_frame.push(v8_value_to_typed_value(isolate, context, registry, item))) {
      return false;
    }
  }
  return true;
}

v8::Local<v8::Value> v8_construct_typed_godot_object_for_class(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id) {
  if (registry == nullptr || class_id == 0) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
    return v8::Undefined(isolate);
  }

  JsBradgeTypedCallResult result = registry->call_constructor(class_id);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return v8::Undefined(isolate);
  }
  return typed_return_to_v8_value(isolate, context, registry, result.value);
}

void v8_construct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedConstructorData *data = args.Data()->IsExternal()
      ? static_cast<V8TypedConstructorData *>(args.Data().As<v8::External>()->Value())
      : nullptr;
  if (data == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor data is missing.");
    return;
  }
  args.GetReturnValue().Set(v8_construct_typed_godot_object_for_class(isolate, context, data->registry, data->class_id));
}

void v8_construct_typed_godot_object_from_namespace(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1 || args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor requires a class id.");
    return;
  }

  V8TypedGodotObjectOpaque *namespace_opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor namespace is missing.");
    return;
  }
  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  args.GetReturnValue().Set(v8_construct_typed_godot_object_for_class(isolate, context, namespace_opaque->registry, class_id));
}

void v8_free_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1 || args.Length() < 1 || !args[0]->IsNumber()) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot free requires an object handle.");
    return;
  }

  V8TypedGodotObjectOpaque *namespace_opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot free namespace is missing.");
    return;
  }
  const uint64_t object_handle = uint64_t(args[0]->IntegerValue(context).FromMaybe(0));
  namespace_opaque->registry->release_object(object_handle);
}

void v8_call_singleton_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1 || args.Length() < 2 || !args[0]->IsUint32() || !args[1]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton call requires class and method ids.");
    return;
  }

  V8TypedGodotObjectOpaque *namespace_opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton namespace is missing.");
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  if (args.Length() >= 3 && !v8_array_to_typed_call_frame(isolate, context, namespace_opaque->registry, args[2], typed_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array.");
    return;
  }

  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint32_t method_id = args[1]->Uint32Value(context).FromMaybe(0);
  JsBradgeTypedCallResult result = namespace_opaque->registry->call_typed_method(
      class_id,
      method_id,
      0,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, namespace_opaque->registry, result.value));
}

void v8_wrap_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField namespace is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *namespace_opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32() || !args[1]->IsNumber()) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot wrapper requires numeric class and handle ids.");
    return;
  }

  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint64_t object_handle = uint64_t(args[1]->IntegerValue(context).FromMaybe(0));
  if (object_handle == 0) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot wrapper received an invalid handle.");
    return;
  }

  args.GetReturnValue().Set(make_v8_typed_godot_object(isolate, context, namespace_opaque->registry, class_id, object_handle));
}

struct V8GeneratedClassRegistrationContext {
  v8::Isolate *isolate = nullptr;
  v8::Local<v8::Context> context;
  v8::Local<v8::Object> namespace_object;
  JsBradgeTypedBindingRegistry *registry = nullptr;
};

void register_v8_generated_class_constructor(
    const JsBradgeGeneratedTypedClassInfo &info,
    void *user_data) {
  V8GeneratedClassRegistrationContext *context =
      static_cast<V8GeneratedClassRegistrationContext *>(user_data);
  if (context == nullptr || context->isolate == nullptr || context->registry == nullptr || !info.constructible) {
    return;
  }

  V8TypedConstructorData *constructor_data = own_v8_constructor_data(context->registry, info.class_id);
  v8::Local<v8::External> external = v8::External::New(context->isolate, constructor_data);
  v8::Local<v8::FunctionTemplate> tpl =
      v8::FunctionTemplate::New(context->isolate, v8_construct_typed_godot_object, external);
  tpl->InstanceTemplate()->SetInternalFieldCount(2);
  v8::Local<v8::Function> constructor;
  if (!tpl->GetFunction(context->context).ToLocal(&constructor)) {
    return;
  }
  context->namespace_object
      ->Set(context->context, make_v8_string(context->isolate, info.name), constructor)
      .Check();
}

#endif

} // namespace

void register_typed_godot_bindings(void *isolate, void *context, JsBradgeTypedBindingRegistry *registry) {
  ensure_generated_bindings_registered(registry);

#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr) {
    return;
  }

  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = *static_cast<v8::Local<v8::Context> *>(context);
  v8::Context::Scope context_scope(local_context);

  v8::Local<v8::ObjectTemplate> namespace_template = make_v8_typed_object_template(v8_isolate);
  v8::Local<v8::FunctionTemplate> wrap_template = v8::FunctionTemplate::New(v8_isolate, v8_wrap_typed_godot_object);
  namespace_template->Set(make_v8_string(v8_isolate, "wrap"), wrap_template);
  v8::Local<v8::FunctionTemplate> construct_template =
      v8::FunctionTemplate::New(v8_isolate, v8_construct_typed_godot_object_from_namespace);
  namespace_template->Set(make_v8_string(v8_isolate, "constructObject"), construct_template);
  v8::Local<v8::FunctionTemplate> free_template = v8::FunctionTemplate::New(v8_isolate, v8_free_typed_godot_object);
  namespace_template->Set(make_v8_string(v8_isolate, "freeObject"), free_template);
  namespace_template->Set(make_v8_string(v8_isolate, "queueFreeObject"), free_template);
  v8::Local<v8::FunctionTemplate> singleton_template =
      v8::FunctionTemplate::New(v8_isolate, v8_call_singleton_typed_method);
  namespace_template->Set(make_v8_string(v8_isolate, "callSingletonTypedMethod"), singleton_template);

  v8::Local<v8::Object> typed_namespace;
  if (!namespace_template->NewInstance(local_context).ToLocal(&typed_namespace)) {
    return;
  }
  V8TypedGodotObjectOpaque *opaque = own_v8_typed_opaque(registry, 0, 0, false);
  typed_namespace->SetAlignedPointerInInternalField(0, opaque);
  typed_namespace->SetAlignedPointerInInternalField(1, registry);
  watch_v8_typed_object(v8_isolate, opaque, typed_namespace);
  V8GeneratedClassRegistrationContext class_registration;
  class_registration.isolate = v8_isolate;
  class_registration.context = local_context;
  class_registration.namespace_object = typed_namespace;
  class_registration.registry = registry;
  visit_generated_godot_typed_classes(register_v8_generated_class_constructor, &class_registration);
  local_context->Global()
      ->Set(local_context, make_v8_string(v8_isolate, "__jsbradgeTypedGodot"), typed_namespace)
      .Check();
#else
  (void)isolate;
  (void)context;
#endif
}

void dispose_v8_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) {
    return;
  }

  {
    std::lock_guard<std::mutex> lock(g_v8_bootstrap_mutex);
    g_v8_bootstrapped_registries.erase(
        std::remove(g_v8_bootstrapped_registries.begin(), g_v8_bootstrapped_registries.end(), registry),
        g_v8_bootstrapped_registries.end());
  }

#if defined(JSBRADGE_WITH_V8)
  {
    std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
    for (const std::unique_ptr<V8OwnedTypedGodotObject> &record : g_v8_owned_opaques) {
      if (record != nullptr && record->opaque.registry == registry) {
        if (record->opaque.owns_handle && record->opaque.object_handle != 0) {
          registry->release_object(record->opaque.object_handle);
        }
        record->opaque.registry = nullptr;
        record->opaque.class_id = 0;
        record->opaque.object_handle = 0;
        record->opaque.owns_handle = false;
      }
    }
    g_v8_constructor_data.erase(
        std::remove_if(
            g_v8_constructor_data.begin(),
            g_v8_constructor_data.end(),
            [registry](const std::unique_ptr<V8TypedConstructorData> &data) {
              return data != nullptr && data->registry == registry;
            }),
        g_v8_constructor_data.end());
  }
#endif
}

} // namespace godot
