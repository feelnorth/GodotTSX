#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

struct JsBradgeGenericCallResult {
  bool ok = false;
  String error_code;
  String message;
  Variant value;
};

class JsBradgeGenericBindingRegistry {
public:
  JsBradgeGenericCallResult construct_object(const StringName &class_name);
  JsBradgeGenericCallResult call_method(Object *target, const StringName &method_name, const Array &args);
  JsBradgeGenericCallResult get_property(Object *target, const StringName &property_name);
  JsBradgeGenericCallResult set_property(Object *target, const StringName &property_name, const Variant &value);
  JsBradgeGenericCallResult connect_signal(Object *target, const StringName &signal_name, const Callable &callable);
};

} // namespace godot
