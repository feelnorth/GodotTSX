#include "quickjs_runtime.h"

#include <godot_cpp/classes/json.hpp>

namespace godot {

QuickJsRuntime::QuickJsRuntime() = default;

QuickJsRuntime::~QuickJsRuntime() {
  dispose();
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
  inject_console_capture();
  return true;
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

void QuickJsRuntime::run_gc() {
  if (runtime != nullptr) {
    JS_RunGC(runtime);
  }
}

Dictionary QuickJsRuntime::get_runtime_stats() const {
  Dictionary stats;
  stats["initialized"] = runtime != nullptr && context != nullptr;
  stats["lastError"] = last_error.duplicate(true);
  return stats;
}

void QuickJsRuntime::dispose() {
  if (context != nullptr) {
    JS_FreeContext(context);
    context = nullptr;
  }
  if (runtime != nullptr) {
    JS_FreeRuntime(runtime);
    runtime = nullptr;
  }
  last_error.clear();
  clear_source_maps();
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
    if (!source_map.has("x_jsbradgeLineMappings") ||
        Variant(source_map["x_jsbradgeLineMappings"]).get_type() != Variant::ARRAY) {
      continue;
    }
    Array mappings = source_map["x_jsbradgeLineMappings"];
    for (int64_t mapping_index = 0; mapping_index < mappings.size(); mapping_index += 1) {
      if (Variant(mappings[mapping_index]).get_type() != Variant::DICTIONARY) {
        continue;
      }
      Dictionary mapping = mappings[mapping_index];
      const int64_t mapping_line = int64_t(mapping.get("generatedLine", 0));
      const int64_t mapping_column = int64_t(mapping.get("generatedColumn", 0));
      if (mapping_line != generated_line || mapping_column > generated_column) {
        continue;
      }
      const String original_source = String(mapping.get("source", ""));
      if (original_source.is_empty()) {
        continue;
      }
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

} // namespace godot
