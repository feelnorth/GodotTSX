#include "v8_typed_bindings.h"

#include "../../core/jsbradge_typed_call_frame.h"
#include "../../core/jsbradge_typed_class_id.h"
#include "../../core/native_godot_variant_codec.h"
#include "../../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/callable_custom.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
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

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#endif

#include <algorithm>
#include <cctype>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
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
  v8::Global<v8::String> cached_node_name;
  size_t slot_index = 0;
  bool active = false;
};

struct V8OwnedTypedRid {
  RID rid;
  v8::Global<v8::Object> js_object;
  bool active = false;
};

struct V8TypedConstructorData {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
};

struct V8DirectTypedMethodData {
  uint32_t method_id = 0;
  int argument_count = 0;
};

struct V8DirectTypedMethodDispatchData {
  std::string js_name;
  std::vector<V8DirectTypedMethodData *> methods;
};

struct V8DirectTypedPropertyData {
  uint32_t property_id = 0;
};

struct V8DirectTypedPropertyDispatchData {
  std::string js_name;
  std::vector<V8DirectTypedPropertyData *> properties;
};

struct V8DirectTypedSignalData {
  uint32_t signal_id = 0;
};

struct V8DirectSignalConnectionCacheEntry {
  v8::Isolate *isolate = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  Object *native_ptr = nullptr;
  uint64_t object_handle = 0;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  v8::Global<v8::Value> callback_value;
};

struct V8TypedObjectTemplateCache {
  v8::Isolate *isolate = nullptr;
  uint32_t class_id = 0;
  v8::Global<v8::ObjectTemplate> object_template;
};

std::vector<std::unique_ptr<V8OwnedTypedGodotObject>> g_v8_owned_opaques;
std::vector<std::unique_ptr<V8OwnedTypedRid>> g_v8_owned_rids;
std::vector<size_t> g_v8_reusable_owned_opaque_slots;
std::vector<std::unique_ptr<V8TypedConstructorData>> g_v8_constructor_data;
std::vector<std::unique_ptr<V8DirectTypedMethodData>> g_v8_direct_method_data;
std::vector<std::unique_ptr<V8DirectTypedMethodDispatchData>> g_v8_direct_method_dispatch_data;
std::vector<std::unique_ptr<V8DirectTypedPropertyData>> g_v8_direct_property_data;
std::vector<std::unique_ptr<V8DirectTypedPropertyDispatchData>> g_v8_direct_property_dispatch_data;
std::vector<std::unique_ptr<V8DirectTypedSignalData>> g_v8_direct_signal_data;
std::vector<std::unique_ptr<V8DirectSignalConnectionCacheEntry>> v8_direct_signal_connection_cache;
std::vector<std::unique_ptr<V8TypedObjectTemplateCache>> g_v8_typed_object_template_cache;
std::mutex g_v8_owned_opaques_mutex;
v8::Global<v8::ObjectTemplate> g_v8_typed_rid_template;
v8::Isolate *g_v8_cached_name_isolate = nullptr;
v8::Global<v8::String> g_v8_cached_name_x;
v8::Global<v8::String> g_v8_cached_name_y;
v8::Global<v8::String> g_v8_cached_name_z;
v8::Global<v8::String> g_v8_cached_name_r;
v8::Global<v8::String> g_v8_cached_name_g;
v8::Global<v8::String> g_v8_cached_name_b;
v8::Global<v8::String> g_v8_cached_name_a;
v8::Global<v8::String> g_v8_cached_signal_ready;
v8::Global<v8::String> g_v8_cached_signal_tree_exited;
v8::Global<v8::String> g_v8_cached_signal_body_entered;

void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_get(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_set(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_get(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value> &info);
void v8_direct_typed_property_set(
    v8::Local<v8::Name> property,
    v8::Local<v8::Value> value,
    const v8::PropertyCallbackInfo<void> &info);
void v8_direct_typed_property_get_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_set_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_free_direct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object_from_namespace(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_wrap_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_free_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_singleton_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data);
void v8_typed_rid_weak_callback(const v8::WeakCallbackInfo<V8OwnedTypedRid> &data);
void watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object);
void dispose_v8_owned_typed_object_record(V8TypedGodotObjectOpaque *opaque, bool release_handle);
v8::Local<v8::Object> make_v8_typed_rid_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const RID &rid);
V8TypedGodotObjectOpaque *own_v8_typed_opaque(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr = nullptr,
    bool owns_native_object = false);
V8TypedConstructorData *own_v8_constructor_data(JsBradgeTypedBindingRegistry *registry, uint32_t class_id);
V8DirectTypedMethodData *get_v8_direct_method_data(uint32_t method_id, int argument_count);
V8DirectTypedMethodDispatchData *get_v8_direct_method_dispatch_data(const char *js_name);
void add_v8_direct_method_candidate(
    V8DirectTypedMethodDispatchData *dispatch,
    V8DirectTypedMethodData *method);
V8DirectTypedPropertyData *get_v8_direct_property_data(uint32_t property_id);
V8DirectTypedPropertyDispatchData *get_v8_direct_property_dispatch_data(const char *js_name);
void add_v8_direct_property_candidate(
    V8DirectTypedPropertyDispatchData *dispatch,
    V8DirectTypedPropertyData *property);
V8DirectTypedSignalData *get_v8_direct_signal_data(uint32_t signal_id);
bool v8_direct_signal_connection_cache_hit(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value);
void remember_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value);
void clear_v8_direct_signal_connection_cache_for_registry(JsBradgeTypedBindingRegistry *registry);
v8::Local<v8::ObjectTemplate> create_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id);
v8::Local<v8::ObjectTemplate> create_v8_typed_namespace_template(v8::Isolate *isolate);
v8::Local<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id);
v8::Local<v8::Value> make_v8_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false,
    Object *native_ptr = nullptr,
    bool owns_native_object = false);
bool ensure_v8_typed_object_handle(V8TypedGodotObjectOpaque *opaque);
v8::Local<v8::Value> variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value);
bool v8_value_to_variant_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value);

v8::Local<v8::String> make_v8_string(v8::Isolate *isolate, const String &value) {
  CharString utf8 = value.utf8();
  return v8::String::NewFromUtf8(isolate, utf8.get_data(), v8::NewStringType::kNormal).ToLocalChecked();
}

v8::Local<v8::String> make_v8_ascii_string(v8::Isolate *isolate, const char *value) {
  return v8::String::NewFromUtf8(isolate, value, v8::NewStringType::kInternalized).ToLocalChecked();
}

const char *generated_typed_class_name(uint32_t class_id) {
  struct LookupContext {
    uint32_t class_id = 0;
    const char *name = nullptr;
  };
  LookupContext context{class_id, nullptr};
  visit_generated_godot_typed_classes(
      [](const JsBradgeGeneratedTypedClassInfo &info, void *user_data) {
        LookupContext *context = static_cast<LookupContext *>(user_data);
        if (context != nullptr && context->name == nullptr && info.class_id == context->class_id) {
          context->name = info.name;
        }
      },
      &context);
  return context.name;
}

bool generated_typed_class_inherits(uint32_t class_id, uint32_t ancestor_class_id) {
  if (ancestor_class_id == 0 || class_id == ancestor_class_id) {
    return true;
  }
  if (class_id == 0) {
    return true;
  }

  const char *class_name = generated_typed_class_name(class_id);
  const char *ancestor_name = generated_typed_class_name(ancestor_class_id);
  if (class_name == nullptr || ancestor_name == nullptr) {
    return false;
  }
  return ClassDB::is_parent_class(StringName(class_name), StringName(ancestor_name));
}

std::string property_method_alias_name(const char *prefix, const char *property_name) {
  std::string result(prefix == nullptr ? "" : prefix);
  if (property_name == nullptr || property_name[0] == '\0') {
    return result;
  }
  unsigned char first = static_cast<unsigned char>(property_name[0]);
  result.push_back(static_cast<char>(std::toupper(first)));
  result.append(property_name + 1);
  return result;
}

void reset_v8_cached_names() {
  g_v8_cached_name_x.Reset();
  g_v8_cached_name_y.Reset();
  g_v8_cached_name_z.Reset();
  g_v8_cached_name_r.Reset();
  g_v8_cached_name_g.Reset();
  g_v8_cached_name_b.Reset();
  g_v8_cached_name_a.Reset();
  g_v8_cached_signal_ready.Reset();
  g_v8_cached_signal_tree_exited.Reset();
  g_v8_cached_signal_body_entered.Reset();
  g_v8_cached_name_isolate = nullptr;
}

v8::Local<v8::String> cached_v8_name(
    v8::Isolate *isolate,
    v8::Global<v8::String> &slot,
    const char *value) {
  if (g_v8_cached_name_isolate != isolate) {
    reset_v8_cached_names();
    g_v8_cached_name_isolate = isolate;
  }
  if (slot.IsEmpty()) {
    slot.Reset(isolate, make_v8_ascii_string(isolate, value));
  }
  return slot.Get(isolate);
}

v8::Local<v8::String> cached_v8_name_x(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_x, "x");
}

v8::Local<v8::String> cached_v8_name_y(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_y, "y");
}

v8::Local<v8::String> cached_v8_name_z(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_z, "z");
}

v8::Local<v8::String> cached_v8_name_r(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_r, "r");
}

v8::Local<v8::String> cached_v8_name_g(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_g, "g");
}

v8::Local<v8::String> cached_v8_name_b(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_b, "b");
}

v8::Local<v8::String> cached_v8_name_a(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_name_a, "a");
}

v8::Local<v8::String> cached_v8_signal_ready(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_signal_ready, "ready");
}

v8::Local<v8::String> cached_v8_signal_tree_exited(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_signal_tree_exited, "tree_exited");
}

v8::Local<v8::String> cached_v8_signal_body_entered(v8::Isolate *isolate) {
  return cached_v8_name(isolate, g_v8_cached_signal_body_entered, "body_entered");
}

enum class KnownGeneratedSignalId {
  NONE = 0,
  READY,
  TREE_EXITED,
  BODY_ENTERED,
};

const StringName &cached_signal_name_ready() {
  static const StringName signal("ready");
  return signal;
}

const StringName &cached_signal_name_tree_exited() {
  static const StringName signal("tree_exited");
  return signal;
}

const StringName &cached_signal_name_body_entered() {
  static const StringName signal("body_entered");
  return signal;
}

String v8_value_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String() : String(*text);
}

bool v8_known_signal_to_string_name(
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    StringName &out_signal,
    KnownGeneratedSignalId *out_known_signal_id = nullptr) {
  if (!value->IsString()) {
    return false;
  }
  if (value->StrictEquals(cached_v8_signal_tree_exited(isolate))) {
    out_signal = cached_signal_name_tree_exited();
    if (out_known_signal_id != nullptr) {
      *out_known_signal_id = KnownGeneratedSignalId::TREE_EXITED;
    }
    return true;
  }
  if (value->StrictEquals(cached_v8_signal_ready(isolate))) {
    out_signal = cached_signal_name_ready();
    if (out_known_signal_id != nullptr) {
      *out_known_signal_id = KnownGeneratedSignalId::READY;
    }
    return true;
  }
  if (value->StrictEquals(cached_v8_signal_body_entered(isolate))) {
    out_signal = cached_signal_name_body_entered();
    if (out_known_signal_id != nullptr) {
      *out_known_signal_id = KnownGeneratedSignalId::BODY_ENTERED;
    }
    return true;
  }
  return false;
}

