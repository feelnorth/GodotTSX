#pragma once

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeTypedBindingRegistry;

class NativeJsRuntimeBackend {
public:
  virtual ~NativeJsRuntimeBackend() = default;

  virtual bool initialize() = 0;
  virtual bool install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
    (void)registry;
    return true;
  }
  virtual bool dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
    (void)registry;
    return true;
  }
  virtual Dictionary get_backend_descriptor() const = 0;
  virtual String evaluate(const String &source, const String &filename) = 0;
  virtual Dictionary evaluate_checked(const String &source, const String &filename) = 0;
  virtual Dictionary call_function(const String &function_name, const Dictionary &payload) = 0;
  virtual Dictionary set_global_json(const String &name, const Dictionary &value) = 0;
  // Internal module-text transport; other backends retain their existing path.
  virtual Dictionary set_module_sources(const String &name, const Dictionary &value) {
    return set_global_json(name, value);
  }
  virtual Dictionary get_last_error() const = 0;
  virtual void register_source_map(const Dictionary &source_map) = 0;
  virtual void clear_source_maps() = 0;
  virtual void inject_console_capture() = 0;
  virtual Array drain_console_entries() = 0;
  virtual Dictionary enable_debug_hook() = 0;
  virtual Dictionary disable_debug_hook() = 0;
  virtual Array drain_debug_hook_events() = 0;
  virtual Dictionary set_debug_hook_breakpoint(const Dictionary &breakpoint) = 0;
  virtual Dictionary clear_debug_hook_breakpoint(const Dictionary &breakpoint) = 0;
  virtual void clear_debug_hook_breakpoints() = 0;
  virtual Dictionary step_debug_hook() = 0;
  virtual Dictionary step_debug_hook_source_line(const Dictionary &origin) = 0;
  virtual void reset_debug_hook_turn_state() = 0;
  virtual Dictionary resolve_source_location_to_generated(const Dictionary &source_location) const = 0;
  virtual Dictionary get_last_debug_hook_pause() const = 0;
  virtual void clear_last_debug_hook_pause() = 0;
  virtual void clear_debug_hook_pause_state() = 0;
  virtual void run_gc() = 0;
  virtual Dictionary get_runtime_stats() const = 0;
  virtual Dictionary get_memory_usage() const = 0;
  virtual void configure_worker_pool_dev_bundle(
      const Dictionary &module_sources,
      const Dictionary &parsed_manifest,
      bool hot_update_only = false) {
    (void)module_sources;
    (void)parsed_manifest;
    (void)hot_update_only;
  }
  virtual bool has_pending_worker_completions() const noexcept { return false; }
  virtual bool drain_worker_completions() { return false; }
  virtual void dispose() = 0;
};

} // namespace godot
