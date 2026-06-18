#include "godot_typed_bindings.h"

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

static bool decode_bool(const Variant &value, bool &out_value) {
  if (value.get_type() != Variant::BOOL) {
    return false;
  }
  out_value = bool(value);
  return true;
}

static bool decode_int(const Variant &value, int64_t &out_value) {
  if (value.get_type() != Variant::INT) {
    return false;
  }
  out_value = int64_t(value);
  return true;
}

static bool decode_float(const Variant &value, double &out_value) {
  if (value.get_type() != Variant::FLOAT && value.get_type() != Variant::INT) {
    return false;
  }
  out_value = double(value);
  return true;
}

static bool decode_string(const Variant &value, String &out_value) {
  if (value.get_type() != Variant::STRING && value.get_type() != Variant::STRING_NAME && value.get_type() != Variant::NODE_PATH) {
    return false;
  }
  out_value = String(value);
  return true;
}

static bool decode_string_name(const Variant &value, StringName &out_value) {
  if (value.get_type() != Variant::STRING_NAME && value.get_type() != Variant::STRING) {
    return false;
  }
  out_value = StringName(String(value));
  return true;
}

static bool decode_node_path(const Variant &value, NodePath &out_value) {
  if (value.get_type() == Variant::NODE_PATH) {
    out_value = NodePath(value);
    return true;
  }
  if (value.get_type() == Variant::STRING || value.get_type() == Variant::STRING_NAME) {
    out_value = NodePath(String(value));
    return true;
  }
  return false;
}

static bool decode_vector3(const Variant &value, Vector3 &out_value) {
  JsBradgeTypedValue typed_value;
  if (!JsBradgeTypedValueCodec::from_variant(value, typed_value)) {
    return false;
  }
  return JsBradgeTypedValueCodec::decode_vector3(typed_value, out_value);
}

template <typename T>
static bool decode_object_pointer(const Variant &value, T *&out_value) {
  if (value.get_type() != Variant::OBJECT) {
    return false;
  }
  Object *object = value;
  out_value = Object::cast_to<T>(object);
  return out_value != nullptr;
}

JsBradgeTypedCallResult jsb_typed_call_Object_get_instance_id(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const Variant **args,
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
  JsBradgeTypedCallResult result;
  result.value = Variant(ret);
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Node_get_node(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const Variant **args,
    int arg_count) {
  // Typed ABI method id: 3002
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  if (args[0] == nullptr) {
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
  if (!decode_node_path(*args[0], path)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  MethodBind *method = ClassDB::get_method("Node", "get_node");
  if (method == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_METHOD_NOT_BOUND);
  }
  Node *ret{};
  const void *ptr_args[1] = { &path };
  method->ptrcall(target, ptr_args, &ret);
  JsBradgeTypedCallResult result;
  result.value = Variant(ret);
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_RigidBody3D_apply_central_impulse(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const Variant **args,
    int arg_count) {
  // Typed ABI method id: 3001
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  if (args[0] == nullptr) {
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
  if (!decode_vector3(*args[0], impulse)) {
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

void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {
  registry.register_typed_method(JSB_CLASS_OBJECT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3001, jsb_typed_call_RigidBody3D_apply_central_impulse);
}

} // namespace godot
