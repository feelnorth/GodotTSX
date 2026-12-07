#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/variant/string.hpp>

#include <cstdint>

namespace godot {

uint32_t godottsx_generated_typed_class_id_for_name(const String &class_name);
uint32_t godottsx_typed_class_id_for_object(Object *object);

} // namespace godot
