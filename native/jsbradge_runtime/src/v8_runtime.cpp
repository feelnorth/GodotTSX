#include "v8_runtime.h"

#include <godot_cpp/classes/json.hpp>

#if defined(JSBRADGE_WITH_V8)
#include <libplatform/libplatform.h>
#include <v8.h>
#endif

namespace godot {

#if defined(JSBRADGE_WITH_V8)
namespace {

v8::Local<v8::String> make_v8_string(v8::Isolate *isolate, const String &value) {
  CharString utf8 = value.utf8();
  return v8::String::NewFromUtf8(isolate, utf8.get_data(), v8::NewStringType::kNormal).ToLocalChecked();
}

String v8_string_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String("") : String(*text);
}

} // namespace
#endif

V8Runtime::V8Runtime() = default;

V8Runtime::~V8Runtime() {
  dispose();
}

bool V8Runtime::initialize() {
#if defined(JSBRADGE_WITH_V8)
  if (isolate != nullptr && context != nullptr) {
    return true;
  }
  allocator = v8::ArrayBuffer::Allocator::NewDefaultAllocator();
  v8::Isolate::CreateParams create_params;
  create_params.array_buffer_allocator = static_cast<v8::ArrayBuffer::Allocator *>(allocator);
  isolate = v8::Isolate::New(create_params);
  if (isolate == nullptr) {
    last_error = make_error("v8_isolate_create_failed", "V8 isolate cannot be created.");
    return false;
  }
  v8::Isolate::Scope isolate_scope(static_cast<v8::Isolate *>(isolate));
  v8::HandleScope handle_scope(static_cast<v8::Isolate *>(isolate));
  v8::Local<v8::Context> local_context = v8::Context::New(static_cast<v8::Isolate *>(isolate));
  context = new v8::Global<v8::Context>(static_cast<v8::Isolate *>(isolate), local_context);
  inject_console_capture();
  return true;
#else
  last_error = make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
  return false;
#endif
}

Dictionary V8Runtime::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = "v8";
  descriptor["implemented"] = true;
  descriptor["active"] = isolate != nullptr && context != nullptr;
  descriptor["selectionStatus"] = isolate != nullptr && context != nullptr ? String("selected") : String("available");
  descriptor["selectionPolicy"] = "no-fallback";
#if defined(JSBRADGE_WITH_V8)
  descriptor["commercialSelectable"] = true;
  descriptor["dependencyStatus"] = "present";
#else
  descriptor["commercialSelectable"] = false;
  descriptor["dependencyStatus"] = "missing";
  descriptor["selectionStatus"] = "v8_runtime_dependency_missing";
#endif
  descriptor["artifactKind"] = "gdextension-dynamic-library";
  descriptor["buildGate"] = "test:native-v8-runtime";
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = true;
  descriptor["runtimeContract"] = "jsbradge-jsenv-v1";
  return descriptor;
}

String V8Runtime::evaluate(const String &source, const String &filename) {
#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return "v8_runtime_not_initialized";
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8::TryCatch try_catch(v8_isolate);
  v8::ScriptOrigin origin(make_v8_string(v8_isolate, filename));
  v8::Local<v8::Script> script;
  if (!v8::Script::Compile(local_context, make_v8_string(v8_isolate, source), &origin).ToLocal(&script)) {
    last_error = make_error("v8_script_compile_failed", v8_string_to_godot(v8_isolate, try_catch.Exception()), filename);
    return String(last_error.get("message", "v8_script_compile_failed"));
  }
  v8::Local<v8::Value> value;
  if (!script->Run(local_context).ToLocal(&value)) {
    last_error = make_error("v8_exception", v8_string_to_godot(v8_isolate, try_catch.Exception()), filename);
    return String(last_error.get("message", "v8_exception"));
  }
  evaluation_count += 1;
  return v8_string_to_godot(v8_isolate, value);
#else
  last_error = make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.", filename);
  return "v8_runtime_dependency_missing";
#endif
}

Dictionary V8Runtime::call_function(const String &function_name, const Dictionary &payload) {
#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return make_error("v8_runtime_not_initialized", "V8 runtime is not initialized.", function_name);
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8::TryCatch try_catch(v8_isolate);
  v8::Local<v8::Value> raw_function;
  if (!local_context->Global()->Get(local_context, make_v8_string(v8_isolate, function_name)).ToLocal(&raw_function) || !raw_function->IsFunction()) {
    return make_error("v8_function_missing", "V8 global function is missing.", function_name);
  }
  v8::Local<v8::Value> argument;
  if (!v8::JSON::Parse(local_context, make_v8_string(v8_isolate, dictionary_to_json(payload))).ToLocal(&argument)) {
    return make_error("v8_payload_parse_failed", "Failed to parse payload JSON.", function_name);
  }
  v8::Local<v8::Value> argv[1] = { argument };
  v8::Local<v8::Value> call_result;
  if (!raw_function.As<v8::Function>()->Call(local_context, local_context->Global(), 1, argv).ToLocal(&call_result)) {
    last_error = make_error("v8_exception", v8_string_to_godot(v8_isolate, try_catch.Exception()), function_name);
    return last_error.duplicate(true);
  }
  v8::Local<v8::String> json_result;
  if (!v8::JSON::Stringify(local_context, call_result).ToLocal(&json_result)) {
    return make_error("v8_result_stringify_failed", "Failed to stringify V8 result.", function_name);
  }
  function_call_count += 1;
  Dictionary result;
  result["ok"] = true;
  result["value"] = json_to_dictionary(v8_string_to_godot(v8_isolate, json_result));
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.", function_name);
#endif
}

