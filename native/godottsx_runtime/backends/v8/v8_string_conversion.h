#pragma once

#include "../../core/godottsx_build_config.h"

#if defined(GODOTTSX_WITH_V8)

#include <godot_cpp/variant/string.hpp>

#include <atomic>
#include <v8.h>

namespace godot {

// Primitive strings only; coercive Value conversion keeps its original path.
String read_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value);

v8::Local<v8::String> make_v8_string(
    v8::Isolate *isolate,
    const String &value);

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
bool is_v8_flat_internalized_short_string_fast(
    v8::Isolate *isolate,
    v8::Local<v8::String> value) noexcept;
void read_v8_primitive_string_into_fast(
    v8::Isolate *isolate,
    v8::Local<v8::String> value,
    int instance_type,
    String &out);
extern std::atomic<int> g_v8_string_shape_state_pub;
extern int g_v8_string_shape_seq_rep_tag_pub;
extern int g_v8_string_shape_not_internalized_mask_pub;
#endif

#if !GODOTTSX_SHIPPING
void get_v8_string_shape_calibration_for_diagnostics(
    int &out_state,
    int &out_cons_rep_tag,
    int &out_seq_rep_tag,
    int &out_not_internalized_mask) noexcept;
#endif

} // namespace godot

#endif
