#include "jsbradge_typed_class_id.h"

#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/resource_loader.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/templates/hash_map.hpp>

namespace godot {

namespace {

void record_generated_typed_class_id(const JsBradgeGeneratedTypedClassInfo &info, void *user_data) {
  HashMap<String, uint32_t> *class_ids = static_cast<HashMap<String, uint32_t> *>(user_data);
  if (class_ids == nullptr || info.name == nullptr || info.name[0] == '\0' || info.class_id == 0) {
    return;
  }
  class_ids->insert(String(info.name), info.class_id);
}

HashMap<String, uint32_t> &generated_typed_class_ids() {
  static HashMap<String, uint32_t> class_ids;
  static bool initialized = false;
  if (!initialized) {
    visit_generated_godot_typed_classes(record_generated_typed_class_id, &class_ids);
    initialized = true;
  }
  return class_ids;
}

} // namespace

uint32_t jsbradge_generated_typed_class_id_for_name(const String &class_name) {
  if (class_name.is_empty()) {
    return JSB_CLASS_OBJECT;
  }
  uint32_t *class_id = generated_typed_class_ids().getptr(class_name);
  return class_id == nullptr ? uint32_t(0) : *class_id;
}

uint32_t jsbradge_typed_class_id_for_object(Object *object) {
  if (object == nullptr) {
    return JSB_CLASS_OBJECT;
  }

  const uint32_t generated_class_id = jsbradge_generated_typed_class_id_for_name(object->get_class());
  if (generated_class_id != 0) {
    return generated_class_id;
  }

  if (Object::cast_to<ResourceLoader>(object) != nullptr) {
    return JSB_CLASS_RESOURCELOADER;
  }
  if (Object::cast_to<PackedScene>(object) != nullptr) {
    return JSB_CLASS_PACKEDSCENE;
  }
  if (Object::cast_to<Resource>(object) != nullptr) {
    return JSB_CLASS_RESOURCE;
  }
  if (Object::cast_to<RigidBody3D>(object) != nullptr) {
    return JSB_CLASS_RIGIDBODY3D;
  }
  if (Object::cast_to<Node3D>(object) != nullptr) {
    return JSB_CLASS_NODE3D;
  }
  if (Object::cast_to<Node>(object) != nullptr) {
    return JSB_CLASS_NODE;
  }
  return JSB_CLASS_OBJECT;
}

} // namespace godot
