#include "v8_runtime.h"

#include "v8_typed_bindings.h"

#include <godot_cpp/classes/json.hpp>

#if defined(JSBRADGE_WITH_V8)
#include <libplatform/libplatform.h>
#include <v8.h>
#include <v8-inspector.h>
#endif

#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <mutex>
#include <vector>

namespace godot {

#if defined(JSBRADGE_WITH_V8)
namespace {

std::once_flag g_v8_platform_once;
std::unique_ptr<v8::Platform> g_v8_platform;

void v8_native_trace(const char *message) {
  const char *enabled = std::getenv("JSBRADGE_NATIVE_TRACE");
  if (enabled == nullptr || enabled[0] == '\0') {
    return;
  }
  std::fprintf(stderr, "[jsbradge-v8-trace] %s\n", message);
  std::fflush(stderr);
}

int default_v8_max_old_space_mb() {
  return 4096;
}

int configured_v8_max_old_space_mb() {
  const char *raw = std::getenv("JSBRADGE_V8_MAX_OLD_SPACE_MB");
  if (raw == nullptr || raw[0] == '\0') {
    return default_v8_max_old_space_mb();
  }
  const int parsed = std::atoi(raw);
  if (parsed < 256) {
    return default_v8_max_old_space_mb();
  }
  if (parsed > 8192) {
    return 8192;
  }
  return parsed;
}

std::string make_v8_startup_flags() {
  return std::string("--stack_size=856 --max_old_space_size=") + std::to_string(configured_v8_max_old_space_mb());
}

void ensure_v8_platform_initialized() {
  std::call_once(g_v8_platform_once, []() {
    v8_native_trace("platform:flags-before");
    const std::string flags = make_v8_startup_flags();
    v8::V8::SetFlagsFromString(flags.c_str(), static_cast<int>(flags.size()));
    v8_native_trace("platform:new-default-before");
    g_v8_platform = v8::platform::NewDefaultPlatform();
    v8_native_trace("platform:initialize-platform-before");
    v8::V8::InitializePlatform(g_v8_platform.get());
    v8_native_trace("platform:initialize-v8-before");
    v8::V8::Initialize();
    v8_native_trace("platform:initialized");
  });
}

v8::Local<v8::String> make_v8_string(v8::Isolate *isolate, const String &value) {
  CharString utf8 = value.utf8();
  return v8::String::NewFromUtf8(isolate, utf8.get_data(), v8::NewStringType::kNormal).ToLocalChecked();
}

String v8_string_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String("") : String(*text);
}

String inspector_string_view_to_godot(const v8_inspector::StringView &view) {
  if (view.length() == 0) {
    return "";
  }
  if (view.is8Bit()) {
    String result;
    result.parse_utf8(reinterpret_cast<const char *>(view.characters8()), view.length());
    return result;
  }
  String result;
  for (size_t index = 0; index < view.length(); index += 1) {
    result += String::chr(view.characters16()[index]);
  }
  return result;
}

class InspectorStringView {
public:
  explicit InspectorStringView(const String &value) : utf8(value.utf8()) {}

  v8_inspector::StringView view() const {
    return v8_inspector::StringView(reinterpret_cast<const uint8_t *>(utf8.get_data()), utf8.length());
  }

private:
  CharString utf8;
};

} // namespace

class V8InspectorClientBridge : public v8_inspector::V8InspectorClient {
public:
  explicit V8InspectorClientBridge(V8Runtime *runtime) : owner(runtime) {}

  v8::Local<v8::Context> ensureDefaultContextInGroup(int contextGroupId) override {
    if (owner == nullptr || contextGroupId != 1 || owner->isolate == nullptr || owner->context == nullptr) {
      return v8::Local<v8::Context>();
    }
    return static_cast<v8::Global<v8::Context> *>(owner->context)->Get(static_cast<v8::Isolate *>(owner->isolate));
  }

  void runMessageLoopOnPause(int contextGroupId) override {
    (void)contextGroupId;
  }

  void quitMessageLoopOnPause() override {}

private:
  V8Runtime *owner = nullptr;
};

class V8InspectorChannelBridge : public v8_inspector::V8Inspector::Channel {
public:
  explicit V8InspectorChannelBridge(V8Runtime *runtime) : owner(runtime) {}

