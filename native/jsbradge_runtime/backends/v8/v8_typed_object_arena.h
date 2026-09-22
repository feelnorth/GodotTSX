#pragma once

#include "../../core/jsbradge_build_config.h"
#include "../../core/jsbradge_engine_object_host_client.h"
#include "../../core/jsbradge_typed_binding_registry.h"

#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/string_name.hpp>

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <list>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#endif

namespace godot {

struct V8NativeVariantWrapperState;
class V8TypedObjectArena;

#if defined(JSBRADGE_WITH_V8)

enum class V8TypedObjectOwnership : uint8_t {
  ENGINE_OWNED_OBJECT = 0,
  JS_OWNED_OBJECT = 1,
  REF_COUNTED_OBJECT = 2,
  NAMESPACE_OBJECT = 3,
};

enum class V8TypedObjectAllocationFailure : uint8_t {
  NONE = 0,
  CALLER_RETAINS_OWNERSHIP = 1,
  NATIVE_DESTROYED = 2,
};

enum class V8TypedObjectAllocationSource : uint8_t {
  UNVERIFIED_OBJECT = 0,
  GENERATED_FRESH_CONSTRUCTOR = 1,
  ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION = 2,
};

enum class V8ImmediateDisposalResult : uint8_t {
  COMMITTED = 0,
  OBJECT_DISPOSED,
  REF_COUNTED,
  COMMIT_FAILED,
};

enum class V8CallbackTokenKind : uint32_t {
  CONSTRUCTOR = 1,
  DIRECT_METHOD_DISPATCH = 2,
  DIRECT_PROPERTY_DISPATCH = 3,
  DIRECT_SIGNAL = 4,
  NAMESPACE_CONSTRUCTOR = 5,
  SINGLETON_METHOD = 6,
  UTILITY_FUNCTION = 7,
  BUILTIN_METHOD = 8,
  STATIC_METHOD = 9,
  STATIC_BUILTIN_METHOD = 10,
  CALLABLE_FACTORY = 11,
};

enum class V8CallbackSlotRole : uint8_t {
  NONE = 0,
  CONSTRUCTOR = 1,
  METHOD = 2,
  PROPERTY_NATIVE_GETTER = 3,
  PROPERTY_NATIVE_SETTER = 4,
  PROPERTY_GETTER_ALIAS = 5,
  PROPERTY_SETTER_ALIAS = 6,
  SIGNAL = 7,
  NAMESPACE_CONSTRUCTOR = 8,
  SINGLETON_METHOD = 9,
  UTILITY = 10,
  BUILTIN_METHOD = 11,
  SIGNAL_QUERY = 12,
  STATIC_METHOD = 13,
  STATIC_BUILTIN_METHOD = 14,
  CALLABLE_FACTORY = 15,
};

struct V8CallbackIdentity {
  V8CallbackTokenKind kind = V8CallbackTokenKind::CONSTRUCTOR;
  V8CallbackSlotRole role = V8CallbackSlotRole::NONE;
  uint32_t scope_id = 0;
  uint32_t member_id = 0;
  std::string member_name;

  bool operator==(const V8CallbackIdentity &other) const;
};

uint64_t hash_v8_callback_identity(const V8CallbackIdentity &identity);

struct V8StableCallbackSlot {
  V8StableCallbackSlot(
      V8TypedObjectArena *owner,
      v8::Isolate *isolate,
      const V8CallbackIdentity &identity,
      uint64_t logical_hash,
      uint32_t active_epoch,
      void *payload);

  V8TypedObjectArena *owner;
  v8::Isolate *isolate;
  const V8CallbackIdentity identity;
  const uint64_t logical_hash;
  uint32_t active_epoch = 0;
  void *payload = nullptr;
  bool tombstone = true;
};

struct V8TypedObjectRecord;

struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *candidate = nullptr;
  uint32_t runtime_epoch = 0;
  uint32_t generation = 0;
};

enum class V8TypedResolveRole : uint8_t {
  RECEIVER = 0,
  OBJECT_ARGUMENT = 1,
  SECONDARY_RECEIVER_VALIDATE = 2,
};

inline constexpr int JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT = 2;
inline constexpr uintptr_t kV8TypedReceiverTokenAlignment = alignof(void *);
inline constexpr unsigned kV8TypedReceiverTokenAlignmentShift =
    kV8TypedReceiverTokenAlignment == 8 ? 3 :
    kV8TypedReceiverTokenAlignment == 4 ? 2 :
    kV8TypedReceiverTokenAlignment == 2 ? 1 : 0;
inline constexpr uint32_t kV8TypedReceiverTokenMaxValue =
    UINTPTR_MAX >> kV8TypedReceiverTokenAlignmentShift >= UINT32_MAX
    ? UINT32_MAX
    : uint32_t(UINTPTR_MAX >> kV8TypedReceiverTokenAlignmentShift);

bool encode_v8_typed_receiver_uint32(uint32_t value, void *&out_payload);
bool decode_v8_typed_receiver_uint32(void *payload, uint32_t &out_value);

struct V8TypedGodotObjectOpaque {
  V8TypedObjectArena *arena = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 1;
  uint32_t class_id = 0;
  uint64_t object_handle = 0;
  ObjectID object_id;
  Object *native_ptr = nullptr;
  JsBradgeEngineObjectV1 engine_object_ptr = nullptr;
  V8TypedObjectRecord *owner_record = nullptr;
  StringName cached_node_name;
  bool cached_node_name_valid = false;
  bool owns_handle = false;
  bool owns_native_object = false;
};

