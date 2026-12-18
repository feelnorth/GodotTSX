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
enum class QuickJsUnwrapStatus : uint8_t {
  NOT_TYPED_OBJECT = 0,
  OK = 1,
  DISPOSED = 2,
  EXCEPTION = 3,
};

struct QuickJsPinnedTypedObject {
  JSContext *ctx = nullptr;
  JSValue kept_value = JS_UNDEFINED;
  QuickJsTypedGodotObjectOpaque *opaque = nullptr;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;

  QuickJsPinnedTypedObject() = default;
  QuickJsPinnedTypedObject(const QuickJsPinnedTypedObject &) = delete;
  QuickJsPinnedTypedObject &operator=(const QuickJsPinnedTypedObject &) = delete;
  QuickJsPinnedTypedObject(QuickJsPinnedTypedObject &&other) noexcept
      : ctx(other.ctx),
        kept_value(other.kept_value),
        opaque(other.opaque),
        class_id(other.class_id),
        object_handle(other.object_handle) {
    other.ctx = nullptr;
    other.kept_value = JS_UNDEFINED;
    other.opaque = nullptr;
    other.class_id = 0;
    other.object_handle = 0;
  }
  QuickJsPinnedTypedObject &operator=(QuickJsPinnedTypedObject &&other) noexcept {
    if (this != &other) {
      reset();
      ctx = other.ctx;
      kept_value = other.kept_value;
      opaque = other.opaque;
      class_id = other.class_id;
      object_handle = other.object_handle;
      other.ctx = nullptr;
      other.kept_value = JS_UNDEFINED;
      other.opaque = nullptr;
      other.class_id = 0;
      other.object_handle = 0;
    }
    return *this;
  }
  ~QuickJsPinnedTypedObject() {
    reset();
  }

  JSValue release_kept_value() noexcept {
    JSValue released = kept_value;
    ctx = nullptr;
    kept_value = JS_UNDEFINED;
    opaque = nullptr;
    class_id = 0;
    object_handle = 0;
    return released;
  }

  void reset() noexcept {
    if (ctx != nullptr && !JS_IsUndefined(kept_value)) {
      JS_FreeValue(ctx, kept_value);
    }
    ctx = nullptr;
    kept_value = JS_UNDEFINED;
    opaque = nullptr;
    class_id = 0;
    object_handle = 0;
  }
};

QuickJsUnwrapStatus quickjs_pin_typed_godot_object(
    JSContext *ctx,
    JSValueConst value,
    QuickJsPinnedTypedObject &out_pin);

} // namespace godot