Dictionary V8Runtime::set_global_json(const String &name, const Dictionary &value) {
#if defined(JSBRADGE_WITH_V8)
  const String source = "globalThis[" + JSON::stringify(name) + "] = " + dictionary_to_json(value) + "; ({ ok: true })";
  evaluate(source, "jsbradge-v8-set-global-json.js");
  Dictionary result;
  result["ok"] = true;
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.", name);
#endif
}

Dictionary V8Runtime::get_last_error() const {
  return last_error.duplicate(true);
}

void V8Runtime::register_source_map(const Dictionary &source_map) {
  source_maps.push_back(source_map.duplicate(true));
}

void V8Runtime::clear_source_maps() {
  source_maps.clear();
}

void V8Runtime::inject_console_capture() {
  if (isolate == nullptr || context == nullptr) {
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
      "jsbradge-v8-console-capture.js");
}

Array V8Runtime::drain_console_entries() {
  Array entries;
  if (isolate == nullptr || context == nullptr) {
    return entries;
  }
  Variant parsed = JSON::parse_string(evaluate(
      "(function(){ const entries = globalThis.__jsbradgeConsoleEntries || []; globalThis.__jsbradgeConsoleEntries = []; return JSON.stringify(entries); })()",
      "jsbradge-v8-console-drain.js"));
  return parsed.get_type() == Variant::ARRAY ? Array(parsed) : entries;
}

Dictionary V8Runtime::enable_debug_hook() {
  return make_error("v8_debug_hook_unavailable", "V8 inspector/debug hook is not wired yet.");
}

Dictionary V8Runtime::disable_debug_hook() {
  Dictionary result;
  result["ok"] = true;
  result["enabled"] = false;
  return result;
}

Array V8Runtime::drain_debug_hook_events() { return Array(); }
Dictionary V8Runtime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
  Dictionary result = enable_debug_hook();
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}
Dictionary V8Runtime::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
  Dictionary result;
  result["ok"] = true;
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}
void V8Runtime::clear_debug_hook_breakpoints() {}
Dictionary V8Runtime::step_debug_hook() { return enable_debug_hook(); }
Dictionary V8Runtime::step_debug_hook_source_line(const Dictionary &origin) {
  Dictionary result = enable_debug_hook();
  result["origin"] = origin.duplicate(true);
  return result;
}
void V8Runtime::reset_debug_hook_turn_state() {}
Dictionary V8Runtime::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary result = source_location.duplicate(true);
  result["ok"] = true;
  result["resolved"] = false;
  result["sourceMapEngine"] = "v8";
  return result;
}
Dictionary V8Runtime::get_last_debug_hook_pause() const { return Dictionary(); }
void V8Runtime::clear_last_debug_hook_pause() {}
void V8Runtime::clear_debug_hook_pause_state() {}
void V8Runtime::run_gc() {
#if defined(JSBRADGE_WITH_V8)
  if (isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);
  }
#endif
}

Dictionary V8Runtime::get_runtime_stats() const {
  Dictionary stats;
  stats["engine"] = "v8";
  stats["initialized"] = isolate != nullptr && context != nullptr;
  stats["evaluationCount"] = int64_t(evaluation_count);
  stats["functionCallCount"] = int64_t(function_call_count);
  stats["sourceMapCount"] = source_maps.size();
  return stats;
}

Dictionary V8Runtime::get_memory_usage() const {
  Dictionary memory;
  memory["available"] = false;
  memory["engine"] = "v8";
  memory["reason"] = "v8_memory_stats_not_wired";
  return memory;
}

void V8Runtime::dispose() {
#if defined(JSBRADGE_WITH_V8)
  if (context != nullptr && isolate != nullptr) {
    delete static_cast<v8::Global<v8::Context> *>(context);
  }
  if (isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->Dispose();
  }
  if (allocator != nullptr) {
    delete static_cast<v8::ArrayBuffer::Allocator *>(allocator);
  }
#endif
  context = nullptr;
  isolate = nullptr;
  allocator = nullptr;
  last_error.clear();
  source_maps.clear();
}

Dictionary V8Runtime::make_error(const String &code, const String &message, const String &filename) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["message"] = message;
  error["filename"] = filename;
  error["engine"] = "v8";
  return error;
}

String V8Runtime::dictionary_to_json(const Dictionary &value) const {
  return JSON::stringify(value);
}

Dictionary V8Runtime::json_to_dictionary(const String &value) const {
  Variant parsed = JSON::parse_string(value);
  if (parsed.get_type() == Variant::DICTIONARY) {
    return parsed;
  }
  Dictionary wrapped;
  wrapped["value"] = parsed;
  return wrapped;
}

} // namespace godot
