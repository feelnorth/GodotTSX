#include "godot_typed_bindings.h"

#include "../core/jsbradge_typed_return.h"
#include "../core/jsbradge_typed_value_codec.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/core/memory.hpp>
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

JsBradgeTypedCallResult jsb_typed_construct_Object(JsBradgeTypedHandleStore &store) {
  Object *object = memnew(Object);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_OBJECT, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_OBJECT, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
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
  const int64_t ret = static_cast<int64_t>(target->get_instance_id());
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::INT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_int(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Object_has_signal(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3009
  if (arg_count != 1 || args == nullptr) {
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
  StringName signal;
  if (!decode_string_name(args[0], signal)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  const bool ret = target->has_signal(signal);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_construct_Node(JsBradgeTypedHandleStore &store) {
  Node *object = memnew(Node);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_NODE, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, handle);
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
  Node *ret = target->get_node_or_null(path);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, ret == nullptr ? 0 : store.bind_object(ret, JSB_CLASS_NODE, false));
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Node_add_child(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3003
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
  Node *node;
  if (!decode_object_pointer<Node>(store, args[0], node)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->add_child(node);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_Node_remove_child(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3004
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
  Node *node;
  if (!decode_object_pointer<Node>(store, args[0], node)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->remove_child(node);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_Node_queue_free(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3005
  if (arg_count != 0) {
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
  target->queue_free();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Node_name(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4005
  if (arg_count != 0) {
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
  String ret = String(target->get_name());
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Node_name(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4005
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
  String value;
  if (!decode_string(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_name(StringName(value));
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Node3D(JsBradgeTypedHandleStore &store) {
  Node3D *object = memnew(Node3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_NODE3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE3D, handle);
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
  Vector3 ret = target->get_position();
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
  target->set_position(value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_RigidBody3D(JsBradgeTypedHandleStore &store) {
  RigidBody3D *object = memnew(RigidBody3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_RIGIDBODY3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_RIGIDBODY3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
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
  target->apply_central_impulse(impulse);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_mass(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4002
  if (arg_count != 0) {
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
  const double ret = static_cast<double>(target->get_mass());
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_float(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_mass(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4002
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
  double value;
  if (!decode_float(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_mass(static_cast<float>(value));
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_freeze(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4003
  if (arg_count != 0) {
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
  const bool ret = target->is_freeze_enabled();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_freeze(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4003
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
  bool value;
  if (!decode_bool(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_freeze_enabled(value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_linear_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4004
  if (arg_count != 0) {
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
  Vector3 ret = target->get_linear_velocity();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_linear_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4004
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
  Vector3 value;
  if (!decode_vector3(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_linear_velocity(value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Resource(JsBradgeTypedHandleStore &store) {
  Resource *object = memnew(Resource);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_RESOURCE, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_RESOURCE, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Resource_resource_path(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4006
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Resource *target = Object::cast_to<Resource>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String ret = target->get_path();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Resource_resource_path(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4006
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Resource *target = Object::cast_to<Resource>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String value;
  if (!decode_string(args[0], value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_path(value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_PackedScene(JsBradgeTypedHandleStore &store) {
  PackedScene *object = memnew(PackedScene);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_PACKEDSCENE, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_PACKEDSCENE, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_PackedScene_instantiate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3006
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  PackedScene *target = Object::cast_to<PackedScene>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Node *ret = target->instantiate();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, ret == nullptr ? 0 : store.bind_object(ret, JSB_CLASS_NODE, false));
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_ResourceLoader_load(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3007
  if (arg_count != 2 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  ResourceLoader *target = ResourceLoader::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  String path;
  if (!decode_string(args[0], path)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String typeHint;
  if (!decode_string(args[1], typeHint)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Ref<Resource> ret_ref = target->load(path, typeHint);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_RESOURCE, ret_ref.is_valid() ? store.bind_ref_counted_object(ret_ref, JSB_CLASS_RESOURCE) : 0);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_ResourceLoader_exists(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3008
  if (arg_count != 2 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  ResourceLoader *target = ResourceLoader::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  String path;
  if (!decode_string(args[0], path)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String typeHint;
  if (!decode_string(args[1], typeHint)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  const bool ret = target->exists(path, typeHint);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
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
  int signal_argument_count = -1;
  switch (signal_id) {
    case JSB_SIGNAL_NODE_READY:
      signal_name = StringName("ready");
      signal_argument_count = 0;
      break;
    case JSB_SIGNAL_NODE_TREE_EXITED:
      signal_name = StringName("tree_exited");
      signal_argument_count = 0;
      break;
    case JSB_SIGNAL_RIGIDBODY3D_BODY_ENTERED:
      signal_name = StringName("body_entered");
      signal_argument_count = 1;
      break;
    default:
      return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  if (!target->has_signal(signal_name)) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  return store.connect_signal(target, signal_name, callback_id, signal_argument_count);
}

void visit_generated_godot_typed_classes(JsBradgeGeneratedTypedClassVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedClassInfo{"Object", JSB_CLASS_OBJECT, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Node", JSB_CLASS_NODE, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Node3D", JSB_CLASS_NODE3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"RigidBody3D", JSB_CLASS_RIGIDBODY3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Resource", JSB_CLASS_RESOURCE, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"PackedScene", JSB_CLASS_PACKEDSCENE, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"ResourceLoader", JSB_CLASS_RESOURCELOADER, false}, user_data);
}

void visit_generated_godot_typed_methods(JsBradgeGeneratedTypedMethodVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedMethodInfo{"getInstanceId", "get_instance_id", JSB_CLASS_OBJECT, 3000, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"hasSignal", "has_signal", JSB_CLASS_OBJECT, 3009, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getNode", "get_node", JSB_CLASS_NODE, 3002, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"addChild", "add_child", JSB_CLASS_NODE, 3003, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"removeChild", "remove_child", JSB_CLASS_NODE, 3004, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"queueFree", "queue_free", JSB_CLASS_NODE, 3005, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"applyCentralImpulse", "apply_central_impulse", JSB_CLASS_RIGIDBODY3D, 3001, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"instantiate", "instantiate", JSB_CLASS_PACKEDSCENE, 3006, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"load", "load", JSB_CLASS_RESOURCELOADER, 3007, 2}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"exists", "exists", JSB_CLASS_RESOURCELOADER, 3008, 2}, user_data);
}

void visit_generated_godot_typed_properties(JsBradgeGeneratedTypedPropertyVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedPropertyInfo{"name", "name", JSB_CLASS_NODE, 4005}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"position", "position", JSB_CLASS_NODE3D, 4001}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"mass", "mass", JSB_CLASS_RIGIDBODY3D, 4002}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"freeze", "freeze", JSB_CLASS_RIGIDBODY3D, 4003}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"linearVelocity", "linear_velocity", JSB_CLASS_RIGIDBODY3D, 4004}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"resourcePath", "resource_path", JSB_CLASS_RESOURCE, 4006}, user_data);
}

void visit_generated_godot_typed_signals(JsBradgeGeneratedTypedSignalVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectReady", "ready", JSB_CLASS_NODE, 5000, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectTreeExited", "tree_exited", JSB_CLASS_NODE, 5001, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectBodyEntered", "body_entered", JSB_CLASS_RIGIDBODY3D, 5002, 1}, user_data);
}

void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {
  registry.register_constructor(JSB_CLASS_OBJECT, jsb_typed_construct_Object);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_NODE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3009, jsb_typed_call_Object_has_signal);
  registry.register_constructor(JSB_CLASS_NODE, jsb_typed_construct_Node);
  registry.register_typed_method(JSB_CLASS_NODE, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_NODE, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_NODE, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_property_getter(JSB_CLASS_NODE, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_NODE, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_NODE3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_NODE3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_signal(JSB_CLASS_NODE, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5001, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_NODE3D, jsb_typed_construct_Node3D);
  registry.register_typed_property_getter(JSB_CLASS_NODE3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_NODE3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_constructor(JSB_CLASS_RIGIDBODY3D, jsb_typed_construct_RigidBody3D);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3001, jsb_typed_call_RigidBody3D_apply_central_impulse);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4002, jsb_typed_get_RigidBody3D_mass);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4002, jsb_typed_set_RigidBody3D_mass);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4003, jsb_typed_get_RigidBody3D_freeze);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4003, jsb_typed_set_RigidBody3D_freeze);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4004, jsb_typed_get_RigidBody3D_linear_velocity);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4004, jsb_typed_set_RigidBody3D_linear_velocity);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5002, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_RESOURCE, jsb_typed_construct_Resource);
  registry.register_typed_property_getter(JSB_CLASS_RESOURCE, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_RESOURCE, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_PACKEDSCENE, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_PACKEDSCENE, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_constructor(JSB_CLASS_PACKEDSCENE, jsb_typed_construct_PackedScene);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3006, jsb_typed_call_PackedScene_instantiate);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3007, jsb_typed_call_ResourceLoader_load);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3008, jsb_typed_call_ResourceLoader_exists);
}

} // namespace godot
