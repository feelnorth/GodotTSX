#pragma once

#include "../core/jsbradge_typed_binding_registry.h"

namespace godot {

JsBradgeTypedCallResult web_compact_call_constructor(
    JsBradgeTypedBindingRegistry &registry,
    uint32_t class_id);

JsBradgeTypedCallResult web_compact_call_method(
    JsBradgeTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    JsBradgeTypedCallFrame &frame,
    JsBradgeTypedMethodCallKind call_kind);

JsBradgeTypedCallResult web_compact_call_property_get(
    JsBradgeTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle);

JsBradgeTypedCallResult web_compact_call_property_set(
    JsBradgeTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult web_compact_call_signal_connect(
    JsBradgeTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

} // namespace godot
