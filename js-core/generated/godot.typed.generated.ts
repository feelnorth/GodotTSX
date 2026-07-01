import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector2, Vector3, Color } from "../godot-typed-api.js";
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
  getClass(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getClass === "function") {
      return nativeObject.getClass() as string;
    }
    return this.callDirectTypedMethod("getClass", GODOT_TYPED_METHOD_IDS["Object.get_class"], []) as string;
  }
  toString(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.toString === "function") {
      return nativeObject.toString() as string;
    }
    return this.callDirectTypedMethod("toString", GODOT_TYPED_METHOD_IDS["Object.to_string"], []) as string;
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
  lookAt(target: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.lookAt === "function") {
      nativeObject.lookAt(target);
      return;
    }
    this.callDirectTypedMethod("lookAt", GODOT_TYPED_METHOD_IDS["Node3D.look_at"], [target]);
  }
}

export class Camera3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Camera3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Camera3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Camera3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get current(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "current" in nativeObject) {
      return nativeObject.current as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"]) as boolean;
  }
  set current(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "current" in nativeObject) {
      nativeObject.current = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"], value);
  }
  getCurrent(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getCurrent === "function") {
      return nativeObject.getCurrent() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"]) as boolean;
  }
  setCurrent(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setCurrent === "function") {
      nativeObject.setCurrent(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"], value);
  }
}

export class MeshInstance3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.MeshInstance3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.MeshInstance3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "MeshInstance3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get mesh(): Resource {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "mesh" in nativeObject) {
      return nativeObject.mesh as Resource;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"]) as Resource;
  }
  set mesh(value: Resource) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "mesh" in nativeObject) {
      nativeObject.mesh = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"], value);
  }
  getMesh(): Resource {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getMesh === "function") {
      return nativeObject.getMesh() as Resource;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"]) as Resource;
  }
  setMesh(value: Resource): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setMesh === "function") {
      nativeObject.setMesh(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"], value);
  }
}

export class PhysicsBody3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.PhysicsBody3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.PhysicsBody3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "PhysicsBody3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  // No exposed typed members.
}

export class RigidBody3D extends PhysicsBody3D {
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

export class CharacterBody3D extends PhysicsBody3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.CharacterBody3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.CharacterBody3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "CharacterBody3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get velocity(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "velocity" in nativeObject) {
      return nativeObject.velocity as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"]) as Vector3;
  }
  set velocity(value: Vector3) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "velocity" in nativeObject) {
      nativeObject.velocity = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"], value);
  }
  getVelocity(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getVelocity === "function") {
      return nativeObject.getVelocity() as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"]) as Vector3;
  }
  setVelocity(value: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setVelocity === "function") {
      nativeObject.setVelocity(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"], value);
  }
  moveAndSlide(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.moveAndSlide === "function") {
      return nativeObject.moveAndSlide() as boolean;
    }
    return this.callDirectTypedMethod("moveAndSlide", GODOT_TYPED_METHOD_IDS["CharacterBody3D.move_and_slide"], []) as boolean;
  }
}

export class RayCast3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.RayCast3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.RayCast3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "RayCast3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get enabled(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "enabled" in nativeObject) {
      return nativeObject.enabled as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"]) as boolean;
  }
  set enabled(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "enabled" in nativeObject) {
      nativeObject.enabled = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"], value);
  }
  getEnabled(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getEnabled === "function") {
      return nativeObject.getEnabled() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"]) as boolean;
  }
  setEnabled(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setEnabled === "function") {
      nativeObject.setEnabled(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"], value);
  }
  get targetPosition(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "targetPosition" in nativeObject) {
      return nativeObject.targetPosition as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"]) as Vector3;
  }
  set targetPosition(value: Vector3) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "targetPosition" in nativeObject) {
      nativeObject.targetPosition = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"], value);
  }
  getTargetPosition(): Vector3 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getTargetPosition === "function") {
      return nativeObject.getTargetPosition() as Vector3;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"]) as Vector3;
  }
  setTargetPosition(value: Vector3): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setTargetPosition === "function") {
      nativeObject.setTargetPosition(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"], value);
  }
  isColliding(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.isColliding === "function") {
      return nativeObject.isColliding() as boolean;
    }
    return this.callDirectTypedMethod("isColliding", GODOT_TYPED_METHOD_IDS["RayCast3D.is_colliding"], []) as boolean;
  }
  getCollider(): Node3D {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getCollider === "function") {
      return this.wrapTypedObject(Node3D, nativeObject.getCollider());
    }
    return this.wrapTypedObject(Node3D, this.callDirectTypedMethod("getCollider", GODOT_TYPED_METHOD_IDS["RayCast3D.get_collider"], []));
  }
}

