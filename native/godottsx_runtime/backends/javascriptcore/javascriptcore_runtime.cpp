#include "javascriptcore_runtime.h"

#include "javascriptcore_typed_bindings.h"
#include "javascriptcore_worker_pool.h"

#include <godot_cpp/classes/json.hpp>

#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
#include <JavaScriptCore/JavaScriptCore.h>
#include <dlfcn.h>
#endif

#include <string>
#include <vector>

namespace godot {

#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
namespace {

JSStringRef make_js_string(const String &value) {
  CharString utf8 = value.utf8();
  return JSStringCreateWithUTF8CString(utf8.get_data());
}

String js_string_to_godot(JSStringRef value) {
  if (value == nullptr) {
    return "";
  }
  const size_t capacity = JSStringGetMaximumUTF8CStringSize(value);
  std::vector<char> buffer(capacity);
  JSStringGetUTF8CString(value, buffer.data(), capacity);
  return String(buffer.data());
}

String js_value_to_string(JSContextRef context, JSValueRef value) {
  if (value == nullptr) {
    return "";
  }
  JSStringRef text = JSValueToStringCopy(context, value, nullptr);
  String result = js_string_to_godot(text);
  if (text != nullptr) {
    JSStringRelease(text);
  }
  return result;
}

using JSGlobalContextSetInspectableFn = void (*)(JSGlobalContextRef, bool);
using JSGlobalContextSetNameFn = void (*)(JSGlobalContextRef, JSStringRef);

bool javascriptcore_typed_bindings_installed(JSContextRef context) {
  if (context == nullptr) return false;
  JSStringRef property_name =
      JSStringCreateWithUTF8CString("__godottsxTypedGodot");
  JSValueRef exception = nullptr;
  JSValueRef typed_namespace = JSObjectGetProperty(
      context,
      JSContextGetGlobalObject(context),
      property_name,
      &exception);
  JSStringRelease(property_name);
  return exception == nullptr && typed_namespace != nullptr &&
      JSValueIsObject(context, typed_namespace);
}

} // namespace
#endif

JavaScriptCoreRuntime::JavaScriptCoreRuntime() = default;

JavaScriptCoreRuntime::~JavaScriptCoreRuntime() {
  dispose();
}

bool JavaScriptCoreRuntime::initialize() {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context != nullptr) {
    return true;
  }
  context = JSGlobalContextCreate(nullptr);
  if (context == nullptr) {
    last_error = make_error("javascriptcore_context_create_failed", "JavaScriptCore context cannot be created.");
    return false;
  }
  if (debug_hook_enabled) {
    configure_external_inspector();
  }
  inject_console_capture();
  (void)ensure_jsc_worker_and_parallel_aot_installed(this, context);
  return true;
#else
  last_error = make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
  return false;
#endif
}

bool JavaScriptCoreRuntime::install_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr || registry == nullptr) {
    return false;
  }
  register_typed_godot_bindings(static_cast<JSContextRef>(context), registry);
  return javascriptcore_typed_bindings_installed(
      static_cast<JSContextRef>(context));
#else
  (void)registry;
  return false;
#endif
}

bool JavaScriptCoreRuntime::dispose_typed_godot_bindings(GodotTSXTypedBindingRegistry *registry) {
  if (registry == nullptr) return false;
  dispose_javascriptcore_typed_godot_bindings(registry);
  return true;
}

Dictionary JavaScriptCoreRuntime::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = "javascriptcore";
  descriptor["implemented"] = true;
  descriptor["active"] = context != nullptr;
  descriptor["selectionStatus"] = context != nullptr ? String("selected") : String("available");
  descriptor["selectionPolicy"] = "no-fallback";
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "present";
#else
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "missing";
  descriptor["selectionStatus"] = "javascriptcore_runtime_not_available_on_this_platform";
#endif
  descriptor["artifactKind"] = "system-framework";
  descriptor["buildGate"] = "";
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = true;
  descriptor["runtimeContract"] = "godottsx-jsenv-v1";
  return descriptor;
}

