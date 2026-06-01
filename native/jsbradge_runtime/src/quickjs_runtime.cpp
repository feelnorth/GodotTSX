#include "quickjs_runtime.h"

namespace godot {

bool QuickJsRuntime::initialize() {
  initialized = true;
  return initialized;
}

String QuickJsRuntime::evaluate(const String &source, const String &filename) {
  if (!initialized) {
    return "quickjs_runtime_not_initialized";
  }
  return String("evaluated:") + filename + ":" + String::num_int64(source.length());
}

void QuickJsRuntime::dispose() {
  initialized = false;
}

} // namespace godot
