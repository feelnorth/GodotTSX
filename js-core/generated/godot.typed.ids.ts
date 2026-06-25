export const GODOT_TYPED_CLASS_IDS = {
  Object: 1000,
  Node: 1001,
  Node3D: 1002,
  RigidBody3D: 1003,
} as const;

export const GODOT_TYPED_METHOD_IDS = {
  "Object.get_instance_id": 3000,
  "RigidBody3D.apply_central_impulse": 3001,
  "Node.get_node": 3002
} as const;

export const GODOT_TYPED_PROPERTY_IDS = {
  "Node3D.position": 4001
} as const;

export const GODOT_TYPED_SIGNAL_IDS = {
  "Node.ready": 5000,
  "Node.tree_exited": 5001
} as const;
