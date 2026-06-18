import { GODOT_TYPED_CLASS_IDS } from "./godot.typed.ids";

export type GodotVariant = unknown;
export type Vector3 = { x: number; y: number; z: number };

void GODOT_TYPED_CLASS_IDS;

export class Object {
  static readonly typedClassId = GODOT_TYPED_CLASS_IDS.Object;
  getInstanceId(): number {
    throw new Error("Typed Godot binding 'Object.get_instance_id' is provided by the runtime.");
  }
}

export class Node extends Object {
  static readonly typedClassId = GODOT_TYPED_CLASS_IDS.Node;
  declare name: string;
  getNode(path: string): Node {
    throw new Error("Typed Godot binding 'Node.get_node' is provided by the runtime.");
  }
}

export class Node3D extends Node {
  static readonly typedClassId = GODOT_TYPED_CLASS_IDS.Node3D;
  declare position: Vector3;
}

export class RigidBody3D {
  static readonly typedClassId = GODOT_TYPED_CLASS_IDS.RigidBody3D;
  applyCentralImpulse(impulse: Vector3): void {
    throw new Error("Typed Godot binding 'RigidBody3D.apply_central_impulse' is provided by the runtime.");
  }
}
