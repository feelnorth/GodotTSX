#include "jsbradge_typed_handles.h"

#include "jsbradge_typed_binding_registry.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/templates/vector.hpp>

#include <climits>

namespace godot {

JsBradgeTypedHandleStore::JsBradgeTypedHandleStore(
    const JsBradgeTypedBindingRegistry *p_binding_registry)
    : binding_registry(p_binding_registry) {}

JsBradgeTypedHandleStore::~JsBradgeTypedHandleStore() {
  clear();
}

void JsBradgeTypedHandleStore::set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data) {
  signal_connector = connector;
  signal_connector_user_data = user_data;
}

void JsBradgeTypedHandleStore::set_signal_disconnector(
    JsBradgeTypedSignalDisconnector disconnector,
    void *user_data) {
  signal_disconnector = disconnector;
  signal_disconnector_user_data = user_data;
}

void JsBradgeTypedHandleStore::set_signal_query(JsBradgeTypedSignalQuery query, void *user_data) {
  signal_query = query;
  signal_query_user_data = user_data;
}

#if JSBRADGE_ENABLE_TEST_PROBES
void JsBradgeTypedHandleStore::set_before_ref_release_hook_for_test(
    JsBradgeTypedBeforeRefReleaseTestHook hook,
    void *user_data) {
  before_ref_release_hook = hook;
  before_ref_release_hook_user_data = user_data;
}
#endif

uint64_t JsBradgeTypedHandleStore::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  if (object == nullptr) {
    return 0;
  }

  RefCounted *ref_counted = binding_registry != nullptr &&
          binding_registry->is_typed_object_ref_counted(object, class_id)
      ? static_cast<RefCounted *>(object)
      : nullptr;
  return bind_object_internal(object, ref_counted, class_id, js_owned);
}

uint64_t JsBradgeTypedHandleStore::bind_object_internal(
    Object *object,
    RefCounted *ref_counted,
    uint32_t class_id,
    bool js_owned) {
  if (object == nullptr ||
      (ref_counted != nullptr && static_cast<Object *>(ref_counted) != object)) {
    return 0;
  }

  const uint64_t handle_slot = next_handle_slot;
  const uint32_t handle_generation = next_generation;
  if (handle_allocation_exhausted ||
      !can_encode_handle(handle_slot, handle_generation)) {
    handle_allocation_exhausted = true;
    return 0;
  }
  const uint64_t encoded_handle = encode_handle(handle_slot, handle_generation);
  if (encoded_handle == 0) {
    handle_allocation_exhausted = true;
    return 0;
  }

  JsBradgeTypedObjectHandle handle;
  handle.object_id = ObjectID(object->get_instance_id());
  handle.native_ptr = object;
  handle.class_id = class_id;
  handle.generation = handle_generation;
  handle.ref_counted = ref_counted != nullptr;
  handle.js_owned = js_owned;
  retain_ref_counted_object(ref_counted, handle);
  handle.handle = encoded_handle;
  handles.insert(handle_slot, handle);
  if (handle_slot == UINT32_MAX || handle_generation == uint32_t(INT32_MAX)) {
    handle_allocation_exhausted = true;
  } else {
    next_handle_slot = handle_slot + 1;
    next_generation = handle_generation + 1;
  }
  return encoded_handle;
}

uint64_t JsBradgeTypedHandleStore::bind_object_with_lifetime_guard(
    Object *object,
    uint32_t class_id,
    bool js_owned,
    const JsBradgeTypedObjectLifetimeGuard &lifetime_guard) {
  const uint64_t handle_id = bind_object(object, class_id, js_owned);
  if (handle_id == 0 || !attach_lifetime_guard(handle_id, lifetime_guard)) {
    if (handle_id != 0) release(handle_id);
    return 0;
  }
  return handle_id;
}

bool JsBradgeTypedHandleStore::attach_lifetime_guard(
    uint64_t handle_id,
    const JsBradgeTypedObjectLifetimeGuard &lifetime_guard) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr ||
      expected_generation == 0 ||
      handle->generation != expected_generation ||
      lifetime_guard.record == nullptr ||
      lifetime_guard.native_ptr == nullptr ||
      lifetime_guard.validate == nullptr ||
      handle->native_ptr != lifetime_guard.native_ptr) {
    return false;
  }
  if (handle->lease_count > 1) {
    return true;
  }
  handle->lifetime_guard = lifetime_guard;
  return true;
}

Object *JsBradgeTypedHandleStore::resolve_cached_object_for_lifetime_guard(
    uint64_t handle_id,
    uint32_t expected_class_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr ||
      expected_generation == 0 ||
      handle->generation != expected_generation ||
      (expected_class_id != 0 && handle->class_id != expected_class_id)) {
    return nullptr;
  }
  return handle->native_ptr;
}

