#include "v8_runtime_internal.h"
#include "v8_cdp_server.h"
#include "../../core/godottsx_bundle_crypto.h"

#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/time.hpp>

namespace godot {

void V8Runtime::register_source_map(const Dictionary &source_map) {
  source_maps.push_back(source_map.duplicate(true));
}

void V8Runtime::clear_source_maps() {
  source_maps.clear();
#if defined(GODOTTSX_WITH_V8)
  clear_compact_lifecycle_cache();
#endif
}

Dictionary V8Runtime::enable_debug_hook() {
#if GODOTTSX_SHIPPING
  return make_error("disabled_in_shipping_build", "V8 inspector debug hook is physically stripped in shipping builds.");
#elif defined(GODOTTSX_WITH_V8)
  if (!ensure_debug_hook_session()) {
    return make_error("v8_inspector_session_init_failed", "V8 inspector session cannot be initialized.");
  }
  explicit_debug_hook_enabled = true;
  debug_hook_enabled = true;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bump_descriptor_mutation_epoch();
#endif
  Dictionary runtime_enable;
  runtime_enable["id"] = debug_hook_protocol_message_id++;
  runtime_enable["method"] = "Runtime.enable";
  dispatch_debug_protocol(runtime_enable);

  Dictionary debugger_enable;
  debugger_enable["id"] = debug_hook_protocol_message_id++;
  debugger_enable["method"] = "Debugger.enable";
  dispatch_debug_protocol(debugger_enable);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  // 仅显式诊断启用；Profiler域开启本身不启动业务采样。
  Dictionary profiler_enable;
  profiler_enable["id"] = debug_hook_protocol_message_id++;
  profiler_enable["method"] = "Profiler.enable";
  dispatch_debug_protocol(profiler_enable);
#endif
  return make_debug_hook_result(true);
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.");
#endif
}

Dictionary V8Runtime::disable_debug_hook() {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (debug_hook_enabled) {
    Dictionary profiler_disable;
    profiler_disable["id"] = debug_hook_protocol_message_id++;
    profiler_disable["method"] = "Profiler.disable";
    dispatch_debug_protocol(profiler_disable);
  }
#endif
  Dictionary result;
  result["ok"] = true;
  explicit_debug_hook_enabled = false;
  debug_hook_enabled = has_cdp_ws_client();
  result["enabled"] = debug_hook_enabled;
  result["eventCount"] = int64_t(debug_hook_event_count);
  return result;
}

Array V8Runtime::drain_debug_hook_events() {
  Array drained = debug_hook_events.duplicate(true);
  debug_hook_events.clear();
  return drained;
}

Dictionary V8Runtime::set_debug_hook_breakpoint(const Dictionary &breakpoint) {
#if defined(GODOTTSX_WITH_V8)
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

  const String source_path = String(normalized.get("generatedSourcePath", normalized.get(jsb_key_source_path(), normalized.get("filename", ""))));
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
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.");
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
#if GODOTTSX_SHIPPING
  return make_error("E_DISABLED", "");
#elif defined(GODOTTSX_WITH_V8)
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
      InspectorStringView("godottsx-v8-step").view(),
      InspectorStringView("{\"reason\":\"godottsx-v8-step\"}").view());

  Dictionary result;
  result["ok"] = true;
  result["vmHookStep"] = true;
  result["enabled"] = debug_hook_enabled;
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.");
#endif
}

Dictionary V8Runtime::step_debug_hook_source_line(const Dictionary &origin) {
#if GODOTTSX_SHIPPING
  (void)origin;
  return make_error("E_DISABLED", "");
#elif defined(GODOTTSX_WITH_V8)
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
      InspectorStringView("godottsx-v8-source-line-step").view(),
      InspectorStringView("{\"reason\":\"godottsx-v8-source-line-step\"}").view());

  Dictionary result;
  result["ok"] = true;
  result["vmHookSourceLineStep"] = true;
  result["enabled"] = debug_hook_enabled;
  result["origin"] = debug_hook_source_line_step_origin.duplicate(true);
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked. Define GODOTTSX_WITH_V8 and provide V8 headers/libraries.");
#endif
}

void V8Runtime::reset_debug_hook_turn_state() {
  if (debug_hook_enabled && !debug_hook_turn_counted_breakpoints.is_empty()) {
    debug_hook_turn_counted_breakpoints.clear();
  }
}

