#pragma once

#include "v8_runtime.h"

#include "v8_native_variant_container_methods.h"
#include "v8_native_variant_wrapper.h"
#include "v8_string_conversion.h"
#include "v8_typed_bindings.h"
#include "v8_typed_object_arena.h"

#include <godot_cpp/classes/json.hpp>

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#include <v8-inspector.h>
#endif

#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace godot {

#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
v8::MaybeLocal<v8::Object> materialize_v8_borrowed_known_node_owner(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    uint32_t class_id,
    Object *owner_object,
    V8TypedObjectRecord *&out_record);
#endif

#if defined(GODOTTSX_WITH_V8)

bool v8_acquire_worker_isolate_slot() noexcept;
void v8_release_worker_isolate_slot() noexcept;
void v8_install_utf8_text_codec_for_isolate(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);

inline String v8_string_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String("") : String(*text);
}

inline String inspector_string_view_to_godot(const v8_inspector::StringView &view) {
  if (view.length() == 0) {
    return "";
  }
  if (view.is8Bit()) {
    String result;
    result.parse_utf8(reinterpret_cast<const char *>(view.characters8()), view.length());
    return result;
  }
  String result;
  for (size_t index = 0; index < view.length(); index += 1) {
    result += String::chr(view.characters16()[index]);
  }
  return result;
}

inline std::string inspector_string_view_to_utf8(const v8_inspector::StringView &view) {
  const String s = inspector_string_view_to_godot(view);
  const CharString utf8 = s.utf8();
  return std::string(utf8.get_data(), static_cast<size_t>(utf8.length()));
}

class InspectorStringView {
public:
  explicit InspectorStringView(const String &value) : utf8(value.utf8()) {}

  v8_inspector::StringView view() const {
    return v8_inspector::StringView(
        reinterpret_cast<const uint8_t *>(utf8.get_data()), utf8.length());
  }

private:
  CharString utf8;
};

#if !GODOTTSX_SHIPPING
class V8InspectorClientBridge : public v8_inspector::V8InspectorClient {
public:
  explicit V8InspectorClientBridge(V8Runtime *runtime) : owner(runtime) {}

  v8::Local<v8::Context> ensureDefaultContextInGroup(int contextGroupId) override {
    if (owner == nullptr || contextGroupId != 1 || owner->isolate == nullptr || owner->context == nullptr) {
      return v8::Local<v8::Context>();
    }
    return static_cast<v8::Global<v8::Context> *>(owner->context)
        ->Get(static_cast<v8::Isolate *>(owner->isolate));
  }

  void runMessageLoopOnPause(int contextGroupId) override {
    (void)contextGroupId;
    if (owner != nullptr) {
      owner->cdp_run_pause_loop();
    }
  }

  void quitMessageLoopOnPause() override {
    if (owner != nullptr) {
      owner->cdp_quit_pause_loop();
    }
  }

private:
  V8Runtime *owner = nullptr;
};

class V8InspectorChannelBridge : public v8_inspector::V8Inspector::Channel {
public:
  explicit V8InspectorChannelBridge(V8Runtime *runtime) : owner(runtime) {}

  void sendResponse(int callId, std::unique_ptr<v8_inspector::StringBuffer> message) override {
    (void)callId;
    if (owner != nullptr && message != nullptr) {
      if (owner->is_cdp_server_active()) {
        owner->forward_inspector_protocol_to_cdp(inspector_string_view_to_utf8(message->string()));
      }
      owner->record_debug_hook_protocol_message(
          inspector_string_view_to_godot(message->string()), true);
    }
  }

  void sendNotification(std::unique_ptr<v8_inspector::StringBuffer> message) override {
    if (owner != nullptr && message != nullptr) {
      if (owner->is_cdp_server_active()) {
        owner->forward_inspector_protocol_to_cdp(inspector_string_view_to_utf8(message->string()));
      }
      owner->record_debug_hook_protocol_message(
          inspector_string_view_to_godot(message->string()), false);
    }
  }

  void flushProtocolNotifications() override {}

private:
  V8Runtime *owner = nullptr;
};
#endif

#if GODOTTSX_NATIVE_CALL_SPEED
inline std::atomic<uint64_t> g_v8_live_isolate_count{0};
inline void v8_sync_live_isolate_count(uint64_t count) noexcept {
  g_v8_live_isolate_count.store(count, std::memory_order_release);
}
_FORCE_INLINE_ bool v8_isolate_matches_current_fast(v8::Isolate *v8_isolate) noexcept {
#if !GODOTTSX_ENABLE_TEST_PROBES
  if (V8_LIKELY(g_v8_live_isolate_count.load(std::memory_order_acquire) == 1u)) return true;
#endif
  return v8::Isolate::GetCurrent() == v8_isolate;
}
_FORCE_INLINE_ bool try_decode_v8_int32_fast(v8::Local<v8::Value> value, int32_t &out) noexcept {
#if GODOTTSX_V8_PUBLIC_TARGET && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const v8::internal::Address raw_addr = v8::internal::ValueHelper::ValueAsAddress(*value);
  if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw_addr))) {
    out = v8::internal::Internals::SmiValue(raw_addr);
    return true;
  }