export class Area3D extends Node3D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Area3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Area3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Area3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get monitoring(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "monitoring" in nativeObject) {
      return nativeObject.monitoring as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"]) as boolean;
  }
  set monitoring(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "monitoring" in nativeObject) {
      nativeObject.monitoring = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"], value);
  }
  getMonitoring(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getMonitoring === "function") {
      return nativeObject.getMonitoring() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"]) as boolean;
  }
  setMonitoring(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setMonitoring === "function") {
      nativeObject.setMonitoring(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectBodyEntered(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Area3D.body_entered"], callbackId);
  }
}

export class CanvasItem extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.CanvasItem;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.CanvasItem) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "CanvasItem");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get visible(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "visible" in nativeObject) {
      return nativeObject.visible as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"]) as boolean;
  }
  set visible(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "visible" in nativeObject) {
      nativeObject.visible = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"], value);
  }
  getVisible(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getVisible === "function") {
      return nativeObject.getVisible() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"]) as boolean;
  }
  setVisible(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setVisible === "function") {
      nativeObject.setVisible(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"], value);
  }
  get modulate(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "modulate" in nativeObject) {
      return nativeObject.modulate as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"]) as Color;
  }
  set modulate(value: Color) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "modulate" in nativeObject) {
      nativeObject.modulate = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"], value);
  }
  getModulate(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getModulate === "function") {
      return nativeObject.getModulate() as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"]) as Color;
  }
  setModulate(value: Color): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setModulate === "function") {
      nativeObject.setModulate(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"], value);
  }
  show(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.show === "function") {
      nativeObject.show();
      return;
    }
    this.callDirectTypedMethod("show", GODOT_TYPED_METHOD_IDS["CanvasItem.show"], []);
  }
  hide(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.hide === "function") {
      nativeObject.hide();
      return;
    }
    this.callDirectTypedMethod("hide", GODOT_TYPED_METHOD_IDS["CanvasItem.hide"], []);
  }
}

export class Control extends CanvasItem {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Control;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Control) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Control");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get position(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      return nativeObject.position as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"]) as Vector2;
  }
  set position(value: Vector2) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      nativeObject.position = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"], value);
  }
  getPosition(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getPosition === "function") {
      return nativeObject.getPosition() as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"]) as Vector2;
  }
  setPosition(value: Vector2): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setPosition === "function") {
      nativeObject.setPosition(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"], value);
  }
  get size(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "size" in nativeObject) {
      return nativeObject.size as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"]) as Vector2;
  }
  set size(value: Vector2) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "size" in nativeObject) {
      nativeObject.size = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"], value);
  }
  getSize(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getSize === "function") {
      return nativeObject.getSize() as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"]) as Vector2;
  }
  setSize(value: Vector2): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setSize === "function") {
      nativeObject.setSize(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectGuiInput(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Control.gui_input"], callbackId);
  }
  grabFocus(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.grabFocus === "function") {
      nativeObject.grabFocus();
      return;
    }
    this.callDirectTypedMethod("grabFocus", GODOT_TYPED_METHOD_IDS["Control.grab_focus"], []);
  }
}

export class Label extends Control {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Label;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Label) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Label");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get text(): string {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "text" in nativeObject) {
      return nativeObject.text as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"]) as string;
  }
  set text(value: string) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "text" in nativeObject) {
      nativeObject.text = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"], value);
  }
  getText(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getText === "function") {
      return nativeObject.getText() as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"]) as string;
  }
  setText(value: string): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setText === "function") {
      nativeObject.setText(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"], value);
  }
}