  void sendResponse(int callId, std::unique_ptr<v8_inspector::StringBuffer> message) override {
    (void)callId;
    if (owner != nullptr && message != nullptr) {
      owner->record_debug_hook_protocol_message(inspector_string_view_to_godot(message->string()), true);
    }
  }

  void sendNotification(std::unique_ptr<v8_inspector::StringBuffer> message) override {
    if (owner != nullptr && message != nullptr) {
      owner->record_debug_hook_protocol_message(inspector_string_view_to_godot(message->string()), false);
    }
  }

  void flushProtocolNotifications() override {}

private:
  V8Runtime *owner = nullptr;
};

void jsbradge_v8_bridge_call_json(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  V8Runtime *runtime = nullptr;
  if (!args.Data().IsEmpty() && args.Data()->IsExternal()) {
    runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
  }
  Dictionary result;
  if (runtime == nullptr || args.Length() < 1) {
    result["ok"] = false;
    result["errorCode"] = "native_bridge_callback_missing";
  } else {
    result = runtime->dispatch_bridge_call_json(v8_string_to_godot(isolate, args[0]));
  }
  v8::Local<v8::Context> local_context = isolate->GetCurrentContext();
  v8::Local<v8::Value> parsed;
  if (v8::JSON::Parse(local_context, make_v8_string(isolate, JSON::stringify(result))).ToLocal(&parsed)) {
    args.GetReturnValue().Set(parsed);
  }
}
#endif

V8Runtime::V8Runtime() = default;

V8Runtime::~V8Runtime() {
  dispose();
}

void V8Runtime::set_bridge_dispatcher(NativeJsBridgeDispatcher *dispatcher) {
  bridge_dispatcher = dispatcher;
}

bool V8Runtime::initialize() {
#if defined(JSBRADGE_WITH_V8)
  v8_native_trace("initialize:begin");
  if (isolate != nullptr && context != nullptr) {
    v8_native_trace("initialize:already-ready");
    return true;
  }
  ensure_v8_platform_initialized();
  v8_native_trace("initialize:platform-ready");
  platform = g_v8_platform.get();
  allocator = v8::ArrayBuffer::Allocator::NewDefaultAllocator();
  v8::Isolate::CreateParams create_params;
  create_params.array_buffer_allocator = static_cast<v8::ArrayBuffer::Allocator *>(allocator);
  v8_native_trace("initialize:isolate-new-before");
  isolate = v8::Isolate::New(create_params);
  v8_native_trace("initialize:isolate-new-after");
  if (isolate == nullptr) {
    last_error = make_error("v8_isolate_create_failed", "V8 isolate cannot be created.");
    return false;
  }
  v8::Isolate::Scope isolate_scope(static_cast<v8::Isolate *>(isolate));
  v8::HandleScope handle_scope(static_cast<v8::Isolate *>(isolate));
  v8_native_trace("initialize:context-new-before");
  v8::Local<v8::Context> local_context = v8::Context::New(static_cast<v8::Isolate *>(isolate));
  context = new v8::Global<v8::Context>(static_cast<v8::Isolate *>(isolate), local_context);
  v8_native_trace("initialize:bridge-callback-before");
  install_bridge_callback();
  v8_native_trace("initialize:console-capture-before");
  inject_console_capture();
  v8_native_trace("initialize:end");
  return true;
#else
  last_error = make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
  return false;
#endif
}

void V8Runtime::install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr || registry == nullptr) {
    return;
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  register_typed_godot_bindings(isolate, &local_context, registry);
#else
  (void)registry;
#endif
}

void V8Runtime::dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
  dispose_v8_typed_godot_bindings(registry);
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
  Dictionary inspector;
#if defined(JSBRADGE_WITH_V8)
  inspector["enabled"] = true;
#else
  inspector["enabled"] = false;
#endif
  inspector["protocol"] = "v8-inspector";
  inspector["debugHookSchema"] = "jsbradge-v8-inspector-debug-hook-v1";
  inspector["targetEvidence"] = "native-v8-windows-target-evidence";
  descriptor["inspector"] = inspector;
  Dictionary source_map;
  source_map["enabled"] = true;
  source_map["locationMapping"] = "x_jsbradgeLineMappings";
  source_map["runtimeResolution"] = "v8-inspector-generated-to-ts-source";
  descriptor["sourceMap"] = source_map;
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
  drain_pending_jobs();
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
  drain_pending_jobs();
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