#endif
  if (!value->IsInt32()) return false;
  out = value.As<v8::Int32>()->Value();
  return true;
}
#else
inline void v8_sync_live_isolate_count(uint64_t) noexcept {}
#endif
#if GODOTTSX_NATIVE_CALL_SPEED

class ScopedV8JsTurn final {
public:
  explicit ScopedV8JsTurn(V8TypedObjectArena *arena) : arena_(arena) {
    if (arena_ != nullptr) arena_->begin_js_turn_fast();
  }
  ScopedV8JsTurn(const ScopedV8JsTurn &) = delete;
  ScopedV8JsTurn &operator=(const ScopedV8JsTurn &) = delete;
  ~ScopedV8JsTurn() {
    if (arena_ != nullptr) arena_->end_js_turn_fast();
  }

private:
  V8TypedObjectArena *arena_ = nullptr;
};

class ScopedV8OwnerThreadJsTurn final {
public:
  _FORCE_INLINE_ explicit ScopedV8OwnerThreadJsTurn(V8TypedObjectArena *arena) noexcept
      : arena_(arena) {
    arena_->begin_js_turn_on_owner_thread_fast();
  }
  ScopedV8OwnerThreadJsTurn(const ScopedV8OwnerThreadJsTurn &) = delete;
  ScopedV8OwnerThreadJsTurn &operator=(const ScopedV8OwnerThreadJsTurn &) = delete;
  _FORCE_INLINE_ ~ScopedV8OwnerThreadJsTurn() {
    arena_->end_js_turn_on_owner_thread_fast();
  }

private:
  V8TypedObjectArena *arena_;
};
#endif

class ScopedV8RuntimeEntry final {
public:
  explicit ScopedV8RuntimeEntry(const V8Runtime *rt) noexcept : rt_(rt) {
    if (rt_ != nullptr) rt_->begin_v8_runtime_entry_fast();
  }
  ScopedV8RuntimeEntry(const ScopedV8RuntimeEntry &) = delete;
  ScopedV8RuntimeEntry &operator=(const ScopedV8RuntimeEntry &) = delete;
  ~ScopedV8RuntimeEntry() {
    if (rt_ != nullptr) rt_->end_v8_runtime_entry_fast();
  }

private:
  const V8Runtime *rt_ = nullptr;
};

struct OptionalV8IsolateScope final {
  std::optional<v8::Isolate::Scope> scope;
  OptionalV8IsolateScope(v8::Isolate *iso, bool skip) {
    if (!skip) scope.emplace(iso);
  }
  OptionalV8IsolateScope(const OptionalV8IsolateScope &) = delete;
  OptionalV8IsolateScope &operator=(const OptionalV8IsolateScope &) = delete;
};

struct OptionalV8ContextScope final {
  std::optional<v8::Context::Scope> scope;
  OptionalV8ContextScope(v8::Local<v8::Context> ctx, bool skip) {
    if (!skip) scope.emplace(ctx);
  }
  OptionalV8ContextScope(const OptionalV8ContextScope &) = delete;
  OptionalV8ContextScope &operator=(const OptionalV8ContextScope &) = delete;
};

struct V8PersistentOwnerScopeState final {
  uint32_t scope_epoch = 0;
  int expected_outer_handles = 0;
  uint16_t cached_fn_handles = 0;
  v8::HandleScope outer_handle_scope;
  v8::Local<v8::Context> local_context;
  v8::Local<v8::Value> undefined_value;
#if GODOTTSX_NATIVE_CALL_SPEED
  uint64_t verified_clean_safepoint_epoch = 0;
  const V8TypedObjectArena *verified_clean_safepoint_arena = nullptr;
  V8PersistentCallableFastCache callable_cache;
#endif