struct V8TypedObjectRecord {
  V8TypedGodotObjectOpaque opaque;
  v8::Global<v8::Object> js_object;
  v8::Global<v8::String> cached_node_name;
  std::atomic<V8TypedObjectRecord *> pending_gc_next{nullptr};
  std::atomic<V8TypedObjectRecord *> pending_native_destroy_next{nullptr};
  std::atomic<bool> queued_for_gc_release{false};
  std::atomic<bool> queued_for_native_destroy{false};
  std::atomic<bool> native_destroyed{false};
#if JSBRADGE_NATIVE_CALL_SPEED
  std::atomic<uint32_t> invocation_lease_count{0};
  V8TypedObjectRecord *node_state_journal_previous = nullptr;
  V8TypedObjectRecord *node_state_journal_next = nullptr;
  uint32_t node_state_journal_runtime_id = 0;
  uint32_t node_state_journal_generation = 0;
  uint64_t node_state_journal_last_flush_serial = 0;
  bool node_state_journal_queued = false;
  bool node_state_journal_pinned = false;
  V8TypedObjectRecord *receiver_turn_pin_previous = nullptr;
  V8TypedObjectRecord *receiver_turn_pin_next = nullptr;
  uint32_t receiver_turn_pin_runtime_id = 0;
  uint32_t receiver_turn_pin_generation = 0;
  bool receiver_turn_pin_queued = false;
#endif
  std::atomic<bool> engine_object_host_binding_active{false};
  uint64_t engine_object_host_binding_flags = 0;
  uint32_t engine_object_host_reference_count = 0;
  std::atomic<V8TypedObjectRecord *> pending_ref_transition_next{nullptr};
  std::atomic<bool> queued_for_ref_transition{false};
  std::atomic<uint64_t> ref_transition_published{0};
  uint64_t ref_transition_consumed_count = 0;
  bool ref_external_reference = false;
  V8TypedObjectRecord *js_owned_node_previous = nullptr;
  V8TypedObjectRecord *js_owned_node_next = nullptr;
  bool js_owned_node_listed = false;
  bool node_attached = false;
  std::atomic<uint32_t> host_binding_runtime_id{0};
  std::atomic<uint32_t> host_binding_generation{0};
  std::atomic<bool> direct_native_release_confirmed{false};
  uintptr_t host_object_key = 0;
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  bool js_created = false;
  bool node_compatible = false;
  bool has_signal_connections = false;
  bool direct_ref_retained = false;
  bool lazy_handle_bound = false;
  bool active = false;
  bool awaiting_gc_release = false;
  bool disposal_in_progress = false;
  bool finalization_complete = false;
  bool recycle_requested = false;
};

struct ValidatedV8TypedReceiver {
  V8TypedObjectRecord *record = nullptr;
  Object *native_ptr = nullptr;
  JsBradgeEngineObjectV1 engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t class_id = 0;
};

struct V8ValidatedDisposalTicket {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *record = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  Object *object = nullptr;
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  bool detached_node_verified = false;
};

struct V8OwnedTypedRid {
  RID rid;
  V8TypedObjectArena *arena = nullptr;
  v8::Global<v8::Object> js_object;
  bool active = false;
};

struct V8TypedConstructorData {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  V8TypedObjectArena *arena = nullptr;
  uint32_t class_id = 0;
  JsBradgeEngineClassV1 engine_class = nullptr;
  v8::Global<v8::Object> prototype;
  bool prototype_configured = false;
  uint64_t callback_key = 0;
};

struct V8DirectTypedMethodData {
  uint32_t declaring_class_id = 0;
  uint32_t method_id = 0;
  JsBradgeTypedMethodThunk thunk = nullptr;
  const JsBradgeBoundNativeMethodPlan *native_plan = nullptr;
  JsBradgeTypedDirectObjectMethodThunk direct_required_object_thunk = nullptr;
  JsBradgeTypedDirectObjectMethodThunk direct_destructive_thunk = nullptr;
#if JSBRADGE_NATIVE_CALL_SPEED
  JsBradgeTypedZeroArgScalarMethod direct_zero_arg_scalar;
#endif
  JsBradgeTypedDisposalMode disposal_mode = JsBradgeTypedDisposalMode::NONE;
  uint64_t packed_array_signature = 0;
  int required_argument_count = 0;
  int argument_count = 0;
  bool is_vararg = false;
  bool container_transaction = false;
};

struct V8DirectTypedMethodDispatchData {
  uint32_t class_id = 0;
  std::string js_name;
  const V8DirectTypedMethodData *method = nullptr;
  uint64_t callback_key = 0;
};

struct V8DirectTypedPropertyData {
  uint32_t class_id = 0;
  uint32_t declaring_class_id = 0;
  uint32_t property_id = 0;
  JsBradgeTypedPropertyThunk getter_thunk = nullptr;
  JsBradgeTypedPropertyThunk setter_thunk = nullptr;
  JsBradgePackedArrayKind packed_array_kind = JsBradgePackedArrayKind::NONE;
  JsBradgeTypedScalarKind scalar_kind = JsBradgeTypedScalarKind::NONE;
  JsBradgeTypedScalarPropertyGetter scalar_getter = nullptr;
  JsBradgeTypedScalarPropertySetter scalar_setter = nullptr;
  JsBradgeTypedFlatValueKind flat_value_kind = JsBradgeTypedFlatValueKind::NONE;
  JsBradgeTypedFlatPropertyGetter flat_getter = nullptr;
  JsBradgeTypedFlatPropertySetter flat_setter = nullptr;
  JsBradgeTypedNativeVariantPropertyGetter native_variant_getter = nullptr;
  JsBradgeTypedNativeVariantPropertySetter native_variant_setter = nullptr;
};

struct V8DirectTypedPropertyDispatchData {
  uint32_t class_id = 0;
  std::string js_name;
  std::vector<V8DirectTypedPropertyData *> properties;
  uint64_t callback_key = 0;
};

struct V8DirectTypedSignalData {
  uint32_t signal_id = 0;
  uint64_t callback_key = 0;
};

class V8DirectSignalCallableOwner;

struct V8DirectSignalReleaseNotice {
  std::shared_ptr<V8DirectSignalCallableOwner> owner;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  uint64_t owner_generation = 0;
};

class V8DirectSignalReleaseQueue {
public:
  bool enqueue(const V8DirectSignalReleaseNotice &notice) noexcept;
  void take_all(std::vector<V8DirectSignalReleaseNotice> &out_notices);
  void close() noexcept;
  size_t pending_count() const noexcept;

private:
  mutable std::mutex mutex;
  std::vector<V8DirectSignalReleaseNotice> pending;
  bool accepting = true;
};

