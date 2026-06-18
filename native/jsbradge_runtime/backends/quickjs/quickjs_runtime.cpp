#include "quickjs_runtime.h"

#include "quickjs_typed_bindings.h"

#include <godot_cpp/classes/json.hpp>

#include <cstring>

namespace godot {

namespace {

JSValue jsbradge_quickjs_bridge_call_json(JSContext *ctx, JSValueConst _this_val, int argc, JSValueConst *argv) {
  (void)_this_val;
  QuickJsRuntime *runtime = static_cast<QuickJsRuntime *>(JS_GetContextOpaque(ctx));
  if (runtime == nullptr || argc < 1) {
    const char *error_json = "{\"ok\":false,\"errorCode\":\"native_bridge_callback_missing\"}";
    return JS_ParseJSON(ctx, error_json, strlen(error_json), "<jsbradge-bridge-error>");
  }
  const char *request_text = JS_ToCString(ctx, argv[0]);
  Dictionary result = runtime->dispatch_bridge_call_json(request_text == nullptr ? String("{}") : String(request_text));
  JS_FreeCString(ctx, request_text);
  const String result_json = JSON::stringify(result);
  CharString result_utf8 = result_json.utf8();
  return JS_ParseJSON(ctx, result_utf8.get_data(), result_utf8.length(), "<jsbradge-bridge-result>");
}

} // namespace

QuickJsRuntime::QuickJsRuntime() = default;

QuickJsRuntime::~QuickJsRuntime() {
  dispose();
}

void QuickJsRuntime::set_bridge_dispatcher(NativeJsBridgeDispatcher *dispatcher) {
  bridge_dispatcher = dispatcher;
}

bool QuickJsRuntime::initialize() {
  if (runtime != nullptr && context != nullptr) {
    return true;
  }
  runtime = JS_NewRuntime();
  if (runtime == nullptr) {
    return false;
  }
  context = JS_NewContext(runtime);
  if (context == nullptr) {
    JS_FreeRuntime(runtime);
    runtime = nullptr;
    return false;
  }
  if (debug_hook_enabled) {
    JS_SetDebugHook(runtime, &QuickJsRuntime::handle_debug_hook, this);
  }
  JS_SetContextOpaque(context, this);
  JSValue global = JS_GetGlobalObject(context);
  JS_SetPropertyStr(
      context,
      global,
      "__jsbradgeNativeBridgeCallJson",
      JS_NewCFunction(context, jsbradge_quickjs_bridge_call_json, "__jsbradgeNativeBridgeCallJson", 1));
  JS_FreeValue(context, global);
  inject_console_capture();
  return true;
}

void QuickJsRuntime::install_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
  if (context == nullptr || registry == nullptr) {
    return;
  }
  register_typed_godot_bindings(context, registry);
}

void QuickJsRuntime::dispose_typed_godot_bindings(JsBradgeTypedBindingRegistry *registry) {
  dispose_quickjs_typed_godot_bindings(runtime, registry);
}

Dictionary QuickJsRuntime::get_backend_descriptor() const {
  Dictionary descriptor;
  descriptor["engine"] = "quickjs-ng";
  descriptor["implemented"] = true;
  descriptor["active"] = true;
  descriptor["selectionStatus"] = "selected";
  descriptor["selectionPolicy"] = "no-fallback";
  descriptor["commercialSelectable"] = true;
  descriptor["artifactKind"] = "gdextension-dynamic-library";
  descriptor["buildGate"] = "test:godot-editor-commercial-runtime";
  descriptor["fallbackAllowed"] = false;
  descriptor["fallbackApplied"] = false;
  descriptor["embeddedJsEngineIncluded"] = true;
  descriptor["runtimeContract"] = "jsbradge-jsenv-v1";
  return descriptor;
}

String QuickJsRuntime::evaluate(const String &source, const String &filename) {
  if (context == nullptr) {
    return "quickjs_runtime_not_initialized";
  }
  CharString source_utf8 = source.utf8();
  CharString filename_utf8 = filename.utf8();
  JSValue value = JS_Eval(
      context,
      source_utf8.get_data(),
      source_utf8.length(),
      filename_utf8.get_data(),
      JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(value)) {
    JSValue exception = JS_GetException(context);
    const char *message = JS_ToCString(context, exception);
    String result = message == nullptr ? "quickjs_exception" : String(message);
    JS_FreeCString(context, message);
    JS_FreeValue(context, exception);
    JS_FreeValue(context, value);
    return result;
  }
  drain_pending_jobs();
  const char *text = JS_ToCString(context, value);
  String result = text == nullptr ? "" : String(text);
  JS_FreeCString(context, text);
  JS_FreeValue(context, value);
  return result;
}

