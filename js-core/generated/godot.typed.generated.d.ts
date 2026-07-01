import { TypedGodotObject, type NativeTypedGodotObject, type TypedObjectHandle, type GodotVariant, Vector3 } from "../godot-typed-api.js";

export declare class Object extends TypedGodotObject {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  getInstanceId(): number;
  hasSignal(signal: string): boolean;
}

export declare class Node extends Object {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  name: string;
  getName(): string;
  setName(value: string): void;
  connectTypedSignal(signalId: number, callbackId: string): void;
  connectReady(callbackId: string): void;
  connectTreeExited(callbackId: string): void;
  getNode(path: string): Node;
  addChild(node: Node): void;
  removeChild(node: Node): void;
  queueFree(): void;
}

export declare class Node3D extends Node {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  position: Vector3;
  getPosition(): Vector3;
  setPosition(value: Vector3): void;
}

export declare class RigidBody3D extends Node3D {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  mass: number;
  getMass(): number;
  setMass(value: number): void;
  freeze: boolean;
  getFreeze(): boolean;
  setFreeze(value: boolean): void;
  linearVelocity: Vector3;
  getLinearVelocity(): Vector3;
  setLinearVelocity(value: Vector3): void;
  connectTypedSignal(signalId: number, callbackId: string): void;
  connectBodyEntered(callbackId: string): void;
  applyCentralImpulse(impulse: Vector3): void;
}

export declare class Resource extends Object {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  resourcePath: string;
  getResourcePath(): string;
  setResourcePath(value: string): void;
}

export declare class PackedScene extends Resource {
  static readonly typedClassId: number;
  constructor();
  constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  instantiate(): Node;
}

export declare class ResourceLoader extends Object {
  static readonly typedClassId: number;
  private constructor(objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
  static load(path: string, typeHint?: string): Resource;
  static exists(path: string, typeHint?: string): boolean;
}