class V8DirectSignalCallableOwner
    : public std::enable_shared_from_this<V8DirectSignalCallableOwner> {
public:
  V8DirectSignalCallableOwner(
      const std::shared_ptr<V8DirectSignalReleaseQueue> &release_queue,
      uint32_t runtime_id,
      uint32_t generation,
      ObjectID object_id,
      uint32_t class_id,
      uint32_t signal_id,
      uint64_t identity_token);

  bool retain_owner() noexcept;
  void release_owner() noexcept;
  void notify_if_unowned() noexcept;
  bool matches_released_generation(uint64_t expected_generation) const noexcept;

  uint32_t runtime_id() const noexcept;
  uint32_t record_generation() const noexcept;
  ObjectID object_id() const noexcept;
  uint32_t class_id() const noexcept;
  uint32_t signal_id() const noexcept;
  uint64_t identity_token() const noexcept;

private:
  bool make_release_notice_locked(V8DirectSignalReleaseNotice &out_notice);

  std::weak_ptr<V8DirectSignalReleaseQueue> release_queue;
  const uint32_t signal_runtime_id = 0;
  const uint32_t signal_record_generation = 0;
  const ObjectID signal_object_id;
  const uint32_t signal_class_id = 0;
  const uint32_t signal_member_id = 0;
  const uint64_t signal_identity_token = 0;
  mutable std::mutex mutex;
  uint64_t owner_count = 0;
  uint64_t owner_generation = 0;
};

struct V8DirectSignalConnectionLookupKey {
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  std::string callback_id;
  bool function_callback = false;

  bool operator==(const V8DirectSignalConnectionLookupKey &other) const;
};

struct V8DirectSignalConnectionLookupKeyHash {
  size_t operator()(const V8DirectSignalConnectionLookupKey &key) const noexcept;
};

struct V8DirectSignalConnectionCacheEntry {
  V8DirectSignalConnectionLookupKey lookup_key;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint32_t native_signal_id = 0;
  uint64_t identity_token = 0;
  std::shared_ptr<V8DirectSignalCallableOwner> callable_owner;
  v8::Global<v8::Function> callback_function;
};

struct V8DirectSignalLifecycleRequest {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  V8TypedObjectRecord *record = nullptr;
  uint32_t runtime_id = 0;
  uint32_t generation = 0;
  ObjectID object_id;
  uint32_t class_id = 0;
  uint32_t signal_id = 0;
  uint64_t identity_token = 0;
  std::string callback_id;
  v8::Local<v8::Function> callback_function;
  std::shared_ptr<V8DirectSignalCallableOwner> callable_owner;
};

enum class V8DirectSignalLifecycleOperation : uint8_t {
  QUERY_CONNECTED = 0,
  CONNECT = 1,
  DISCONNECT = 2,
};

typedef JsBradgeTypedCallResult (*V8DirectSignalLifecycleHook)(
    void *user_data,
    V8DirectSignalLifecycleOperation operation,
    const V8DirectSignalLifecycleRequest &request);

enum class V8CachedName : uint8_t {
  X,
  Y,
  Z,
  W,
  R,
  G,
  B,
  A,
  GODOT_TYPE,
  TYPE_VECTOR2,
  TYPE_VECTOR2I,
  TYPE_VECTOR3,
  TYPE_VECTOR3I,
  TYPE_VECTOR4,
  TYPE_VECTOR4I,
  TYPE_QUATERNION,
  TYPE_COLOR,
  COUNT,
};

enum class V8NativeValuePrototype : uint8_t {
  VECTOR2,
  VECTOR2I,
  VECTOR3,
  VECTOR3I,
  VECTOR4,
  VECTOR4I,
  COLOR,
  RECT2,
  RECT2I,
  AABB,
  QUATERNION,
  PLANE,
  BASIS,
  TRANSFORM2D,
  TRANSFORM3D,
  PROJECTION,
  COUNT,
};

class V8TypedObjectArena {
#if JSBRADGE_ENABLE_TEST_PROBES
  friend struct V8RefNoticeProbe;
#endif
public:
  V8TypedObjectArena(v8::Isolate *isolate, JsBradgeTypedBindingRegistry *registry);
  ~V8TypedObjectArena();

  V8TypedObjectArena(const V8TypedObjectArena &) = delete;
  V8TypedObjectArena &operator=(const V8TypedObjectArena &) = delete;

