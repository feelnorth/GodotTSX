#pragma once

#include "../../core/jsbradge_build_config.h"

#if defined(JSBRADGE_WITH_V8)

#include <godot_cpp/variant/string.hpp>

#include <v8.h>

namespace godot {

// Primitive strings only; coercive Value conversion keeps its original path.
String read_v8_primitive_string(
    v8::Isolate *isolate,
    v8::Local<v8::String> value);

v8::Local<v8::String> make_v8_string(
    v8::Isolate *isolate,
    const String &value);

} // namespace godot

#endif
