#pragma once

#include "../../core/jsbradge_typed_binding_registry.h"

#include <cstdint>

namespace godot {

struct V8TypedGodotObjectOpaque {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  bool owns_handle = false;
};

void register_typed_godot_bindings(void *isolate, void *context, JsBradgeTypedBindingRegistry *registry);
void dispose_v8_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry);

} // namespace godot