  bool start_session(
      JsBradgeTypedBindingRegistry *registry,
      V8NativeVariantWrapperState *native_variant_wrapper_state);
  V8TypedObjectRecord *allocate(
      uint32_t class_id,
      uint64_t object_handle,
      bool owns_handle,
      Object *native_ptr,
      bool js_owned,
      bool identity_already_checked = false,
      V8TypedObjectRecord **out_existing_identity = nullptr,
      V8TypedObjectAllocationFailure *out_failure = nullptr,
      V8TypedObjectAllocationSource allocation_source =
          V8TypedObjectAllocationSource::UNVERIFIED_OBJECT);
  V8TypedObjectRecord *find_identity_record(Object *object);
  V8TypedObjectRecord *find_engine_identity_record(
      JsBradgeEngineObjectV1 object);
  v8::MaybeLocal<v8::Object> find_identity(Object *object);
  bool bind_wrapper(V8TypedObjectRecord *record, v8::Local<v8::Object> wrapper);
  bool keep_wrapper_strong(const V8TypedObjectRecord *record) const;
  bool resolve_record_pointer(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
#if JSBRADGE_NATIVE_CALL_SPEED
  bool acquire_invocation_lease(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation);
  // The caller must have completed resolve_record_pointer_after_callback_validation
  // in the same owner-thread callback without re-entering JS.  Keep the lease
  // increment and post-CAS ABA/native-destroy validation; omit only checks already
  // established by that admission boundary.
  bool acquire_invocation_lease_after_callback_validation(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation);
  bool invocation_lease_valid(
      V8TypedObjectRecord *record,
      uint32_t captured_epoch,
      uint32_t captured_generation) const;
  void release_invocation_lease(V8TypedObjectRecord *record) noexcept;
  // Probe-only accounting for the callback-local receiver liveness proof.
#if JSBRADGE_ENABLE_TEST_PROBES
  void note_node_token_validation_after_callback();
#else
  // release 在调用方直接消除空诊断，不改变实际 liveness 校验。
  void note_node_token_validation_after_callback() {}
#endif
  // 仅供本次 V8 callback 上下文已验证的连续区间；receiver 仍须证明地址归属。
  bool resolve_record_pointer_after_callback_validation(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out) const;
#endif
  bool resolve_record_pointer_pair(
      V8TypedObjectRecord *first_candidate,
      uint32_t first_captured_epoch,
      uint32_t first_captured_generation,
      V8TypedResolveRole first_role,
      ValidatedV8TypedReceiver &out_first,
      V8TypedObjectRecord *second_candidate,
      uint32_t second_captured_epoch,
      uint32_t second_captured_generation,
      V8TypedResolveRole second_role,
      ValidatedV8TypedReceiver &out_second) const;
  bool resolve_trusted_record_pointer(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
  bool resolve_trusted_record_pointer_after_callback_validation(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) const;
  V8StableCallbackSlot *activate_callback_slot(
      const V8CallbackIdentity &identity,
      void *payload);
  void tombstone_callback_slot(V8StableCallbackSlot *slot);
  void *resolve_callback_slot(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  void *resolve_trusted_callback_slot(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  v8::Local<v8::ObjectTemplate> callback_data_template();
  JsBradgeTypedError validate(
      V8TypedObjectRecord *record,
      JsBradgeTypedBindingRegistry *expected_registry,
      Object *&out_object);
  bool ensure_handle(V8TypedObjectRecord *record);
  JsBradgeTypedError prepare_disposal_ticket(
      V8TypedObjectRecord *record,
      JsBradgeTypedBindingRegistry *expected_registry,
      V8ValidatedDisposalTicket &ticket);
  JsBradgeTypedError prepare_disposal_ticket(
      V8TypedObjectRecord *record,
      JsBradgeTypedBindingRegistry *expected_registry,
      uint32_t captured_runtime_id,
      uint32_t captured_generation,
      V8ValidatedDisposalTicket &ticket);
  bool commit_validated_disposal(const V8ValidatedDisposalTicket &ticket);
  V8ImmediateDisposalResult dispose_validated_receiver(
      V8TypedObjectRecord *record,
      uint32_t captured_runtime_id,
      uint32_t captured_generation);
  bool commit_validated_deferred_disposal(
      const V8ValidatedDisposalTicket &ticket,
      const std::function<JsBradgeTypedCallResult()> &destructive_action);
  bool dispose(V8TypedObjectRecord *record);
  void enqueue_gc_release(V8TypedObjectRecord *record);
  bool drain_native_destroy_queue_at_safepoint();
  bool drain_signal_release_queue_at_safepoint();
  bool drain_gc_queue_at_safepoint();
  bool refresh_js_owned_node_state(
      const V8TypedReceiverTokenSnapshot &token);
#if JSBRADGE_NATIVE_CALL_SPEED
  void begin_js_turn();
  void end_js_turn();
  bool js_turn_journal_active() const;
  bool pin_receiver_for_js_turn(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record);
  bool receiver_turn_pin_valid(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record) const;
  void release_receiver_turn_pins_at_outermost_turn();
  bool mark_js_owned_node_state_dirty_after_validated_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record);
  bool flush_js_owned_node_state_journal_at_safepoint();
  void cancel_js_owned_node_state_journal(V8TypedObjectRecord *record);
  bool restore_js_owned_node_wrapper_root_on_owner_thread(
      V8TypedObjectRecord *record);
  // The caller must have resolved known_record in the current entered callback.
  // This reuses allocation ownership, never object liveness or generation.
  bool refresh_js_owned_node_state_after_validated_call(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record);
  // Applies a synchronous Object Host observation returned by the optional
  // fused typed-host ptrcall.  The token/generation/native-destroyed checks
  // remain identical to the ordinary post-call path.
  bool apply_js_owned_node_state_after_fused_query(
      const V8TypedReceiverTokenSnapshot &token,
      V8TypedObjectRecord *known_record,
      const JsBradgeObjectBindingStateV1 &state);
#if JSBRADGE_ENABLE_TEST_PROBES
  Dictionary trusted_call_boundary_self_test(V8TypedObjectRecord *record);
#endif
#endif
  bool refresh_js_owned_node_states_at_safepoint();
  bool get_or_assign_function_identity(
      v8::Local<v8::Function> function,
      uint64_t &out_identity_token);
  void set_signal_lifecycle_hook(
      V8DirectSignalLifecycleHook hook,
      void *user_data);
  const JsBradgeTypedCallResult &last_signal_lifecycle_failure() const;
  bool disconnect_signal_connections_for_record(V8TypedObjectRecord *record);
  bool disconnect_all_signal_connections();
  bool teardown();
  bool detach_for_isolate_dispose();
  Dictionary snapshot() const;
  JsBradgeTypedBindingRegistry *binding_registry() const;
#if JSBRADGE_ENABLE_TEST_PROBES
  void note_builtin_method_call();
  void note_fast_api_method_result(bool dispatched);
  void fail_next_callback_slot_allocation_for_test();
  void fail_next_callback_membership_insert_for_test();
  void fail_next_callback_data_template_for_test();
  void fail_next_callback_data_object_for_test();
  void fail_next_identity_map_publication_for_test();
  void set_ref_release_hook_for_test(
      bool (*hook)(void *, V8TypedObjectRecord *), void *data);
  uint64_t last_identity_map_publication_failure_object_id_for_test() const {
    return last_identity_map_publication_failure_object_id;
  }
  void fail_callback_data_at_for_test(uint64_t callback_ordinal);
  bool consume_callback_data_object_failure_for_test();
#endif
  bool owns_record(const V8TypedObjectRecord *record) const;
  bool is_owner_thread() const;
  uint32_t runtime_id() const;
  const JsBradgeObjectHostV1 *engine_object_host_for_fused_call() const {
    return engine_object_host;
  }
  JsBradgeObjectHostSessionV1 engine_object_host_session_for_fused_call() const {
    return engine_object_host_session;
  }

  V8NativeVariantWrapperState *native_variant_state() const;
  v8::Local<v8::ObjectTemplate> find_object_template(uint32_t class_id) const;
  void cache_object_template(uint32_t class_id, v8::Local<v8::ObjectTemplate> object_template);
  v8::Local<v8::ObjectTemplate> find_rid_template() const;
  void cache_rid_template(v8::Local<v8::ObjectTemplate> object_template);
  V8OwnedTypedRid *own_rid(const RID &rid);
  void release_rid(V8OwnedTypedRid *record);
  v8::Local<v8::Function> typed_array_values() const;
  void cache_typed_array_values(v8::Local<v8::Function> values);
  v8::Local<v8::Object> standard_object_prototype() const;
  void cache_standard_object_prototype(v8::Local<v8::Object> prototype);
  v8::Local<v8::Object> native_value_prototype(V8NativeValuePrototype type) const;
  void cache_native_value_prototype(
      V8NativeValuePrototype type,
      v8::Local<v8::Object> prototype);
  v8::Local<v8::String> cached_name(V8CachedName name, const char *text);
  bool string_name_from_v8(
      v8::Local<v8::String> value,
      StringName &out_value);
#if JSBRADGE_ENABLE_TEST_PROBES
  Dictionary validation_phase_self_test(V8TypedObjectRecord *record);
  bool string_name_from_v8_for_test(
      v8::Local<v8::String> value,
      int identity_hash,
      StringName &out_value);
  void clear_string_name_cache_for_test();
#endif

  V8TypedConstructorData *own_constructor_data(
      uint32_t class_id,
      const char *class_name);
  V8TypedConstructorData *find_constructor_data(uint32_t class_id) const;
  V8TypedObjectRecord *construct_typed_object(V8TypedConstructorData *data);
  Object *ensure_native_wrapper(V8TypedObjectRecord *record);
  bool abort_constructed_object(
      Object *object,
      V8TypedObjectRecord *expected_or_null = nullptr);
  bool abort_constructed_object(
      JsBradgeEngineObjectV1 object,
      V8TypedObjectRecord *expected_or_null = nullptr);
  V8DirectTypedMethodData *get_direct_method_data(
      uint32_t declaring_class_id,
      uint32_t method_id,
      JsBradgeTypedDirectObjectMethodThunk direct_required_object_thunk,
      JsBradgeTypedDirectObjectMethodThunk direct_destructive_thunk,
      JsBradgeTypedDisposalMode disposal_mode,
      int required_argument_count,
      int argument_count,
      bool is_vararg,
      const JsBradgeNativeMethodSpec *native_spec = nullptr,
      bool container_transaction = false);
  V8DirectTypedMethodDispatchData *get_direct_method_dispatch_data(
      uint32_t class_id,
      const char *js_name);
  bool add_direct_method_candidate(
      V8DirectTypedMethodDispatchData *dispatch,
      V8DirectTypedMethodData *method);
  V8DirectTypedPropertyData *get_direct_property_data(
      uint32_t class_id,
      uint32_t property_id,
      JsBradgeTypedScalarKind scalar_kind,
      JsBradgeTypedScalarPropertyGetter scalar_getter,
      JsBradgeTypedScalarPropertySetter scalar_setter,
      JsBradgeTypedFlatValueKind flat_value_kind,
      JsBradgeTypedFlatPropertyGetter flat_getter,
      JsBradgeTypedFlatPropertySetter flat_setter,
      JsBradgeTypedNativeVariantPropertyGetter native_variant_getter,
      JsBradgeTypedNativeVariantPropertySetter native_variant_setter);
  V8DirectTypedPropertyDispatchData *get_direct_property_dispatch_data(
      uint32_t class_id,
      const char *js_name);
  void add_direct_property_candidate(
      V8DirectTypedPropertyDispatchData *dispatch,
      V8DirectTypedPropertyData *property);
  V8DirectTypedSignalData *get_direct_signal_data(uint32_t signal_id);
  bool signal_connection_cache_hit(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0) const;
  bool find_signal_connection_identity(
      const V8TypedReceiverTokenSnapshot &receiver_token,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token,
      std::shared_ptr<V8DirectSignalCallableOwner> &out_callable_owner) const;
  std::shared_ptr<V8DirectSignalCallableOwner> create_signal_callable_owner(
      const V8TypedReceiverTokenSnapshot &receiver_token,
      uint32_t signal_id,
      uint64_t identity_token) const;
  void forget_signal_connection(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0);
  void remember_signal_connection(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token = 0,
      const std::shared_ptr<V8DirectSignalCallableOwner> &callable_owner = nullptr,
      uint32_t native_signal_id = 0);
  void clear_signal_connection_cache_for_record(V8TypedObjectRecord *record);
  void clear_signal_connection_cache();

  static V8TypedObjectArena *from_isolate(v8::Isolate *isolate);

private:
  // 仅当前无重入片段的证明，不保存到 record、TLS 或 JS。
  enum class RecordValidationStage : uint8_t {
    FULL,
    CALLBACK_VALIDATED,
    TOKEN_VALIDATED,
  };
  bool record_context_valid(uint32_t captured_epoch, uint32_t captured_generation) const;
  bool callback_context_valid(uint32_t captured_epoch) const;
  bool allocation_context_valid() const;
  bool resolve_record_pointer_fields(
      V8TypedObjectRecord *candidate,
      uint32_t captured_epoch,
      uint32_t captured_generation,
      ValidatedV8TypedReceiver &out,
      V8TypedResolveRole role,
      RecordValidationStage stage = RecordValidationStage::FULL) const;
  void *resolve_callback_slot_fields(
      V8StableCallbackSlot *candidate,
      V8CallbackTokenKind expected_kind,
      V8CallbackSlotRole expected_role,
      uint32_t captured_epoch) const;
  static constexpr size_t kRecordsPerPage = 256;
  V8TypedObjectRecord *allocate_in_valid_context(
      uint32_t class_id, uint64_t object_handle, bool owns_handle,
      Object *native_ptr, bool js_owned, bool identity_already_checked,
      V8TypedObjectRecord **out_existing_identity,
      V8TypedObjectAllocationFailure *out_failure,
      V8TypedObjectAllocationSource allocation_source);
  using RecordPage = std::unique_ptr<V8TypedObjectRecord[]>;

  struct RecordAddressRange {
    uintptr_t start = 0;
    uintptr_t end = 0;
    size_t slot_count = 0;
  };

  bool make_signal_connection_lookup_key(
      V8TypedObjectRecord *record,
      uint32_t signal_id,
      v8::Local<v8::Value> callback_value,
      uint64_t identity_token,
      V8DirectSignalConnectionLookupKey &out_key) const;
  bool has_signal_connections_for_record(
      const V8TypedObjectRecord *record) const;
  void resume_deferred_gc_release_after_signal_connections_drained(
      V8TypedObjectRecord *record);
  void erase_signal_connection_entry(
      V8DirectSignalConnectionCacheEntry *entry);
  bool is_terminal_signal_connection_entry(
      const V8DirectSignalConnectionCacheEntry *entry) const;
  struct SignalDisconnectTransaction {
    std::vector<V8DirectSignalConnectionCacheEntry *> connected_before;
  };
  JsBradgeTypedCallResult call_signal_lifecycle_operation(
      V8DirectSignalConnectionCacheEntry *entry,
      V8DirectSignalLifecycleOperation operation,
      bool *out_connected = nullptr);
  bool begin_signal_disconnect_transaction(
      const std::vector<V8DirectSignalConnectionCacheEntry *> &entries,
      SignalDisconnectTransaction &transaction);
  bool begin_signal_disconnect_transaction_for_record(
      V8TypedObjectRecord *record,
      SignalDisconnectTransaction &transaction);
  bool rollback_signal_disconnect_transaction(
      const SignalDisconnectTransaction &transaction,
      const JsBradgeTypedCallResult &primary_error);
  bool restore_signal_connection(
      V8DirectSignalConnectionCacheEntry *entry,
      JsBradgeTypedCallResult &out_error);
  void set_signal_lifecycle_failure(
      const JsBradgeTypedCallResult &primary_error,
      const std::vector<JsBradgeTypedCallResult> &rollback_errors);
  void clear_signal_lifecycle_failure();

  struct ObjectTemplateCacheEntry {
    uint32_t class_id = 0;
    v8::Global<v8::ObjectTemplate> object_template;
  };

  struct EngineIdentityEntry {
    V8TypedObjectRecord *record = nullptr;
    uint32_t runtime_id = 0;
    uint32_t generation = 0;
  };
  using EngineIdentityMap = std::unordered_map<uintptr_t, EngineIdentityEntry>;

  bool allocate_page();
  bool owns_record_address(const V8TypedObjectRecord *record) const;
  bool open_engine_object_host_session();
  bool begin_engine_object_host_close();
  bool finish_engine_object_host_close();
  V8TypedObjectRecord *find_native_identity_record(Object *object) const;
  V8TypedObjectRecord *lookup_engine_identity_record(
      JsBradgeEngineObjectV1 object) const;
  bool publish_engine_identity_record(V8TypedObjectRecord *record);
  bool erase_engine_identity_record(
      V8TypedObjectRecord *record,
      uintptr_t object_key,
      uint32_t runtime_id,
      uint32_t generation,
      bool native_free) noexcept;
  void erase_engine_identity_record(V8TypedObjectRecord *record) noexcept;
  bool engine_identity_map_empty() const;
  V8StableCallbackSlot *activate_callback_slot_with_hash(
      const V8CallbackIdentity &identity,
      uint64_t logical_hash,
      void *payload);
  bool attach_engine_object_host_binding(
      V8TypedObjectRecord *record,
      GDExtensionObjectPtr owner) noexcept;
  bool detach_engine_object_host_binding(V8TypedObjectRecord *record) noexcept;
  bool release_retained_refcounted_through_host(
      JsBradgeEngineObjectV1 object,
      V8TypedObjectRecord *expected_or_null,
      bool &out_native_destroyed) noexcept;
  bool release_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool recycle);
  bool explicitly_destroy_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool recycle);
  bool destroy_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *record,
      bool recycle,
      bool explicit_destroy);
  void enqueue_native_destroy(V8TypedObjectRecord *record) noexcept;
  static void engine_object_host_enqueue_native_free(
      void *runtime,
      JsBradgeObjectRecordV1 record,
      JsBradgeEngineObjectV1 object) noexcept;
  static void engine_object_host_enqueue_ref_transition(
      void *runtime,
      JsBradgeObjectRecordV1 record,
      uint8_t referenced) noexcept;
  void accept_engine_object_host_native_free(
      V8TypedObjectRecord *record,
      JsBradgeEngineObjectV1 object) noexcept;
  void accept_engine_object_host_ref_transition(
      V8TypedObjectRecord *record,
      bool referenced) noexcept;
  void enqueue_ref_transition(V8TypedObjectRecord *record) noexcept;
  static void ref_gc_prologue(
      v8::Isolate *isolate, v8::GCType type,
      v8::GCCallbackFlags flags, void *data);
  bool drain_ref_transition_queue_at_safepoint(bool retired_only = false);
  bool set_refcounted_wrapper_external_reference_on_owner_thread(
      V8TypedObjectRecord *record,
      bool referenced);
  bool query_and_apply_js_owned_node_state(
      V8TypedObjectRecord *record);
  bool query_and_apply_js_owned_node_state_in_valid_context(
      V8TypedObjectRecord *record);
  bool refresh_js_owned_node_state_after_address_validation(
      const V8TypedReceiverTokenSnapshot &token);
  bool set_js_owned_node_attached_on_owner_thread(
      V8TypedObjectRecord *record,
      bool attached);
  void link_js_owned_node_record(V8TypedObjectRecord *record);
  void unlink_js_owned_node_record(V8TypedObjectRecord *record);
  bool rollback_failed_allocation_on_owner_thread(V8TypedObjectRecord *record);
  void invalidate_external_object_on_owner_thread(V8TypedObjectRecord *record);
  bool release_record_on_owner_thread(V8TypedObjectRecord *record, bool recycle);
  bool release_validated_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool detached_node_verified = false);
  bool release_validated_direct_native_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle);
  bool retire_validated_deferred_record_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool signal_connections_prepared = false);
  bool finalize_record_release_on_owner_thread(
      V8TypedObjectRecord *record,
      Object *object,
      bool recycle,
      bool record_membership_validated = false,
      bool detached_node_verified = false);
  void tombstone_host_binding_before_release(V8TypedObjectRecord *record);
  // Clear old wrapper tokens before Reset/recycling (I3). This does not replace
  // production liveness/generation checks during the native-free queue window.
  void clear_published_receiver_token(V8TypedObjectRecord *record);
  void try_recycle_record_on_owner_thread(V8TypedObjectRecord *record);
  void recycle_record_on_owner_thread(V8TypedObjectRecord *record);
  static bool validate_lifetime_guard(
      const JsBradgeTypedObjectLifetimeGuard &guard) noexcept;
  JsBradgeTypedObjectLifetimeGuard make_lifetime_guard(
      V8TypedObjectRecord *record) const noexcept;
  void reset_runtime_caches();
  void clear_string_name_cache();
  bool string_name_from_v8_with_identity_hash(
      v8::Local<v8::String> value,
      int identity_hash,
      StringName &out_value);
  void tombstone_callback_slots();
  static constexpr size_t kStringNameCacheCapacity = 512;
  struct StringNameCacheEntry {
    int identity_hash = 0;
    v8::Global<v8::String> key;
    StringName value;
  };
  using StringNameCacheList = std::list<StringNameCacheEntry>;
  using StringNameCacheIterator = StringNameCacheList::iterator;
  v8::Isolate *isolate = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  V8NativeVariantWrapperState *native_variant_wrapper_state = nullptr;
  uint32_t arena_runtime_id = 0;
  std::thread::id owner_thread;
  bool owner_thread_is_godot_main_thread = false;
  std::vector<RecordPage> pages;
  std::vector<RecordAddressRange> record_address_ranges;
  std::vector<V8TypedObjectRecord *> free_list;
  const JsBradgeObjectHostV1 *engine_object_host = nullptr;
  JsBradgeObjectHostSessionV1 engine_object_host_session = nullptr;
  // 唯一外部 identity 索引；map 不持有新的 Global，也不 pin native 对象。
  // 锁内只访问索引/POD，禁止调用 Host、Godot、V8 或用户代码。
  mutable std::mutex engine_identity_mutex;
  EngineIdentityMap engine_identity_records;
  uint64_t identity_map_peak_count = 0;