bool class_has_known_generated_signal(uint32_t class_id, KnownGeneratedSignalId signal_id) {
  switch (signal_id) {
    case KnownGeneratedSignalId::READY:
    case KnownGeneratedSignalId::TREE_EXITED:
      return class_id == JSB_CLASS_NODE ||
          class_id == JSB_CLASS_NODE3D ||
          class_id == JSB_CLASS_RIGIDBODY3D;
    case KnownGeneratedSignalId::BODY_ENTERED:
      return class_id == JSB_CLASS_RIGIDBODY3D;
    default:
      return false;
  }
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

class V8JsFunctionCallable : public CallableCustom {
public:
  V8JsFunctionCallable(
      v8::Isolate *p_isolate,
      v8::Local<v8::Context> p_context,
      JsBradgeTypedBindingRegistry *p_registry,
      v8::Local<v8::Function> p_function) :
      isolate(p_isolate),
      registry(p_registry) {
    if (isolate != nullptr) {
      context.Reset(isolate, p_context);
      function.Reset(isolate, p_function);
    }
  }

  ~V8JsFunctionCallable() override {
    function.Reset();
    context.Reset();
  }

  uint32_t hash() const override {
    return uint32_t(reinterpret_cast<uintptr_t>(this));
  }

  String get_as_text() const override {
    return "JsBradge V8 JS Function Callable";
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

    if (isolate == nullptr || function.IsEmpty() || context.IsEmpty()) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    v8::Locker locker(isolate);
    v8::Isolate::Scope isolate_scope(isolate);
    v8::HandleScope handle_scope(isolate);
    v8::Local<v8::Context> local_context = context.Get(isolate);
    v8::Context::Scope context_scope(local_context);
    v8::Local<v8::Function> local_function = function.Get(isolate);

    std::vector<v8::Local<v8::Value>> argv;
    argv.reserve(p_argcount > 0 ? size_t(p_argcount) : 0);
    for (int index = 0; index < p_argcount; index += 1) {
      const Variant argument = p_arguments[index] == nullptr ? Variant() : *p_arguments[index];
      argv.push_back(variant_to_v8_value(isolate, local_context, registry, argument));
    }

    v8::TryCatch try_catch(isolate);
    v8::Local<v8::Value> result;
    if (!local_function
             ->Call(
                 local_context,
                 local_context->Global(),
                 p_argcount,
                 argv.empty() ? nullptr : argv.data())
             .ToLocal(&result)) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    Variant converted_result;
    if (v8_value_to_variant_slow_path(isolate, local_context, registry, result, converted_result)) {
      r_return_value = converted_result;
    }
  }

private:
  v8::Isolate *isolate = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  v8::Global<v8::Context> context;
  v8::Global<v8::Function> function;
};

bool v8_object_has_internal_typed_object(
    v8::Local<v8::Object> object,
    JsBradgeTypedBindingRegistry *registry,
    V8TypedGodotObjectOpaque *&out_typed_object) {
  out_typed_object = nullptr;
  if (object->InternalFieldCount() < 2 ||
      object->GetAlignedPointerFromInternalField(1) != registry) {
    return false;
  }

  out_typed_object = static_cast<V8TypedGodotObjectOpaque *>(object->GetAlignedPointerFromInternalField(0));
  return out_typed_object != nullptr;
}

bool v8_typed_object_to_variant(
    V8TypedGodotObjectOpaque *typed_object,
    JsBradgeTypedBindingRegistry *registry,
    Variant &out_value) {
  if (typed_object == nullptr) {
    return false;
  }
  if (typed_object->native_ptr != nullptr) {
    out_value = Variant(typed_object->native_ptr);
    return true;
  }
  if (typed_object->object_handle == 0) {
    ensure_v8_typed_object_handle(typed_object);
  }
  if (registry == nullptr || typed_object->object_handle == 0) {
    return false;
  }
  Object *object = registry->resolve_object_ptr(typed_object->object_handle, typed_object->class_id);
  if (object == nullptr) {
    return false;
  }
  out_value = Variant(object);
  return true;
}

bool read_v8_string_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    String &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsString()) {
    return false;
  }
  out_value = v8_value_to_godot(isolate, value);
  return true;
}

bool read_v8_int_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    int64_t &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsNumber()) {
    return false;
  }
  out_value = int64_t(value->IntegerValue(context).FromMaybe(0));
  return true;
}

bool read_v8_number_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    double &out_value) {
  v8::Local<v8::Value> value;
  return object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) &&
      read_v8_number(context, value, out_value);
}

bool read_v8_object_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    v8::Local<v8::Object> &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsObject()) {
    return false;
  }
  out_value = value.As<v8::Object>();
  return true;
}

bool read_v8_vector2_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector2 &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_v8_number_property(isolate, context, object, "x", x) ||
      !read_v8_number_property(isolate, context, object, "y", y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return true;
}

bool read_v8_vector2i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector2i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  if (!read_v8_int_property(isolate, context, object, "x", x) ||
      !read_v8_int_property(isolate, context, object, "y", y)) {
    return false;
  }
  out_value = Vector2i(int32_t(x), int32_t(y));
  return true;
}

bool read_v8_vector3_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector3 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_v8_number_property(isolate, context, object, "x", x) ||
      !read_v8_number_property(isolate, context, object, "y", y) ||
      !read_v8_number_property(isolate, context, object, "z", z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

bool read_v8_vector3i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector3i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  if (!read_v8_int_property(isolate, context, object, "x", x) ||
      !read_v8_int_property(isolate, context, object, "y", y) ||
      !read_v8_int_property(isolate, context, object, "z", z)) {
    return false;
  }
  out_value = Vector3i(int32_t(x), int32_t(y), int32_t(z));
  return true;
}

bool read_v8_color_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Color &out_value) {
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 1.0;
  if (!read_v8_number_property(isolate, context, object, "r", r) ||
      !read_v8_number_property(isolate, context, object, "g", g) ||
      !read_v8_number_property(isolate, context, object, "b", b)) {
    return false;
  }
  read_v8_number_property(isolate, context, object, "a", a);
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return true;
}

bool read_v8_vector4_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector4 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_v8_number_property(isolate, context, object, "x", x) ||
      !read_v8_number_property(isolate, context, object, "y", y) ||
      !read_v8_number_property(isolate, context, object, "z", z) ||
      !read_v8_number_property(isolate, context, object, "w", w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_v8_vector4i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector4i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  int64_t w = 0;
  if (!read_v8_int_property(isolate, context, object, "x", x) ||
      !read_v8_int_property(isolate, context, object, "y", y) ||
      !read_v8_int_property(isolate, context, object, "z", z) ||
      !read_v8_int_property(isolate, context, object, "w", w)) {
    return false;
  }
  out_value = Vector4i(int32_t(x), int32_t(y), int32_t(z), int32_t(w));
  return true;
}

bool read_v8_quaternion_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Quaternion &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 1.0;
  if (!read_v8_number_property(isolate, context, object, "x", x) ||
      !read_v8_number_property(isolate, context, object, "y", y) ||
      !read_v8_number_property(isolate, context, object, "z", z) ||
      !read_v8_number_property(isolate, context, object, "w", w)) {
    return false;
  }
  out_value = Quaternion(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_v8_basis_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Basis &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> z_object;
  Vector3 x;
  Vector3 y;
  Vector3 z;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "z", z_object) ||
      !read_v8_vector3_object(isolate, context, x_object, x) ||
      !read_v8_vector3_object(isolate, context, y_object, y) ||
      !read_v8_vector3_object(isolate, context, z_object, z)) {
    return false;
  }
  out_value = Basis(x, y, z);
  return true;
}

bool read_v8_plane_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Plane &out_value) {
  v8::Local<v8::Object> normal_object;
  Vector3 normal;
  double d = 0.0;
  if (!read_v8_object_property(isolate, context, object, "normal", normal_object) ||
      !read_v8_vector3_object(isolate, context, normal_object, normal) ||
      !read_v8_number_property(isolate, context, object, "d", d)) {
    return false;
  }
  out_value = Plane(normal, real_t(d));
  return true;
}

bool read_v8_transform2d_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Transform2D &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> origin_object;
  Vector2 x;
  Vector2 y;
  Vector2 origin;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "origin", origin_object) ||
      !read_v8_vector2_object(isolate, context, x_object, x) ||
      !read_v8_vector2_object(isolate, context, y_object, y) ||
      !read_v8_vector2_object(isolate, context, origin_object, origin)) {
    return false;
  }
  out_value = Transform2D(x, y, origin);
  return true;
}

bool read_v8_transform3d_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Transform3D &out_value) {
  v8::Local<v8::Object> basis_object;
  v8::Local<v8::Object> origin_object;
  Basis basis;
  Vector3 origin;
  if (!read_v8_object_property(isolate, context, object, "basis", basis_object) ||
      !read_v8_object_property(isolate, context, object, "origin", origin_object) ||
      !read_v8_basis_object(isolate, context, basis_object, basis) ||
      !read_v8_vector3_object(isolate, context, origin_object, origin)) {
    return false;
  }
  out_value = Transform3D(basis, origin);
  return true;
}

bool read_v8_rect2_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Rect2 &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector2 position;
  Vector2 size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector2_object(isolate, context, position_object, position) ||
      !read_v8_vector2_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = Rect2(position, size);
  return true;
}

bool read_v8_rect2i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Rect2i &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector2i position;
  Vector2i size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector2i_object(isolate, context, position_object, position) ||
      !read_v8_vector2i_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = Rect2i(position, size);
  return true;
}

bool read_v8_aabb_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    AABB &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector3 position;
  Vector3 size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector3_object(isolate, context, position_object, position) ||
      !read_v8_vector3_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = AABB(position, size);
  return true;
}

bool read_v8_projection_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Projection &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> z_object;
  v8::Local<v8::Object> w_object;
  Vector4 x;
  Vector4 y;
  Vector4 z;
  Vector4 w;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "z", z_object) ||
      !read_v8_object_property(isolate, context, object, "w", w_object) ||
      !read_v8_vector4_object(isolate, context, x_object, x) ||
      !read_v8_vector4_object(isolate, context, y_object, y) ||
      !read_v8_vector4_object(isolate, context, z_object, z) ||
      !read_v8_vector4_object(isolate, context, w_object, w)) {
    return false;
  }
  out_value = Projection(x, y, z, w);
  return true;
}

bool read_v8_values_array_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::Array> &out_values) {
  v8::Local<v8::Value> values;
  if (!object->Get(context, make_v8_ascii_string(isolate, "values")).ToLocal(&values) ||
      !values->IsArray()) {
    return false;
  }
  out_values = values.As<v8::Array>();
  return true;
}

