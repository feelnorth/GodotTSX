#include "javascriptcore_runtime.h"

#include <godot_cpp/classes/json.hpp>

#if defined(__APPLE__)
#include <JavaScriptCore/JavaScriptCore.h>
#endif

#include <string>
#include <vector>

namespace godot {

#if defined(__APPLE__)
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

} // namespace
#endif

JavaScriptCoreRuntime::JavaScriptCoreRuntime() = default;

JavaScriptCoreRuntime::~JavaScriptCoreRuntime() {
  dispose();
}

bool JavaScriptCoreRuntime::initialize() {
#if defined(__APPLE__)
  if (context != nullptr) {
    return true;
  }
  context = JSGlobalContextCreate(nullptr);
  if (context == nullptr) {
    last_error = make_error("javascriptcore_context_create_failed", "JavaScriptCore context cannot be created.");
    return false;
  }
  inject_console_capture();
  return true;
#else
  last_error = make_error(
      "javascriptcore_runtime_not_available_on_this_platform",
      "JavaScriptCore runtime is only available on Apple platforms.");
  return false;
#endif
}

Dictionary JavaScriptCoreRuntime::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = "javascriptcore";
  descriptor["implemented"] = true;
  descriptor["active"] = context != nullptr;
  descriptor["selectionStatus"] = context != nullptr ? String("selected") : String("available");
  descriptor["selectionPolicy"] = "no-fallback";
#if defined(__APPLE__)
  descriptor["commercialSelectable"] = true;
  descriptor["dependencyStatus"] = "present";
#else
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "missing";
  descriptor["selectionStatus"] = "javascriptcore_runtime_not_available_on_this_platform";
#endif
  descriptor["artifactKind"] = "system-framework";
  descriptor["buildGate"] = "test:native-javascriptcore-runtime";
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = true;
  descriptor["runtimeContract"] = "jsbradge-jsenv-v1";
  return descriptor;
}

String JavaScriptCoreRuntime::evaluate(const String &source, const String &filename) {
#if defined(__APPLE__)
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

Dictionary JavaScriptCoreRuntime::call_function(const String &function_name, const Dictionary &payload) {
#if defined(__APPLE__)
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
#if defined(__APPLE__)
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
      "globalThis.__jsbradgeConsoleEntries = globalThis.__jsbradgeConsoleEntries || [];"
      "globalThis.console = globalThis.console || {};"
      "(function(){"
      "  function capture(level, args) {"
      "    const values = Array.prototype.slice.call(args).map(function(value) {"
      "      if (typeof value === 'string') return value;"
      "      try { return JSON.stringify(value); } catch (_) { return String(value); }"
      "    });"
      "    globalThis.__jsbradgeConsoleEntries.push({ level: level, message: values.join(' '), values: values, timestamp: Date.now ? Date.now() : 0 });"
      "  }"
      "  console.log = function(){ capture('log', arguments); };"
      "  console.warn = function(){ capture('warn', arguments); };"
      "  console.error = function(){ capture('error', arguments); };"
      "})();",
      "jsbradge-javascriptcore-console-capture.js");
}

Array JavaScriptCoreRuntime::drain_console_entries() {
  Array entries;
  if (context == nullptr) {
    return entries;
  }
  const String json_text = evaluate(
      "(function(){"
      "  const entries = globalThis.__jsbradgeConsoleEntries || [];"
      "  globalThis.__jsbradgeConsoleEntries = [];"
      "  return JSON.stringify(entries);"
      "})()",
      "jsbradge-javascriptcore-console-drain.js");
  Variant parsed = JSON::parse_string(json_text);
  if (parsed.get_type() == Variant::ARRAY) {
    return parsed;
  }
  return entries;
}

Dictionary JavaScriptCoreRuntime::enable_debug_hook() {
  return make_error("javascriptcore_debug_hook_unavailable", "JavaScriptCore C API debug hook is not wired yet.");
}

Dictionary JavaScriptCoreRuntime::disable_debug_hook() {
  Dictionary result;
  result["ok"] = true;
  result["enabled"] = false;
  return result;
}

Array JavaScriptCoreRuntime::drain_debug_hook_events() {
  return Array();
}

Dictionary JavaScriptCoreRuntime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
  Dictionary result;
  result["ok"] = false;
  result["errorCode"] = "javascriptcore_debug_hook_unavailable";
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}

Dictionary JavaScriptCoreRuntime::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
  Dictionary result;
  result["ok"] = true;
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}

void JavaScriptCoreRuntime::clear_debug_hook_breakpoints() {}

Dictionary JavaScriptCoreRuntime::step_debug_hook() {
  return enable_debug_hook();
}

Dictionary JavaScriptCoreRuntime::step_debug_hook_source_line(const Dictionary &origin) {
  Dictionary result = enable_debug_hook();
  result["origin"] = origin.duplicate(true);
  return result;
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
  return Dictionary();
}

void JavaScriptCoreRuntime::clear_last_debug_hook_pause() {}

void JavaScriptCoreRuntime::clear_debug_hook_pause_state() {}

void JavaScriptCoreRuntime::run_gc() {
#if defined(__APPLE__)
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
  return stats;
}

Dictionary JavaScriptCoreRuntime::get_memory_usage() const {
  Dictionary memory;
  memory["available"] = false;
  memory["engine"] = "javascriptcore";
  memory["reason"] = "javascriptcore_c_api_memory_stats_unavailable";
  return memory;
}

void JavaScriptCoreRuntime::dispose() {
#if defined(__APPLE__)
  if (context != nullptr) {
    JSGlobalContextRelease(static_cast<JSGlobalContextRef>(context));
  }
#endif
  context = nullptr;
  last_error.clear();
  source_maps.clear();
  console_entries.clear();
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

Dictionary JavaScriptCoreRuntime::normalize_exception(void *exception, const String &filename) const {
#if defined(__APPLE__)
  JSContextRef js_context = static_cast<JSContextRef>(context);
  Dictionary error = make_error(
      "javascriptcore_exception",
      js_value_to_string(js_context, static_cast<JSValueRef>(exception)),
      filename);
  return error;
#else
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
