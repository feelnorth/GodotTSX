#pragma once

#include "jsbradge_typed_return.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/string.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgeTypedError {
  OK = 0,
  JSB_OBJECT_DISPOSED,
  JSB_TYPE_MISMATCH,
  JSB_METHOD_NOT_BOUND,
  JSB_PROPERTY_NOT_BOUND,
};

struct JsBradgeTypedObjectHandle {
  ObjectID object_id;
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  // Task 4 keeps ownership flags as metadata only. Actual release policy is
  // wired by the later typed runtime owner, not by this handle store.
  bool ref_counted = false;
  bool js_owned = false;
};

struct JsBradgeTypedCallResult {
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  String message;
  JsBradgeTypedReturnValue value;
};

class JsBradgeTypedHandleStore {
public:
  JsBradgeTypedHandleStore() = default;

  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned);
  JsBradgeTypedObjectHandle *resolve(uint64_t handle_id, uint32_t expected_class_id);
  bool release(uint64_t handle_id);
  static uint64_t encode_handle(uint64_t slot_id, uint32_t generation);
  static uint64_t handle_slot(uint64_t handle_id);
  static uint32_t handle_generation(uint64_t handle_id);
  static String error_message(JsBradgeTypedError error);

private:
  HashMap<uint64_t, JsBradgeTypedObjectHandle> handles;
  uint64_t next_handle_slot = 1;
  uint32_t next_generation = 1;
};

} // namespace godot
