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

} // namespace godot
