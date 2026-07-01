#include "jsbradge_typed_handles.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>
#include <godot_cpp/templates/vector.hpp>

namespace godot {

JsBradgeTypedHandleStore::~JsBradgeTypedHandleStore() {
  clear();
}

void JsBradgeTypedHandleStore::set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data) {
  signal_connector = connector;
  signal_connector_user_data = user_data;
}

uint64_t JsBradgeTypedHandleStore::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  if (object == nullptr) {
    return 0;
  }

  JsBradgeTypedObjectHandle handle;
  handle.object_id = ObjectID(object->get_instance_id());
  handle.native_ptr = object;
  handle.class_id = class_id;
  handle.generation = next_generation;
  handle.ref_counted = Object::cast_to<RefCounted>(object) != nullptr;
  handle.js_owned = js_owned;
  retain_ref_counted_object(object, handle);

  const uint64_t handle_slot = next_handle_slot;
  next_handle_slot += 1;
  next_generation += 1;
  handle.handle = encode_handle(handle_slot, handle.generation);
  handles.insert(handle_slot, handle);
  return encode_handle(handle_slot, handle.generation);
}

uint64_t JsBradgeTypedHandleStore::bind_ref_counted_object_ptr(RefCounted *object, uint32_t class_id, bool js_owned) {
  return bind_object(object, class_id, js_owned);
}

JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve(uint64_t handle_id, uint32_t expected_class_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr) {
    return nullptr;
  }

  if (expected_generation != 0 && handle->generation != expected_generation) {
    return nullptr;
  }

  Object *object = ObjectDB::get_instance(static_cast<uint64_t>(handle->object_id));
  if (object == nullptr) {
    handle->native_ptr = nullptr;
    return nullptr;
  }

  if (expected_class_id != 0 && handle->class_id != expected_class_id) {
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

bool JsBradgeTypedHandleStore::release(uint64_t handle_id) {
  const uint64_t slot = handle_slot(handle_id);
  const uint32_t expected_generation = handle_generation(handle_id);
  JsBradgeTypedObjectHandle *handle = handles.getptr(slot);
  if (handle == nullptr) {
    return false;
  }
  if (expected_generation != 0 && handle->generation != expected_generation) {
    return false;
  }

  release_ref_counted_object(*handle);
  handle->generation += 1;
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

void JsBradgeTypedHandleStore::clear() {
  Vector<uint64_t> handle_slots;
  for (const KeyValue<uint64_t, JsBradgeTypedObjectHandle> &item : handles) {
    handle_slots.push_back(item.key);
  }
  for (int64_t index = 0; index < static_cast<int64_t>(handle_slots.size()); index += 1) {
    JsBradgeTypedObjectHandle *handle = handles.getptr(handle_slots[index]);
    if (handle != nullptr) {
      release_ref_counted_object(*handle);
    }
    handles.erase(handle_slots[index]);
  }
}

uint64_t JsBradgeTypedHandleStore::encode_handle(uint64_t slot_id, uint32_t generation) {
  return (uint64_t(generation) << 32) | (slot_id & 0xffffffffULL);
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
    default:
      return "JSB_UNKNOWN_TYPED_ERROR";
  }
}

void JsBradgeTypedHandleStore::retain_ref_counted_object(Object *object, JsBradgeTypedObjectHandle &handle) const {
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted == nullptr) {
    return;
  }
  ref_counted->reference();
  handle.retained_value = object;
}

void JsBradgeTypedHandleStore::release_ref_counted_object(const JsBradgeTypedObjectHandle &handle) const {
  if (!handle.ref_counted || !handle.object_id.is_valid()) {
    return;
  }
  Object *object = ObjectDB::get_instance(static_cast<uint64_t>(handle.object_id));
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr && ref_counted->unreference()) {
    memdelete(ref_counted);
  }
}

} // namespace godot
