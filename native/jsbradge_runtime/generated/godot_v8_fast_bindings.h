#pragma once

#include <cstdint>

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#include <v8-fast-api-calls.h>

namespace godot {

const v8::CFunction *generated_v8_fast_method(
    uint32_t declaring_class_id,
    uint32_t method_id);
v8::FunctionCallback generated_v8_specialized_method_callback(
    uint32_t declaring_class_id,
    uint32_t method_id);

} // namespace godot
#endif
