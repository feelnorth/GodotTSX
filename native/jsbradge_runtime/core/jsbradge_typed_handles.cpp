#include "jsbradge_typed_handles.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/object.hpp>

namespace godot {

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

  const uint64_t handle_slot = next_handle_slot;
  next_handle_slot += 1;
  next_generation += 1;
  handles.insert(handle_slot, handle);
  return encode_handle(handle_slot, handle.generation);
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

  handle->generation += 1;
  handles.erase(slot);
  return true;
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

} // namespace godot
