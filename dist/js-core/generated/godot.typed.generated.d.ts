import { TypedGodotObject, type NativeTypedBindingBridge, type NativeTypedGodotObject, type TypedObjectHandle, Vector3 } from "../godot-typed-api.js";
export declare class Object extends TypedGodotObject {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getInstanceId(): number;
}
export declare class Node extends Object {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    name: string;
    getNode(path: string): Node;
}
export declare class Node3D extends Node {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    position: Vector3;
}
export declare class RigidBody3D extends TypedGodotObject {
    static readonly typedClassId: number;
    constructor(bridge: NativeTypedBindingBridge, objectHandle: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    applyCentralImpulse(impulse: Vector3): void;
}
