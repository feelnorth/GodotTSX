#include "godottsx_typed_handles.h"

#include "godottsx_typed_binding_registry.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/templates/vector.hpp>

#include <algorithm>
#include <climits>

namespace godot {

GodotTSXTypedHandleStore::GodotTSXTypedHandleStore(
    const GodotTSXTypedBindingRegistry *p_binding_registry)
    : binding_registry(p_binding_registry) {}

GodotTSXTypedHandleStore::~GodotTSXTypedHandleStore() {
  clear();
}

void GodotTSXTypedHandleStore::set_signal_connector(GodotTSXTypedSignalConnector connector, void *user_data) {
  signal_connector = connector;
  signal_connector_user_data = user_data;
}

void GodotTSXTypedHandleStore::set_signal_disconnector(
    GodotTSXTypedSignalDisconnector disconnector,
    void *user_data) {
  signal_disconnector = disconnector;
  signal_disconnector_user_data = user_data;
}

void GodotTSXTypedHandleStore::set_signal_query(GodotTSXTypedSignalQuery query, void *user_data) {
  signal_query = query;
  signal_query_user_data = user_data;
}

#if GODOTTSX_ENABLE_TEST_PROBES
void GodotTSXTypedHandleStore::set_before_ref_release_hook_for_test(
    GodotTSXTypedBeforeRefReleaseTestHook hook,
    void *user_data) {
  before_ref_release_hook = hook;
  before_ref_release_hook_user_data = user_data;
}
#endif

uint64_t GodotTSXTypedHandleStore::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  if (object == nullptr) {
    return 0;
  }

  RefCounted *ref_counted = binding_registry != nullptr &&
          binding_registry->is_typed_object_ref_counted(object, class_id)
      ? static_cast<RefCounted *>(object)
      : nullptr;
  return bind_object_internal(object, ref_counted, class_id, js_owned);
}

uint64_t GodotTSXTypedHandleStore::bind_object_internal(
    Object *object,
    RefCounted *ref_counted,
    uint32_t class_id,
    bool js_owned) {
  if (object == nullptr ||
      (ref_counted != nullptr && static_cast<Object *>(ref_counted) != object)) {
    return 0;
  }

  const bool reusing_fast_slot = !free_fast_slots.empty();
  const uint64_t handle_slot = reusing_fast_slot
      ? static_cast<uint64_t>(free_fast_slots.back())
      : next_handle_slot;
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
  if (reusing_fast_slot) {
    free_fast_slots.pop_back();
  }

  GodotTSXTypedObjectHandle handle;
  handle.object_id = ObjectID(object->get_instance_id());
  handle.native_ptr = object;
  handle.class_id = class_id;
  handle.generation = handle_generation;
  handle.ref_counted = ref_counted != nullptr;
  handle.js_owned = js_owned;
  retain_ref_counted_object(ref_counted, handle);
  handle.handle = encoded_handle;
  if (handle_slot < kFastSlotCapacityLimit) {
    const size_t slot_index = static_cast<size_t>(handle_slot);
    if (slot_index >= fast_slots.size()) {
      const size_t grown = std::min<size_t>(
          static_cast<size_t>(kFastSlotCapacityLimit),
          std::max<size_t>(slot_index + 1u, fast_slots.size() * 2u + 64u));
      fast_slots.resize(grown);
    }
    FastSlotEntry &entry = fast_slots[slot_index];
    entry.handle = std::move(handle);
    if (!entry.active) {
      entry.active = true;
      fast_active_count += 1;
    }
  } else {
    handles.insert(handle_slot, handle);
  }
  if ((!reusing_fast_slot && handle_slot == UINT32_MAX) ||
      handle_generation == uint32_t(INT32_MAX)) {
    handle_allocation_exhausted = true;
  } else {
    if (!reusing_fast_slot) {
      next_handle_slot = handle_slot + 1;
    }
    next_generation = handle_generation + 1;
  }
  return encoded_handle;
}

uint64_t GodotTSXTypedHandleStore::bind_object_with_lifetime_guard(
    Object *object,
    uint32_t class_id,
    bool js_owned,
    const GodotTSXTypedObjectLifetimeGuard &lifetime_guard) {
  const uint64_t handle_id = bind_object(object, class_id, js_owned);
  if (handle_id == 0 || !attach_lifetime_guard(handle_id, lifetime_guard)) {
    if (handle_id != 0) release(handle_id);
    return 0;
  }
  return handle_id;
}

bool GodotTSXTypedHandleStore::attach_lifetime_guard(
    uint64_t handle_id,
    const GodotTSXTypedObjectLifetimeGuard &lifetime_guard) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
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

Object *GodotTSXTypedHandleStore::resolve_cached_object_for_lifetime_guard(
    uint64_t handle_id,
    uint32_t expected_class_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
  if (handle == nullptr ||
      expected_generation == 0 ||
      handle->generation != expected_generation ||
      (expected_class_id != 0 && handle->class_id != expected_class_id)) {
    return nullptr;
  }
  return handle->native_ptr;
}