Dictionary QuickJsRuntime::call_function(const String &function_name, const Dictionary &payload) {
  if (context == nullptr) {
    return make_error("quickjs_runtime_not_initialized", "QuickJS runtime is not initialized.", function_name);
  }

  JSValue global = JS_GetGlobalObject(context);
  CharString function_name_utf8 = function_name.utf8();
  JSValue function = JS_GetPropertyStr(context, global, function_name_utf8.get_data());
  if (!JS_IsFunction(context, function)) {
    JS_FreeValue(context, function);
    JS_FreeValue(context, global);
    return make_error("quickjs_function_missing", "QuickJS global function is missing.", function_name);
  }

  const String payload_json = dictionary_to_json(payload);
  CharString payload_utf8 = payload_json.utf8();
  JSValue json = JS_ParseJSON(context, payload_utf8.get_data(), payload_utf8.length(), "<jsbradge-payload>");
  if (JS_IsException(json)) {
    JS_FreeValue(context, function);
    JS_FreeValue(context, global);
    return make_error("quickjs_payload_parse_failed", "Failed to parse payload JSON.", function_name);
  }

  JSValue argv[1] = { json };
  JSValue call_result = JS_Call(context, function, global, 1, argv);
  drain_pending_jobs();
  JS_FreeValue(context, json);
  JS_FreeValue(context, function);
  JS_FreeValue(context, global);

  if (JS_IsException(call_result)) {
    JSValue exception = JS_GetException(context);
    Dictionary error = normalize_exception(exception, function_name);
    JS_FreeValue(context, exception);
    JS_FreeValue(context, call_result);
    last_error = error;
    return error;
  }

  JSValue json_result = JS_JSONStringify(context, call_result, JS_UNDEFINED, JS_UNDEFINED);
  JS_FreeValue(context, call_result);
  if (JS_IsException(json_result)) {
    return make_error("quickjs_result_stringify_failed", "Failed to stringify QuickJS result.", function_name);
  }
  const char *text = JS_ToCString(context, json_result);
  Dictionary value = json_to_dictionary(text == nullptr ? "{}" : String(text));
  JS_FreeCString(context, text);
  JS_FreeValue(context, json_result);

  Dictionary result;
  result["ok"] = true;
  result["value"] = value;
  return result;
}

Dictionary QuickJsRuntime::dispatch_bridge_call_json(const String &request_json) {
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

Dictionary QuickJsRuntime::set_global_json(const String &name, const Dictionary &value) {
  if (context == nullptr) {
    return make_error("quickjs_runtime_not_initialized", "QuickJS runtime is not initialized.", name);
  }

  const String value_json = dictionary_to_json(value);
  const String source = "globalThis[" + JSON::stringify(name) + "] = " + value_json + "; ({ ok: true })";
  evaluate(source, "jsbradge-set-global-json.js");

  Dictionary result;
  result["ok"] = true;
  return result;
}

Dictionary QuickJsRuntime::get_last_error() const {
  return last_error.duplicate(true);
}

void QuickJsRuntime::register_source_map(const Dictionary &source_map) {
  source_maps.push_back(source_map.duplicate(true));
}

void QuickJsRuntime::clear_source_maps() {
  source_maps.clear();
}

void QuickJsRuntime::inject_console_capture() {
  if (context == nullptr) {
    return;
  }
  const String source =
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
      "})();";
  evaluate(source, "jsbradge-console-capture.js");
}

Array QuickJsRuntime::drain_console_entries() {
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
      "jsbradge-console-drain.js");
  Variant parsed = JSON::parse_string(json_text);
  if (parsed.get_type() == Variant::ARRAY) {
    return parsed;
  }
  return entries;
}

Dictionary QuickJsRuntime::enable_debug_hook() {
  debug_hook_enabled = true;
  if (runtime != nullptr) {
    JS_SetDebugHook(runtime, &QuickJsRuntime::handle_debug_hook, this);
  }

  Dictionary result;
  result["ok"] = true;
  result["enabled"] = debug_hook_enabled;
  result["eventCount"] = int64_t(debug_hook_event_count);
  return result;
}

Dictionary QuickJsRuntime::disable_debug_hook() {
  debug_hook_enabled = false;
  if (runtime != nullptr) {
    JS_SetDebugHook(runtime, nullptr, nullptr);
  }

  Dictionary result;
  result["ok"] = true;
  result["enabled"] = debug_hook_enabled;
  result["eventCount"] = int64_t(debug_hook_event_count);
  return result;
}

Array QuickJsRuntime::drain_debug_hook_events() {
  Array drained = debug_hook_events.duplicate(true);
  debug_hook_events.clear();
  return drained;
}

Dictionary QuickJsRuntime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
  Dictionary normalized = breakpoint.duplicate(true);
  normalized["vmHookBreakpoint"] = true;
  normalized["enabled"] = bool(Variant(normalized.get("enabled", true)));
  if (!normalized.has("hitCount")) {
    normalized["hitCount"] = int64_t(0);
  }
  const String key = make_debug_hook_breakpoint_key(normalized);
  normalized["key"] = key;
  debug_hook_breakpoints[key] = normalized;
  enable_debug_hook();

  Dictionary result;
  result["ok"] = true;
  result["key"] = key;
  result["breakpoint"] = normalized;
  return result;
}

