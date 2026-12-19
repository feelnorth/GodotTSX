#pragma once

#include "../core/godottsx_typed_binding_registry.h"

namespace godot {

GodotTSXTypedCallResult web_compact_call_constructor(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id);

GodotTSXTypedCallResult web_compact_call_method(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    GodotTSXTypedCallFrame &frame,
    GodotTSXTypedMethodCallKind call_kind);

GodotTSXTypedCallResult web_compact_call_property_get(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle);

GodotTSXTypedCallResult web_compact_call_property_set(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count);

GodotTSXTypedCallResult web_compact_call_signal_connect(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count);

GodotTSXTypedCallResult web_compact_call_signal_disconnect(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count);

GodotTSXTypedCallResult web_compact_call_signal_is_connected(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count);

void web_compact_clear_cached_string_names();

static constexpr int32_t kWebFastRetNullObject = 12;
static constexpr int32_t kWebFastRetNeedSlowPath = 100;
static constexpr int32_t kWebFastRetSlowVariant = 101;

int32_t web_compact_fast_call_0(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_call_1_num(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double value,
    bool is_bool,
    bool is_int,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_call_1_str(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_call_1_vec2_void(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double x,
    double y);

int32_t web_compact_fast_call_1_vec3(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double x,
    double y,
    double z,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_call_1_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    uint32_t arg_class_id,
    uint64_t arg_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_get_prop(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id);

int32_t web_compact_fast_call_str_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len,
    uint32_t arg_class_id,
    uint64_t arg_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var);

int32_t web_compact_fast_set_bool(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    bool value);

int32_t web_compact_fast_set_number(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double value,
    bool is_int);

int32_t web_compact_fast_set_vec2(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double x,
    double y);

int32_t web_compact_fast_set_vec3(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double x,
    double y,
    double z);

int32_t web_compact_fast_set_vec4(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double a,
    double b,
    double c,
    double d,
    int32_t kind);

int32_t web_compact_fast_set_str(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len);

int32_t web_compact_fast_set_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    uint32_t arg_class_id,
    uint64_t arg_handle);

GodotTSXTypedCallResult web_compact_encode_slow_return(
    const Variant &ret,
    uint8_t return_type_tag,
    uint32_t return_class_id,
    bool object_returning_variant);

} // namespace godot