  V8PersistentOwnerScopeState(
      v8::Isolate *iso,
      v8::Global<v8::Context> *ctx_global,
      uint32_t epoch)
      : scope_epoch(epoch),
        outer_handle_scope(iso),
        local_context(ctx_global->Get(iso)),
        undefined_value(v8::Undefined(iso)) {
    expected_outer_handles = v8::HandleScope::NumberOfHandles(iso);
  }
  void enter_and_publish(v8::Isolate *iso, const uint32_t *entry_depth_ptr) noexcept {
    local_context->Enter();
#if GODOTTSX_NATIVE_CALL_SPEED
    callable_cache.isolate = iso;
    callable_cache.active_runtime_entry_depth = entry_depth_ptr;
    callable_cache.microtask_queue = local_context->GetMicrotaskQueue();
    callable_cache.explicit_microtask_policy = (iso->GetMicrotasksPolicy() == v8::MicrotasksPolicy::kExplicit);
    callable_cache.local_context = local_context;
    callable_cache.global_value = local_context->Global();
    callable_cache.undefined_value = undefined_value;
    callable_cache.null_value = v8::Null(iso);
    callable_cache.true_value = v8::True(iso);
    callable_cache.false_value = v8::False(iso);
    for (int32_t i = V8PersistentCallableFastCache::kSmallIntMin;
         i <= V8PersistentCallableFastCache::kSmallIntMax; ++i) {
      callable_cache.small_ints[size_t(i - V8PersistentCallableFastCache::kSmallIntMin)] =
          v8::Integer::New(iso, i);
    }
    expected_outer_handles = v8::HandleScope::NumberOfHandles(iso);
    g_v8_persistent_callable_fast_cache.store(&callable_cache, std::memory_order_release);
#else
    (void)iso;
    (void)entry_depth_ptr;
#endif
  }
  void exit_and_unpublish() noexcept {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (g_v8_persistent_callable_fast_cache.load(std::memory_order_acquire) == &callable_cache) {
      g_v8_persistent_callable_fast_cache.store(nullptr, std::memory_order_release);
    }
#endif
    if (!local_context.IsEmpty()) local_context->Exit();
  }
  ~V8PersistentOwnerScopeState() noexcept {
#if GODOTTSX_NATIVE_CALL_SPEED
    if (g_v8_persistent_callable_fast_cache.load(std::memory_order_acquire) == &callable_cache) {
      g_v8_persistent_callable_fast_cache.store(nullptr, std::memory_order_release);
    }
#endif
  }
  V8PersistentOwnerScopeState(const V8PersistentOwnerScopeState &) = delete;
  V8PersistentOwnerScopeState &operator=(const V8PersistentOwnerScopeState &) = delete;
};

#if GODOTTSX_NATIVE_CALL_SPEED
_FORCE_INLINE_ bool verify_pre_call_safepoint_clean_on_owner_thread_fast(
    V8PersistentOwnerScopeState *pscope,
    V8TypedObjectArena *arena,
    uint64_t &out_epoch,
    bool &out_cached) {
  out_epoch = g_v8_safepoint_work_epoch.load(std::memory_order_acquire);
  if (V8_LIKELY(out_epoch == pscope->verified_clean_safepoint_epoch &&
      pscope->verified_clean_safepoint_arena == arena && !arena->is_disposed_fast())) {
    out_cached = true;
    return true;
  }
  out_cached = false;
  if (has_pending_v8_function_callable_cleanup() ||
      (!arena->has_clean_pre_call_safepoint_on_owner_thread_fast() &&
       (!arena->refresh_js_owned_node_states_at_safepoint_fast() ||
        !arena->drain_gc_queue_at_safepoint_deferred_native_destroy()))) {
    return false;
  }
  if (!has_pending_v8_function_callable_cleanup() &&
      arena->has_clean_pre_call_safepoint_on_owner_thread_fast() &&
      g_v8_safepoint_work_epoch.load(std::memory_order_acquire) == out_epoch) {
    pscope->verified_clean_safepoint_epoch = out_epoch;
    pscope->verified_clean_safepoint_arena = arena;
    out_cached = true;
  }
  return true;
}

_FORCE_INLINE_ bool verify_post_call_safepoint_clean_fast(
    V8TypedObjectArena *arena,
    uint64_t pre_epoch,
    bool pre_cached) noexcept {
  if (V8_LIKELY(pre_cached && !arena->is_disposed_fast() &&
      g_v8_safepoint_work_epoch.load(std::memory_order_acquire) == pre_epoch)) {
    return true;
  }
  return !arena->has_pending_fast_exit_gc_work() && !has_pending_v8_function_callable_cleanup();
}
#endif

_FORCE_INLINE_ v8::Local<v8::Function> resolve_persistent_turn_fn_before_inner_scope(
    v8::Isolate *iso,
    V8PersistentOwnerScopeState *pscope,
    const v8::Global<v8::Function> &global_fn,
    uint32_t &cached_epoch,
    v8::Local<v8::Function> &cached_local) noexcept {
  if (cached_epoch == pscope->scope_epoch) return cached_local;
  if (pscope->cached_fn_handles < 256u &&
      v8::HandleScope::NumberOfHandles(iso) == pscope->expected_outer_handles) {
    cached_local = global_fn.Get(iso);
    pscope->expected_outer_handles = v8::HandleScope::NumberOfHandles(iso);
    ++pscope->cached_fn_handles;
    cached_epoch = pscope->scope_epoch;
    return cached_local;
  }
  return v8::Local<v8::Function>();
}

struct ScopedV8OwnerContext final {
  bool skip_scopes;
  ScopedV8RuntimeEntry entry;
  OptionalV8IsolateScope isolate_scope;
  v8::HandleScope handle_scope;
  v8::Local<v8::Context> local_context;
  OptionalV8ContextScope context_scope;

  ScopedV8OwnerContext(const V8Runtime *rt, v8::Isolate *iso, void *ctx_ptr)
      : skip_scopes(rt != nullptr && rt->can_use_persistent_owner_context_fast()),
        entry(rt),
        isolate_scope(iso, skip_scopes),
        handle_scope(iso),
        local_context(static_cast<v8::Global<v8::Context> *>(ctx_ptr)->Get(iso)),
        context_scope(local_context, skip_scopes) {}
  ScopedV8OwnerContext(const ScopedV8OwnerContext &) = delete;
  ScopedV8OwnerContext &operator=(const ScopedV8OwnerContext &) = delete;
};

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_ENABLE_TEST_PROBES
inline bool use_legacy_console_drain_for_probe() {
  static const bool enabled = std::getenv("GODOTTSX_LEGACY_CONSOLE_DRAIN_PROBE") != nullptr;
  return enabled;
}
#endif