bool read_v8_packed_byte_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedByteArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedByteArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    array.push_back(uint8_t(item->IntegerValue(context).FromMaybe(0)));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_int32_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedInt32Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedInt32Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    array.push_back(int32_t(item->IntegerValue(context).FromMaybe(0)));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_int64_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedInt64Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedInt64Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    array.push_back(int64_t(item->IntegerValue(context).FromMaybe(0)));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_float32_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedFloat32Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedFloat32Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    double number = 0.0;
    if (!values->Get(context, index).ToLocal(&item) || !read_v8_number(context, item, number)) {
      return false;
    }
    array.push_back(float(number));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_float64_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedFloat64Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedFloat64Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    double number = 0.0;
    if (!values->Get(context, index).ToLocal(&item) || !read_v8_number(context, item, number)) {
      return false;
    }
    array.push_back(number);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_string_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedStringArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedStringArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsString()) {
      return false;
    }
    array.push_back(v8_value_to_godot(isolate, item));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector2_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector2Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector2Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector2 vector;
    if (!read_v8_vector2_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector3_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector3Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector3Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector3 vector;
    if (!read_v8_vector3_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector4_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector4Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector4Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector4 vector;
    if (!read_v8_vector4_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_color_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedColorArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedColorArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Color color;
    if (!read_v8_color_object(isolate, context, item.As<v8::Object>(), color)) {
      return false;
    }
    array.push_back(color);
  }
  out_value = array;
  return true;
}

bool v8_builtin_object_to_typed_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const String &godot_type,
    JsBradgeTypedValue &out_value) {
  if (godot_type == "Vector2i") {
    Vector2i value;
    if (!read_v8_vector2i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector2i(value);
    return true;
  }
  if (godot_type == "Vector3i") {
    Vector3i value;
    if (!read_v8_vector3i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector3i(value);
    return true;
  }
  if (godot_type == "Vector4") {
    Vector4 value;
    if (!read_v8_vector4_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector4(value);
    return true;
  }
  if (godot_type == "Vector4i") {
    Vector4i value;
    if (!read_v8_vector4i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_vector4i(value);
    return true;
  }
  if (godot_type == "Quaternion") {
    Quaternion value;
    if (!read_v8_quaternion_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_quaternion(value);
    return true;
  }
  if (godot_type == "Plane") {
    Plane value;
    if (!read_v8_plane_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_plane(value);
    return true;
  }
  if (godot_type == "Basis") {
    Basis value;
    if (!read_v8_basis_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_basis(value);
    return true;
  }
  if (godot_type == "Transform2D") {
    Transform2D value;
    if (!read_v8_transform2d_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_transform2d(value);
    return true;
  }
  if (godot_type == "Transform3D") {
    Transform3D value;
    if (!read_v8_transform3d_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_transform3d(value);
    return true;
  }
  if (godot_type == "Rect2") {
    Rect2 value;
    if (!read_v8_rect2_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_rect2(value);
    return true;
  }
  if (godot_type == "Rect2i") {
    Rect2i value;
    if (!read_v8_rect2i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_rect2i(value);
    return true;
  }
  if (godot_type == "AABB") {
    AABB value;
    if (!read_v8_aabb_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_aabb(value);
    return true;
  }
  if (godot_type == "Projection") {
    Projection value;
    if (!read_v8_projection_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_projection(value);
    return true;
  }
  if (godot_type == "PackedByteArray") {
    PackedByteArray value;
    if (!read_v8_packed_byte_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_byte_array(value);
    return true;
  }
  if (godot_type == "PackedInt32Array") {
    PackedInt32Array value;
    if (!read_v8_packed_int32_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_int32_array(value);
    return true;
  }
  if (godot_type == "PackedInt64Array") {
    PackedInt64Array value;
    if (!read_v8_packed_int64_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_int64_array(value);
    return true;
  }
  if (godot_type == "PackedFloat32Array") {
    PackedFloat32Array value;
    if (!read_v8_packed_float32_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_float32_array(value);
    return true;
  }
  if (godot_type == "PackedFloat64Array") {
    PackedFloat64Array value;
    if (!read_v8_packed_float64_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_float64_array(value);
    return true;
  }
  if (godot_type == "PackedStringArray") {
    PackedStringArray value;
    if (!read_v8_packed_string_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_string_array(value);
    return true;
  }
  if (godot_type == "PackedVector2Array") {
    PackedVector2Array value;
    if (!read_v8_packed_vector2_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector2_array(value);
    return true;
  }
  if (godot_type == "PackedVector3Array") {
    PackedVector3Array value;
    if (!read_v8_packed_vector3_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector3_array(value);
    return true;
  }
  if (godot_type == "PackedVector4Array") {
    PackedVector4Array value;
    if (!read_v8_packed_vector4_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = JsBradgeTypedValueCodec::encode_packed_vector4_array(value);
    return true;
  }
  if (godot_type == "PackedColorArray") {
    PackedColorArray value;
    if (!read_v8_packed_color_array_object(isolate, context, object, value)) {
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

bool v8_object_to_dictionary_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Dictionary &out_dictionary) {
  v8::Local<v8::Array> property_names;
  if (!object->GetOwnPropertyNames(context).ToLocal(&property_names)) {
    return false;
  }
  const uint32_t property_count = property_names->Length();
  for (uint32_t index = 0; index < property_count; index += 1) {
    v8::Local<v8::Value> key_value;
    v8::Local<v8::Value> item_value;
    Variant item_variant;
    if (!property_names->Get(context, index).ToLocal(&key_value) ||
        !object->Get(context, key_value).ToLocal(&item_value) ||
        !v8_value_to_variant_slow_path(isolate, context, registry, item_value, item_variant)) {
      continue;
    }
    out_dictionary[String(v8_value_to_godot(isolate, key_value))] = item_variant;
  }
  return true;
}

bool v8_decode_native_codec_builtin_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    const String &godot_type,
    Variant &out_value) {
  if (!is_native_codec_builtin_godot_type(godot_type)) {
    return false;
  }

  Dictionary dictionary;
  if (!v8_object_to_dictionary_slow_path(isolate, context, registry, object, dictionary)) {
    return false;
  }
  dictionary["__godotType"] = godot_type;

  NativeGodotVariantCodec codec(nullptr);
  out_value = codec.decode_variant(dictionary);
  return true;
}

bool v8_value_to_variant_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value) {
  if (value->IsUndefined() || value->IsNull()) {
    out_value = Variant();
    return true;
  }
  if (value->IsBoolean()) {
    out_value = Variant(value->BooleanValue(isolate));
    return true;
  }
  if (value->IsNumber()) {
    const double number = value->NumberValue(context).FromMaybe(0.0);
    const int64_t integer = int64_t(number);
    out_value = double(integer) == number ? Variant(integer) : Variant(number);
    return true;
  }
  if (value->IsString()) {
    out_value = Variant(v8_value_to_godot(isolate, value));
    return true;
  }
  if (value->IsFunction()) {
    out_value = Callable(memnew(V8JsFunctionCallable(
        isolate,
        context,
        registry,
        value.As<v8::Function>())));
    return true;
  }
  if (value->IsArray()) {
    v8::Local<v8::Array> js_array = value.As<v8::Array>();
    Array array;
    const uint32_t length = js_array->Length();
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      Variant converted_item;
      if (!js_array->Get(context, index).ToLocal(&item) ||
          !v8_value_to_variant_slow_path(isolate, context, registry, item, converted_item)) {
        array.push_back(Variant());
        continue;
      }
      array.push_back(converted_item);
    }
    out_value = array;
    return true;
  }
  if (!value->IsObject()) {
    return false;
  }

  v8::Local<v8::Object> object = value.As<v8::Object>();
  V8TypedGodotObjectOpaque *typed_object = nullptr;
  if (v8_object_has_internal_typed_object(object, registry, typed_object) &&
      v8_typed_object_to_variant(typed_object, registry, out_value)) {
    return true;
  }

  String godot_type;
  const bool has_godot_type = read_v8_string_property(isolate, context, object, "__godotType", godot_type);
  if (has_godot_type && godot_type == "Vector3") {
    double x = 0.0;
    double y = 0.0;
    double z = 0.0;
    v8::Local<v8::Value> x_value;
    v8::Local<v8::Value> y_value;
    v8::Local<v8::Value> z_value;
    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) &&
        object->Get(context, cached_v8_name_z(isolate)).ToLocal(&z_value) &&
        read_v8_number(context, x_value, x) &&
        read_v8_number(context, y_value, y) &&
        read_v8_number(context, z_value, z)) {
      out_value = Vector3(real_t(x), real_t(y), real_t(z));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Vector2") {
    double x = 0.0;
    double y = 0.0;
    v8::Local<v8::Value> x_value;
    v8::Local<v8::Value> y_value;
    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) &&
        read_v8_number(context, x_value, x) &&
        read_v8_number(context, y_value, y)) {
      out_value = Vector2(real_t(x), real_t(y));
      return true;
    }
  }
  if (has_godot_type && godot_type == "Color") {
    double r = 0.0;
    double g = 0.0;
    double b = 0.0;
    double a = 1.0;
    v8::Local<v8::Value> r_value;
    v8::Local<v8::Value> g_value;
    v8::Local<v8::Value> b_value;
    v8::Local<v8::Value> a_value;
    if (object->Get(context, cached_v8_name_r(isolate)).ToLocal(&r_value) &&
        object->Get(context, cached_v8_name_g(isolate)).ToLocal(&g_value) &&
        object->Get(context, cached_v8_name_b(isolate)).ToLocal(&b_value) &&
        read_v8_number(context, r_value, r) &&
        read_v8_number(context, g_value, g) &&
        read_v8_number(context, b_value, b)) {
      if (object->Get(context, cached_v8_name_a(isolate)).ToLocal(&a_value)) {
        read_v8_number(context, a_value, a);
      }
      out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
      return true;
    }
  }
  if (has_godot_type &&
      v8_decode_native_codec_builtin_object(isolate, context, registry, object, godot_type, out_value)) {
    return true;
  }
  if (has_godot_type && godot_type == "TypedObjectRef") {
    int64_t handle = 0;
    int64_t class_id = 0;
    if ((!read_v8_int_property(isolate, context, object, "typedObjectHandle", handle) &&
            !read_v8_int_property(isolate, context, object, "objectHandle", handle) &&
            !read_v8_int_property(isolate, context, object, "handle", handle)) ||
        handle <= 0) {
      return false;
    }
    read_v8_int_property(isolate, context, object, "typedClassId", class_id);
    if (class_id == 0) {
      read_v8_int_property(isolate, context, object, "classId", class_id);
    }
    Object *target = registry == nullptr ? nullptr : registry->resolve_object_ptr(uint64_t(handle), uint32_t(class_id));
    if (target == nullptr) {
      return false;
    }
    out_value = Variant(target);
    return true;
  }
  if (has_godot_type && godot_type == "Callable") {
    v8::Local<v8::Value> target_value;
    v8::Local<v8::Value> method_value;
    Variant target_variant;
    if (object->Get(context, make_v8_ascii_string(isolate, "target")).ToLocal(&target_value) &&
        object->Get(context, make_v8_ascii_string(isolate, "method")).ToLocal(&method_value) &&
        method_value->IsString() &&
        v8_value_to_variant_slow_path(isolate, context, registry, target_value, target_variant) &&
        target_variant.get_type() == Variant::OBJECT) {
      Object *target = target_variant;
      if (target != nullptr) {
        out_value = Callable(target, StringName(v8_value_to_godot(isolate, method_value)));
        return true;
      }
    }
    return false;
  }

  Dictionary dictionary;
  if (!v8_object_to_dictionary_slow_path(isolate, context, registry, object, dictionary)) {
    return false;
  }
  out_value = dictionary;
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
      if (typed_object != nullptr && typed_object->object_handle == 0) {
        ensure_v8_typed_object_handle(typed_object);
      }
      if (typed_object != nullptr && typed_object->object_handle != 0) {
        return JsBradgeTypedValueCodec::encode_object(typed_object->class_id, typed_object->object_handle);
      }
    }
    if (object->InternalFieldCount() == 1) {
      V8OwnedTypedRid *typed_rid =
          static_cast<V8OwnedTypedRid *>(object->GetAlignedPointerFromInternalField(0));
      if (typed_rid != nullptr && typed_rid->active) {
        return JsBradgeTypedValueCodec::encode_rid(typed_rid->rid);
      }
    }

    String godot_type;
    if (read_v8_string_property(isolate, context, object, "__godotType", godot_type)) {
      JsBradgeTypedValue typed_builtin;
      if (v8_builtin_object_to_typed_value(isolate, context, object, godot_type, typed_builtin)) {
        return typed_builtin;
      }
      if (is_native_codec_builtin_godot_type(godot_type)) {
        Variant variant_value;
        if (v8_value_to_variant_slow_path(isolate, context, registry, value, variant_value)) {
          return JsBradgeTypedValueCodec::encode_variant(variant_value);
        }
      }
    }

    v8::Local<v8::Value> x_value;
    v8::Local<v8::Value> y_value;
    v8::Local<v8::Value> z_value;
    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) &&
        object->Get(context, cached_v8_name_z(isolate)).ToLocal(&z_value)) {
      double x = 0.0;
      double y = 0.0;
      double z = 0.0;
      if (read_v8_number(context, x_value, x) && read_v8_number(context, y_value, y) && read_v8_number(context, z_value, z)) {
        return JsBradgeTypedValueCodec::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
      }
    }

    v8::Local<v8::Value> r_value;
    v8::Local<v8::Value> g_value;
    v8::Local<v8::Value> b_value;
    v8::Local<v8::Value> a_value;
    if (object->Get(context, cached_v8_name_r(isolate)).ToLocal(&r_value) &&
        object->Get(context, cached_v8_name_g(isolate)).ToLocal(&g_value) &&
        object->Get(context, cached_v8_name_b(isolate)).ToLocal(&b_value)) {
      double r = 0.0;
      double g = 0.0;
      double b = 0.0;
      double a = 1.0;
      if (object->Get(context, cached_v8_name_a(isolate)).ToLocal(&a_value)) {
        read_v8_number(context, a_value, a);
      }
      if (read_v8_number(context, r_value, r) && read_v8_number(context, g_value, g) && read_v8_number(context, b_value, b)) {
        return JsBradgeTypedValueCodec::encode_color(Color(real_t(r), real_t(g), real_t(b), real_t(a)));
      }
    }

    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value)) {
      double x = 0.0;
      double y = 0.0;
      if (read_v8_number(context, x_value, x) && read_v8_number(context, y_value, y)) {
        return JsBradgeTypedValueCodec::encode_vector2(Vector2(real_t(x), real_t(y)));
      }
    }

    Variant variant_value;
    if (v8_value_to_variant_slow_path(isolate, context, registry, value, variant_value)) {
      return JsBradgeTypedValueCodec::encode_variant(variant_value);
    }
  }

  return JsBradgeTypedValue();
}

bool v8_value_to_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector3 &out_value) {
  if (!value->IsObject()) {
    return false;
  }
  v8::Local<v8::Object> object = value.As<v8::Object>();
  v8::Local<v8::Value> x_value;
  v8::Local<v8::Value> y_value;
  v8::Local<v8::Value> z_value;
  if (!object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) ||
      !object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) ||
      !object->Get(context, cached_v8_name_z(isolate)).ToLocal(&z_value)) {
    return false;
  }

  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_v8_number(context, x_value, x) ||
      !read_v8_number(context, y_value, y) ||
      !read_v8_number(context, z_value, z)) {
    return false;
  }

  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

template <typename T>
T *v8_direct_object_cast(V8TypedGodotObjectOpaque *opaque) {
  if (opaque == nullptr || opaque->native_ptr == nullptr) {
    return nullptr;
  }
  return Object::cast_to<T>(opaque->native_ptr);
}

V8OwnedTypedGodotObject *v8_owned_record_for_opaque(V8TypedGodotObjectOpaque *opaque) {
  return opaque == nullptr ? nullptr : static_cast<V8OwnedTypedGodotObject *>(opaque->owner_record);
}

bool ensure_v8_typed_object_handle(V8TypedGodotObjectOpaque *opaque) {
  if (opaque == nullptr) {
    return false;
  }
  if (opaque->object_handle != 0) {
    return true;
  }
  if (opaque->registry == nullptr || opaque->native_ptr == nullptr || opaque->class_id == 0) {
    return false;
  }
  opaque->object_handle = opaque->registry->bind_object(
      opaque->native_ptr,
      opaque->class_id,
      opaque->owns_handle || opaque->owns_native_object);
  opaque->owns_handle = opaque->object_handle != 0;
  return opaque->object_handle != 0;
}

template <typename T>
T *v8_value_to_direct_object(
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value) {
  if (registry == nullptr || !value->IsObject()) {
    return nullptr;
  }

  v8::Local<v8::Object> object = value.As<v8::Object>();
  if (object->InternalFieldCount() < 2 ||
      object->GetAlignedPointerFromInternalField(1) != registry) {
    return nullptr;
  }

  V8TypedGodotObjectOpaque *typed_object =
      static_cast<V8TypedGodotObjectOpaque *>(object->GetAlignedPointerFromInternalField(0));
  if (typed_object == nullptr || typed_object->native_ptr == nullptr) {
    return nullptr;
  }
  return Object::cast_to<T>(typed_object->native_ptr);
}

bool direct_v8_typed_method_to_native(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t method_id,
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (opaque == nullptr || opaque->registry == nullptr || opaque->native_ptr == nullptr) {
    return false;
  }

  switch (method_id) {
    case JSB_METHOD_OBJECT_GET_INSTANCE_ID: {
      Object *target = v8_direct_object_cast<Object>(opaque);
      if (target == nullptr || args.Length() != 0) {
        return false;
      }
      args.GetReturnValue().Set(v8::Number::New(isolate, double(int64_t(target->get_instance_id()))));
      return true;
    }
    case JSB_METHOD_OBJECT_HAS_SIGNAL: {
      Object *target = v8_direct_object_cast<Object>(opaque);
      if (target == nullptr || args.Length() != 1 || !args[0]->IsString()) {
        return false;
      }
      StringName signal;
      KnownGeneratedSignalId known_signal_id = KnownGeneratedSignalId::NONE;
      if (v8_known_signal_to_string_name(isolate, args[0], signal, &known_signal_id)) {
        args.GetReturnValue().Set(v8::Boolean::New(
            isolate,
            class_has_known_generated_signal(opaque->class_id, known_signal_id)));
        return true;
      } else {
        signal = StringName(v8_value_to_godot(isolate, args[0]));
      }
      const bool ret = target->has_signal(signal);
      args.GetReturnValue().Set(v8::Boolean::New(isolate, ret));
      return true;
    }
    case JSB_METHOD_NODE_GET_NAME: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr || args.Length() != 0) {
        return false;
      }
      const StringName current_name = target->get_name();
      V8OwnedTypedGodotObject *record = v8_owned_record_for_opaque(opaque);
      if (record != nullptr &&
          opaque->cached_node_name_valid &&
          opaque->cached_node_name == current_name &&
          !record->cached_node_name.IsEmpty()) {
        args.GetReturnValue().Set(record->cached_node_name.Get(isolate));
        return true;
      }
      v8::Local<v8::String> js_name = make_v8_string(isolate, String(current_name));
      if (record != nullptr) {
        record->cached_node_name.Reset(isolate, js_name);
        opaque->cached_node_name = current_name;
        opaque->cached_node_name_valid = true;
      }
      args.GetReturnValue().Set(js_name);
      return true;
    }
    case JSB_METHOD_NODE_SET_NAME: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr || args.Length() != 1 || !args[0]->IsString()) {
        return false;
      }
      v8::Local<v8::String> js_name = args[0].As<v8::String>();
      const StringName godot_name = StringName(v8_value_to_godot(isolate, js_name));
      target->set_name(godot_name);
      V8OwnedTypedGodotObject *record = v8_owned_record_for_opaque(opaque);
      if (record != nullptr) {
        record->cached_node_name.Reset(isolate, js_name);
        opaque->cached_node_name = godot_name;
        opaque->cached_node_name_valid = true;
      }
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return true;
    }
    case JSB_METHOD_NODE_ADD_CHILD: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      Node *node = args.Length() == 1 ? v8_value_to_direct_object<Node>(opaque->registry, args[0]) : nullptr;
      if (target == nullptr || node == nullptr) {
        return false;
      }
      target->add_child(node);
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return true;
    }
    case JSB_METHOD_NODE_REMOVE_CHILD: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      Node *node = args.Length() == 1 ? v8_value_to_direct_object<Node>(opaque->registry, args[0]) : nullptr;
      if (target == nullptr || node == nullptr) {
        return false;
      }
      target->remove_child(node);
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return true;
    }
    case JSB_METHOD_NODE_QUEUE_FREE: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr || args.Length() != 0) {
        return false;
      }
      target->queue_free();
      v8::Local<v8::Object> receiver = args.This();
      if (receiver->InternalFieldCount() >= 2) {
        receiver->SetAlignedPointerInInternalField(0, nullptr);
        receiver->SetAlignedPointerInInternalField(1, nullptr);
      }
      dispose_v8_owned_typed_object_record(opaque, true);
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return true;
    }
    case JSB_METHOD_NODE_GET_NODE: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr || args.Length() != 1 || !args[0]->IsString()) {
        return false;
      }
      Node *ret = target->get_node_or_null(NodePath(v8_value_to_godot(isolate, args[0])));
      const uint64_t handle = ret == nullptr ? 0 : opaque->registry->bind_object(ret, JSB_CLASS_NODE, false);
      args.GetReturnValue().Set(make_v8_typed_godot_object(isolate, context, opaque->registry, JSB_CLASS_NODE, handle, true));
      return true;
    }
    case JSB_METHOD_RIGIDBODY3D_APPLY_CENTRAL_IMPULSE: {
      RigidBody3D *target = v8_direct_object_cast<RigidBody3D>(opaque);
      Vector3 impulse;
      if (target == nullptr || args.Length() != 1 || !v8_value_to_vector3(isolate, context, args[0], impulse)) {
        return false;
      }
      target->apply_central_impulse(impulse);
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return true;
    }
    default:
      return false;
  }
}

