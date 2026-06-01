#include "quickjs_runtime.h"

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

void QuickJsRuntime::dispose() {
  if (context != nullptr) {
    JS_FreeContext(context);
    context = nullptr;
  }
  if (runtime != nullptr) {
    JS_FreeRuntime(runtime);
    runtime = nullptr;
  }
}

} // namespace godot
