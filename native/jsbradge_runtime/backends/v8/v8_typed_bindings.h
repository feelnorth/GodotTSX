#pragma once

#include "../../core/jsbradge_typed_binding_registry.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/string_name.hpp>

#include <cstdint>

namespace godot {

struct V8TypedGodotObjectOpaque {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  Object *native_ptr = nullptr;
  void *owner_record = nullptr;
  StringName cached_node_name;
  bool cached_node_name_valid = false;
  bool owns_handle = false;
  bool owns_native_object = false;
};

void register_typed_godot_bindings(void *isolate, void *context, JsBradgeTypedBindingRegistry *registry);
void dispose_v8_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry);

} // namespace godot