v8::MaybeLocal<v8::Value> make_script_instance_data(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    bool for_literal,
    size_t depth,
    size_t &visited);

bool read_script_instance_result_string(
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    String &out);

bool is_plain_script_instance_dictionary(
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> object_prototype,
    v8::Local<v8::String> to_json);

bool read_script_instance_result(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> object_prototype,
    v8::Local<v8::String> to_json,
    v8::Local<v8::String> value_key,
    size_t depth,
    size_t &visited,
    Variant &out);

#if GODOTTSX_RUNTIME_VARIANT_V8
bool read_script_instance_receipt(
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    v8::Local<v8::Object> prototype,
    v8::Local<v8::String> to_json,
    V8Runtime::ScriptInstanceReceipt &receipt);

v8::MaybeLocal<v8::Value> own_lifecycle_data(
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::String> name);

v8::MaybeLocal<v8::Value> registered_lifecycle_entry(v8::Local<v8::Context> context);

bool prepare_registered_lifecycle_arguments(
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    V8TypedObjectArena *arena,
    const Dictionary &payload,
    v8::Local<v8::Value> *argv,
    v8::Local<v8::Object> &owner_wrapper);

struct V8ContextGuardState {
  struct MutatorHook {
    V8ContextGuardState *owner = nullptr;
    v8::Global<v8::Function> original;
  };
  uint32_t *epoch_words = nullptr;
  double *delta_word = nullptr;
  std::shared_ptr<v8::BackingStore> epoch_backing;
  v8::Global<v8::Uint32Array> epoch_array;
  v8::Global<v8::Float64Array> delta_array;
  v8::Global<v8::Function> console_entry_factory;
  v8::Global<v8::Function> console_entry_get_vals;
  v8::Global<v8::Function> bind_fast_console_push;
  v8::Global<v8::Object> console_entry_prototype;
  v8::Global<v8::String> key_pump_timers;
  std::vector<std::unique_ptr<MutatorHook>> hooks;

  void bump_epoch() noexcept {
    if (epoch_words != nullptr) {
      uint32_t next = epoch_words[0] + 1;
      if (next == 0) next = 1;
      epoch_words[0] = next;
      epoch_words[4] = 0;
      epoch_words[7] = 0;
    }
  }

  void invalidate_hookless_snapshot() noexcept {
    if (epoch_words != nullptr) {
      epoch_words[4] = 0;
      epoch_words[7] = 0;
    }
  }
};

void v8_mutator_hook_callback(const v8::FunctionCallbackInfo<v8::Value> &info);

struct RegisteredLifecycleDispatch {
  static constexpr uint32_t kInitialSlotCapacity = 256u;
  static constexpr uint32_t kMaxSlotCapacity = 65536u;
  static constexpr uint32_t kSlotCtrlWords = 264u;
  static constexpr uint32_t kMaxDeferredQueue = 256u;

  struct HotSlotFast {
    static constexpr uint8_t kOccupied = 1u, kDeferredDestroy = 2u, kHasJsStrings = 4u;
    static constexpr uint8_t kReadyMask = kOccupied | kDeferredDestroy | kHasJsStrings;
    static constexpr uint8_t kReadyExpected = kOccupied | kHasJsStrings;
    uint32_t generation = 1, typed_class_id = 0;
    uint64_t typed_object_handle = 0;
    uint32_t verified_owner_seq = 0;
    uint16_t script_class_slot = 0xFFFFu;
    uint8_t flags = 0, pad = 0;
  };
  static_assert(sizeof(HotSlotFast) == 24);

  struct HotInstanceSlot {
    uint32_t generation = 1;
    bool occupied = false;
    bool deferred_destroy_queued = false;
    bool has_js_slot_strings = false;
    uint16_t script_class_slot = 0xFFFFu;
    uint32_t verified_epoch = 0;
    uint32_t typed_class_id = 0;
    uint64_t typed_object_handle = 0;
    V8TypedObjectRecord *owner_record = nullptr;
    uint32_t owner_generation = 0;
    uint32_t owner_arena_runtime_id = 0;
  };

  struct ScriptClassFastDispatch {
    String class_name;
    uint32_t verified_epoch = 0;
    bool is_hookless = false;
    bool dynamic_probed = false;
    uint32_t persistent_upd_scope_epoch = 0;
    uint32_t persistent_phys_scope_epoch = 0;
    v8::Local<v8::Function> persistent_hot_update;
    v8::Local<v8::Function> persistent_hot_physics;
    v8::Global<v8::Function> spec_register_hookless;
    v8::Global<v8::Function> spec_hot_update;
    v8::Global<v8::Function> spec_hot_physics;
    v8::Global<v8::Function> spec_hot_exit;