String JavaScriptCoreRuntime::evaluate(const String &source, const String &filename) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  last_error.clear();
  if (context == nullptr && !initialize()) {
    return "javascriptcore_runtime_not_initialized";
  }

  JSContextRef js_context = static_cast<JSContextRef>(context);
  JSStringRef script = make_js_string(source);
  JSStringRef source_url = make_js_string(filename);
  JSValueRef exception = nullptr;
  JSValueRef value = JSEvaluateScript(js_context, script, nullptr, source_url, 1, &exception);
  JSStringRelease(script);
  JSStringRelease(source_url);
  evaluation_count += 1;

  if (exception != nullptr) {
    last_error = normalize_exception(exception, filename);
    return String(last_error.get("message", "javascriptcore_exception"));
  }

  return js_value_to_string(js_context, value);
#else
  last_error = make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.",
      filename);
  return "javascriptcore_runtime_not_available_on_this_platform";
#endif
}

Dictionary JavaScriptCoreRuntime::evaluate_checked(
    const String &source,
    const String &filename) {
  const String value = evaluate(source, filename);
  if (!last_error.is_empty()) {
    return last_error.duplicate(true);
  }
  Dictionary result;
  result["ok"] = true;
  result["value"] = value;
  result["filename"] = filename;
  return result;
}

Dictionary JavaScriptCoreRuntime::call_function(const String &function_name, const Dictionary &payload) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr && !initialize()) {
    return make_error("javascriptcore_runtime_not_initialized", "JavaScriptCore runtime is not initialized.", function_name);
  }

  JSContextRef js_context = static_cast<JSContextRef>(context);
  JSObjectRef global = JSContextGetGlobalObject(js_context);
  JSStringRef name = make_js_string(function_name);
  JSValueRef exception = nullptr;
  JSValueRef raw_function = JSObjectGetProperty(js_context, global, name, &exception);
  JSStringRelease(name);
  if (exception != nullptr) {
    last_error = normalize_exception(exception, function_name);
    return last_error.duplicate(true);
  }

  JSObjectRef function = JSValueToObject(js_context, raw_function, &exception);
  if (exception != nullptr || function == nullptr || !JSObjectIsFunction(js_context, function)) {
    return make_error("javascriptcore_function_missing", "JavaScriptCore global function is missing.", function_name);
  }

  JSStringRef payload_json = make_js_string(dictionary_to_json(payload));
  JSValueRef argument = JSValueMakeFromJSONString(js_context, payload_json);
  JSStringRelease(payload_json);
  if (argument == nullptr) {
    return make_error("javascriptcore_payload_parse_failed", "Failed to parse payload JSON.", function_name);
  }

  JSValueRef arguments[1] = { argument };
  JSValueRef call_result = JSObjectCallAsFunction(js_context, function, global, 1, arguments, &exception);
  function_call_count += 1;
  if (exception != nullptr) {
    last_error = normalize_exception(exception, function_name);
    return last_error.duplicate(true);
  }

  JSStringRef json_result = JSValueCreateJSONString(js_context, call_result, 0, &exception);
  if (exception != nullptr || json_result == nullptr) {
    return make_error("javascriptcore_result_stringify_failed", "Failed to stringify JavaScriptCore result.", function_name);
  }
  Dictionary value = json_to_dictionary(js_string_to_godot(json_result));
  JSStringRelease(json_result);

  Dictionary result;
  result["ok"] = true;
  result["value"] = value;
  return result;
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.",
      function_name);
#endif
}

Dictionary JavaScriptCoreRuntime::set_global_json(const String &name, const Dictionary &value) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr && !initialize()) {
    return make_error("javascriptcore_runtime_not_initialized", "JavaScriptCore runtime is not initialized.", name);
  }
  JSContextRef js_context = static_cast<JSContextRef>(context);
  JSObjectRef global = JSContextGetGlobalObject(js_context);
  JSStringRef property_name = make_js_string(name);
  JSStringRef value_json = make_js_string(dictionary_to_json(value));
  JSValueRef parsed = JSValueMakeFromJSONString(js_context, value_json);
  JSStringRelease(value_json);
  if (parsed == nullptr) {
    JSStringRelease(property_name);
    return make_error("javascriptcore_global_json_parse_failed", "Failed to parse global JSON value.", name);
  }
  JSValueRef exception = nullptr;
  JSObjectSetProperty(js_context, global, property_name, parsed, kJSPropertyAttributeNone, &exception);
  JSStringRelease(property_name);
  if (exception != nullptr) {
    last_error = normalize_exception(exception, name);
    return last_error.duplicate(true);
  }
  Dictionary result;
  result["ok"] = true;
  return result;
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.",
      name);
