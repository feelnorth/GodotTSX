#include "jsbradge_typed_binding_registry.h"

#include "../generated/godot_typed_binding_ids.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/method_ptrcall.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/vector3.hpp>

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

bool is_methodbind_dispatch_interface_available() {
  return gdextension_interface::object_method_bind_ptrcall != nullptr;
}

JsBradgeTypedCallResult make_ptrcall_error(JsBradgeTypedError error, const String &message) {
  JsBradgeTypedCallResult result;
  result.error = error;
  result.message = message;
  return result;
}

bool is_vector3_property_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "property" &&
      stable_text(hotspot.return_kind) == "Vector3" &&
      has_text(hotspot.getter_name) &&
      has_text(hotspot.setter_name);
}

bool is_int_no_arg_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "Object" &&
      stable_text(hotspot.member_name) == "get_instance_id" &&
      stable_text(hotspot.return_kind) == "int" &&
      hotspot.argument_count == 0 &&
      has_text(hotspot.method_bind_name);
}

bool is_void_vector3_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "RigidBody3D" &&
      stable_text(hotspot.member_name) == "apply_central_impulse" &&
      stable_text(hotspot.return_kind) == "void" &&
      hotspot.argument_count == 1 &&
      has_text(hotspot.method_bind_name);
}

bool is_void_vector3_vector3_bool_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "Node3D" &&
      stable_text(hotspot.member_name) == "look_at" &&
      stable_text(hotspot.return_kind) == "void" &&
      hotspot.argument_count == 3 &&
      has_text(hotspot.method_bind_name);
}

bool is_void_node_bool_int_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "Node" &&
      stable_text(hotspot.member_name) == "add_child" &&
      stable_text(hotspot.return_kind) == "void" &&
      hotspot.argument_count == 3 &&
      has_text(hotspot.method_bind_name);
}

bool is_object_nodepath_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.kind) == "method" &&
      stable_text(hotspot.class_name) == "Node" &&
      stable_text(hotspot.member_name) == "get_node" &&
      stable_text(hotspot.return_kind) == "Node" &&
      hotspot.argument_count == 1 &&
      has_text(hotspot.method_bind_name);
}

bool is_basic_method_signature_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (stable_text(hotspot.kind) != "method" || !has_text(hotspot.method_bind_name)) {
    return false;
  }

  const String signature_key = stable_text(hotspot.signature_key);
  return signature_key == "method:int()" ||
      signature_key == "method:String()" ||
      signature_key == "method:bool()" ||
      signature_key == "method:bool(StringName)";
}

bool is_object_base_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return stable_text(hotspot.class_name) == "Object";
}

bool is_profile_method_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  return is_int_no_arg_method_hotspot(hotspot) ||
      is_void_vector3_method_hotspot(hotspot) ||
      is_void_vector3_vector3_bool_method_hotspot(hotspot) ||
      is_void_node_bool_int_method_hotspot(hotspot) ||
      is_object_nodepath_method_hotspot(hotspot) ||
      is_basic_method_signature_hotspot(hotspot);
}

