import { AABB, Basis, Color, Plane, Projection, Quaternion, Rect2, Rect2i, Transform2D, Transform3D, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, type GodotVariant } from "./godot-typed-api.js";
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
export type PackedVector4Array = readonly Vector4[];
export type PackedColorArray = readonly Color[];
export type GodotBuiltinValue = Vector2 | Vector2i | Vector3 | Vector3i | Vector4 | Vector4i | Color | Rect2 | Rect2i | AABB | Quaternion | Plane | Basis | Transform2D | Transform3D | Projection;
export { AABB, Basis, Plane, Projection, Quaternion, Rect2, Rect2i, Transform2D, Transform3D, Vector2i, Vector3i, Vector4, Vector4i, };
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
    readonly valid: boolean;
    readonly handle?: string | undefined;
    readonly __godotType = "RID";
    constructor(id: bigint, valid?: boolean, handle?: string | undefined);
    toGodotVariant(): {
        readonly __godotType: "RID";
        readonly id: bigint;
        readonly valid: boolean;
        readonly handle?: string;
    };
}