#if JSBRADGE_ENABLE_TEST_PROBES
  mutable uint64_t identity_map_lookup_count = 0;
  mutable uint64_t identity_map_hit_count = 0;
  mutable uint64_t identity_map_miss_count = 0;
  mutable uint64_t identity_map_rejected_entry_count = 0;
  uint64_t identity_map_publish_count = 0;
  uint64_t identity_map_erase_count = 0;
  uint64_t identity_map_native_free_erase_count = 0;
  uint64_t identity_map_replaced_tombstone_count = 0;
  uint64_t identity_map_publication_failure_count = 0;
#endif
  std::atomic<uint64_t> rejected_ref_transition_count{0};
  std::atomic<V8TypedObjectRecord *> pending_ref_transition_head{nullptr};
  std::atomic<uint64_t> pending_ref_transition_count{0};
  std::atomic<uint64_t> ref_transition_enqueue_count{0};
  uint64_t ref_transition_drain_count = 0;
  V8TypedObjectRecord *js_owned_node_head = nullptr;
  uint64_t js_owned_node_count = 0;
#if JSBRADGE_NATIVE_CALL_SPEED
  static constexpr size_t JSBRADGE_NODE_STATE_JOURNAL_MAX = 64;
  V8TypedObjectRecord *node_state_journal_head = nullptr;
  size_t node_state_journal_count = 0;
  uint64_t node_state_journal_flush_serial = 0;
  static constexpr size_t JSBRADGE_RECEIVER_TURN_PIN_MAX = 64;
  V8TypedObjectRecord *receiver_turn_pin_head = nullptr;
  size_t receiver_turn_pin_count = 0;
  uint32_t js_turn_depth = 0;
