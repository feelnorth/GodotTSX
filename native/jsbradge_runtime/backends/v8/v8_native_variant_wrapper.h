#pragma once

#include "../../core/jsbradge_typed_binding_registry.h"

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>

#ifndef JSBRADGE_NATIVE_VARIANT_VALUE_FAST
#define JSBRADGE_NATIVE_VARIANT_VALUE_FAST 0
#endif

namespace godot {

struct V8NativeVariantWrapperState;
static constexpr Variant::Type V8_NATIVE_VARIANT_ANY_TYPE = Variant::VARIANT_MAX;

V8NativeVariantWrapperState *create_v8_native_variant_wrapper_state(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry);
void dispose_v8_native_variant_wrapper_state(V8NativeVariantWrapperState *state);
JsBradgeTypedBindingRegistry *get_v8_native_variant_wrapper_registry(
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
    JsBradgeTypedBindingRegistry *registry,
    Variant value);

bool is_v8_native_variant_wrapper(v8::Local<v8::Object> object);

JsBradgeNativeVariantRecord *require_v8_native_variant(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
JsBradgeNativeVariantRecord *require_v8_native_variant_callback(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
JsBradgeNativeVariantRecord *require_trusted_v8_native_variant_callback(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);

#ifdef DEBUG_ENABLED
Dictionary run_v8_native_variant_lifetime_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry);
Dictionary prepare_v8_native_variant_teardown_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    int wrapper_count);
#endif

} // namespace godot
#endif
