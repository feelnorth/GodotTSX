#include "godot_typed_bindings.h"

#include "../core/jsbradge_typed_return.h"
#include "../core/jsbradge_typed_value_codec.h"

#include <godot_cpp/classes/animation_player.hpp>
#include <godot_cpp/classes/area3d.hpp>
#include <godot_cpp/classes/audio_stream_player.hpp>
#include <godot_cpp/classes/button.hpp>
#include <godot_cpp/classes/camera3d.hpp>
#include <godot_cpp/classes/canvas_item.hpp>
#include <godot_cpp/classes/character_body3d.hpp>
#include <godot_cpp/classes/color_rect.hpp>
#include <godot_cpp/classes/compressed_texture2d.hpp>
#include <godot_cpp/classes/control.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/input.hpp>
#include <godot_cpp/classes/label.hpp>
#include <godot_cpp/classes/material.hpp>
#include <godot_cpp/classes/mesh_instance3d.hpp>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node2d.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/physics_body3d.hpp>
#include <godot_cpp/classes/project_settings.hpp>
#include <godot_cpp/classes/ray_cast3d.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/classes/sprite2d.hpp>
#include <godot_cpp/classes/standard_material3d.hpp>
#include <godot_cpp/classes/texture2d.hpp>
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/classes/timer.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector2.hpp>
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

static bool decode_vector2(const JsBradgeTypedValue &value, Vector2 &out_value) {
  return JsBradgeTypedValueCodec::decode_vector2(value, out_value);
}

static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {
  return JsBradgeTypedValueCodec::decode_vector3(value, out_value);
}

static bool decode_color(const JsBradgeTypedValue &value, Color &out_value) {
  return JsBradgeTypedValueCodec::decode_color(value, out_value);
}

static JsBradgeTypedReturnKind typed_return_kind_from_value(const JsBradgeTypedValue &value) {
  switch (value.kind) {
    case JsBradgeTypedValueKind::BOOL:
      return JsBradgeTypedReturnKind::BOOL;
    case JsBradgeTypedValueKind::INT:
      return JsBradgeTypedReturnKind::INT;
    case JsBradgeTypedValueKind::FLOAT:
      return JsBradgeTypedReturnKind::FLOAT;
    case JsBradgeTypedValueKind::STRING:
      return JsBradgeTypedReturnKind::STRING;
    case JsBradgeTypedValueKind::VECTOR2:
      return JsBradgeTypedReturnKind::VECTOR2;
    case JsBradgeTypedValueKind::VECTOR3:
      return JsBradgeTypedReturnKind::VECTOR3;
    case JsBradgeTypedValueKind::COLOR:
      return JsBradgeTypedReturnKind::COLOR;
    case JsBradgeTypedValueKind::OBJECT:
      return JsBradgeTypedReturnKind::OBJECT_HANDLE;
    case JsBradgeTypedValueKind::NIL:
    default:
      return JsBradgeTypedReturnKind::NIL;
  }
}