Dictionary V8Runtime::dispatch_bridge_call_json(const String &request_json) {
  Variant parsed = JSON::parse_string(request_json);
  if (parsed.get_type() != Variant::DICTIONARY) {
    return make_error("native_bridge_request_invalid", "Native bridge request must be a JSON object.");
  }
  Dictionary request = parsed;
  const String op = String(request.get("op", ""));
  Dictionary params;
  if (request.has("params") && Variant(request["params"]).get_type() == Variant::DICTIONARY) {
    params = request["params"];
  }
  if (op.is_empty()) {
    return make_error("native_bridge_op_missing", "Native bridge request op is required.");
  }
  if (bridge_dispatcher == nullptr) {
    return make_error("native_bridge_dispatcher_missing", "Native bridge dispatcher is not installed.", op);
  }
  return bridge_dispatcher->dispatch_api_call(op, params);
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
#if defined(JSBRADGE_WITH_V8)
  if (!ensure_debug_hook_session()) {
    return make_error("v8_inspector_session_init_failed", "V8 inspector session cannot be initialized.");
  }
  debug_hook_enabled = true;
  Dictionary runtime_enable;
  runtime_enable["id"] = debug_hook_protocol_message_id++;
  runtime_enable["method"] = "Runtime.enable";
  dispatch_debug_protocol(runtime_enable);

  Dictionary debugger_enable;
  debugger_enable["id"] = debug_hook_protocol_message_id++;
  debugger_enable["method"] = "Debugger.enable";
  dispatch_debug_protocol(debugger_enable);
  return make_debug_hook_result(true);
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
#endif
}

Dictionary V8Runtime::disable_debug_hook() {
  Dictionary result;
  result["ok"] = true;
  debug_hook_enabled = false;
  result["enabled"] = false;
  result["eventCount"] = int64_t(debug_hook_event_count);
  return result;
}

Array V8Runtime::drain_debug_hook_events() {
  Array drained = debug_hook_events.duplicate(true);
  debug_hook_events.clear();
  return drained;
}

Dictionary V8Runtime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
#if defined(JSBRADGE_WITH_V8)
  Dictionary normalized = resolve_source_location_to_generated(breakpoint);
  normalized["vmHookBreakpoint"] = true;
  normalized["enabled"] = bool(Variant(normalized.get("enabled", true)));
  if (!normalized.has("hitCount")) {
    normalized["hitCount"] = int64_t(0);
  }
  const String key = make_debug_hook_breakpoint_key(normalized);
  normalized["key"] = key;
  debug_hook_breakpoints[key] = normalized;
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }

  const String source_path = String(normalized.get("generatedSourcePath", normalized.get("sourcePath", normalized.get("filename", ""))));
  const int64_t line = int64_t(normalized.get("generatedLine", normalized.get("line", 0)));
  const int64_t column = int64_t(normalized.get("generatedColumn", normalized.get("column", 0)));
  Dictionary params;
  params["url"] = source_path;
  params["lineNumber"] = line > 0 ? line - 1 : int64_t(0);
  params["columnNumber"] = column > 0 ? column : int64_t(0);
  params["condition"] = "";
  Dictionary request;
  request["id"] = debug_hook_protocol_message_id++;
  request["method"] = "Debugger.setBreakpointByUrl";
  request["params"] = params;
  dispatch_debug_protocol(request);

  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["breakpoint"] = normalized;
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
#endif
}

Dictionary V8Runtime::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
  const String key = make_debug_hook_breakpoint_key(breakpoint);
  const bool existed = debug_hook_breakpoints.has(key);
  if (existed) {
    debug_hook_breakpoints.erase(key);
  }
  last_debug_hook_pause.clear();
  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["existed"] = existed;
  result["remainingBreakpointCount"] = int64_t(debug_hook_breakpoints.size());
  result["breakpoint"] = breakpoint.duplicate(true);
  return result;
}