    void clear_persistent_locals() noexcept {
      persistent_upd_scope_epoch = 0;
      persistent_phys_scope_epoch = 0;
      persistent_hot_update = v8::Local<v8::Function>();
      persistent_hot_physics = v8::Local<v8::Function>();
    }
  };

  uint32_t dispatch_id = 0;
  uint32_t persistent_fallback_upd_epoch = 0;
  uint32_t persistent_fallback_phys_epoch = 0;
  uint32_t persistent_slot_turn_epoch = 0;
  v8::Local<v8::Function> persistent_fast_hot_update_turn;
  v8::Local<v8::Function> persistent_fast_hot_physics_turn;
  v8::Local<v8::Function> persistent_fast_slot_turn;
  bool host_meta_cached = false;
  bool checked_sdk = false;
  bool sdk_has_entry = false;
  int32_t pending_debug_state_slot = -1;
  uint32_t pending_debug_state_method = 0;
  uint32_t verified_register_epoch = 0;
  uint32_t verified_destroy_epoch = 0;
  uint8_t *slot_flags_bytes = nullptr;
  uint32_t *slot_ctrl_words = nullptr;
  v8::Global<v8::Function> fast_slot_turn;
  v8::Global<v8::Function> fast_hot_update_turn;
  v8::Global<v8::Function> fast_hot_physics_turn;
  v8::Global<v8::Function> fast_hot_exit_turn;
  v8::Global<v8::Array> verified_console_entries;
  std::vector<uint32_t> deferred_reclaim_slots;
  std::vector<HotInstanceSlot> hot_slots;
  std::vector<HotSlotFast> hot_slots_fast;
  uint64_t cached_owner_liveness_epoch = 0;
  uint32_t cached_owner_arena_runtime_id = 0, active_owner_liveness_seq = 1;
  std::vector<uint32_t> free_hot_slots;
  std::vector<ScriptClassFastDispatch> script_classes;
  std::shared_ptr<v8::BackingStore> slot_flags_backing;
  v8::Global<v8::Uint8Array> slot_flags_array;
  std::shared_ptr<v8::BackingStore> slot_ctrl_backing;
  v8::Global<v8::Uint32Array> slot_ctrl_array;
  v8::Global<v8::Function> canonical;
  v8::Global<v8::Function> adapter;
  v8::Global<v8::Function> canonical_register;
  v8::Global<v8::Function> canonical_unregister;
  v8::Global<v8::Function> canonical_json_stringify;
  v8::Global<v8::Function> bind_host_meta;
  v8::Global<v8::Function> bind_console_array;
  v8::Global<v8::Function> fast_console_drain;
  v8::Global<v8::Function> fast_turn;
  v8::Global<v8::Function> can_fast_register;
  v8::Global<v8::Function> fast_register;
  v8::Global<v8::Function> fast_register_and_start;
  v8::Global<v8::Function> fast_register_hookless;
  v8::Global<v8::Function> fast_destroy;
  v8::Global<v8::Function> flush_deferred;
  v8::Global<v8::Function> bind_console_get_vals;
  v8::Global<v8::Function> verify_hookless;
  v8::Global<v8::Function> flush_console_ring;
  v8::Global<v8::Function> fast_slot_destroy;
  v8::Global<v8::Function> post_async_console;
  v8::Global<v8::Function> fast_console_push;
  v8::Global<v8::Function> fast_log2_direct;
  v8::Global<v8::Function> grow_slot_flags;
  v8::Global<v8::Function> query_class_dispatch_spec;

  struct CachedGodotStringEntry {
    uint32_t len = 0;
    uint32_t hash = 0;
    char utf8[120]{};
    String str;
    bool valid = false;
  };
  std::array<CachedGodotStringEntry, 32> singleton_strings{};
  struct CachedGodotStringMruEntry {
    v8::Global<v8::String> v8_key;
    String str;
  };
  std::array<CachedGodotStringMruEntry, 4> singleton_str_mru{};
  uint32_t next_singleton_str_mru = 0;
  struct CachedRefReturnMruEntry {
    GDExtensionObjectPtr ret_owner = nullptr;
    Object *ret_obj = nullptr;
    V8TypedObjectRecord *record = nullptr;
    uint32_t generation = 0;
    uint32_t arena_runtime_id = 0;
  };
  std::array<CachedRefReturnMruEntry, 4> ref_return_mru{};
  uint32_t next_ref_return_mru = 0;
  struct RegFastMruEntry {
    String cls_key;
    String src_key;
    v8::Global<v8::String> v8_cls;
    v8::Global<v8::String> v8_src;
    uint32_t epoch = 0;
    uint16_t script_class_slot = 0xFFFFu;
  };
  std::array<RegFastMruEntry, 8> reg_fast_mru{};
  uint32_t next_reg_fast_mru = 0;

  void clear_persistent_fallback_locals() noexcept {
    persistent_fallback_upd_epoch = 0;
    persistent_fallback_phys_epoch = 0;
    persistent_slot_turn_epoch = 0;
    persistent_fast_hot_update_turn = v8::Local<v8::Function>();
    persistent_fast_hot_physics_turn = v8::Local<v8::Function>();
    persistent_fast_slot_turn = v8::Local<v8::Function>();
  }