bool direct_v8_typed_property_get_to_native(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t property_id,
    v8::ReturnValue<v8::Value> return_value) {
  (void)context;
  if (opaque == nullptr || opaque->native_ptr == nullptr) {
    return false;
  }

  switch (property_id) {
    case JSB_PROPERTY_NODE_NAME: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr) {
        return false;
      }
      const StringName current_name = target->get_name();
      V8OwnedTypedGodotObject *record = v8_owned_record_for_opaque(opaque);
      if (record != nullptr &&
          opaque->cached_node_name_valid &&
          opaque->cached_node_name == current_name &&
          !record->cached_node_name.IsEmpty()) {
        return_value.Set(record->cached_node_name.Get(isolate));
        return true;
      }
      v8::Local<v8::String> js_name = make_v8_string(isolate, String(current_name));
      if (record != nullptr) {
        record->cached_node_name.Reset(isolate, js_name);
        opaque->cached_node_name = current_name;
        opaque->cached_node_name_valid = true;
      }
      return_value.Set(js_name);
      return true;
    }
    case JSB_PROPERTY_NODE3D_POSITION: {
      Node3D *target = v8_direct_object_cast<Node3D>(opaque);
      if (target == nullptr) {
        return false;
      }
      Vector3 vector = target->get_position();
      v8::Local<v8::Object> object = v8::Object::New(isolate);
      object->Set(isolate->GetCurrentContext(), cached_v8_name_x(isolate), v8::Number::New(isolate, vector.x)).Check();
      object->Set(isolate->GetCurrentContext(), cached_v8_name_y(isolate), v8::Number::New(isolate, vector.y)).Check();
      object->Set(isolate->GetCurrentContext(), cached_v8_name_z(isolate), v8::Number::New(isolate, vector.z)).Check();
      return_value.Set(object);
      return true;
    }
    default:
      return false;
  }
}

