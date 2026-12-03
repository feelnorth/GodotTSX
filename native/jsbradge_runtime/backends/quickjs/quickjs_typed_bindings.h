#pragma once

#include "../../core/jsbradge_typed_binding_registry.h"

extern "C" {
#include "quickjs.h"
}

#include <cstdint>

namespace godot {

struct QuickJsTypedGodotObjectOpaque {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  bool owns_handle = false;
};

void register_typed_godot_bindings(JSContext *ctx, JsBradgeTypedBindingRegistry *registry);
void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, JsBradgeTypedBindingRegistry *registry);
void dispose_quickjs_typed_array_intrinsics(JSContext *ctx);
Dictionary get_quickjs_variant_cell_debug_stats(JSRuntime *runtime);

} // namespace godot
