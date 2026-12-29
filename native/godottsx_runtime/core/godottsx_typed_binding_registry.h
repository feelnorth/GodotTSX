#pragma once

#include "godottsx_build_config.h"
#include "godottsx_native_variant_arena.h"
#include "godottsx_native_container_return_frame.h"
#include "godottsx_native_method_plan.h"
#include "godottsx_typed_handles.h"
#include "godottsx_typed_call_frame.h"
#include "godottsx_typed_value_codec.h"
#include "godottsx_variant_cell_store.h"

#include <gdextension_interface.h>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#include <cstdint>
#include <memory>
#include <vector>

namespace godot {

static constexpr int GODOTTSX_METHODBIND_PTRCALL_MAX_ARGS = 14;

class GodotTSXTypedBindingRegistry;

enum class GodotTSXTypedDisposalMode : uint8_t {
  NONE = 0,
  IMMEDIATE_FREE = 1,
  DEFERRED_QUEUE_FREE = 2,
};

enum class GodotTSXTypedMethodCallKind : uint8_t {
  INSTANCE = 0,
  SINGLETON = 1,
  STATIC = 2,
};

struct GodotTSXValidatedObject {
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  bool resolved = false;
  GodotTSXEngineObjectV1 engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
};
static_assert(sizeof(GodotTSXValidatedObject) == (sizeof(void *) == 8 ? 32 : 20));

GodotTSXEngineObjectV1 godottsx_validated_engine_object(
    const GodotTSXValidatedObject &object);
Object *godottsx_require_validated_native_ptr(
    const GodotTSXValidatedObject &object);

struct GodotTSXValidatedObjectCall {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXValidatedObject receiver;
  GodotTSXValidatedObject arguments[GODOTTSX_TYPED_MAX_ARGS];
  GodotTSXTypedMethodCallKind method_call_kind =
      GodotTSXTypedMethodCallKind::INSTANCE;
};

// Zero-argument scalar thunks never inspect argument slots. Keep this view
// separate so the V8 speed callback does not materialize the bounded carrier.
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED
struct GodotTSXValidatedScalarCall {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXValidatedObject receiver;
};
#else
// Preserve the existing thunk ABI and carrier layout in unselected profiles.
using GodotTSXValidatedScalarCall = GodotTSXValidatedObjectCall;
#endif

typedef bool (*GodotTSXTypedDirectObjectMethodThunk)(
    const GodotTSXValidatedObjectCall &validated);
typedef bool (*GodotTSXTypedDirectBoolMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    bool &out_value);
typedef bool (*GodotTSXTypedDirectIntMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    int64_t &out_value);
typedef bool (*GodotTSXTypedDirectFloatMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    double &out_value);
typedef bool (*GodotTSXTypedDirectBoolScalarThunk)(
    const GodotTSXValidatedScalarCall &validated,
    bool &out_value);
typedef bool (*GodotTSXTypedDirectIntScalarThunk)(
    const GodotTSXValidatedScalarCall &validated,
    int64_t &out_value);
typedef bool (*GodotTSXTypedDirectFloatScalarThunk)(
    const GodotTSXValidatedScalarCall &validated,
    double &out_value);
typedef bool (*GodotTSXTypedDirectBoolArgVoidMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    bool value);
typedef bool (*GodotTSXTypedDirectIntArgVoidMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    int64_t value);
typedef bool (*GodotTSXTypedDirectFloatArgVoidMethodThunk)(
    const GodotTSXValidatedObjectCall &validated,
    double value);
typedef bool (*GodotTSXTypedDirectRawArgsVoidMethodThunk)(
    const GodotTSXValidatedScalarCall &validated,
    const void **arguments);
typedef bool (*GodotTSXTypedDirectRawArgsScalarMethodThunk)(
    const GodotTSXValidatedScalarCall &validated,
    const void **arguments,
    void *return_value);

// Generated zero-argument scalar executors are shared by the Windows V8
// ordinary-callback route and the optional V8 Fast API route.  Keeping the
// kind and all three typed function-pointer slots in one POD descriptor lets
// the generator publish the route without making the callback infer a
// signature from a method id at call time.
enum class GodotTSXTypedZeroArgScalarKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct GodotTSXTypedZeroArgScalarMethod {
  GodotTSXTypedZeroArgScalarKind kind = GodotTSXTypedZeroArgScalarKind::NONE;
  GodotTSXTypedDirectBoolScalarThunk bool_thunk = nullptr;
  GodotTSXTypedDirectIntScalarThunk int_thunk = nullptr;
  GodotTSXTypedDirectFloatScalarThunk float_thunk = nullptr;
};

// Generated one-scalar-argument/void executors are shared by the optional
// V8 Fast API assets and the ordinary direct-profile callback.  The ordinary
// callback uses this descriptor only after it has performed the full receiver
// lifetime proof and scalar conversion; it must never call a Fast API helper
// directly because those helpers cannot report JS errors or hold a lease.
enum class GodotTSXTypedSingleScalarArgVoidKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct GodotTSXTypedSingleScalarArgVoidMethod {
  GodotTSXTypedSingleScalarArgVoidKind kind =
      GodotTSXTypedSingleScalarArgVoidKind::NONE;
  GodotTSXTypedDirectBoolArgVoidMethodThunk bool_thunk = nullptr;
  GodotTSXTypedDirectIntArgVoidMethodThunk int_thunk = nullptr;
  GodotTSXTypedDirectFloatArgVoidMethodThunk float_thunk = nullptr;
};

enum class GodotTSXTypedSignalOperation : uint8_t {
  CONNECT = 0,
  IS_CONNECTED = 1,
  DISCONNECT = 2,
};

typedef GodotTSXTypedCallResult (*GodotTSXTypedMethodThunk)(
    GodotTSXTypedHandleStore &store,
    const GodotTSXValidatedObjectCall &validated,
    GodotTSXTypedCallFrame &frame);

typedef GodotTSXTypedCallResult (*GodotTSXTypedPropertyThunk)(
    GodotTSXTypedHandleStore &store,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count);

enum class GodotTSXTypedScalarKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct GodotTSXTypedScalarValue {
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
};

typedef bool (*GodotTSXTypedScalarPropertyGetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    GodotTSXTypedScalarValue &out_value);
typedef bool (*GodotTSXTypedScalarPropertySetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    const GodotTSXTypedScalarValue &value);

typedef bool (*GodotTSXTypedFlatPropertyGetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    GodotTSXTypedFlatValue &out_value);
typedef bool (*GodotTSXTypedFlatPropertySetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    const GodotTSXTypedFlatValue &value);

typedef bool (*GodotTSXTypedNativeVariantPropertyGetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    Variant &out_value
#if GODOTTSX_NATIVE_CALL_SPEED
    , const GodotTSXNativeContainerReturnSeeds &return_seeds
#endif
    );
typedef bool (*GodotTSXTypedNativeVariantPropertySetter)(
    GodotTSXEngineObjectV1 engine_receiver,
    const Variant &value);

typedef GodotTSXTypedCallResult (*GodotTSXTypedSignalThunk)(
    GodotTSXTypedHandleStore &store,
    const GodotTSXValidatedObjectCall &validated,
    uint32_t signal_id,
    GodotTSXTypedSignalOperation operation,
    const GodotTSXTypedValue *args,
    int arg_count);

// V8 direct signal routes can preserve a borrowed Native Variant view in the
// call frame. The frame thunk copies the final Callable before entering Godot
// and falls back to the ordinary value thunk for all other argument shapes.
typedef GodotTSXTypedCallResult (*GodotTSXTypedSignalFrameThunk)(
    GodotTSXTypedHandleStore &store,
    const GodotTSXValidatedObjectCall &validated,
    uint32_t signal_id,
    GodotTSXTypedSignalOperation operation,
    const GodotTSXTypedCallFrame &call_frame);

typedef GodotTSXTypedCallResult (*GodotTSXTypedConstructorThunk)(GodotTSXTypedHandleStore &store);

typedef GodotTSXTypedCallResult (*GodotTSXTypedUtilityThunk)(
    GodotTSXTypedHandleStore &store,
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count);

struct GodotTSXMethodBindPtrcallBinding {
  const char *class_name = nullptr;
  const char *member_name = nullptr;
  const char *kind = nullptr;
  uint32_t class_id = 0;
  uint32_t member_id = 0;
  uint32_t argument_count = 0;
  const char *return_kind = nullptr;
  const char *signature_key = nullptr;
  uint32_t return_class_id = 0;
  uint32_t argument_class_ids[GODOTTSX_METHODBIND_PTRCALL_MAX_ARGS] = {};
  bool methodbind_resolved = false;
  GDExtensionMethodBindPtr method_bind = nullptr;
  const char *method_bind_name = nullptr;
  uint32_t method_bind_hash = 0;
  const char *getter_name = nullptr;
  uint32_t getter_hash = 0;
  GDExtensionMethodBindPtr getter_method_bind = nullptr;
  const char *setter_name = nullptr;
  uint32_t setter_hash = 0;
  GDExtensionMethodBindPtr setter_method_bind = nullptr;
  const char *resolution_error = nullptr;
  uint64_t dispatch_count = 0;
  bool has_property_index = false;
  int64_t property_index = 0;
  bool variant_call = false;
  uint32_t declaring_class_id = 0;
};

class GodotTSXTypedBindingRegistry {
public:
  GodotTSXTypedBindingRegistry();

