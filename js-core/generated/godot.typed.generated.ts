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
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Object");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(bridge, classId, nativeObject);
  }
  getInstanceId(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getInstanceId === "function") {
      return nativeObject.getInstanceId() as number;
    }
    return this.callDirectTypedMethod("getInstanceId", GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []) as number;
  }
  hasSignal(signal: string): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.hasSignal === "function") {
      return nativeObject.hasSignal(signal) as boolean;
    }
    return this.callDirectTypedMethod("hasSignal", GODOT_TYPED_METHOD_IDS["Object.has_signal"], [signal]) as boolean;
  }
}

export class Node extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Node");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get name(): string {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "name" in nativeObject) {
      return nativeObject.name as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]) as string;
  }
  set name(value: string) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "name" in nativeObject) {
      nativeObject.name = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"], value);
  }
  getName(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getName === "function") {
      return nativeObject.getName() as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]) as string;
  }
  setName(value: string): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setName === "function") {
      nativeObject.setName(value);
      return;
    }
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
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getNode === "function") {
      return this.wrapTypedObject(Node, nativeObject.getNode(path));
    }
    return this.wrapTypedObject(Node, this.callDirectTypedMethod("getNode", GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
  }
  addChild(node: Node): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.addChild === "function") {
      nativeObject.addChild(node.toNativeTypedObject());
      return;
    }
    this.callDirectTypedMethod("addChild", GODOT_TYPED_METHOD_IDS["Node.add_child"], [node]);
  }
  removeChild(node: Node): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.removeChild === "function") {
      nativeObject.removeChild(node.toNativeTypedObject());
      return;
    }
    this.callDirectTypedMethod("removeChild", GODOT_TYPED_METHOD_IDS["Node.remove_child"], [node]);
  }
  queueFree(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.queueFree === "function") {
      nativeObject.queueFree();
      return;
    }
    this.callDirectTypedMethod("queueFree", GODOT_TYPED_METHOD_IDS["Node.queue_free"], []);
  }
}

export class Node3D extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get position(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      return nativeObject.position as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) as Vector3;
  }
  set position(value: Vector3) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      nativeObject.position = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
  }
  getPosition(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getPosition === "function") {
      return nativeObject.getPosition() as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) as Vector3;
  }
  setPosition(value: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setPosition === "function") {
      nativeObject.setPosition(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
  }
}

export class RigidBody3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "RigidBody3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get mass(): number {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "mass" in nativeObject) {
      return nativeObject.mass as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]) as number;
  }
  set mass(value: number) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "mass" in nativeObject) {
      nativeObject.mass = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
  }
  getMass(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getMass === "function") {
      return nativeObject.getMass() as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]) as number;
  }
  setMass(value: number): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setMass === "function") {
      nativeObject.setMass(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
  }
  get freeze(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "freeze" in nativeObject) {
      return nativeObject.freeze as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]) as boolean;
  }
  set freeze(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "freeze" in nativeObject) {
      nativeObject.freeze = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
  }
  getFreeze(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getFreeze === "function") {
      return nativeObject.getFreeze() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]) as boolean;
  }
  setFreeze(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setFreeze === "function") {
      nativeObject.setFreeze(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
  }
  get linearVelocity(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "linearVelocity" in nativeObject) {
      return nativeObject.linearVelocity as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]) as Vector3;
  }
  set linearVelocity(value: Vector3) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "linearVelocity" in nativeObject) {
      nativeObject.linearVelocity = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
  }
  getLinearVelocity(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getLinearVelocity === "function") {
      return nativeObject.getLinearVelocity() as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]) as Vector3;
  }
  setLinearVelocity(value: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setLinearVelocity === "function") {
      nativeObject.setLinearVelocity(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectBodyEntered(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["RigidBody3D.body_entered"], callbackId);
  }
  applyCentralImpulse(impulse: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.applyCentralImpulse === "function") {
      nativeObject.applyCentralImpulse(impulse);
      return;
    }
    this.callDirectTypedMethod("applyCentralImpulse", GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
  }
}

export class Resource extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Resource;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Resource) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Resource");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get resourcePath(): string {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "resourcePath" in nativeObject) {
      return nativeObject.resourcePath as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]) as string;
  }
  set resourcePath(value: string) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "resourcePath" in nativeObject) {
      nativeObject.resourcePath = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
  }
  getResourcePath(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getResourcePath === "function") {
      return nativeObject.getResourcePath() as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]) as string;
  }
  setResourcePath(value: string): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setResourcePath === "function") {
      nativeObject.setResourcePath(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
  }
}

export class PackedScene extends Resource {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.PackedScene;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.PackedScene) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "PackedScene");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  instantiate(): Node {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.instantiate === "function") {
      return this.wrapTypedObject(Node, nativeObject.instantiate());
    }
    return this.wrapTypedObject(Node, this.callDirectTypedMethod("instantiate", GODOT_TYPED_METHOD_IDS["PackedScene.instantiate"], []));
  }
}

export class ResourceLoader extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.ResourceLoader;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.ResourceLoader) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "ResourceLoader");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  static load(path: string, typeHint: string = ""): Resource {
    return new Resource(getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ResourceLoader, GODOT_TYPED_METHOD_IDS["ResourceLoader.load"], [path, typeHint]) as TypedObjectHandle | NativeTypedGodotObject);
  }
  static exists(path: string, typeHint: string = ""): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ResourceLoader, GODOT_TYPED_METHOD_IDS["ResourceLoader.exists"], [path, typeHint]) as boolean;
  }
}