void V8Runtime::clear_debug_hook_breakpoints() {
  debug_hook_breakpoints.clear();
  debug_hook_turn_counted_breakpoints.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

Dictionary V8Runtime::step_debug_hook() {
#if defined(JSBRADGE_WITH_V8)
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_step_mode = true;
  Dictionary request;
  request["id"] = debug_hook_protocol_message_id++;
  request["method"] = "Debugger.stepOver";
  dispatch_debug_protocol(request);
  static_cast<v8_inspector::V8InspectorSession *>(inspector_session)->schedulePauseOnNextStatement(
      InspectorStringView("jsbradge-v8-step").view(),
      InspectorStringView("{\"reason\":\"jsbradge-v8-step\"}").view());

  Dictionary result;
  result["ok"] = true;
  result["vmHookStep"] = true;
  result["enabled"] = debug_hook_enabled;
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
#endif
}

Dictionary V8Runtime::step_debug_hook_source_line(const Dictionary &origin) {
#if defined(JSBRADGE_WITH_V8)
  Dictionary enabled = enable_debug_hook();
  if (!bool(Variant(enabled.get("ok", false)))) {
    return enabled;
  }
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = true;
  debug_hook_source_line_step_origin = origin.duplicate(true);
  Dictionary request;
  request["id"] = debug_hook_protocol_message_id++;
  request["method"] = "Debugger.stepOver";
  dispatch_debug_protocol(request);
  static_cast<v8_inspector::V8InspectorSession *>(inspector_session)->schedulePauseOnNextStatement(
      InspectorStringView("jsbradge-v8-source-line-step").view(),
      InspectorStringView("{\"reason\":\"jsbradge-v8-source-line-step\"}").view());

  Dictionary result;
  result["ok"] = true;
  result["vmHookSourceLineStep"] = true;
  result["enabled"] = debug_hook_enabled;
  result["origin"] = debug_hook_source_line_step_origin.duplicate(true);
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define JSBRADGE_WITH_V8 and provide V8 headers/libraries.");
#endif
}

void V8Runtime::reset_debug_hook_turn_state() {
  debug_hook_turn_counted_breakpoints.clear();
}

Dictionary V8Runtime::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary resolved = source_location.duplicate(true);
  const String source_path = String(source_location.get("sourceMapIdentity", source_location.get("mappedSourcePath", source_location.get("sourcePath", ""))));
  const int64_t source_line = int64_t(source_location.get("mappedLine", source_location.get("line", 0)));
  const int64_t source_column = int64_t(source_location.get("mappedColumn", source_location.get("column", 0)));
  resolved["ok"] = true;
  resolved["sourceMapEngine"] = "v8";
  if (source_path.is_empty() || source_line <= 0) {
    resolved["resolved"] = false;
    resolved["sourceMapReverseResolved"] = false;
    return resolved;
  }

  for (int64_t map_index = 0; map_index < source_maps.size(); map_index += 1) {
    if (Variant(source_maps[map_index]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary mapping = find_generated_source_map_mapping(source_maps[map_index], source_path, source_line, source_column);
    if (mapping.is_empty()) {
      continue;
    }
    resolved["sourceMapIdentity"] = source_path;
    resolved["mappedSourcePath"] = source_path;
    resolved["mappedLine"] = source_line;
    resolved["mappedColumn"] = source_column;
    resolved["generatedSourcePath"] = String(mapping.get("generatedSourcePath", mapping.get("file", "")));
    resolved["generatedLine"] = int64_t(mapping.get("generatedLine", source_line));
    resolved["generatedColumn"] = int64_t(mapping.get("generatedColumn", source_column));
    resolved["sourceMapReverseResolved"] = true;
    resolved["resolved"] = true;
    return resolved;
  }

  resolved["resolved"] = false;
  resolved["sourceMapReverseResolved"] = false;
  return resolved;
}

Dictionary V8Runtime::get_last_debug_hook_pause() const {
  return last_debug_hook_pause.duplicate(true);
}

void V8Runtime::clear_last_debug_hook_pause() {
  last_debug_hook_pause.clear();
}

void V8Runtime::clear_debug_hook_pause_state() {
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_turn_counted_breakpoints.clear();
  last_debug_hook_pause.clear();
}

bool V8Runtime::ensure_debug_hook_session() {
#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return false;
    }
  }
  if (inspector_session != nullptr) {
    return true;
  }

  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);

  inspector_client = new V8InspectorClientBridge(this);
  inspector_channel = new V8InspectorChannelBridge(this);
  inspector = v8_inspector::V8Inspector::create(
      v8_isolate,
      static_cast<V8InspectorClientBridge *>(inspector_client)).release();
  if (inspector == nullptr) {
    return false;
  }

  InspectorStringView context_name("JsBradge V8 Runtime");
  v8_inspector::V8ContextInfo context_info(local_context, 1, context_name.view());
  InspectorStringView origin("jsbradge://v8");
  context_info.origin = origin.view();
  static_cast<v8_inspector::V8Inspector *>(inspector)->contextCreated(context_info);
  v8_inspector::StringView state;