Dictionary QuickJsRuntime::clear_debug_hook_breakpoint(const Dictionary &breakpoint) {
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
  return result;
}

void QuickJsRuntime::clear_debug_hook_breakpoints() {
  debug_hook_breakpoints.clear();
  debug_hook_turn_counted_breakpoints.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

Dictionary QuickJsRuntime::step_debug_hook() {
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_step_mode = true;
  enable_debug_hook();

  Dictionary result;
  result["ok"] = true;
  result["vmHookStep"] = true;
  result["enabled"] = debug_hook_enabled;
  return result;
}

Dictionary QuickJsRuntime::step_debug_hook_source_line(const Dictionary &origin) {
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = true;
  debug_hook_source_line_step_origin = origin.duplicate(true);
  enable_debug_hook();

  Dictionary result;
  result["ok"] = true;
  result["vmHookSourceLineStep"] = true;
  result["enabled"] = debug_hook_enabled;
  result["origin"] = debug_hook_source_line_step_origin.duplicate(true);
  return result;
}

void QuickJsRuntime::reset_debug_hook_turn_state() {
  debug_hook_turn_counted_breakpoints.clear();
}

Dictionary QuickJsRuntime::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary resolved = source_location.duplicate(true);
  const String source_path = String(source_location.get("sourceMapIdentity", source_location.get("mappedSourcePath", source_location.get("sourcePath", ""))));
  const int64_t source_line = int64_t(source_location.get("mappedLine", source_location.get("line", 0)));
  const int64_t source_column = int64_t(source_location.get("mappedColumn", source_location.get("column", 0)));
  if (source_path.is_empty() || source_line <= 0) {
    resolved["sourceMapReverseResolved"] = false;
    return resolved;
  }

  for (int64_t map_index = 0; map_index < source_maps.size(); map_index += 1) {
    if (Variant(source_maps[map_index]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary source_map = source_maps[map_index];
    Dictionary mapping = find_generated_source_map_mapping(source_map, source_path, source_line, source_column);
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
    return resolved;
  }

  resolved["sourceMapReverseResolved"] = false;
  return resolved;
}

Dictionary QuickJsRuntime::get_last_debug_hook_pause() const {
  return last_debug_hook_pause.duplicate(true);
}

void QuickJsRuntime::clear_last_debug_hook_pause() {
  last_debug_hook_pause.clear();
}

void QuickJsRuntime::clear_debug_hook_pause_state() {
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  debug_hook_turn_counted_breakpoints.clear();
  last_debug_hook_pause.clear();
}

void QuickJsRuntime::run_gc() {
  if (runtime != nullptr) {
    JS_RunGC(runtime);
  }
}

Dictionary QuickJsRuntime::get_runtime_stats() const {
  Dictionary stats;
  stats["initialized"] = runtime != nullptr && context != nullptr;
  stats["lastError"] = last_error.duplicate(true);
  Dictionary debug_hook;
  debug_hook["enabled"] = debug_hook_enabled;
  debug_hook["eventCount"] = int64_t(debug_hook_event_count);
  debug_hook["pendingEventCount"] = int64_t(debug_hook_events.size());
  debug_hook["capacity"] = int64_t(200);
  debug_hook["engine"] = "quickjs-ng";
  debug_hook["schemaVersion"] = "jsbradge-quickjs-vm-debug-hook-v1";
  debug_hook["breakpointCount"] = int64_t(debug_hook_breakpoints.size());
  debug_hook["stepMode"] = debug_hook_step_mode;
  debug_hook["sourceLineStepMode"] = debug_hook_source_line_step_mode;
  debug_hook["sourceLineStepOrigin"] = debug_hook_source_line_step_origin.duplicate(true);
  debug_hook["lastPause"] = last_debug_hook_pause.duplicate(true);
  Dictionary local_variables;
  local_variables["nativeLocalsAvailable"] = true;
  local_variables["nativeLocalsCompleteness"] = "args-and-locals-readonly-snapshot";
  local_variables["commercialBlocker"] = "";
  debug_hook["localVariables"] = local_variables;
  stats["quickjsVmDebugHook"] = debug_hook;
  return stats;
}

Dictionary QuickJsRuntime::get_memory_usage() const {
  Dictionary memory;
  memory["available"] = runtime != nullptr;
  if (runtime == nullptr) {
    return memory;
  }

  JSMemoryUsage usage = {};
  JS_ComputeMemoryUsage(runtime, &usage);
  memory["mallocSize"] = usage.malloc_size;
  memory["mallocLimit"] = usage.malloc_limit;
  memory["memoryUsedSize"] = usage.memory_used_size;
  memory["mallocCount"] = usage.malloc_count;
  memory["memoryUsedCount"] = usage.memory_used_count;
  memory["atomCount"] = usage.atom_count;
  memory["atomSize"] = usage.atom_size;
  memory["strCount"] = usage.str_count;
  memory["strSize"] = usage.str_size;
  memory["objCount"] = usage.obj_count;
  memory["objSize"] = usage.obj_size;
  memory["propCount"] = usage.prop_count;
  memory["propSize"] = usage.prop_size;
  memory["shapeCount"] = usage.shape_count;
  memory["shapeSize"] = usage.shape_size;
  memory["jsFuncCount"] = usage.js_func_count;
  memory["jsFuncSize"] = usage.js_func_size;
  memory["jsFuncCodeSize"] = usage.js_func_code_size;
  memory["jsFuncPc2LineCount"] = usage.js_func_pc2line_count;
  memory["jsFuncPc2LineSize"] = usage.js_func_pc2line_size;
  memory["cFuncCount"] = usage.c_func_count;
  memory["arrayCount"] = usage.array_count;
  memory["fastArrayCount"] = usage.fast_array_count;
  memory["fastArrayElements"] = usage.fast_array_elements;
  memory["binaryObjectCount"] = usage.binary_object_count;
  memory["binaryObjectSize"] = usage.binary_object_size;
  return memory;
}

void QuickJsRuntime::dispose() {
  if (context != nullptr) {
    JS_FreeContext(context);
    context = nullptr;
  }
  if (runtime != nullptr) {
    JS_SetDebugHook(runtime, nullptr, nullptr);
    JS_FreeRuntime(runtime);
    runtime = nullptr;
  }
  last_error.clear();
  clear_source_maps();
  debug_hook_events.clear();
  debug_hook_breakpoints.clear();
  debug_hook_turn_counted_breakpoints.clear();
  debug_hook_step_mode = false;
  debug_hook_source_line_step_mode = false;
  debug_hook_source_line_step_origin.clear();
  last_debug_hook_pause.clear();
}

int QuickJsRuntime::handle_debug_hook(JSContext *ctx, const JSDebugHookInfo *info, void *opaque) {
  (void)ctx;
  QuickJsRuntime *self = static_cast<QuickJsRuntime *>(opaque);
  if (self == nullptr || info == nullptr) {
    return 0;
  }
  self->record_debug_hook_event(info);
  if (self->debug_hook_events.is_empty()) {
    return 0;
  }
  Dictionary event = self->debug_hook_events[self->debug_hook_events.size() - 1];
  if (self->should_pause_for_debug_hook_event(event)) {
    return 1;
  }
  return 0;
}

void QuickJsRuntime::record_debug_hook_event(const JSDebugHookInfo *info) {
  debug_hook_event_count += 1;

  Dictionary event;
  event["schemaVersion"] = "jsbradge-quickjs-vm-debug-hook-event-v1";
  event["engine"] = "quickjs-ng";
  event["pc"] = int64_t(info->pc);
  event["opcode"] = int64_t(info->opcode);
  event["line"] = int64_t(info->line_num);
  event["column"] = int64_t(info->col_num);
  event["filename"] = info->filename == nullptr ? String() : String(info->filename);
  event["generatedLine"] = int64_t(info->line_num);
  event["generatedColumn"] = int64_t(info->col_num);
  event["generatedSourcePath"] = info->filename == nullptr ? String() : String(info->filename);
  Dictionary generated_location;
  generated_location["sourcePath"] = event["generatedSourcePath"];
  generated_location["sourceMapIdentity"] = event["generatedSourcePath"];
  generated_location["line"] = event["generatedLine"];
  generated_location["column"] = event["generatedColumn"];
  Dictionary mapped_location = apply_source_map(generated_location);
  event["mappedSourcePath"] = String(mapped_location.get("sourcePath", event["generatedSourcePath"]));
  event["mappedLine"] = int64_t(mapped_location.get("line", event["generatedLine"]));
  event["mappedColumn"] = int64_t(mapped_location.get("column", event["generatedColumn"]));
  event["sourceMapIdentity"] = String(mapped_location.get("sourceMapIdentity", event["mappedSourcePath"]));
  event["sourceMapResolved"] = bool(Variant(mapped_location.get("sourceMapResolved", false)));
  event["eventIndex"] = int64_t(debug_hook_event_count);
  Array native_local_variables;
  if (info->local_variables != nullptr && info->local_variable_count > 0) {
    for (int index = 0; index < info->local_variable_count; index += 1) {
      const JSDebugLocalVariableInfo &local = info->local_variables[index];
      Dictionary variable;
      variable["name"] = local.name == nullptr ? String() : String(local.name);
      variable["scope"] = local.scope == nullptr ? String() : String(local.scope);
      variable["valuePreview"] = local.value_preview == nullptr ? String() : String(local.value_preview);
      variable["valueType"] = local.value_type == nullptr ? String() : String(local.value_type);
      variable["index"] = int64_t(local.index);
      variable["valueAvailable"] = local.value_available != 0;
      native_local_variables.push_back(variable);
    }
  }
  event["nativeLocalVariables"] = native_local_variables;
  event["nativeLocalsAvailable"] = bool(info->native_locals_available != 0);
  event["nativeLocalsCompleteness"] = info->native_locals_completeness == nullptr ? String() : String(info->native_locals_completeness);
  debug_hook_events.push_back(event);
  while (debug_hook_events.size() > 200) {
    debug_hook_events.remove_at(0);
  }
}

bool QuickJsRuntime::should_pause_for_debug_hook_event(const Dictionary &event) {
  const String event_source_path = String(event.get("filename", ""));
  if (is_debug_hook_internal_source(event_source_path)) {
    return false;
  }

  if (debug_hook_source_line_step_mode) {
    if (!bool(Variant(event.get("sourceMapResolved", false)))) {
      return false;
    }
    const String origin_source = String(debug_hook_source_line_step_origin.get("sourceMapIdentity",
        debug_hook_source_line_step_origin.get("mappedSourcePath", debug_hook_source_line_step_origin.get("sourcePath", ""))));
    const int64_t origin_line = int64_t(debug_hook_source_line_step_origin.get("mappedLine",
        debug_hook_source_line_step_origin.get("line", 0)));
    const String event_source = String(event.get("sourceMapIdentity", event.get("mappedSourcePath", event_source_path)));
    const int64_t event_line = int64_t(event.get("mappedLine", event.get("line", 0)));
    if (origin_source.is_empty() || origin_line <= 0 || event_source != origin_source || event_line != origin_line) {
      debug_hook_source_line_step_mode = false;
      debug_hook_source_line_step_origin.clear();
      last_debug_hook_pause = event.duplicate(true);
      last_debug_hook_pause["code"] = "debugger_quickjs_vm_source_line_step_pause";
      last_debug_hook_pause["vmHookSourceLineStep"] = true;
      last_debug_hook_pause["vmHookStep"] = false;
      last_debug_hook_pause["vmHookBreakpoint"] = false;
      return true;
    }
  }

  if (debug_hook_step_mode) {
    debug_hook_step_mode = false;
    last_debug_hook_pause = event.duplicate(true);
    last_debug_hook_pause["code"] = "debugger_quickjs_vm_step_pause";
    last_debug_hook_pause["vmHookStep"] = true;
    last_debug_hook_pause["vmHookBreakpoint"] = false;
    return true;
  }

  const int64_t event_line = int64_t(event.get("line", 0));
  const int64_t event_column = int64_t(event.get("column", 0));
  Array keys = debug_hook_breakpoints.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant key = keys[index];
    if (Variant(debug_hook_breakpoints[key]).get_type() != Variant::DICTIONARY) {
      continue;
    }
    Dictionary breakpoint = debug_hook_breakpoints[key];
    if (!bool(Variant(breakpoint.get("enabled", true)))) {
      continue;
    }
    const String breakpoint_source_path = String(breakpoint.get("generatedSourcePath", breakpoint.get("sourcePath", breakpoint.get("filename", ""))));
    if (!source_path_matches(event_source_path, breakpoint_source_path)) {
      continue;
    }
    const int64_t breakpoint_line = int64_t(breakpoint.get("generatedLine", breakpoint.get("line", 0)));
    if (breakpoint_line > 0 && event_line != breakpoint_line) {
      continue;
    }
    const int64_t breakpoint_column = int64_t(breakpoint.get("generatedColumn", breakpoint.get("column", 0)));
    if (breakpoint_column > 0 && event_column < breakpoint_column) {
      continue;
    }
    if (debug_hook_turn_counted_breakpoints.has(key)) {
      continue;
    }

    debug_hook_turn_counted_breakpoints.push_back(key);
    const int64_t hit_count = int64_t(breakpoint.get("hitCount", 0)) + 1;
    const int64_t hit_condition = int64_t(breakpoint.get("hitCondition", 0));
    breakpoint["hitCount"] = hit_count;
    breakpoint["normalizedHitCondition"] = hit_condition > 0 ? hit_condition : int64_t(0);
    debug_hook_breakpoints[key] = breakpoint;
    if (hit_condition > 0 && hit_count < hit_condition) {
      continue;
    }

    last_debug_hook_pause = event.duplicate(true);
    last_debug_hook_pause["code"] = "debugger_quickjs_vm_breakpoint_pause";
    last_debug_hook_pause["vmHookBreakpoint"] = true;
    last_debug_hook_pause["vmHookStep"] = false;
    last_debug_hook_pause["breakpoint"] = breakpoint.duplicate(true);
    last_debug_hook_pause["hitCount"] = hit_count;
    last_debug_hook_pause["normalizedHitCondition"] = hit_condition > 0 ? hit_condition : int64_t(0);
    return true;
  }
  return false;
}

String QuickJsRuntime::make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get("generatedSourcePath", breakpoint.get("sourcePath", breakpoint.get("filename", ""))));
  const int64_t line = int64_t(breakpoint.get("generatedLine", breakpoint.get("line", 0)));
  const int64_t column = int64_t(breakpoint.get("generatedColumn", breakpoint.get("column", 0)));
  return source_path + String(":") + String::num_int64(line) + String(":") + String::num_int64(column);
}