uint64_t JsBradgeTypedHandleStore::bind_ref_counted_object_ptr(RefCounted *object, uint32_t class_id, bool js_owned) {
  return bind_object_internal(object, object, class_id, js_owned);
}

JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve(uint64_t handle_id, uint32_t expected_class_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr) {
    return nullptr;
  }

  if (expected_generation == 0 || handle->generation != expected_generation) {
    return nullptr;
  }

  if (expected_class_id != 0 && handle->class_id != expected_class_id) {
    return nullptr;
  }

  Object *object = nullptr;
  if (handle->lifetime_guard.validate != nullptr) {
    if (handle->lifetime_guard.native_ptr == nullptr ||
        !handle->lifetime_guard.validate(handle->lifetime_guard)) {
      handle->native_ptr = nullptr;
      return nullptr;
    }
    object = handle->lifetime_guard.native_ptr;
  } else {
    object = ObjectDB::get_instance(static_cast<uint64_t>(handle->object_id));
  }
  if (object == nullptr) {
    handle->native_ptr = nullptr;
    return nullptr;
  }

  handle->native_ptr = object;
  return handle;
}

JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve_object(
    uint64_t handle_id,
    uint32_t expected_class_id) {
  return resolve(handle_id, expected_class_id);
}

bool JsBradgeTypedHandleStore::retain(uint64_t handle_id) {
  JsBradgeTypedObjectHandle *handle = resolve(handle_id, 0);
  if (handle == nullptr || handle->lease_count == UINT32_MAX) {
    return false;
  }
  handle->lease_count += 1;
  return true;
}

bool JsBradgeTypedHandleStore::release(uint64_t handle_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr) {
    return false;
  }
  if (expected_generation == 0 || handle->generation != expected_generation) {
    return false;
  }
  return release_validated(handle_id, handle->native_ptr, false);
}

bool JsBradgeTypedHandleStore::release_validated(
    uint64_t handle_id,
    Object *validated_native_ptr,
    bool native_destroyed) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr ||
      expected_generation == 0 ||
      handle->generation != expected_generation ||
      (!native_destroyed && validated_native_ptr == nullptr) ||
      (validated_native_ptr != nullptr && handle->native_ptr != validated_native_ptr)) {
    return false;
  }
  if (handle->lease_count > 1) {
    handle->lease_count -= 1;
    return true;
  }
  return erase_handle(
      slot,
      *handle,
      validated_native_ptr,
      native_destroyed);
}

bool JsBradgeTypedHandleStore::dispose(uint64_t handle_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr || expected_generation == 0 ||
      handle->generation != expected_generation) {
    return false;
  }
  return erase_handle(slot, *handle, handle->native_ptr, false);
}

uint64_t JsBradgeTypedHandleStore::active_handle_count() const {
  return uint64_t(handles.size());
}

uint64_t JsBradgeTypedHandleStore::total_lease_count() const {
  uint64_t result = 0;
  for (const KeyValue<uint64_t, JsBradgeTypedObjectHandle> &item : handles) {
    result += item.value.lease_count;
  }
  return result;
}

bool JsBradgeTypedHandleStore::allocation_exhausted() const {
  return handle_allocation_exhausted;
}

#if JSBRADGE_ENABLE_TEST_PROBES
bool JsBradgeTypedHandleStore::set_next_handle_identity_for_test(
    uint64_t next_slot,
    uint32_t next_handle_generation) {
  if (!handles.is_empty()) return false;
  next_handle_slot = next_slot;
  next_generation = next_handle_generation;
  handle_allocation_exhausted = false;
  return true;
}
#endif

bool JsBradgeTypedHandleStore::erase_handle(
    uint64_t slot,
    JsBradgeTypedObjectHandle &handle,
    Object *validated_native_ptr,
    bool native_destroyed) {
  if (!release_ref_counted_object(
          handle,
          validated_native_ptr,
          native_destroyed)) {
    return false;
  }
  handle.retained_ref_counted = nullptr;
  handle.lease_count = 0;
  handle.generation += 1;
  handles.erase(slot);
  return true;
}

JsBradgeTypedCallResult JsBradgeTypedHandleStore::connect_signal(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  JsBradgeTypedCallResult result;
  if (signal_connector == nullptr) {
    result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
    result.message = "Typed signal connector is not installed.";
    return result;
  }

  String message;
  result.error = signal_connector(signal_connector_user_data, target, signal_name, callback_id, argument_count, message);
  result.message = message.is_empty() ? error_message(result.error) : message;
  return result;
}

JsBradgeTypedCallResult JsBradgeTypedHandleStore::disconnect_signal(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  JsBradgeTypedCallResult result;
  if (signal_disconnector == nullptr) {
    result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
    result.message = "Typed signal disconnector is not installed.";
    return result;
  }

  String message;
  result.error = signal_disconnector(
      signal_disconnector_user_data,
      target,
      signal_name,
      callback_id,
      argument_count,
      message);
  result.message = message.is_empty() ? error_message(result.error) : message;
  return result;
}

