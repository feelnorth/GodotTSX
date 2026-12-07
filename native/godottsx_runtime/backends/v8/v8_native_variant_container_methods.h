#pragma once

#include "../../core/godottsx_build_config.h"
#include "../../core/godottsx_typed_binding_registry.h"

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>

namespace godot {

struct V8NativeVariantWrapperState;

#if GODOTTSX_ENABLE_TEST_PROBES
bool check_v8_packed_string_input_for_test(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::String> value,
    const String &expected);
#endif

bool install_v8_native_variant_container_methods(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::ObjectTemplate> object_template,
    Variant::Type type);

#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
Dictionary run_v8_native_variant_container_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    int stress_wrapper_count);
#endif

} // namespace godot
#endif