  void clear_engine_refs() noexcept {
    clear_persistent_fallback_locals();
    for (auto &sc : script_classes) {
      sc.class_name = String();
      sc.verified_epoch = 0;
      sc.is_hookless = false;
      sc.dynamic_probed = false;
      sc.clear_persistent_locals();
      sc.spec_register_hookless.Reset();
      sc.spec_hot_update.Reset();
      sc.spec_hot_physics.Reset();
      sc.spec_hot_exit.Reset();
    }
    script_classes.clear();
    for (auto &m : singleton_str_mru) {
      m.v8_key.Reset();
      m.str = String();
    }
    next_singleton_str_mru = 0;
    for (auto &r : ref_return_mru) {
      r = {};
    }
    next_ref_return_mru = 0;
    for (auto &rm : reg_fast_mru) {
      rm.cls_key = String();
      rm.src_key = String();
      rm.v8_cls.Reset();
      rm.v8_src.Reset();
      rm.epoch = 0;
      rm.script_class_slot = 0xFFFFu;
    }
    next_reg_fast_mru = 0;
    for (auto &s : singleton_strings) {
      s.valid = false;
      s.len = 0;
      s.hash = 0;
      s.str = String();
    }
  }

  v8::Global<v8::Object> object_prototype;
  v8::Global<v8::Object> array_prototype;
  v8::Global<v8::Object> promise_prototype;
  v8::Global<v8::Object> json_object;
  v8::Global<v8::String> ev_v8_start;
  v8::Global<v8::String> ev_v8_update;
  v8::Global<v8::String> ev_v8_physics_update;
  v8::Global<v8::String> ev_v8_dispose;
  v8::Global<v8::String> ev_v8_enter_tree;
  v8::Global<v8::String> key_global_this;
  v8::Global<v8::String> key_host;
  v8::Global<v8::String> key_entry;
  v8::Global<v8::String> key_fast_meta;
  v8::Global<v8::String> key_dispatch;
  v8::Global<v8::String> key_debug_state;
  v8::Global<v8::String> key_register;
  v8::Global<v8::String> key_unregister_by_handle;
  v8::Global<v8::String> key_unregister;
  v8::Global<v8::String> key_marker;
  v8::Global<v8::String> key_to_json;
  v8::Global<v8::String> key_then;
  v8::Global<v8::String> key_message;
  v8::Global<v8::String> key_console_entries;
  v8::Global<v8::String> key_json;
  v8::Global<v8::String> key_stringify;
  v8::Global<v8::String> key_dispatch_typed;
  v8::Global<v8::String> key_dispatch_native_typed;
  v8::Global<v8::String> key_register_typed;
  v8::Global<v8::String> key_resume_typed;
  v8::Global<v8::String> key_unregister_typed;
  v8::Global<v8::String> key_unregister_native_typed;
  v8::Global<v8::String> key_instances;
  v8::Global<v8::String> key_factories;
  v8::Global<v8::String> key_call;
  v8::Global<v8::String> key_get;
  v8::Global<v8::String> key_has;
  v8::Global<v8::String> key_set;
  v8::Global<v8::String> key_delete;
  v8::Global<v8::String> key_host_prototype;
  v8::Global<v8::String> key_stock_typed_lifecycle;
  v8::Global<v8::String> key_stock_native_typed_lifecycle;
  v8::Global<v8::String> key_stock_register_typed;
  v8::Global<v8::String> key_stock_resume_typed;
  v8::Global<v8::String> key_stock_unregister_typed;
  v8::Global<v8::String> key_stock_unregister_native_typed;
  v8::Global<v8::String> key_lifecycle_fn_proto;
  v8::Global<v8::String> key_stock_call;
  v8::Global<v8::String> key_lifecycle_map_proto;
  v8::Global<v8::String> key_stock_map_get;
  v8::Global<v8::String> key_stock_map_has;
  v8::Global<v8::String> key_stock_map_set;
  v8::Global<v8::String> key_stock_map_delete;
  v8::Global<v8::String> key_register_verified;
  v8::Global<v8::String> key_dispatch_verified;
  v8::Global<v8::String> key_unregister_verified;
  v8::Global<v8::String> key_s;
  v8::Global<v8::String> key_e;
  v8::Global<v8::String> key_level;
  v8::Global<v8::String> key_values;
  v8::Global<v8::String> key_timestamp;
  std::array<v8::Global<v8::String>, 8> idx_keys{};
  struct CachedV8String {
    String key;
    v8::Global<v8::String> value;
  };
  std::array<CachedV8String, 64> string_cache{};
  size_t next_string_slot = 0;
  std::array<CachedV8String, 32> meta_string_cache{};
  size_t next_meta_string_slot = 0;
  struct CachedOwnerRecord {
    uint64_t handle = 0;
    V8TypedObjectRecord *record = nullptr;
    uint32_t generation = 0;
    uint32_t class_id = 0;
  };
  std::array<CachedOwnerRecord, 8> owner_cache{};
  size_t next_owner_slot = 0;
  v8::Global<v8::Object> cached_host;
  v8::Global<v8::Object> cached_host_proto;
  v8::Global<v8::Map> cached_instances;
  v8::Global<v8::Object> cached_fn_proto;
  v8::Global<v8::Value> cached_stock_call;
  v8::Global<v8::Object> cached_map_proto;
  v8::Global<v8::Value> cached_stock_map_get;
  v8::Global<v8::Value> cached_stock_map_has;
  v8::Global<v8::Value> cached_stock_map_set;
  v8::Global<v8::Value> cached_stock_map_del;
  v8::Global<v8::Value> cached_stock_typed;
  v8::Global<v8::Value> cached_stock_native_typed;
  v8::Global<v8::Value> cached_stock_res_typed;
  v8::Global<v8::Value> cached_stock_reg_typed;
  v8::Global<v8::Value> cached_stock_unreg_typed;
  v8::Global<v8::Value> cached_stock_unreg_native;
  v8::Global<v8::Function> cached_register_verified;
  v8::Global<v8::Function> cached_dispatch_verified;
  v8::Global<v8::Function> cached_unregister_verified;
  v8::Global<v8::Object> cached_factories;
  v8::Global<v8::Array> drain_box;
  struct VerifiedRegisterClass {
    String key;
    v8::Global<v8::String> name;
    uint32_t epoch = 0;
    uint16_t script_class_slot = 0xFFFFu;
  };
  std::array<VerifiedRegisterClass, 16> verified_reg_classes{};
  size_t next_verified_reg_class_slot = 0;

