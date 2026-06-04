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
}

Dictionary QuickJsRuntime::make_error(const String &code, const String &message, const String &filename) const {
  Dictionary error;
  error["ok"] = false;
  error["errorCode"] = code;
  error["error"] = code;
  error["message"] = message;
  error["filename"] = filename;
  error["sourcePath"] = filename;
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
  error["line"] = int64_t(0);
  error["column"] = int64_t(0);
  JS_FreeCString(context, message);

  JSValue stack = JS_GetPropertyStr(context, exception, "stack");
  const char *stack_text = JS_ToCString(context, stack);
  const String stack_string = stack_text == nullptr ? "" : String(stack_text);
  error["stack"] = stack_string;
  error["stackFrames"] = parse_stack_frames(stack_string, filename);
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
    Dictionary frame;
    frame["raw"] = line_text;
    frame["sourcePath"] = filename;
    frame["line"] = int64_t(0);
    frame["column"] = int64_t(0);
    frame["functionName"] = line_text.get_slice(" ", 0);
    frames.push_back(frame);
  }
  return frames;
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