bool is_dispatch_ready_hotspot(const JsBradgeMethodBindPtrcallHotspot &hotspot) {
  if (!hotspot.methodbind_resolved || !is_methodbind_dispatch_interface_available()) {
    return false;
  }
  if (is_vector3_property_hotspot(hotspot)) {
    return hotspot.getter_method_bind != nullptr || hotspot.setter_method_bind != nullptr;
  }
  if (is_profile_method_hotspot(hotspot)) {
    return hotspot.method_bind != nullptr;
  }
  return false;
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
  const String kind = stable_text(hotspot.kind);
  if (hotspot.member_id != 0) {
    if (kind == "property") {
      methodbind_property_hotspots_by_member_id.insert(hotspot.member_id, hotspot_key);
    } else {
      methodbind_method_hotspots_by_member_id.insert(hotspot.member_id, hotspot_key);
    }
  }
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
  int64_t dispatch_ready_count = 0;

  for (const KeyValue<String, JsBradgeMethodBindPtrcallHotspot> &item : methodbind_ptrcall_hotspots) {
    const JsBradgeMethodBindPtrcallHotspot &hotspot = item.value;
    const bool dispatch_ready = is_dispatch_ready_hotspot(hotspot);
    Dictionary entry;
    entry["member"] = item.key;
    entry["className"] = stable_text(hotspot.class_name);
    entry["memberName"] = stable_text(hotspot.member_name);
    entry["kind"] = stable_text(hotspot.kind);
    entry["classId"] = int64_t(hotspot.class_id);
    entry["memberId"] = int64_t(hotspot.member_id);
    entry["argumentCount"] = int64_t(hotspot.argument_count);
    entry["returnKind"] = stable_text(hotspot.return_kind);
    entry["signatureKey"] = stable_text(hotspot.signature_key);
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
    entry["dispatchReady"] = dispatch_ready;
    entry["dispatchCount"] = int64_t(hotspot.dispatch_count);
    entry["error"] = stable_text(hotspot.resolution_error);
    hotspots.push_back(entry);
    if (hotspot.methodbind_resolved) {
      resolved_count += 1;
    } else {
      unresolved_hotspots.push_back(entry);
    }
    if (dispatch_ready) {
      dispatch_ready_count += 1;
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
  report["dispatchInstalled"] = is_methodbind_dispatch_interface_available();
  report["dispatchCoverageHotspotCount"] = dispatch_ready_count;
  report["ptrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count + property_ptrcall_dispatch_count);
  report["methodPtrcallDispatchCount"] = int64_t(method_ptrcall_dispatch_count);
  report["propertyPtrcallDispatchCount"] = int64_t(property_ptrcall_dispatch_count);
  report["ptrcallDispatchMissCount"] = int64_t(ptrcall_dispatch_miss_count);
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
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_method(class_id, method_id, object_handle, args, arg_count, ptrcall_result)) {
    return ptrcall_result;
  }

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
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_get(class_id, property_id, object_handle, ptrcall_result)) {
    return ptrcall_result;
  }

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
  JsBradgeTypedCallResult ptrcall_result;
  if (try_call_methodbind_ptrcall_property_set(class_id, property_id, object_handle, args, arg_count, ptrcall_result)) {
    return ptrcall_result;
  }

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

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method(
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  String *hotspot_key = methodbind_method_hotspots_by_member_id.getptr(method_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_profile_method_hotspot(*hotspot)) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (hotspot->method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  const bool object_base_method = is_object_base_method_hotspot(*hotspot);
  if (!object_base_method && class_id != hotspot->class_id) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  const uint32_t expected_class_id = object_base_method ? 0 : hotspot->class_id;
  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, expected_class_id);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  const String signature_key = stable_text(hotspot->signature_key);
  if (signature_key == "method:int()") {
    if (arg_count != 0) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    int64_t value = 0;
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        handle->native_ptr->_owner,
        nullptr,
        &value);

    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::INT;
    typed_return.typed = JsBradgeTypedValueCodec::encode_int(value);
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (signature_key == "method:String()") {
    if (arg_count != 0) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    String value;
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        handle->native_ptr->_owner,
        nullptr,
        &value);

    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::STRING;
    typed_return.typed = JsBradgeTypedValueCodec::encode_string(value);
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (signature_key == "method:bool()") {
    if (arg_count != 0) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    PtrToArg<bool>::EncodeT value_encoded = 0;
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        handle->native_ptr->_owner,
        nullptr,
        &value_encoded);

    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::BOOL;
    typed_return.typed = JsBradgeTypedValueCodec::encode_bool(PtrToArg<bool>::convert(&value_encoded));
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (signature_key == "method:bool(StringName)") {
    if (arg_count != 1 || args == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    String signal_text;
    if (!JsBradgeTypedValueCodec::decode_string(args[0], signal_text)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    StringName signal_name(signal_text);
    PtrToArg<bool>::EncodeT value_encoded = 0;
    const GDExtensionConstTypePtr ptrcall_args[1] = { &signal_name };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        handle->native_ptr->_owner,
        ptrcall_args,
        &value_encoded);

    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::BOOL;
    typed_return.typed = JsBradgeTypedValueCodec::encode_bool(PtrToArg<bool>::convert(&value_encoded));
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (is_int_no_arg_method_hotspot(*hotspot)) {
    if (arg_count != 0) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    int64_t value = 0;
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        handle->native_ptr->_owner,
        nullptr,
        &value);

    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::INT;
    typed_return.typed = JsBradgeTypedValueCodec::encode_int(value);
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (is_void_vector3_method_hotspot(*hotspot)) {
    if (arg_count != 1 || args == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }
    RigidBody3D *target = Object::cast_to<RigidBody3D>(handle->native_ptr);
    if (target == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    Vector3 value;
    if (!JsBradgeTypedValueCodec::decode_vector3(args[0], value)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    const GDExtensionConstTypePtr ptrcall_args[1] = { &value };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        target->_owner,
        ptrcall_args,
        nullptr);

    out_result = JsBradgeTypedCallResult();
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (is_void_vector3_vector3_bool_method_hotspot(*hotspot)) {
    if (arg_count != 3 || args == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }
    Node3D *target = Object::cast_to<Node3D>(handle->native_ptr);
    if (target == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    Vector3 look_target;
    Vector3 up;
    bool use_model_front = false;
    if (!JsBradgeTypedValueCodec::decode_vector3(args[0], look_target) ||
        !JsBradgeTypedValueCodec::decode_vector3(args[1], up) ||
        !JsBradgeTypedValueCodec::decode_bool(args[2], use_model_front)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    int8_t use_model_front_encoded = 0;
    PtrToArg<bool>::encode(use_model_front, &use_model_front_encoded);
    const GDExtensionConstTypePtr ptrcall_args[3] = { &look_target, &up, &use_model_front_encoded };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        target->_owner,
        ptrcall_args,
        nullptr);

    out_result = JsBradgeTypedCallResult();
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (is_void_node_bool_int_method_hotspot(*hotspot)) {
    if (arg_count != 3 || args == nullptr || args[0].kind != JsBradgeTypedValueKind::OBJECT) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }
    Node *target = Object::cast_to<Node>(handle->native_ptr);
    if (target == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    JsBradgeTypedObjectHandle *child_handle = handle_store.resolve(args[0].object_handle, 0);
    Node *child_node = child_handle == nullptr ? nullptr : Object::cast_to<Node>(child_handle->native_ptr);
    bool force_readable_name = false;
    int64_t internal_raw = 0;
    if (child_node == nullptr ||
        !JsBradgeTypedValueCodec::decode_bool(args[1], force_readable_name) ||
        !JsBradgeTypedValueCodec::decode_int(args[2], internal_raw)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    GDExtensionObjectPtr child_owner = child_node->_owner;
    int8_t force_readable_name_encoded = 0;
    PtrToArg<bool>::encode(force_readable_name, &force_readable_name_encoded);
    const int64_t internal_encoded = internal_raw;
    const GDExtensionConstTypePtr ptrcall_args[3] = { &child_owner, &force_readable_name_encoded, &internal_encoded };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        target->_owner,
        ptrcall_args,
        nullptr);

    out_result = JsBradgeTypedCallResult();
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  if (is_object_nodepath_method_hotspot(*hotspot)) {
    if (arg_count != 1 || args == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }
    Node *target = Object::cast_to<Node>(handle->native_ptr);
    if (target == nullptr) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    String path_text;
    if (!JsBradgeTypedValueCodec::decode_string(args[0], path_text)) {
      out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
      return true;
    }

    NodePath path(path_text);
    GodotObject *ret = nullptr;
    const GDExtensionConstTypePtr ptrcall_args[1] = { &path };
    gdextension_interface::object_method_bind_ptrcall(
        hotspot->method_bind,
        target->_owner,
        ptrcall_args,
        &ret);

    Object *bound = ret == nullptr ? nullptr : reinterpret_cast<Object *>(internal::get_object_instance_binding(ret));
    Node *typed_ret = Object::cast_to<Node>(bound);
    JsBradgeTypedReturnValue typed_return;
    typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
    typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, typed_ret == nullptr ? 0 : handle_store.bind_object(typed_ret, JSB_CLASS_NODE, false));
    out_result = JsBradgeTypedCallResult();
    out_result.value = typed_return;
    hotspot->dispatch_count += 1;
    method_ptrcall_dispatch_count += 1;
    return true;
  }

  ptrcall_dispatch_miss_count += 1;
  return false;
}

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    JsBradgeTypedCallResult &out_result) {
  (void)class_id;

  String *hotspot_key = methodbind_property_hotspots_by_member_id.getptr(property_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr || !is_vector3_property_hotspot(*hotspot) || hotspot->getter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }

  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, 0);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  Vector3 value;
  gdextension_interface::object_method_bind_ptrcall(
      hotspot->getter_method_bind,
      handle->native_ptr->_owner,
      nullptr,
      &value);

  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(value);
  out_result = JsBradgeTypedCallResult();
  out_result.value = typed_return;
  hotspot->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
}

bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_set(
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  (void)class_id;

  String *hotspot_key = methodbind_property_hotspots_by_member_id.getptr(property_id);
  if (hotspot_key == nullptr) {
    return false;
  }

  JsBradgeMethodBindPtrcallHotspot *hotspot = methodbind_ptrcall_hotspots.getptr(*hotspot_key);
  if (hotspot == nullptr || !is_vector3_property_hotspot(*hotspot) || hotspot->setter_method_bind == nullptr) {
    ptrcall_dispatch_miss_count += 1;
    return false;
  }
  if (!is_methodbind_dispatch_interface_available()) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND, "Godot object_method_bind_ptrcall is unavailable.");
    return true;
  }
  if (arg_count != 1 || args == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
    return true;
  }

  Vector3 value;
  if (!JsBradgeTypedValueCodec::decode_vector3(args[0], value)) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_TYPE_MISMATCH, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_TYPE_MISMATCH));
    return true;
  }

  JsBradgeTypedObjectHandle *handle = handle_store.resolve(object_handle, 0);
  if (handle == nullptr || handle->native_ptr == nullptr) {
    out_result = make_ptrcall_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED, JsBradgeTypedHandleStore::error_message(JsBradgeTypedError::JSB_OBJECT_DISPOSED));
    return true;
  }

  const GDExtensionConstTypePtr ptrcall_args[1] = { &value };
  gdextension_interface::object_method_bind_ptrcall(
      hotspot->setter_method_bind,
      handle->native_ptr->_owner,
      ptrcall_args,
      nullptr);

  out_result = JsBradgeTypedCallResult();
  hotspot->dispatch_count += 1;
  property_ptrcall_dispatch_count += 1;
  return true;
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
