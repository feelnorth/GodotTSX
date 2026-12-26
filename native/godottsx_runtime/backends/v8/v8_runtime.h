#pragma once

#include "../../core/godottsx_build_config.h"
#include "godottsx/native_js_runtime_backend.h"
#include <godot_cpp/variant/variant.hpp>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#if defined(GODOTTSX_WITH_V8)
namespace v8 {
class Isolate;
class Context;
template <class T> class Global;
class TryCatch;
}
#endif

namespace godot {

struct GodotTSXProtectedModuleEntry;
class V8InspectorChannelBridge;
class V8InspectorClientBridge;
class V8CdpServer;
struct V8NativeVariantWrapperState;
class V8TypedObjectArena;

Dictionary shutdown_v8_runtime_platform();
#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING
Dictionary get_v8_calibration_diagnostics(V8TypedObjectArena *arena);
#endif

class V8Runtime : public NativeJsRuntimeBackend {
public:
  V8Runtime();
  ~V8Runtime() override;

  bool initialize() override;
  bool install_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) override;
  bool dispose_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) override;
  Dictionary get_backend_descriptor() const override;
  String evaluate(const String &source, const String &filename) override;
  Dictionary evaluate_checked(const String &source, const String &filename) override;
  Dictionary call_function(const String &function_name, const Dictionary &payload) override;
  bool cache_exported_instance(const String &handle);
  size_t exported_instance_cache_count() const;
  void forget_exported_instance(const String &handle);
  bool read_exported_field(const String &handle, const StringName &name, Variant::Type type, Variant &out);
  Dictionary set_global_json(const String &name, const Dictionary &value) override;
  struct ScriptInstanceReceipt {
    enum class Status { None, Registered, Destroyed, Missing };
    Status status = Status::None;
    String handle;

    bool succeeded() const { return status != Status::None; }
    Dictionary to_dictionary() const;
  };

  Dictionary call_script_instance_function(const String &function_name, const Dictionary &payload,
      bool native_lifecycle = false, ScriptInstanceReceipt *receipt = nullptr, const Variant *input_event = nullptr);
  int try_call_compact_delta_lifecycle(
      const String &handle,
      uint32_t method_id,
      double delta,
      bool pump_timers_now,
      Dictionary &out_js_result);
  void clear_compact_lifecycle_cache() noexcept;
  void forget_compact_lifecycle_handle(const String &handle) noexcept;
  bool is_debug_hook_enabled() const noexcept { return debug_hook_enabled; }
  V8TypedObjectArena *get_typed_object_arena() const noexcept { return typed_object_arena; }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  Dictionary call_native_destroy_function(const String &handle, ScriptInstanceReceipt *receipt = nullptr);
  void capture_native_destroy_dispatch();
  Dictionary set_script_instance_debug_state(const Dictionary &value);