#if V8_MAJOR_VERSION >= 10
  inspector_session = static_cast<v8_inspector::V8Inspector *>(inspector)
      ->connect(1, static_cast<V8InspectorChannelBridge *>(inspector_channel), state, v8_inspector::V8Inspector::kFullyTrusted)
      .release();
#else
  inspector_session = static_cast<v8_inspector::V8Inspector *>(inspector)
      ->connect(1, static_cast<V8InspectorChannelBridge *>(inspector_channel), state)
      .release();
#endif
  return inspector_session != nullptr;
#else
  return false;
#endif
}

void V8Runtime::dispatch_debug_protocol(const Dictionary &message) {
#if defined(JSBRADGE_WITH_V8)
  if (inspector_session == nullptr) {
    return;
  }
  const String text = dictionary_to_json(message);
  InspectorStringView protocol_message(text);
  static_cast<v8_inspector::V8InspectorSession *>(inspector_session)->dispatchProtocolMessage(protocol_message.view());
#else
  (void)message;
#endif
}

void V8Runtime::record_debug_hook_protocol_message(const String &message, bool response) {
  Variant parsed = JSON::parse_string(message);
  if (parsed.get_type() != Variant::DICTIONARY) {
    return;
  }
  Dictionary protocol_message = parsed;
  const String method = String(protocol_message.get("method", ""));
  if (method == "Debugger.scriptParsed" && Variant(protocol_message.get("params", Dictionary())).get_type() == Variant::DICTIONARY) {
    Dictionary params = protocol_message["params"];
    const String script_id = String(params.get("scriptId", ""));
    const String url = String(params.get("url", ""));
    if (!script_id.is_empty()) {
      debug_hook_script_urls[script_id] = url;
    }
  }
  if (method == "Debugger.paused") {
    record_debug_hook_pause(protocol_message);
  }

  debug_hook_event_count += 1;
  Dictionary event;
  event["schemaVersion"] = "jsbradge-v8-inspector-protocol-event-v1";
  event["engine"] = "v8";
  event["eventIndex"] = int64_t(debug_hook_event_count);
  event["response"] = response;
  event["method"] = method;
  event["protocolMessage"] = protocol_message;
  debug_hook_events.push_back(event);
  while (debug_hook_events.size() > 200) {
    debug_hook_events.remove_at(0);
  }
}

