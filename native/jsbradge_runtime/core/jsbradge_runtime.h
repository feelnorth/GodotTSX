#pragma once

#include "jsbradge_build_config.h"
#include "jsbradge_typed_binding_registry.h"
#include "jsbradge_runtime_payload_store.h"
#include "v8_runtime.h"
#if !JSBRADGE_RUNTIME_VARIANT_V8
#include "javascriptcore_runtime.h"
#include "quickjs_runtime.h"
#include "unsupported_native_runtime_backend.h"
#endif

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/input_event.hpp>
#include <godot_cpp/classes/java_script_object.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/templates/hash_set.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class JsBradgeRuntime : public Node {
  GDCLASS(JsBradgeRuntime, Node)

public:
  using ScriptLanguageDebugSnapshotProvider = Dictionary (*)();
  using ScriptLanguageDebugSnapshotUpdater = void (*)(const Dictionary &snapshot);
  using ScriptLanguageDebugSnapshotClearer = void (*)();

  JsBradgeRuntime();
  ~JsBradgeRuntime() override;

  static void set_script_language_debug_bridge(
      ScriptLanguageDebugSnapshotProvider provider,
      ScriptLanguageDebugSnapshotUpdater updater,
      ScriptLanguageDebugSnapshotClearer clearer);

  void initialize_runtime(const Dictionary &options);
  Dictionary load_bundle_manifest(const Dictionary &manifest);
  bool is_bundle_manifest_loaded(const String &manifest_path) const;
  Dictionary dispatch_behaviour_event(const Dictionary &event);
  Dictionary register_ts_instance(const Dictionary &payload);
  Dictionary unregister_ts_instance(const String &handle);
  Dictionary call_ts_instance(const String &event_type, const Dictionary &payload);
  Dictionary call_typed_lifecycle(const String &instance_handle, int64_t method_id, const Array &args);
  Dictionary call_typed_lifecycle(const String &instance_handle, uint32_t method_id, const Variant **args, int arg_count);
  Dictionary reload_bundle();
  Dictionary get_runtime_snapshot() const;
  Dictionary get_runtime_health() const;
  Dictionary get_runtime_stability_report() const;
  Dictionary get_methodbind_ptrcall_report() const;
  Dictionary get_variant_cell_store_report() const;
#if JSBRADGE_ENABLE_TEST_PROBES
  Dictionary run_reload_transaction_failure_probe(
      const String &failure_stage,
      int64_t failure_ordinal = 0,
      bool fail_rollback = false);
  Dictionary run_v8_native_variant_cross_runtime_typed_call_probe(
      JsBradgeRuntime *source_runtime);
  Dictionary run_v8_typed_object_arena_probe(
      JsBradgeRuntime *other_runtime,
      const Variant &signal_reconnect_target = Variant());
  Dictionary run_typed_handle_store_exhaustion_probe();
  Dictionary run_engine_object_host_probe(
      Object *external_object,
      const Ref<RefCounted> &external_refcounted);
#endif
#if JSBRADGE_ENABLE_NATIVE_VARIANT_TESTS
  Dictionary run_native_variant_arena_self_test();
#endif
#if defined(DEBUG_ENABLED) || JSBRADGE_ENABLE_TEST_PROBES
  Dictionary run_v8_native_variant_container_self_test(int stress_wrapper_count);
#endif
#ifdef DEBUG_ENABLED
  Dictionary run_v8_native_variant_lifetime_self_test();
  Dictionary prepare_v8_native_variant_teardown_fixture(int wrapper_count);
#endif
  Dictionary run_native_binding_self_test();
  void run_runtime_gc();
  Dictionary debug_snapshot() const;
  Dictionary set_debug_breakpoint(const Dictionary &breakpoint);
  Dictionary clear_debug_breakpoint(const Dictionary &breakpoint);
  void clear_debug_breakpoints();
  Dictionary get_debug_protocol_snapshot() const;
  Dictionary pause_debugger(const Dictionary &reason);
  Dictionary resume_debugger();
  Dictionary step_debugger();
  Dictionary inspect_debug_variables(const Dictionary &query);
  Dictionary evaluate_debug_expression(const Dictionary &query);
#if !JSBRADGE_RUNTIME_VARIANT_V8
  Dictionary enable_quickjs_vm_debug_hook();
  Dictionary disable_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_source_line();
  Array drain_quickjs_vm_debug_hook_events();
