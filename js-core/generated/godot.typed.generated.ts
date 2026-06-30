import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector3 } from "../godot-typed-api.js";
import { getGodotRuntimeBridge } from "../godot-runtime-context.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS, GODOT_TYPED_PROPERTY_IDS, GODOT_TYPED_SIGNAL_IDS } from "./godot.typed.ids.js";

void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;
void GODOT_TYPED_PROPERTY_IDS;
void GODOT_TYPED_SIGNAL_IDS;

export class Object extends TypedGodotObject {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Object;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Object) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "Object");
    super(bridge, classId, nativeObject);
  }
  getInstanceId(): number {
    return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []) as number;
  }
}

export class Node extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node");
    super(nativeObject, classId);
  }
  getName(): string {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]) as string;
  }
  setName(value: string): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"], value);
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
  addChild(node: Node): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.add_child"], [node]);
  }
  removeChild(node: Node): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.remove_child"], [node]);
  }
  queueFree(): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.queue_free"], []);
  }
}

export class Node3D extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node3D) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
    super(nativeObject, classId);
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
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "RigidBody3D");
    super(nativeObject, classId);
  }
  getMass(): number {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]) as number;
  }
  setMass(value: number): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
  }
  getFreeze(): boolean {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]) as boolean;
  }
  setFreeze(value: boolean): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
  }
  getLinearVelocity(): Vector3 {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]) as Vector3;
  }
  setLinearVelocity(value: Vector3): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectBodyEntered(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["RigidBody3D.body_entered"], callbackId);
  }
  applyCentralImpulse(impulse: Vector3): void {
    this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
  }
}

export class Resource extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Resource;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Resource) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "Resource");
    super(nativeObject, classId);
  }
  getResourcePath(): string {
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]) as string;
  }
  setResourcePath(value: string): void {
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
  }
}

export class PackedScene extends Resource {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.PackedScene;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.PackedScene) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "PackedScene");
    super(nativeObject, classId);
  }
  instantiate(): Node {
    return this.wrapTypedObject(Node, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["PackedScene.instantiate"], []));
  }
}

export class ResourceLoader extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.ResourceLoader;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.ResourceLoader) {
    const bridge = getGodotRuntimeBridge();
    const nativeObject = objectHandle ?? bridge.constructObject(classId, "ResourceLoader");
    super(nativeObject, classId);
  }
  load(path: string, typeHint: string): Resource {
    return this.wrapTypedObject(Resource, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["ResourceLoader.load"], [path, typeHint]));
  }
  exists(path: string, typeHint: string): boolean {
    return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["ResourceLoader.exists"], [path, typeHint]) as boolean;
  }
}