export class Button extends Control {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Button;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Button) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Button");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get text(): string {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "text" in nativeObject) {
      return nativeObject.text as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"]) as string;
  }
  set text(value: string) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "text" in nativeObject) {
      nativeObject.text = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"], value);
  }
  getText(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getText === "function") {
      return nativeObject.getText() as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"]) as string;
  }
  setText(value: string): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setText === "function") {
      nativeObject.setText(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"], value);
  }
  get disabled(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "disabled" in nativeObject) {
      return nativeObject.disabled as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"]) as boolean;
  }
  set disabled(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "disabled" in nativeObject) {
      nativeObject.disabled = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"], value);
  }
  getDisabled(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getDisabled === "function") {
      return nativeObject.getDisabled() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"]) as boolean;
  }
  setDisabled(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setDisabled === "function") {
      nativeObject.setDisabled(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectPressed(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Button.pressed"], callbackId);
  }
}

export class Node2D extends CanvasItem {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Node2D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Node2D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Node2D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get position(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      return nativeObject.position as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"]) as Vector2;
  }
  set position(value: Vector2) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "position" in nativeObject) {
      nativeObject.position = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"], value);
  }
  getPosition(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getPosition === "function") {
      return nativeObject.getPosition() as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"]) as Vector2;
  }
  setPosition(value: Vector2): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setPosition === "function") {
      nativeObject.setPosition(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"], value);
  }
  get rotation(): number {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "rotation" in nativeObject) {
      return nativeObject.rotation as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"]) as number;
  }
  set rotation(value: number) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "rotation" in nativeObject) {
      nativeObject.rotation = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"], value);
  }
  getRotation(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getRotation === "function") {
      return nativeObject.getRotation() as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"]) as number;
  }
  setRotation(value: number): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setRotation === "function") {
      nativeObject.setRotation(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"], value);
  }
  get scale(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "scale" in nativeObject) {
      return nativeObject.scale as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"]) as Vector2;
  }
  set scale(value: Vector2) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "scale" in nativeObject) {
      nativeObject.scale = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"], value);
  }
  getScale(): Vector2 {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getScale === "function") {
      return nativeObject.getScale() as Vector2;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"]) as Vector2;
  }
  setScale(value: Vector2): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setScale === "function") {
      nativeObject.setScale(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"], value);
  }
  lookAt(point: Vector2): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.lookAt === "function") {
      nativeObject.lookAt(point);
      return;
    }
    this.callDirectTypedMethod("lookAt", GODOT_TYPED_METHOD_IDS["Node2D.look_at"], [point]);
  }
}

export class Sprite2D extends Node2D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Sprite2D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Sprite2D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Sprite2D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get texture(): Texture2D {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "texture" in nativeObject) {
      return nativeObject.texture as Texture2D;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"]) as Texture2D;
  }
  set texture(value: Texture2D) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "texture" in nativeObject) {
      nativeObject.texture = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"], value);
  }
  getTexture(): Texture2D {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getTexture === "function") {
      return nativeObject.getTexture() as Texture2D;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"]) as Texture2D;
  }
  setTexture(value: Texture2D): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setTexture === "function") {
      nativeObject.setTexture(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"], value);
  }
}

export class ColorRect extends Control {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.ColorRect;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.ColorRect) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "ColorRect");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get color(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "color" in nativeObject) {
      return nativeObject.color as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"]) as Color;
  }
  set color(value: Color) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "color" in nativeObject) {
      nativeObject.color = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"], value);
  }
  getColor(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getColor === "function") {
      return nativeObject.getColor() as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"]) as Color;
  }
  setColor(value: Color): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setColor === "function") {
      nativeObject.setColor(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"], value);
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

export class Texture2D extends Resource {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Texture2D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Texture2D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Texture2D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  getWidth(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getWidth === "function") {
      return nativeObject.getWidth() as number;
    }
    return this.callDirectTypedMethod("getWidth", GODOT_TYPED_METHOD_IDS["Texture2D.get_width"], []) as number;
  }
  getHeight(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getHeight === "function") {
      return nativeObject.getHeight() as number;
    }
    return this.callDirectTypedMethod("getHeight", GODOT_TYPED_METHOD_IDS["Texture2D.get_height"], []) as number;
  }
}

export class CompressedTexture2D extends Texture2D {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.CompressedTexture2D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.CompressedTexture2D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "CompressedTexture2D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  // No exposed typed members.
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

export class Material extends Resource {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Material;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Material) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Material");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  // No exposed typed members.
}

