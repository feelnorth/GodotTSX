#ifndef GODOTTSX_WEB_DIRECT_LIFECYCLE_H
#define GODOTTSX_WEB_DIRECT_LIFECYCLE_H

#include <godot_cpp/variant/string.hpp>

#include <cstdint>

namespace godot {

void godottsx_web_bind_instance_slot(const void *instance_ptr, const String &handle);
void godottsx_web_unbind_instance_slot(const void *instance_ptr);
bool godottsx_web_try_direct_tick(const void *instance_ptr, int32_t method_id, double delta);
bool godottsx_web_try_direct_start(
    const void *instance_ptr,
    const String &handle,
    const String &class_name,
    uint32_t typed_class_id,
    uint64_t typed_object_handle);
bool godottsx_web_try_direct_enter_tree(const void *instance_ptr);
bool godottsx_web_try_direct_exit_tree(const void *instance_ptr);
void godottsx_web_direct_destroy(const void *instance_ptr);
bool godottsx_web_emit_event_utf8(const char *utf8_ptr, int32_t utf8_len);
bool godottsx_web_can_emit_signal_bin();
int32_t godottsx_web_emit_signal_bin(const uint8_t *bin_ptr, int32_t bin_len);

} // namespace godot

#endif
