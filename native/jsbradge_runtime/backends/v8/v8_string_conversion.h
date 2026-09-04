#pragma once

#if defined(JSBRADGE_WITH_V8)

#include <godot_cpp/variant/string.hpp>

#include <v8.h>

namespace godot {

v8::Local<v8::String> make_v8_string(
    v8::Isolate *isolate,
    const String &value);

} // namespace godot

#endif