uint64_t GodotTSXTypedHandleStore::bind_ref_counted_object_ptr(RefCounted *object, uint32_t class_id, bool js_owned) {
  return bind_object_internal(object, object, class_id, js_owned);
}

GodotTSXTypedObjectHandle *GodotTSXTypedHandleStore::resolve(uint64_t handle_id, uint32_t expected_class_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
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

GodotTSXTypedObjectHandle *GodotTSXTypedHandleStore::resolve_object(
    uint64_t handle_id,
    uint32_t expected_class_id) {
  return resolve(handle_id, expected_class_id);
}

bool GodotTSXTypedHandleStore::retain(uint64_t handle_id) {
  GodotTSXTypedObjectHandle *handle = resolve(handle_id, 0);
  if (handle == nullptr || handle->lease_count == UINT32_MAX) {
    return false;
  }
  handle->lease_count += 1;
  return true;
}

bool GodotTSXTypedHandleStore::release(uint64_t handle_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
  if (handle == nullptr) {
    return false;
  }
  if (expected_generation == 0 || handle->generation != expected_generation) {
    return false;
  }
  return release_validated(handle_id, handle->native_ptr, false);
}

bool GodotTSXTypedHandleStore::release_validated(
    uint64_t handle_id,
    Object *validated_native_ptr,
    bool native_destroyed) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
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
      expected_generation,
      validated_native_ptr,
      native_destroyed);
}

bool GodotTSXTypedHandleStore::dispose(uint64_t handle_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  GodotTSXTypedObjectHandle *handle = find_handle_entry(slot);
  if (handle == nullptr || expected_generation == 0 ||
      handle->generation != expected_generation) {
    return false;
  }
  return erase_handle(slot, expected_generation, handle->native_ptr, false);
}

uint64_t GodotTSXTypedHandleStore::active_handle_count() const {
  return fast_active_count + uint64_t(handles.size());
}

uint64_t GodotTSXTypedHandleStore::total_lease_count() const {
  uint64_t result = 0;
  for (const FastSlotEntry &entry : fast_slots) {
    if (entry.active) {
      result += entry.handle.lease_count;
    }
  }
  for (const KeyValue<uint64_t, GodotTSXTypedObjectHandle> &item : handles) {
    result += item.value.lease_count;
  }
  return result;
}

bool GodotTSXTypedHandleStore::allocation_exhausted() const {
  return handle_allocation_exhausted;
}

#if GODOTTSX_ENABLE_TEST_PROBES
bool GodotTSXTypedHandleStore::set_next_handle_identity_for_test(
    uint64_t next_slot,
    uint32_t next_handle_generation) {
  if (fast_active_count != 0 || !handles.is_empty()) return false;
  fast_slots.clear();
  free_fast_slots.clear();
  next_handle_slot = next_slot;
  next_generation = next_handle_generation;
  handle_allocation_exhausted = false;
  return true;
}
#endif

bool GodotTSXTypedHandleStore::erase_handle(
    uint64_t slot,
    uint32_t expected_generation,
    Object *validated_native_ptr,
    bool native_destroyed) {
  if (expected_generation == 0) {
    return false;
  }
  GodotTSXTypedObjectHandle detached;
  if (slot < fast_slots.size() && fast_slots[static_cast<size_t>(slot)].active) {
    FastSlotEntry &entry = fast_slots[static_cast<size_t>(slot)];
    if (entry.handle.generation != expected_generation) {
      return false;
    }
    if (!validate_ref_counted_release(
            entry.handle,
            validated_native_ptr,
            native_destroyed)) {
      return false;
    }
    detached = std::move(entry.handle);
    entry.active = false;
    entry.handle = GodotTSXTypedObjectHandle();
    if (fast_active_count > 0) {
      fast_active_count -= 1;
    }
    if (slot > 0 && slot < kFastSlotCapacityLimit) {
      free_fast_slots.push_back(static_cast<uint32_t>(slot));
    }
  } else {
    GodotTSXTypedObjectHandle *overflow = handles.getptr(slot);
    if (overflow == nullptr || overflow->generation != expected_generation) {
      return false;
    }
    if (!validate_ref_counted_release(
            *overflow,
            validated_native_ptr,
            native_destroyed)) {
      return false;
    }
    detached = std::move(*overflow);
    handles.erase(slot);
  }

  // `detached` is now fully decoupled from `fast_slots` and `handles`.
  // Re-entrant bind/release or vector reallocation inside destructor callbacks
  // cannot dangle references to table entries.
  (void)release_ref_counted_object(
      detached,
      validated_native_ptr,
      native_destroyed);
  detached.retained_ref_counted = nullptr;
  detached.lease_count = 0;
  return true;
}

GodotTSXTypedCallResult GodotTSXTypedHandleStore::connect_signal(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  GodotTSXTypedCallResult result;
  if (signal_connector == nullptr) {
    result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
    result.message = "Typed signal connector is not installed.";
    return result;
  }

  String message;
  result.error = signal_connector(signal_connector_user_data, target, signal_name, callback_id, argument_count, message);
  result.message = message.is_empty() ? error_message(result.error) : message;
  return result;
}

