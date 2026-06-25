import { TypedGodotObject, type NativeTypedBindingBridge, type NativeTypedGodotObject, type TypedObjectHandle, Vector3 } from "../godot-typed-api.js";
export declare class Object extends TypedGodotObject {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getInstanceId(): number;
}
export declare class Node extends Object {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    connectTypedSignal(signalId: number, callbackId: string): void;
    connectReady(callbackId: string): void;
    connectTreeExited(callbackId: string): void;
    getNode(path: string): Node;
}
export declare class Node3D extends Node {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getPosition(): Vector3;
    setPosition(value: Vector3): void;
}
export declare class RigidBody3D extends Node3D {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    applyCentralImpulse(impulse: Vector3): void;
}