  void register_constructor(uint32_t class_id, GodotTSXTypedConstructorThunk thunk);
  void register_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      GodotTSXTypedMethodThunk thunk,
      uint64_t packed_array_signature = 0,
      uint32_t declaring_class_id = 0,
      GodotTSXTypedDisposalMode disposal_mode = GodotTSXTypedDisposalMode::NONE,
      bool is_static = false,
      bool container_transaction = false);
  void register_native_method(uint32_t class_id, const GodotTSXNativeMethodSpec &spec);
  const GodotTSXBoundNativeMethodPlan *resolve_native_method_plan(
      uint32_t class_id, uint32_t method_id, uint32_t declaring_class_id);
  void register_typed_property_getter(
      uint32_t class_id,
      uint32_t property_id,
      GodotTSXTypedPropertyThunk thunk,
      uint32_t declaring_class_id = 0);
  void register_typed_property_setter(
      uint32_t class_id,
      uint32_t property_id,
      GodotTSXTypedPropertyThunk thunk,
      GodotTSXPackedArrayKind packed_array_kind = GodotTSXPackedArrayKind::NONE,
      uint32_t declaring_class_id = 0);
  void register_typed_signal(
      uint32_t class_id,
      uint32_t signal_id,
      GodotTSXTypedSignalThunk thunk,
      uint32_t declaring_class_id = 0);
  void register_typed_signal_frame_thunk(GodotTSXTypedSignalFrameThunk thunk);
  void register_typed_class(
      uint32_t class_id,
      uint32_t parent_class_id,
      const char *class_name);
  bool is_typed_class_compatible(uint32_t class_id, uint32_t declaring_class_id) const;
#if GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_V8_PUBLIC_TARGET
  bool is_typed_class_registered(uint32_t class_id) const {
    return class_id != 0 && typed_class_names.has(class_id);
  }
#endif
#endif
  bool is_typed_object_compatible(
      Object *object,
      uint32_t class_id,
      uint32_t declaring_class_id) const;
  bool is_typed_object_ref_counted(Object *object, uint32_t class_id) const;
  bool is_typed_object_class_consistent(Object *object, uint32_t class_id) const;
  void register_utility_function(
      uint32_t function_id,
      GodotTSXTypedUtilityThunk thunk,
      uint64_t packed_array_signature = 0);
  GodotTSXPackedArrayKind typed_method_packed_array_kind(
      uint32_t class_id,
      uint32_t method_id,
      int argument_index) const;
  uint64_t typed_method_packed_array_signature(uint32_t class_id, uint32_t method_id) const;
  bool can_fast_call_non_packed_singleton(uint32_t class_id, uint32_t method_id) const;
  GodotTSXTypedDisposalMode typed_method_disposal_mode(
      uint32_t class_id,
      uint32_t method_id) const;
  GodotTSXTypedDisposalMode typed_method_disposal_mode(uint32_t method_id) const;
  GodotTSXTypedMethodThunk resolve_typed_method_thunk(
      uint32_t class_id,
      uint32_t method_id,
      uint32_t declaring_class_id,
      GodotTSXTypedDisposalMode disposal_mode) const;
  bool resolve_typed_property_binding(
      uint32_t class_id,
      uint32_t property_id,
      GodotTSXTypedPropertyThunk &out_getter_thunk,
      GodotTSXTypedPropertyThunk &out_setter_thunk,
      uint32_t &out_declaring_class_id,
      GodotTSXPackedArrayKind &out_packed_array_kind) const;
  GodotTSXPackedArrayKind typed_property_packed_array_kind(uint32_t class_id, uint32_t property_id) const;
  GodotTSXPackedArrayKind utility_packed_array_kind(uint32_t function_id, int argument_index) const;
  uint64_t utility_packed_array_signature(uint32_t function_id) const;
#ifdef DEBUG_ENABLED
  bool test_override_typed_method_packed_array_signature(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t packed_array_signature);
  bool test_override_typed_property_packed_array_kind(
      uint32_t class_id,
      uint32_t property_id,
      uint8_t raw_kind);
#endif
  void register_methodbind_ptrcall_binding(const GodotTSXMethodBindPtrcallBinding &binding);
  bool resolve_singleton_methodbind_ptrcall(
      uint32_t class_id,
      uint32_t method_id,
      GodotTSXMethodBindPtrcallBinding &out_binding,
      GDExtensionObjectPtr &out_singleton_owner) const;
  Dictionary get_methodbind_ptrcall_report() const;
  void note_generated_method_dispatch();
  void note_generated_property_dispatch();
  _FORCE_INLINE_ void note_generated_method_dispatch_inline() noexcept {
    generated_method_dispatch_count += 1;
  }
  _FORCE_INLINE_ void note_generated_property_dispatch_inline() noexcept {
    generated_property_dispatch_count += 1;
  }
  // 仅供已经验证 receiver/session 的不可变方法计划使用；不做注册表再发现。
  GodotTSXTypedHandleStore &method_plan_handle_store();
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED && !GODOTTSX_ENABLE_TEST_PROBES
  // release 不保留空诊断的跨翻译单元调用；生产 dispatch 统计不受影响。
  void note_v8_method_plan_build() {}
  void note_v8_method_plan_dispatch() {}
#else
  void note_v8_method_plan_build();
  void note_v8_method_plan_dispatch();
#endif
  void note_native_slot_dispatch(uint32_t signature_id, bool numeric_frame_entry, uint32_t argument_slot_count);
#if GODOTTSX_ENABLE_TEST_PROBES
  void note_v8_string_input(bool direct) {
    last_v8_string_input_was_direct = direct;
    if (direct) ++v8_string_input_direct_count;
    else ++v8_string_input_legacy_count;
  }
  bool last_v8_string_input_was_direct_for_test() const {
    return last_v8_string_input_was_direct;
  }
  void note_v8_native_full_callback() { ++v8_native_full_callback_count; }
  void note_v8_direct_zero_arg_scalar_dispatch() { ++v8_direct_zero_arg_scalar_dispatch_count; }
  void note_v8_direct_single_scalar_arg_void_dispatch() { ++v8_direct_single_scalar_arg_void_dispatch_count; }
  void note_v8_direct_required_object_dispatch() { ++v8_direct_required_object_dispatch_count; }
  void note_v8_direct_constructor_dispatch() { ++v8_direct_constructor_dispatch_count; }
  void note_v8_native_compatibility_decode() { ++v8_native_compatibility_decode_count; }
  void note_v8_native_host_ptrcall() { ++v8_native_host_ptrcall_count; }
#endif
  GodotTSXNativeVariantArena &native_variants();
#if GODOTTSX_NATIVE_CALL_SPEED
  const GodotTSXNativeContainerReturnSeeds &native_container_return_seeds() const {
    return native_container_return_seed_values;
  }
#endif
  const GodotTSXNativeVariantArena &native_variants() const;
  GodotTSXNativeVariantError start_native_variant_session();
  GodotTSXNativeVariantError native_variant_safepoint();
  GodotTSXNativeVariantError teardown_native_variants();
  GodotTSXVariantCellStore &variant_cells() noexcept { return variant_cell_store; }
  const GodotTSXVariantCellStore &variant_cells() const noexcept { return variant_cell_store; }
  void set_signal_connector(GodotTSXTypedSignalConnector connector, void *user_data);
  void set_signal_disconnector(GodotTSXTypedSignalDisconnector disconnector, void *user_data);
  void set_signal_query(GodotTSXTypedSignalQuery query, void *user_data);
#if GODOTTSX_ENABLE_TEST_PROBES
  void set_before_ref_release_hook_for_test(
      GodotTSXTypedBeforeRefReleaseTestHook hook,
      void *user_data);
#endif
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned = false);
  uint64_t bind_object_with_lifetime_guard(
      Object *object,
      uint32_t class_id,
      bool js_owned,
      const GodotTSXTypedObjectLifetimeGuard &lifetime_guard);
  bool attach_object_lifetime_guard(
      uint64_t object_handle,
      const GodotTSXTypedObjectLifetimeGuard &lifetime_guard);
  Object *resolve_object_ptr_for_lifetime_guard(
      uint64_t object_handle,
      uint32_t expected_class_id = 0);
  bool retain_object(uint64_t object_handle);
  bool release_object(uint64_t object_handle);
  bool release_validated_object(
      uint64_t object_handle,
      Object *validated_native_ptr,
      bool native_destroyed);
  bool dispose_object(uint64_t object_handle);
  void clear_object_handles();
  Object *resolve_object_ptr(uint64_t object_handle, uint32_t expected_class_id = 0);
  GodotTSXTypedCallResult call_constructor(uint32_t class_id);
  GodotTSXTypedCallResult call_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_singleton_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_singleton_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_static_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_static_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_cached_typed_method_v2_validated(
      GodotTSXTypedMethodThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_typed_destructive_method_validated(
      uint32_t class_id,
      uint32_t method_id,
      GodotTSXTypedDisposalMode disposal_mode,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult commit_mutations(GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_typed_property_get(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle);
  GodotTSXTypedCallResult call_typed_property_get_validated(
      uint32_t class_id,
      uint32_t property_id,
      const GodotTSXValidatedObjectCall &validated);
  GodotTSXTypedCallResult call_cached_typed_property_get_validated(
      GodotTSXTypedPropertyThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const GodotTSXValidatedObjectCall &validated);
  GodotTSXTypedCallResult call_typed_property_set(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_connect(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_property_set_validated(
      uint32_t class_id,
      uint32_t property_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_cached_typed_property_set_validated(
      GodotTSXTypedPropertyThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_utility_function(
      uint32_t function_id,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_connect_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_frame_validated(
      uint32_t class_id,
      uint32_t signal_id,
      GodotTSXTypedSignalOperation operation,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &call_frame);
  GodotTSXTypedCallResult call_typed_signal_is_connected(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_is_connected_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_disconnect(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_typed_signal_disconnect_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_utility_function_v2(
      uint32_t function_id,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_utility_function_v2_validated(
      uint32_t function_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_builtin_method(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXTypedValue &base,
      const GodotTSXTypedValue *args,
      int arg_count);
  GodotTSXTypedCallResult call_builtin_method_v2(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXTypedValue &base,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_builtin_method_v2_validated(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXTypedValue &base,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_builtin_method_v2_validated_native_base(
      uint32_t builtin_class_id,
      uint32_t method_id,
      Variant &base,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_static_builtin_method_v2(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXTypedCallFrame &frame);
  GodotTSXTypedCallResult call_static_builtin_method_v2_validated(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame);
private:
  struct TypedMethodEntry {
    union {
      GodotTSXTypedMethodThunk thunk = nullptr;
      GodotTSXBoundNativeMethodPlan *native_plan;
    };
    uint32_t declaring_class_id = 0;
    GodotTSXTypedDisposalMode disposal_mode = GodotTSXTypedDisposalMode::NONE;
    bool is_static = false;
    bool native_slot = false;
    bool container_transaction = false;
  };
  struct TypedPropertyEntry {
    GodotTSXTypedPropertyThunk thunk = nullptr;
    uint32_t declaring_class_id = 0;
  };
  struct TypedSignalEntry {
    GodotTSXTypedSignalThunk thunk = nullptr;
    GodotTSXTypedSignalFrameThunk frame_thunk = nullptr;
    uint32_t declaring_class_id = 0;
  };
  GodotTSXTypedHandleStore handle_store;
  GodotTSXNativeVariantArena native_variant_arena;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeContainerReturnSeeds native_container_return_seed_values;
#endif
  GodotTSXVariantCellStore variant_cell_store;
  HashMap<uint64_t, TypedMethodEntry> methods;
  HashMap<uint64_t, GodotTSXBoundNativeMethodPlan *> native_method_plans;
  std::vector<std::unique_ptr<GodotTSXBoundNativeMethodPlan>> native_method_plan_storage;
  HashMap<uint32_t, GodotTSXTypedDisposalMode> method_disposal_modes_by_id;
  HashMap<uint64_t, uint64_t> method_packed_array_signatures;
  HashMap<uint64_t, TypedPropertyEntry> property_getters;
  HashMap<uint64_t, TypedPropertyEntry> property_setters;
  HashMap<uint64_t, GodotTSXPackedArrayKind> property_packed_array_kinds;
  HashMap<uint64_t, TypedSignalEntry> signals;
  GodotTSXTypedSignalFrameThunk default_signal_frame_thunk = nullptr;
  HashMap<uint32_t, uint32_t> typed_class_parents;
  HashMap<uint32_t, StringName> typed_class_names;
  HashMap<uint32_t, GodotTSXTypedConstructorThunk> constructors;
  HashMap<uint32_t, GodotTSXTypedUtilityThunk> utility_functions;
  HashMap<uint32_t, uint64_t> utility_packed_array_signatures;
  HashMap<String, GodotTSXMethodBindPtrcallBinding> methodbind_ptrcall_bindings;
  HashMap<uint32_t, String> methodbind_method_bindings_by_member_id;
  HashMap<uint32_t, String> methodbind_property_bindings_by_member_id;
  uint64_t method_ptrcall_dispatch_count = 0;
  uint64_t property_ptrcall_dispatch_count = 0;
  uint64_t method_bind_call_dispatch_count = 0;
  uint64_t generated_method_dispatch_count = 0;
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t v8_method_plan_build_count = 0;
  uint64_t v8_method_plan_dispatch_count = 0;
  uint64_t legacy_cached_adapter_call_count = 0;
  uint64_t native_slot_dispatch_count = 0;
  uint64_t v8_native_full_callback_count = 0;
  uint64_t v8_direct_zero_arg_scalar_dispatch_count = 0;
  uint64_t v8_direct_single_scalar_arg_void_dispatch_count = 0;
  uint64_t v8_direct_required_object_dispatch_count = 0;
  uint64_t v8_direct_constructor_dispatch_count = 0;
  uint64_t v8_native_compatibility_decode_count = 0;
  uint64_t v8_native_host_ptrcall_count = 0;
  uint64_t v8_string_input_direct_count = 0;
  uint64_t v8_string_input_legacy_count = 0;
  bool last_v8_string_input_was_direct = false;
  uint64_t native_slot_speed_dispatch_count = 0;
  uint64_t native_slot_argument_storage_count = 0;
  uint64_t native_slot_frame_dispatch_count = 0;
  HashMap<uint32_t, uint64_t> native_slot_signature_dispatch_counts;
#endif
  uint64_t generated_property_dispatch_count = 0;
  uint64_t ptrcall_dispatch_miss_count = 0;
  bool resolve_methodbind_ptrcall_binding(GodotTSXMethodBindPtrcallBinding &binding) const;
  bool validate_mutation_batch(const GodotTSXTypedCallFrame &frame, GodotTSXTypedCallResult &out_error) const;
  bool commit_mutation_batch(const GodotTSXTypedCallFrame &frame, GodotTSXTypedCallResult &out_error);
  bool try_call_methodbind_ptrcall_method(
      uint32_t class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame,
      GodotTSXTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_get(
      uint32_t class_id,
      uint32_t property_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_set(
      uint32_t class_id,
      uint32_t property_id,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedValue *args,
      int arg_count,
      GodotTSXTypedCallResult &out_result);
  bool make_validated_call_from_handles(
      uint32_t class_id,
      uint64_t object_handle,
      const GodotTSXTypedValue *args,
      int arg_count,
      GodotTSXValidatedObjectCall &out);
  bool validate_receiver(
      uint32_t class_id,
      uint32_t declaring_class_id,
      const GodotTSXValidatedObjectCall &validated) const;
  bool validate_singleton_receiver(
      uint32_t class_id,
      uint32_t declaring_class_id,
      const GodotTSXValidatedObjectCall &validated) const;
  GodotTSXTypedCallResult call_typed_method_v2_validated_internal(
      uint32_t class_id,
      uint32_t method_id,
      const GodotTSXValidatedObjectCall &validated,
      GodotTSXTypedCallFrame &frame,
      GodotTSXTypedMethodCallKind call_kind);
  GodotTSXTypedCallResult call_builtin_method_v2_validated_internal(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const GodotTSXTypedValue *base,
      Variant *native_base,
      const GodotTSXValidatedObjectCall &validated,
      const GodotTSXTypedCallFrame &frame,
      bool static_call);
  uint64_t key(uint32_t class_id, uint32_t method_id) const;
  GodotTSXTypedCallResult make_not_bound_error() const;
};

} // namespace godot