#endif
}

Dictionary JavaScriptCoreRuntime::set_module_sources(const String &name, const Dictionary &value) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr && !initialize()) {
    return make_error("javascriptcore_runtime_not_initialized", "JavaScriptCore runtime is not initialized.", name);
  }
  Array keys = value.keys();
  for (int64_t i = 0; i < keys.size(); ++i) {
    const Variant src = value[keys[i]];
    if (Variant(keys[i]).get_type() != Variant::STRING ||
        (src.get_type() != Variant::STRING && src.get_type() != Variant::PACKED_BYTE_ARRAY)) {
      return set_global_json(name, value);
    }
  }
  JSContextRef js_context = static_cast<JSContextRef>(context);
  JSObjectRef map_obj = JSObjectMake(js_context, nullptr, nullptr);
  for (int64_t i = 0; i < keys.size(); ++i) {
    JSStringRef mod_key = make_js_string(String(keys[i]));
    const Variant src = value[keys[i]];
    JSStringRef mod_src = nullptr;
    if (src.get_type() == Variant::PACKED_BYTE_ARRAY) {
      const PackedByteArray bytes = src;
      std::string utf8_text;
      if (bytes.size() > 0) {
        utf8_text.assign(reinterpret_cast<const char *>(bytes.ptr()), static_cast<size_t>(bytes.size()));
      }
      mod_src = JSStringCreateWithUTF8CString(utf8_text.c_str());
    } else {
      mod_src = make_js_string(String(src));
    }
    JSObjectSetProperty(
        js_context,
        map_obj,
        mod_key,
        JSValueMakeString(js_context, mod_src),
        kJSPropertyAttributeNone,
        nullptr);
    JSStringRelease(mod_src);
    JSStringRelease(mod_key);
  }
  JSStringRef prop_name = make_js_string(name);
  JSValueRef exception = nullptr;
  JSObjectSetProperty(
      js_context,
      JSContextGetGlobalObject(js_context),
      prop_name,
      map_obj,
      kJSPropertyAttributeNone,
      &exception);
  JSStringRelease(prop_name);
  if (exception != nullptr) {
    last_error = normalize_exception(exception, name);
    return last_error.duplicate(true);
  }
  Dictionary result;
  result["ok"] = true;
  return result;
#else
  return set_global_json(name, value);
#endif
}

Dictionary JavaScriptCoreRuntime::get_last_error() const {
  return last_error.duplicate(true);
}

void JavaScriptCoreRuntime::register_source_map(const Dictionary &source_map) {
  source_maps.push_back(source_map.duplicate(true));
}

void JavaScriptCoreRuntime::clear_source_maps() {
  source_maps.clear();
}

void JavaScriptCoreRuntime::inject_console_capture() {
  if (context == nullptr) {
    return;
  }
  evaluate(
      "globalThis.__godottsxConsoleEntries = globalThis.__godottsxConsoleEntries || [];"
      "globalThis.console = globalThis.console || {};"
      "(function(){"
      "  function capture(level, args) {"
      "    const values = Array.prototype.slice.call(args).map(function(value) {"
      "      if (typeof value === 'string') return value;"
      "      try { return JSON.stringify(value); } catch (_) { return String(value); }"
      "    });"
      "    globalThis.__godottsxConsoleEntries.push({ level: level, message: values.join(' '), values: values, timestamp: Date.now ? Date.now() : 0 });"
      "  }"
      "  console.log = function(){ capture('log', arguments); };"
      "  console.warn = function(){ capture('warn', arguments); };"
      "  console.error = function(){ capture('error', arguments); };"
      "})();",
      "godottsx-javascriptcore-console-capture.js");
}