#if JSBRADGE_ENABLE_TEST_PROBES
  uint64_t receiver_turn_pin_acquire_count = 0;
  uint64_t receiver_turn_pin_reuse_count = 0;
  uint64_t receiver_turn_pin_fallback_count = 0;
  uint64_t receiver_turn_pin_release_count = 0;
  uint64_t receiver_turn_pin_peak_count = 0;
  uint64_t node_state_journal_enqueue_count = 0;
  uint64_t node_state_journal_flush_count = 0;
  uint64_t node_state_journal_cancel_count = 0;
  uint64_t node_state_journal_fallback_count = 0;
#endif
#endif
  uint64_t node_state_query_count = 0;
  uint64_t node_state_transition_count = 0;
  uint64_t node_state_query_failure_count = 0;
  uint64_t direct_native_release_count = 0;
  uint64_t direct_native_release_confirmation_miss_count = 0;
  std::atomic<V8TypedObjectRecord *> pending_gc_head{nullptr};
  std::atomic<uint64_t> pending_gc_release_count{0};
  std::atomic<V8TypedObjectRecord *> pending_native_destroy_head{nullptr};
  std::atomic<uint64_t> pending_native_destroy_count{0};
  std::atomic<uint64_t> native_destroy_enqueue_count{0};
  std::vector<std::unique_ptr<ObjectTemplateCacheEntry>> object_templates;
  v8::Global<v8::ObjectTemplate> rid_template;
  std::vector<std::unique_ptr<V8OwnedTypedRid>> owned_rids;
  v8::Global<v8::Function> typed_array_values_function;
  v8::Global<v8::Object> standard_object_prototype_object;
  v8::Global<v8::Object> native_value_prototypes[size_t(V8NativeValuePrototype::COUNT)];
  v8::Global<v8::String> cached_names[size_t(V8CachedName::COUNT)];
  StringNameCacheList string_name_cache_lru;
  std::unordered_multimap<int, StringNameCacheIterator> string_name_cache_index;
  std::vector<std::unique_ptr<V8TypedConstructorData>> constructor_data;
  std::vector<std::unique_ptr<V8DirectTypedMethodData>> direct_method_data;
  std::vector<std::unique_ptr<V8DirectTypedMethodDispatchData>> direct_method_dispatch_data;
  std::vector<std::unique_ptr<V8DirectTypedPropertyData>> direct_property_data;
  std::vector<std::unique_ptr<V8DirectTypedPropertyDispatchData>> direct_property_dispatch_data;
  std::vector<std::unique_ptr<V8DirectTypedSignalData>> direct_signal_data;
  std::vector<std::unique_ptr<V8StableCallbackSlot>> callback_slots;
  std::unordered_set<V8StableCallbackSlot *> callback_slot_membership;
  v8::Global<v8::ObjectTemplate> stable_callback_data_template;
  v8::Global<v8::Context> runtime_context;
  v8::Global<v8::Private> function_identity_private;
  V8DirectSignalLifecycleHook signal_lifecycle_hook = nullptr;
  void *signal_lifecycle_user_data = nullptr;
  JsBradgeTypedCallResult signal_lifecycle_failure;
  std::shared_ptr<V8DirectSignalReleaseQueue> signal_release_queue =
      std::make_shared<V8DirectSignalReleaseQueue>();
  std::unordered_map<
      V8DirectSignalConnectionLookupKey,
      std::unique_ptr<V8DirectSignalConnectionCacheEntry>,
      V8DirectSignalConnectionLookupKeyHash> signal_connection_cache;
  std::unordered_map<
      V8DirectSignalCallableOwner *,
      V8DirectSignalConnectionCacheEntry *> signal_connection_cache_by_owner;
  std::unordered_map<
      V8TypedObjectRecord *,
      std::unordered_set<V8DirectSignalConnectionCacheEntry *>>
      signal_connection_cache_by_record;
  uint64_t active_record_count = 0;
  uint64_t record_allocation_count = 0;
  uint64_t record_reuse_count = 0;
  uint64_t explicit_dispose_count = 0;
  uint64_t gc_release_count = 0;
  uint64_t native_destroy_count = 0;
  uint64_t ref_release_count = 0;
  uint64_t direct_native_record_count = 0;
  uint64_t direct_ref_retain_count = 0;
  uint64_t direct_ref_release_count = 0;
  uint64_t lazy_handle_bind_count = 0;
  uint64_t lazy_handle_release_count = 0;
  uint64_t engine_external_destroy_count = 0;
  uint64_t native_destroy_drain_count = 0;
  uint64_t wrapper_bind_count = 0;
  uint64_t receiver_token_clear_count = 0;
