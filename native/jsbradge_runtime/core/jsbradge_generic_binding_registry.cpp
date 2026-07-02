#include "jsbradge_generic_binding_registry.h"

namespace godot {

namespace {

JsBradgeGenericCallResult ok_result(const Variant &value = Variant()) {
  JsBradgeGenericCallResult result;
  result.ok = true;
  result.value = value;
  return result;
}

JsBradgeGenericCallResult error_result(const String &code, const String &message) {
  JsBradgeGenericCallResult result;
  result.ok = false;
  result.error_code = code;
  result.message = message;
  return result;
}

} // namespace

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::construct_object(const StringName &class_name) {
  if (!ClassDB::class_exists(class_name)) {
    return error_result("JSB_CLASS_NOT_FOUND", String("Godot class not found: ") + String(class_name));
  }
  Object *object = ClassDB::instantiate(class_name);
  if (object == nullptr) {
    return error_result("JSB_CLASS_NOT_CONSTRUCTIBLE", String("Godot class is not constructible: ") + String(class_name));
  }
  return ok_result(object);
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::call_method(Object *target, const StringName &method_name, const Array &args) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot call method on disposed object.");
  }
  return ok_result(target->callv(method_name, args));
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::get_property(Object *target, const StringName &property_name) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot get property on disposed object.");
  }
  return ok_result(target->get(property_name));
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::set_property(Object *target, const StringName &property_name, const Variant &value) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot set property on disposed object.");
  }
  target->set(property_name, value);
  return ok_result();
}

JsBradgeGenericCallResult JsBradgeGenericBindingRegistry::connect_signal(Object *target, const StringName &signal_name, const Callable &callable) {
  if (target == nullptr) {
    return error_result("JSB_OBJECT_DISPOSED", "Cannot connect signal on disposed object.");
  }
  const Error error = target->connect(signal_name, callable);
  if (error != OK) {
    return error_result("JSB_SIGNAL_CONNECT_FAILED", String("Signal connect failed: ") + String(signal_name));
  }
  return ok_result();
}

} // namespace godot
