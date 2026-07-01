#pragma once

#include "jsbradge_typed_return.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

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
  uint64_t handle = 0;
  ObjectID object_id;
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  uint32_t generation = 0;
  Variant retained_value;
  bool ref_counted = false;
  bool js_owned = false;
};

struct JsBradgeTypedCallResult {
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  String message;
  JsBradgeTypedReturnValue value;
};

typedef JsBradgeTypedError (*JsBradgeTypedSignalConnector)(
    void *user_data,
    Object *target,
    const StringName &signal_name,
    const String &callback_id,
    int64_t argument_count,
    String &out_message);

class JsBradgeTypedHandleStore {
public:
  JsBradgeTypedHandleStore() = default;
  ~JsBradgeTypedHandleStore();

  void set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data);
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned);
  template <typename T>
  uint64_t bind_ref_counted_object(const Ref<T> &ref, uint32_t class_id, bool js_owned = false) {
    return bind_ref_counted_object_ptr(ref.ptr(), class_id, js_owned);
  }
  JsBradgeTypedObjectHandle *resolve(uint64_t handle_id, uint32_t expected_class_id);
  JsBradgeTypedObjectHandle *resolve_object(uint64_t handle_id, uint32_t expected_class_id);
  bool release(uint64_t handle_id);
  JsBradgeTypedCallResult connect_signal(
      Object *target,
      const StringName &signal_name,
      const String &callback_id,
      int64_t argument_count = -1) const;
  void clear();
  static uint64_t encode_handle(uint64_t slot_id, uint32_t generation);
  static uint64_t handle_slot(uint64_t handle_id);
  static uint32_t handle_generation(uint64_t handle_id);
  static String error_message(JsBradgeTypedError error);

private:
  uint64_t bind_ref_counted_object_ptr(RefCounted *object, uint32_t class_id, bool js_owned);
  void retain_ref_counted_object(Object *object, JsBradgeTypedObjectHandle &handle) const;
  void release_ref_counted_object(const JsBradgeTypedObjectHandle &handle) const;

  HashMap<uint64_t, JsBradgeTypedObjectHandle> handles;
  uint64_t next_handle_slot = 1;
  uint32_t next_generation = 1;
  JsBradgeTypedSignalConnector signal_connector = nullptr;
  void *signal_connector_user_data = nullptr;
};

} // namespace godot