export class StandardMaterial3D extends Material {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.StandardMaterial3D;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.StandardMaterial3D) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "StandardMaterial3D");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get albedoColor(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "albedoColor" in nativeObject) {
      return nativeObject.albedoColor as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"]) as Color;
  }
  set albedoColor(value: Color) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "albedoColor" in nativeObject) {
      nativeObject.albedoColor = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"], value);
  }
  getAlbedoColor(): Color {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getAlbedoColor === "function") {
      return nativeObject.getAlbedoColor() as Color;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"]) as Color;
  }
  setAlbedoColor(value: Color): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setAlbedoColor === "function") {
      nativeObject.setAlbedoColor(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"], value);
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

export class Engine extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Engine;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Engine) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Engine");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  static getFramesPerSecond(): number {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Engine, GODOT_TYPED_METHOD_IDS["Engine.get_frames_per_second"], []) as number;
  }
}

export class ProjectSettings extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.ProjectSettings;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.ProjectSettings) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "ProjectSettings");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  static getSetting(name: string): GodotVariant {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ProjectSettings, GODOT_TYPED_METHOD_IDS["ProjectSettings.get_setting"], [name]) as GodotVariant;
  }
}

export class Input extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Input;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Input) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Input");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  static getMouseButtonDown(button: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button_down"], [button]) as boolean;
  }
  static getMouseButtonUp(button: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button_up"], [button]) as boolean;
  }
  static getMouseButton(button: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button"], [button]) as boolean;
  }
  static getTouchCount(): number {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_count"], []) as number;
  }
  static getTouchPosition(index: number): Vector2 {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_position"], [index]) as Vector2;
  }
  static getTouchPositions(): GodotVariant {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_positions"], []) as GodotVariant;
  }
  static getMousePosition(): Vector2 {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_position"], []) as Vector2;
  }
  static getKeyDown(keycode: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_key_down"], [keycode]) as boolean;
  }
  static getKeyUp(keycode: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_key_up"], [keycode]) as boolean;
  }
  static isKeyPressed(keycode: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_key_pressed"], [keycode]) as boolean;
  }
  static isPhysicalKeyPressed(keycode: number): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_physical_key_pressed"], [keycode]) as boolean;
  }
  static isActionPressed(action: string): boolean {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_action_pressed"], [action]) as boolean;
  }
  static getVector(negativeX: string, positiveX: string, negativeY: string, positiveY: string): Vector2 {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_vector"], [negativeX, positiveX, negativeY, positiveY]) as Vector2;
  }
}

export class Time extends Object {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Time;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Time) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Time");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  static getTicksMsec(): number {
    return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Time, GODOT_TYPED_METHOD_IDS["Time.get_ticks_msec"], []) as number;
  }
}

export class AnimationPlayer extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.AnimationPlayer;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.AnimationPlayer) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "AnimationPlayer");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get currentAnimation(): string {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "currentAnimation" in nativeObject) {
      return nativeObject.currentAnimation as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"]) as string;
  }
  set currentAnimation(value: string) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "currentAnimation" in nativeObject) {
      nativeObject.currentAnimation = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"], value);
  }
  getCurrentAnimation(): string {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getCurrentAnimation === "function") {
      return nativeObject.getCurrentAnimation() as string;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"]) as string;
  }
  setCurrentAnimation(value: string): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setCurrentAnimation === "function") {
      nativeObject.setCurrentAnimation(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectAnimationFinished(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["AnimationPlayer.animation_finished"], callbackId);
  }
  play(name: string = ""): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.play === "function") {
      nativeObject.play(name);
      return;
    }
    this.callDirectTypedMethod("play", GODOT_TYPED_METHOD_IDS["AnimationPlayer.play"], [name]);
  }
  stop(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.stop === "function") {
      nativeObject.stop();
      return;
    }
    this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["AnimationPlayer.stop"], []);
  }
  isPlaying(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.isPlaying === "function") {
      return nativeObject.isPlaying() as boolean;
    }
    return this.callDirectTypedMethod("isPlaying", GODOT_TYPED_METHOD_IDS["AnimationPlayer.is_playing"], []) as boolean;
  }
}