#if JSBRADGE_ENABLE_TEST_PROBES
  mutable uint64_t receiver_resolve_count = 0;
  mutable uint64_t record_context_validation_count = 0;
  mutable uint64_t callback_context_validation_count = 0;
  mutable uint64_t allocation_context_validation_count = 0;
  uint64_t node_token_validation_count = 0;
  uint64_t node_token_address_lookup_count = 0;
  uint64_t node_post_call_known_address_count = 0;
  mutable uint64_t identity_map_address_lookup_count = 0;
  mutable uint64_t identity_map_known_address_count = 0;
  uint64_t node_cold_validation_count = 0;
  mutable uint64_t object_argument_resolve_count = 0;
  mutable uint64_t secondary_receiver_validate_count = 0;
  uint64_t builtin_method_call_count = 0;
  uint64_t fast_api_method_call_count = 0;
  uint64_t fast_api_method_reject_count = 0;
  uint64_t string_name_cache_hit_count = 0;
  uint64_t string_name_cache_miss_count = 0;
  uint64_t string_name_cache_eviction_count = 0;
  uint64_t string_name_cache_hash_collision_count = 0;
#endif
  uint64_t signal_connection_cache_peak_count = 0;
  uint64_t signal_connection_cache_insert_count = 0;
  uint64_t signal_connection_cache_erase_count = 0;
  uint64_t callback_slot_reuse_count = 0;
  uint64_t callback_slot_hash_collision_count = 0;
  bool runtime_epoch_exhausted = false;
  bool generation_exhausted = false;
#if JSBRADGE_ENABLE_TEST_PROBES
  bool fail_next_callback_slot_allocation = false;
  bool fail_next_callback_membership_insert = false;
  bool fail_next_callback_data_template = false;
  bool fail_next_callback_data_object = false;
  bool fail_next_identity_map_publication = false;
  bool (*ref_release_hook_for_test)(void *, V8TypedObjectRecord *) = nullptr;
  void *ref_release_hook_data_for_test = nullptr;
  uint64_t last_identity_map_publication_failure_object_id = 0;
  uint64_t fail_callback_data_ordinal = 0;
  uint64_t callback_data_attempt_count = 0;
#endif
  bool disposed = false;
  bool session_started = false;
  bool teardown_completed = false;
  bool detached_for_isolate_dispose = false;
};

V8TypedObjectArena *create_v8_typed_object_arena(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry);
bool teardown_v8_typed_object_arena(V8TypedObjectArena *arena);
bool destroy_v8_typed_object_arena(V8TypedObjectArena *arena);

#endif

} // namespace godot
