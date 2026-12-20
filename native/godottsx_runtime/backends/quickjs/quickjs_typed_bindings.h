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

typedef void (*QuickJsColocatedSignalHook)(
    const char *callback_id,
    uint64_t target_obj_id,
    const char *signal_name,
    int32_t clamped_arg_count,
    bool connected);
typedef void (*QuickJsColocatedObjectDisposedHook)(uint64_t target_obj_id, bool host_destroyed);

void register_typed_godot_bindings(JSContext *ctx, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_godot_bindings(JSRuntime *runtime, GodotTSXTypedBindingRegistry *registry);
void dispose_quickjs_typed_array_intrinsics(JSContext *ctx);
Dictionary get_quickjs_variant_cell_debug_stats(JSRuntime *runtime);

void set_quickjs_colocated_signal_hook(QuickJsColocatedSignalHook hook);
void set_quickjs_colocated_object_disposed_hook(QuickJsColocatedObjectDisposedHook hook);
#if defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
using ColocatedTypedSignalTransitionSink = void (*)(
    void *user_data,
    uint64_t target_obj_id,
    const char *signal_name,
    size_t signal_name_len,
    int32_t clamped_arg_count);
void godottsx_set_colocated_typed_signal_transition_scope(
    ColocatedTypedSignalTransitionSink sink,
    void *user_data,
    ColocatedTypedSignalTransitionSink *out_prev_sink,
    void **out_prev_user_data) noexcept;
uint64_t godottsx_colocated_signal_active_epoch() noexcept;
uint64_t godottsx_colocated_signal_begin_epoch() noexcept;
void godottsx_colocated_signal_invalidate_epoch() noexcept;
uint64_t godottsx_push_colocated_typed_signal_callable_scope(uint64_t epoch_override = 0ull) noexcept;
void godottsx_pop_colocated_typed_signal_callable_scope(uint64_t prev_epoch) noexcept;
uint32_t godottsx_colocated_signal_callable_live_count() noexcept;

struct ScopedColocatedTypedSignalCallableScope {
  uint64_t prev_epoch = 0ull;
  explicit ScopedColocatedTypedSignalCallableScope(uint64_t epoch_override = 0ull) noexcept
      : prev_epoch(godottsx_push_colocated_typed_signal_callable_scope(epoch_override)) {}
  ~ScopedColocatedTypedSignalCallableScope() noexcept {
    godottsx_pop_colocated_typed_signal_callable_scope(prev_epoch);
  }
  ScopedColocatedTypedSignalCallableScope(const ScopedColocatedTypedSignalCallableScope &) = delete;
  ScopedColocatedTypedSignalCallableScope &operator=(const ScopedColocatedTypedSignalCallableScope &) = delete;
};
#endif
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

// Side-effect-free inspection of direct native QuickJsTypedGodotObject instances:
// never invokes JS getters or Proxy traps, and verifies the underlying Godot Object* is still live.
bool quickjs_peek_direct_typed_godot_object(
    JSValueConst value,
    uint32_t &out_class_id,
    uint64_t &out_handle);

// Side-effect-free verification that a live prototype property accessor matches either the
// pristine generated SDK accessor or the exact trusted A2 C fast accessor installed over it
// (also verifying the saved A2 fallback still equals the pristine SDK accessor).
bool quickjs_is_trusted_fast_prop_accessor(
    JSContext *ctx,
    JSValueConst declaring_proto,
    const char *prop_name,
    JSValueConst live_getter,
    JSValueConst live_setter,
    JSValueConst expected_orig_getter,
    JSValueConst expected_orig_setter,
    bool require_setter);

} // namespace godot