Dictionary V8Runtime::resolve_source_location_to_generated(const Dictionary &source_location) const {
  Dictionary resolved = source_location.duplicate(true);
  const String source_path = String(source_location.get("sourceMapIdentity", source_location.get("mappedSourcePath", source_location.get(jsb_key_source_path(), ""))));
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
#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING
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

  InspectorStringView context_name("GodotTSX V8 Runtime");
  v8_inspector::V8ContextInfo context_info(local_context, 1, context_name.view());
  InspectorStringView origin("godottsx://v8");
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
  event["schemaVersion"] = "godottsx-v8-inspector-protocol-event-v1";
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
  pause["schemaVersion"] = "godottsx-v8-inspector-debug-hook-event-v1";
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
    generated_location[jsb_key_source_path()] = script_url;
    generated_location["sourceMapIdentity"] = script_url;
    generated_location["line"] = generated_line;
    generated_location["column"] = generated_column;
    Dictionary mapped_location = apply_source_map(generated_location);
    pause["filename"] = script_url;
    pause["generatedSourcePath"] = script_url;
    pause["generatedLine"] = generated_line;
    pause["generatedColumn"] = generated_column;
    pause["mappedSourcePath"] = String(mapped_location.get(jsb_key_source_path(), script_url));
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
#if !GODOTTSX_SHIPPING
  result["schemaVersion"] = "godottsx-v8-inspector-debug-hook-v1";
#endif
  return result;
}

String V8Runtime::make_debug_hook_breakpoint_key(const Dictionary &breakpoint) const {
  const String source_path = String(breakpoint.get("generatedSourcePath", breakpoint.get(jsb_key_source_path(), breakpoint.get("filename", ""))));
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
#if GODOTTSX_SHIPPING
  (void)source_path;
  return false;
#else
  if (source_path.is_empty()) {
    return false;
  }
  const String file_name = source_path.get_file();
  return file_name.begins_with("godottsx-v8-");
#endif
}

