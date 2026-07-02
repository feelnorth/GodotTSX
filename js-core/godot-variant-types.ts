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

export class Quaternion {
  constructor(
    readonly x: number,
    readonly y: number,
    readonly z: number,
    readonly w: number,
  ) {}
}

export class Basis {
  constructor(
    readonly x: Vector3,
    readonly y: Vector3,
    readonly z: Vector3,
  ) {}
}

export class Transform3D {
  constructor(
    readonly basis: Basis,
    readonly origin: Vector3,
  ) {}
}

export class CallableVariant {
  readonly __godotType = "Callable";

  constructor(
    readonly target: unknown,
    readonly method: string,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Callable";
    readonly target: GodotVariant;
    readonly method: string;
  } {
    return {
      __godotType: "Callable",
      target: this.target as GodotVariant,
      method: this.method,
    };
  }
}

export class SignalVariant {
  constructor(
    readonly target: unknown,
    readonly signalName: string,
  ) {}
}

export class RidVariant {
  constructor(readonly id: bigint) {}
}