bool direct_v8_typed_property_set_to_native(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t property_id,
    v8::Local<v8::Value> value) {
  if (opaque == nullptr || opaque->native_ptr == nullptr) {
    return false;
  }

  switch (property_id) {
    case JSB_PROPERTY_NODE_NAME: {
      Node *target = v8_direct_object_cast<Node>(opaque);
      if (target == nullptr || !value->IsString()) {
        return false;
      }
      v8::Local<v8::String> js_name = value.As<v8::String>();
      const StringName godot_name = StringName(v8_value_to_godot(isolate, js_name));
      target->set_name(godot_name);
      V8OwnedTypedGodotObject *record = v8_owned_record_for_opaque(opaque);
      if (record != nullptr) {
        record->cached_node_name.Reset(isolate, js_name);
        opaque->cached_node_name = godot_name;
        opaque->cached_node_name_valid = true;
      }
      return true;
    }
    case JSB_PROPERTY_NODE3D_POSITION: {
      Node3D *target = v8_direct_object_cast<Node3D>(opaque);
      Vector3 vector;
      if (target == nullptr || !v8_value_to_vector3(isolate, context, value, vector)) {
        return false;
      }
      target->set_position(vector);
      return true;
    }
    default:
      return false;
  }
}

v8::Local<v8::Value> make_v8_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr,
    bool owns_native_object) {
  if (registry == nullptr || (object_handle == 0 && native_ptr == nullptr)) {
    return v8::Null(isolate);
  }

  v8::Local<v8::Object> typed_object;
  if (!make_v8_typed_object_template(isolate, class_id)->NewInstance(context).ToLocal(&typed_object)) {
    return v8::Null(isolate);
  }
  V8TypedGodotObjectOpaque *opaque =
      own_v8_typed_opaque(registry, class_id, object_handle, owns_handle, native_ptr, owns_native_object);
  typed_object->SetAlignedPointerInInternalField(0, opaque);
  typed_object->SetAlignedPointerInInternalField(1, registry);
  watch_v8_typed_object(isolate, opaque, typed_object);
  return typed_object;
}

v8::Local<v8::ObjectTemplate> make_v8_typed_rid_template(v8::Isolate *isolate) {
  if (!g_v8_typed_rid_template.IsEmpty()) {
    return g_v8_typed_rid_template.Get(isolate);
  }
  v8::Local<v8::ObjectTemplate> object_template = v8::ObjectTemplate::New(isolate);
  object_template->SetInternalFieldCount(1);
  g_v8_typed_rid_template.Reset(isolate, object_template);
  return object_template;
}

v8::Local<v8::Object> make_v8_typed_rid_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const RID &rid) {
  v8::Local<v8::Object> object;
  if (!make_v8_typed_rid_template(isolate)->NewInstance(context).ToLocal(&object)) {
    return v8::Object::New(isolate);
  }

  std::unique_ptr<V8OwnedTypedRid> record(new V8OwnedTypedRid);
  record->rid = rid;
  record->active = true;
  V8OwnedTypedRid *raw_record = record.get();
  {
    std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
    g_v8_owned_rids.push_back(std::move(record));
  }

  object->SetAlignedPointerInInternalField(0, raw_record);
  object->Set(context, make_v8_ascii_string(isolate, "__godotType"), make_v8_ascii_string(isolate, "RID")).Check();
  object->Set(context, make_v8_ascii_string(isolate, "id"), v8::Number::New(isolate, double(rid.get_id()))).Check();
  object->Set(context, make_v8_ascii_string(isolate, "valid"), v8::Boolean::New(isolate, rid.is_valid())).Check();
  raw_record->js_object.Reset(isolate, object);
  raw_record->js_object.SetWeak(raw_record, v8_typed_rid_weak_callback, v8::WeakCallbackType::kParameter);
  return object;
}

void set_v8_godot_type(v8::Isolate *isolate, v8::Local<v8::Context> context, v8::Local<v8::Object> object, const char *type) {
  object->Set(context, make_v8_ascii_string(isolate, "__godotType"), make_v8_ascii_string(isolate, type)).Check();
}