Array JavaScriptCoreRuntime::drain_console_entries() {
  Array entries;
  if (context == nullptr) {
    return entries;
  }
  const String json_text = evaluate(
      "(function(){"
      "  const entries = globalThis.__godottsxConsoleEntries || [];"
      "  globalThis.__godottsxConsoleEntries = [];"
      "  return JSON.stringify(entries);"
      "})()",
      "godottsx-javascriptcore-console-drain.js");
  Variant parsed = JSON::parse_string(json_text);
  if (parsed.get_type() == Variant::ARRAY) {
    return parsed;
  }
  return entries;
}

Dictionary JavaScriptCoreRuntime::enable_debug_hook() {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr && !initialize()) {
    return make_error("javascriptcore_runtime_not_initialized", "JavaScriptCore runtime is not initialized.");
  }
  debug_hook_enabled = true;
  inspector_configured = configure_external_inspector();
  Dictionary details;
  details["externalInspectorRequired"] = true;
  details["inspectorConfigured"] = inspector_configured;
  record_debug_hook_event("Debugger.enable", details);
  return make_debug_hook_result(true);
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
#endif
}

Dictionary JavaScriptCoreRuntime::disable_debug_hook() {
  Dictionary result;
  debug_hook_enabled = false;
  result["ok"] = true;
  result["enabled"] = false;
  result["eventCount"] = int64_t(debug_hook_event_count);
  result["schemaVersion"] = "godottsx-javascriptcore-inspector-debug-hook-v1";
  return result;
}

Array JavaScriptCoreRuntime::drain_debug_hook_events() {
  Array drained = debug_hook_events.duplicate(true);
  debug_hook_events.clear();
  return drained;
}

Dictionary JavaScriptCoreRuntime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }
  Dictionary normalized = breakpoint.duplicate(true);
  normalized["vmHookBreakpoint"] = true;
  normalized["enabled"] = bool(Variant(normalized.get("enabled", true)));
  normalized["externalInspectorRequired"] = true;
  normalized["programmaticPause"] = false;
  if (!normalized.has("hitCount")) {
    normalized["hitCount"] = int64_t(0);
  }
  const String key = make_debug_hook_breakpoint_key(normalized);
  normalized["key"] = key;
  debug_hook_breakpoints[key] = normalized;
  Dictionary details;
  details["breakpoint"] = normalized.duplicate(true);
  details["externalInspectorRequired"] = true;
  record_debug_hook_event("Debugger.setBreakpointByUrl", details);
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["breakpoint"] = normalized;
  result["externalInspectorRequired"] = true;
  result["programmaticPause"] = false;
  return result;
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
#endif
}

Dictionary JavaScriptCoreRuntime::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_hook_breakpoint_key(breakpoint);
  const bool existed = debug_hook_breakpoints.has(key);
  if (existed) {
    debug_hook_breakpoints.erase(key);
  }
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["existed"] = existed;
  result["remainingBreakpointCount"] = int64_t(debug_hook_breakpoints.size());
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}

void JavaScriptCoreRuntime::clear_debug_hook_breakpoints() {
  debug_hook_breakpoints.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

Dictionary JavaScriptCoreRuntime::step_debug_hook() {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }
  debug_hook_step_mode = true;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  Dictionary details;
  details["externalInspectorRequired"] = true;
  details["programmaticPause"] = false;
  record_debug_hook_event("Debugger.stepOver", details);
  Dictionary result;
  result["ok"] = true;
  result["vmHookStep"] = true;
  result["enabled"] = debug_hook_enabled;
  result["externalInspectorRequired"] = true;
  result["programmaticPause"] = false;
  return result;
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
#endif
}

Dictionary JavaScriptCoreRuntime::step_debug_hook_source_line(const Dictionary &origin) {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = true;
  debug_hook_source_line_step_origin = origin.duplicate(true);
  Dictionary details;
  details["origin"] = debug_hook_source_line_step_origin.duplicate(true);
  details["externalInspectorRequired"] = true;
  details["programmaticPause"] = false;
  record_debug_hook_event("Debugger.stepOver", details);
  Dictionary result;
  result["ok"] = true;
  result["vmHookSourceLineStep"] = true;
  result["enabled"] = debug_hook_enabled;
  result["origin"] = debug_hook_source_line_step_origin.duplicate(true);
  result["externalInspectorRequired"] = true;
  result["programmaticPause"] = false;
  return result;
#else
  return make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
#endif
}

