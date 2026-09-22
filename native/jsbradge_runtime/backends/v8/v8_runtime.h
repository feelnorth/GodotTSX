#pragma once

#include "../../core/jsbradge_build_config.h"
#include "jsbradge/native_js_runtime_backend.h"

namespace godot {

class V8InspectorChannelBridge;
class V8InspectorClientBridge;
struct V8NativeVariantWrapperState;
class V8TypedObjectArena;

Dictionary shutdown_v8_runtime_platform();

class V8Runtime : public NativeJsRuntimeBackend {
public:
  V8Runtime();
  ~V8Runtime() override;

  bool initialize() override;
  bool install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  bool dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  Dictionary get_backend_descriptor() const override;
  String evaluate(const String &source, const String &filename) override;
  Dictionary evaluate_checked(const String &source, const String &filename) override;
  Dictionary call_function(const String &function_name, const Dictionary &payload) override;
  Dictionary set_global_json(const String &name, const Dictionary &value) override;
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
  Dictionary get_memory_usage() const override;
  bool is_in_use() const;
  void dispose() override;
#if JSBRADGE_ENABLE_TEST_PROBES
  Dictionary run_native_variant_cross_runtime_typed_call_probe(
      V8Runtime *source_runtime,
      JsBradgeTypedBindingRegistry *source_registry,
      JsBradgeTypedBindingRegistry *target_registry);
  Dictionary run_typed_object_arena_probe(
      V8Runtime *other_runtime,
      JsBradgeTypedBindingRegistry *target_registry,
      JsBradgeTypedBindingRegistry *other_registry,
      Object *signal_reconnect_target = nullptr);
#endif
#if defined(DEBUG_ENABLED) || JSBRADGE_ENABLE_TEST_PROBES
  Dictionary run_native_variant_container_self_test(
      JsBradgeTypedBindingRegistry *registry,
      int stress_wrapper_count);
#endif
#ifdef DEBUG_ENABLED
  Dictionary run_native_variant_lifetime_self_test(
      JsBradgeTypedBindingRegistry *registry);
  Dictionary prepare_native_variant_teardown_fixture(
      JsBradgeTypedBindingRegistry *registry,
      int wrapper_count);
#endif

private:
  friend class V8InspectorChannelBridge;
  friend class V8InspectorClientBridge;
#if JSBRADGE_ENABLE_TEST_PROBES
  friend Dictionary run_v8_runtime_function_callable_dispose_probe();
#endif

  bool ensure_debug_hook_session();
  void dispatch_debug_protocol(const Dictionary &message);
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
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;
  bool drain_pending_jobs();

  void *platform = nullptr;
  void *isolate = nullptr;
  void *context = nullptr;
  void *allocator = nullptr;
  void *inspector_client = nullptr;
  void *inspector_channel = nullptr;
  void *inspector = nullptr;
  void *inspector_session = nullptr;
  V8NativeVariantWrapperState *native_variant_wrapper_state = nullptr;
  V8TypedObjectArena *typed_object_arena = nullptr;
  Dictionary last_typed_object_arena_teardown;
  Dictionary last_error;
  JsBradgeTypedBindingRegistry *typed_binding_registry = nullptr;
  Array source_maps;
  bool debug_hook_enabled = false;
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
  uint64_t evaluation_count = 0;
  uint64_t function_call_count = 0;
  bool isolate_counted = false;
#if JSBRADGE_ENABLE_TEST_PROBES
  void *gc_probe_state = nullptr;
  bool slot_storage_detached_before_isolate_dispose = false;
  bool isolate_dispose_completed_before_slot_storage_destroy = false;
  bool slot_storage_destroyed_after_isolate_dispose = false;
#endif
};

} // namespace godot
