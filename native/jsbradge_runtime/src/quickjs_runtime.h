#pragma once

extern "C" {
#include "quickjs.h"
}

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class QuickJsRuntime {
public:
  QuickJsRuntime();
  ~QuickJsRuntime();

  bool initialize();
  String evaluate(const String &source, const String &filename);
  Dictionary call_function(const String &function_name, const Dictionary &payload);
  Dictionary set_global_json(const String &name, const Dictionary &value);
  Dictionary get_last_error() const;
  void dispose();

private:
  Dictionary make_error(const String &code, const String &message, const String &filename = "") const;
  String dictionary_to_json(const Dictionary &value) const;
  Dictionary json_to_dictionary(const String &value) const;

  JSRuntime *runtime = nullptr;
  JSContext *context = nullptr;
  Dictionary last_error;
};

} // namespace godot
