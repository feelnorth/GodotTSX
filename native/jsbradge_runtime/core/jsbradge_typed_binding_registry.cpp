#include "jsbradge_typed_binding_registry.h"

namespace godot {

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
  methodbind_ptrcall_hotspots.insert(hotspot_key, hotspot);
  ptrcall_candidates.insert(hotspot_key, true);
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

  return (*thunk)(args, arg_count);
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