#endif
  Dictionary get_script_language_debug_snapshot() const;
  void record_runtime_diagnostic(const Dictionary &diagnostic);
  Array get_recent_diagnostics() const;
  Array get_recent_console_entries();
  void record_commercial_script_diagnostic(const Dictionary &diagnostic);
  void register_script_instance();
  void unregister_script_instance();
  void dispose_runtime();
  void prepare_typed_abi_dispatcher(const Dictionary &options);
  Dictionary register_external_object(const String &handle, Object *object, const String &type_hint = String());
  void record_api_signal(const String &callback_id, const String &signal_name, const Array &args);
  void _on_api_signal_0(const String &callback_id, const String &signal_name);
  void _on_api_signal_1(const Variant &arg0, const String &callback_id, const String &signal_name);
  void _on_api_signal_2(const Variant &arg0, const Variant &arg1, const String &callback_id, const String &signal_name);
  void _on_api_signal_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id, const String &signal_name);
  void _on_api_signal_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id, const String &signal_name);
  void _ready() override;
  void _process(double delta) override;
  void _input(const Ref<InputEvent> &event) override;

protected:
  static void _bind_methods();
  void _notification(int what);

private:
  bool reject_v8_session_mutation(const String &operation);
  void dispose_runtime_internal(bool preserve_reload_state);
  bool initialized = false;
  bool bundle_loaded = false;
  String bundle_name;
  int instance_count = 0;
  Array recent_events;
  Array recent_dispatch_results;
  Array recent_diagnostics;
  Array recent_console_entries;
  Array commercial_script_diagnostics;
  Dictionary runtime_selection_options;
  Dictionary last_backend_session_teardown;
  Dictionary loaded_bundle_manifest;
  Dictionary committed_bundle_source_image;
  Dictionary script_records;
  Dictionary last_reload_result;
  Dictionary debug_breakpoints;
  Array recent_debug_hits;
  Dictionary debug_pause_reason;
#ifdef DEBUG_ENABLED
  Array test_packed_array_signature_overrides;
#endif
  String requested_runtime_engine =
      JSBRADGE_RUNTIME_VARIANT_V8 ? String("v8") : String("quickjs-ng");
  String native_runtime_platform =
      JSBRADGE_RUNTIME_VARIANT_V8 ? String("windows") : String("editor");
  String dispatcher_backend = "native-cpp";
  String engine_typed_host_mode = "engine-typed-host-required";
  String backend_selection_error;
  JsBradgeRuntimePayloadStore payload_store;
  JsBradgeTypedBindingRegistry typed_binding_registry;
  HashSet<uint64_t> backend_payload_handles;
  V8Runtime v8_backend;
#if JSBRADGE_RUNTIME_VARIANT_V8
  NativeJsRuntimeBackend *active_runtime_backend = &v8_backend;
#else
  QuickJsRuntime quickjs;
  JavaScriptCoreRuntime javascriptcore_backend;
  UnsupportedNativeRuntimeBackend nodejs_backend;
  NativeJsRuntimeBackend *active_runtime_backend = &quickjs;
#endif
  Dictionary input_mouse_down_edges;
  Dictionary input_mouse_up_edges;
  Dictionary input_touches;
  int64_t input_touch_start_edges = 0;
  uint32_t web_typed_abi_runtime_id = 0;
  bool active_backend_session_is_host = false;
  NativeJsRuntimeBackend *typed_bindings_backend = nullptr;
  bool typed_bindings_installed = false;
  bool debugger_paused = false;
  bool debug_step_mode = false;
  uint64_t dispatch_count = 0;
  uint64_t failed_dispatch_count = 0;
  uint64_t last_reload_unix_ms = 0;
  uint64_t reload_count = 0;
  uint64_t reload_failure_count = 0;
  uint64_t reload_rollback_count = 0;
  bool reload_in_progress = false;
  String reload_transaction_state = "idle";
  uint64_t gc_run_count = 0;
  uint64_t last_gc_unix_ms = 0;
  uint64_t memory_sample_count = 0;
  uint64_t peak_memory_used_size = 0;
  uint64_t peak_malloc_size = 0;
  Dictionary last_memory_sample;

  static ScriptLanguageDebugSnapshotProvider script_language_debug_snapshot_provider;
  static ScriptLanguageDebugSnapshotUpdater script_language_debug_snapshot_updater;
  static ScriptLanguageDebugSnapshotClearer script_language_debug_snapshot_clearer;

  Dictionary make_dispatch_error(const String &code, const String &message, const Dictionary &payload) const;
  Dictionary load_bundle_manifest_internal(
      const Dictionary &manifest,
      const Dictionary &source_image,
      Dictionary &out_source_image);
  Dictionary prepare_bundle_source_image(const Dictionary &manifest);
  Dictionary execute_bundle_source_image(
      const Dictionary &source_image,
      const Dictionary &selection_manifest,
      Dictionary &out_health_check);
  Dictionary reload_bundle_transaction(
      const Dictionary &candidate_manifest,
      const String &success_code);
  Dictionary preflight_reload_records(
      const Dictionary &records,
      Array &out_sorted_handles) const;
  Dictionary restore_reload_records(
      const Dictionary &records,
      const Array &sorted_handles,
      const String &phase,
      Dictionary &out_staged_records);
  Dictionary register_ts_instance_internal(
      const Dictionary &payload,
      bool publish_record);
  Dictionary teardown_reload_session();
  Dictionary finish_reload_transaction(
      const Dictionary &result,
      const String &state);