#if GODOTTSX_RUNTIME_VARIANT_V8
  struct FastConsoleEntry {
    std::string level;
    std::string message;
    double timestamp = 0.0;
    std::vector<std::string> value_strings;
    std::vector<uint8_t> value_is_null;
  };
  enum class FastLifecycleStatus : uint8_t {
    FallbackOrDecoded = 0,
    Started = 1,
    Updated = 2,
    PhysicsUpdated = 3,
    ExitedTree = 4,
    EnteredTree = 5,
    AlreadyStarted = 6,
    MissingInstance = 7,
  };
  struct NativeFastLifecycleOutcome {
    struct SlowPayload {
      Variant fallback_js_result;
      Variant console_entries;
    };
    bool handled = false;
    bool ok = true;
    bool registered = false;
    bool has_fallback_js_result = false;
    bool has_console_entries = false;
    FastLifecycleStatus fast_status = FastLifecycleStatus::FallbackOrDecoded;
    std::unique_ptr<SlowPayload> slow;
    std::vector<FastConsoleEntry> fast_console_entries;

    void reset() noexcept {
      handled = false;
      ok = true;
      registered = false;
      has_fallback_js_result = false;
      has_console_entries = false;
      fast_status = FastLifecycleStatus::FallbackOrDecoded;
      slow.reset();
      fast_console_entries.clear();
    }
    void set_fallback_js_result(const Variant &v) {
      if (!slow) slow = std::make_unique<SlowPayload>();
      slow->fallback_js_result = v;
      has_fallback_js_result = true;
    }
    Variant get_fallback_js_result() const {
      return (has_fallback_js_result && slow) ? slow->fallback_js_result : Variant();
    }
    void set_console_entries(const Variant &v) {
      if (!slow) slow = std::make_unique<SlowPayload>();
      slow->console_entries = v;
      has_console_entries = true;
    }
    Variant get_console_entries() const {
      return (has_console_entries && slow) ? slow->console_entries : Variant();
    }
  };
  struct FastSlotHint {
    uint32_t dispatch_id = 0;
    uint32_t slot_index = UINT32_MAX;
    uint32_t slot_generation = 0;
  };
  bool try_call_native_destroy_fast(
      const String &handle,
      ScriptInstanceReceipt::Status &out_status,
      std::unique_ptr<Dictionary> &out_error,
      FastSlotHint *slot_hint = nullptr,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0);
  void set_session_timer_wake_callback(void (*cb)(void *), void *ctx) noexcept {
    session_timer_wake_cb = cb;
    session_timer_wake_ctx = ctx;
  }
  bool try_drain_console_entries_fast(std::vector<FastConsoleEntry> &out_entries);
  uint32_t get_buffered_fast_console_count() const noexcept;
  bool flush_buffered_fast_console_entries(std::vector<FastConsoleEntry> &out_entries);
  uint32_t try_find_known_object_class_id(Object *object) const noexcept;
  void *try_find_known_object_record(Object *object, uint32_t &out_class_id) const noexcept;
  void *try_prebind_borrowed_node_owner_fast(Object *owner_object, uint32_t typed_class_id);
  bool dispatch_native_typed_lifecycle_fast(
      const String &handle,
      const String &class_name,
      const String &source_path,
      Object *owner_object,
      uint32_t typed_class_id,
      uint64_t typed_object_handle,
      bool plain_source_lines,
      bool register_first,
      uint32_t method_id,
      const String &event_type,
      bool has_delta,
      double delta,
      NativeFastLifecycleOutcome &outcome,
      void (*on_registered)(void *) = nullptr,
      void *on_registered_ctx = nullptr,
      FastSlotHint *slot_hint = nullptr,
      void *known_owner_record = nullptr,
      bool owner_identity_checked = false,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0);
  void capture_registered_lifecycle_dispatch();
  bool has_pending_session_timers() const { return session_timers_pending; }
  bool has_due_session_timers() const noexcept;
  void bump_descriptor_mutation_epoch();
  bool advance_session_timers(
      std::vector<FastConsoleEntry> *out_fast_console = nullptr,
      bool *out_console_drained = nullptr);
  using FusedDeltaNonTrivialCallback = void (*)(
      void *runtime_ctx,
      void *fast_rec,
      uint32_t method_id,
      NativeFastLifecycleOutcome &outcome);
  int try_dispatch_fused_clean_delta_turn_fast(
      uint32_t typed_class_id,
      uint64_t &typed_object_handle,
      uint32_t method_id,
      double delta,
      const FastSlotHint &slot_hint,
      void *runtime_ctx,
      void *fast_rec,
      FusedDeltaNonTrivialCallback on_non_trivial);
  int try_dispatch_outer_delta_slot_turn_fast(
      uint32_t typed_class_id,
      uint64_t typed_object_handle,
      uint32_t method_id,
      double delta,
      NativeFastLifecycleOutcome &outcome,
      FastSlotHint *slot_hint);
  int try_dispatch_outer_exit_tree_cached_fast(
      uint32_t typed_class_id,
      uint64_t typed_object_handle,
      NativeFastLifecycleOutcome &outcome,
      FastSlotHint *slot_hint);
#endif
#endif
  Dictionary set_module_sources(const String &name, const Dictionary &value) override;
  uint32_t get_cached_data_version_tag() const;
  Dictionary install_bytecode_module_factories(
      const String &name,
      std::vector<GodotTSXProtectedModuleEntry> &modules);
  void scrub_protected_bootstrap_globals();
#if GODOTTSX_SHIPPING
  Dictionary install_shipping_runtime_bootstraps();