void V8Runtime::record_debug_hook_pause(const Dictionary &protocol_message) {
  if (Variant(protocol_message.get("params", Dictionary())).get_type() != Variant::DICTIONARY) {
    return;
  }
  Dictionary params = protocol_message["params"];
  Array call_frames;
  if (Variant(params.get("callFrames", Array())).get_type() == Variant::ARRAY) {
    call_frames = params["callFrames"];
  }

  Dictionary pause;
  pause["schemaVersion"] = "jsbradge-v8-inspector-debug-hook-event-v1";
  pause["engine"] = "v8";
  pause["reason"] = String(params.get("reason", ""));
  pause["callFrames"] = call_frames.duplicate(true);
  pause["scopeChainAvailable"] = !call_frames.is_empty();
  pause["nativeLocalsAvailable"] = !call_frames.is_empty();
  pause["nativeLocalsCompleteness"] = "inspector-scope-chain-remote-objects";
  pause["vmHookStep"] = debug_hook_step_mode;
  pause["vmHookSourceLineStep"] = debug_hook_source_line_step_mode;
  pause["vmHookBreakpoint"] = false;

  Array hit_breakpoints;
  if (Variant(params.get("hitBreakpoints", Array())).get_type() == Variant::ARRAY) {
    hit_breakpoints = params["hitBreakpoints"];
  }
  pause["hitBreakpoints"] = hit_breakpoints.duplicate(true);
  if (!hit_breakpoints.is_empty()) {
    pause["vmHookBreakpoint"] = true;
  }

  if (!call_frames.is_empty() && Variant(call_frames[0]).get_type() == Variant::DICTIONARY) {
    Dictionary frame = call_frames[0];
    Dictionary location;
    if (Variant(frame.get("location", Dictionary())).get_type() == Variant::DICTIONARY) {
      location = frame["location"];
    }
    const String script_id = String(location.get("scriptId", ""));
    const String script_url = String(frame.get("url", debug_hook_script_urls.get(script_id, "")));
    const int64_t generated_line = int64_t(location.get("lineNumber", 0)) + 1;
    const int64_t generated_column = int64_t(location.get("columnNumber", 0));
    Dictionary generated_location;
    generated_location["sourcePath"] = script_url;
    generated_location["sourceMapIdentity"] = script_url;
    generated_location["line"] = generated_line;
    generated_location["column"] = generated_column;
    Dictionary mapped_location = apply_source_map(generated_location);
    pause["filename"] = script_url;
    pause["generatedSourcePath"] = script_url;
    pause["generatedLine"] = generated_line;
    pause["generatedColumn"] = generated_column;
    pause["mappedSourcePath"] = String(mapped_location.get("sourcePath", script_url));
    pause["mappedLine"] = int64_t(mapped_location.get("line", generated_line));
    pause["mappedColumn"] = int64_t(mapped_location.get("column", generated_column));
    pause["sourceMapIdentity"] = String(mapped_location.get("sourceMapIdentity", pause["mappedSourcePath"]));
    pause["sourceMapResolved"] = bool(Variant(mapped_location.get("sourceMapResolved", false)));
  }

  if (bool(Variant(pause.get("vmHookBreakpoint", false)))) {
    pause["code"] = "debugger_v8_inspector_breakpoint_pause";
  } else if (debug_hook_source_line_step_mode) {
    pause["code"] = "debugger_v8_inspector_source_line_step_pause";
  } else if (debug_hook_step_mode) {
    pause["code"] = "debugger_v8_inspector_step_pause";
  } else {
    pause["code"] = "debugger_v8_inspector_pause";
  }

  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause = pause.duplicate(true);
}

Dictionary V8Runtime::make_debug_hook_result(bool enabled) const {
  Dictionary result;
  result["ok"] = true;
  result["enabled"] = enabled;
  result["eventCount"] = int64_t(debug_hook_event_count);
  result["schemaVersion"] = "jsbradge-v8-inspector-debug-hook-v1";
  return result;
}

String V8Runtime::make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get("generatedSourcePath", breakpoint.get("sourcePath", breakpoint.get("filename", ""))));
  const int64_t line = int64_t(breakpoint.get("generatedLine", breakpoint.get("line", 0)));
  const int64_t column = int64_t(breakpoint.get("generatedColumn", breakpoint.get("column", 0)));
  return source_path + String(":") + String::num_int64(line) + String(":") + String::num_int64(column);
}

bool V8Runtime::source_path_matches(const String &event_source_path, const String &breakpoint_source_path) const {
  if (breakpoint_source_path.is_empty()) {
    return true;
  }
  if (event_source_path == breakpoint_source_path) {
    return true;
  }
  return event_source_path.ends_with("/" + breakpoint_source_path) ||
      event_source_path.ends_with("\\" + breakpoint_source_path) ||
      breakpoint_source_path.ends_with("/" + event_source_path) ||
      breakpoint_source_path.ends_with("\\" + event_source_path);
}

bool V8Runtime::is_debug_hook_internal_source(const String &source_path) const {
  if (source_path.is_empty()) {
    return false;
  }
  const String file_name = source_path.get_file();
  return file_name.begins_with("jsbradge-v8-");
}