JsBradgeTypedCallResult JsBradgeTypedHandleStore::is_signal_connected(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  JsBradgeTypedCallResult result;
  if (signal_query == nullptr) {
    result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
    result.message = "Typed signal connected query is not installed.";
    return result;
  }

  bool connected = false;
  String message;
  result.error = signal_query(
      signal_query_user_data,
      target,
      signal_name,
      callback_id,
      argument_count,
      connected,
      message);
  result.message = message.is_empty() ? error_message(result.error) : message;
  if (result.error == JsBradgeTypedError::OK) {
    result.value.kind = JsBradgeTypedReturnKind::BOOL;
    result.value.typed = JsBradgeTypedValueCodec::encode_bool(connected);
  }
  return result;
}

void JsBradgeTypedHandleStore::clear() {
  Vector<uint64_t> handle_slots;
  for (const KeyValue<uint64_t, JsBradgeTypedObjectHandle> &item : handles) {
    handle_slots.push_back(item.key);
  }
  for (int64_t index = 0; index < static_cast<int64_t>(handle_slots.size()); index += 1) {
    JsBradgeTypedObjectHandle *handle = handles.getptr(handle_slots[index]);
    if (handle != nullptr) {
      erase_handle(
          handle_slots[index],
          *handle,
          handle->native_ptr,
          false);
      continue;
    }
    handles.erase(handle_slots[index]);
  }
}

uint64_t JsBradgeTypedHandleStore::encode_handle(uint64_t slot_id, uint32_t generation) {
  if (!can_encode_handle(slot_id, generation)) return 0;
  return (uint64_t(generation) << 32) | (slot_id & 0xffffffffULL);
}

bool JsBradgeTypedHandleStore::can_encode_handle(
    uint64_t slot_id,
    uint32_t generation) {
  if (slot_id == 0 || slot_id > UINT32_MAX ||
      generation == 0 || generation > INT32_MAX) {
    return false;
  }
  return true;
}

uint64_t JsBradgeTypedHandleStore::handle_slot(uint64_t handle_id) {
  return handle_id & 0xffffffffULL;
}

uint32_t JsBradgeTypedHandleStore::handle_generation(uint64_t handle_id) {
  return uint32_t(handle_id >> 32);
}

String JsBradgeTypedHandleStore::error_message(JsBradgeTypedError error) {
  switch (error) {
    case JsBradgeTypedError::OK:
      return "OK";
    case JsBradgeTypedError::JSB_OBJECT_DISPOSED:
      return "JSB_OBJECT_DISPOSED";
    case JsBradgeTypedError::JSB_TYPE_MISMATCH:
      return "JSB_TYPE_MISMATCH";
    case JsBradgeTypedError::JSB_METHOD_NOT_BOUND:
      return "JSB_METHOD_NOT_BOUND";
    case JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND:
      return "JSB_PROPERTY_NOT_BOUND";
    case JsBradgeTypedError::JSB_MUTATION_ALIAS_CONFLICT:
      return "JSB_MUTATION_ALIAS_CONFLICT";
    case JsBradgeTypedError::JSB_HANDLE_ALLOCATION_FAILED:
      return "JSB_HANDLE_ALLOCATION_FAILED";
    default:
      return "JSB_UNKNOWN_TYPED_ERROR";
  }
}

void JsBradgeTypedHandleStore::retain_ref_counted_object(
    RefCounted *ref_counted,
    JsBradgeTypedObjectHandle &handle) const {
  if (ref_counted == nullptr) {
    return;
  }
  ref_counted->reference();
  handle.retained_ref_counted = ref_counted;
  handle.retained_value = static_cast<Object *>(ref_counted);
}

bool JsBradgeTypedHandleStore::release_ref_counted_object(
    const JsBradgeTypedObjectHandle &handle,
    Object *validated_native_ptr,
    bool native_destroyed) const {
  RefCounted *ref_counted = handle.retained_ref_counted;
  if (ref_counted == nullptr) {
    return true;
  }
  if (native_destroyed) {
    return true;
  }
  if (validated_native_ptr == nullptr ||
      static_cast<Object *>(ref_counted) != validated_native_ptr ||
      handle.native_ptr != validated_native_ptr) {
    return false;
  }
#if JSBRADGE_ENABLE_TEST_PROBES
  if (before_ref_release_hook != nullptr) {
    before_ref_release_hook(before_ref_release_hook_user_data, handle);
  }
#endif
  if (ref_counted->unreference()) {
    memdelete(ref_counted);
  }
  return true;
}

} // namespace godot
