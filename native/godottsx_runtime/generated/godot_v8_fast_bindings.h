#pragma once

#include <cstdint>
#include "../core/godottsx_build_config.h"
#include "../core/godottsx_typed_binding_registry.h"

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#include <v8-fast-api-calls.h>

namespace godot {

const v8::CFunction *generated_v8_fast_method(
    uint32_t declaring_class_id,
    uint32_t method_id);
bool generated_v8_fast_scalar_int_property_getter_safe(
    uint32_t declaring_class_id,
    uint32_t property_id);
bool generated_v8_fast_scalar_property(
    uint32_t declaring_class_id,
    uint32_t property_id,
    v8::CFunction &out_getter_storage,
    v8::CFunction &out_setter_storage,
    bool &out_has_getter,
    bool &out_has_setter,
    const void **out_getter_ptrcall = nullptr,
    const void **out_setter_ptrcall = nullptr);
v8::FunctionCallback generated_v8_specialized_method_callback(
    uint32_t declaring_class_id,
    uint32_t method_id);
#if GODOTTSX_NATIVE_CALL_SPEED
bool generated_v8_zero_arg_scalar_method(
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedZeroArgScalarMethod &out);
bool generated_v8_single_scalar_arg_void_method(
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedSingleScalarArgVoidMethod &out);
v8::FunctionCallback generated_v8_zero_arg_scalar_callback(
    uint32_t declaring_class_id,
    uint32_t method_id);
#endif

} // namespace godot
#endif