  bool slots_enabled() const noexcept {
    return slot_flags_bytes != nullptr && slot_ctrl_words != nullptr && slot_ctrl_words[0] == 0;
  }

  bool has_deferred_destroys() const noexcept {
    return slot_ctrl_words != nullptr && slot_ctrl_words[3] != 0;
  }

  uint32_t hookless_proto_count() const noexcept {
    return slot_ctrl_words != nullptr ? slot_ctrl_words[1] : 0u;
  }

  void sync_hot_slot_fast(uint32_t idx, bool reset_owner_seq = true) noexcept {
    if (idx >= hot_slots_fast.size() || idx >= hot_slots.size()) return;
    const auto &s = hot_slots[idx]; auto &f = hot_slots_fast[idx];
    f.generation = s.generation; f.typed_class_id = s.typed_class_id;
    f.typed_object_handle = s.typed_object_handle; f.script_class_slot = s.script_class_slot;
    f.flags = (s.occupied ? HotSlotFast::kOccupied : 0u) |
              (s.deferred_destroy_queued ? HotSlotFast::kDeferredDestroy : 0u) |
              (s.has_js_slot_strings ? HotSlotFast::kHasJsStrings : 0u);
    if (reset_owner_seq) f.verified_owner_seq = 0;
  }
  _NO_INLINE_ void advance_owner_liveness_seq_cold(uint64_t cur_epoch, uint32_t arena_rt_id) noexcept {
    cached_owner_liveness_epoch = cur_epoch; cached_owner_arena_runtime_id = arena_rt_id;
    if (++active_owner_liveness_seq == 0u) {
      active_owner_liveness_seq = 1u;
      for (auto &f : hot_slots_fast) f.verified_owner_seq = 0u;
    }
  }
  void reclaim_flushed_hot_slots() noexcept {
    if (slot_ctrl_words != nullptr && slot_ctrl_words[3] == 0 && !deferred_reclaim_slots.empty()) {
      for (const uint32_t idx : deferred_reclaim_slots) {
        if (idx < hot_slots.size()) {
          if (pending_debug_state_slot == int32_t(idx)) { pending_debug_state_slot = -1; pending_debug_state_method = 0; }
          auto &s = hot_slots[idx];
          s.occupied = false; s.deferred_destroy_queued = false; s.has_js_slot_strings = false;
          s.script_class_slot = 0xFFFFu; s.verified_epoch = 0; s.typed_class_id = 0;
          s.typed_object_handle = 0; s.owner_record = nullptr; s.owner_generation = 0; s.owner_arena_runtime_id = 0;
          if (++s.generation == 0) s.generation = 1;
          sync_hot_slot_fast(idx, true);
          if (slot_flags_bytes != nullptr) slot_flags_bytes[idx] = 0;
          free_hot_slots.push_back(idx);
        }
      }
      deferred_reclaim_slots.clear();
    }
  }

