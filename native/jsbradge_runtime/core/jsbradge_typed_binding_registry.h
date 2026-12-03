#pragma once

#include "jsbradge_build_config.h"
#include "jsbradge_native_variant_arena.h"
#include "jsbradge_native_container_return_frame.h"
#include "jsbradge_native_method_plan.h"
#include "jsbradge_typed_handles.h"
#include "jsbradge_typed_call_frame.h"
#include "jsbradge_typed_value_codec.h"
#include "jsbradge_variant_cell_store.h"

#include <gdextension_interface.h>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#include <cstdint>
#include <memory>
#include <vector>

namespace godot {

static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 14;

class JsBradgeTypedBindingRegistry;

enum class JsBradgeTypedDisposalMode : uint8_t {
  NONE = 0,
  IMMEDIATE_FREE = 1,
  DEFERRED_QUEUE_FREE = 2,
};

enum class JsBradgeTypedMethodCallKind : uint8_t {
  INSTANCE = 0,
  SINGLETON = 1,
  STATIC = 2,
};

struct JsBradgeValidatedObject {
  Object *native_ptr = nullptr;
  uint32_t class_id = 0;
  bool resolved = false;
  JsBradgeEngineObjectV1 engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
};

JsBradgeEngineObjectV1 jsbradge_validated_engine_object(
    const JsBradgeValidatedObject &object);
Object *jsbradge_require_validated_native_ptr(
    const JsBradgeValidatedObject &object);

struct JsBradgeValidatedObjectCall {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  JsBradgeValidatedObject receiver;
  JsBradgeValidatedObject arguments[JSBRADGE_TYPED_MAX_ARGS];
  JsBradgeTypedMethodCallKind method_call_kind =
      JsBradgeTypedMethodCallKind::INSTANCE;
};

// Zero-argument scalar thunks never inspect argument slots. Keep this view
// separate so the V8 speed callback does not materialize the bounded carrier.
#if defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED
struct JsBradgeValidatedScalarCall {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  JsBradgeValidatedObject receiver;
};
#else
// Preserve the existing thunk ABI and carrier layout in unselected profiles.
using JsBradgeValidatedScalarCall = JsBradgeValidatedObjectCall;
#endif

typedef bool (*JsBradgeTypedDirectObjectMethodThunk)(
    const JsBradgeValidatedObjectCall &validated);
typedef bool (*JsBradgeTypedDirectBoolMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    bool &out_value);
typedef bool (*JsBradgeTypedDirectIntMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    int64_t &out_value);
typedef bool (*JsBradgeTypedDirectFloatMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    double &out_value);
typedef bool (*JsBradgeTypedDirectBoolScalarThunk)(
    const JsBradgeValidatedScalarCall &validated,
    bool &out_value);
typedef bool (*JsBradgeTypedDirectIntScalarThunk)(
    const JsBradgeValidatedScalarCall &validated,
    int64_t &out_value);
typedef bool (*JsBradgeTypedDirectFloatScalarThunk)(
    const JsBradgeValidatedScalarCall &validated,
    double &out_value);
typedef bool (*JsBradgeTypedDirectBoolArgVoidMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    bool value);
typedef bool (*JsBradgeTypedDirectIntArgVoidMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    int64_t value);
typedef bool (*JsBradgeTypedDirectFloatArgVoidMethodThunk)(
    const JsBradgeValidatedObjectCall &validated,
    double value);
typedef bool (*JsBradgeTypedDirectRawArgsVoidMethodThunk)(
    const JsBradgeValidatedScalarCall &validated,
    const void **arguments);
typedef bool (*JsBradgeTypedDirectRawArgsScalarMethodThunk)(
    const JsBradgeValidatedScalarCall &validated,
    const void **arguments,
    void *return_value);

// Generated zero-argument scalar executors are shared by the Windows V8
// ordinary-callback route and the optional V8 Fast API route.  Keeping the
// kind and all three typed function-pointer slots in one POD descriptor lets
// the generator publish the route without making the callback infer a
// signature from a method id at call time.
enum class JsBradgeTypedZeroArgScalarKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct JsBradgeTypedZeroArgScalarMethod {
  JsBradgeTypedZeroArgScalarKind kind = JsBradgeTypedZeroArgScalarKind::NONE;
  JsBradgeTypedDirectBoolScalarThunk bool_thunk = nullptr;
  JsBradgeTypedDirectIntScalarThunk int_thunk = nullptr;
  JsBradgeTypedDirectFloatScalarThunk float_thunk = nullptr;
};

// Generated one-scalar-argument/void executors are shared by the optional
// V8 Fast API assets and the ordinary direct-profile callback.  The ordinary
// callback uses this descriptor only after it has performed the full receiver
// lifetime proof and scalar conversion; it must never call a Fast API helper
// directly because those helpers cannot report JS errors or hold a lease.
enum class JsBradgeTypedSingleScalarArgVoidKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct JsBradgeTypedSingleScalarArgVoidMethod {
  JsBradgeTypedSingleScalarArgVoidKind kind =
      JsBradgeTypedSingleScalarArgVoidKind::NONE;
  JsBradgeTypedDirectBoolArgVoidMethodThunk bool_thunk = nullptr;
  JsBradgeTypedDirectIntArgVoidMethodThunk int_thunk = nullptr;
  JsBradgeTypedDirectFloatArgVoidMethodThunk float_thunk = nullptr;
};

enum class JsBradgeTypedSignalOperation : uint8_t {
  CONNECT = 0,
  IS_CONNECTED = 1,
  DISCONNECT = 2,
};

typedef JsBradgeTypedCallResult (*JsBradgeTypedMethodThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeValidatedObjectCall &validated,
    JsBradgeTypedCallFrame &frame);

typedef JsBradgeTypedCallResult (*JsBradgeTypedPropertyThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeValidatedObjectCall &validated,
    const JsBradgeTypedValue *args,
    int arg_count);

enum class JsBradgeTypedScalarKind : uint8_t {
  NONE = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
};

struct JsBradgeTypedScalarValue {
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
};

typedef bool (*JsBradgeTypedScalarPropertyGetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    JsBradgeTypedScalarValue &out_value);
typedef bool (*JsBradgeTypedScalarPropertySetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    const JsBradgeTypedScalarValue &value);

typedef bool (*JsBradgeTypedFlatPropertyGetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    JsBradgeTypedFlatValue &out_value);
typedef bool (*JsBradgeTypedFlatPropertySetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    const JsBradgeTypedFlatValue &value);

typedef bool (*JsBradgeTypedNativeVariantPropertyGetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    Variant &out_value
#if JSBRADGE_NATIVE_CALL_SPEED
    , const JsBradgeNativeContainerReturnSeeds &return_seeds
#endif
    );
typedef bool (*JsBradgeTypedNativeVariantPropertySetter)(
    JsBradgeEngineObjectV1 engine_receiver,
    const Variant &value);

typedef JsBradgeTypedCallResult (*JsBradgeTypedSignalThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeValidatedObjectCall &validated,
    uint32_t signal_id,
    JsBradgeTypedSignalOperation operation,
    const JsBradgeTypedValue *args,
    int arg_count);

// V8 direct signal routes can preserve a borrowed Native Variant view in the
// call frame. The frame thunk copies the final Callable before entering Godot
// and falls back to the ordinary value thunk for all other argument shapes.
typedef JsBradgeTypedCallResult (*JsBradgeTypedSignalFrameThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeValidatedObjectCall &validated,
    uint32_t signal_id,
    JsBradgeTypedSignalOperation operation,
    const JsBradgeTypedCallFrame &call_frame);

typedef JsBradgeTypedCallResult (*JsBradgeTypedConstructorThunk)(JsBradgeTypedHandleStore &store);

typedef JsBradgeTypedCallResult (*JsBradgeTypedUtilityThunk)(
    JsBradgeTypedHandleStore &store,
    const JsBradgeValidatedObjectCall &validated,
    const JsBradgeTypedValue *args,
    int arg_count);

struct JsBradgeMethodBindPtrcallBinding {
  const char *class_name = nullptr;
  const char *member_name = nullptr;
  const char *kind = nullptr;
  uint32_t class_id = 0;
  uint32_t member_id = 0;
  uint32_t argument_count = 0;
  const char *return_kind = nullptr;
  const char *signature_key = nullptr;
  uint32_t return_class_id = 0;
  uint32_t argument_class_ids[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS] = {};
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

class JsBradgeTypedBindingRegistry {
public:
  JsBradgeTypedBindingRegistry();