Dictionary V8Runtime::apply_source_map(const Dictionary &generated_location) const {
  Dictionary location = generated_location.duplicate(true);
  const String generated_source_path = String(location.get("sourcePath", ""));
  const int64_t generated_line = int64_t(location.get("line", 0));
  const int64_t generated_column = int64_t(location.get("column", 0));
  if (generated_source_path.is_empty() || generated_line <= 0 || is_debug_hook_internal_source(generated_source_path)) {
    location["sourceMapResolved"] = false;
    return location;
  }

  for (int64_t map_index = 0; map_index < source_maps.size(); map_index += 1) {
    if (Variant(source_maps[map_index]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary source_map = source_maps[map_index];
    const String generated_file = String(source_map.get("file", ""));
    if (!generated_file.is_empty() && generated_source_path != generated_file &&
        !generated_source_path.ends_with("/" + generated_file) &&
        !generated_source_path.ends_with("\\" + generated_file)) {
      continue;
    }
    Dictionary mapping = find_explicit_source_map_mapping(source_map, generated_line, generated_column);
    if (!mapping.is_empty()) {
      const String original_source = String(mapping.get("source", ""));
      location["generatedSourcePath"] = generated_source_path;
      location["generatedLine"] = generated_line;
      location["generatedColumn"] = generated_column;
      location["sourcePath"] = original_source;
      location["sourceMapIdentity"] = String(mapping.get("sourceMapIdentity", original_source));
      location["line"] = int64_t(mapping.get("sourceLine", generated_line));
      location["column"] = int64_t(mapping.get("sourceColumn", generated_column));
      location["sourceMapResolved"] = true;
      return location;
    }
  }

  location["sourceMapResolved"] = false;
  return location;
}

Dictionary V8Runtime::find_explicit_source_map_mapping(
    const Dictionary &source_map,
    int64_t generated_line,
    int64_t generated_column) const {
  Dictionary best_mapping;
  int64_t best_column = -1;
  if (!source_map.has("x_jsbradgeLineMappings") ||
      Variant(source_map["x_jsbradgeLineMappings"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }
  Array mappings = source_map["x_jsbradgeLineMappings"];
  for (int64_t mapping_index = 0; mapping_index < mappings.size(); mapping_index += 1) {
    if (Variant(mappings[mapping_index]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary mapping = mappings[mapping_index];
    const int64_t mapping_line = int64_t(mapping.get("generatedLine", 0));
    const int64_t mapping_column = int64_t(mapping.get("generatedColumn", 0));
    const String original_source = String(mapping.get("source", ""));
    if (mapping_line != generated_line ||
        mapping_column > generated_column ||
        mapping_column < best_column ||
        original_source.is_empty()) {
      continue;
    }
    best_column = mapping_column;
    best_mapping = mapping;
  }
  return best_mapping;
}

Dictionary V8Runtime::find_generated_source_map_mapping(
    const Dictionary &source_map,
    const String &source_path,
    int64_t source_line,
    int64_t source_column) const {
  Dictionary best_mapping;
  int64_t best_source_column = -1;
  if (!source_map.has("x_jsbradgeLineMappings") ||
      Variant(source_map["x_jsbradgeLineMappings"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }
  Array mappings = source_map["x_jsbradgeLineMappings"];
  for (int64_t mapping_index = 0; mapping_index < mappings.size(); mapping_index += 1) {
    if (Variant(mappings[mapping_index]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary mapping = mappings[mapping_index];
    const String mapping_source = String(mapping.get("source", ""));
    const int64_t mapping_source_line = int64_t(mapping.get("sourceLine", 0));
    const int64_t mapping_source_column = int64_t(mapping.get("sourceColumn", 0));
    if (!source_path_matches(mapping_source, source_path) ||
        mapping_source_line != source_line ||
        (source_column > 0 && mapping_source_column > source_column) ||
        mapping_source_column < best_source_column) {
      continue;
    }
    Dictionary generated;
    generated["file"] = String(source_map.get("file", ""));
    generated["generatedSourcePath"] = String(source_map.get("file", ""));
    generated["generatedLine"] = int64_t(mapping.get("generatedLine", 0));
    generated["generatedColumn"] = int64_t(mapping.get("generatedColumn", 0));
    generated["source"] = mapping_source;
    generated["sourceLine"] = mapping_source_line;
    generated["sourceColumn"] = mapping_source_column;
    best_source_column = mapping_source_column;
    best_mapping = generated;
  }
  return best_mapping;
}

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
  Dictionary debug_hook;
  debug_hook["enabled"] = debug_hook_enabled;
  debug_hook["eventCount"] = int64_t(debug_hook_event_count);
  debug_hook["pendingEventCount"] = int64_t(debug_hook_events.size());
  debug_hook["capacity"] = int64_t(200);
  debug_hook["engine"] = "v8";
  debug_hook["schemaVersion"] = "jsbradge-v8-inspector-debug-hook-v1";
  debug_hook["breakpointCount"] = int64_t(debug_hook_breakpoints.size());
  debug_hook["stepMode"] = debug_hook_step_mode;
  debug_hook["sourceLineStepMode"] = debug_hook_source_line_step_mode;
  debug_hook["sourceLineStepOrigin"] = debug_hook_source_line_step_origin.duplicate(true);
  debug_hook["lastPause"] = last_debug_hook_pause.duplicate(true);
  Dictionary local_variables;
  local_variables["nativeLocalsAvailable"] = true;
  local_variables["nativeLocalsCompleteness"] = "inspector-scope-chain-remote-objects";
  local_variables["commercialBlocker"] = "";
  debug_hook["localVariables"] = local_variables;
  stats["v8InspectorDebugHook"] = debug_hook;
  return stats;
}

Dictionary V8Runtime::get_memory_usage() const {
  Dictionary memory;
  memory["engine"] = "v8";
  memory["available"] = isolate != nullptr;
#if defined(JSBRADGE_WITH_V8)
  if (isolate != nullptr) {
    v8::HeapStatistics statistics;
    static_cast<v8::Isolate *>(isolate)->GetHeapStatistics(&statistics);
    memory["totalHeapSize"] = int64_t(statistics.total_heap_size());
    memory["totalHeapSizeExecutable"] = int64_t(statistics.total_heap_size_executable());
    memory["totalPhysicalSize"] = int64_t(statistics.total_physical_size());
    memory["totalAvailableSize"] = int64_t(statistics.total_available_size());
    memory["usedHeapSize"] = int64_t(statistics.used_heap_size());
    memory["heapSizeLimit"] = int64_t(statistics.heap_size_limit());
    memory["mallocedMemory"] = int64_t(statistics.malloced_memory());
    memory["externalMemory"] = int64_t(statistics.external_memory());
  }
#endif
  return memory;
}

void V8Runtime::install_bridge_callback() {
#if defined(JSBRADGE_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    return;
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8::Local<v8::Function> callback = v8::Function::New(
      local_context,
      jsbradge_v8_bridge_call_json,
      v8::External::New(v8_isolate, this))
                                      .ToLocalChecked();
  local_context->Global()
      ->Set(local_context, make_v8_string(v8_isolate, "__jsbradgeNativeBridgeCallJson"), callback)
      .Check();
#endif
}

void V8Runtime::drain_pending_jobs() {
#if defined(JSBRADGE_WITH_V8)
  if (isolate != nullptr) {
    static_cast<v8::Isolate *>(isolate)->PerformMicrotaskCheckpoint();
  }
#endif
}

void V8Runtime::dispose() {
#if defined(JSBRADGE_WITH_V8)
  if (inspector != nullptr && context != nullptr && isolate != nullptr) {
    v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    static_cast<v8_inspector::V8Inspector *>(inspector)->contextDestroyed(local_context);
  }
  if (inspector_session != nullptr) {
    delete static_cast<v8_inspector::V8InspectorSession *>(inspector_session);
  }
  if (inspector != nullptr) {
    delete static_cast<v8_inspector::V8Inspector *>(inspector);
  }
  if (inspector_channel != nullptr) {
    delete static_cast<V8InspectorChannelBridge *>(inspector_channel);
  }
  if (inspector_client != nullptr) {
    delete static_cast<V8InspectorClientBridge *>(inspector_client);
  }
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
  inspector_client = nullptr;
  inspector_channel = nullptr;
  inspector = nullptr;
  inspector_session = nullptr;
  last_error.clear();
  source_maps.clear();
  debug_hook_enabled = false;
  debug_hook_events.clear();
  debug_hook_event_count = 0;
  debug_hook_breakpoints.clear();
  debug_hook_script_urls.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_turn_counted_breakpoints.clear();
  last_debug_hook_pause.clear();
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