static JsBradgeTypedCallResult make_variant_slow_path_result(const Variant &value) {
  JsBradgeTypedReturnValue typed_return;
  if (JsBradgeTypedValueCodec::from_variant(value, typed_return.typed)) {
    typed_return.kind = typed_return_kind_from_value(typed_return.typed);
  } else {
    typed_return.kind = JsBradgeTypedReturnKind::VARIANT_SLOW_PATH;
    typed_return.variant_slow_path = value;
  }
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

static Array make_variant_argument_array(const JsBradgeTypedValue *args, int arg_count) {
  Array variant_args;
  for (int index = 0; index < arg_count; index += 1) {
    variant_args.push_back(JsBradgeTypedValueCodec::to_variant(args[index]));
  }
  return variant_args;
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

JsBradgeTypedCallResult jsb_typed_call_Object_get_class(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3010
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
  String ret = target->get_class();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Object_to_string(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3011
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
  String ret = target->to_string();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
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
  Node *typed_ret = Object::cast_to<Node>(ret);
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, typed_ret == nullptr ? 0 : store.bind_object(typed_ret, JSB_CLASS_NODE, false));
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
  String arg0_value;
  if (!decode_string(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_name(StringName(arg0_value));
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

JsBradgeTypedCallResult jsb_typed_call_Node3D_look_at(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3012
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
  Vector3 arg0_target;
  if (!decode_vector3(args[0], arg0_target)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->look_at(arg0_target);
  return JsBradgeTypedCallResult();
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
  Vector3 arg0_value;
  if (!decode_vector3(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_position(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Camera3D(JsBradgeTypedHandleStore &store) {
  Camera3D *object = memnew(Camera3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_CAMERA3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_CAMERA3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Camera3D_current(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4007
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Camera3D *target = Object::cast_to<Camera3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_current();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Camera3D_current(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4007
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Camera3D *target = Object::cast_to<Camera3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_current(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_MeshInstance3D(JsBradgeTypedHandleStore &store) {
  MeshInstance3D *object = memnew(MeshInstance3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_MESHINSTANCE3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_MESHINSTANCE3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_MeshInstance3D_mesh(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4008
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  MeshInstance3D *target = Object::cast_to<MeshInstance3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Variant ret = target->get(StringName("mesh"));
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_set_MeshInstance3D_mesh(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4008
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  MeshInstance3D *target = Object::cast_to<MeshInstance3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set(StringName("mesh"), JsBradgeTypedValueCodec::to_variant(args[0]));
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
  double arg0_value;
  if (!decode_float(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_mass(static_cast<float>(arg0_value));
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
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_freeze_enabled(arg0_value);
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
  Vector3 arg0_value;
  if (!decode_vector3(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_linear_velocity(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_CharacterBody3D(JsBradgeTypedHandleStore &store) {
  CharacterBody3D *object = memnew(CharacterBody3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_CHARACTERBODY3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_CHARACTERBODY3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_CharacterBody3D_move_and_slide(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3013
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CharacterBody3D *target = Object::cast_to<CharacterBody3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->move_and_slide();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_CharacterBody3D_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4009
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CharacterBody3D *target = Object::cast_to<CharacterBody3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 ret = target->get_velocity();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_CharacterBody3D_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4009
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CharacterBody3D *target = Object::cast_to<CharacterBody3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 arg0_value;
  if (!decode_vector3(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_velocity(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_RayCast3D(JsBradgeTypedHandleStore &store) {
  RayCast3D *object = memnew(RayCast3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_RAYCAST3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_RAYCAST3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_RayCast3D_is_colliding(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3014
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_colliding();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_RayCast3D_get_collider(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3015
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  auto *ret = target->get_collider();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  Node3D *typed_ret = Object::cast_to<Node3D>(ret);
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE3D, typed_ret == nullptr ? 0 : store.bind_object(typed_ret, JSB_CLASS_NODE3D, false));
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_RayCast3D_enabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4010
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_enabled();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_RayCast3D_enabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4010
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_enabled(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_RayCast3D_target_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4011
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 ret = target->get_target_position();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR3;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector3(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_RayCast3D_target_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4011
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  RayCast3D *target = Object::cast_to<RayCast3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector3 arg0_value;
  if (!decode_vector3(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_target_position(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Area3D(JsBradgeTypedHandleStore &store) {
  Area3D *object = memnew(Area3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_AREA3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_AREA3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Area3D_monitoring(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4012
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Area3D *target = Object::cast_to<Area3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_monitoring();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Area3D_monitoring(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4012
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Area3D *target = Object::cast_to<Area3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_monitoring(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_CanvasItem_show(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3016
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->show();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_CanvasItem_hide(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3017
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->hide();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_CanvasItem_visible(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4013
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_visible();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_CanvasItem_visible(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4013
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_visible(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_CanvasItem_modulate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4014
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color ret = target->get_modulate();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::COLOR;
  typed_return.typed = JsBradgeTypedValueCodec::encode_color(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_CanvasItem_modulate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4014
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  CanvasItem *target = Object::cast_to<CanvasItem>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color arg0_value;
  if (!decode_color(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_modulate(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Control(JsBradgeTypedHandleStore &store) {
  Control *object = memnew(Control);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_CONTROL, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_CONTROL, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Control_grab_focus(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3018
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Control *target = Object::cast_to<Control>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->grab_focus();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Control_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4015
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Control *target = Object::cast_to<Control>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 ret = target->get_position();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Control_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4015
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Control *target = Object::cast_to<Control>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 arg0_value;
  if (!decode_vector2(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_position(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Control_size(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4016
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Control *target = Object::cast_to<Control>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 ret = target->get_size();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Control_size(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4016
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Control *target = Object::cast_to<Control>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 arg0_value;
  if (!decode_vector2(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_size(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Label(JsBradgeTypedHandleStore &store) {
  Label *object = memnew(Label);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_LABEL, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_LABEL, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Label_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4017
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Label *target = Object::cast_to<Label>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String ret = target->get_text();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Label_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4017
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Label *target = Object::cast_to<Label>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String arg0_value;
  if (!decode_string(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_text(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Button(JsBradgeTypedHandleStore &store) {
  Button *object = memnew(Button);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_BUTTON, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_BUTTON, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Button_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4018
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Button *target = Object::cast_to<Button>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String ret = target->get_text();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Button_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4018
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Button *target = Object::cast_to<Button>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String arg0_value;
  if (!decode_string(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_text(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Button_disabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4019
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Button *target = Object::cast_to<Button>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_disabled();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Button_disabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4019
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Button *target = Object::cast_to<Button>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_disabled(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Node2D(JsBradgeTypedHandleStore &store) {
  Node2D *object = memnew(Node2D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_NODE2D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE2D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Node2D_look_at(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3019
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 point;
  if (!decode_vector2(args[0], point)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->look_at(point);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Node2D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4020
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 ret = target->get_position();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Node2D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4020
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 arg0_value;
  if (!decode_vector2(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_position(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Node2D_rotation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4021
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double ret = target->get_rotation();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_float(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Node2D_rotation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4021
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double arg0_value;
  if (!decode_float(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_rotation(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Node2D_scale(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4022
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 ret = target->get_scale();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::VECTOR2;
  typed_return.typed = JsBradgeTypedValueCodec::encode_vector2(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Node2D_scale(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4022
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Node2D *target = Object::cast_to<Node2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Vector2 arg0_value;
  if (!decode_vector2(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_scale(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Sprite2D(JsBradgeTypedHandleStore &store) {
  Sprite2D *object = memnew(Sprite2D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_SPRITE2D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_SPRITE2D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_Sprite2D_texture(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4023
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Sprite2D *target = Object::cast_to<Sprite2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Variant ret = target->get(StringName("texture"));
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_set_Sprite2D_texture(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4023
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Sprite2D *target = Object::cast_to<Sprite2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set(StringName("texture"), JsBradgeTypedValueCodec::to_variant(args[0]));
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_ColorRect(JsBradgeTypedHandleStore &store) {
  ColorRect *object = memnew(ColorRect);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_COLORRECT, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_COLORRECT, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_ColorRect_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4024
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  ColorRect *target = Object::cast_to<ColorRect>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color ret = target->get_color();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::COLOR;
  typed_return.typed = JsBradgeTypedValueCodec::encode_color(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_ColorRect_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4024
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  ColorRect *target = Object::cast_to<ColorRect>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color arg0_value;
  if (!decode_color(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_color(arg0_value);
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
  String arg0_value;
  if (!decode_string(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_path(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_Texture2D_get_width(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3020
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Texture2D *target = Object::cast_to<Texture2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  int64_t ret = target->get_width();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::INT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_int(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Texture2D_get_height(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3021
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Texture2D *target = Object::cast_to<Texture2D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  int64_t ret = target->get_height();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::INT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_int(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_construct_CompressedTexture2D(JsBradgeTypedHandleStore &store) {
  CompressedTexture2D *object = memnew(CompressedTexture2D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_COMPRESSEDTEXTURE2D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_COMPRESSEDTEXTURE2D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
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
  auto *ret = target->instantiate();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  Node *typed_ret = Object::cast_to<Node>(ret);
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_NODE, typed_ret == nullptr ? 0 : store.bind_object(typed_ret, JSB_CLASS_NODE, false));
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_construct_StandardMaterial3D(JsBradgeTypedHandleStore &store) {
  StandardMaterial3D *object = memnew(StandardMaterial3D);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_STANDARDMATERIAL3D, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_STANDARDMATERIAL3D, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_StandardMaterial3D_albedo_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4025
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  StandardMaterial3D *target = Object::cast_to<StandardMaterial3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color ret = target->get_albedo();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::COLOR;
  typed_return.typed = JsBradgeTypedValueCodec::encode_color(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_StandardMaterial3D_albedo_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4025
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  StandardMaterial3D *target = Object::cast_to<StandardMaterial3D>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Color arg0_value;
  if (!decode_color(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_albedo(arg0_value);
  return JsBradgeTypedCallResult();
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

JsBradgeTypedCallResult jsb_typed_call_Engine_get_frames_per_second(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3022
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Engine *target = Engine::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  double ret = target->get_frames_per_second();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_float(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_ProjectSettings_get_setting(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3023
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  ProjectSettings *target = ProjectSettings::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_setting"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button_down(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3024
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_mouse_button_down"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button_up(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3025
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_mouse_button_up"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3026
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_mouse_button"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_count(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3027
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args;
  Variant ret = target->callv(StringName("get_touch_count"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3028
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_touch_position"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_positions(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3029
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args;
  Variant ret = target->callv(StringName("get_touch_positions"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3030
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args;
  Variant ret = target->callv(StringName("get_mouse_position"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_key_down(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3031
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_key_down"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_key_up(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3032
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_key_up"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_is_key_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3033
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("is_key_pressed"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_is_physical_key_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3034
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("is_physical_key_pressed"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_is_action_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3035
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("is_action_pressed"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Input_get_vector(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3036
  if (arg_count != 4 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Input *target = Input::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Array variant_args = make_variant_argument_array(args, arg_count);
  Variant ret = target->callv(StringName("get_vector"), variant_args);
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_call_Time_get_ticks_msec(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3037
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  (void)object_handle;
  Time *target = Time::get_singleton();
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  int64_t ret = target->get_ticks_msec();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::INT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_int(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_construct_AnimationPlayer(JsBradgeTypedHandleStore &store) {
  AnimationPlayer *object = memnew(AnimationPlayer);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_ANIMATIONPLAYER, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_ANIMATIONPLAYER, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_play(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3038
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AnimationPlayer *target = Object::cast_to<AnimationPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  StringName name;
  if (!decode_string_name(args[0], name)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->play(name);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3039
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AnimationPlayer *target = Object::cast_to<AnimationPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->stop();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_is_playing(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3040
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AnimationPlayer *target = Object::cast_to<AnimationPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_playing();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_get_AnimationPlayer_current_animation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4026
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AnimationPlayer *target = Object::cast_to<AnimationPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String ret = target->get_current_animation();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::STRING;
  typed_return.typed = JsBradgeTypedValueCodec::encode_string(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_AnimationPlayer_current_animation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4026
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AnimationPlayer *target = Object::cast_to<AnimationPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  String arg0_value;
  if (!decode_string(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_current_animation(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_AudioStreamPlayer(JsBradgeTypedHandleStore &store) {
  AudioStreamPlayer *object = memnew(AudioStreamPlayer);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_AUDIOSTREAMPLAYER, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_AUDIOSTREAMPLAYER, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_AudioStreamPlayer_play(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3041
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double fromPosition;
  if (!decode_float(args[0], fromPosition)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->play(fromPosition);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_AudioStreamPlayer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3042
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->stop();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_AudioStreamPlayer_stream(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4027
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  Variant ret = target->get(StringName("stream"));
  return make_variant_slow_path_result(ret);
}

JsBradgeTypedCallResult jsb_typed_set_AudioStreamPlayer_stream(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4027
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set(StringName("stream"), JsBradgeTypedValueCodec::to_variant(args[0]));
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_AudioStreamPlayer_volume_db(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4028
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double ret = target->get_volume_db();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_float(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_AudioStreamPlayer_volume_db(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4028
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  AudioStreamPlayer *target = Object::cast_to<AudioStreamPlayer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double arg0_value;
  if (!decode_float(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_volume_db(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_construct_Timer(JsBradgeTypedHandleStore &store) {
  Timer *object = memnew(Timer);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_TIMER, true);
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::OBJECT_HANDLE;
  typed_return.typed = JsBradgeTypedValueCodec::encode_object(JSB_CLASS_TIMER, handle);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_call_Timer_start(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3043
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double timeSec;
  if (!decode_float(args[0], timeSec)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->start(timeSec);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_call_Timer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI method id: 3044
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->stop();
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Timer_wait_time(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4029
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double ret = target->get_wait_time();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::FLOAT;
  typed_return.typed = JsBradgeTypedValueCodec::encode_float(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Timer_wait_time(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4029
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  double arg0_value;
  if (!decode_float(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_wait_time(arg0_value);
  return JsBradgeTypedCallResult();
}

JsBradgeTypedCallResult jsb_typed_get_Timer_one_shot(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4030
  if (arg_count != 0) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool ret = target->is_one_shot();
  JsBradgeTypedReturnValue typed_return;
  typed_return.kind = JsBradgeTypedReturnKind::BOOL;
  typed_return.typed = JsBradgeTypedValueCodec::encode_bool(ret);
  JsBradgeTypedCallResult result;
  result.value = typed_return;
  return result;
}

JsBradgeTypedCallResult jsb_typed_set_Timer_one_shot(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count) {
  // Typed ABI property id: 4030
  if (arg_count != 1 || args == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  JsBradgeTypedObjectHandle *handle = store.resolve(object_handle, 0);
  if (handle == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_OBJECT_DISPOSED);
  }
  Timer *target = Object::cast_to<Timer>(handle->native_ptr);
  if (target == nullptr) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  bool arg0_value;
  if (!decode_bool(args[0], arg0_value)) {
    return make_typed_error(JsBradgeTypedError::JSB_TYPE_MISMATCH);
  }
  target->set_one_shot(arg0_value);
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
    case JSB_SIGNAL_AREA3D_BODY_ENTERED:
      signal_name = StringName("body_entered");
      signal_argument_count = 1;
      break;
    case JSB_SIGNAL_CONTROL_GUI_INPUT:
      signal_name = StringName("gui_input");
      signal_argument_count = 1;
      break;
    case JSB_SIGNAL_BUTTON_PRESSED:
      signal_name = StringName("pressed");
      signal_argument_count = 0;
      break;
    case JSB_SIGNAL_ANIMATIONPLAYER_ANIMATION_FINISHED:
      signal_name = StringName("animation_finished");
      signal_argument_count = 1;
      break;
    case JSB_SIGNAL_AUDIOSTREAMPLAYER_FINISHED:
      signal_name = StringName("finished");
      signal_argument_count = 0;
      break;
    case JSB_SIGNAL_TIMER_TIMEOUT:
      signal_name = StringName("timeout");
      signal_argument_count = 0;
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
  visitor(JsBradgeGeneratedTypedClassInfo{"Camera3D", JSB_CLASS_CAMERA3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"MeshInstance3D", JSB_CLASS_MESHINSTANCE3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"PhysicsBody3D", JSB_CLASS_PHYSICSBODY3D, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"RigidBody3D", JSB_CLASS_RIGIDBODY3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"CharacterBody3D", JSB_CLASS_CHARACTERBODY3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"RayCast3D", JSB_CLASS_RAYCAST3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Area3D", JSB_CLASS_AREA3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"CanvasItem", JSB_CLASS_CANVASITEM, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Control", JSB_CLASS_CONTROL, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Label", JSB_CLASS_LABEL, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Button", JSB_CLASS_BUTTON, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Node2D", JSB_CLASS_NODE2D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Sprite2D", JSB_CLASS_SPRITE2D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"ColorRect", JSB_CLASS_COLORRECT, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Resource", JSB_CLASS_RESOURCE, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Texture2D", JSB_CLASS_TEXTURE2D, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"CompressedTexture2D", JSB_CLASS_COMPRESSEDTEXTURE2D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"PackedScene", JSB_CLASS_PACKEDSCENE, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Material", JSB_CLASS_MATERIAL, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"StandardMaterial3D", JSB_CLASS_STANDARDMATERIAL3D, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"ResourceLoader", JSB_CLASS_RESOURCELOADER, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Engine", JSB_CLASS_ENGINE, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"ProjectSettings", JSB_CLASS_PROJECTSETTINGS, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Input", JSB_CLASS_INPUT, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Time", JSB_CLASS_TIME, false}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"AnimationPlayer", JSB_CLASS_ANIMATIONPLAYER, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"AudioStreamPlayer", JSB_CLASS_AUDIOSTREAMPLAYER, true}, user_data);
  visitor(JsBradgeGeneratedTypedClassInfo{"Timer", JSB_CLASS_TIMER, true}, user_data);
}

void visit_generated_godot_typed_methods(JsBradgeGeneratedTypedMethodVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedMethodInfo{"getInstanceId", "get_instance_id", JSB_CLASS_OBJECT, 3000, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"hasSignal", "has_signal", JSB_CLASS_OBJECT, 3009, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getClass", "get_class", JSB_CLASS_OBJECT, 3010, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"toString", "to_string", JSB_CLASS_OBJECT, 3011, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getNode", "get_node", JSB_CLASS_NODE, 3002, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"addChild", "add_child", JSB_CLASS_NODE, 3003, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"removeChild", "remove_child", JSB_CLASS_NODE, 3004, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"queueFree", "queue_free", JSB_CLASS_NODE, 3005, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"lookAt", "look_at", JSB_CLASS_NODE3D, 3012, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"applyCentralImpulse", "apply_central_impulse", JSB_CLASS_RIGIDBODY3D, 3001, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"moveAndSlide", "move_and_slide", JSB_CLASS_CHARACTERBODY3D, 3013, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"isColliding", "is_colliding", JSB_CLASS_RAYCAST3D, 3014, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getCollider", "get_collider", JSB_CLASS_RAYCAST3D, 3015, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"show", "show", JSB_CLASS_CANVASITEM, 3016, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"hide", "hide", JSB_CLASS_CANVASITEM, 3017, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"grabFocus", "grab_focus", JSB_CLASS_CONTROL, 3018, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"lookAt", "look_at", JSB_CLASS_NODE2D, 3019, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getWidth", "get_width", JSB_CLASS_TEXTURE2D, 3020, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getHeight", "get_height", JSB_CLASS_TEXTURE2D, 3021, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"instantiate", "instantiate", JSB_CLASS_PACKEDSCENE, 3006, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"load", "load", JSB_CLASS_RESOURCELOADER, 3007, 2}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"exists", "exists", JSB_CLASS_RESOURCELOADER, 3008, 2}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getFramesPerSecond", "get_frames_per_second", JSB_CLASS_ENGINE, 3022, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getSetting", "get_setting", JSB_CLASS_PROJECTSETTINGS, 3023, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getMouseButtonDown", "get_mouse_button_down", JSB_CLASS_INPUT, 3024, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getMouseButtonUp", "get_mouse_button_up", JSB_CLASS_INPUT, 3025, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getMouseButton", "get_mouse_button", JSB_CLASS_INPUT, 3026, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getTouchCount", "get_touch_count", JSB_CLASS_INPUT, 3027, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getTouchPosition", "get_touch_position", JSB_CLASS_INPUT, 3028, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getTouchPositions", "get_touch_positions", JSB_CLASS_INPUT, 3029, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getMousePosition", "get_mouse_position", JSB_CLASS_INPUT, 3030, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getKeyDown", "get_key_down", JSB_CLASS_INPUT, 3031, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getKeyUp", "get_key_up", JSB_CLASS_INPUT, 3032, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"isKeyPressed", "is_key_pressed", JSB_CLASS_INPUT, 3033, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"isPhysicalKeyPressed", "is_physical_key_pressed", JSB_CLASS_INPUT, 3034, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"isActionPressed", "is_action_pressed", JSB_CLASS_INPUT, 3035, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getVector", "get_vector", JSB_CLASS_INPUT, 3036, 4}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"getTicksMsec", "get_ticks_msec", JSB_CLASS_TIME, 3037, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"play", "play", JSB_CLASS_ANIMATIONPLAYER, 3038, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"stop", "stop", JSB_CLASS_ANIMATIONPLAYER, 3039, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"isPlaying", "is_playing", JSB_CLASS_ANIMATIONPLAYER, 3040, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"play", "play", JSB_CLASS_AUDIOSTREAMPLAYER, 3041, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"stop", "stop", JSB_CLASS_AUDIOSTREAMPLAYER, 3042, 0}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"start", "start", JSB_CLASS_TIMER, 3043, 1}, user_data);
  visitor(JsBradgeGeneratedTypedMethodInfo{"stop", "stop", JSB_CLASS_TIMER, 3044, 0}, user_data);
}

void visit_generated_godot_typed_properties(JsBradgeGeneratedTypedPropertyVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedPropertyInfo{"name", "name", JSB_CLASS_NODE, 4005}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"position", "position", JSB_CLASS_NODE3D, 4001}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"current", "current", JSB_CLASS_CAMERA3D, 4007}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"mesh", "mesh", JSB_CLASS_MESHINSTANCE3D, 4008}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"mass", "mass", JSB_CLASS_RIGIDBODY3D, 4002}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"freeze", "freeze", JSB_CLASS_RIGIDBODY3D, 4003}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"linearVelocity", "linear_velocity", JSB_CLASS_RIGIDBODY3D, 4004}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"velocity", "velocity", JSB_CLASS_CHARACTERBODY3D, 4009}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"enabled", "enabled", JSB_CLASS_RAYCAST3D, 4010}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"targetPosition", "target_position", JSB_CLASS_RAYCAST3D, 4011}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"monitoring", "monitoring", JSB_CLASS_AREA3D, 4012}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"visible", "visible", JSB_CLASS_CANVASITEM, 4013}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"modulate", "modulate", JSB_CLASS_CANVASITEM, 4014}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"position", "position", JSB_CLASS_CONTROL, 4015}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"size", "size", JSB_CLASS_CONTROL, 4016}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"text", "text", JSB_CLASS_LABEL, 4017}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"text", "text", JSB_CLASS_BUTTON, 4018}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"disabled", "disabled", JSB_CLASS_BUTTON, 4019}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"position", "position", JSB_CLASS_NODE2D, 4020}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"rotation", "rotation", JSB_CLASS_NODE2D, 4021}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"scale", "scale", JSB_CLASS_NODE2D, 4022}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"texture", "texture", JSB_CLASS_SPRITE2D, 4023}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"color", "color", JSB_CLASS_COLORRECT, 4024}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"resourcePath", "resource_path", JSB_CLASS_RESOURCE, 4006}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"albedoColor", "albedo_color", JSB_CLASS_STANDARDMATERIAL3D, 4025}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"currentAnimation", "current_animation", JSB_CLASS_ANIMATIONPLAYER, 4026}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"stream", "stream", JSB_CLASS_AUDIOSTREAMPLAYER, 4027}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"volumeDb", "volume_db", JSB_CLASS_AUDIOSTREAMPLAYER, 4028}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"waitTime", "wait_time", JSB_CLASS_TIMER, 4029}, user_data);
  visitor(JsBradgeGeneratedTypedPropertyInfo{"oneShot", "one_shot", JSB_CLASS_TIMER, 4030}, user_data);
}

void visit_generated_godot_typed_signals(JsBradgeGeneratedTypedSignalVisitor visitor, void *user_data) {
  if (visitor == nullptr) {
    return;
  }
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectReady", "ready", JSB_CLASS_NODE, 5000, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectTreeExited", "tree_exited", JSB_CLASS_NODE, 5001, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectBodyEntered", "body_entered", JSB_CLASS_RIGIDBODY3D, 5002, 1}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectBodyEntered", "body_entered", JSB_CLASS_AREA3D, 5003, 1}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectGuiInput", "gui_input", JSB_CLASS_CONTROL, 5004, 1}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectPressed", "pressed", JSB_CLASS_BUTTON, 5005, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectAnimationFinished", "animation_finished", JSB_CLASS_ANIMATIONPLAYER, 5006, 1}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectFinished", "finished", JSB_CLASS_AUDIOSTREAMPLAYER, 5007, 0}, user_data);
  visitor(JsBradgeGeneratedTypedSignalInfo{"connectTimeout", "timeout", JSB_CLASS_TIMER, 5008, 0}, user_data);
}

void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry) {
  registry.register_constructor(JSB_CLASS_OBJECT, jsb_typed_construct_Object);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_LABEL, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_MATERIAL, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_STANDARDMATERIAL3D, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_ENGINE, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_PROJECTSETTINGS, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_INPUT, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_TIME, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_TIMER, 3000, jsb_typed_call_Object_get_instance_id);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_NODE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_LABEL, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_MATERIAL, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_STANDARDMATERIAL3D, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_ENGINE, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_PROJECTSETTINGS, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_INPUT, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_TIME, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_TIMER, 3009, jsb_typed_call_Object_has_signal);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_NODE, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_LABEL, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_MATERIAL, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_STANDARDMATERIAL3D, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_ENGINE, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_PROJECTSETTINGS, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_INPUT, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_TIME, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_TIMER, 3010, jsb_typed_call_Object_get_class);
  registry.register_typed_method(JSB_CLASS_OBJECT, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_NODE, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_LABEL, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_RESOURCE, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_MATERIAL, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_STANDARDMATERIAL3D, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_ENGINE, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_PROJECTSETTINGS, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_INPUT, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_TIME, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3011, jsb_typed_call_Object_to_string);
  registry.register_typed_method(JSB_CLASS_TIMER, 3011, jsb_typed_call_Object_to_string);
  registry.register_constructor(JSB_CLASS_NODE, jsb_typed_construct_Node);
  registry.register_typed_method(JSB_CLASS_NODE, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_LABEL, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_TIMER, 3002, jsb_typed_call_Node_get_node);
  registry.register_typed_method(JSB_CLASS_NODE, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_LABEL, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_TIMER, 3003, jsb_typed_call_Node_add_child);
  registry.register_typed_method(JSB_CLASS_NODE, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_LABEL, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_TIMER, 3004, jsb_typed_call_Node_remove_child);
  registry.register_typed_method(JSB_CLASS_NODE, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_LABEL, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_method(JSB_CLASS_TIMER, 3005, jsb_typed_call_Node_queue_free);
  registry.register_typed_property_getter(JSB_CLASS_NODE, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_NODE, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_NODE3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_NODE3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_CAMERA3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_CAMERA3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_MESHINSTANCE3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_MESHINSTANCE3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_PHYSICSBODY3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_PHYSICSBODY3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_CHARACTERBODY3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_CHARACTERBODY3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_RAYCAST3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_RAYCAST3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_AREA3D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_AREA3D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_CANVASITEM, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_CANVASITEM, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_CONTROL, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_CONTROL, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_ANIMATIONPLAYER, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_ANIMATIONPLAYER, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_AUDIOSTREAMPLAYER, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_AUDIOSTREAMPLAYER, 4005, jsb_typed_set_Node_name);
  registry.register_typed_property_getter(JSB_CLASS_TIMER, 4005, jsb_typed_get_Node_name);
  registry.register_typed_property_setter(JSB_CLASS_TIMER, 4005, jsb_typed_set_Node_name);
  registry.register_typed_signal(JSB_CLASS_NODE, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CAMERA3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_MESHINSTANCE3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_PHYSICSBODY3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CHARACTERBODY3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RAYCAST3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_AREA3D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CANVASITEM, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CONTROL, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_LABEL, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_BUTTON, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE2D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_SPRITE2D, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_COLORRECT, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_ANIMATIONPLAYER, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_AUDIOSTREAMPLAYER, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_TIMER, 5000, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CAMERA3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_MESHINSTANCE3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_PHYSICSBODY3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CHARACTERBODY3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_RAYCAST3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_AREA3D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CANVASITEM, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_CONTROL, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_LABEL, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_BUTTON, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_NODE2D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_SPRITE2D, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_COLORRECT, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_ANIMATIONPLAYER, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_AUDIOSTREAMPLAYER, 5001, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_TIMER, 5001, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_NODE3D, jsb_typed_construct_Node3D);
  registry.register_typed_method(JSB_CLASS_NODE3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_CAMERA3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_MESHINSTANCE3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_PHYSICSBODY3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_method(JSB_CLASS_AREA3D, 3012, jsb_typed_call_Node3D_look_at);
  registry.register_typed_property_getter(JSB_CLASS_NODE3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_NODE3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_CAMERA3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_CAMERA3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_MESHINSTANCE3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_MESHINSTANCE3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_PHYSICSBODY3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_PHYSICSBODY3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_CHARACTERBODY3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_CHARACTERBODY3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_RAYCAST3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_RAYCAST3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_typed_property_getter(JSB_CLASS_AREA3D, 4001, jsb_typed_get_Node3D_position);
  registry.register_typed_property_setter(JSB_CLASS_AREA3D, 4001, jsb_typed_set_Node3D_position);
  registry.register_constructor(JSB_CLASS_CAMERA3D, jsb_typed_construct_Camera3D);
  registry.register_typed_property_getter(JSB_CLASS_CAMERA3D, 4007, jsb_typed_get_Camera3D_current);
  registry.register_typed_property_setter(JSB_CLASS_CAMERA3D, 4007, jsb_typed_set_Camera3D_current);
  registry.register_constructor(JSB_CLASS_MESHINSTANCE3D, jsb_typed_construct_MeshInstance3D);
  registry.register_typed_property_getter(JSB_CLASS_MESHINSTANCE3D, 4008, jsb_typed_get_MeshInstance3D_mesh);
  registry.register_typed_property_setter(JSB_CLASS_MESHINSTANCE3D, 4008, jsb_typed_set_MeshInstance3D_mesh);
  registry.register_constructor(JSB_CLASS_RIGIDBODY3D, jsb_typed_construct_RigidBody3D);
  registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3001, jsb_typed_call_RigidBody3D_apply_central_impulse);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4002, jsb_typed_get_RigidBody3D_mass);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4002, jsb_typed_set_RigidBody3D_mass);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4003, jsb_typed_get_RigidBody3D_freeze);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4003, jsb_typed_set_RigidBody3D_freeze);
  registry.register_typed_property_getter(JSB_CLASS_RIGIDBODY3D, 4004, jsb_typed_get_RigidBody3D_linear_velocity);
  registry.register_typed_property_setter(JSB_CLASS_RIGIDBODY3D, 4004, jsb_typed_set_RigidBody3D_linear_velocity);
  registry.register_typed_signal(JSB_CLASS_RIGIDBODY3D, 5002, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_CHARACTERBODY3D, jsb_typed_construct_CharacterBody3D);
  registry.register_typed_method(JSB_CLASS_CHARACTERBODY3D, 3013, jsb_typed_call_CharacterBody3D_move_and_slide);
  registry.register_typed_property_getter(JSB_CLASS_CHARACTERBODY3D, 4009, jsb_typed_get_CharacterBody3D_velocity);
  registry.register_typed_property_setter(JSB_CLASS_CHARACTERBODY3D, 4009, jsb_typed_set_CharacterBody3D_velocity);
  registry.register_constructor(JSB_CLASS_RAYCAST3D, jsb_typed_construct_RayCast3D);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3014, jsb_typed_call_RayCast3D_is_colliding);
  registry.register_typed_method(JSB_CLASS_RAYCAST3D, 3015, jsb_typed_call_RayCast3D_get_collider);
  registry.register_typed_property_getter(JSB_CLASS_RAYCAST3D, 4010, jsb_typed_get_RayCast3D_enabled);
  registry.register_typed_property_setter(JSB_CLASS_RAYCAST3D, 4010, jsb_typed_set_RayCast3D_enabled);
  registry.register_typed_property_getter(JSB_CLASS_RAYCAST3D, 4011, jsb_typed_get_RayCast3D_target_position);
  registry.register_typed_property_setter(JSB_CLASS_RAYCAST3D, 4011, jsb_typed_set_RayCast3D_target_position);
  registry.register_constructor(JSB_CLASS_AREA3D, jsb_typed_construct_Area3D);
  registry.register_typed_property_getter(JSB_CLASS_AREA3D, 4012, jsb_typed_get_Area3D_monitoring);
  registry.register_typed_property_setter(JSB_CLASS_AREA3D, 4012, jsb_typed_set_Area3D_monitoring);
  registry.register_typed_signal(JSB_CLASS_AREA3D, 5003, jsb_typed_signal_connect);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_LABEL, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3016, jsb_typed_call_CanvasItem_show);
  registry.register_typed_method(JSB_CLASS_CANVASITEM, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_LABEL, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3017, jsb_typed_call_CanvasItem_hide);
  registry.register_typed_property_getter(JSB_CLASS_CANVASITEM, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_CANVASITEM, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_CONTROL, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_CONTROL, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4013, jsb_typed_get_CanvasItem_visible);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4013, jsb_typed_set_CanvasItem_visible);
  registry.register_typed_property_getter(JSB_CLASS_CANVASITEM, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_CANVASITEM, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_CONTROL, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_CONTROL, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4014, jsb_typed_get_CanvasItem_modulate);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4014, jsb_typed_set_CanvasItem_modulate);
  registry.register_constructor(JSB_CLASS_CONTROL, jsb_typed_construct_Control);
  registry.register_typed_method(JSB_CLASS_CONTROL, 3018, jsb_typed_call_Control_grab_focus);
  registry.register_typed_method(JSB_CLASS_LABEL, 3018, jsb_typed_call_Control_grab_focus);
  registry.register_typed_method(JSB_CLASS_BUTTON, 3018, jsb_typed_call_Control_grab_focus);
  registry.register_typed_method(JSB_CLASS_COLORRECT, 3018, jsb_typed_call_Control_grab_focus);
  registry.register_typed_property_getter(JSB_CLASS_CONTROL, 4015, jsb_typed_get_Control_position);
  registry.register_typed_property_setter(JSB_CLASS_CONTROL, 4015, jsb_typed_set_Control_position);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4015, jsb_typed_get_Control_position);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4015, jsb_typed_set_Control_position);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4015, jsb_typed_get_Control_position);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4015, jsb_typed_set_Control_position);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4015, jsb_typed_get_Control_position);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4015, jsb_typed_set_Control_position);
  registry.register_typed_property_getter(JSB_CLASS_CONTROL, 4016, jsb_typed_get_Control_size);
  registry.register_typed_property_setter(JSB_CLASS_CONTROL, 4016, jsb_typed_set_Control_size);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4016, jsb_typed_get_Control_size);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4016, jsb_typed_set_Control_size);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4016, jsb_typed_get_Control_size);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4016, jsb_typed_set_Control_size);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4016, jsb_typed_get_Control_size);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4016, jsb_typed_set_Control_size);
  registry.register_typed_signal(JSB_CLASS_CONTROL, 5004, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_LABEL, 5004, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_BUTTON, 5004, jsb_typed_signal_connect);
  registry.register_typed_signal(JSB_CLASS_COLORRECT, 5004, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_LABEL, jsb_typed_construct_Label);
  registry.register_typed_property_getter(JSB_CLASS_LABEL, 4017, jsb_typed_get_Label_text);
  registry.register_typed_property_setter(JSB_CLASS_LABEL, 4017, jsb_typed_set_Label_text);
  registry.register_constructor(JSB_CLASS_BUTTON, jsb_typed_construct_Button);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4018, jsb_typed_get_Button_text);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4018, jsb_typed_set_Button_text);
  registry.register_typed_property_getter(JSB_CLASS_BUTTON, 4019, jsb_typed_get_Button_disabled);
  registry.register_typed_property_setter(JSB_CLASS_BUTTON, 4019, jsb_typed_set_Button_disabled);
  registry.register_typed_signal(JSB_CLASS_BUTTON, 5005, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_NODE2D, jsb_typed_construct_Node2D);
  registry.register_typed_method(JSB_CLASS_NODE2D, 3019, jsb_typed_call_Node2D_look_at);
  registry.register_typed_method(JSB_CLASS_SPRITE2D, 3019, jsb_typed_call_Node2D_look_at);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4020, jsb_typed_get_Node2D_position);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4020, jsb_typed_set_Node2D_position);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4020, jsb_typed_get_Node2D_position);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4020, jsb_typed_set_Node2D_position);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4021, jsb_typed_get_Node2D_rotation);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4021, jsb_typed_set_Node2D_rotation);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4021, jsb_typed_get_Node2D_rotation);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4021, jsb_typed_set_Node2D_rotation);
  registry.register_typed_property_getter(JSB_CLASS_NODE2D, 4022, jsb_typed_get_Node2D_scale);
  registry.register_typed_property_setter(JSB_CLASS_NODE2D, 4022, jsb_typed_set_Node2D_scale);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4022, jsb_typed_get_Node2D_scale);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4022, jsb_typed_set_Node2D_scale);
  registry.register_constructor(JSB_CLASS_SPRITE2D, jsb_typed_construct_Sprite2D);
  registry.register_typed_property_getter(JSB_CLASS_SPRITE2D, 4023, jsb_typed_get_Sprite2D_texture);
  registry.register_typed_property_setter(JSB_CLASS_SPRITE2D, 4023, jsb_typed_set_Sprite2D_texture);
  registry.register_constructor(JSB_CLASS_COLORRECT, jsb_typed_construct_ColorRect);
  registry.register_typed_property_getter(JSB_CLASS_COLORRECT, 4024, jsb_typed_get_ColorRect_color);
  registry.register_typed_property_setter(JSB_CLASS_COLORRECT, 4024, jsb_typed_set_ColorRect_color);
  registry.register_constructor(JSB_CLASS_RESOURCE, jsb_typed_construct_Resource);
  registry.register_typed_property_getter(JSB_CLASS_RESOURCE, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_RESOURCE, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_TEXTURE2D, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_TEXTURE2D, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_COMPRESSEDTEXTURE2D, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_COMPRESSEDTEXTURE2D, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_PACKEDSCENE, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_PACKEDSCENE, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_MATERIAL, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_MATERIAL, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_property_getter(JSB_CLASS_STANDARDMATERIAL3D, 4006, jsb_typed_get_Resource_resource_path);
  registry.register_typed_property_setter(JSB_CLASS_STANDARDMATERIAL3D, 4006, jsb_typed_set_Resource_resource_path);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3020, jsb_typed_call_Texture2D_get_width);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3020, jsb_typed_call_Texture2D_get_width);
  registry.register_typed_method(JSB_CLASS_TEXTURE2D, 3021, jsb_typed_call_Texture2D_get_height);
  registry.register_typed_method(JSB_CLASS_COMPRESSEDTEXTURE2D, 3021, jsb_typed_call_Texture2D_get_height);
  registry.register_constructor(JSB_CLASS_COMPRESSEDTEXTURE2D, jsb_typed_construct_CompressedTexture2D);
  registry.register_constructor(JSB_CLASS_PACKEDSCENE, jsb_typed_construct_PackedScene);
  registry.register_typed_method(JSB_CLASS_PACKEDSCENE, 3006, jsb_typed_call_PackedScene_instantiate);
  registry.register_constructor(JSB_CLASS_STANDARDMATERIAL3D, jsb_typed_construct_StandardMaterial3D);
  registry.register_typed_property_getter(JSB_CLASS_STANDARDMATERIAL3D, 4025, jsb_typed_get_StandardMaterial3D_albedo_color);
  registry.register_typed_property_setter(JSB_CLASS_STANDARDMATERIAL3D, 4025, jsb_typed_set_StandardMaterial3D_albedo_color);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3007, jsb_typed_call_ResourceLoader_load);
  registry.register_typed_method(JSB_CLASS_RESOURCELOADER, 3008, jsb_typed_call_ResourceLoader_exists);
  registry.register_typed_method(JSB_CLASS_ENGINE, 3022, jsb_typed_call_Engine_get_frames_per_second);
  registry.register_typed_method(JSB_CLASS_PROJECTSETTINGS, 3023, jsb_typed_call_ProjectSettings_get_setting);
  registry.register_typed_method(JSB_CLASS_INPUT, 3024, jsb_typed_call_Input_get_mouse_button_down);
  registry.register_typed_method(JSB_CLASS_INPUT, 3025, jsb_typed_call_Input_get_mouse_button_up);
  registry.register_typed_method(JSB_CLASS_INPUT, 3026, jsb_typed_call_Input_get_mouse_button);
  registry.register_typed_method(JSB_CLASS_INPUT, 3027, jsb_typed_call_Input_get_touch_count);
  registry.register_typed_method(JSB_CLASS_INPUT, 3028, jsb_typed_call_Input_get_touch_position);
  registry.register_typed_method(JSB_CLASS_INPUT, 3029, jsb_typed_call_Input_get_touch_positions);
  registry.register_typed_method(JSB_CLASS_INPUT, 3030, jsb_typed_call_Input_get_mouse_position);
  registry.register_typed_method(JSB_CLASS_INPUT, 3031, jsb_typed_call_Input_get_key_down);
  registry.register_typed_method(JSB_CLASS_INPUT, 3032, jsb_typed_call_Input_get_key_up);
  registry.register_typed_method(JSB_CLASS_INPUT, 3033, jsb_typed_call_Input_is_key_pressed);
  registry.register_typed_method(JSB_CLASS_INPUT, 3034, jsb_typed_call_Input_is_physical_key_pressed);
  registry.register_typed_method(JSB_CLASS_INPUT, 3035, jsb_typed_call_Input_is_action_pressed);
  registry.register_typed_method(JSB_CLASS_INPUT, 3036, jsb_typed_call_Input_get_vector);
  registry.register_typed_method(JSB_CLASS_TIME, 3037, jsb_typed_call_Time_get_ticks_msec);
  registry.register_constructor(JSB_CLASS_ANIMATIONPLAYER, jsb_typed_construct_AnimationPlayer);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3038, jsb_typed_call_AnimationPlayer_play);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3039, jsb_typed_call_AnimationPlayer_stop);
  registry.register_typed_method(JSB_CLASS_ANIMATIONPLAYER, 3040, jsb_typed_call_AnimationPlayer_is_playing);
  registry.register_typed_property_getter(JSB_CLASS_ANIMATIONPLAYER, 4026, jsb_typed_get_AnimationPlayer_current_animation);
  registry.register_typed_property_setter(JSB_CLASS_ANIMATIONPLAYER, 4026, jsb_typed_set_AnimationPlayer_current_animation);
  registry.register_typed_signal(JSB_CLASS_ANIMATIONPLAYER, 5006, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_AUDIOSTREAMPLAYER, jsb_typed_construct_AudioStreamPlayer);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3041, jsb_typed_call_AudioStreamPlayer_play);
  registry.register_typed_method(JSB_CLASS_AUDIOSTREAMPLAYER, 3042, jsb_typed_call_AudioStreamPlayer_stop);
  registry.register_typed_property_getter(JSB_CLASS_AUDIOSTREAMPLAYER, 4027, jsb_typed_get_AudioStreamPlayer_stream);
  registry.register_typed_property_setter(JSB_CLASS_AUDIOSTREAMPLAYER, 4027, jsb_typed_set_AudioStreamPlayer_stream);
  registry.register_typed_property_getter(JSB_CLASS_AUDIOSTREAMPLAYER, 4028, jsb_typed_get_AudioStreamPlayer_volume_db);
  registry.register_typed_property_setter(JSB_CLASS_AUDIOSTREAMPLAYER, 4028, jsb_typed_set_AudioStreamPlayer_volume_db);
  registry.register_typed_signal(JSB_CLASS_AUDIOSTREAMPLAYER, 5007, jsb_typed_signal_connect);
  registry.register_constructor(JSB_CLASS_TIMER, jsb_typed_construct_Timer);
  registry.register_typed_method(JSB_CLASS_TIMER, 3043, jsb_typed_call_Timer_start);
  registry.register_typed_method(JSB_CLASS_TIMER, 3044, jsb_typed_call_Timer_stop);
  registry.register_typed_property_getter(JSB_CLASS_TIMER, 4029, jsb_typed_get_Timer_wait_time);
  registry.register_typed_property_setter(JSB_CLASS_TIMER, 4029, jsb_typed_set_Timer_wait_time);
  registry.register_typed_property_getter(JSB_CLASS_TIMER, 4030, jsb_typed_get_Timer_one_shot);
  registry.register_typed_property_setter(JSB_CLASS_TIMER, 4030, jsb_typed_set_Timer_one_shot);
  registry.register_typed_signal(JSB_CLASS_TIMER, 5008, jsb_typed_signal_connect);
}

} // namespace godot