bool QuickJsRuntime::source_path_matches(const String &event_source_path, const String &breakpoint_source_path) const {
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

bool QuickJsRuntime::is_debug_hook_internal_source(const String &source_path) const {
  const String file_name = source_path.get_file();
  return file_name.begins_with("jsbradge-");
}

Dictionary QuickJsRuntime::make_error(const String &code, const String &message, const String &filename) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["error"] = code;
  error["message"] = message;
  error["filename"] = filename;
  error["sourcePath"] = filename;
  error["sourceMapIdentity"] = filename;
  error["line"] = int64_t(0);
  error["column"] = int64_t(0);
  error["stackFrames"] = Array();
  return error;
}

Dictionary QuickJsRuntime::normalize_exception(JSValue exception, const String &filename) const {
  Dictionary error;
  const char *message = JS_ToCString(context, exception);
  error["ok"] = false;
  error["errorCode"] = "quickjs_exception";
  error["error"] = "quickjs_exception";
  error["message"] = message == nullptr ? "QuickJS exception." : String(message);
  error["filename"] = filename;
  error["sourcePath"] = filename;
  error["sourceMapIdentity"] = filename;
  error["line"] = int64_t(0);
  error["column"] = int64_t(0);
  JS_FreeCString(context, message);

  JSValue stack = JS_GetPropertyStr(context, exception, "stack");
  const char *stack_text = JS_ToCString(context, stack);
  const String stack_string = stack_text == nullptr ? "" : String(stack_text);
  error["stack"] = stack_string;
  Array frames = parse_stack_frames(stack_string, filename);
  error["stackFrames"] = frames;
  if (!frames.is_empty()) {
    Dictionary first_frame = frames[0];
    error["sourcePath"] = String(first_frame.get("sourcePath", filename));
    error["sourceMapIdentity"] = String(first_frame.get("sourceMapIdentity", filename));
    error["line"] = int64_t(first_frame.get("line", 0));
    error["column"] = int64_t(first_frame.get("column", 0));
  }
  JS_FreeCString(context, stack_text);
  JS_FreeValue(context, stack);
  return error;
}

