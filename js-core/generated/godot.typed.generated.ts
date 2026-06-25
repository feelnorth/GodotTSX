import { TypedGodotObject, type NativeTypedBindingBridge, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector3 } from "../godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS, GODOT_TYPED_PROPERTY_IDS, GODOT_TYPED_SIGNAL_IDS } from "./godot.typed.ids.js";

void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;
void GODOT_TYPED_PROPERTY_IDS;
void GODOT_TYPED_SIGNAL_IDS;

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
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectReady(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Node.ready"], callbackId);
  }
  connectTreeExited(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Node.tree_exited"], callbackId);
  }
  getNode(path: string): Node {
    return this.wrapTypedObject(Node, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
  }
}

export class Node3D extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node3D;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node3D) {
    super(bridge, objectHandle, classId);
  }
  getPosition(): Vector3 {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) as Vector3;
  }
  setPosition(value: Vector3): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
  }
}

export class RigidBody3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D;
  constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
    super(bridge, objectHandle, classId);
  }
  applyCentralImpulse(impulse: Vector3): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
  }
}
