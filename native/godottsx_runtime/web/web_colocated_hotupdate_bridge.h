#pragma once

#include <cstdint>

namespace godot {

class GodotTSXRuntime;
class Object;
class String;
class Variant;

// Implemented in core/godottsx_runtime.cpp for colocated signal argument bridging.
uint32_t godottsx_web_colocated_get_runtime_id(const GodotTSXRuntime *runtime);
uint64_t godottsx_web_colocated_acquire_signal_object_handle(
    GodotTSXRuntime *runtime,
    Object *object,
    uint32_t *out_class_id,
    bool *out_is_ref_counted);
void godottsx_web_colocated_release_signal_ref_handle(
    GodotTSXRuntime *runtime,
    uint64_t handle);

// Implemented in native/godottsx_hotupdate_vm/hotupdate_dual_vm.cpp when
// GODOTTSX_COLOCATED_HOTUPDATE_VM is enabled.
bool godottsx_web_colocated_has_signal_handlers() noexcept;
bool godottsx_web_colocated_try_dispatch_signal(
    GodotTSXRuntime *runtime,
    const String &callback_id,
    const String &signal_name,
    const Variant *const *arg_ptrs,
    int64_t arg_count);

bool godottsx_web_colocated_try_direct_start(
    const void *instance_ptr,
    const char *class_name_utf8,
    int32_t class_name_len,
    uint32_t typed_class_id,
    uint64_t typed_object_handle);
bool godottsx_web_colocated_try_direct_tick(
    const void *instance_ptr,
    int32_t method_id,
    double delta);
bool godottsx_web_colocated_try_direct_enter_tree(const void *instance_ptr);
bool godottsx_web_colocated_try_direct_exit_tree(const void *instance_ptr);
void godottsx_web_colocated_direct_destroy(const void *instance_ptr);

} // namespace godot