  void register_constructor(uint32_t class_id, JsBradgeTypedConstructorThunk thunk);
  void register_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      JsBradgeTypedMethodThunk thunk,
      uint64_t packed_array_signature = 0,
      uint32_t declaring_class_id = 0,
      JsBradgeTypedDisposalMode disposal_mode = JsBradgeTypedDisposalMode::NONE,
      bool is_static = false,
      bool container_transaction = false);
  void register_native_method(uint32_t class_id, const JsBradgeNativeMethodSpec &spec);
  const JsBradgeBoundNativeMethodPlan *resolve_native_method_plan(
      uint32_t class_id, uint32_t method_id, uint32_t declaring_class_id);
  void register_typed_property_getter(
      uint32_t class_id,
      uint32_t property_id,
      JsBradgeTypedPropertyThunk thunk,
      uint32_t declaring_class_id = 0);
  void register_typed_property_setter(
      uint32_t class_id,
      uint32_t property_id,
      JsBradgeTypedPropertyThunk thunk,
      JsBradgePackedArrayKind packed_array_kind = JsBradgePackedArrayKind::NONE,
      uint32_t declaring_class_id = 0);
  void register_typed_signal(
      uint32_t class_id,
      uint32_t signal_id,
      JsBradgeTypedSignalThunk thunk,
      uint32_t declaring_class_id = 0);
  void register_typed_signal_frame_thunk(JsBradgeTypedSignalFrameThunk thunk);
  void register_typed_class(
      uint32_t class_id,
      uint32_t parent_class_id,
      const char *class_name);
  bool is_typed_class_compatible(uint32_t class_id, uint32_t declaring_class_id) const;
#if JSBRADGE_NATIVE_CALL_SPEED
#if JSBRADGE_V8_PUBLIC_TARGET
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
      JsBradgeTypedUtilityThunk thunk,
      uint64_t packed_array_signature = 0);
  JsBradgePackedArrayKind typed_method_packed_array_kind(
      uint32_t class_id,
      uint32_t method_id,
      int argument_index) const;
  uint64_t typed_method_packed_array_signature(uint32_t class_id, uint32_t method_id) const;
  bool can_fast_call_non_packed_singleton(uint32_t class_id, uint32_t method_id) const;
  JsBradgeTypedDisposalMode typed_method_disposal_mode(
      uint32_t class_id,
      uint32_t method_id) const;
  JsBradgeTypedDisposalMode typed_method_disposal_mode(uint32_t method_id) const;
  JsBradgeTypedMethodThunk resolve_typed_method_thunk(
      uint32_t class_id,
      uint32_t method_id,
      uint32_t declaring_class_id,
      JsBradgeTypedDisposalMode disposal_mode) const;
  bool resolve_typed_property_binding(
      uint32_t class_id,
      uint32_t property_id,
      JsBradgeTypedPropertyThunk &out_getter_thunk,
      JsBradgeTypedPropertyThunk &out_setter_thunk,
      uint32_t &out_declaring_class_id,
      JsBradgePackedArrayKind &out_packed_array_kind) const;
  JsBradgePackedArrayKind typed_property_packed_array_kind(uint32_t class_id, uint32_t property_id) const;
  JsBradgePackedArrayKind utility_packed_array_kind(uint32_t function_id, int argument_index) const;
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
  void register_methodbind_ptrcall_binding(const JsBradgeMethodBindPtrcallBinding &binding);
  Dictionary get_methodbind_ptrcall_report() const;
  void note_generated_method_dispatch();
  void note_generated_property_dispatch();
  // 仅供已经验证 receiver/session 的不可变方法计划使用；不做注册表再发现。
  JsBradgeTypedHandleStore &method_plan_handle_store();
#if defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED && !JSBRADGE_ENABLE_TEST_PROBES
  // release 不保留空诊断的跨翻译单元调用；生产 dispatch 统计不受影响。
  void note_v8_method_plan_build() {}
  void note_v8_method_plan_dispatch() {}
#else
  void note_v8_method_plan_build();
  void note_v8_method_plan_dispatch();
#endif
  void note_native_slot_dispatch(uint32_t signature_id, bool numeric_frame_entry, uint32_t argument_slot_count);
#if JSBRADGE_ENABLE_TEST_PROBES
  void note_v8_string_input(bool direct) {
    if (direct) ++v8_string_input_direct_count;
    else ++v8_string_input_legacy_count;
  }
  void note_v8_native_full_callback() { ++v8_native_full_callback_count; }
  void note_v8_direct_zero_arg_scalar_dispatch() { ++v8_direct_zero_arg_scalar_dispatch_count; }
  void note_v8_direct_single_scalar_arg_void_dispatch() { ++v8_direct_single_scalar_arg_void_dispatch_count; }
  void note_v8_direct_required_object_dispatch() { ++v8_direct_required_object_dispatch_count; }
  void note_v8_direct_constructor_dispatch() { ++v8_direct_constructor_dispatch_count; }
  void note_v8_native_compatibility_decode() { ++v8_native_compatibility_decode_count; }
  void note_v8_native_host_ptrcall() { ++v8_native_host_ptrcall_count; }
#endif
  JsBradgeNativeVariantArena &native_variants();
#if JSBRADGE_NATIVE_CALL_SPEED
  const JsBradgeNativeContainerReturnSeeds &native_container_return_seeds() const {
    return native_container_return_seed_values;
  }
#endif
  const JsBradgeNativeVariantArena &native_variants() const;
  JsBradgeNativeVariantError start_native_variant_session();
  JsBradgeNativeVariantError native_variant_safepoint();
  JsBradgeNativeVariantError teardown_native_variants();
  JsBradgeVariantCellStore &variant_cells() noexcept { return variant_cell_store; }
  const JsBradgeVariantCellStore &variant_cells() const noexcept { return variant_cell_store; }
  void set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data);
  void set_signal_disconnector(JsBradgeTypedSignalDisconnector disconnector, void *user_data);
  void set_signal_query(JsBradgeTypedSignalQuery query, void *user_data);
