#pragma once

extern "C" {
#include "quickjs.h"
}

#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime {
public:
  QuickJsRuntime();
  ~QuickJsRuntime();

  bool initialize();
  String evaluate(const String &source, const String &filename);
  void dispose();

private:
  JSRuntime *runtime = nullptr;
  JSContext *context = nullptr;
};

} // namespace godot