#endif
  bool has_pending_worker_completions() const noexcept override {
    return pending_worker_completions.load(std::memory_order_acquire) != 0u;
  }
  void clear_worker_completions_flag() noexcept {
    pending_worker_completions.store(0u, std::memory_order_release);
  }
  void note_worker_completion_ready() noexcept {
    pending_worker_completions.store(1u, std::memory_order_release);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
    if (session_timer_wake_cb != nullptr) {
      session_timer_wake_cb(session_timer_wake_ctx);
    }
#endif
  }
  void *get_worker_pool_state_raw() const noexcept { return worker_pool_state; }
  void set_worker_pool_state_raw(void *ptr) noexcept { worker_pool_state = ptr; }
  V8TypedObjectArena *get_typed_object_arena_internal() const noexcept { return typed_object_arena; }
  void begin_v8_runtime_entry_fast() const noexcept { ++active_v8_entry_depth; }
  void end_v8_runtime_entry_fast() const noexcept { --active_v8_entry_depth; }
  bool can_use_persistent_owner_context_fast() const noexcept;
  bool is_deferred_free_only_needed() const noexcept;
#if defined(GODOTTSX_WITH_V8)
  v8::Isolate *get_v8_isolate_internal() const noexcept { return static_cast<v8::Isolate *>(isolate); }
  v8::Global<v8::Context> *get_v8_context_internal() const noexcept { return static_cast<v8::Global<v8::Context> *>(context); }
#endif
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  void flush_hookless_after_worker_turn();
  void perform_frame_microtask_checkpoint() noexcept;
#endif
  void configure_worker_pool_dev_bundle(
      const Dictionary &module_sources,
      const Dictionary &parsed_manifest,
      bool hot_update_only = false) override;
  void configure_worker_pool_protected_bundle(
      const String &archive_path,
      const Dictionary &parsed_manifest);
  bool drain_worker_completions() override;
#if !GODOTTSX_SHIPPING
  Dictionary compile_module_bytecode(const String &module_source, const String &module_id);
#endif
  Dictionary get_last_error() const override;
  void register_source_map(const Dictionary &source_map) override;
  void clear_source_maps() override;
  void inject_console_capture() override;
  Array drain_console_entries() override;
  Dictionary enable_debug_hook() override;
  Dictionary disable_debug_hook() override;
  Array drain_debug_hook_events() override;
  Dictionary set_debug_hook_breakpoint(const Dictionary &breakpoint) override;
  Dictionary clear_debug_hook_breakpoint(const Dictionary &breakpoint) override;
  void clear_debug_hook_breakpoints() override;
  Dictionary step_debug_hook() override;
  Dictionary step_debug_hook_source_line(const Dictionary &origin) override;
  void reset_debug_hook_turn_state() override;
  Dictionary resolve_source_location_to_generated(const Dictionary &source_location) const override;
  Dictionary get_last_debug_hook_pause() const override;
  void clear_last_debug_hook_pause() override;
  void clear_debug_hook_pause_state() override;
  void run_gc() override;
  Dictionary get_runtime_stats() const override;
  struct MemorySample {
    bool available = false;
    int64_t total_heap_size = 0;
    int64_t total_heap_size_executable = 0;
    int64_t total_physical_size = 0;
    int64_t total_available_size = 0;
    int64_t used_heap_size = 0;
    int64_t heap_size_limit = 0;
    int64_t malloced_memory = 0;
    int64_t external_memory = 0;

    int64_t malloc_size() const { return total_physical_size + malloced_memory + external_memory; }
    Dictionary to_dictionary() const;
  };

  MemorySample sample_memory() const;
  uint32_t peek_memory_sample_seq() const noexcept {
    return (isolate != nullptr && !memory_sample_dirty && cached_memory_sample.available)
        ? cached_memory_sample_seq : 0u;
  }
  Dictionary get_memory_usage() const override;
  bool is_in_use() const;
  void dispose() override;
#if GODOTTSX_ENABLE_TEST_PROBES
  Dictionary run_native_variant_cross_runtime_typed_call_probe(
      V8Runtime *source_runtime,
      GodotTSXTypedBindingRegistry *source_registry,
      GodotTSXTypedBindingRegistry *target_registry);
  Dictionary run_typed_object_arena_probe(
      V8Runtime *other_runtime,
      GodotTSXTypedBindingRegistry *target_registry,
      GodotTSXTypedBindingRegistry *other_registry,
      Object *signal_reconnect_target = nullptr);