export class AudioStreamPlayer extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.AudioStreamPlayer;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.AudioStreamPlayer) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "AudioStreamPlayer");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get stream(): Resource {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "stream" in nativeObject) {
      return nativeObject.stream as Resource;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"]) as Resource;
  }
  set stream(value: Resource) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "stream" in nativeObject) {
      nativeObject.stream = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"], value);
  }
  getStream(): Resource {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getStream === "function") {
      return nativeObject.getStream() as Resource;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"]) as Resource;
  }
  setStream(value: Resource): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setStream === "function") {
      nativeObject.setStream(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"], value);
  }
  get volumeDb(): number {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "volumeDb" in nativeObject) {
      return nativeObject.volumeDb as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"]) as number;
  }
  set volumeDb(value: number) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "volumeDb" in nativeObject) {
      nativeObject.volumeDb = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"], value);
  }
  getVolumeDb(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getVolumeDb === "function") {
      return nativeObject.getVolumeDb() as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"]) as number;
  }
  setVolumeDb(value: number): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setVolumeDb === "function") {
      nativeObject.setVolumeDb(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectFinished(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["AudioStreamPlayer.finished"], callbackId);
  }
  play(fromPosition: number = 0.0): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.play === "function") {
      nativeObject.play(fromPosition);
      return;
    }
    this.callDirectTypedMethod("play", GODOT_TYPED_METHOD_IDS["AudioStreamPlayer.play"], [fromPosition]);
  }
  stop(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.stop === "function") {
      nativeObject.stop();
      return;
    }
    this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["AudioStreamPlayer.stop"], []);
  }
}

export class Timer extends Node {
  static readonly typedClassId: number = GODOT_TYPED_CLASS_IDS.Timer;
  constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId: number = GODOT_TYPED_CLASS_IDS.Timer) {
    const bridge = getGodotRuntimeBridge();
    let nativeObject: TypedObjectHandle | NativeTypedGodotObject = objectHandle ?? bridge.constructObject(classId, "Timer");
    if (bridge.directNativeObjectInstances === true) {
      if (typeof objectHandle === "number" || typeof objectHandle === "string") {
        nativeObject = bridge.wrapTypedObject(classId, objectHandle);
      }
      return nativeObject as unknown as this;
    }
    super(nativeObject, classId);
  }
  get waitTime(): number {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "waitTime" in nativeObject) {
      return nativeObject.waitTime as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"]) as number;
  }
  set waitTime(value: number) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "waitTime" in nativeObject) {
      nativeObject.waitTime = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"], value);
  }
  getWaitTime(): number {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getWaitTime === "function") {
      return nativeObject.getWaitTime() as number;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"]) as number;
  }
  setWaitTime(value: number): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setWaitTime === "function") {
      nativeObject.setWaitTime(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"], value);
  }
  get oneShot(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "oneShot" in nativeObject) {
      return nativeObject.oneShot as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"]) as boolean;
  }
  set oneShot(value: boolean) {
    const nativeObject = this.getDirectNativeObject();
    if (nativeObject && "oneShot" in nativeObject) {
      nativeObject.oneShot = value;
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"], value);
  }
  getOneShot(): boolean {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.getOneShot === "function") {
      return nativeObject.getOneShot() as boolean;
    }
    return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"]) as boolean;
  }
  setOneShot(value: boolean): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.setOneShot === "function") {
      nativeObject.setOneShot(value);
      return;
    }
    this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"], value);
  }
  connectTypedSignal(signalId: number, callbackId: string): void {
    this.connectTypedSignalById(signalId, callbackId);
  }
  connectTimeout(callbackId: string): void {
    this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Timer.timeout"], callbackId);
  }
  start(timeSec: number = -1.0): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.start === "function") {
      nativeObject.start(timeSec);
      return;
    }
    this.callDirectTypedMethod("start", GODOT_TYPED_METHOD_IDS["Timer.start"], [timeSec]);
  }
  stop(): void {
    const nativeObject = this.getDirectNativeObject();
    if (typeof nativeObject?.stop === "function") {
      nativeObject.stop();
      return;
    }
    this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["Timer.stop"], []);
  }
}
