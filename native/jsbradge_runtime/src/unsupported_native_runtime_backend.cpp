#include "unsupported_native_runtime_backend.h"

#include <godot_cpp/variant/variant.hpp>

namespace godot {

static const char *NATIVE_ENGINE_NOT_IMPLEMENTED = "native_engine_not_implemented";
static const char *NODE_DEV_BACKEND_NOT_EMBEDDED = "node_dev_backend_not_embedded";

UnsupportedNativeRuntimeBackend::UnsupportedNativeRuntimeBackend(const String &engine_name, const String &error_code) :
    engine_name(engine_name),
    error_code(error_code) {}

bool UnsupportedNativeRuntimeBackend::initialize() {
  last_error = make_error("initialize");
  return false;
}

Dictionary UnsupportedNativeRuntimeBackend::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = engine_name;
  descriptor["implemented"] = false;
  descriptor["active"] = false;
  descriptor["selectionStatus"] = error_code;
  descriptor["selectionPolicy"] = "no-fallback";
  descriptor["commercialSelectable"] = false;
  if (engine_name == "nodejs") {
    descriptor["artifactKind"] = "external-dev-process";
    descriptor["buildGate"] = "test:node-dev-backend-contract";
  } else if (engine_name == "javascriptcore") {
    descriptor["artifactKind"] = "system-framework";
    descriptor["buildGate"] = "manual:jsc-backend-implementation";
  } else if (engine_name == "v8") {
    descriptor["artifactKind"] = "gdextension-dynamic-library";
    descriptor["buildGate"] = "manual:v8-backend-implementation";
  } else {
    descriptor["artifactKind"] = "gdextension-dynamic-library";
    descriptor["buildGate"] = "manual:unknown-native-backend-implementation";
  }
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = false;
  descriptor["runtimeContract"] = "jsbradge-jsenv-v1";
  descriptor["errorCode"] = error_code;
  return descriptor;
}

String UnsupportedNativeRuntimeBackend::evaluate(const String &source, const String &filename) {
  (void)source;
  (void)filename;
  last_error = make_error("evaluate", filename);
  return error_code;
}

Dictionary UnsupportedNativeRuntimeBackend::call_function(const String &function_name, const Dictionary &payload) {
  (void)payload;
  last_error = make_error("call_function", function_name);
  return last_error.duplicate(true);
}

Dictionary UnsupportedNativeRuntimeBackend::set_global_json(const String &name, const Dictionary &value) {
  (void)value;
  last_error = make_error("set_global_json", name);
  return last_error.duplicate(true);
}

Dictionary UnsupportedNativeRuntimeBackend::get_last_error() const {
  return last_error.duplicate(true);
}

void UnsupportedNativeRuntimeBackend::register_source_map(const Dictionary &source_map) {
  (void)source_map;
}

void UnsupportedNativeRuntimeBackend::clear_source_maps() {}

void UnsupportedNativeRuntimeBackend::inject_console_capture() {}

Array UnsupportedNativeRuntimeBackend::drain_console_entries() {
  return Array();
}

Dictionary UnsupportedNativeRuntimeBackend::enable_debug_hook() {
  last_error = make_error("enable_debug_hook");
  return last_error.duplicate(true);
}

Dictionary UnsupportedNativeRuntimeBackend::disable_debug_hook() {
  Dictionary result;
  result["ok"] = true;
  result["engine"] = engine_name;
  result["enabled"] = false;
  return result;
}

Array UnsupportedNativeRuntimeBackend::drain_debug_hook_events() {
  return Array();
}

Dictionary UnsupportedNativeRuntimeBackend::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
  (void)breakpoint;
  last_error = make_error("set_debug_hook_breakpoint");
  return last_error.duplicate(true);
}

Dictionary UnsupportedNativeRuntimeBackend::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
  (void)breakpoint;
  Dictionary result;
  result["ok"] = true;
  result["engine"] = engine_name;
  result["existed"] = false;
  return result;
}

void UnsupportedNativeRuntimeBackend::clear_debug_hook_breakpoints() {}

Dictionary UnsupportedNativeRuntimeBackend::step_debug_hook() {
  last_error = make_error("step_debug_hook");
  return last_error.duplicate(true);
}

Dictionary UnsupportedNativeRuntimeBackend::step_debug_hook_source_line(const Dictionary &origin) {
  (void)origin;
  last_error = make_error("step_debug_hook_source_line");
  return last_error.duplicate(true);
}

void UnsupportedNativeRuntimeBackend::reset_debug_hook_turn_state() {}

Dictionary UnsupportedNativeRuntimeBackend::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary resolved = source_location.duplicate(true);
  resolved["sourceMapReverseResolved"] = false;
  return resolved;
}

Dictionary UnsupportedNativeRuntimeBackend::get_last_debug_hook_pause() const {
  return Dictionary();
}

void UnsupportedNativeRuntimeBackend::clear_last_debug_hook_pause() {}

void UnsupportedNativeRuntimeBackend::clear_debug_hook_pause_state() {}

void UnsupportedNativeRuntimeBackend::run_gc() {}

Dictionary UnsupportedNativeRuntimeBackend::get_runtime_stats() const {
  Dictionary stats;
  stats["initialized"] = false;
  stats["engine"] = engine_name;
  stats["implemented"] = false;
  stats["commercialSelectable"] = false;
  stats["selectionPolicy"] = "no-fallback";
  stats["fallbackAllowed"] = false;
  stats["errorCode"] = error_code;
  stats["lastError"] = last_error.duplicate(true);
  return stats;
}

Dictionary UnsupportedNativeRuntimeBackend::get_memory_usage() const {
  Dictionary memory;
  memory["available"] = false;
  memory["engine"] = engine_name;
  memory["errorCode"] = error_code;
  return memory;
}

void UnsupportedNativeRuntimeBackend::dispose() {
  last_error.clear();
}

String UnsupportedNativeRuntimeBackend::get_engine_name() const {
  return engine_name;
}

String UnsupportedNativeRuntimeBackend::get_error_code() const {
  return error_code;
}

Dictionary UnsupportedNativeRuntimeBackend::make_error(const String &phase, const String &detail) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = error_code;
  error["error"] = error_code;
  error["message"] = "Requested native JS runtime backend is not embedded in this build.";
  error["engine"] = engine_name;
  error["phase"] = phase;
  error["detail"] = detail;
  error["selectionPolicy"] = "no-fallback";
  error["fallbackAllowed"] = false;
  error["fallbackApplied"] = false;
  error["commercialSelectable"] = false;
  return error;
}

} // namespace godot