#endif
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  Dictionary run_native_variant_container_self_test(
      GodotTSXTypedBindingRegistry *registry,
      int stress_wrapper_count);
#endif
#ifdef DEBUG_ENABLED
  Dictionary run_native_variant_lifetime_self_test(
      GodotTSXTypedBindingRegistry *registry);
  Dictionary prepare_native_variant_teardown_fixture(
      GodotTSXTypedBindingRegistry *registry,
      int wrapper_count);
#endif

#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING
  bool start_cdp_server(int32_t port, const String &host = "127.0.0.1", bool wait_for_debugger = false);
  void stop_cdp_server();
  void poll_cdp_server();
  bool is_cdp_server_active() const noexcept { return cdp_server_active; }
  bool has_cdp_ws_client() const;
  bool has_cdp_ws_client_fast() const { return cdp_server_active && has_cdp_ws_client(); }
  bool is_waiting_for_cdp_debugger() const noexcept { return cdp_waiting_for_debugger; }
  void wait_for_cdp_debugger_attach(int32_t timeout_ms);
  Dictionary get_cdp_server_status() const;
#else
  bool start_cdp_server(int32_t, const String & = "127.0.0.1", bool = false) { return false; }
  void stop_cdp_server() {}
  void poll_cdp_server() {}
  bool is_cdp_server_active() const noexcept { return false; }
  bool has_cdp_ws_client() const { return false; }
  bool has_cdp_ws_client_fast() const noexcept { return false; }
  bool is_waiting_for_cdp_debugger() const noexcept { return false; }
  void wait_for_cdp_debugger_attach(int32_t) {}
  Dictionary get_cdp_server_status() const { return Dictionary(); }
#endif

private:
  friend class V8InspectorChannelBridge;
  friend class V8InspectorClientBridge;
#if GODOTTSX_ENABLE_TEST_PROBES
  friend Dictionary run_v8_runtime_function_callable_dispose_probe();
#endif

  bool ensure_debug_hook_session();
  void dispatch_debug_protocol(const Dictionary &message);
  void dispatch_cdp_protocol_message(const std::string &utf8_json);
  void forward_inspector_protocol_to_cdp(const std::string &utf8_json);
  void reconnect_inspector_session_for_cdp();
  void cdp_run_pause_loop();
  void cdp_quit_pause_loop();
  void record_debug_hook_protocol_message(const String &message, bool response);
  void record_debug_hook_pause(const Dictionary &protocol_message);
  Dictionary make_debug_hook_result(bool enabled) const;
  String make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const;
  bool source_path_matches(const String &event_source_path, const String &breakpoint_source_path) const;
  bool is_debug_hook_internal_source(const String &source_path) const;
  Dictionary apply_source_map(const Dictionary &generated_location) const;
  Dictionary find_explicit_source_map_mapping(const Dictionary &source_map, int64_t generated_line, int64_t generated_column) const;
  Dictionary find_generated_source_map_mapping(const Dictionary &source_map, const String &source_path, int64_t source_line, int64_t source_column) const;
  Dictionary make_error(const String &code, const String &message, const String &filename = "") const;
#if defined(GODOTTSX_WITH_V8)
  Dictionary make_exception_error(const String &code, const v8::TryCatch &caught, const String &filename) const;
#endif
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;
  String evaluate_internal(const String &source, const String &filename, bool console_drain);
  Dictionary call_function_internal(const String &function_name, const Dictionary &payload,
      bool script_instance_data, bool native_lifecycle = false, ScriptInstanceReceipt *receipt = nullptr,
      const String *native_destroy_handle = nullptr, const Variant *input_event = nullptr);
  bool enter_js_turn_safepoint();
  bool exit_js_turn_safepoint(bool checkpoint_already_ran = false);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  int complete_outer_delta_slot_turn_post_call_cold(
      void *v8_isolate_raw,
      const void *local_context_raw,
      const void *undef_recv_raw,
      void *try_catch_raw,
      bool invoked,
      const void *call_result_raw,
      uint32_t cur_epoch,
      uint32_t method_id,
      int32_t saved_dbg_slot,
      uint32_t saved_dbg_method,
      NativeFastLifecycleOutcome &outcome);
  bool enter_fast_turn_safepoint();
  bool exit_fast_turn_safepoint(bool checkpoint_already_ran = false);