#if JSBRADGE_ENABLE_TEST_PROBES
  bool should_inject_reload_failure(
      const String &stage,
      int64_t ordinal) const;
#endif
#ifdef DEBUG_ENABLED
  Dictionary consume_test_packed_array_signature_override_environment();
  Dictionary apply_test_packed_array_signature_overrides(const Array &overrides);
#endif
  Dictionary make_dispatch_ok(const String &event_type, const Dictionary &payload, const Dictionary &js_result, uint64_t duration_usec) const;
  Dictionary make_dispatcher_stats() const;
  Dictionary attach_typed_object_metadata(Dictionary ref, Object *object);
  bool release_backend_payload_object_ref(const Variant &value);
  void release_backend_payload_handles();
  void register_builtin_typed_objects();
  NativeJsRuntimeBackend &runtime_backend();
  const NativeJsRuntimeBackend &runtime_backend() const;
  Dictionary call_runtime_function_at_safepoint(const String &function_name, const Dictionary &payload);
  Dictionary evaluate_runtime_source_at_safepoint(const String &source, const String &filename);
  Dictionary set_runtime_global_json_at_safepoint(const String &name, const Variant &value);
  JsBradgeVariantCellError flush_variant_cell_releases_at_safepoint();
  String normalize_requested_runtime_engine(const Dictionary &options) const;
  String normalize_native_runtime_platform(const Dictionary &options) const;
  bool enforce_engine_typed_host_mode(const Dictionary &options);
  NativeJsRuntimeBackend *select_runtime_backend_instance(const String &engine);
  Array available_engines_for_runtime_platform(const String &platform) const;
  bool runtime_engine_supported_for_platform(const String &platform, const String &engine) const;
  String build_gate_for_runtime_backend(const String &platform, const String &engine) const;
  String artifact_kind_for_runtime_backend(const String &platform, const String &engine) const;
  String target_evidence_gate_for_runtime_backend(const String &platform, const String &engine) const;
  bool target_evidence_required_for_runtime_backend(const String &platform, const String &engine) const;
  bool target_evidence_matches_runtime_backend(const Dictionary &manifest, const String &platform, const String &engine) const;
  bool target_evidence_closed_for_runtime_backend(const String &platform, const String &engine, const Dictionary &backend) const;
  String target_evidence_status_for_runtime_backend(const String &platform, const String &engine, bool target_evidence_closed) const;
  Dictionary make_backend_selection_diagnostic() const;
  Dictionary select_runtime_backend() const;
  void switch_backend_session(
      NativeJsRuntimeBackend *selected_backend,
      bool host_dispatcher);
  void teardown_backend_session();
  void install_typed_bindings_if_initialized();
  void dispose_typed_bindings_if_installed();
  bool install_web_typed_abi_v2_session();
  void dispose_web_typed_abi_v2_session();
  void emit_web_ts_lifecycle_event(const String &event_type, const Dictionary &payload);
  Dictionary make_debug_probe_state(const String &event_type, const Dictionary &payload) const;
  String make_debug_breakpoint_key(const Dictionary &breakpoint) const;
  String debug_method_for_event(const String &event_type) const;
  bool is_breakpoint_line_in_method_range(const Dictionary &breakpoint, const Dictionary &payload, const String &event_type) const;
  int64_t normalize_debug_hit_condition(const Dictionary &breakpoint) const;
  Dictionary check_debug_breakpoint_hit(const String &event_type, const Dictionary &payload);
  Dictionary make_debugger_paused_event(const String &event_type, const Dictionary &payload, const Dictionary &hit);
  void record_diagnostic(const Dictionary &diagnostic);
  void collect_console_entries();
  void sample_runtime_memory();
  void load_source_maps_from_manifest(const Dictionary &manifest, const String &manifest_path);
  void publish_debug_snapshot(const Dictionary &snapshot) const;
  Dictionary make_debug_snapshot_from_pause(const String &event_type, const Dictionary &payload, const Dictionary &hit, const Dictionary &variables) const;
  Dictionary make_debug_snapshot_from_diagnostic(const Dictionary &diagnostic) const;
#if JSBRADGE_ENABLE_TEST_PROBES
  String reload_probe_failure_stage;
  int64_t reload_probe_failure_ordinal = -1;
  bool reload_probe_fail_rollback = false;
#endif
  String default_dispatcher_backend() const;
  bool is_host_js_dispatcher() const;
#if JSBRADGE_ENABLE_TEST_PROBES
#endif
};

} // namespace godot