GodotTSXTypedCallResult GodotTSXTypedHandleStore::disconnect_signal(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  GodotTSXTypedCallResult result;
  if (signal_disconnector == nullptr) {
    result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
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

GodotTSXTypedCallResult GodotTSXTypedHandleStore::is_signal_connected(
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count) const {
  GodotTSXTypedCallResult result;
  if (signal_query == nullptr) {
    result.error = GodotTSXTypedError::JSB_METHOD_NOT_BOUND;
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
  if (result.error == GodotTSXTypedError::OK) {
    result.value.kind = GodotTSXTypedReturnKind::BOOL;
    result.value.typed = GodotTSXTypedValueCodec::encode_bool(connected);
  }
  return result;
}

void GodotTSXTypedHandleStore::clear() {
  while (fast_active_count > 0 || !handles.is_empty()) {
    std::vector<GodotTSXTypedObjectHandle> detached_batch;
    detached_batch.reserve(static_cast<size_t>(fast_active_count + uint64_t(handles.size())));
    std::vector<FastSlotEntry> local_fast_slots;
    local_fast_slots.swap(fast_slots);
    free_fast_slots.clear();
    fast_active_count = 0;
    for (FastSlotEntry &entry : local_fast_slots) {
      if (entry.active) {
        detached_batch.push_back(std::move(entry.handle));
      }
    }
    for (KeyValue<uint64_t, GodotTSXTypedObjectHandle> &item : handles) {
      detached_batch.push_back(std::move(item.value));
    }
    handles.clear();
    for (GodotTSXTypedObjectHandle &detached : detached_batch) {
      (void)release_ref_counted_object(detached, detached.native_ptr, false);
      detached.retained_ref_counted = nullptr;
      detached.lease_count = 0;
    }
  }
  fast_slots.clear();
  free_fast_slots.clear();
  fast_active_count = 0;
}

uint64_t GodotTSXTypedHandleStore::encode_handle(uint64_t slot_id, uint32_t generation) {
  if (!can_encode_handle(slot_id, generation)) return 0;
  return (uint64_t(generation) << 32) | (slot_id & 0xffffffffULL);
}

bool GodotTSXTypedHandleStore::can_encode_handle(
    uint64_t slot_id,
    uint32_t generation) {
  if (slot_id == 0 || slot_id > UINT32_MAX ||
      generation == 0 || generation > INT32_MAX) {
    return false;
  }
  return true;
}

uint64_t GodotTSXTypedHandleStore::handle_slot(uint64_t handle_id) {
  return handle_id & 0xffffffffULL;
}

uint32_t GodotTSXTypedHandleStore::handle_generation(uint64_t handle_id) {
  return uint32_t(handle_id >> 32);
}

String GodotTSXTypedHandleStore::error_message(GodotTSXTypedError error) {
  switch (error) {
    case GodotTSXTypedError::OK:
      return "OK";
    case GodotTSXTypedError::JSB_OBJECT_DISPOSED:
      return "JSB_OBJECT_DISPOSED";
    case GodotTSXTypedError::JSB_TYPE_MISMATCH:
      return "JSB_TYPE_MISMATCH";
    case GodotTSXTypedError::JSB_METHOD_NOT_BOUND:
      return "JSB_METHOD_NOT_BOUND";
    case GodotTSXTypedError::JSB_PROPERTY_NOT_BOUND:
      return "JSB_PROPERTY_NOT_BOUND";
    case GodotTSXTypedError::JSB_MUTATION_ALIAS_CONFLICT:
      return "JSB_MUTATION_ALIAS_CONFLICT";
    case GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED:
      return "JSB_HANDLE_ALLOCATION_FAILED";
    default:
      return "JSB_UNKNOWN_TYPED_ERROR";
  }
}

void GodotTSXTypedHandleStore::retain_ref_counted_object(
    RefCounted *ref_counted,
    GodotTSXTypedObjectHandle &handle) const {
  if (ref_counted == nullptr) {
    return;
  }
  ref_counted->reference();
  handle.retained_ref_counted = ref_counted;
  handle.retained_value = static_cast<Object *>(ref_counted);
}

bool GodotTSXTypedHandleStore::validate_ref_counted_release(
    const GodotTSXTypedObjectHandle &handle,
    Object *validated_native_ptr,
    bool native_destroyed) const {
  RefCounted *ref_counted = handle.retained_ref_counted;
  if (ref_counted == nullptr || native_destroyed) {
    return true;
  }
  if (validated_native_ptr == nullptr ||
      static_cast<Object *>(ref_counted) != validated_native_ptr ||
      handle.native_ptr != validated_native_ptr) {
    return false;
  }
  return true;
}

bool GodotTSXTypedHandleStore::release_ref_counted_object(
    const GodotTSXTypedObjectHandle &handle,
    Object *validated_native_ptr,
    bool native_destroyed) const {
  if (!validate_ref_counted_release(handle, validated_native_ptr, native_destroyed)) {
    return false;
  }
  RefCounted *ref_counted = handle.retained_ref_counted;
  if (ref_counted == nullptr || native_destroyed) {
    return true;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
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