#endif
  bool drain_pending_jobs();
  void enter_persistent_owner_context() noexcept;
  void exit_persistent_owner_context() noexcept;

  void *isolate = nullptr;
#if defined(GODOTTSX_WITH_V8)
  struct ExportedInstances;
  std::unique_ptr<ExportedInstances> exported_instances;
  void *compact_lifecycle_cache = nullptr;
#endif
  void *context = nullptr;
  void *persistent_owner_scope_state = nullptr;
  void *worker_pool_state = nullptr;
  std::atomic<uint32_t> pending_worker_completions{0};
  V8TypedObjectArena *typed_object_arena = nullptr;
  GodotTSXTypedBindingRegistry *typed_binding_registry = nullptr;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_RUNTIME_VARIANT_V8
  void *context_guard_state = nullptr;
  void *registered_lifecycle_dispatch = nullptr;
  void *native_destroy_adapter = nullptr;
  int64_t next_session_timer_due_ms = 0;
  mutable uint64_t safe_not_due_until_tsc = 0;
  bool session_timers_pending = false;
  bool singleton_frame_in_use = false;
#endif
  void *script_instance_debug_setter = nullptr;
  void *console_drain_script = nullptr;
#endif
  bool debug_hook_enabled = false;
  bool explicit_debug_hook_enabled = false;
  mutable bool memory_sample_dirty = true;
  bool memory_gc_epilogue_installed = false;
  bool isolate_counted = false;
  bool persistent_isolate_entered = false;
  bool persistent_context_entered = false;
  mutable uint32_t active_v8_entry_depth = 0;
  mutable uint32_t cached_memory_sample_seq = 0;
  mutable uint32_t memory_sample_fast_tick = 0;
  uint64_t evaluation_count = 0;
  uint64_t function_call_count = 0;
  mutable MemorySample cached_memory_sample;
  void *platform = nullptr;
  void *allocator = nullptr;
  void *inspector_client = nullptr;
  void *inspector_channel = nullptr;
  void *inspector = nullptr;
  void *inspector_session = nullptr;
  V8NativeVariantWrapperState *native_variant_wrapper_state = nullptr;
  Dictionary last_typed_object_arena_teardown;
  Dictionary last_error;
  Array source_maps;
  Array debug_hook_events;
  uint64_t debug_hook_event_count = 0;
  Dictionary debug_hook_breakpoints;
  Dictionary debug_hook_script_urls;
  bool debug_hook_step_mode = false;
  bool debug_hook_source_line_step_mode = false;
  Dictionary debug_hook_source_line_step_origin;
  Array debug_hook_turn_counted_breakpoints;
  Dictionary last_debug_hook_pause;
  int64_t debug_hook_protocol_message_id = 1;
  V8CdpServer *cdp_server = nullptr;
  bool cdp_server_active = false;
  bool cdp_waiting_for_debugger = false;
  bool cdp_paused_in_message_loop = false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
#if GODOTTSX_RUNTIME_VARIANT_V8
  void (*session_timer_wake_cb)(void *) = nullptr;
  void *session_timer_wake_ctx = nullptr;
  void *fast_singleton_decline_symbol = nullptr;
  void *reusable_singleton_frame = nullptr;
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  uint64_t script_instance_data_inputs = 0;
  uint64_t script_instance_data_results = 0;
  uint64_t native_registration_status_replies = 0;
  uint64_t native_unregistration_status_replies = 0;
  uint64_t script_instance_debug_state_installs = 0;
  uint64_t script_instance_debug_setter_compiles = 0;
  uint64_t registered_lifecycle_calls = 0;
  uint64_t registered_lifecycle_declines = 0;
  uint64_t console_drain_compiles = 0;
  uint64_t console_drain_cache_hits = 0;
  uint64_t console_drain_empty_replies = 0;
  uint64_t console_drain_time_ns = 0;
#endif
#endif
#if GODOTTSX_ENABLE_TEST_PROBES
  String last_dispose_failure_stage;
  uint64_t dispose_typed_bindings_call_count = 0;
  uint64_t dispose_call_count = 0;
  void *gc_probe_state = nullptr;
  bool slot_storage_detached_before_isolate_dispose = false;
  bool isolate_dispose_completed_before_slot_storage_destroy = false;
  bool slot_storage_destroyed_after_isolate_dispose = false;
#endif
};

} // namespace godot
