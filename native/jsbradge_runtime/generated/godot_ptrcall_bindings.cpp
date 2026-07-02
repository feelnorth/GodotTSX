#include "godot_ptrcall_bindings.h"

namespace godot {

void register_generated_godot_ptrcall_bindings(JsBradgeTypedBindingRegistry &registry) {
  // generated direct_call / ptrcall candidate registrations
  registry.mark_ptrcall_candidate("RigidBody3D.apply_central_impulse");
  registry.mark_ptrcall_candidate("Node3D.look_at");
  registry.mark_ptrcall_candidate("Node3D.position");
  registry.mark_ptrcall_candidate("Node.get_node");
  registry.mark_ptrcall_candidate("Object.get_instance_id");
}

} // namespace godot