Array QuickJsRuntime::parse_stack_frames(const String &stack_text, const String &filename) const {
  Array frames;
  PackedStringArray lines = stack_text.split("\n");
  for (int64_t index = 0; index < lines.size(); index += 1) {
    const String line_text = lines[index].strip_edges();
    if (line_text.is_empty()) {
      continue;
    }
    Dictionary location = parse_stack_location(line_text, filename);
    Dictionary frame;
    frame["raw"] = line_text;
    frame["sourcePath"] = String(location.get("sourcePath", filename));
    frame["sourceMapIdentity"] = String(location.get("sourceMapIdentity", filename));
    frame["line"] = int64_t(location.get("line", 0));
    frame["column"] = int64_t(location.get("column", 0));
    frame["functionName"] = line_text.get_slice(" ", 0);
    frames.push_back(frame);
  }
  return frames;
}

Dictionary QuickJsRuntime::parse_stack_location(const String &line_text, const String &fallback_filename) const {
  Dictionary location;
  location["sourcePath"] = fallback_filename;
  location["sourceMapIdentity"] = fallback_filename;
  location["line"] = int64_t(0);
  location["column"] = int64_t(0);

  String candidate = line_text;
  const int32_t close_paren = candidate.rfind(")");
  if (close_paren >= 0) {
    const int32_t open_paren = candidate.rfind("(");
    if (open_paren >= 0 && open_paren < close_paren) {
      candidate = candidate.substr(open_paren + 1, close_paren - open_paren - 1);
    }
  } else if (candidate.begins_with("at ")) {
    candidate = candidate.substr(3).strip_edges();
  }

  const int32_t column_separator = candidate.rfind(":");
  if (column_separator < 0) {
    return location;
  }
  const String column_text = candidate.substr(column_separator + 1).strip_edges();
  const String before_column = candidate.substr(0, column_separator);
  const int32_t line_separator = before_column.rfind(":");
  if (line_separator < 0) {
    return location;
  }
  const String line_text_value = before_column.substr(line_separator + 1).strip_edges();
  const String source_path = before_column.substr(0, line_separator).strip_edges();
  if (!source_path.is_empty()) {
    location["sourcePath"] = source_path;
    location["sourceMapIdentity"] = source_path;
  }
  location["line"] = int64_t(line_text_value.to_int());
  location["column"] = int64_t(column_text.to_int());
  return apply_source_map(location);
}

