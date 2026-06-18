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

  const uint64_t handle_id = next_handle_id;
  next_handle_id += 1;
  next_generation += 1;
  handles.insert(handle_id, handle);
  return handle_id;
}

JsBradgeTypedObjectHandle *JsBradgeTypedHandleStore::resolve(uint64_t handle_id, uint32_t expected_class_id) {
  JsBradgeTypedObjectHandle *handle = handles.getptr(handle_id);
  if (handle == nullptr) {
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
  JsBradgeTypedObjectHandle *handle = handles.getptr(handle_id);
  if (handle == nullptr) {
    return false;
  }

  handle->generation += 1;
  handles.erase(handle_id);
  return true;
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
