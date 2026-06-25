#include "godot_typed_bindings.h"

#include "../core/jsbradge_typed_return.h"
#include "../core/jsbradge_typed_value_codec.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/method_bind.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/vector3.hpp>

namespace godot {

static JsBradgeTypedCallResult make_typed_error(JsBradgeTypedError error) {
  JsBradgeTypedCallResult result;
  result.error = error;
  result.message = JsBradgeTypedHandleStore::error_message(error);
  return result;
}

static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value) {
  return JsBradgeTypedValueCodec::decode_bool(value, out_value);
}

static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value) {
  return JsBradgeTypedValueCodec::decode_int(value, out_value);
}

static bool decode_float(const JsBradgeTypedValue &value, double &out_value) {
  return JsBradgeTypedValueCodec::decode_float(value, out_value);
}

static bool decode_string(const JsBradgeTypedValue &value, String &out_value) {
  return JsBradgeTypedValueCodec::decode_string(value, out_value);
}

static bool decode_string_name(const JsBradgeTypedValue &value, StringName &out_value) {
  String text;
  if (!decode_string(value, text)) {
    return false;
  }
  out_value = StringName(text);
  return true;
}

static bool decode_node_path(const JsBradgeTypedValue &value, NodePath &out_value) {
  String text;
  if (!decode_string(value, text)) {
    return false;
  }
  out_value = NodePath(text);
  return true;
}

static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {
  return JsBradgeTypedValueCodec::decode_vector3(value, out_value);
}

template <typename T>
static bool decode_object_pointer(JsBradgeTypedHandleStore &store, const JsBradgeTypedValue &value, T *&out_value) {
  if (value.kind != JsBradgeTypedValueKind::OBJECT || value.object_handle == 0) {
    return false;
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(value.object_handle, 0);
  if (handle == nullptr) {
    return false;
  }
  out_value = Object::cast_to<T>(handle->native_ptr);
  return out_value != nullptr;
}

JsBradgeTypedCallResult jsb_typed_call_Object_get_instance_id(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3000
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Object *target = Object::cast_to<Object>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *method = ClassDB::get_method("Object", "get_instance_id");
  if (method == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  int64_t ret{};
  method->ptrcall(target, nullptr, &ret);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::INT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_int(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Node_get_node(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3002
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node *target = Object::cast_to<Node>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  NodePath path;
  if (!decode_node_path(args[0], path)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *method = ClassDB::get_method("Node", "get_node");
  if (method == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  Node *ret{};
  const void *ptr_args[1] = { &path };
  method->ptrcall(target, ptr_args, &ret);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, ret == nullptr ? 0 : store.bind_object(ret, JSB_CLASS_NODE, false));
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Node3D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4001
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node3D *target = Object::cast_to<Node3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *getter = ClassDB::get_method("Node3D", "get_position");
  if (getter == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  Vector3 ret{};
  getter->ptrcall(target, nullptr, &ret);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Node3D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4001
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node3D *target = Object::cast_to<Node3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 value;
  if (!decode_vector3(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *setter = ClassDB::get_method("Node3D", "set_position");
  if (setter == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  const void *ptr_args[1] = { &value };
  setter->ptrcall(target, ptr_args, nullptr);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_RigidBody3D_apply_central_impulse(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3001
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RigidBody3D *target = Object::cast_to<RigidBody3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 impulse;
  if (!decode_vector3(args[0], impulse)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *method = ClassDB::get_method("RigidBody3D", "apply_central_impulse");
  if (method == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  const void *ptr_args[1] = { &impulse };
  method->ptrcall(target, ptr_args, nullptr);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_signal_connect(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    uint32_t signal_id,
    const JsBradgeTypedValue *args,
    int arg_count) {
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Object *target = handle->native_ptr;
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  String callback_id;
  if (!decode_string(args[0], callback_id) || callback_id.is_empty()) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  StringName signal_name;
  switch (signal_id) {
    case JSB_SIGNAL_NODE_READY:
      signal_name = StringName("ready");
      break;
    case JSB_SIGNAL_NODE_TREE_EXITED:
      signal_name = StringName("tree_exited");
      break;
    default:
      return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  if (!target->has_signal(signal_name)) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  return JsBradgeTypedCallResult();
}

void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {
  registry.register_typed_method(JSB_CLASS_OBJECT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_signal(JSB_CLASS_NODE, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_property_getter(JSB_CLASS_NODE3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_NODE3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3001, jsb_typed_call_RigidBody3D_apply_central_impulse);
}

} // namespace godot
