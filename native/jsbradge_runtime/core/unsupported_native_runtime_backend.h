#pragma once

#include "jsbradge/native_js_runtime_backend.h"

namespace godot {

class UnsupportedNativeRuntimeBackend : public NativeJsRuntimeBackend {
public:
  UnsupportedNativeRuntimeBackend(const String &engine_name, const String &error_code);
  ~UnsupportedNativeRuntimeBackend() override = default;

  bool initialize() override;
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
  void dispose() override;

  String get_engine_name() const;
  String get_error_code() const;

private:
  Dictionary make_error(const String &phase, const String &detail = "") const;

  String engine_name;
  String error_code;
  Dictionary last_error;
};

} // namespace godot
