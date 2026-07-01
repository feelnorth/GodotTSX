#pragma once

#include "godot_typed_binding_ids.h"
#include "../core/jsbradge_typed_binding_registry.h"

namespace godot {

struct JsBradgeGeneratedTypedClassInfo {
  const char *name = nullptr;
  uint32_t class_id = 0;
  bool constructible = false;
};

struct JsBradgeGeneratedTypedMethodInfo {
  const char *js_name = nullptr;
  const char *godot_name = nullptr;
  uint32_t declaring_class_id = 0;
  uint32_t method_id = 0;
  int argument_count = 0;
};

struct JsBradgeGeneratedTypedPropertyInfo {
  const char *js_name = nullptr;
  const char *godot_name = nullptr;
  uint32_t declaring_class_id = 0;
  uint32_t property_id = 0;
};

struct JsBradgeGeneratedTypedSignalInfo {
  const char *js_name = nullptr;
  const char *godot_name = nullptr;
  uint32_t declaring_class_id = 0;
  uint32_t signal_id = 0;
  int argument_count = 0;
};

typedef void (*JsBradgeGeneratedTypedClassVisitor)(const JsBradgeGeneratedTypedClassInfo &info, void *user_data);
typedef void (*JsBradgeGeneratedTypedMethodVisitor)(const JsBradgeGeneratedTypedMethodInfo &info, void *user_data);
typedef void (*JsBradgeGeneratedTypedPropertyVisitor)(const JsBradgeGeneratedTypedPropertyInfo &info, void *user_data);
typedef void (*JsBradgeGeneratedTypedSignalVisitor)(const JsBradgeGeneratedTypedSignalInfo &info, void *user_data);

void register_generated_godot_typed_bindings(JsBradgeTypedBindingRegistry &registry);
void visit_generated_godot_typed_classes(JsBradgeGeneratedTypedClassVisitor visitor, void *user_data);
void visit_generated_godot_typed_methods(JsBradgeGeneratedTypedMethodVisitor visitor, void *user_data);
void visit_generated_godot_typed_properties(JsBradgeGeneratedTypedPropertyVisitor visitor, void *user_data);
void visit_generated_godot_typed_signals(JsBradgeGeneratedTypedSignalVisitor visitor, void *user_data);

JsBradgeTypedCallResult jsb_typed_construct_Object(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_Object_get_instance_id(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Object_has_signal(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Node(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_Node_get_node(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Node_add_child(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Node_remove_child(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Node_queue_free(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Node_name(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Node_name(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Node3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Node3D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Node3D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_RigidBody3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_RigidBody3D_apply_central_impulse(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_mass(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_mass(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_freeze(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_freeze(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_RigidBody3D_linear_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_RigidBody3D_linear_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Resource(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Resource_resource_path(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Resource_resource_path(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_PackedScene(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_PackedScene_instantiate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_ResourceLoader_load(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_ResourceLoader_exists(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_signal_connect(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    uint32_t signal_id,
    const JsBradgeTypedValue *args,
    int arg_count);

} // namespace godot
