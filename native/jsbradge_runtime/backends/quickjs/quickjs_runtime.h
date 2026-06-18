#pragma once

#include "jsbradge/native_js_runtime_backend.h"

extern "C" {
#include "quickjs.h"
}

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime : public NativeJsRuntimeBackend {
public:
  QuickJsRuntime();
  ~QuickJsRuntime() override;

  void set_bridge_dispatcher(NativeJsBridgeDispatcher *dispatcher) override;
  bool initialize() override;
  void install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  void dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  Dictionary get_backend_descriptor() const override;
  String evaluate(const String &source, const String &filename) override;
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
  void dispose() override;
  Dictionary dispatch_bridge_call_json(const String &request_json);

private:
  static int handle_debug_hook(JSContext *ctx, const JSDebugHookInfo *info, void *opaque);
  void record_debug_hook_event(const JSDebugHookInfo *info);
  bool should_pause_for_debug_hook_event(const Dictionary &event);
  String make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const;
  bool source_path_matches(const String &event_source_path, const String &breakpoint_source_path) const;
  bool is_debug_hook_internal_source(const String &source_path) const;
  Dictionary make_error(const String &code, const String &message, const String &filename = "") const;
  Dictionary normalize_exception(JSValue exception, const String &filename) const;
  Array parse_stack_frames(const String &stack_text, const String &filename) const;
  Dictionary parse_stack_location(const String &line_text, const String &fallback_filename) const;
  Dictionary apply_source_map(const Dictionary &generated_location) const;
  Dictionary find_generated_source_map_mapping(const Dictionary &source_map, const String &source_path, int64_t source_line, int64_t source_column) const;
  Dictionary find_generated_standard_source_map_mapping(const Dictionary &source_map, const String &source_path, int64_t source_line, int64_t source_column) const;
  Dictionary find_explicit_source_map_mapping(const Dictionary &source_map, int64_t generated_line, int64_t generated_column) const;
  Dictionary find_standard_source_map_mapping(const Dictionary &source_map, int64_t generated_line, int64_t generated_column) const;
  int64_t decode_base64_vlq_value(const String &mappings, int64_t &index, bool &ok) const;
  int64_t decode_base64_char(char32_t value) const;
  bool skip_source_map_segment_tail(const String &mappings, int64_t &index) const;
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;
  void drain_pending_jobs();

  JSRuntime *runtime = nullptr;
  JSContext *context = nullptr;
  NativeJsBridgeDispatcher *bridge_dispatcher = nullptr;
  Dictionary last_error;
  Array source_maps;
  bool debug_hook_enabled = false;
  Array debug_hook_events;
  uint64_t debug_hook_event_count = 0;
  Dictionary debug_hook_breakpoints;
  bool debug_hook_step_mode = false;
  bool debug_hook_source_line_step_mode = false;
  Dictionary debug_hook_source_line_step_origin;
  Array debug_hook_turn_counted_breakpoints;
  Dictionary last_debug_hook_pause;
};

} // namespace godot
