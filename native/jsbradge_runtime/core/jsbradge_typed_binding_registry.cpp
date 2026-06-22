#include "jsbradge_typed_binding_registry.h"

namespace godot {

void JsBradgeTypedBindingRegistry::register_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  methods.insert(key(class_id, method_id), thunk);
}

uint64_t JsBradgeTypedBindingRegistry::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  return handle_store.bind_object(object, class_id, js_owned);
}

bool JsBradgeTypedBindingRegistry::release_object(uint64_t object_handle) {
  return handle_store.release(object_handle);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedMethodThunk *thunk = methods.getptr(key(class_id, method_id));
  if (thunk == nullptr || *thunk == nullptr) {
    JsBradgeTypedCallResult result;
    result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
    result.message = JsBradgeTypedHandleStore::error_message(result.error);
    return result;
  }

  return (*thunk)(handle_store, object_handle, args, arg_count);
}

uint64_t JsBradgeTypedBindingRegistry::key(uint32_t class_id, uint32_t method_id) const {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

} // namespace godot
