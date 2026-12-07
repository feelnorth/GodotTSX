#pragma once

#include "jsbradge/native_js_runtime_backend.h"

#include <atomic>

namespace godot {

class JavaScriptCoreRuntime : public NativeJsRuntimeBackend {
public:
  JavaScriptCoreRuntime();
  ~JavaScriptCoreRuntime() override;

  bool initialize() override;
  bool install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  bool dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) override;
  Dictionary get_backend_descriptor() const override;
  String evaluate(const String &source, const String &filename) override;
  Dictionary evaluate_checked(const String &source, const String &filename) override;
  Dictionary call_function(const String &function_name, const Dictionary &payload) override;
  Dictionary set_global_json(const String &name, const Dictionary &value) override;
  Dictionary set_module_sources(const String &name, const Dictionary &value) override;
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
  void configure_worker_pool_dev_bundle(
      const Dictionary &module_sources,
      const Dictionary &parsed_manifest,
      bool hot_update_only = false) override;
  bool has_pending_worker_completions() const noexcept override;
  bool drain_worker_completions() override;
  void dispose() override;

  void *get_raw_js_context() const noexcept { return context; }
  void *get_worker_pool_state_raw() const noexcept { return worker_pool_state; }
  void set_worker_pool_state_raw(void *state) noexcept { worker_pool_state = state; }
  void note_worker_completion_ready() noexcept {
    pending_worker_completions.store(true, std::memory_order_release);
  }
  void clear_worker_completion_ready_flag() noexcept {
    pending_worker_completions.store(false, std::memory_order_release);
  }
  bool peek_worker_completion_ready_flag() const noexcept {
    return pending_worker_completions.load(std::memory_order_acquire);
  }

private:
  bool configure_external_inspector();
  Dictionary make_debug_hook_result(bool enabled) const;
  void record_debug_hook_event(const String &method, const Dictionary &details);
  String make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const;
  Dictionary make_error(const String &code, const String &message, const String &filename = "") const;
  Dictionary normalize_exception(const void *exception, const String &filename) const;
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;

  void *context = nullptr;
  void *worker_pool_state = nullptr;
  std::atomic<bool> pending_worker_completions{false};
  Dictionary last_error;
  Array source_maps;
  Array console_entries;
  bool debug_hook_enabled = false;
  bool inspector_configured = false;
  Array debug_hook_events;
  uint64_t debug_hook_event_count = 0;
  Dictionary debug_hook_breakpoints;
  bool debug_hook_step_mode = false;
  bool debug_hook_source_line_step_mode = false;
  Dictionary debug_hook_source_line_step_origin;
  Dictionary last_debug_hook_pause;
  uint64_t evaluation_count = 0;
  uint64_t function_call_count = 0;
};

} // namespace godot