v8::Local<v8::Object> make_v8_vector2_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector2");
  object->Set(context, cached_v8_name_x(isolate), v8::Number::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Number::New(isolate, y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_vector2i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector2i");
  object->Set(context, cached_v8_name_x(isolate), v8::Integer::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Integer::New(isolate, y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_vector3_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector3");
  object->Set(context, cached_v8_name_x(isolate), v8::Number::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Number::New(isolate, y)).Check();
  object->Set(context, cached_v8_name_z(isolate), v8::Number::New(isolate, z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_vector3i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y, int32_t z) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector3i");
  object->Set(context, cached_v8_name_x(isolate), v8::Integer::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Integer::New(isolate, y)).Check();
  object->Set(context, cached_v8_name_z(isolate), v8::Integer::New(isolate, z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_vector4_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z, real_t w) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector4");
  object->Set(context, cached_v8_name_x(isolate), v8::Number::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Number::New(isolate, y)).Check();
  object->Set(context, cached_v8_name_z(isolate), v8::Number::New(isolate, z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "w"), v8::Number::New(isolate, w)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_vector4i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y, int32_t z, int32_t w) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Vector4i");
  object->Set(context, cached_v8_name_x(isolate), v8::Integer::New(isolate, x)).Check();
  object->Set(context, cached_v8_name_y(isolate), v8::Integer::New(isolate, y)).Check();
  object->Set(context, cached_v8_name_z(isolate), v8::Integer::New(isolate, z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "w"), v8::Integer::New(isolate, w)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_quaternion_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z, real_t w) {
  v8::Local<v8::Object> object = make_v8_vector4_object(isolate, context, x, y, z, w);
  set_v8_godot_type(isolate, context, object, "Quaternion");
  return object;
}

v8::Local<v8::Object> make_v8_color_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t r, real_t g, real_t b, real_t a) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Color");
  object->Set(context, cached_v8_name_r(isolate), v8::Number::New(isolate, r)).Check();
  object->Set(context, cached_v8_name_g(isolate), v8::Number::New(isolate, g)).Check();
  object->Set(context, cached_v8_name_b(isolate), v8::Number::New(isolate, b)).Check();
  object->Set(context, cached_v8_name_a(isolate), v8::Number::New(isolate, a)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_basis_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedBasis &basis) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Basis");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector3_object(isolate, context, basis.x.x, basis.x.y, basis.x.z)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector3_object(isolate, context, basis.y.x, basis.y.y, basis.y.z)).Check();
  object->Set(context, cached_v8_name_z(isolate), make_v8_vector3_object(isolate, context, basis.z.x, basis.z.y, basis.z.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_plane_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedPlane &plane) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Plane");
  object->Set(context, make_v8_ascii_string(isolate, "normal"), make_v8_vector3_object(isolate, context, plane.normal.x, plane.normal.y, plane.normal.z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "d"), v8::Number::New(isolate, plane.d)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_transform2d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedTransform2D &transform) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Transform2D");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector2_object(isolate, context, transform.x.x, transform.x.y)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector2_object(isolate, context, transform.y.x, transform.y.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "origin"), make_v8_vector2_object(isolate, context, transform.origin.x, transform.origin.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_transform3d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedTransform3D &transform) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Transform3D");
  object->Set(context, make_v8_ascii_string(isolate, "basis"), make_v8_basis_object(isolate, context, transform.basis)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "origin"), make_v8_vector3_object(isolate, context, transform.origin.x, transform.origin.y, transform.origin.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_rect2_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedRect2 &rect) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Rect2");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector2_object(isolate, context, rect.position.x, rect.position.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector2_object(isolate, context, rect.size.x, rect.size.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_rect2i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedRect2i &rect) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Rect2i");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector2i_object(isolate, context, rect.position.x, rect.position.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector2i_object(isolate, context, rect.size.x, rect.size.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_aabb_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedAABB &aabb) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "AABB");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector3_object(isolate, context, aabb.position.x, aabb.position.y, aabb.position.z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector3_object(isolate, context, aabb.size.x, aabb.size.y, aabb.size.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_projection_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedProjection &projection) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  set_v8_godot_type(isolate, context, object, "Projection");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector4_object(isolate, context, projection.x.x, projection.x.y, projection.x.z, projection.x.w)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector4_object(isolate, context, projection.y.x, projection.y.y, projection.y.z, projection.y.w)).Check();
  object->Set(context, cached_v8_name_z(isolate), make_v8_vector4_object(isolate, context, projection.z.x, projection.z.y, projection.z.z, projection.z.w)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "w"), make_v8_vector4_object(isolate, context, projection.w.x, projection.w.y, projection.w.z, projection.w.w)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_byte_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedByteArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedByteArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Integer::New(isolate, int32_t(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_int32_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedInt32Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedInt32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Integer::New(isolate, int32_t(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_int64_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedInt64Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedInt64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Number::New(isolate, double(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_float32_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedFloat32Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedFloat32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Number::New(isolate, double(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_float64_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedFloat64Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedFloat64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Number::New(isolate, double(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_string_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedStringArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedStringArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), make_v8_string(isolate, String(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector2_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector2Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector2Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector2 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector2_object(isolate, context, value.x, value.y)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector3_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector3Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector3Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector3 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector3_object(isolate, context, value.x, value.y, value.z)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector4_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector4Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector4Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector4 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector4_object(isolate, context, value.x, value.y, value.z, value.w)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_color_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedColorArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedColorArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Color value = array[index];
    values->Set(context, uint32_t(index), make_v8_color_object(isolate, context, value.r, value.g, value.b, value.a)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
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
    case Variant::VECTOR2: {
      Vector2 vector = value;
      return make_v8_vector2_object(isolate, context, vector.x, vector.y);
    }
    case Variant::VECTOR2I: {
      Vector2i vector = value;
      return make_v8_vector2i_object(isolate, context, vector.x, vector.y);
    }
    case Variant::VECTOR3: {
      Vector3 vector = value;
      return make_v8_vector3_object(isolate, context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR3I: {
      Vector3i vector = value;
      return make_v8_vector3i_object(isolate, context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR4: {
      Vector4 vector = value;
      return make_v8_vector4_object(isolate, context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::VECTOR4I: {
      Vector4i vector = value;
      return make_v8_vector4i_object(isolate, context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::QUATERNION: {
      Quaternion quaternion = value;
      return make_v8_quaternion_object(isolate, context, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    case Variant::PLANE: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_plane(Plane(value));
      return make_v8_plane_object(isolate, context, typed.plane);
    }
    case Variant::BASIS: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_basis(Basis(value));
      return make_v8_basis_object(isolate, context, typed.basis);
    }
    case Variant::TRANSFORM2D: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_transform2d(Transform2D(value));
      return make_v8_transform2d_object(isolate, context, typed.transform2d);
    }
    case Variant::TRANSFORM3D: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_transform3d(Transform3D(value));
      return make_v8_transform3d_object(isolate, context, typed.transform3d);
    }
    case Variant::RECT2: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_rect2(Rect2(value));
      return make_v8_rect2_object(isolate, context, typed.rect2);
    }
    case Variant::RECT2I: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_rect2i(Rect2i(value));
      return make_v8_rect2i_object(isolate, context, typed.rect2i);
    }
    case Variant::AABB: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_aabb(AABB(value));
      return make_v8_aabb_object(isolate, context, typed.aabb);
    }
    case Variant::COLOR: {
      Color color = value;
      return make_v8_color_object(isolate, context, color.r, color.g, color.b, color.a);
    }
    case Variant::PROJECTION: {
      const JsBradgeTypedValue typed = JsBradgeTypedValueCodec::encode_projection(Projection(value));
      return make_v8_projection_object(isolate, context, typed.projection);
    }
    case Variant::RID: {
      return make_v8_typed_rid_object(isolate, context, RID(value));
    }
    case Variant::PACKED_BYTE_ARRAY:
      return make_v8_packed_byte_array_object(isolate, context, PackedByteArray(value));
    case Variant::PACKED_INT32_ARRAY:
      return make_v8_packed_int32_array_object(isolate, context, PackedInt32Array(value));
    case Variant::PACKED_INT64_ARRAY:
      return make_v8_packed_int64_array_object(isolate, context, PackedInt64Array(value));
    case Variant::PACKED_FLOAT32_ARRAY:
      return make_v8_packed_float32_array_object(isolate, context, PackedFloat32Array(value));
    case Variant::PACKED_FLOAT64_ARRAY:
      return make_v8_packed_float64_array_object(isolate, context, PackedFloat64Array(value));
    case Variant::PACKED_STRING_ARRAY:
      return make_v8_packed_string_array_object(isolate, context, PackedStringArray(value));
    case Variant::PACKED_VECTOR2_ARRAY:
      return make_v8_packed_vector2_array_object(isolate, context, PackedVector2Array(value));
    case Variant::PACKED_VECTOR3_ARRAY:
      return make_v8_packed_vector3_array_object(isolate, context, PackedVector3Array(value));
    case Variant::PACKED_VECTOR4_ARRAY:
      return make_v8_packed_vector4_array_object(isolate, context, PackedVector4Array(value));
    case Variant::PACKED_COLOR_ARRAY:
      return make_v8_packed_color_array_object(isolate, context, PackedColorArray(value));
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return v8::Null(isolate);
      }
      const uint32_t class_id = jsbradge_typed_class_id_for_object(object);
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
    case JsBradgeTypedReturnKind::VECTOR2: {
      return make_v8_vector2_object(isolate, context, typed.vector2.x, typed.vector2.y);
    }
    case JsBradgeTypedReturnKind::VECTOR2I: {
      return make_v8_vector2i_object(isolate, context, typed.vector2i.x, typed.vector2i.y);
    }
    case JsBradgeTypedReturnKind::VECTOR3: {
      return make_v8_vector3_object(isolate, context, typed.vector3.x, typed.vector3.y, typed.vector3.z);
    }
    case JsBradgeTypedReturnKind::VECTOR3I: {
      return make_v8_vector3i_object(isolate, context, typed.vector3i.x, typed.vector3i.y, typed.vector3i.z);
    }
    case JsBradgeTypedReturnKind::VECTOR4: {
      return make_v8_vector4_object(isolate, context, typed.vector4.x, typed.vector4.y, typed.vector4.z, typed.vector4.w);
    }
    case JsBradgeTypedReturnKind::VECTOR4I: {
      return make_v8_vector4i_object(isolate, context, typed.vector4i.x, typed.vector4i.y, typed.vector4i.z, typed.vector4i.w);
    }
    case JsBradgeTypedReturnKind::QUATERNION: {
      return make_v8_quaternion_object(isolate, context, typed.quaternion.x, typed.quaternion.y, typed.quaternion.z, typed.quaternion.w);
    }
    case JsBradgeTypedReturnKind::PLANE: {
      return make_v8_plane_object(isolate, context, typed.plane);
    }
    case JsBradgeTypedReturnKind::BASIS: {
      return make_v8_basis_object(isolate, context, typed.basis);
    }
    case JsBradgeTypedReturnKind::TRANSFORM2D: {
      return make_v8_transform2d_object(isolate, context, typed.transform2d);
    }
    case JsBradgeTypedReturnKind::TRANSFORM3D: {
      return make_v8_transform3d_object(isolate, context, typed.transform3d);
    }
    case JsBradgeTypedReturnKind::RECT2: {
      return make_v8_rect2_object(isolate, context, typed.rect2);
    }
    case JsBradgeTypedReturnKind::RECT2I: {
      return make_v8_rect2i_object(isolate, context, typed.rect2i);
    }
    case JsBradgeTypedReturnKind::AABB: {
      return make_v8_aabb_object(isolate, context, typed.aabb);
    }
    case JsBradgeTypedReturnKind::COLOR: {
      return make_v8_color_object(isolate, context, typed.color.r, typed.color.g, typed.color.b, typed.color.a);
    }
    case JsBradgeTypedReturnKind::PROJECTION: {
      return make_v8_projection_object(isolate, context, typed.projection);
    }
    case JsBradgeTypedReturnKind::RID:
      return make_v8_typed_rid_object(isolate, context, typed.rid_value);
    case JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY:
      return make_v8_packed_byte_array_object(isolate, context, typed.packed_byte_array_value);
    case JsBradgeTypedReturnKind::PACKED_INT32_ARRAY:
      return make_v8_packed_int32_array_object(isolate, context, typed.packed_int32_array_value);
    case JsBradgeTypedReturnKind::PACKED_INT64_ARRAY:
      return make_v8_packed_int64_array_object(isolate, context, typed.packed_int64_array_value);
    case JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY:
      return make_v8_packed_float32_array_object(isolate, context, typed.packed_float32_array_value);
    case JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY:
      return make_v8_packed_float64_array_object(isolate, context, typed.packed_float64_array_value);
    case JsBradgeTypedReturnKind::PACKED_STRING_ARRAY:
      return make_v8_packed_string_array_object(isolate, context, typed.packed_string_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY:
      return make_v8_packed_vector2_array_object(isolate, context, typed.packed_vector2_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY:
      return make_v8_packed_vector3_array_object(isolate, context, typed.packed_vector3_array_value);
    case JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY:
      return make_v8_packed_vector4_array_object(isolate, context, typed.packed_vector4_array_value);
    case JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY:
      return make_v8_packed_color_array_object(isolate, context, typed.packed_color_array_value);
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
    bool owns_handle,
    Object *native_ptr,
    bool owns_native_object) {
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  V8OwnedTypedGodotObject *record = nullptr;
  while (!g_v8_reusable_owned_opaque_slots.empty() && record == nullptr) {
    const size_t slot = g_v8_reusable_owned_opaque_slots.back();
    g_v8_reusable_owned_opaque_slots.pop_back();
    if (slot < g_v8_owned_opaques.size() && g_v8_owned_opaques[slot] != nullptr) {
      record = g_v8_owned_opaques[slot].get();
    }
  }
  if (record == nullptr) {
    std::unique_ptr<V8OwnedTypedGodotObject> owned_record(new V8OwnedTypedGodotObject);
    owned_record->slot_index = g_v8_owned_opaques.size();
    record = owned_record.get();
    g_v8_owned_opaques.push_back(std::move(owned_record));
  }

  record->js_object.Reset();
  record->cached_node_name.Reset();
  record->opaque.registry = registry;
  record->opaque.class_id = class_id;
  record->opaque.object_handle = object_handle;
  record->opaque.native_ptr = native_ptr != nullptr
      ? native_ptr
      : registry == nullptr || object_handle == 0
      ? nullptr
      : registry->resolve_object_ptr(object_handle, class_id);
  record->opaque.owner_record = record;
  record->opaque.owns_handle = owns_handle;
  record->opaque.cached_node_name = StringName();
  record->opaque.cached_node_name_valid = false;
  record->opaque.owns_native_object = owns_native_object;
  record->active = true;
  V8TypedGodotObjectOpaque *raw = &record->opaque;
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

V8DirectTypedMethodData *get_v8_direct_method_data(uint32_t method_id, int argument_count) {
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectTypedMethodData> &record : g_v8_direct_method_data) {
    if (record != nullptr && record->method_id == method_id && record->argument_count == argument_count) {
      return record.get();
    }
  }
  std::unique_ptr<V8DirectTypedMethodData> data(new V8DirectTypedMethodData);
  data->method_id = method_id;
  data->argument_count = argument_count;
  V8DirectTypedMethodData *raw = data.get();
  g_v8_direct_method_data.push_back(std::move(data));
  return raw;
}

V8DirectTypedMethodDispatchData *get_v8_direct_method_dispatch_data(const char *js_name) {
  const std::string key = js_name == nullptr ? std::string() : std::string(js_name);
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectTypedMethodDispatchData> &record : g_v8_direct_method_dispatch_data) {
    if (record != nullptr && record->js_name == key) {
      return record.get();
    }
  }
  std::unique_ptr<V8DirectTypedMethodDispatchData> data(new V8DirectTypedMethodDispatchData);
  data->js_name = key;
  V8DirectTypedMethodDispatchData *raw = data.get();
  g_v8_direct_method_dispatch_data.push_back(std::move(data));
  return raw;
}

void add_v8_direct_method_candidate(
    V8DirectTypedMethodDispatchData *dispatch,
    V8DirectTypedMethodData *method) {
  if (dispatch == nullptr || method == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const V8DirectTypedMethodData *candidate : dispatch->methods) {
    if (candidate == method ||
        (candidate != nullptr &&
            candidate->method_id == method->method_id &&
            candidate->argument_count == method->argument_count)) {
      return;
    }
  }
  dispatch->methods.push_back(method);
}

V8DirectTypedPropertyData *get_v8_direct_property_data(uint32_t property_id) {
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectTypedPropertyData> &record : g_v8_direct_property_data) {
    if (record != nullptr && record->property_id == property_id) {
      return record.get();
    }
  }
  std::unique_ptr<V8DirectTypedPropertyData> data(new V8DirectTypedPropertyData);
  data->property_id = property_id;
  V8DirectTypedPropertyData *raw = data.get();
  g_v8_direct_property_data.push_back(std::move(data));
  return raw;
}

V8DirectTypedPropertyDispatchData *get_v8_direct_property_dispatch_data(const char *js_name) {
  const std::string key = js_name == nullptr ? std::string() : std::string(js_name);
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectTypedPropertyDispatchData> &record : g_v8_direct_property_dispatch_data) {
    if (record != nullptr && record->js_name == key) {
      return record.get();
    }
  }
  std::unique_ptr<V8DirectTypedPropertyDispatchData> data(new V8DirectTypedPropertyDispatchData);
  data->js_name = key;
  V8DirectTypedPropertyDispatchData *raw = data.get();
  g_v8_direct_property_dispatch_data.push_back(std::move(data));
  return raw;
}

void add_v8_direct_property_candidate(
    V8DirectTypedPropertyDispatchData *dispatch,
    V8DirectTypedPropertyData *property) {
  if (dispatch == nullptr || property == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const V8DirectTypedPropertyData *candidate : dispatch->properties) {
    if (candidate == property ||
        (candidate != nullptr && candidate->property_id == property->property_id)) {
      return;
    }
  }
  dispatch->properties.push_back(property);
}

V8DirectTypedSignalData *get_v8_direct_signal_data(uint32_t signal_id) {
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectTypedSignalData> &record : g_v8_direct_signal_data) {
    if (record != nullptr && record->signal_id == signal_id) {
      return record.get();
    }
  }
  std::unique_ptr<V8DirectTypedSignalData> data(new V8DirectTypedSignalData);
  data->signal_id = signal_id;
  V8DirectTypedSignalData *raw = data.get();
  g_v8_direct_signal_data.push_back(std::move(data));
  return raw;
}

bool v8_direct_signal_connection_cache_hit(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value) {
  if (isolate == nullptr || opaque == nullptr || callback_value.IsEmpty()) {
    return false;
  }

  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  for (const std::unique_ptr<V8DirectSignalConnectionCacheEntry> &entry : v8_direct_signal_connection_cache) {
    if (entry == nullptr ||
        entry->isolate != isolate ||
        entry->registry != opaque->registry ||
        entry->native_ptr != opaque->native_ptr ||
        entry->object_handle != opaque->object_handle ||
        entry->class_id != opaque->class_id ||
        entry->signal_id != signal_id ||
        entry->callback_value.IsEmpty()) {
      continue;
    }
    if (callback_value->StrictEquals(entry->callback_value.Get(isolate))) {
      return true;
    }
  }
  return false;
}

void remember_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value) {
  if (isolate == nullptr || opaque == nullptr || opaque->registry == nullptr || callback_value.IsEmpty()) {
    return;
  }
  if (v8_direct_signal_connection_cache_hit(isolate, opaque, signal_id, callback_value)) {
    return;
  }

  std::unique_ptr<V8DirectSignalConnectionCacheEntry> entry(new V8DirectSignalConnectionCacheEntry);
  entry->isolate = isolate;
  entry->registry = opaque->registry;
  entry->native_ptr = opaque->native_ptr;
  entry->object_handle = opaque->object_handle;
  entry->class_id = opaque->class_id;
  entry->signal_id = signal_id;
  entry->callback_value.Reset(isolate, callback_value);
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  v8_direct_signal_connection_cache.push_back(std::move(entry));
}

void clear_v8_direct_signal_connection_cache_for_registry(JsBradgeTypedBindingRegistry *registry) {
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  v8_direct_signal_connection_cache.erase(
      std::remove_if(
          v8_direct_signal_connection_cache.begin(),
          v8_direct_signal_connection_cache.end(),
          [registry](const std::unique_ptr<V8DirectSignalConnectionCacheEntry> &entry) {
            if (entry == nullptr) {
              return true;
            }
            if (registry != nullptr && entry->registry != registry) {
              return false;
            }
            entry->callback_value.Reset();
            return true;
          }),
      v8_direct_signal_connection_cache.end());
}

void watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object) {
  if (opaque == nullptr) {
    return;
  }

  V8OwnedTypedGodotObject *direct_record = static_cast<V8OwnedTypedGodotObject *>(opaque->owner_record);
  if (direct_record != nullptr) {
    direct_record->js_object.Reset(isolate, object);
    direct_record->js_object.SetWeak(opaque, v8_typed_object_weak_callback, v8::WeakCallbackType::kParameter);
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

void dispose_v8_owned_typed_object_record(V8TypedGodotObjectOpaque *opaque, bool release_handle) {
  if (opaque == nullptr) {
    return;
  }

  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  V8OwnedTypedGodotObject *record = static_cast<V8OwnedTypedGodotObject *>(opaque->owner_record);
  if (record == nullptr || &record->opaque != opaque || !record->active) {
    return;
  }
  if (release_handle && opaque->registry != nullptr && opaque->object_handle != 0) {
    opaque->registry->release_object(opaque->object_handle);
  }
  record->js_object.Reset();
  record->cached_node_name.Reset();
  opaque->registry = nullptr;
  opaque->class_id = 0;
  opaque->object_handle = 0;
  opaque->native_ptr = nullptr;
  opaque->owner_record = nullptr;
  opaque->cached_node_name = StringName();
  opaque->cached_node_name_valid = false;
  opaque->owns_handle = false;
  opaque->owns_native_object = false;
  record->active = false;
  g_v8_reusable_owned_opaque_slots.push_back(record->slot_index);
}

void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data) {
  V8TypedGodotObjectOpaque *opaque = data.GetParameter();
  dispose_v8_owned_typed_object_record(opaque, opaque != nullptr && opaque->owns_handle);
}

void v8_typed_rid_weak_callback(const v8::WeakCallbackInfo<V8OwnedTypedRid> &data) {
  V8OwnedTypedRid *record = data.GetParameter();
  if (record == nullptr) {
    return;
  }
  std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
  record->js_object.Reset();
  record->active = false;
  g_v8_owned_rids.erase(
      std::remove_if(
          g_v8_owned_rids.begin(),
          g_v8_owned_rids.end(),
          [record](const std::unique_ptr<V8OwnedTypedRid> &item) { return item.get() == record; }),
      g_v8_owned_rids.end());
}

void v8_free_direct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 2) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object free requires a native object wrapper.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (opaque == nullptr || opaque->registry == nullptr || opaque->native_ptr == nullptr) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object has already been disposed.");
    return;
  }

  Object *target = opaque->native_ptr;
  Node *node = Object::cast_to<Node>(target);
  if (node != nullptr && (node->get_parent() != nullptr || node->is_inside_tree())) {
    throw_typed_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Typed Godot Object.free requires a Node to be removed from the scene tree first. Use queueFree for deferred tree disposal.");
    return;
  }

  if (receiver->InternalFieldCount() >= 2) {
    receiver->SetAlignedPointerInInternalField(0, nullptr);
    receiver->SetAlignedPointerInInternalField(1, nullptr);
  }

  JsBradgeTypedBindingRegistry *registry = opaque->registry;
  const uint64_t object_handle = opaque->object_handle;
  RefCounted *ref_counted = Object::cast_to<RefCounted>(target);
  const bool released_handle = registry != nullptr && object_handle != 0 && registry->release_object(object_handle);
  opaque->object_handle = 0;
  opaque->native_ptr = nullptr;

  if (ref_counted == nullptr || !released_handle) {
    memdelete(target);
  }
  dispose_v8_owned_typed_object_record(opaque, false);
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

v8::Local<v8::ObjectTemplate> create_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id) {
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
  v8::Local<v8::FunctionTemplate> free_template =
      v8::FunctionTemplate::New(isolate, v8_free_direct_typed_godot_object);
  object_template->Set(make_v8_string(isolate, "free"), free_template);

  struct DirectTemplateContext {
    v8::Isolate *isolate = nullptr;
    v8::Local<v8::ObjectTemplate> object_template;
    uint32_t class_id = 0;
  };
  DirectTemplateContext registration_context{isolate, object_template, class_id};
  visit_generated_godot_typed_methods(
      [](const JsBradgeGeneratedTypedMethodInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || context->isolate == nullptr || info.js_name == nullptr) {
          return;
        }
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedMethodData *data = get_v8_direct_method_data(info.method_id, info.argument_count);
        V8DirectTypedMethodDispatchData *dispatch = get_v8_direct_method_dispatch_data(info.js_name);
        add_v8_direct_method_candidate(dispatch, data);
        context->object_template->Set(
            make_v8_string(context->isolate, String(info.js_name)),
            v8::FunctionTemplate::New(
                context->isolate,
                v8_direct_typed_method_call,
                v8::External::New(context->isolate, dispatch)));
      },
      &registration_context);
  visit_generated_godot_typed_properties(
      [](const JsBradgeGeneratedTypedPropertyInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || context->isolate == nullptr || info.js_name == nullptr) {
          return;
        }
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedPropertyData *data = get_v8_direct_property_data(info.property_id);
        V8DirectTypedPropertyDispatchData *dispatch = get_v8_direct_property_dispatch_data(info.js_name);
        add_v8_direct_property_candidate(dispatch, data);
        context->object_template->SetNativeDataProperty(
            make_v8_string(context->isolate, String(info.js_name)),
            v8_direct_typed_property_get,
            v8_direct_typed_property_set,
            v8::External::New(context->isolate, dispatch));
        const std::string getter_name = property_method_alias_name("get", info.js_name);
        const std::string setter_name = property_method_alias_name("set", info.js_name);
        context->object_template->Set(
            make_v8_ascii_string(context->isolate, getter_name.c_str()),
            v8::FunctionTemplate::New(
                context->isolate,
                v8_direct_typed_property_get_method,
                v8::External::New(context->isolate, dispatch)));
        context->object_template->Set(
            make_v8_ascii_string(context->isolate, setter_name.c_str()),
            v8::FunctionTemplate::New(
                context->isolate,
                v8_direct_typed_property_set_method,
                v8::External::New(context->isolate, dispatch)));
      },
      &registration_context);
  visit_generated_godot_typed_signals(
      [](const JsBradgeGeneratedTypedSignalInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || context->isolate == nullptr || info.js_name == nullptr) {
          return;
        }
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedSignalData *data = get_v8_direct_signal_data(info.signal_id);
        context->object_template->Set(
            make_v8_string(context->isolate, String(info.js_name)),
            v8::FunctionTemplate::New(
                context->isolate,
                v8_direct_typed_signal_connect,
                v8::External::New(context->isolate, data)));
      },
      &registration_context);
  return object_template;
}

v8::Local<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id) {
  {
    std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
    for (const std::unique_ptr<V8TypedObjectTemplateCache> &record : g_v8_typed_object_template_cache) {
      if (record != nullptr && record->isolate == isolate && record->class_id == class_id && !record->object_template.IsEmpty()) {
        return record->object_template.Get(isolate);
      }
    }
  }

  v8::Local<v8::ObjectTemplate> created = create_v8_typed_object_template(isolate, class_id);
  {
    std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
    for (const std::unique_ptr<V8TypedObjectTemplateCache> &record : g_v8_typed_object_template_cache) {
      if (record != nullptr && record->isolate == isolate && record->class_id == class_id && !record->object_template.IsEmpty()) {
        return record->object_template.Get(isolate);
      }
    }
    std::unique_ptr<V8TypedObjectTemplateCache> record(new V8TypedObjectTemplateCache);
    record->isolate = isolate;
    record->class_id = class_id;
    record->object_template.Reset(isolate, created);
    g_v8_typed_object_template_cache.push_back(std::move(record));
  }
  return created;
}

v8::Local<v8::ObjectTemplate> create_v8_typed_namespace_template(v8::Isolate *isolate) {
  v8::Local<v8::ObjectTemplate> namespace_template = v8::ObjectTemplate::New(isolate);
  namespace_template->SetInternalFieldCount(2);
  namespace_template->Set(
      make_v8_string(isolate, "wrap"),
      v8::FunctionTemplate::New(isolate, v8_wrap_typed_godot_object));
  namespace_template->Set(
      make_v8_string(isolate, "constructObject"),
      v8::FunctionTemplate::New(isolate, v8_construct_typed_godot_object_from_namespace));
  v8::Local<v8::FunctionTemplate> free_template =
      v8::FunctionTemplate::New(isolate, v8_free_typed_godot_object);
  namespace_template->Set(make_v8_string(isolate, "freeObject"), free_template);
  namespace_template->Set(make_v8_string(isolate, "queueFreeObject"), free_template);
  namespace_template->Set(
      make_v8_string(isolate, "callSingletonTypedMethod"),
      v8::FunctionTemplate::New(isolate, v8_call_singleton_typed_method));
  namespace_template->Set(
      make_v8_string(isolate, "callBuiltinMethod"),
      v8::FunctionTemplate::New(isolate, v8_call_builtin_typed_method));
  return namespace_template;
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
  if (!ensure_v8_typed_object_handle(opaque)) {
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
  if (!ensure_v8_typed_object_handle(opaque)) {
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
  if (!ensure_v8_typed_object_handle(opaque)) {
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
  if (!ensure_v8_typed_object_handle(opaque)) {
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

void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {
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
  V8DirectTypedMethodDispatchData *method_dispatch = args.Data()->IsExternal()
      ? static_cast<V8DirectTypedMethodDispatchData *>(args.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || method_dispatch == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return;
  }
  for (V8DirectTypedMethodData *method_data : method_dispatch->methods) {
    if (method_data == nullptr) {
      continue;
    }
    if (direct_v8_typed_method_to_native(isolate, context, opaque, method_data->method_id, args)) {
      return;
    }
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  for (int index = 0; index < args.Length(); index += 1) {
    if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[index]))) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
      return;
    }
  }

  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  for (V8DirectTypedMethodData *method_data : method_dispatch->methods) {
    if (method_data == nullptr || method_data->argument_count != args.Length()) {
      continue;
    }
    JsBradgeTypedCallResult result = opaque->registry->call_typed_method(
        opaque->class_id,
        method_data->method_id,
        opaque->object_handle,
        typed_args.data(),
        typed_args.size());
    if (result.error == JsBradgeTypedError::OK) {
      args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
      return;
    }
    last_result = result;
    if (result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_get(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = info.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  V8DirectTypedPropertyDispatchData *property_dispatch = info.Data()->IsExternal()
      ? static_cast<V8DirectTypedPropertyDispatchData *>(info.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || property_dispatch == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is missing.");
    return;
  }
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    if (direct_v8_typed_property_get_to_native(
            isolate,
            context,
            opaque,
            property_data->property_id,
            info.GetReturnValue())) {
      return;
    }
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }

  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    JsBradgeTypedCallResult result = opaque->registry->call_typed_property_get(
        opaque->class_id,
        property_data->property_id,
        opaque->object_handle);
    if (result.error == JsBradgeTypedError::OK) {
      info.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
      return;
    }
    last_result = result;
    if (result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_set(
    v8::Local<v8::Name> property,
    v8::Local<v8::Value> value,
    const v8::PropertyCallbackInfo<void> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = info.This();
  if (receiver->InternalFieldCount() < 1) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot InternalField storage is missing.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  V8DirectTypedPropertyDispatchData *property_dispatch = info.Data()->IsExternal()
      ? static_cast<V8DirectTypedPropertyDispatchData *>(info.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || property_dispatch == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is missing.");
    return;
  }
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    if (direct_v8_typed_property_set_to_native(isolate, context, opaque, property_data->property_id, value)) {
      return;
    }
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, value))) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    JsBradgeTypedCallResult result = opaque->registry->call_typed_property_set(
        opaque->class_id,
        property_data->property_id,
        opaque->object_handle,
        typed_args.data(),
        typed_args.size());
    if (result.error == JsBradgeTypedError::OK) {
      return;
    }
    last_result = result;
    if (result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_get_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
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
  V8DirectTypedPropertyDispatchData *property_dispatch = args.Data()->IsExternal()
      ? static_cast<V8DirectTypedPropertyDispatchData *>(args.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || property_dispatch == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is missing.");
    return;
  }
  if (args.Length() != 0) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot property getter method requires no arguments.");
    return;
  }
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    if (direct_v8_typed_property_get_to_native(
            isolate,
            context,
            opaque,
            property_data->property_id,
            args.GetReturnValue())) {
      return;
    }
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }

  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    JsBradgeTypedCallResult result = opaque->registry->call_typed_property_get(
        opaque->class_id,
        property_data->property_id,
        opaque->object_handle);
    if (result.error == JsBradgeTypedError::OK) {
      args.GetReturnValue().Set(typed_return_to_v8_value(isolate, context, opaque->registry, result.value));
      return;
    }
    last_result = result;
    if (result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_set_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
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
  V8DirectTypedPropertyDispatchData *property_dispatch = args.Data()->IsExternal()
      ? static_cast<V8DirectTypedPropertyDispatchData *>(args.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || property_dispatch == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is missing.");
    return;
  }
  if (args.Length() != 1) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot property setter method requires one argument.");
    return;
  }
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    if (direct_v8_typed_property_set_to_native(isolate, context, opaque, property_data->property_id, args[0])) {
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return;
    }
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[0]))) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed property argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (V8DirectTypedPropertyData *property_data : property_dispatch->properties) {
    if (property_data == nullptr) {
      continue;
    }
    JsBradgeTypedCallResult result = opaque->registry->call_typed_property_set(
        opaque->class_id,
        property_data->property_id,
        opaque->object_handle,
        typed_args.data(),
        typed_args.size());
    if (result.error == JsBradgeTypedError::OK) {
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return;
    }
    last_result = result;
    if (result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args) {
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
  V8DirectTypedSignalData *signal_data = args.Data()->IsExternal()
      ? static_cast<V8DirectTypedSignalData *>(args.Data().As<v8::External>()->Value())
      : nullptr;
  if (opaque == nullptr || opaque->registry == nullptr || signal_data == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct signal data is missing.");
    return;
  }
  if (args.Length() != 1) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot signal connector requires one callback id.");
    return;
  }
  if (!ensure_v8_typed_object_handle(opaque)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object handle is missing.");
    return;
  }
  if (v8_direct_signal_connection_cache_hit(isolate, opaque, signal_data->signal_id, args[0])) {
    args.GetReturnValue().Set(v8::Undefined(isolate));
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  if (!typed_args.push(v8_value_to_typed_value(isolate, context, opaque->registry, args[0]))) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed signal argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }

  JsBradgeTypedCallResult result = opaque->registry->call_typed_signal_connect(
      opaque->class_id,
      signal_data->signal_id,
      opaque->object_handle,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  remember_v8_direct_signal_connection(isolate, opaque, signal_data->signal_id, args[0]);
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

v8::Local<v8::Value> direct_v8_construct_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id) {
  if (registry == nullptr) {
    return v8::Undefined(isolate);
  }

  Object *object = nullptr;
  switch (class_id) {
    case JSB_CLASS_OBJECT:
      object = memnew(Object);
      break;
    case JSB_CLASS_NODE:
      object = memnew(Node);
      break;
    case JSB_CLASS_NODE3D:
      object = memnew(Node3D);
      break;
    case JSB_CLASS_RIGIDBODY3D:
      object = memnew(RigidBody3D);
      break;
    case JSB_CLASS_RESOURCE:
      object = memnew(Resource);
      break;
    case JSB_CLASS_PACKEDSCENE:
      object = memnew(PackedScene);
      break;
    default:
      return v8::Undefined(isolate);
  }

  return make_v8_typed_godot_object(isolate, context, registry, class_id, 0, true, object, true);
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

  v8::Local<v8::Value> direct = direct_v8_construct_typed_godot_object(isolate, context, registry, class_id);
  if (!direct->IsUndefined()) {
    return direct;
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

void v8_call_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (receiver->InternalFieldCount() < 1 || args.Length() < 3 || !args[0]->IsUint32() || !args[1]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin call requires builtin class id, method id and base value.");
    return;
  }

  V8TypedGodotObjectOpaque *namespace_opaque =
      static_cast<V8TypedGodotObjectOpaque *>(receiver->GetAlignedPointerFromInternalField(0));
  if (namespace_opaque == nullptr || namespace_opaque->registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin namespace is missing.");
    return;
  }

  JsBradgeTypedCallFrame typed_args;
  if (args.Length() >= 4 && !v8_array_to_typed_call_frame(isolate, context, namespace_opaque->registry, args[3], typed_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed builtin arguments must be an array.");
    return;
  }

  const uint32_t builtin_class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint32_t method_id = args[1]->Uint32Value(context).FromMaybe(0);
  const JsBradgeTypedValue base = v8_value_to_typed_value(isolate, context, namespace_opaque->registry, args[2]);
  JsBradgeTypedCallResult result = namespace_opaque->registry->call_builtin_method(
      builtin_class_id,
      method_id,
      base,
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

  v8::Local<v8::ObjectTemplate> namespace_template = create_v8_typed_namespace_template(v8_isolate);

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
  clear_v8_direct_signal_connection_cache_for_registry(registry);
  {
    std::lock_guard<std::mutex> lock(g_v8_owned_opaques_mutex);
    for (const std::unique_ptr<V8OwnedTypedGodotObject> &record : g_v8_owned_opaques) {
      if (record == nullptr || !record->active || record->opaque.registry != registry) {
        continue;
      }
      if (record->opaque.owns_handle && record->opaque.object_handle != 0) {
        registry->release_object(record->opaque.object_handle);
      }
      record->js_object.Reset();
      record->cached_node_name.Reset();
      record->opaque.registry = nullptr;
      record->opaque.class_id = 0;
      record->opaque.object_handle = 0;
      record->opaque.native_ptr = nullptr;
      record->opaque.owner_record = nullptr;
      record->opaque.cached_node_name = StringName();
      record->opaque.cached_node_name_valid = false;
      record->opaque.owns_handle = false;
      record->opaque.owns_native_object = false;
      record->active = false;
      g_v8_reusable_owned_opaque_slots.push_back(record->slot_index);
    }
    g_v8_constructor_data.erase(
        std::remove_if(
            g_v8_constructor_data.begin(),
            g_v8_constructor_data.end(),
            [registry](const std::unique_ptr<V8TypedConstructorData> &data) {
              return data != nullptr && data->registry == registry;
            }),
        g_v8_constructor_data.end());
    for (const std::unique_ptr<V8TypedObjectTemplateCache> &record : g_v8_typed_object_template_cache) {
      if (record != nullptr) {
        record->object_template.Reset();
      }
    }
    g_v8_typed_object_template_cache.clear();
    for (const std::unique_ptr<V8OwnedTypedRid> &record : g_v8_owned_rids) {
      if (record != nullptr) {
        record->js_object.Reset();
        record->active = false;
      }
    }
    g_v8_owned_rids.clear();
    g_v8_typed_rid_template.Reset();
    reset_v8_cached_names();
  }
#endif
}

} // namespace godot
