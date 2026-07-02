#include "jsbradge_typed_binding_registry.h"

#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/string_name.hpp>

namespace godot {

namespace {

bool has_text(const char *value) {
  return value != nullptr && value[0] != '\0';
}

GDExtensionMethodBindPtr resolve_godot_method_bind(
    const char *class_name,
    const char *method_name,
    uint32_t method_hash) {
  if (!has_text(class_name) || !has_text(method_name) || method_hash == 0 || gdextension_interface::classdb_get_method_bind == nullptr) {
    return nullptr;
  }
  return gdextension_interface::classdb_get_method_bind(
      StringName(class_name)._native_ptr(),
      StringName(method_name)._native_ptr(),
      method_hash);
}

String stable_text(const char *value) {
  return has_text(value) ? String(value) : String();
}

} // namespace

void JsBradgeTypedBindingRegistry::register_constructor(uint32_t class_id, JsBradgeTypedConstructorThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  constructors.insert(class_id, thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  methods.insert(key(class_id, method_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_property_getter(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  property_getters.insert(key(class_id, property_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_property_setter(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedMethodThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  property_setters.insert(key(class_id, property_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_typed_signal(
    uint32_t class_id,
    uint32_t signal_id,
    JsBradgeTypedSignalThunk thunk) {
  if (thunk == nullptr) {
    return;
  }

  signals.insert(key(class_id, signal_id), thunk);
}

void JsBradgeTypedBindingRegistry::register_utility_function(uint32_t function_id, JsBradgeTypedUtilityThunk thunk) {
  if (function_id == 0 || thunk == nullptr) {
    return;
  }

  utility_functions.insert(function_id, thunk);
}

void JsBradgeTypedBindingRegistry::register_methodbind_ptrcall_hotspot(
    const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (hotspot.class_name == nullptr || hotspot.member_name == nullptr || hotspot.member_name[0] == '\0') {
    return;
  }

  const String hotspot_key = String(hotspot.class_name) + "." + String(hotspot.member_name);
  JsBradgeMethodBindPtrcallHotspot resolved_hotspot = hotspot;
  resolve_methodbind_ptrcall_hotspot(resolved_hotspot);
  methodbind_ptrcall_hotspots.insert(hotspot_key, resolved_hotspot);
  ptrcall_candidates.insert(hotspot_key, true);
}

bool JsBradgeTypedBindingRegistry::resolve_methodbind_ptrcall_hotspot(
    JsBradgeMethodBindPtrcallHotspot &hotspot) const {
  hotspot.methodbind_resolved = false;
  hotspot.method_bind = nullptr;
  hotspot.getter_method_bind = nullptr;
  hotspot.setter_method_bind = nullptr;
  hotspot.resolution_error = nullptr;

  if (!has_text(hotspot.class_name) || !has_text(hotspot.member_name)) {
    hotspot.resolution_error = "missing_class_or_member";
    return false;
  }
  if (gdextension_interface::classdb_get_method_bind == nullptr) {
    hotspot.resolution_error = "classdb_get_method_bind_unavailable";
    return false;
  }

  const String kind = stable_text(hotspot.kind);
  if (kind == "property") {
    if (has_text(hotspot.getter_name) && hotspot.getter_hash != 0) {
      hotspot.getter_method_bind = resolve_godot_method_bind(
          hotspot.class_name,
          hotspot.getter_name,
          hotspot.getter_hash);
    }
    if (has_text(hotspot.setter_name) && hotspot.setter_hash != 0) {
      hotspot.setter_method_bind = resolve_godot_method_bind(
          hotspot.class_name,
          hotspot.setter_name,
          hotspot.setter_hash);
    }
    hotspot.methodbind_resolved = hotspot.getter_method_bind != nullptr || hotspot.setter_method_bind != nullptr;
    if (!hotspot.methodbind_resolved) {
      hotspot.resolution_error = "property_accessor_method_bind_not_found";
    }
    return hotspot.methodbind_resolved;
  }

  const char *method_name = has_text(hotspot.method_bind_name) ? hotspot.method_bind_name : hotspot.member_name;
  const uint32_t method_hash = hotspot.method_bind_hash != 0 ? hotspot.method_bind_hash : hotspot.member_id;
  hotspot.method_bind = resolve_godot_method_bind(hotspot.class_name, method_name, method_hash);
  hotspot.methodbind_resolved = hotspot.method_bind != nullptr;
  if (!hotspot.methodbind_resolved) {
    hotspot.resolution_error = "method_bind_not_found";
  }
  return hotspot.methodbind_resolved;
}

Dictionary JsBradgeTypedBindingRegistry::get_methodbind_ptrcall_report() const {
  Dictionary report;
  Array hotspots;
  Array unresolved_hotspots;
  int64_t resolved_count = 0;

  for (const KeyValue<String, JsBradgeMethodBindPtrcallHotspot> &item : methodbind_ptrcall_hotspots) {
    const JsBradgeMethodBindPtrcallHotspot &hotspot = item.value;
    Dictionary entry;
    entry["member"] = item.key;
    entry["className"] = stable_text(hotspot.class_name);
    entry["memberName"] = stable_text(hotspot.member_name);
    entry["kind"] = stable_text(hotspot.kind);
    entry["classId"] = int64_t(hotspot.class_id);
    entry["memberId"] = int64_t(hotspot.member_id);
    entry["argumentCount"] = int64_t(hotspot.argument_count);
    entry["returnKind"] = stable_text(hotspot.return_kind);
    entry["resolved"] = hotspot.methodbind_resolved;
    entry["methodBindAvailable"] = hotspot.method_bind != nullptr;
    entry["methodBindName"] = stable_text(hotspot.method_bind_name);
    entry["methodBindHash"] = int64_t(hotspot.method_bind_hash);
    entry["getterName"] = stable_text(hotspot.getter_name);
    entry["getterHash"] = int64_t(hotspot.getter_hash);
    entry["getterResolved"] = hotspot.getter_method_bind != nullptr;
    entry["setterName"] = stable_text(hotspot.setter_name);
    entry["setterHash"] = int64_t(hotspot.setter_hash);
    entry["setterResolved"] = hotspot.setter_method_bind != nullptr;
    entry["error"] = stable_text(hotspot.resolution_error);
    hotspots.push_back(entry);
    if (hotspot.methodbind_resolved) {
      resolved_count += 1;
    } else {
      unresolved_hotspots.push_back(entry);
    }
  }

  report["schemaVersion"] = "jsbradge-methodbind-ptrcall-v1";
  report["hotspotCount"] = int64_t(methodbind_ptrcall_hotspots.size());
  report["resolvedHotspotCount"] = resolved_count;
  report["unresolvedHotspotCount"] = int64_t(unresolved_hotspots.size());
  report["hotspots"] = hotspots;
  report["unresolvedHotspots"] = unresolved_hotspots;
  report["resolverEntrypoint"] = "classdb_get_method_bind";
  report["dispatchEntrypoint"] = "object_method_bind_ptrcall";
  report["dispatchInstalled"] = false;
  return report;
}

void JsBradgeTypedBindingRegistry::mark_ptrcall_candidate(const char *member) {
  if (member == nullptr || member[0] == '\0') {
    return;
  }

  ptrcall_candidates.insert(String(member), true);
}

void JsBradgeTypedBindingRegistry::set_signal_connector(JsBradgeTypedSignalConnector connector, void *user_data) {
  handle_store.set_signal_connector(connector, user_data);
}

uint64_t JsBradgeTypedBindingRegistry::bind_object(Object *object, uint32_t class_id, bool js_owned) {
  return handle_store.bind_object(object, class_id, js_owned);
}

bool JsBradgeTypedBindingRegistry::release_object(uint64_t object_handle) {
  return handle_store.release(object_handle);
}

Object *JsBradgeTypedBindingRegistry::resolve_object_ptr(uint64_t object_handle, uint32_t expected_class_id) {
  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, expected_class_id);
  return handle == nullptr ? nullptr : handle->native_ptr;
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_constructor(uint32_t class_id) {
  JsBradgeTypedConstructorThunk *thunk = constructors.getptr(class_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
      const JsBradgeTypedValue *args,
      int arg_count) {
  JsBradgeTypedMethodThunk *thunk = methods.getptr(key(class_id, method_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_property_get(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle) {
  JsBradgeTypedMethodThunk *thunk = property_getters.getptr(key(class_id, property_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, nullptr, 0);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_property_set(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedMethodThunk *thunk = property_setters.getptr(key(class_id, property_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_typed_signal_connect(
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedSignalThunk *thunk = signals.getptr(key(class_id, signal_id));
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(handle_store, object_handle, signal_id, args, arg_count);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::call_utility_function(
    uint32_t function_id,
    const JsBradgeTypedValue *args,
    int arg_count) {
  JsBradgeTypedUtilityThunk *thunk = utility_functions.getptr(function_id);
  if (thunk == nullptr || *thunk == nullptr) {
    return make_not_bound_error();
  }

  return (*thunk)(args, arg_count);
}

uint64_t JsBradgeTypedBindingRegistry::key(uint32_t class_id, uint32_t method_id) const {
  return (uint64_t(class_id) << 32) | uint64_t(method_id);
}

JsBradgeTypedCallResult JsBradgeTypedBindingRegistry::make_not_bound_error() const {
  JsBradgeTypedCallResult result;
  result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  result.message = JsBradgeTypedHandleStore::error_message(result.error);
  return result;
}

} // namespace godot
