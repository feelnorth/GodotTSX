import { TypedGodotObject, type NativeTypedBindingBridge, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector3 } from "../godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS } from "./godot.typed.ids.js";

void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;

export class Object extends TypedGodotObject {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Object;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Object) {
    super(bridge, classId, objectHandle);
  }
  getInstanceId(): number {
    return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []) as number;
  }
}

export class Node extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node) {
    super(bridge, objectHandle, classId);
  }
  declare name: string;
  getNode(path: string): Node {
    return this.wrapTypedObject(Node, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
  }
}

export class Node3D extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node3D;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node3D) {
    super(bridge, objectHandle, classId);
  }
  declare position: Vector3;
}

export class RigidBody3D extends TypedGodotObject {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
    super(bridge, classId, objectHandle);
  }
  applyCentralImpulse(impulse: Vector3): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
  }
}
