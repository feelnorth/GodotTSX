import { Vector2, Vector3, Color, type GodotVariant } from "./godot-typed-api.js";
export type GodotArray<T = GodotVariant> = readonly T[];
export type GodotDictionary<TKey extends string | number = string, TValue = GodotVariant> = Readonly<Record<TKey, TValue>>;
export type PackedByteArray = Uint8Array;
export type PackedFloat32Array = Float32Array;
export type PackedFloat64Array = Float64Array;
export type PackedInt32Array = Int32Array;
export type PackedInt64Array = BigInt64Array;
export type PackedStringArray = readonly string[];
export type PackedVector2Array = readonly Vector2[];
export type PackedVector3Array = readonly Vector3[];
export type PackedVector4Array = readonly GodotVariant[];
export type PackedColorArray = readonly Color[];
export declare class Quaternion {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    constructor(x: number, y: number, z: number, w: number);
}
export declare class Basis {
    readonly x: Vector3;
    readonly y: Vector3;
    readonly z: Vector3;
    constructor(x: Vector3, y: Vector3, z: Vector3);
}
export declare class Transform3D {
    readonly basis: Basis;
    readonly origin: Vector3;
    constructor(basis: Basis, origin: Vector3);
}
export declare class CallableVariant {
    readonly target: unknown;
    readonly method: string;
    readonly __godotType = "Callable";
    constructor(target: unknown, method: string);
    toGodotVariant(): {
        readonly __godotType: "Callable";
        readonly target: GodotVariant;
        readonly method: string;
    };
}
export declare class SignalVariant {
    readonly target: unknown;
    readonly signalName: string;
    constructor(target: unknown, signalName: string);
}
export declare class RidVariant {
    readonly id: bigint;
    constructor(id: bigint);
}
