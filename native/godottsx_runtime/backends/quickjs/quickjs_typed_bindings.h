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

typedef void (*QuickJsColocatedSignalHook)(const char *callback_id, bool connected);

void register_typed_godot_bindings(JSContext *ctx, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_array_intrinsics(JSContext *ctx);
Dictionary get_quickjs_variant_cell_debug_stats(JSRuntime *runtime);

void set_quickjs_colocated_signal_hook(QuickJsColocatedSignalHook hook);
JSValue quickjs_make_typed_godot_object_wrapper(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle);
JSValue quickjs_variant_to_js_value(
    JSContext *ctx,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value);
bool quickjs_extract_typed_godot_object_handle(
    JSContext *ctx,
    JSValueConst value,
    uint32_t &out_class_id,
    uint64_t &out_object_handle);

} // namespace godot
