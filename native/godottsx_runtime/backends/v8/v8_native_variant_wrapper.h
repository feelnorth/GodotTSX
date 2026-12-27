#pragma once

#include "../../core/godottsx_typed_binding_registry.h"

#if defined(GODOTTSX_WITH_V8)
#include <atomic>
#include <v8.h>

#ifndef GODOTTSX_NATIVE_VARIANT_VALUE_FAST
#define GODOTTSX_NATIVE_VARIANT_VALUE_FAST 0
#endif

namespace godot {

struct V8NativeVariantWrapperState;
static constexpr Variant::Type V8_NATIVE_VARIANT_ANY_TYPE = Variant::VARIANT_MAX;

V8NativeVariantWrapperState *create_v8_native_variant_wrapper_state(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry);
void dispose_v8_native_variant_wrapper_state(V8NativeVariantWrapperState *state);
GodotTSXTypedBindingRegistry *get_v8_native_variant_wrapper_registry(
    V8NativeVariantWrapperState *state);
inline bool has_allocated_v8_native_variant_wrappers(
    const V8NativeVariantWrapperState *state) noexcept {
  return state != nullptr && *reinterpret_cast<const bool *>(state);
}
bool install_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);
bool uninstall_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);

void v8_native_variant_dispose_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args);

v8::MaybeLocal<v8::Object> make_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    Variant value);

bool is_v8_native_variant_wrapper(v8::Local<v8::Object> object);

GodotTSXNativeVariantRecord *require_v8_native_variant(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
GodotTSXNativeVariantRecord *require_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
GodotTSXNativeVariantRecord *require_trusted_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);

#ifdef DEBUG_ENABLED
Dictionary run_v8_native_variant_lifetime_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry);
Dictionary prepare_v8_native_variant_teardown_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    int wrapper_count);
#endif

#if !GODOTTSX_SHIPPING
void get_v8_external_layout_calibration_for_diagnostics(
    int &out_state,
    int &out_instance_type,
    int &out_value_offset) noexcept;
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
extern std::atomic<int> g_v8_nv_bigint_instance_type;
#endif

} // namespace godot
#endif