  bool grow_hot_slots(v8::Isolate *v8_isolate, v8::Local<v8::Context> local_context) {
    const uint32_t old_cap = static_cast<uint32_t>(hot_slots.size());
    if (old_cap >= kMaxSlotCapacity || v8_isolate == nullptr || local_context.IsEmpty() ||
        grow_slot_flags.IsEmpty() || slot_ctrl_words == nullptr) {
      return false;
    }
    const uint32_t next_cap = std::min<uint32_t>(kMaxSlotCapacity, std::max<uint32_t>(kInitialSlotCapacity, old_cap * 4u));
    std::shared_ptr<v8::BackingStore> next_backing =
        v8::ArrayBuffer::NewBackingStore(v8_isolate, next_cap);
    if (!next_backing || next_backing->Data() == nullptr) {
      return false;
    }
    auto *next_bytes = static_cast<uint8_t *>(next_backing->Data());
    if (slot_flags_bytes != nullptr && old_cap > 0) {
      std::memcpy(next_bytes, slot_flags_bytes, old_cap);
    }
    std::memset(next_bytes + old_cap, 0, next_cap - old_cap);
    auto next_ab = v8::ArrayBuffer::New(v8_isolate, next_backing);
    auto next_u8 = v8::Uint8Array::New(next_ab, 0, next_cap);
    v8::TryCatch grow_tc(v8_isolate);
    v8::Local<v8::Value> grow_arg = next_u8;
    v8::Local<v8::Value> grow_res;
    if (!grow_slot_flags.Get(v8_isolate)
             ->Call(local_context, v8::Undefined(v8_isolate), 1, &grow_arg)
             .ToLocal(&grow_res)) {
      return false;
    }
    slot_flags_backing = std::move(next_backing);
    slot_flags_bytes = next_bytes;
    slot_flags_array.Reset(v8_isolate, next_u8);
    slot_ctrl_words[2] = next_cap;
    hot_slots.resize(next_cap);
    hot_slots_fast.resize(next_cap);
    free_hot_slots.reserve(free_hot_slots.size() + (next_cap - old_cap));
    for (uint32_t i = next_cap; i > old_cap; --i) {
      free_hot_slots.push_back(i - 1u);
    }
    return true;
  }

  uint32_t alloc_hot_slot(v8::Isolate *v8_isolate, v8::Local<v8::Context> local_context) {
    reclaim_flushed_hot_slots();
    if (free_hot_slots.empty() && !grow_hot_slots(v8_isolate, local_context)) {
      return UINT32_MAX;
    }
    const uint32_t idx = free_hot_slots.back();
    free_hot_slots.pop_back();
    auto &s = hot_slots[idx];
    s.occupied = true;
    s.deferred_destroy_queued = false;
    s.has_js_slot_strings = false;
    s.script_class_slot = 0xFFFFu;
    s.verified_epoch = 0;
    sync_hot_slot_fast(idx, true);
    if (slot_flags_bytes != nullptr) {
      slot_flags_bytes[idx] = 0;
    }
    return idx;
  }

  void release_hot_slot_immediate(uint32_t idx) noexcept {
    if (idx >= hot_slots.size()) return;
    auto &s = hot_slots[idx];
    if (!s.occupied) return;
    if (pending_debug_state_slot == int32_t(idx)) {
      pending_debug_state_slot = -1;
      pending_debug_state_method = 0;
    }
    s.occupied = false; s.deferred_destroy_queued = false; s.has_js_slot_strings = false;
    s.script_class_slot = 0xFFFFu; s.verified_epoch = 0; s.typed_class_id = 0;
    s.typed_object_handle = 0; s.owner_record = nullptr; s.owner_generation = 0; s.owner_arena_runtime_id = 0;
    if (++s.generation == 0) s.generation = 1;
    sync_hot_slot_fast(idx, true);
    if (slot_flags_bytes != nullptr) slot_flags_bytes[idx] = 0;
    free_hot_slots.push_back(idx);
  }
};

v8::Local<v8::String> get_cached_dispatch_string(
    v8::Isolate *isolate,
    RegisteredLifecycleDispatch *dispatch,
    const String &text);

void flush_pending_hookless_state_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    bool flush_debug_state = true);

enum class FastConsoleDrainStatus : uint8_t {
  Declined = 0,
  Empty = 1,
  Drained = 2,
};

#if GODOTTSX_ENABLE_TEST_PROBES
void record_fast_console_drain_probe(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    void *&console_drain_script,
    uint64_t &console_drain_compiles,
    uint64_t &console_drain_cache_hits,
    uint64_t &console_drain_empty_replies,
    bool is_empty);
#endif

bool parse_packed_fast_console_drain_box(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    std::vector<V8Runtime::FastConsoleEntry> &out_entries);

void flush_buffered_fast_console_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    std::vector<V8Runtime::FastConsoleEntry> &out_entries);

FastConsoleDrainStatus try_drain_fast_console_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    bool debug_hook_enabled,
    uint64_t &evaluation_count,
    std::vector<V8Runtime::FastConsoleEntry> *out_entries
#if GODOTTSX_ENABLE_TEST_PROBES
    , void *&console_drain_script,
    uint64_t &console_drain_compiles,
    uint64_t &console_drain_cache_hits,
    uint64_t &console_drain_empty_replies
#endif
    , bool record_turn_probe = true);

#endif // GODOTTSX_RUNTIME_VARIANT_V8
#endif // defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED

#if GODOTTSX_SHIPPING
bool v8_compile_and_run_encrypted_kernel(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    const uint8_t *enc_data,
    size_t enc_len,
    uint32_t seed_lo,
    uint32_t seed_hi,
    v8::Local<v8::Value> *out_result = nullptr,
    bool scrub_heap_after = false);
#endif

#endif // defined(GODOTTSX_WITH_V8)

} // namespace godot
