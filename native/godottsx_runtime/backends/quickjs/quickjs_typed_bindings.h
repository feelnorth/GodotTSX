#pragma once

#include "../../core/godottsx_typed_binding_registry.h"

extern "C" {
#include "quickjs.h"
}

#include <cstdint>

namespace godot {

struct QuickJsTypedGodotObjectOpaque {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  bool owns_handle = false;
};

void register_typed_godot_bindings(JSContext *ctx, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_array_intrinsics(JSContext *ctx);
Dictionary get_quickjs_variant_cell_debug_stats(JSRuntime *runtime);

} // namespace godot
