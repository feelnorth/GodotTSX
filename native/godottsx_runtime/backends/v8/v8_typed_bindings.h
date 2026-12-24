#pragma once

#include "../../core/godottsx_build_config.h"
#include "../../core/godottsx_typed_binding_registry.h"
#include "../../core/godottsx_native_input_slot.h"
#include "v8_typed_object_arena.h"

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector4.hpp>

#include <cstddef>
#include <cstdint>

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#include <v8-fast-api-calls.h>
#endif

namespace godot {

struct V8NativeVariantWrapperState;

bool register_typed_godot_bindings(
    void *isolate,
    void *context,
    GodotTSXTypedBindingRegistry *registry,
    V8NativeVariantWrapperState *native_variant_wrapper_state,
    V8TypedObjectArena *typed_object_arena,
    String *out_diagnostic);
bool dispose_v8_typed_godot_bindings(
    GodotTSXTypedBindingRegistry *registry,
    V8TypedObjectArena *typed_object_arena);
bool dispose_v8_function_callables(
    GodotTSXTypedBindingRegistry *registry);
bool drain_v8_function_callable_cleanup(
    GodotTSXTypedBindingRegistry *registry);
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED
extern std::atomic<uint64_t> g_v8_function_callable_pending_cleanup_count;
extern std::atomic<bool> g_v8_function_callable_needs_prune;
#endif
inline bool has_pending_v8_function_callable_cleanup() noexcept {
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED
  return g_v8_function_callable_pending_cleanup_count.load(std::memory_order_acquire) != 0 ||
      g_v8_function_callable_needs_prune.load(std::memory_order_acquire);
#elif defined(GODOTTSX_WITH_V8)
  return true;
#else
  return false;
#endif
}
#if GODOTTSX_ENABLE_TEST_PROBES
Dictionary run_v8_runtime_function_callable_dispose_probe();
Dictionary run_v8_native_variant_cross_runtime_typed_call_probe(
    void *source_isolate,
    void *source_context,
    GodotTSXTypedBindingRegistry *source_registry,
    void *target_isolate,
    void *target_context,
    GodotTSXTypedBindingRegistry *target_registry);
Dictionary run_v8_typed_object_arena_probe(
    void *target_isolate,
    void *target_context,
    GodotTSXTypedBindingRegistry *target_registry,
    V8TypedObjectArena *target_arena,
    void *other_isolate,
    void *other_context,
    GodotTSXTypedBindingRegistry *other_registry,
    V8TypedObjectArena *other_arena,
    Object *signal_reconnect_target = nullptr);
#endif
#if GODOTTSX_ENABLE_TEST_PROBES || defined(DEBUG_ENABLED)
Dictionary run_v8_typed_binding_registration_failure_probe(
    void *target_isolate,
    GodotTSXTypedBindingRegistry *target_registry);
#endif

#if defined(GODOTTSX_WITH_V8)
inline constexpr size_t GODOTTSX_VARIANT_INPUT_MAX_DEPTH = 64;
inline constexpr size_t GODOTTSX_VARIANT_INPUT_MAX_NODES = 4096;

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
    GodotTSXTypedDirectObjectMethodThunk direct_thunk,
    V8RequiredObjectPostCallStatePolicy post_call_policy =
        V8RequiredObjectPostCallStatePolicy::NONE,
    v8::Isolate *isolate = nullptr);
bool dispatch_v8_generated_zero_arg_bool_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectBoolScalarThunk direct_thunk,
    v8::Isolate *isolate = nullptr,
    const void *pre_resolved_ptrcall = nullptr,
    const void *const *default_arguments = nullptr,
    bool audited_effect_free_getter = false);
int64_t dispatch_v8_generated_zero_arg_int_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectIntScalarThunk direct_thunk,
    v8::Isolate *isolate = nullptr,
    const void *pre_resolved_ptrcall = nullptr,
    const void *const *default_arguments = nullptr,
    bool audited_effect_free_getter = false);
double dispatch_v8_generated_zero_arg_float_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectFloatScalarThunk direct_thunk,
    v8::Isolate *isolate = nullptr,
    const void *pre_resolved_ptrcall = nullptr,
    const void *const *default_arguments = nullptr,
    bool audited_effect_free_getter = false);
#if GODOTTSX_NATIVE_CALL_SPEED
void dispatch_v8_generated_zero_arg_bool_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedDirectBoolScalarThunk direct_thunk);
void dispatch_v8_generated_zero_arg_int_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedDirectIntScalarThunk direct_thunk);
void dispatch_v8_generated_zero_arg_float_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    uint32_t method_id,
    GodotTSXTypedDirectFloatScalarThunk direct_thunk);
#endif
void dispatch_v8_generated_bool_arg_void_method(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> js_value,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectBoolArgVoidMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr,
    const void *pre_resolved_ptrcall = nullptr);
void dispatch_v8_generated_int_arg_void_method(
    v8::Local<v8::Object> receiver,
    int64_t value,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectIntArgVoidMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);
void dispatch_v8_generated_float_arg_void_method(
    v8::Local<v8::Object> receiver,
    double value,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectFloatArgVoidMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);
void dispatch_v8_generated_fixed_vararg_string_name_void_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsVoidMethodThunk direct_thunk);
void dispatch_v8_generated_fixed_vararg_string_name_int_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsScalarMethodThunk direct_thunk);
void dispatch_v8_generated_raw_args_void_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsVoidMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);
bool dispatch_v8_generated_raw_args_bool_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsScalarMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);
int64_t dispatch_v8_generated_raw_args_int_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsScalarMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);
double dispatch_v8_generated_raw_args_float_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    GodotTSXTypedDirectRawArgsScalarMethodThunk direct_thunk,
    v8::Isolate *isolate = nullptr);

bool dispatch_v8_generated_scalar_bool_property_get(
    v8::Local<v8::Object> receiver,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertyGetter scalar_getter,
    const void *pre_resolved_ptrcall = nullptr);
int64_t dispatch_v8_generated_scalar_int_property_get(
    v8::Local<v8::Object> receiver,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertyGetter scalar_getter,
    const void *pre_resolved_ptrcall = nullptr);
double dispatch_v8_generated_scalar_float_property_get(
    v8::Local<v8::Object> receiver,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertyGetter scalar_getter,
    const void *pre_resolved_ptrcall = nullptr);
void dispatch_v8_generated_scalar_bool_property_set(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> value,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertySetter scalar_setter,
    const void *pre_resolved_ptrcall = nullptr);
void dispatch_v8_generated_scalar_int_property_set(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> value,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertySetter scalar_setter,
    const void *pre_resolved_ptrcall = nullptr);
void dispatch_v8_generated_scalar_float_property_set(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> value,
    v8::Isolate *isolate,
    uint32_t declaring_class_id,
    GodotTSXTypedScalarPropertySetter scalar_setter,
    const void *pre_resolved_ptrcall = nullptr);

V8ScalarConversionStatus try_v8_scalar_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Variant &out_value);
using V8NativeVariantInput = GodotTSXNativeInputSlot<Variant>;
bool v8_value_to_godot_variant_input(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    V8NativeVariantInput &out_value);
bool try_godot_scalar_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    v8::Local<v8::Value> &out_value);
v8::Local<v8::String> exported_field_key(v8::Isolate *isolate, V8TypedObjectArena *arena, const StringName &name);
bool v8_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value);
v8::MaybeLocal<v8::Value> godot_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value);
v8::MaybeLocal<v8::Value> godot_typed_return_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const GodotTSXTypedReturnValue &value);
v8::MaybeLocal<v8::Value> materialize_v8_backend_typed_object_payload(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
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