void JavaScriptCoreRuntime::reset_debug_hook_turn_state() {}

Dictionary JavaScriptCoreRuntime::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary result = source_location.duplicate(true);
  result["ok"] = true;
  result["resolved"] = false;
  result["sourceMapEngine"] = "javascriptcore";
  return result;
}

Dictionary JavaScriptCoreRuntime::get_last_debug_hook_pause() const {
  return last_debug_hook_pause.duplicate(true);
}

void JavaScriptCoreRuntime::clear_last_debug_hook_pause() {
  last_debug_hook_pause.clear();
}

void JavaScriptCoreRuntime::clear_debug_hook_pause_state() {
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

bool JavaScriptCoreRuntime::configure_external_inspector() {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context == nullptr) {
    return false;
  }
  JSGlobalContextRef global_context = static_cast<JSGlobalContextRef>(context);
  void *set_inspectable_symbol = dlsym(RTLD_DEFAULT, "JSGlobalContextSetInspectable");
  if (set_inspectable_symbol == nullptr) {
    return false;
  }
  auto set_inspectable = reinterpret_cast<JSGlobalContextSetInspectableFn>(set_inspectable_symbol);
  set_inspectable(global_context, true);

  void *set_name_symbol = dlsym(RTLD_DEFAULT, "JSGlobalContextSetName");
  if (set_name_symbol != nullptr) {
    auto set_name = reinterpret_cast<JSGlobalContextSetNameFn>(set_name_symbol);
    JSStringRef name = make_js_string("GodotTSX JavaScriptCore Runtime");
    set_name(global_context, name);
    JSStringRelease(name);
  }
  return true;
#else
  return false;
#endif
}

Dictionary JavaScriptCoreRuntime::make_debug_hook_result(bool enabled) const {
  Dictionary result;
  result["ok"] = true;
  result["enabled"] = enabled;
  result["eventCount"] = int64_t(debug_hook_event_count);
  result["schemaVersion"] = "godottsx-javascriptcore-inspector-debug-hook-v1";
  result["externalInspectorRequired"] = true;
  result["inspectorConfigured"] = inspector_configured;
  result["programmaticPause"] = false;
  return result;
}

void JavaScriptCoreRuntime::record_debug_hook_event(const String &method, const Dictionary &details) {
  debug_hook_event_count += 1;
  Dictionary event;
  event["schemaVersion"] = "godottsx-javascriptcore-inspector-debug-hook-event-v1";
  event["engine"] = "javascriptcore";
  event["eventIndex"] = int64_t(debug_hook_event_count);
  event["method"] = method;
  event["externalInspectorRequired"] = true;
  event["programmaticPause"] = false;
  event["details"] = details.duplicate(true);
  debug_hook_events.push_back(event);
  while (debug_hook_events.size() > 200) {
    debug_hook_events.remove_at(0);
  }
}

String JavaScriptCoreRuntime::make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get("generatedSourcePath", breakpoint.get("sourcePath", breakpoint.get("filename", ""))));
  const int64_t line = int64_t(breakpoint.get("generatedLine", breakpoint.get("line", 0)));
  const int64_t column = int64_t(breakpoint.get("generatedColumn", breakpoint.get("column", 0)));
  return source_path + String(":") + String::num_int64(line) + String(":") + String::num_int64(column);
}

void JavaScriptCoreRuntime::run_gc() {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context != nullptr) {
    JSGarbageCollect(static_cast<JSContextRef>(context));
  }
#endif
}

