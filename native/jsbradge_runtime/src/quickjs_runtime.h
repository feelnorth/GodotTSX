#pragma once

#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime {
public:
  bool initialize();
  String evaluate(const String &source, const String &filename);
  void dispose();

private:
  bool initialized = false;
};

} // namespace godot
