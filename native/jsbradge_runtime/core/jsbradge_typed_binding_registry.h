#pragma once

#include "jsbradge_typed_handles.h"
#include "jsbradge_typed_value_codec.h"

#include <godot_cpp/templates/hash_map.hpp>

#include <cstdint>

namespace godot {

typedef JsBradgeTypedCallResult (*JsBradgeTypedMethodThunk)(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

class JsBradgeTypedBindingRegistry {
public:
  void register_typed_method(uint32_t class_id, uint32_t method_id, JsBradgeTypedMethodThunk thunk);
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned = false);
  bool release_object(uint64_t object_handle);
  JsBradgeTypedCallResult call_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);

private:
  JsBradgeTypedHandleStore handle_store;
  HashMap<uint64_t, JsBradgeTypedMethodThunk> methods;
  uint64_t key(uint32_t class_id, uint32_t method_id) const;
};

} // namespace godot
