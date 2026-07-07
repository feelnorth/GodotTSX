#pragma once

#include "javascriptcore_runtime.h"
#include "jsbradge_generic_binding_registry.h"
#include "jsbradge_typed_binding_registry.h"
#include "native_godot_object_store.h"
#include "quickjs_runtime.h"
#include "unsupported_native_runtime_backend.h"
#include "v8_runtime.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/input_event.hpp>
#include <godot_cpp/classes/java_script_object.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class JsBradgeRuntime : public Node, public NativeJsBridgeDispatcher {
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
  Dictionary call_ts_instance(const String &event_type, const Dictionary &payload);
  Dictionary call_typed_lifecycle(const String &instance_handle, int64_t method_id, const Array &args);
  Dictionary call_typed_lifecycle(const String &instance_handle, uint32_t method_id, const Variant **args, int arg_count);
  Dictionary reload_bundle();
  Dictionary get_runtime_snapshot() const;
  Dictionary get_runtime_health() const;
  Dictionary get_runtime_stability_report() const;
  Dictionary get_methodbind_ptrcall_report() const;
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
  Dictionary enable_quickjs_vm_debug_hook();
  Dictionary disable_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_source_line();
  Array drain_quickjs_vm_debug_hook_events();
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
  void record_api_callable(const String &callback_id, const Array &args);
  void _on_api_signal_0(const String &callback_id, const String &signal_name);
  void _on_api_signal_1(const Variant &arg0, const String &callback_id, const String &signal_name);
  void _on_api_signal_2(const Variant &arg0, const Variant &arg1, const String &callback_id, const String &signal_name);
  void _on_api_signal_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id, const String &signal_name);
  void _on_api_signal_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id, const String &signal_name);
  void _on_api_callable_0(const String &callback_id);
  void _on_api_callable_1(const Variant &arg0, const String &callback_id);
  void _on_api_callable_2(const Variant &arg0, const Variant &arg1, const String &callback_id);
  void _on_api_callable_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id);
  void _on_api_callable_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id);
  void _ready() override;
  void _input(const Ref<InputEvent> &event) override;
  String _on_web_typed_abi_dispatch_json(const Array &args);
  Dictionary dispatch_api_call(const String &op, const Dictionary &params) override;

protected:
  static void _bind_methods();

private:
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
  Dictionary loaded_bundle_manifest;
  Dictionary script_records;
  Dictionary debug_breakpoints;
  Array recent_debug_hits;
  Dictionary debug_pause_reason;
  String requested_runtime_engine = "quickjs-ng";
  String native_runtime_platform = "editor";
  String dispatcher_backend = "native-cpp";
  String backend_selection_error;
  QuickJsRuntime quickjs;
  V8Runtime v8_backend;
  JavaScriptCoreRuntime javascriptcore_backend;
  UnsupportedNativeRuntimeBackend nodejs_backend;
  NativeGodotObjectStore object_store;
  JsBradgeGenericBindingRegistry generic_binding_registry;
  JsBradgeTypedBindingRegistry typed_binding_registry;
  HashMap<uint64_t, StringName> typed_method_godot_names;
  Dictionary input_mouse_down_edges;
  Dictionary input_mouse_up_edges;
  Dictionary input_touches;
  int64_t input_touch_start_edges = 0;
  Ref<JavaScriptObject> web_dispatch_callback;
  bool web_typed_abi_dispatcher_registered = false;
  NativeJsRuntimeBackend *active_runtime_backend = &quickjs;
  NativeJsRuntimeBackend *typed_bindings_backend = nullptr;
  bool typed_bindings_installed = false;
  bool debugger_paused = false;
  bool debug_step_mode = false;
  uint64_t dispatch_count = 0;
  uint64_t failed_dispatch_count = 0;
  uint64_t last_reload_unix_ms = 0;
  uint64_t reload_count = 0;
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
  Dictionary make_dispatch_ok(const String &event_type, const Dictionary &payload, const Dictionary &js_result, uint64_t duration_usec) const;
  Dictionary make_dispatcher_stats() const;
  Dictionary dispatch_typed_object_call(const Dictionary &params);
  Dictionary dispatch_generic_typed_object_call(
      uint32_t class_id,
      uint32_t method_id,
      uint64_t typed_target_handle,
      const Array &decoded_args);
  Dictionary dispatch_typed_object_set(const Dictionary &params);
  Dictionary dispatch_typed_object_get(const Dictionary &params);
  Dictionary dispatch_typed_utility_call(const Dictionary &params);
  Dictionary dispatch_typed_builtin_call(const Dictionary &params);
  Dictionary dispatch_typed_input_call(const Dictionary &params);
  Dictionary attach_typed_object_metadata(Dictionary ref, Object *object);
  Variant encode_typed_api_variant(const Variant &value);
  void register_builtin_typed_objects();
  NativeJsRuntimeBackend &runtime_backend();
  const NativeJsRuntimeBackend &runtime_backend() const;
  String normalize_requested_runtime_engine(const Dictionary &options) const;
  String normalize_native_runtime_platform(const Dictionary &options) const;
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
  void install_typed_bindings_if_initialized();
  void dispose_typed_bindings_if_installed();
  void ensure_web_typed_abi_dispatcher();
  void emit_web_ts_lifecycle_event(const String &event_type, const Dictionary &payload);
  Node *resolve_bridge_runtime() const;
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
  String default_dispatcher_backend() const;
  bool is_host_js_dispatcher() const;
};

} // namespace godot