#if JSBRADGE_ENABLE_TEST_PROBES
  void set_before_ref_release_hook_for_test(
      JsBradgeTypedBeforeRefReleaseTestHook hook,
      void *user_data);
#endif
  uint64_t bind_object(Object *object, uint32_t class_id, bool js_owned = false);
  uint64_t bind_object_with_lifetime_guard(
      Object *object,
      uint32_t class_id,
      bool js_owned,
      const JsBradgeTypedObjectLifetimeGuard &lifetime_guard);
  bool attach_object_lifetime_guard(
      uint64_t object_handle,
      const JsBradgeTypedObjectLifetimeGuard &lifetime_guard);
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
  JsBradgeTypedCallResult call_constructor(uint32_t class_id);
  JsBradgeTypedCallResult call_typed_method(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t object_handle,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_singleton_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_singleton_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_static_typed_method_v2(
      uint32_t class_id,
      uint32_t method_id,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_static_typed_method_v2_validated(
      uint32_t class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_cached_typed_method_v2_validated(
      JsBradgeTypedMethodThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_typed_destructive_method_validated(
      uint32_t class_id,
      uint32_t method_id,
      JsBradgeTypedDisposalMode disposal_mode,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult commit_mutations(JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_typed_property_get(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle);
  JsBradgeTypedCallResult call_typed_property_get_validated(
      uint32_t class_id,
      uint32_t property_id,
      const JsBradgeValidatedObjectCall &validated);
  JsBradgeTypedCallResult call_cached_typed_property_get_validated(
      JsBradgeTypedPropertyThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const JsBradgeValidatedObjectCall &validated);
  JsBradgeTypedCallResult call_typed_property_set(
      uint32_t class_id,
      uint32_t property_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_connect(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_property_set_validated(
      uint32_t class_id,
      uint32_t property_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_cached_typed_property_set_validated(
      JsBradgeTypedPropertyThunk thunk,
      uint32_t class_id,
      uint32_t declaring_class_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_utility_function(
      uint32_t function_id,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_connect_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_frame_validated(
      uint32_t class_id,
      uint32_t signal_id,
      JsBradgeTypedSignalOperation operation,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &call_frame);
  JsBradgeTypedCallResult call_typed_signal_is_connected(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_is_connected_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_disconnect(
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_typed_signal_disconnect_validated(
      uint32_t class_id,
      uint32_t signal_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_utility_function_v2(
      uint32_t function_id,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_utility_function_v2_validated(
      uint32_t function_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_builtin_method(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedValue &base,
      const JsBradgeTypedValue *args,
      int arg_count);
  JsBradgeTypedCallResult call_builtin_method_v2(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedValue &base,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_builtin_method_v2_validated(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedValue &base,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_builtin_method_v2_validated_native_base(
      uint32_t builtin_class_id,
      uint32_t method_id,
      Variant &base,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_static_builtin_method_v2(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedCallFrame &frame);
  JsBradgeTypedCallResult call_static_builtin_method_v2_validated(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame);
private:
  struct TypedMethodEntry {
    union {
      JsBradgeTypedMethodThunk thunk = nullptr;
      JsBradgeBoundNativeMethodPlan *native_plan;
    };
    uint32_t declaring_class_id = 0;
    JsBradgeTypedDisposalMode disposal_mode = JsBradgeTypedDisposalMode::NONE;
    bool is_static = false;
    bool native_slot = false;
    bool container_transaction = false;
  };
  struct TypedPropertyEntry {
    JsBradgeTypedPropertyThunk thunk = nullptr;
    uint32_t declaring_class_id = 0;
  };
  struct TypedSignalEntry {
    JsBradgeTypedSignalThunk thunk = nullptr;
    JsBradgeTypedSignalFrameThunk frame_thunk = nullptr;
    uint32_t declaring_class_id = 0;
  };
  JsBradgeTypedHandleStore handle_store;
  JsBradgeNativeVariantArena native_variant_arena;
#if JSBRADGE_NATIVE_CALL_SPEED
  JsBradgeNativeContainerReturnSeeds native_container_return_seed_values;
#endif
  JsBradgeVariantCellStore variant_cell_store;
  HashMap<uint64_t, TypedMethodEntry> methods;
  HashMap<uint64_t, JsBradgeBoundNativeMethodPlan *> native_method_plans;
  std::vector<std::unique_ptr<JsBradgeBoundNativeMethodPlan>> native_method_plan_storage;
  HashMap<uint32_t, JsBradgeTypedDisposalMode> method_disposal_modes_by_id;
  HashMap<uint64_t, uint64_t> method_packed_array_signatures;
  HashMap<uint64_t, TypedPropertyEntry> property_getters;
  HashMap<uint64_t, TypedPropertyEntry> property_setters;
  HashMap<uint64_t, JsBradgePackedArrayKind> property_packed_array_kinds;
  HashMap<uint64_t, TypedSignalEntry> signals;
  JsBradgeTypedSignalFrameThunk default_signal_frame_thunk = nullptr;
  HashMap<uint32_t, uint32_t> typed_class_parents;
  HashMap<uint32_t, StringName> typed_class_names;
  HashMap<uint32_t, JsBradgeTypedConstructorThunk> constructors;
  HashMap<uint32_t, JsBradgeTypedUtilityThunk> utility_functions;
  HashMap<uint32_t, uint64_t> utility_packed_array_signatures;
  HashMap<String, JsBradgeMethodBindPtrcallBinding> methodbind_ptrcall_bindings;
  HashMap<uint32_t, String> methodbind_method_bindings_by_member_id;
  HashMap<uint32_t, String> methodbind_property_bindings_by_member_id;
  uint64_t method_ptrcall_dispatch_count = 0;
  uint64_t property_ptrcall_dispatch_count = 0;
  uint64_t method_bind_call_dispatch_count = 0;
  uint64_t generated_method_dispatch_count = 0;
#if JSBRADGE_ENABLE_TEST_PROBES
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
  uint64_t native_slot_speed_dispatch_count = 0;
  uint64_t native_slot_argument_storage_count = 0;
  uint64_t native_slot_frame_dispatch_count = 0;
  HashMap<uint32_t, uint64_t> native_slot_signature_dispatch_counts;
#endif
  uint64_t generated_property_dispatch_count = 0;
  uint64_t ptrcall_dispatch_miss_count = 0;
  bool resolve_methodbind_ptrcall_binding(JsBradgeMethodBindPtrcallBinding &binding) const;
  bool validate_mutation_batch(const JsBradgeTypedCallFrame &frame, JsBradgeTypedCallResult &out_error) const;
  bool commit_mutation_batch(const JsBradgeTypedCallFrame &frame, JsBradgeTypedCallResult &out_error);
  bool try_call_methodbind_ptrcall_method(
      uint32_t class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame,
      JsBradgeTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_get(
      uint32_t class_id,
      uint32_t property_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallResult &out_result);
  bool try_call_methodbind_ptrcall_property_set(
      uint32_t class_id,
      uint32_t property_id,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedValue *args,
      int arg_count,
      JsBradgeTypedCallResult &out_result);
  bool make_validated_call_from_handles(
      uint32_t class_id,
      uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count,
      JsBradgeValidatedObjectCall &out);
  bool validate_receiver(
      uint32_t class_id,
      uint32_t declaring_class_id,
      const JsBradgeValidatedObjectCall &validated) const;
  bool validate_singleton_receiver(
      uint32_t class_id,
      uint32_t declaring_class_id,
      const JsBradgeValidatedObjectCall &validated) const;
  JsBradgeTypedCallResult call_typed_method_v2_validated_internal(
      uint32_t class_id,
      uint32_t method_id,
      const JsBradgeValidatedObjectCall &validated,
      JsBradgeTypedCallFrame &frame,
      JsBradgeTypedMethodCallKind call_kind);
  JsBradgeTypedCallResult call_builtin_method_v2_validated_internal(
      uint32_t builtin_class_id,
      uint32_t method_id,
      const JsBradgeTypedValue *base,
      Variant *native_base,
      const JsBradgeValidatedObjectCall &validated,
      const JsBradgeTypedCallFrame &frame,
      bool static_call);
  uint64_t key(uint32_t class_id, uint32_t method_id) const;
  JsBradgeTypedCallResult make_not_bound_error() const;
};

} // namespace godot