Dictionary QuickJsRuntime::apply_source_map(const Dictionary &generated_location) const {
  Dictionary location = generated_location.duplicate(true);
  const String generated_source_path = String(location.get("sourcePath", ""));
  const int64_t generated_line = int64_t(location.get("line", 0));
  const int64_t generated_column = int64_t(location.get("column", 0));
  if (generated_source_path.is_empty() || generated_line <= 0) {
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
    Dictionary mapping = find_standard_source_map_mapping(source_map, generated_line, generated_column);
    if (mapping.is_empty()) {
      mapping = find_explicit_source_map_mapping(source_map, generated_line, generated_column);
    }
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

Dictionary QuickJsRuntime::find_explicit_source_map_mapping(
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

Dictionary QuickJsRuntime::find_generated_source_map_mapping(
    const Dictionary &source_map,
    const String &source_path,
    int64_t source_line,
    int64_t source_column) const {
  Dictionary standard_mapping = find_generated_standard_source_map_mapping(source_map, source_path, source_line, source_column);
  if (!standard_mapping.is_empty()) {
    return standard_mapping;
  }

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

Dictionary QuickJsRuntime::find_generated_standard_source_map_mapping(
    const Dictionary &source_map,
    const String &source_path,
    int64_t source_line,
    int64_t source_column) const {
  Dictionary best_mapping;
  int64_t best_source_column = -1;
  int64_t best_generated_line = 0;
  int64_t best_generated_column = 0;
  if (!source_map.has("mappings") || Variant(source_map["mappings"]).get_type() != Variant::STRING ||
      !source_map.has("sources") || Variant(source_map["sources"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }

  const String mappings = String(source_map["mappings"]);
  if (mappings.is_empty()) {
    return best_mapping;
  }
  Array sources = source_map["sources"];

  int64_t index = 0;
  int64_t line = 1;
  int64_t previous_generated_column = 0;
  int64_t previous_source_index = 0;
  int64_t previous_source_line = 0;
  int64_t previous_source_column = 0;
  int64_t previous_name_index = 0;

  while (index < mappings.length()) {
    const char32_t separator = mappings[index];
    if (separator == ';') {
      line += 1;
      previous_generated_column = 0;
      index += 1;
      continue;
    }
    if (separator == ',') {
      index += 1;
      continue;
    }

    bool ok = true;
    const int64_t generated_column_delta = decode_base64_vlq_value(mappings, index, ok);
    if (!ok) {
      return best_mapping;
    }
    previous_generated_column += generated_column_delta;

    if (index >= mappings.length() || mappings[index] == ',' || mappings[index] == ';') {
      continue;
    }

    const int64_t source_index_delta = decode_base64_vlq_value(mappings, index, ok);
    const int64_t source_line_delta = ok ? decode_base64_vlq_value(mappings, index, ok) : 0;
    const int64_t source_column_delta = ok ? decode_base64_vlq_value(mappings, index, ok) : 0;
    if (!ok) {
      return best_mapping;
    }
    previous_source_index += source_index_delta;
    previous_source_line += source_line_delta;
    previous_source_column += source_column_delta;

    if (index < mappings.length() && mappings[index] != ',' && mappings[index] != ';') {
      previous_name_index += decode_base64_vlq_value(mappings, index, ok);
      if (!ok) {
        return best_mapping;
      }
    }
    if (!skip_source_map_segment_tail(mappings, index)) {
      return best_mapping;
    }

    if (previous_source_index < 0 || previous_source_index >= sources.size()) {
      continue;
    }
    const String original_source = String(sources[previous_source_index]);
    const int64_t original_line = previous_source_line + 1;
    const int64_t original_column = previous_source_column;
    if (!source_path_matches(original_source, source_path) ||
        original_line != source_line ||
        (source_column > 0 && original_column > source_column) ||
        original_column < best_source_column) {
      continue;
    }
    if (original_column == best_source_column &&
        (best_generated_line > 0 && (line > best_generated_line ||
            (line == best_generated_line && previous_generated_column >= best_generated_column)))) {
      continue;
    }

    Dictionary mapping;
    mapping["file"] = String(source_map.get("file", ""));
    mapping["generatedSourcePath"] = String(source_map.get("file", ""));
    mapping["generatedLine"] = line;
    mapping["generatedColumn"] = previous_generated_column;
    mapping["source"] = original_source;
    mapping["sourceLine"] = original_line;
    mapping["sourceColumn"] = original_column;
    mapping["sourceMapIdentity"] = original_source;
    best_source_column = original_column;
    best_generated_line = line;
    best_generated_column = previous_generated_column;
    best_mapping = mapping;
  }

  return best_mapping;
}

Dictionary QuickJsRuntime::find_standard_source_map_mapping(
    const Dictionary &source_map,
    int64_t generated_line,
    int64_t generated_column) const {
  Dictionary best_mapping;
  if (!source_map.has("mappings") || Variant(source_map["mappings"]).get_type() != Variant::STRING ||
      !source_map.has("sources") || Variant(source_map["sources"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }

  const String mappings = String(source_map["mappings"]);
  if (mappings.is_empty()) {
    return best_mapping;
  }
  Array sources = source_map["sources"];
  Array names;
  if (source_map.has("names") && Variant(source_map["names"]).get_type() == Variant::ARRAY) {
    names = source_map["names"];
  }

  int64_t index = 0;
  int64_t line = 1;
  int64_t previous_generated_column = 0;
  int64_t previous_source_index = 0;
  int64_t previous_source_line = 0;
  int64_t previous_source_column = 0;
  int64_t previous_name_index = 0;
  int64_t best_column = -1;

  while (index < mappings.length()) {
    const char32_t separator = mappings[index];
    if (separator == ';') {
      line += 1;
      previous_generated_column = 0;
      index += 1;
      continue;
    }
    if (separator == ',') {
      index += 1;
      continue;
    }

    int64_t generated_column_delta = 0;
    bool ok = true;
    generated_column_delta = decode_base64_vlq_value(mappings, index, ok);
    if (!ok) {
      return best_mapping;
    }
    previous_generated_column += generated_column_delta;

    if (index >= mappings.length() || mappings[index] == ',' || mappings[index] == ';') {
      continue;
    }

    const int64_t source_index_delta = decode_base64_vlq_value(mappings, index, ok);
    const int64_t source_line_delta = ok ? decode_base64_vlq_value(mappings, index, ok) : 0;
    const int64_t source_column_delta = ok ? decode_base64_vlq_value(mappings, index, ok) : 0;
    if (!ok) {
      return best_mapping;
    }
    previous_source_index += source_index_delta;
    previous_source_line += source_line_delta;
    previous_source_column += source_column_delta;

    if (index < mappings.length() && mappings[index] != ',' && mappings[index] != ';') {
      previous_name_index += decode_base64_vlq_value(mappings, index, ok);
      if (!ok) {
        return best_mapping;
      }
    }
    if (!skip_source_map_segment_tail(mappings, index)) {
      return best_mapping;
    }

    if (line != generated_line ||
        previous_generated_column > generated_column ||
        previous_generated_column < best_column ||
        previous_source_index < 0 ||
        previous_source_index >= sources.size()) {
      continue;
    }

    const String original_source = String(sources[previous_source_index]);
    if (original_source.is_empty()) {
      continue;
    }

    Dictionary mapping;
    mapping["generatedLine"] = line;
    mapping["generatedColumn"] = previous_generated_column;
    mapping["source"] = original_source;
    mapping["sourceLine"] = previous_source_line + 1;
    mapping["sourceColumn"] = previous_source_column;
    mapping["sourceMapIdentity"] = original_source;
    if (previous_name_index >= 0 && previous_name_index < names.size()) {
      mapping["name"] = String(names[previous_name_index]);
    }
    best_column = previous_generated_column;
    best_mapping = mapping;
  }

  return best_mapping;
}

int64_t QuickJsRuntime::decode_base64_vlq_value(const String &mappings, int64_t &index, bool &ok) const {
  int64_t result = 0;
  int64_t shift = 0;
  bool continuation = false;
  do {
    if (index >= mappings.length()) {
      ok = false;
      return 0;
    }
    int64_t digit = decode_base64_char(mappings[index]);
    index += 1;
    if (digit < 0) {
      ok = false;
      return 0;
    }
    continuation = (digit & 32) != 0;
    digit &= 31;
    result += digit << shift;
    shift += 5;
  } while (continuation);

  const bool negative = (result & 1) != 0;
  result >>= 1;
  return negative ? -result : result;
}

int64_t QuickJsRuntime::decode_base64_char(char32_t value) const {
  if (value >= 'A' && value <= 'Z') {
    return value - 'A';
  }
  if (value >= 'a' && value <= 'z') {
    return value - 'a' + 26;
  }
  if (value >= '0' && value <= '9') {
    return value - '0' + 52;
  }
  if (value == '+') {
    return 62;
  }
  if (value == '/') {
    return 63;
  }
  return -1;
}

bool QuickJsRuntime::skip_source_map_segment_tail(const String &mappings, int64_t &index) const {
  while (index < mappings.length() && mappings[index] != ',' && mappings[index] != ';') {
    bool ok = true;
    decode_base64_vlq_value(mappings, index, ok);
    if (!ok) {
      return false;
    }
  }
  return true;
}

String QuickJsRuntime::dictionary_to_json(const Dictionary &value) const {
  return JSON::stringify(value);
}

Dictionary QuickJsRuntime::json_to_dictionary(const String &value) const {
  Variant parsed = JSON::parse_string(value);
  if (parsed.get_type() == Variant::DICTIONARY) {
    return parsed;
  }
  Dictionary wrapped;
  wrapped["value"] = parsed;
  return wrapped;
}

void QuickJsRuntime::drain_pending_jobs() {
  if (runtime == nullptr) {
    return;
  }
  JSContext *job_context = nullptr;
  while (JS_ExecutePendingJob(runtime, &job_context) > 0) {
  }
}

} // namespace godot