Dictionary JavaScriptCoreRuntime::get_runtime_stats() const {
  Dictionary stats;
  stats["engine"] = "javascriptcore";
  stats["initialized"] = context != nullptr;
  stats["evaluationCount"] = int64_t(evaluation_count);
  stats["functionCallCount"] = int64_t(function_call_count);
  stats["sourceMapCount"] = source_maps.size();
  Dictionary debug_hook;
  debug_hook["enabled"] = debug_hook_enabled;
  debug_hook["eventCount"] = int64_t(debug_hook_event_count);
  debug_hook["pendingEventCount"] = int64_t(debug_hook_events.size());
  debug_hook["capacity"] = int64_t(200);
  debug_hook["engine"] = "javascriptcore";
  debug_hook["schemaVersion"] = "godottsx-javascriptcore-inspector-debug-hook-v1";
  debug_hook["breakpointCount"] = int64_t(debug_hook_breakpoints.size());
  debug_hook["stepMode"] = debug_hook_step_mode;
  debug_hook["sourceLineStepMode"] = debug_hook_source_line_step_mode;
  debug_hook["sourceLineStepOrigin"] = debug_hook_source_line_step_origin.duplicate(true);
  debug_hook["lastPause"] = last_debug_hook_pause.duplicate(true);
  debug_hook["externalInspectorRequired"] = true;
  debug_hook["inspectorConfigured"] = inspector_configured;
  debug_hook["programmaticPause"] = false;
  Dictionary local_variables;
  local_variables["nativeLocalsAvailable"] = true;
  local_variables["nativeLocalsCompleteness"] = "external-web-inspector-scope-chain";
  local_variables["commercialBlocker"] = "";
  debug_hook["localVariables"] = local_variables;
  stats["javascriptCoreInspectorDebugHook"] = debug_hook;
  return stats;
}

Dictionary JavaScriptCoreRuntime::get_memory_usage() const {
  Dictionary memory;
  memory["available"] = false;
  memory["engine"] = "javascriptcore";
  memory["reason"] = "javascriptcore_c_api_memory_stats_unavailable";
  return memory;
}

void JavaScriptCoreRuntime::configure_worker_pool_dev_bundle(
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only) {
  configure_jsc_worker_pool_dev_bundle(this, module_sources, parsed_manifest, hot_update_only);
}

bool JavaScriptCoreRuntime::has_pending_worker_completions() const noexcept {
  return has_pending_jsc_worker_completions(this);
}

bool JavaScriptCoreRuntime::drain_worker_completions() {
  return drain_jsc_worker_pool_completions(this);
}

void JavaScriptCoreRuntime::dispose() {
  shutdown_jsc_worker_pool(this);
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  if (context != nullptr) {
    JSGlobalContextRelease(static_cast<JSGlobalContextRef>(context));
  }
#endif
  context = nullptr;
  last_error.clear();
  source_maps.clear();
  console_entries.clear();
  debug_hook_enabled = false;
  inspector_configured = false;
  debug_hook_events.clear();
  debug_hook_event_count = 0;
  debug_hook_breakpoints.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

Dictionary JavaScriptCoreRuntime::make_error(const String &code, const String &message, const String &filename) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["message"] = message;
  error["filename"] = filename;
  error["engine"] = "javascriptcore";
  return error;
}

Dictionary JavaScriptCoreRuntime::normalize_exception(const void *exception, const String &filename) const {
#if defined(__APPLE__) || defined(GODOTTSX_JSC_HOST_SYNTAX_CHECK)
  JSContextRef js_context = static_cast<JSContextRef>(context);
  Dictionary error = make_error(
      "javascriptcore_exception",
      js_value_to_string(js_context, static_cast<JSValueRef>(exception)),
      filename);
  return error;
#else
  (void)exception;
  return make_error("javascriptcore_exception", "JavaScriptCore exception.", filename);
#endif
}

String JavaScriptCoreRuntime::dictionary_to_json(const Dictionary &value) const {
  return JSON::stringify(value);
}

Dictionary JavaScriptCoreRuntime::json_to_dictionary(const String &value) const {
  Variant parsed = JSON::parse_string(value);
  if (parsed.get_type() == Variant::DICTIONARY) {
    return parsed;
  }
  Dictionary wrapped;
  wrapped["value"] = parsed;
  return wrapped;
}

} // namespace godot
