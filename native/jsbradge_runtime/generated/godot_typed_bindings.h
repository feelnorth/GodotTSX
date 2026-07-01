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

JsBradgeTypedCallResult jsb_typed_call_Object_get_class(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Object_to_string(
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

JsBradgeTypedCallResult jsb_typed_call_Node3D_look_at(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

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

JsBradgeTypedCallResult jsb_typed_construct_Camera3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Camera3D_current(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Camera3D_current(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_MeshInstance3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_MeshInstance3D_mesh(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_MeshInstance3D_mesh(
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

JsBradgeTypedCallResult jsb_typed_construct_CharacterBody3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_CharacterBody3D_move_and_slide(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_CharacterBody3D_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_CharacterBody3D_velocity(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_RayCast3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_RayCast3D_is_colliding(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_RayCast3D_get_collider(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_RayCast3D_enabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_RayCast3D_enabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_RayCast3D_target_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_RayCast3D_target_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Area3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Area3D_monitoring(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Area3D_monitoring(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_CanvasItem_show(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_CanvasItem_hide(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_CanvasItem_visible(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_CanvasItem_visible(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_CanvasItem_modulate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_CanvasItem_modulate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Control(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_Control_grab_focus(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Control_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Control_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Control_size(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Control_size(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Label(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Label_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Label_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Button(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Button_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Button_text(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Button_disabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Button_disabled(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Node2D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_Node2D_look_at(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Node2D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Node2D_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Node2D_rotation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Node2D_rotation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Node2D_scale(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Node2D_scale(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Sprite2D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_Sprite2D_texture(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Sprite2D_texture(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_ColorRect(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_ColorRect_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_ColorRect_color(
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

JsBradgeTypedCallResult jsb_typed_call_Texture2D_get_width(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Texture2D_get_height(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_CompressedTexture2D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_construct_PackedScene(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_PackedScene_instantiate(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_StandardMaterial3D(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_get_StandardMaterial3D_albedo_color(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_StandardMaterial3D_albedo_color(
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

JsBradgeTypedCallResult jsb_typed_call_Engine_get_frames_per_second(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_ProjectSettings_get_setting(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button_down(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button_up(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_button(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_count(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_touch_positions(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_mouse_position(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_key_down(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_key_up(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_is_key_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_is_physical_key_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_is_action_pressed(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Input_get_vector(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Time_get_ticks_msec(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_AnimationPlayer(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_play(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_AnimationPlayer_is_playing(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_AnimationPlayer_current_animation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_AnimationPlayer_current_animation(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_AudioStreamPlayer(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_AudioStreamPlayer_play(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_AudioStreamPlayer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_AudioStreamPlayer_stream(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_AudioStreamPlayer_stream(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_AudioStreamPlayer_volume_db(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_AudioStreamPlayer_volume_db(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_construct_Timer(JsBradgeTypedHandleStore &store);

JsBradgeTypedCallResult jsb_typed_call_Timer_start(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_call_Timer_stop(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Timer_wait_time(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Timer_wait_time(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_get_Timer_one_shot(
    JsBradgeTypedHandleStore &store,
    uint64_t object_handle,
    const JsBradgeTypedValue *args,
    int arg_count);

JsBradgeTypedCallResult jsb_typed_set_Timer_one_shot(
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
