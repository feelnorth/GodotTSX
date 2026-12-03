#pragma once

#include "../../core/jsbradge_build_config.h"
#include "../../core/jsbradge_typed_binding_registry.h"
#include "../../core/jsbradge_native_input_slot.h"
#include "v8_typed_object_arena.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector4.hpp>

#include <cstddef>
#include <cstdint>

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#include <v8-fast-api-calls.h>
#endif

namespace godot {

struct V8NativeVariantWrapperState;

bool register_typed_godot_bindings(
    void *isolate,
    void *context,
    JsBradgeTypedBindingRegistry *registry,
    V8NativeVariantWrapperState *native_variant_wrapper_state,
    V8TypedObjectArena *typed_object_arena,
    String *out_diagnostic);
bool dispose_v8_typed_godot_bindings(
    JsBradgeTypedBindingRegistry *registry,
    V8TypedObjectArena *typed_object_arena);
bool dispose_v8_function_callables(
    JsBradgeTypedBindingRegistry *registry);
bool drain_v8_function_callable_cleanup(
    JsBradgeTypedBindingRegistry *registry);
#if defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED
extern std::atomic<uint64_t> g_v8_function_callable_pending_cleanup_count;
extern std::atomic<bool> g_v8_function_callable_needs_prune;
#endif
inline bool has_pending_v8_function_callable_cleanup() noexcept {
#if defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED
  return g_v8_function_callable_pending_cleanup_count.load(std::memory_order_acquire) != 0 ||
      g_v8_function_callable_needs_prune.load(std::memory_order_acquire);
#elif defined(JSBRADGE_WITH_V8)
  return true;
#else
  return false;
#endif
}
#if JSBRADGE_ENABLE_TEST_PROBES
Dictionary run_v8_runtime_function_callable_dispose_probe();
Dictionary run_v8_native_variant_cross_runtime_typed_call_probe(
    void *source_isolate,
    void *source_context,
    JsBradgeTypedBindingRegistry *source_registry,
    void *target_isolate,
    void *target_context,
    JsBradgeTypedBindingRegistry *target_registry);
Dictionary run_v8_typed_object_arena_probe(
    void *target_isolate,
    void *target_context,
    JsBradgeTypedBindingRegistry *target_registry,
    V8TypedObjectArena *target_arena,
    void *other_isolate,
    void *other_context,
    JsBradgeTypedBindingRegistry *other_registry,
    V8TypedObjectArena *other_arena,
    Object *signal_reconnect_target = nullptr);
#endif
#if JSBRADGE_ENABLE_TEST_PROBES || defined(DEBUG_ENABLED)
Dictionary run_v8_typed_binding_registration_failure_probe(
    void *target_isolate,
    JsBradgeTypedBindingRegistry *target_registry);
#endif

#if defined(JSBRADGE_WITH_V8)
inline constexpr size_t JSBRADGE_VARIANT_INPUT_MAX_DEPTH = 64;
inline constexpr size_t JSBRADGE_VARIANT_INPUT_MAX_NODES = 4096;

// Required-Object callbacks retain canonical token/ABA checks for every
// shape. This policy only selects an equivalent post-call state observation
// for a validated JS-created Node argument.
enum class V8RequiredObjectPostCallStatePolicy : uint8_t {
  NONE = 0,
  NODE_NATIVE_STATE_PROJECTION = 1,
};

enum class V8ScalarConversionStatus : uint8_t {
  NOT_SCALAR = 0,
  CONVERTED,
  ERROR,
};

void dispatch_v8_generated_required_object_method(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> object_argument,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectObjectMethodThunk direct_thunk,
    V8RequiredObjectPostCallStatePolicy post_call_policy =
        V8RequiredObjectPostCallStatePolicy::NONE);
bool dispatch_v8_generated_zero_arg_bool_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectBoolScalarThunk direct_thunk);
int64_t dispatch_v8_generated_zero_arg_int_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectIntScalarThunk direct_thunk);
double dispatch_v8_generated_zero_arg_float_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectFloatScalarThunk direct_thunk);
#if JSBRADGE_NATIVE_CALL_SPEED
void dispatch_v8_generated_zero_arg_bool_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    JsBradgeTypedDirectBoolScalarThunk direct_thunk);
void dispatch_v8_generated_zero_arg_int_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    JsBradgeTypedDirectIntScalarThunk direct_thunk);
void dispatch_v8_generated_zero_arg_float_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    JsBradgeTypedDirectFloatScalarThunk direct_thunk);
#endif
void dispatch_v8_generated_bool_arg_void_method(
    v8::Local<v8::Object> receiver,
    bool value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectBoolArgVoidMethodThunk direct_thunk);
void dispatch_v8_generated_int_arg_void_method(
    v8::Local<v8::Object> receiver,
    int64_t value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectIntArgVoidMethodThunk direct_thunk);
void dispatch_v8_generated_float_arg_void_method(
    v8::Local<v8::Object> receiver,
    double value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectFloatArgVoidMethodThunk direct_thunk);
void dispatch_v8_generated_fixed_vararg_string_name_void_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsVoidMethodThunk direct_thunk);
void dispatch_v8_generated_fixed_vararg_string_name_int_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk);
void dispatch_v8_generated_raw_args_void_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsVoidMethodThunk direct_thunk);
bool dispatch_v8_generated_raw_args_bool_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk);
int64_t dispatch_v8_generated_raw_args_int_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk);
double dispatch_v8_generated_raw_args_float_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk);

V8ScalarConversionStatus try_v8_scalar_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Variant &out_value);
using V8NativeVariantInput = JsBradgeNativeInputSlot<Variant>;
bool v8_value_to_godot_variant_input(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    V8NativeVariantInput &out_value);
bool try_godot_scalar_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    v8::Local<v8::Value> &out_value);
bool v8_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value);
v8::MaybeLocal<v8::Value> godot_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value);
v8::MaybeLocal<v8::Value> godot_typed_return_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value);
v8::MaybeLocal<v8::Value> materialize_v8_backend_typed_object_payload(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value);
bool decode_v8_typed_vector2(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector2 &out_value);
bool decode_v8_typed_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector3 &out_value);
bool decode_v8_typed_vector4(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector4 &out_value);
bool decode_v8_typed_color(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Color &out_value);
v8::MaybeLocal<v8::Value> encode_v8_typed_vector2(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector2 &value);
v8::MaybeLocal<v8::Value> encode_v8_typed_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector3 &value);
v8::MaybeLocal<v8::Value> encode_v8_typed_vector4(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector4 &value);
v8::MaybeLocal<v8::Value> encode_v8_typed_color(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Color &value);
#endif

} // namespace godot