Dictionary V8Runtime::apply_source_map(const Dictionary &generated_location) const {
  Dictionary location = generated_location.duplicate(true);
  const String generated_source_path = String(location.get(jsb_key_source_path(), ""));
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
      location[jsb_key_source_path()] = original_source;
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
#if GODOTTSX_SHIPPING
  (void)source_map;
  (void)generated_line;
  (void)generated_column;
  return best_mapping;
#else
  int64_t best_column = -1;
  if (!source_map.has("x_godottsxLineMappings") ||
      Variant(source_map["x_godottsxLineMappings"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }
  Array mappings = source_map["x_godottsxLineMappings"];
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
#endif
}

Dictionary V8Runtime::find_generated_source_map_mapping(
    const Dictionary &source_map,
    const String &source_path,
    int64_t source_line,
    int64_t source_column) const {
  Dictionary best_mapping;
#if GODOTTSX_SHIPPING
  (void)source_map;
  (void)source_path;
  (void)source_line;
  (void)source_column;
  return best_mapping;
#else
  int64_t best_source_column = -1;
  if (!source_map.has("x_godottsxLineMappings") ||
      Variant(source_map["x_godottsxLineMappings"]).get_type() != Variant::ARRAY) {
    return best_mapping;
  }
  Array mappings = source_map["x_godottsxLineMappings"];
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
#endif
}

#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING

void V8Runtime::reconnect_inspector_session_for_cdp() {
  if (inspector == nullptr || inspector_channel == nullptr || isolate == nullptr || context == nullptr) {
    return;
  }
  if (cdp_paused_in_message_loop) {
    return;
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);

  if (inspector_session != nullptr) {
    delete static_cast<v8_inspector::V8InspectorSession *>(inspector_session);
    inspector_session = nullptr;
  }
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
}

bool V8Runtime::start_cdp_server(int32_t port, const String &host, bool wait_for_debugger) {
  if (!ensure_debug_hook_session()) {
    return false;
  }
  stop_cdp_server();
  cdp_server = new V8CdpServer();
  const bool started = cdp_server->start(
      port,
      host,
      [this](const std::string &utf8_json) {
        this->dispatch_cdp_protocol_message(utf8_json);
      },
      [this]() {
        const bool was_enabled = this->debug_hook_enabled;
        this->debug_hook_enabled = true;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
        this->bump_descriptor_mutation_epoch();
        if (!was_enabled && this->context != nullptr) {
          this->inject_console_capture();
        }
#else
        (void)was_enabled;
#endif
        this->reconnect_inspector_session_for_cdp();
      },
      [this]() {
        this->cdp_paused_in_message_loop = false;
        this->reconnect_inspector_session_for_cdp();
        const bool next_enabled = this->explicit_debug_hook_enabled;
        const bool changed = (this->debug_hook_enabled != next_enabled);
        this->debug_hook_enabled = next_enabled;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
        if (changed) {
          this->bump_descriptor_mutation_epoch();
          if (!next_enabled && this->context != nullptr) {
            this->inject_console_capture();
          }
        }
#else
        (void)changed;
#endif
      });
  if (!started) {
    delete cdp_server;
    cdp_server = nullptr;
    cdp_server_active = false;
    cdp_waiting_for_debugger = false;
    return false;
  }
  cdp_server_active = true;
  cdp_waiting_for_debugger = wait_for_debugger;
  debug_hook_enabled = explicit_debug_hook_enabled;
  return true;
}

void V8Runtime::stop_cdp_server() {
  cdp_paused_in_message_loop = false;
  cdp_waiting_for_debugger = false;
  cdp_server_active = false;
  if (cdp_server != nullptr) {
    cdp_server->stop();
    delete cdp_server;
    cdp_server = nullptr;
  }
  debug_hook_enabled = explicit_debug_hook_enabled;
}

void V8Runtime::poll_cdp_server() {
  if (cdp_server_active && cdp_server != nullptr) {
    cdp_server->poll();
  }
}

bool V8Runtime::has_cdp_ws_client() const {
  return cdp_server_active && cdp_server != nullptr && cdp_server->has_ws_client();
}

void V8Runtime::wait_for_cdp_debugger_attach(int32_t timeout_ms) {
  if (!cdp_server_active || cdp_server == nullptr || !cdp_waiting_for_debugger) {
    return;
  }
  Time *time = Time::get_singleton();
  OS *os = OS::get_singleton();
  const uint64_t start_ms = time != nullptr ? time->get_ticks_msec() : 0ULL;
  const uint64_t limit_ms = timeout_ms > 0 ? static_cast<uint64_t>(timeout_ms) : 30000ULL;
  while (cdp_waiting_for_debugger && cdp_server_active && cdp_server != nullptr) {
    cdp_server->poll();
    if (!cdp_waiting_for_debugger) {
      break;
    }
    if (time != nullptr && (time->get_ticks_msec() - start_ms) >= limit_ms) {
      cdp_waiting_for_debugger = false;
      break;
    }
    if (os != nullptr) {
      os->delay_msec(2);
    }
  }
}

Dictionary V8Runtime::get_cdp_server_status() const {
  Dictionary status = cdp_server != nullptr ? cdp_server->get_status() : Dictionary();
  status["active"] = cdp_server_active;
  status["waitingForDebugger"] = cdp_waiting_for_debugger;
  status["paused"] = cdp_paused_in_message_loop;
  return status;
}

void V8Runtime::dispatch_cdp_protocol_message(const std::string &utf8_json) {
  if (inspector_session == nullptr || isolate == nullptr || context == nullptr) {
    return;
  }
  if (utf8_json.find("\"Runtime.runIfWaitingForDebugger\"") != std::string::npos) {
    cdp_waiting_for_debugger = false;
  }
  ScopedV8RuntimeEntry entry_guard(this);
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8_inspector::StringView msg_view(
      reinterpret_cast<const uint8_t *>(utf8_json.data()), utf8_json.size());
  static_cast<v8_inspector::V8InspectorSession *>(inspector_session)->dispatchProtocolMessage(msg_view);
}

void V8Runtime::forward_inspector_protocol_to_cdp(const std::string &utf8_json) {
  if (cdp_server_active && cdp_server != nullptr) {
    cdp_server->send_text(utf8_json);
  }
}

void V8Runtime::cdp_run_pause_loop() {
  if (!cdp_server_active || cdp_server == nullptr || !cdp_server->has_ws_client()) {
    return;
  }
  cdp_paused_in_message_loop = true;
  OS *os = OS::get_singleton();
  while (cdp_paused_in_message_loop && cdp_server_active && cdp_server != nullptr && cdp_server->has_ws_client()) {
    cdp_server->poll();
    if (!cdp_paused_in_message_loop) {
      break;
    }
    if (os != nullptr) {
      os->delay_msec(2);
    }
  }
  cdp_paused_in_message_loop = false;
}

void V8Runtime::cdp_quit_pause_loop() {
  cdp_paused_in_message_loop = false;
}

#endif // defined(GODOTTSX_WITH_V8)

} // namespace godot
