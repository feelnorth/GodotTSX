import {
  getGodotRuntimeBridge,
  registerGodotRuntimeBridgeSync,
  setGodotRuntimeBridge,
} from "./godot-runtime-context.js";
import { materializeTypedObject } from "./godot-typed-internal.js";
import { GODOT_TYPED_METHOD_IDS, GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS } from "./generated/godot.typed.ids.js";

export type GodotInt64 = number | bigint;
export type GodotVariant = unknown;
export type TypedSignalCallback = (...args: any[]) => unknown;
export type GodotCallableFunction = (...args: readonly GodotVariant[]) => GodotVariant | void;
export type TypedSignalArgumentNormalizer = (value: GodotVariant) => GodotVariant;
export interface TypedSignalEventPayload {
  readonly callbackId?: unknown;
  readonly signalName?: unknown;
  readonly args?: readonly GodotVariant[] | unknown;
}
export type GodotTypedValue =
  | null
  | undefined
  | boolean
  | number
  | bigint
  | string
  | Vector2
  | Vector3
  | Color
  | TypedGodotObject
  | NativeTypedGodotObject
  | GodotVariant;

export interface NativeTypedGodotObject {
  [member: string]: any;
  getInstanceId?(): GodotInt64;
  hasSignal?(signal: string): boolean;
  getNode?(path: string): GodotVariant;
  addChild?(node: GodotTypedValue, forceReadableName?: boolean, internal?: GodotTypedValue): GodotVariant;
  removeChild?(node: GodotTypedValue): GodotVariant;
  free?(): GodotVariant;
  queueFree?(): GodotVariant;
  applyCentralImpulse?(impulse: GodotTypedValue): GodotVariant;
  instantiate?(editState?: GodotTypedValue): GodotVariant;
  getName?(): string;
  setName?(name: string): GodotVariant;
  getPosition?(): Vector3 | GodotVariant;
  setPosition?(position: GodotTypedValue): GodotVariant;
  getMass?(): number;
  setMass?(mass: number): GodotVariant;
  getFreeze?(): boolean;
  setFreeze?(freeze: boolean): GodotVariant;
  getLinearVelocity?(): Vector3 | GodotVariant;
  setLinearVelocity?(linearVelocity: GodotTypedValue): GodotVariant;
  getResourcePath?(): string;
  setResourcePath?(resourcePath: string): GodotVariant;
  name?: string;
  position?: Vector3 | GodotVariant;
  mass?: number;
  freeze?: boolean;
  linearVelocity?: Vector3 | GodotVariant;
  resourcePath?: string;
  call(methodName: string, ...args: readonly GodotTypedValue[]): GodotVariant;
  __godottsxCallById(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
  getProperty?(propertyId: number): GodotVariant;
  setProperty?(propertyId: number, value: GodotTypedValue): GodotVariant;
  connectSignal?(signalId: number, callbackId: string): GodotVariant;
  isSignalConnected?(signalId: number, callbackId: string): boolean;
  disconnectSignal?(signalId: number, callbackId: string): GodotVariant;
}

export interface NativeTypedBindingBridge {
  readonly directNativeObjectInstances?: boolean;
  constructObject(classId: number, className: string): NativeTypedGodotObject;
  callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
  callStaticTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
  callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
  callBuiltinMethod(
    builtinClassId: number,
    methodId: number,
    base: GodotTypedValue,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  callStaticBuiltinMethod(
    builtinClassId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  createCallableFromFunction?(fn: GodotCallableFunction): GodotVariant;
}

interface FastSingletonNativeHost {
  boolInt1(classId: number, methodId: number, a0: number): number;
}

declare const __godottsxTypedGodot: GlobalTypedGodotNamespace | undefined;
declare const __godottsxFastSingletonCall: ((...args: unknown[]) => unknown) | undefined;
declare const __godottsxFastSingletonDecline: symbol | undefined;
declare const __godottsxFastSingletonHost: FastSingletonNativeHost | undefined;

export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
  readonly prototype: T;
  readonly typedClassId: number;
}

function isGlobalDirectNativeObjectModeEnabled(): boolean {
  return (
    typeof __godottsxTypedGodot === "object" &&
    __godottsxTypedGodot !== null &&
    __godottsxTypedGodot.directNativeObjectInstances === true
  );
}

function constructTypedGodotObject<T extends TypedGodotObject>(
  ctor: TypedGodotObjectConstructor<T>,
  nativeObject: NativeTypedGodotObject,
  classId?: number,
): T {
  if (
    isGlobalDirectNativeObjectModeEnabled() &&
    isDirectNativeTypedGodotObject(nativeObject)
  ) {
    return nativeObject as unknown as T;
  }
  return materializeTypedObject(ctor as unknown as Function, nativeObject, classId ?? ctor.typedClassId) as T;
}

export class Vector3 {
  static readonly ZERO: Vector3 = Object.freeze(new Vector3(0, 0, 0));
  static readonly ONE: Vector3 = Object.freeze(new Vector3(1, 1, 1));
  static readonly UP: Vector3 = Object.freeze(new Vector3(0, 1, 0));
  static readonly DOWN: Vector3 = Object.freeze(new Vector3(0, -1, 0));
  static readonly FORWARD: Vector3 = Object.freeze(new Vector3(0, 0, -1));
  static readonly BACK: Vector3 = Object.freeze(new Vector3(0, 0, 1));
  static readonly LEFT: Vector3 = Object.freeze(new Vector3(-1, 0, 0));
  static readonly RIGHT: Vector3 = Object.freeze(new Vector3(1, 0, 0));

  readonly __godotType = "Vector3";

  constructor(
    public readonly x: number = 0,
    public readonly y: number = 0,
    public readonly z: number = 0,
  ) {}

  add(other: Vector3): Vector3 {
    return new Vector3(this.x + other.x, this.y + other.y, this.z + other.z);
  }

  sub(other: Vector3): Vector3 {
    return new Vector3(this.x - other.x, this.y - other.y, this.z - other.z);
  }

  mul(other: Vector3 | number): Vector3 {
    if (typeof other === "number") {
      return new Vector3(this.x * other, this.y * other, this.z * other);
    }
    return new Vector3(this.x * other.x, this.y * other.y, this.z * other.z);
  }

  scale(scalar: number): Vector3 {
    return new Vector3(this.x * scalar, this.y * scalar, this.z * scalar);
  }

  div(other: Vector3 | number): Vector3 {
    if (typeof other === "number") {
      return new Vector3(this.x / other, this.y / other, this.z / other);
    }
    return new Vector3(this.x / other.x, this.y / other.y, this.z / other.z);
  }

  neg(): Vector3 {
    return new Vector3(-this.x, -this.y, -this.z);
  }

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
  }

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }

  toGodotVariant(): { readonly __godotType: "Vector3"; readonly x: number; readonly y: number; readonly z: number } {
    return { __godotType: "Vector3", x: this.x, y: this.y, z: this.z };
  }
}

export class Vector2 {
  static readonly ZERO: Vector2 = Object.freeze(new Vector2(0, 0));
  static readonly ONE: Vector2 = Object.freeze(new Vector2(1, 1));
  static readonly UP: Vector2 = Object.freeze(new Vector2(0, -1));
  static readonly DOWN: Vector2 = Object.freeze(new Vector2(0, 1));
  static readonly LEFT: Vector2 = Object.freeze(new Vector2(-1, 0));
  static readonly RIGHT: Vector2 = Object.freeze(new Vector2(1, 0));

  readonly __godotType = "Vector2";

  constructor(
    public readonly x: number = 0,
    public readonly y: number = 0,
  ) {}

  add(other: Vector2): Vector2 {
    return new Vector2(this.x + other.x, this.y + other.y);
  }

  sub(other: Vector2): Vector2 {
    return new Vector2(this.x - other.x, this.y - other.y);
  }

  mul(other: Vector2 | number): Vector2 {
    if (typeof other === "number") {
      return new Vector2(this.x * other, this.y * other);
    }
    return new Vector2(this.x * other.x, this.y * other.y);
  }

  scale(scalar: number): Vector2 {
    return new Vector2(this.x * scalar, this.y * scalar);
  }

  div(other: Vector2 | number): Vector2 {
    if (typeof other === "number") {
      return new Vector2(this.x / other, this.y / other);
    }
    return new Vector2(this.x / other.x, this.y / other.y);
  }

  neg(): Vector2 {
    return new Vector2(-this.x, -this.y);
  }

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
  }

  toArray(): [number, number] {
    return [this.x, this.y];
  }

  toGodotVariant(): { readonly __godotType: "Vector2"; readonly x: number; readonly y: number } {
    return { __godotType: "Vector2", x: this.x, y: this.y };
  }
}

export interface Vector2 {
  angle(): number;
  angleTo(to: Vector2): number;
  angleToPoint(to: Vector2): number;
  directionTo(to: Vector2): Vector2;
  distanceTo(to: Vector2): number;
  distanceSquaredTo(to: Vector2): number;
  length(): number;
  lengthSquared(): number;
  limitLength(length?: number): Vector2;
  normalized(): Vector2;
  isNormalized(): boolean;
  isEqualApprox(to: Vector2): boolean;
  isZeroApprox(): boolean;
  isFinite(): boolean;
  posmod(mod: number): Vector2;
  posmodv(modv: Vector2): Vector2;
  project(b: Vector2): Vector2;
  lerp(to: Vector2, weight: number): Vector2;
  slerp(to: Vector2, weight: number): Vector2;
  cubicInterpolate(b: Vector2, preA: Vector2, postB: Vector2, weight: number): Vector2;
  cubicInterpolateInTime(b: Vector2, preA: Vector2, postB: Vector2, weight: number, bT: number, preAT: number, postBT: number): Vector2;
  bezierInterpolate(control1: Vector2, control2: Vector2, end: Vector2, t: number): Vector2;
  bezierDerivative(control1: Vector2, control2: Vector2, end: Vector2, t: number): Vector2;
  maxAxisIndex(): number;
  minAxisIndex(): number;
  moveToward(to: Vector2, delta: number): Vector2;
  rotated(angle: number): Vector2;
  orthogonal(): Vector2;
  floor(): Vector2;
  ceil(): Vector2;
  round(): Vector2;
  aspect(): number;
  dot(with_: Vector2): number;
  slide(n: Vector2): Vector2;
  bounce(n: Vector2): Vector2;
  reflect(line: Vector2): Vector2;
  cross(with_: Vector2): number;
  abs(): Vector2;
  sign(): Vector2;
  clamp(min: Vector2, max: Vector2): Vector2;
  clampf(min: number, max: number): Vector2;
  snapped(step: Vector2): Vector2;
  snappedf(step: number): Vector2;
  min(with_: Vector2): Vector2;
  minf(with_: number): Vector2;
  max(with_: Vector2): Vector2;
  maxf(with_: number): Vector2;
}

export declare namespace Vector2 {
  function fromAngle(angle: number): Vector2;
}

export interface Vector3 {
  minAxisIndex(): number;
  maxAxisIndex(): number;
  angleTo(to: Vector3): number;
  signedAngleTo(to: Vector3, axis: Vector3): number;
  directionTo(to: Vector3): Vector3;
  distanceTo(to: Vector3): number;
  distanceSquaredTo(to: Vector3): number;
  length(): number;
  lengthSquared(): number;
  limitLength(length?: number): Vector3;
  normalized(): Vector3;
  isNormalized(): boolean;
  isEqualApprox(to: Vector3): boolean;
  isZeroApprox(): boolean;
  isFinite(): boolean;
  inverse(): Vector3;
  clamp(min: Vector3, max: Vector3): Vector3;
  clampf(min: number, max: number): Vector3;
  snapped(step: Vector3): Vector3;
  snappedf(step: number): Vector3;
  rotated(axis: Vector3, angle: number): Vector3;
  lerp(to: Vector3, weight: number): Vector3;
  slerp(to: Vector3, weight: number): Vector3;
  cubicInterpolate(b: Vector3, preA: Vector3, postB: Vector3, weight: number): Vector3;
  cubicInterpolateInTime(b: Vector3, preA: Vector3, postB: Vector3, weight: number, bT: number, preAT: number, postBT: number): Vector3;
  bezierInterpolate(control1: Vector3, control2: Vector3, end: Vector3, t: number): Vector3;
  bezierDerivative(control1: Vector3, control2: Vector3, end: Vector3, t: number): Vector3;
  moveToward(to: Vector3, delta: number): Vector3;
  dot(with_: Vector3): number;
  cross(with_: Vector3): Vector3;
  outer(with_: Vector3): Basis;
  abs(): Vector3;
  floor(): Vector3;
  ceil(): Vector3;
  round(): Vector3;
  posmod(mod: number): Vector3;
  posmodv(modv: Vector3): Vector3;
  project(b: Vector3): Vector3;
  slide(n: Vector3): Vector3;
  bounce(n: Vector3): Vector3;
  reflect(n: Vector3): Vector3;
  sign(): Vector3;
  octahedronEncode(): Vector2;
  min(with_: Vector3): Vector3;
  minf(with_: number): Vector3;
  max(with_: Vector3): Vector3;
  maxf(with_: number): Vector3;
}

export declare namespace Vector3 {
  function octahedronDecode(uv: Vector2): Vector3;
}

export class Color {
  readonly __godotType = "Color";

  constructor(
    public readonly r: number = 0,
    public readonly g: number = 0,
    public readonly b: number = 0,
    public readonly a: number = 1,
  ) {}

  add(other: Color): Color {
    return new Color(this.r + other.r, this.g + other.g, this.b + other.b, this.a + other.a);
  }

  sub(other: Color): Color {
    return new Color(this.r - other.r, this.g - other.g, this.b - other.b, this.a - other.a);
  }

  mul(other: Color | number): Color {
    if (typeof other === "number") {
      return new Color(this.r * other, this.g * other, this.b * other, this.a * other);
    }
    return new Color(this.r * other.r, this.g * other.g, this.b * other.b, this.a * other.a);
  }

  scale(scalar: number): Color {
    return new Color(this.r * scalar, this.g * scalar, this.b * scalar, this.a * scalar);
  }

  div(other: Color | number): Color {
    if (typeof other === "number") {
      return new Color(this.r / other, this.g / other, this.b / other, this.a / other);
    }
    return new Color(this.r / other.r, this.g / other.g, this.b / other.b, this.a / other.a);
  }

  neg(): Color {
    return new Color(1 - this.r, 1 - this.g, 1 - this.b, 1 - this.a);
  }

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.r;
    target[offset + 1] = this.g;
    target[offset + 2] = this.b;
    target[offset + 3] = this.a;
  }

  toArray(): [number, number, number, number] {
    return [this.r, this.g, this.b, this.a];
  }

  toGodotVariant(): {
    readonly __godotType: "Color";
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
  } {
    return { __godotType: "Color", r: this.r, g: this.g, b: this.b, a: this.a };
  }
}

export interface Color {
  toArgb32(): number;
  toAbgr32(): number;
  toRgba32(): number;
  toArgb64(): number;
  toAbgr64(): number;
  toRgba64(): number;
  toHtml(withAlpha?: boolean): string;
  clamp(min?: Color, max?: Color): Color;
  inverted(): Color;
  lerp(to: Color, weight: number): Color;
  lightened(amount: number): Color;
  darkened(amount: number): Color;
  blend(over: Color): Color;
  getLuminance(): number;
  srgbToLinear(): Color;
  linearToSrgb(): Color;
  isEqualApprox(to: Color): boolean;
}

export declare namespace Color {
  function hex(hex: number): Color;
  function hex64(hex: number): Color;
  function html(rgba: string): Color;
  function htmlIsValid(color: string): boolean;
  function fromString(str: string, default_: Color): Color;
  function fromHsv(h: number, s: number, v: number, alpha?: number): Color;
  function fromOkHsl(h: number, s: number, l: number, alpha?: number): Color;
  function fromRgbe9995(rgbe: number): Color;
  function fromRgba8(r8: number, g8: number, b8: number, a8?: number): Color;
}

export class Vector2i {
  readonly __godotType = "Vector2i";

  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}

  toArray(): [number, number] {
    return [this.x, this.y];
  }

  toGodotVariant(): { readonly __godotType: "Vector2i"; readonly x: number; readonly y: number } {
    return { __godotType: "Vector2i", x: this.x, y: this.y };
  }
}

export interface Vector2i {
  aspect(): number;
  maxAxisIndex(): number;
  minAxisIndex(): number;
  distanceTo(to: Vector2i): number;
  distanceSquaredTo(to: Vector2i): number;
  length(): number;
  lengthSquared(): number;
  sign(): Vector2i;
  abs(): Vector2i;
  clamp(min: Vector2i, max: Vector2i): Vector2i;
  clampi(min: number, max: number): Vector2i;
  snapped(step: Vector2i): Vector2i;
  snappedi(step: number): Vector2i;
  min(with_: Vector2i): Vector2i;
  mini(with_: number): Vector2i;
  max(with_: Vector2i): Vector2i;
  maxi(with_: number): Vector2i;
}

export class Vector3i {
  readonly __godotType = "Vector3i";

  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly z: number,
  ) {}

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }

  toGodotVariant(): { readonly __godotType: "Vector3i"; readonly x: number; readonly y: number; readonly z: number } {
    return { __godotType: "Vector3i", x: this.x, y: this.y, z: this.z };
  }
}

export interface Vector3i {
  minAxisIndex(): number;
  maxAxisIndex(): number;
  distanceTo(to: Vector3i): number;
  distanceSquaredTo(to: Vector3i): number;
  length(): number;
  lengthSquared(): number;
  sign(): Vector3i;
  abs(): Vector3i;
  clamp(min: Vector3i, max: Vector3i): Vector3i;
  clampi(min: number, max: number): Vector3i;
  snapped(step: Vector3i): Vector3i;
  snappedi(step: number): Vector3i;
  min(with_: Vector3i): Vector3i;
  mini(with_: number): Vector3i;
  max(with_: Vector3i): Vector3i;
  maxi(with_: number): Vector3i;
}

export class Vector4 {
  static readonly ZERO: Vector4 = Object.freeze(new Vector4(0, 0, 0, 0));
  static readonly ONE: Vector4 = Object.freeze(new Vector4(1, 1, 1, 1));

  readonly __godotType = "Vector4";

  constructor(
    public readonly x: number = 0,
    public readonly y: number = 0,
    public readonly z: number = 0,
    public readonly w: number = 0,
  ) {}

  add(other: Vector4): Vector4 {
    return new Vector4(this.x + other.x, this.y + other.y, this.z + other.z, this.w + other.w);
  }

  sub(other: Vector4): Vector4 {
    return new Vector4(this.x - other.x, this.y - other.y, this.z - other.z, this.w - other.w);
  }

  mul(other: Vector4 | number): Vector4 {
    if (typeof other === "number") {
      return new Vector4(this.x * other, this.y * other, this.z * other, this.w * other);
    }
    return new Vector4(this.x * other.x, this.y * other.y, this.z * other.z, this.w * other.w);
  }

  scale(scalar: number): Vector4 {
    return new Vector4(this.x * scalar, this.y * scalar, this.z * scalar, this.w * scalar);
  }

  div(other: Vector4 | number): Vector4 {
    if (typeof other === "number") {
      return new Vector4(this.x / other, this.y / other, this.z / other, this.w / other);
    }
    return new Vector4(this.x / other.x, this.y / other.y, this.z / other.z, this.w / other.w);
  }

  neg(): Vector4 {
    return new Vector4(-this.x, -this.y, -this.z, -this.w);
  }

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
    target[offset + 3] = this.w;
  }

  toArray(): [number, number, number, number] {
    return [this.x, this.y, this.z, this.w];
  }

  toGodotVariant(): {
    readonly __godotType: "Vector4";
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  } {
    return { __godotType: "Vector4", x: this.x, y: this.y, z: this.z, w: this.w };
  }
}

export interface Vector4 {
  minAxisIndex(): number;
  maxAxisIndex(): number;
  length(): number;
  lengthSquared(): number;
  abs(): Vector4;
  sign(): Vector4;
  floor(): Vector4;
  ceil(): Vector4;
  round(): Vector4;
  lerp(to: Vector4, weight: number): Vector4;
  cubicInterpolate(b: Vector4, preA: Vector4, postB: Vector4, weight: number): Vector4;
  cubicInterpolateInTime(b: Vector4, preA: Vector4, postB: Vector4, weight: number, bT: number, preAT: number, postBT: number): Vector4;
  posmod(mod: number): Vector4;
  posmodv(modv: Vector4): Vector4;
  snapped(step: Vector4): Vector4;
  snappedf(step: number): Vector4;
  clamp(min: Vector4, max: Vector4): Vector4;
  clampf(min: number, max: number): Vector4;
  normalized(): Vector4;
  isNormalized(): boolean;
  directionTo(to: Vector4): Vector4;
  distanceTo(to: Vector4): number;
  distanceSquaredTo(to: Vector4): number;
  dot(with_: Vector4): number;
  inverse(): Vector4;
  isEqualApprox(to: Vector4): boolean;
  isZeroApprox(): boolean;
  isFinite(): boolean;
  min(with_: Vector4): Vector4;
  minf(with_: number): Vector4;
  max(with_: Vector4): Vector4;
  maxf(with_: number): Vector4;
}

export class Vector4i {
  readonly __godotType = "Vector4i";

  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly z: number,
    public readonly w: number,
  ) {}

  toArray(): [number, number, number, number] {
    return [this.x, this.y, this.z, this.w];
  }

  toGodotVariant(): {
    readonly __godotType: "Vector4i";
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  } {
    return { __godotType: "Vector4i", x: this.x, y: this.y, z: this.z, w: this.w };
  }
}

export interface Vector4i {
  minAxisIndex(): number;
  maxAxisIndex(): number;
  length(): number;
  lengthSquared(): number;
  sign(): Vector4i;
  abs(): Vector4i;
  clamp(min: Vector4i, max: Vector4i): Vector4i;
  clampi(min: number, max: number): Vector4i;
  snapped(step: Vector4i): Vector4i;
  snappedi(step: number): Vector4i;
  min(with_: Vector4i): Vector4i;
  mini(with_: number): Vector4i;
  max(with_: Vector4i): Vector4i;
  maxi(with_: number): Vector4i;
  distanceTo(to: Vector4i): number;
  distanceSquaredTo(to: Vector4i): number;
}

export class Rect2 {
  readonly __godotType = "Rect2";

  constructor(
    public readonly position: Vector2 = Vector2.ZERO,
    public readonly size: Vector2 = Vector2.ZERO,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Rect2";
    readonly position: ReturnType<Vector2["toGodotVariant"]>;
    readonly size: ReturnType<Vector2["toGodotVariant"]>;
  } {
    return { __godotType: "Rect2", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
  }
}

export interface Rect2 {
  getCenter(): Vector2;
  getArea(): number;
  hasArea(): boolean;
  hasPoint(point: Vector2): boolean;
  isEqualApprox(rect: Rect2): boolean;
  isFinite(): boolean;
  intersects(b: Rect2, includeBorders?: boolean): boolean;
  encloses(b: Rect2): boolean;
  intersection(b: Rect2): Rect2;
  merge(b: Rect2): Rect2;
  expand(to: Vector2): Rect2;
  getSupport(direction: Vector2): Vector2;
  grow(amount: number): Rect2;
  growSide(side: number, amount: number): Rect2;
  growIndividual(left: number, top: number, right: number, bottom: number): Rect2;
  abs(): Rect2;
}

export class Rect2i {
  readonly __godotType = "Rect2i";

  constructor(
    public readonly position: Vector2i,
    public readonly size: Vector2i,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Rect2i";
    readonly position: ReturnType<Vector2i["toGodotVariant"]>;
    readonly size: ReturnType<Vector2i["toGodotVariant"]>;
  } {
    return { __godotType: "Rect2i", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
  }
}

export interface Rect2i {
  getCenter(): Vector2i;
  getArea(): number;
  hasArea(): boolean;
  hasPoint(point: Vector2i): boolean;
  intersects(b: Rect2i): boolean;
  encloses(b: Rect2i): boolean;
  intersection(b: Rect2i): Rect2i;
  merge(b: Rect2i): Rect2i;
  expand(to: Vector2i): Rect2i;
  grow(amount: number): Rect2i;
  growSide(side: number, amount: number): Rect2i;
  growIndividual(left: number, top: number, right: number, bottom: number): Rect2i;
  abs(): Rect2i;
}

export class AABB {
  readonly __godotType = "AABB";

  constructor(
    public readonly position: Vector3,
    public readonly size: Vector3,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "AABB";
    readonly position: ReturnType<Vector3["toGodotVariant"]>;
    readonly size: ReturnType<Vector3["toGodotVariant"]>;
  } {
    return { __godotType: "AABB", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
  }
}

export interface AABB {
  abs(): AABB;
  getCenter(): Vector3;
  getVolume(): number;
  hasVolume(): boolean;
  hasSurface(): boolean;
  hasPoint(point: Vector3): boolean;
  isEqualApprox(aabb: AABB): boolean;
  isFinite(): boolean;
  intersects(with_: AABB): boolean;
  encloses(with_: AABB): boolean;
  intersectsPlane(plane: Plane): boolean;
  intersection(with_: AABB): AABB;
  merge(with_: AABB): AABB;
  expand(toPoint: Vector3): AABB;
  grow(by: number): AABB;
  getSupport(direction: Vector3): Vector3;
  getLongestAxis(): Vector3;
  getLongestAxisIndex(): number;
  getLongestAxisSize(): number;
  getShortestAxis(): Vector3;
  getShortestAxisIndex(): number;
  getShortestAxisSize(): number;
  getEndpoint(idx: number): Vector3;
  intersectsSegment(from: Vector3, to: Vector3): GodotVariant;
  intersectsRay(from: Vector3, dir: Vector3): GodotVariant;
}

export class Quaternion {
  static readonly IDENTITY: Quaternion = Object.freeze(new Quaternion(0, 0, 0, 1));

  readonly __godotType = "Quaternion";

  constructor(
    public readonly x: number = 0,
    public readonly y: number = 0,
    public readonly z: number = 0,
    public readonly w: number = 1,
  ) {}

  add(other: Quaternion): Quaternion {
    return new Quaternion(this.x + other.x, this.y + other.y, this.z + other.z, this.w + other.w);
  }

  sub(other: Quaternion): Quaternion {
    return new Quaternion(this.x - other.x, this.y - other.y, this.z - other.z, this.w - other.w);
  }

  mul(other: Quaternion | number): Quaternion {
    if (typeof other === "number") {
      return new Quaternion(this.x * other, this.y * other, this.z * other, this.w * other);
    }
    return new Quaternion(
      this.w * other.x + this.x * other.w + this.y * other.z - this.z * other.y,
      this.w * other.y - this.x * other.z + this.y * other.w + this.z * other.x,
      this.w * other.z + this.x * other.y - this.y * other.x + this.z * other.w,
      this.w * other.w - this.x * other.x - this.y * other.y - this.z * other.z,
    );
  }

  scale(scalar: number): Quaternion {
    return new Quaternion(this.x * scalar, this.y * scalar, this.z * scalar, this.w * scalar);
  }

  div(scalar: number): Quaternion {
    return new Quaternion(this.x / scalar, this.y / scalar, this.z / scalar, this.w / scalar);
  }

  neg(): Quaternion {
    return new Quaternion(-this.x, -this.y, -this.z, -this.w);
  }

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
    target[offset + 3] = this.w;
  }

  toArray(): [number, number, number, number] {
    return [this.x, this.y, this.z, this.w];
  }

  toGodotVariant(): {
    readonly __godotType: "Quaternion";
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  } {
    return { __godotType: "Quaternion", x: this.x, y: this.y, z: this.z, w: this.w };
  }
}

export interface Quaternion {
  length(): number;
  lengthSquared(): number;
  normalized(): Quaternion;
  isNormalized(): boolean;
  isEqualApprox(to: Quaternion): boolean;
  isFinite(): boolean;
  inverse(): Quaternion;
  log(): Quaternion;
  exp(): Quaternion;
  angleTo(to: Quaternion): number;
  dot(with_: Quaternion): number;
  slerp(to: Quaternion, weight: number): Quaternion;
  slerpni(to: Quaternion, weight: number): Quaternion;
  sphericalCubicInterpolate(b: Quaternion, preA: Quaternion, postB: Quaternion, weight: number): Quaternion;
  sphericalCubicInterpolateInTime(b: Quaternion, preA: Quaternion, postB: Quaternion, weight: number, bT: number, preAT: number, postBT: number): Quaternion;
  getEuler(order?: number): Vector3;
  getAxis(): Vector3;
  getAngle(): number;
}

export declare namespace Quaternion {
  function fromEuler(euler: Vector3): Quaternion;
}

export class Plane {
  readonly __godotType = "Plane";

  constructor(
    public readonly normal: Vector3,
    public readonly d: number,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Plane";
    readonly normal: ReturnType<Vector3["toGodotVariant"]>;
    readonly d: number;
  } {
    return { __godotType: "Plane", normal: this.normal.toGodotVariant(), d: this.d };
  }
}

export interface Plane {
  normalized(): Plane;
  getCenter(): Vector3;
  isEqualApprox(toPlane: Plane): boolean;
  isFinite(): boolean;
  isPointOver(point: Vector3): boolean;
  distanceTo(point: Vector3): number;
  hasPoint(point: Vector3, tolerance?: number): boolean;
  project(point: Vector3): Vector3;
  intersect3(b: Plane, c: Plane): GodotVariant;
  intersectsRay(from: Vector3, dir: Vector3): GodotVariant;
  intersectsSegment(from: Vector3, to: Vector3): GodotVariant;
}

export class Basis {
  readonly __godotType = "Basis";

  constructor(
    public readonly x: Vector3,
    public readonly y: Vector3,
    public readonly z: Vector3,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Basis";
    readonly x: ReturnType<Vector3["toGodotVariant"]>;
    readonly y: ReturnType<Vector3["toGodotVariant"]>;
    readonly z: ReturnType<Vector3["toGodotVariant"]>;
  } {
    return { __godotType: "Basis", x: this.x.toGodotVariant(), y: this.y.toGodotVariant(), z: this.z.toGodotVariant() };
  }
}

export interface Basis {
  inverse(): Basis;
  transposed(): Basis;
  orthonormalized(): Basis;
  determinant(): number;
  rotated(axis: Vector3, angle: number): Basis;
  scaled(scale: Vector3): Basis;
  scaledLocal(scale: Vector3): Basis;
  getScale(): Vector3;
  getEuler(order?: number): Vector3;
  tdotx(with_: Vector3): number;
  tdoty(with_: Vector3): number;
  tdotz(with_: Vector3): number;
  slerp(to: Basis, weight: number): Basis;
  isConformal(): boolean;
  isEqualApprox(b: Basis): boolean;
  isFinite(): boolean;
  getRotationQuaternion(): Quaternion;
}

export declare namespace Basis {
  function lookingAt(target: Vector3, up?: Vector3, useModelFront?: boolean): Basis;
  function fromScale(scale: Vector3): Basis;
  function fromEuler(euler: Vector3, order?: number): Basis;
}

export class Transform2D {
  readonly __godotType = "Transform2D";

  constructor(
    public readonly x: Vector2,
    public readonly y: Vector2,
    public readonly origin: Vector2,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Transform2D";
    readonly x: ReturnType<Vector2["toGodotVariant"]>;
    readonly y: ReturnType<Vector2["toGodotVariant"]>;
    readonly origin: ReturnType<Vector2["toGodotVariant"]>;
  } {
    return {
      __godotType: "Transform2D",
      x: this.x.toGodotVariant(),
      y: this.y.toGodotVariant(),
      origin: this.origin.toGodotVariant(),
    };
  }
}

export interface Transform2D {
  inverse(): Transform2D;
  affineInverse(): Transform2D;
  getRotation(): number;
  getOrigin(): Vector2;
  getScale(): Vector2;
  getSkew(): number;
  orthonormalized(): Transform2D;
  rotated(angle: number): Transform2D;
  rotatedLocal(angle: number): Transform2D;
  scaled(scale: Vector2): Transform2D;
  scaledLocal(scale: Vector2): Transform2D;
  translated(offset: Vector2): Transform2D;
  translatedLocal(offset: Vector2): Transform2D;
  determinant(): number;
  basisXform(v: Vector2): Vector2;
  basisXformInv(v: Vector2): Vector2;
  interpolateWith(xform: Transform2D, weight: number): Transform2D;
  isConformal(): boolean;
  isEqualApprox(xform: Transform2D): boolean;
  isFinite(): boolean;
  lookingAt(target?: Vector2): Transform2D;
}

export class Transform3D {
  readonly __godotType = "Transform3D";

  constructor(
    public readonly basis: Basis,
    public readonly origin: Vector3,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Transform3D";
    readonly basis: ReturnType<Basis["toGodotVariant"]>;
    readonly origin: ReturnType<Vector3["toGodotVariant"]>;
  } {
    return { __godotType: "Transform3D", basis: this.basis.toGodotVariant(), origin: this.origin.toGodotVariant() };
  }
}

export interface Transform3D {
  inverse(): Transform3D;
  affineInverse(): Transform3D;
  orthonormalized(): Transform3D;
  rotated(axis: Vector3, angle: number): Transform3D;
  rotatedLocal(axis: Vector3, angle: number): Transform3D;
  scaled(scale: Vector3): Transform3D;
  scaledLocal(scale: Vector3): Transform3D;
  translated(offset: Vector3): Transform3D;
  translatedLocal(offset: Vector3): Transform3D;
  lookingAt(target: Vector3, up?: Vector3, useModelFront?: boolean): Transform3D;
  interpolateWith(xform: Transform3D, weight: number): Transform3D;
  isConformal(): boolean;
  isEqualApprox(xform: Transform3D): boolean;
  isFinite(): boolean;
}

export class Projection {
  readonly __godotType = "Projection";

  constructor(
    public readonly x: Vector4,
    public readonly y: Vector4,
    public readonly z: Vector4,
    public readonly w: Vector4,
  ) {}

  toGodotVariant(): {
    readonly __godotType: "Projection";
    readonly x: ReturnType<Vector4["toGodotVariant"]>;
    readonly y: ReturnType<Vector4["toGodotVariant"]>;
    readonly z: ReturnType<Vector4["toGodotVariant"]>;
    readonly w: ReturnType<Vector4["toGodotVariant"]>;
  } {
    return {
      __godotType: "Projection",
      x: this.x.toGodotVariant(),
      y: this.y.toGodotVariant(),
      z: this.z.toGodotVariant(),
      w: this.w.toGodotVariant(),
    };
  }
}

export interface Projection {
  determinant(): number;
  perspectiveZnearAdjusted(newZnear: number): Projection;
  getProjectionPlane(plane: number): Plane;
  flippedY(): Projection;
  jitterOffseted(offset: Vector2): Projection;
  getZFar(): number;
  getZNear(): number;
  getAspect(): number;
  getFov(): number;
  isOrthogonal(): boolean;
  getViewportHalfExtents(): Vector2;
  getFarPlaneHalfExtents(): Vector2;
  inverse(): Projection;
  getPixelsPerMeter(forPixelWidth: number): number;
  getLodMultiplier(): number;
}

export declare namespace Projection {
  function createDepthCorrection(flipY: boolean): Projection;
  function createLightAtlasRect(rect: Rect2): Projection;
  function createPerspective(fovy: number, aspect: number, zNear: number, zFar: number, flipFov?: boolean): Projection;
  function createPerspectiveHmd(fovy: number, aspect: number, zNear: number, zFar: number, flipFov: boolean, eye: number, intraocularDist: number, convergenceDist: number): Projection;
  function createForHmd(eye: number, aspect: number, intraocularDist: number, displayWidth: number, displayToLens: number, oversample: number, zNear: number, zFar: number): Projection;
  function createOrthogonal(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): Projection;
  function createOrthogonalAspect(size: number, aspect: number, zNear: number, zFar: number, flipFov?: boolean): Projection;
  function createFrustum(left: number, right: number, bottom: number, top: number, zNear: number, zFar: number): Projection;
  function createFrustumAspect(size: number, aspect: number, offset: Vector2, zNear: number, zFar: number, flipFov?: boolean): Projection;
  function createFitAabb(aabb: AABB): Projection;
  function getFovy(fovx: number, aspect: number): number;
}

const NATIVE_VALUE_PROTOTYPES_PROPERTY = "__godottsxNativeValuePrototypesV1";
const nativeValuePrototypes = Object.fromEntries([
  Vector2,
  Vector2i,
  Vector3,
  Vector3i,
  Vector4,
  Vector4i,
  Color,
  Rect2,
  Rect2i,
  AABB,
  Quaternion,
  Plane,
  Basis,
  Transform2D,
  Transform3D,
  Projection,
].map((ctor) => [ctor.name, ctor.prototype]));

const enum NativeValueSlot {
  Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Color, Rect2,
  Rect2i, AABB, Quaternion, Plane, Basis, Transform2D, Transform3D, Projection,
}

// 原生侧为每个上下文单独创建暂存区。返回对象只保存普通字段，不持有暂存区。
function bindNativeValueReturn(s: Float64Array) {
  const p = nativeValuePrototypes;
  // 固定每处创建时的原型。原生值先写类型标记，再按 Godot 分量顺序写自有字段。
  function vec2(x: number, y: number): Vector2 {
    const value = Object.create(p.Vector2);
    value.__godotType = "Vector2";
    value.x = x;
    value.y = y;
    return value;
  }
  function vec2i(x: number, y: number): Vector2i {
    const value = Object.create(p.Vector2i);
    value.__godotType = "Vector2i";
    value.x = x;
    value.y = y;
    return value;
  }
  function vec3(x: number, y: number, z: number): Vector3 {
    const value = Object.create(p.Vector3);
    value.__godotType = "Vector3";
    value.x = x;
    value.y = y;
    value.z = z;
    return value;
  }
  function vec4(x: number, y: number, z: number, w: number): Vector4 {
    const value = Object.create(p.Vector4);
    value.__godotType = "Vector4";
    value.x = x;
    value.y = y;
    value.z = z;
    value.w = w;
    return value;
  }
  function basis(x: Vector3, y: Vector3, z: Vector3): Basis {
    const value = Object.create(p.Basis);
    value.__godotType = "Basis";
    value.x = x;
    value.y = y;
    value.z = z;
    return value;
  }

  // 编号对应 V8NativeValuePrototype。先读完分量，再创建任一子对象。
  return function materializeNativeValue(slot: number): object {
    const a = s[0], b = s[1], c = s[2], d = s[3];
    switch (slot) {
      case NativeValueSlot.Vector2: return vec2(a, b);
      case NativeValueSlot.Vector2i: return vec2i(a, b);
      case NativeValueSlot.Vector3: return vec3(a, b, c);
      case NativeValueSlot.Vector3i: {
        const value = Object.create(p.Vector3i);
        value.__godotType = "Vector3i";
        value.x = a;
        value.y = b;
        value.z = c;
        return value;
      }
      case NativeValueSlot.Vector4: return vec4(a, b, c, d);
      case NativeValueSlot.Vector4i: {
        const value = Object.create(p.Vector4i);
        value.__godotType = "Vector4i";
        value.x = a;
        value.y = b;
        value.z = c;
        value.w = d;
        return value;
      }
      case NativeValueSlot.Color: {
        const value = Object.create(p.Color);
        value.__godotType = "Color";
        value.r = a;
        value.g = b;
        value.b = c;
        value.a = d;
        return value;
      }
      case NativeValueSlot.Rect2: {
        const value = Object.create(p.Rect2);
        value.__godotType = "Rect2";
        value.position = vec2(a, b);
        value.size = vec2(c, d);
        return value;
      }
      case NativeValueSlot.Rect2i: {
        const value = Object.create(p.Rect2i);
        value.__godotType = "Rect2i";
        value.position = vec2i(a, b);
        value.size = vec2i(c, d);
        return value;
      }
      case NativeValueSlot.Quaternion: {
        const value = Object.create(p.Quaternion);
        value.__godotType = "Quaternion";
        value.x = a;
        value.y = b;
        value.z = c;
        value.w = d;
        return value;
      }
      case NativeValueSlot.Plane: {
        const value = Object.create(p.Plane);
        value.__godotType = "Plane";
        value.normal = vec3(a, b, c);
        value.d = d;
        return value;
      }
    }
    const e = s[4], f = s[5], g = s[6], h = s[7], i = s[8];
    switch (slot) {
      case NativeValueSlot.AABB: {
        const value = Object.create(p.AABB);
        value.__godotType = "AABB";
        value.position = vec3(a, b, c);
        value.size = vec3(d, e, f);
        return value;
      }
      case NativeValueSlot.Basis: return basis(vec3(a, b, c), vec3(d, e, f), vec3(g, h, i));
      case NativeValueSlot.Transform2D: {
        const value = Object.create(p.Transform2D);
        value.__godotType = "Transform2D";
        value.x = vec2(a, b);
        value.y = vec2(c, d);
        value.origin = vec2(e, f);
        return value;
      }
    }
    const j = s[9], k = s[10], l = s[11];
    if (slot === NativeValueSlot.Transform3D) {
      const value = Object.create(p.Transform3D);
      value.__godotType = "Transform3D";
      value.basis = basis(vec3(a, b, c), vec3(d, e, f), vec3(g, h, i));
      value.origin = vec3(j, k, l);
      return value;
    }
    if (slot === NativeValueSlot.Projection) {
      const m = s[12], n = s[13], o = s[14], w = s[15];
      const value = Object.create(p.Projection);
      value.__godotType = "Projection";
      value.x = vec4(a, b, c, d);
      value.y = vec4(e, f, g, h);
      value.z = vec4(i, j, k, l);
      value.w = vec4(m, n, o, w);
      return value;
    }
    throw new RangeError("Unknown native value return type");
  };
}

Object.defineProperty(nativeValuePrototypes, "_bindReturn", { value: bindNativeValueReturn });
Object.freeze(nativeValuePrototypes);

const nativeValuePrototypeDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  NATIVE_VALUE_PROTOTYPES_PROPERTY,
);
if (nativeValuePrototypeDescriptor === undefined) {
  Object.defineProperty(globalThis, NATIVE_VALUE_PROTOTYPES_PROPERTY, {
    value: nativeValuePrototypes,
    writable: false,
    configurable: false,
    enumerable: false,
  });
} else if (
  nativeValuePrototypeDescriptor.value !== nativeValuePrototypes &&
  (nativeValuePrototypeDescriptor.writable !== false ||
    nativeValuePrototypeDescriptor.configurable !== false ||
    nativeValuePrototypeDescriptor.enumerable !== false ||
    typeof nativeValuePrototypeDescriptor.value !== "object" ||
    nativeValuePrototypeDescriptor.value === null ||
    !Object.entries(nativeValuePrototypes).every(
      ([name, prototype]) => nativeValuePrototypeDescriptor.value[name] === prototype,
    ))
) {
  throw new Error("JSB_NATIVE_VALUE_PROTOTYPE_REGISTRY_INVALID: primitive prototype registry 不可用。");
}

const verifiedDirectNativePrototypes = new WeakSet<object>();
let hotDirectProto0: object | null = null;
let hotDirectProto1: object | null = null;
let hotDirectProto2: object | null = null;
let hotDirectProto3: object | null = null;
let hotDirectProto4: object | null = null;
let hotDirectProto5: object | null = null;
let hotDirectProto6: object | null = null;
let hotDirectProto7: object | null = null;
let nextHotDirectProtoSlot = 0;

function rememberDirectNativeProto(proto: object): void {
  if (proto instanceof TypedGodotObject) {
    return;
  }
  verifiedDirectNativePrototypes.add(proto);
  if (
    proto === hotDirectProto0 ||
    proto === hotDirectProto1 ||
    proto === hotDirectProto2 ||
    proto === hotDirectProto3 ||
    proto === hotDirectProto4 ||
    proto === hotDirectProto5 ||
    proto === hotDirectProto6 ||
    proto === hotDirectProto7
  ) {
    return;
  }
  const slot = nextHotDirectProtoSlot;
  nextHotDirectProtoSlot = (slot + 1) & 7;
  if (slot === 0) hotDirectProto0 = proto;
  else if (slot === 1) hotDirectProto1 = proto;
  else if (slot === 2) hotDirectProto2 = proto;
  else if (slot === 3) hotDirectProto3 = proto;
  else if (slot === 4) hotDirectProto4 = proto;
  else if (slot === 5) hotDirectProto5 = proto;
  else if (slot === 6) hotDirectProto6 = proto;
  else hotDirectProto7 = proto;
}

function isKnownDirectNativeProto(proto: object): boolean {
  return (
    proto === hotDirectProto0 ||
    proto === hotDirectProto1 ||
    proto === hotDirectProto2 ||
    proto === hotDirectProto3 ||
    proto === hotDirectProto4 ||
    proto === hotDirectProto5 ||
    proto === hotDirectProto6 ||
    proto === hotDirectProto7 ||
    verifiedDirectNativePrototypes.has(proto)
  );
}

const getObjectProto = Object.getPrototypeOf;
const objectHasOwn: (target: object, key: PropertyKey) => boolean =
  (Object as unknown as { hasOwn?: (target: object, key: PropertyKey) => boolean }).hasOwn ??
  (Function.prototype.call.bind(Object.prototype.hasOwnProperty) as (target: object, key: PropertyKey) => boolean);

export function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  if (value === null || typeof value !== "object") return false;
  const proto = getObjectProto(value);
  if (proto !== null && isKnownDirectNativeProto(proto)) {
    return true;
  }
  if (Array.isArray(value)) return false;
  const hasCall = typeof (value as { call?: unknown }).call === "function";
  if (
    hasCall &&
    proto !== null &&
    proto !== Object.prototype &&
    typeof (value as { getInstanceId?: unknown }).getInstanceId === "function" &&
    !objectHasOwn(value, "call") &&
    !objectHasOwn(value, "getInstanceId")
  ) {
    rememberDirectNativeProto(proto);
  }
  return hasCall;
}

export function isDirectNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  if (value === null || typeof value !== "object") return false;
  const proto = getObjectProto(value);
  if (proto !== null && isKnownDirectNativeProto(proto)) {
    return true;
  }
  const ok =
    typeof (value as { call?: unknown }).call === "function" &&
    typeof (value as { getInstanceId?: unknown }).getInstanceId === "function";
  if (
    ok &&
    proto !== null &&
    proto !== Object.prototype &&
    !objectHasOwn(value, "call") &&
    !objectHasOwn(value, "getInstanceId")
  ) {
    rememberDirectNativeProto(proto);
  }
  return ok;
}

function isGodotVariantRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function hasGodotVariantEncoder(value: unknown): value is { toGodotVariant(): GodotVariant } {
  return value !== null && typeof value === "object" && typeof (value as { toGodotVariant?: unknown }).toGodotVariant === "function";
}

export function normalizeTypedSignalVector2(value: GodotVariant): GodotVariant {
  if (value instanceof Vector2) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2") {
    return value;
  }
  if (typeof value.x !== "number" || typeof value.y !== "number") {
    return value;
  }
  return new Vector2(value.x, value.y);
}

export function normalizeTypedSignalVector3(value: GodotVariant): GodotVariant {
  if (value instanceof Vector3) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3") {
    return value;
  }
  if (typeof value.x !== "number" || typeof value.y !== "number" || typeof value.z !== "number") {
    return value;
  }
  return new Vector3(value.x, value.y, value.z);
}

export function normalizeTypedSignalColor(value: GodotVariant): GodotVariant {
  if (value instanceof Color) {
    return value;
  }
  if (!isGodotVariantRecord(value) || value.__godotType !== "Color") {
    return value;
  }
  if (typeof value.r !== "number" || typeof value.g !== "number" || typeof value.b !== "number") {
    return value;
  }
  return new Color(value.r, value.g, value.b, typeof value.a === "number" ? value.a : 1);
}

function isTypedBuiltinValue(value: unknown): boolean {
  return value instanceof Vector2 ||
    value instanceof Vector2i ||
    value instanceof Vector3 ||
    value instanceof Vector3i ||
    value instanceof Vector4 ||
    value instanceof Vector4i ||
    value instanceof Color ||
    value instanceof Rect2 ||
    value instanceof Rect2i ||
    value instanceof AABB ||
    value instanceof Quaternion ||
    value instanceof Plane ||
    value instanceof Basis ||
    value instanceof Transform2D ||
    value instanceof Transform3D ||
    value instanceof Projection;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeBuiltinVector2(value: unknown): Vector2 | undefined {
  if (value instanceof Vector2) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) ? new Vector2(value.x, value.y) : undefined;
}

function normalizeBuiltinVector2i(value: unknown): Vector2i | undefined {
  if (value instanceof Vector2i) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2i") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) ? new Vector2i(value.x, value.y) : undefined;
}

function normalizeBuiltinVector3(value: unknown): Vector3 | undefined {
  if (value instanceof Vector3) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z)
    ? new Vector3(value.x, value.y, value.z)
    : undefined;
}

function normalizeBuiltinVector3i(value: unknown): Vector3i | undefined {
  if (value instanceof Vector3i) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3i") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z)
    ? new Vector3i(value.x, value.y, value.z)
    : undefined;
}

function normalizeBuiltinVector4(value: unknown): Vector4 | undefined {
  if (value instanceof Vector4) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector4") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
    ? new Vector4(value.x, value.y, value.z, value.w)
    : undefined;
}

function normalizeBuiltinVector4i(value: unknown): Vector4i | undefined {
  if (value instanceof Vector4i) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Vector4i") return undefined;
  return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
    ? new Vector4i(value.x, value.y, value.z, value.w)
    : undefined;
}

function normalizeBuiltinColor(value: unknown): Color | undefined {
  if (value instanceof Color) return value;
  if (!isGodotVariantRecord(value) || value.__godotType !== "Color") return undefined;
  return finiteNumber(value.r) && finiteNumber(value.g) && finiteNumber(value.b)
    ? new Color(value.r, value.g, value.b, finiteNumber(value.a) ? value.a : 1)
    : undefined;
}

function normalizeTypedBuiltinVariant(value: GodotVariant): GodotVariant {
  if (isTypedBuiltinValue(value)) {
    return value;
  }

  const vector2 = normalizeBuiltinVector2(value);
  if (vector2) return vector2;
  const vector2i = normalizeBuiltinVector2i(value);
  if (vector2i) return vector2i;
  const vector3 = normalizeBuiltinVector3(value);
  if (vector3) return vector3;
  const vector3i = normalizeBuiltinVector3i(value);
  if (vector3i) return vector3i;
  const vector4 = normalizeBuiltinVector4(value);
  if (vector4) return vector4;
  const vector4i = normalizeBuiltinVector4i(value);
  if (vector4i) return vector4i;
  const color = normalizeBuiltinColor(value);
  if (color) return color;

  if (!isGodotVariantRecord(value)) {
    return value;
  }

  if (value.__godotType === "Rect2") {
    const position = normalizeBuiltinVector2(value.position);
    const size = normalizeBuiltinVector2(value.size);
    return position && size ? new Rect2(position, size) : value;
  }
  if (value.__godotType === "Rect2i") {
    const position = normalizeBuiltinVector2i(value.position);
    const size = normalizeBuiltinVector2i(value.size);
    return position && size ? new Rect2i(position, size) : value;
  }
  if (value.__godotType === "AABB") {
    const position = normalizeBuiltinVector3(value.position);
    const size = normalizeBuiltinVector3(value.size);
    return position && size ? new AABB(position, size) : value;
  }
  if (value.__godotType === "Quaternion") {
    return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
      ? new Quaternion(value.x, value.y, value.z, value.w)
      : value;
  }
  if (value.__godotType === "Plane") {
    const normal = normalizeBuiltinVector3(value.normal);
    return normal && finiteNumber(value.d) ? new Plane(normal, value.d) : value;
  }
  if (value.__godotType === "Basis") {
    const x = normalizeBuiltinVector3(value.x);
    const y = normalizeBuiltinVector3(value.y);
    const z = normalizeBuiltinVector3(value.z);
    return x && y && z ? new Basis(x, y, z) : value;
  }
  if (value.__godotType === "Transform2D") {
    const x = normalizeBuiltinVector2(value.x);
    const y = normalizeBuiltinVector2(value.y);
    const origin = normalizeBuiltinVector2(value.origin);
    return x && y && origin ? new Transform2D(x, y, origin) : value;
  }
  if (value.__godotType === "Transform3D") {
    const basisValue = normalizeTypedBuiltinVariant(value.basis);
    const origin = normalizeBuiltinVector3(value.origin);
    return basisValue instanceof Basis && origin ? new Transform3D(basisValue, origin) : value;
  }
  if (value.__godotType === "Projection") {
    const x = normalizeBuiltinVector4(value.x);
    const y = normalizeBuiltinVector4(value.y);
    const z = normalizeBuiltinVector4(value.z);
    const w = normalizeBuiltinVector4(value.w);
    return x && y && z && w ? new Projection(x, y, z, w) : value;
  }

  return value;
}

export function wrapTypedGodotObject<T extends TypedGodotObject>(
  ctor: TypedGodotObjectConstructor<T>,
  value: GodotVariant,
): T {
  if (value !== null && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (
      proto !== null &&
      isKnownDirectNativeProto(proto) &&
      isGlobalDirectNativeObjectModeEnabled()
    ) {
      return value as unknown as T;
    }
    if (
      isGlobalDirectNativeObjectModeEnabled() &&
      isDirectNativeTypedGodotObject(value)
    ) {
      return value as unknown as T;
    }
  }
  const runtimeCtor = ctor as unknown as Function;
  if (value instanceof runtimeCtor) {
    return value as T;
  }
  if (isNativeTypedGodotObject(value)) {
    return constructTypedGodotObject(ctor, value);
  }
  throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
}

function normalizeTypedSignalPayloadValue(
  value: GodotVariant,
  wrapObject: (ctor: TypedGodotObjectConstructor<TypedGodotObject>, value: GodotVariant) => TypedGodotObject,
  normalizedContainers: WeakMap<object, GodotVariant>,
): GodotVariant {
  if (isTypedBuiltinValue(value) || value instanceof TypedGodotObject) {
    return value;
  }
  if (isNativeTypedGodotObject(value)) {
    return value;
  }

  const builtinValue = normalizeTypedBuiltinVariant(value);
  if (builtinValue !== value) {
    return builtinValue;
  }

  if (Array.isArray(value)) {
    const cached = normalizedContainers.get(value);
    if (cached !== undefined) {
      return cached;
    }
    const normalized: GodotVariant[] = [];
    normalizedContainers.set(value, normalized);
    let changed = false;
    for (const item of value) {
      const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
      changed = changed || next !== item;
      normalized.push(next);
    }
    if (!changed) {
      normalizedContainers.set(value, value);
    }
    return changed ? normalized : value;
  }

  if (isGodotVariantRecord(value)) {
    const cached = normalizedContainers.get(value);
    if (cached !== undefined) {
      return cached;
    }
    const normalized: Record<string, GodotVariant> = {};
    normalizedContainers.set(value, normalized);
    let changed = false;
    for (const [key, item] of Object.entries(value)) {
      const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
      changed = changed || next !== item;
      normalized[key] = next;
    }
    if (!changed) {
      normalizedContainers.set(value, value);
    }
    return changed ? normalized : value;
  }

  return value;
}

interface StableTypedSignalCallbackEntry {
  readonly callbackId: string;
  readonly callbackIdentityId: number;
  readonly signalId: number;
}

interface StableTypedSignalCallbackRecord {
  readonly entriesByTarget: WeakMap<object, Map<number, StableTypedSignalCallbackEntry>>;
}

interface RegisteredTypedSignalCallback {
  readonly callback: TypedSignalCallback;
}

interface StableTypedSignalTargetRegistration {
  readonly entries: Set<StableTypedSignalCallbackEntry>;
}

const typedSignalCallbacks = new Map<string, RegisteredTypedSignalCallback>();
const stableTypedSignalCallbackRecords = new WeakMap<TypedSignalCallback, StableTypedSignalCallbackRecord>();
const stableTypedSignalCallbackEntriesByTarget = new WeakMap<object, StableTypedSignalTargetRegistration>();
let nextTypedSignalCallbackId = 1;
function wrapTypedSignalCallback(
  callback: TypedSignalCallback,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): TypedSignalCallback {
  if (!argumentNormalizers?.some((normalizer) => typeof normalizer === "function")) {
    return callback;
  }
  return (...args: readonly GodotVariant[]) => {
    const normalizedArgs = args.map((arg, index) => {
      const normalizer = argumentNormalizers[index];
      return typeof normalizer === "function" ? normalizer(arg) : arg;
    });
    return callback(...normalizedArgs);
  };
}

export function registerTypedSignalCallback(
  callback: TypedSignalCallback,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): string {
  if (typeof callback !== "function") {
    throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a function.");
  }
  const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
  typedSignalCallbacks.set(callbackId, {
    callback: wrapTypedSignalCallback(callback, argumentNormalizers),
  });
  return callbackId;
}

export function unregisterTypedSignalCallback(callbackId: string): boolean {
  return typedSignalCallbacks.delete(callbackId);
}

export function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean {
  const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
  const registered = typedSignalCallbacks.get(callbackId);
  if (!registered) {
    return false;
  }
  const args = Array.isArray(payload.args) ? payload.args : [];
  registered.callback(...args);
  return true;
}

function toTypedSignalCallbackId(
  callback: string | TypedSignalCallback,
  target: NativeTypedGodotObject,
  signalId: number,
  argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
): string {
  if (typeof callback === "string") {
    return callback;
  }
  if (typeof callback !== "function") {
    throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a callbackId string or function.");
  }
  let record = stableTypedSignalCallbackRecords.get(callback);
  if (!record) {
    record = { entriesByTarget: new WeakMap<object, Map<number, StableTypedSignalCallbackEntry>>() };
    stableTypedSignalCallbackRecords.set(callback, record);
  }
  let entriesByIdentity = record.entriesByTarget.get(target);
  if (!entriesByIdentity) {
    entriesByIdentity = new Map<number, StableTypedSignalCallbackEntry>();
    record.entriesByTarget.set(target, entriesByIdentity);
  }
  const callbackIdentityId = typedSignalCallbackIdentity(signalId);
  const existing = entriesByIdentity.get(callbackIdentityId);
  if (existing) {
    if (!typedSignalCallbacks.has(existing.callbackId)) {
      typedSignalCallbacks.set(existing.callbackId, {
        callback: wrapTypedSignalCallback(callback, argumentNormalizers),
      });
    }
    return existing.callbackId;
  }
  const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
  const entry = { callbackId, callbackIdentityId, signalId };
  entriesByIdentity.set(callbackIdentityId, entry);
  let targetRegistration = stableTypedSignalCallbackEntriesByTarget.get(target);
  if (!targetRegistration) {
    targetRegistration = {
      entries: new Set<StableTypedSignalCallbackEntry>(),
    };
    stableTypedSignalCallbackEntriesByTarget.set(target, targetRegistration);
  }
  targetRegistration.entries.add(entry);
  typedSignalCallbacks.set(callbackId, {
    callback: wrapTypedSignalCallback(callback, argumentNormalizers),
  });
  return callbackId;
}

function typedSignalCallbackIdentity(signalId: number): number {
  const identity = (GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS as Readonly<Record<number, number>>)[signalId];
  return Number.isSafeInteger(identity) && identity > 0 ? identity : signalId;
}

function deactivateStableTypedSignalCallback(
  callback: TypedSignalCallback,
  target: NativeTypedGodotObject,
  signalId: number,
): void {
  const entry = stableTypedSignalCallbackRecords
    .get(callback)
    ?.entriesByTarget
    .get(target)
    ?.get(typedSignalCallbackIdentity(signalId));
  if (entry) typedSignalCallbacks.delete(entry.callbackId);
}

function isStableTypedSignalCallbackActive(
  callback: TypedSignalCallback,
  target: NativeTypedGodotObject,
  signalId: number,
): boolean {
  const entry = stableTypedSignalCallbackRecords
    .get(callback)
    ?.entriesByTarget
    .get(target)
    ?.get(typedSignalCallbackIdentity(signalId));
  return entry !== undefined && typedSignalCallbacks.has(entry.callbackId);
}

function releaseTypedSignalCallbacksForTarget(target: NativeTypedGodotObject): void {
  const registration = stableTypedSignalCallbackEntriesByTarget.get(target);
  if (!registration) return;
  for (const entry of registration.entries) typedSignalCallbacks.delete(entry.callbackId);
  registration.entries.clear();
  stableTypedSignalCallbackEntriesByTarget.delete(target);
}

class TypedSignalLifecycleStateUnknownError extends Error {
  readonly code = "JSB_SIGNAL_LIFECYCLE_STATE_UNKNOWN";

  constructor(
    readonly operation: "connect",
    readonly primaryError: unknown,
    readonly stateQueryError: unknown,
  ) {
    super(`JSB_SIGNAL_LIFECYCLE_STATE_UNKNOWN: ${operation} failed and native commit state could not be queried.`);
    this.name = "TypedSignalLifecycleStateUnknownError";
  }
}

const OBJECT_DISPOSED_ERROR_NODE_BUDGET = 256;
const OBJECT_DISPOSED_ERROR_DEPTH_BUDGET = 64;
const OBJECT_DISPOSED_ERROR_COLLECTION_SLOT_BUDGET = 256;

function readOwnDataProperty(
  target: object,
  property: PropertyKey,
): { readonly found: boolean; readonly value?: unknown } {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(target, property);
    if (descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      return { found: true, value: descriptor.value };
    }
  } catch {
    // Proxies can reject descriptor inspection. Treat that branch as opaque.
  }
  return { found: false };
}

function isObjectDisposedError(error: unknown): boolean {
  const pending: Array<{ readonly value: unknown; readonly depth: number }> = [];
  const visited = new Set<object>();
  let nextPendingIndex = 0;
  let inspectedCollectionSlots = 0;
  const enqueue = (value: unknown, depth: number): void => {
    if (
      depth > OBJECT_DISPOSED_ERROR_DEPTH_BUDGET ||
      pending.length >= OBJECT_DISPOSED_ERROR_NODE_BUDGET
    ) {
      return;
    }
    if (value && typeof value === "object") {
      if (visited.has(value)) return;
      visited.add(value);
    } else if (typeof value !== "string") {
      return;
    }
    pending.push({ value, depth });
  };
  enqueue(error, 0);

  while (nextPendingIndex < pending.length) {
    const current = pending[nextPendingIndex];
    nextPendingIndex += 1;
    if (typeof current.value === "string") {
      if (current.value.includes("JSB_OBJECT_DISPOSED")) return true;
      continue;
    }
    if (!current.value || typeof current.value !== "object") continue;

    for (const property of ["code", "errorCode", "message"] as const) {
      const field = readOwnDataProperty(current.value, property);
      if (
        field.found &&
        typeof field.value === "string" &&
        field.value.includes("JSB_OBJECT_DISPOSED")
      ) {
        return true;
      }
    }

    if (current.depth >= OBJECT_DISPOSED_ERROR_DEPTH_BUDGET) continue;
    const childDepth = current.depth + 1;
    for (const property of ["primaryError", "stateQueryError"] as const) {
      const child = readOwnDataProperty(current.value, property);
      if (child.found) enqueue(child.value, childDepth);
    }
    for (const property of ["rollbackErrors", "errors"] as const) {
      const collection = readOwnDataProperty(current.value, property);
      if (!collection.found) continue;
      let isArray = false;
      try {
        isArray = Array.isArray(collection.value);
      } catch {
        continue;
      }
      if (!isArray || !collection.value || typeof collection.value !== "object") continue;
      const lengthField = readOwnDataProperty(collection.value, "length");
      const length = typeof lengthField.value === "number" &&
        Number.isSafeInteger(lengthField.value) && lengthField.value >= 0
        ? Math.min(lengthField.value, OBJECT_DISPOSED_ERROR_NODE_BUDGET)
        : 0;
      for (
        let index = 0;
        index < length &&
          inspectedCollectionSlots < OBJECT_DISPOSED_ERROR_COLLECTION_SLOT_BUDGET &&
          pending.length < OBJECT_DISPOSED_ERROR_NODE_BUDGET;
        index += 1
      ) {
        inspectedCollectionSlots += 1;
        const item = readOwnDataProperty(collection.value, index);
        if (item.found) enqueue(item.value, childDepth);
      }
    }
  }
  return false;
}

const NATIVE_VARIANT_PROTOTYPE_MARKER = "__godottsxNativeVariantPrototypeV2";

function isNativeVariantWrapper(value: GodotTypedValue): boolean {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null) return false;
  const marker = Object.getOwnPropertyDescriptor(
    prototype,
    NATIVE_VARIANT_PROTOTYPE_MARKER,
  );
  return marker?.value === true &&
    marker.writable === false &&
    marker.configurable === false &&
    marker.enumerable === false;
}

function normalizeTypedArgument(value: GodotTypedValue): GodotTypedValue {
  if (value instanceof TypedGodotObject) {
    return value.toNativeTypedObject();
  }
  if (isNativeVariantWrapper(value)) {
    return value;
  }
  if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
    return value;
  }
  if (typeof value === "function") {
    return value;
  }
  if (hasGodotVariantEncoder(value)) {
    return value.toGodotVariant();
  }
  return value;
}

export class TypedGodotObject {
  static readonly typedClassId: number = 0;
  readonly typedClassId: number;
  protected readonly bridge: NativeTypedBindingBridge;
  private readonly nativeObject: NativeTypedGodotObject;

  constructor(
    bridge: NativeTypedBindingBridge,
    classId: number,
    nativeObject: NativeTypedGodotObject,
  ) {
    if (!isNativeTypedGodotObject(nativeObject)) {
      throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires native backing.");
    }
    this.bridge = bridge;
    this.typedClassId = classId;
    this.nativeObject = nativeObject;
  }

  protected callTypedMethod(methodId: number, args: readonly GodotTypedValue[] = []): GodotVariant {
    const typedArgs = args.map(normalizeTypedArgument);
    return this.nativeObject.__godottsxCallById(methodId, ...typedArgs);
  }

  protected getDirectNativeObject(): NativeTypedGodotObject | undefined {
    return this.nativeObject;
  }

  protected callDirectTypedMethod(
    methodName: keyof NativeTypedGodotObject & string,
    methodId: number,
    args: readonly GodotTypedValue[] = [],
  ): GodotVariant {
    const typedArgs = args.map(normalizeTypedArgument);
    const direct = (this.nativeObject as unknown as Record<string, unknown>)[methodName];
    if (typeof direct === "function") {
      return direct.apply(this.nativeObject, typedArgs);
    }
    return this.nativeObject.__godottsxCallById(methodId, ...typedArgs);
  }

  protected getTypedProperty(propertyId: number): GodotVariant {
    if (this.nativeObject.getProperty) {
      return this.nativeObject.getProperty(propertyId);
    }
    throw new Error("JSB_METHOD_NOT_BOUND: native typed property getter is not installed.");
  }

  protected getDirectTypedProperty(
    propertyName: keyof NativeTypedGodotObject & string,
    propertyId: number,
  ): GodotVariant {
    if (this.nativeObject && propertyName in this.nativeObject) {
      return (this.nativeObject as unknown as Record<string, GodotVariant>)[propertyName];
    }
    return this.getTypedProperty(propertyId);
  }

  protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant {
    const typedValue = normalizeTypedArgument(value);
    if (this.nativeObject.setProperty) {
      return this.nativeObject.setProperty(propertyId, typedValue);
    }
    throw new Error("JSB_METHOD_NOT_BOUND: native typed property setter is not installed.");
  }

  protected setDirectTypedProperty(
    propertyName: keyof NativeTypedGodotObject & string,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant {
    const typedValue = normalizeTypedArgument(value);
    if (this.nativeObject && propertyName in this.nativeObject) {
      (this.nativeObject as unknown as Record<string, GodotVariant>)[propertyName] = typedValue;
      return undefined;
    }
    return this.setTypedProperty(propertyId, typedValue);
  }

  protected connectTypedSignalById(
    signalId: number,
    callback: string | TypedSignalCallback,
    argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
  ): GodotVariant {
    if (!this.nativeObject.connectSignal) {
      throw new Error("JSB_METHOD_NOT_BOUND: native typed signal connector is not installed.");
    }
    const callbackWasActive = typeof callback === "function" &&
      isStableTypedSignalCallbackActive(callback, this.nativeObject, signalId);
    const callbackId = toTypedSignalCallbackId(callback, this.nativeObject, signalId, argumentNormalizers);
    try {
      return this.nativeObject.connectSignal(signalId, callbackId);
    } catch (error) {
      if (typeof callback === "function" && !callbackWasActive) {
        try {
          if (!this.nativeObject.isSignalConnected) {
            throw new Error(
              "JSB_METHOD_NOT_BOUND: native typed signal connected query is not installed.",
            );
          }
          const connected = this.nativeObject.isSignalConnected(signalId, callbackId);
          if (connected === false) {
            deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
          }
        } catch (stateQueryError) {
          throw new TypedSignalLifecycleStateUnknownError(
            "connect",
            error,
            stateQueryError,
          );
        }
      }
      throw error;
    }
  }

  protected wrapTypedObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: GodotVariant,
  ): T {
    setGodotRuntimeBridge(this.bridge);
    return wrapTypedGodotObject(ctor, value);
  }

  protected isTypedSignalConnectedById(
    signalId: number,
    callback: string | TypedSignalCallback,
    argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[],
  ): boolean {
    if (!this.nativeObject.isSignalConnected) {
      throw new Error("JSB_METHOD_NOT_BOUND: native typed signal connected query is not installed.");
    }
    const callbackWasActive = typeof callback === "function" &&
      isStableTypedSignalCallbackActive(callback, this.nativeObject, signalId);
    const callbackId = toTypedSignalCallbackId(callback, this.nativeObject, signalId, argumentNormalizers);
    try {
      const connected = this.nativeObject.isSignalConnected(signalId, callbackId);
      if (!connected && typeof callback === "function") {
        deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
      }
      return connected;
    } catch (error) {
      if (typeof callback === "function" && !callbackWasActive) {
        deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
      }
      throw error;
    }
  }

  protected normalizeTypedSignalPayload(value: GodotVariant): GodotVariant {
    return normalizeTypedSignalPayloadValue(
      value,
      (ctor, payload) => this.wrapTypedObject(ctor, payload),
      new WeakMap<object, GodotVariant>(),
    );
  }

  toNativeTypedObject(): NativeTypedGodotObject {
    return this.nativeObject;
  }

  free(): void {
    if (this.nativeObject.free) {
      let disposalCommitted = false;
      try {
        this.nativeObject.free();
        disposalCommitted = true;
      } catch (error) {
        disposalCommitted = isObjectDisposedError(error);
        throw error;
      } finally {
        if (disposalCommitted) {
          releaseTypedSignalCallbacksForTarget(this.nativeObject);
        }
      }
      return;
    }
    throw new Error("JSB_METHOD_NOT_BOUND: native typed object free is not installed.");
  }

  toVariant(): NativeTypedGodotObject {
    return this.nativeObject;
  }
}

export interface GlobalTypedGodotNamespace {
  [className: string]: unknown;
  readonly directNativeObjectInstances?: boolean;
  constructObject?(classId: number, className: string): NativeTypedGodotObject;
  callSingletonTypedMethod?(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  callStaticTypedMethod?(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  callUtilityFunction?(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
  callBuiltinMethod?(
    builtinClassId: number,
    methodId: number,
    base: GodotTypedValue,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  callStaticBuiltinMethod?(
    builtinClassId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  createCallableFromFunction?(fn: GodotCallableFunction): GodotVariant;
}

const fastNativeSingletonBridges = new WeakSet<NativeTypedBindingBridge>();
let lastFastSingletonBridge: NativeTypedBindingBridge | undefined;
let fastNativeSingletonNamespace: GlobalTypedGodotNamespace | undefined;
let fastNativeSingletonStockMethod: unknown;
let cachedFastSingletonFn: ((...args: unknown[]) => unknown) | undefined;
let cachedFastSingletonDecline: symbol | undefined;
let cachedFastSingletonHost: FastSingletonNativeHost | undefined;
let localActiveBridge: NativeTypedBindingBridge | undefined;
registerGodotRuntimeBridgeSync((bridge) => {
  localActiveBridge = bridge;
});

function isFastSingletonBridge(bridge: NativeTypedBindingBridge): boolean {
  if (bridge === lastFastSingletonBridge) return true;
  if (fastNativeSingletonBridges.has(bridge)) {
    lastFastSingletonBridge = bridge;
    return true;
  }
  return false;
}

type FastSingletonGlobalScope = {
  __godottsxTypedGodot?: GlobalTypedGodotNamespace;
  __godottsxFastSingletonCall?: (...args: unknown[]) => unknown;
  __godottsxFastSingletonDecline?: symbol;
  __godottsxFastSingletonHost?: FastSingletonNativeHost;
};

const globalSingletonScope = globalThis as FastSingletonGlobalScope;

function resolveFastSingletonCall(
  bridge: NativeTypedBindingBridge,
): ((...args: unknown[]) => unknown) | undefined {
  if (!isFastSingletonBridge(bridge)) return undefined;
  const ns = typeof __godottsxTypedGodot === "object" ? __godottsxTypedGodot : undefined;
  if (
    ns === undefined ||
    ns !== fastNativeSingletonNamespace ||
    fastNativeSingletonNamespace.callSingletonTypedMethod !== fastNativeSingletonStockMethod
  ) {
    return undefined;
  }
  const fn = typeof __godottsxFastSingletonCall === "function" ? __godottsxFastSingletonCall : undefined;
  if (fn === cachedFastSingletonFn && fn !== undefined) {
    return fn;
  }
  if (fn !== undefined) {
    cachedFastSingletonFn = fn;
    cachedFastSingletonDecline =
      typeof __godottsxFastSingletonDecline === "symbol"
        ? __godottsxFastSingletonDecline
        : undefined;
    cachedFastSingletonHost =
      typeof __godottsxFastSingletonHost === "object" && __godottsxFastSingletonHost !== null
        ? __godottsxFastSingletonHost
        : undefined;
    return fn;
  }
  return undefined;
}

function isFastSingletonDirectReady(
  b: NativeTypedBindingBridge | undefined,
  fn: ((...args: unknown[]) => unknown) | undefined,
): boolean {
  return (
    b !== undefined &&
    b === lastFastSingletonBridge &&
    fn !== undefined &&
    typeof __godottsxTypedGodot === "object" &&
    __godottsxTypedGodot === fastNativeSingletonNamespace &&
    fastNativeSingletonNamespace!.callSingletonTypedMethod === fastNativeSingletonStockMethod &&
    typeof __godottsxFastSingletonCall === "function" &&
    __godottsxFastSingletonCall === fn
  );
}

export function callSpeedSingleton0(
  classId: number,
  methodId: number,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = fn!(classId, methodId);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, []);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = resolved(classId, methodId);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, []);
}

export function tryFastSingletonBoolInt1(
  classId: number,
  methodId: number,
  a0: number,
): number {
  const bridge = localActiveBridge ?? getGodotRuntimeBridge();
  if (
    bridge === lastFastSingletonBridge &&
    cachedFastSingletonHost !== undefined &&
    typeof __godottsxTypedGodot === "object" &&
    __godottsxTypedGodot === fastNativeSingletonNamespace &&
    fastNativeSingletonNamespace!.callSingletonTypedMethod === fastNativeSingletonStockMethod
  ) {
    return cachedFastSingletonHost.boolInt1(classId, methodId, a0);
  }
  if (resolveFastSingletonCall(bridge) !== undefined && cachedFastSingletonHost !== undefined) {
    return cachedFastSingletonHost.boolInt1(classId, methodId, a0);
  }
  return -1;
}

export function callSpeedSingleton1(
  classId: number,
  methodId: number,
  a0: GodotTypedValue,
): GodotVariant {
  if (typeof a0 === "number" && (a0 | 0) === a0) {
    const r = tryFastSingletonBoolInt1(classId, methodId, a0);
    if (r >= 0) return r === 1;
  }
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = fn!(classId, methodId, a0);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, [a0]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = resolved(classId, methodId, a0);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
}

export function callSpeedSingleton2(
  classId: number,
  methodId: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = fn!(classId, methodId, a0, a1);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = resolved(classId, methodId, a0, a1);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
}

export function callSpeedSingleton3(
  classId: number,
  methodId: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
  a2: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = fn!(classId, methodId, a0, a1, a2);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = resolved(classId, methodId, a0, a1, a2);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
}

export function callSpeedSingleton4(
  classId: number,
  methodId: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
  a2: GodotTypedValue,
  a3: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = fn!(classId, methodId, a0, a1, a2, a3);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = resolved(classId, methodId, a0, a1, a2, a3);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
}

export function callSpeedSingletonOpt1(
  classId: number,
  methodId: number,
  argCount: number,
  a0: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    const res = argCount <= 0 ? fn!(classId, methodId) : fn!(classId, methodId, a0);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    return b!.callSingletonTypedMethod(classId, methodId, argCount <= 0 ? [] : [a0]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    const res = argCount <= 0 ? resolved(classId, methodId) : resolved(classId, methodId, a0);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  return bridge.callSingletonTypedMethod(classId, methodId, argCount <= 0 ? [] : [a0]);
}

export function callSpeedSingletonOpt2(
  classId: number,
  methodId: number,
  argCount: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    let res: unknown;
    if (argCount <= 0) res = fn!(classId, methodId);
    else if (argCount === 1) res = fn!(classId, methodId, a0);
    else res = fn!(classId, methodId, a0, a1);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    if (argCount <= 0) return b!.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1) return b!.callSingletonTypedMethod(classId, methodId, [a0]);
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    let res: unknown;
    if (argCount <= 0) res = resolved(classId, methodId);
    else if (argCount === 1) res = resolved(classId, methodId, a0);
    else res = resolved(classId, methodId, a0, a1);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  if (argCount <= 0) return bridge.callSingletonTypedMethod(classId, methodId, []);
  if (argCount === 1) return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
}

export function callSpeedSingletonOpt3(
  classId: number,
  methodId: number,
  argCount: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
  a2: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    let res: unknown;
    if (argCount <= 0) res = fn!(classId, methodId);
    else if (argCount === 1) res = fn!(classId, methodId, a0);
    else if (argCount === 2) res = fn!(classId, methodId, a0, a1);
    else res = fn!(classId, methodId, a0, a1, a2);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    if (argCount <= 0) return b!.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1) return b!.callSingletonTypedMethod(classId, methodId, [a0]);
    if (argCount === 2) return b!.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    let res: unknown;
    if (argCount <= 0) res = resolved(classId, methodId);
    else if (argCount === 1) res = resolved(classId, methodId, a0);
    else if (argCount === 2) res = resolved(classId, methodId, a0, a1);
    else res = resolved(classId, methodId, a0, a1, a2);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  if (argCount <= 0) return bridge.callSingletonTypedMethod(classId, methodId, []);
  if (argCount === 1) return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
  if (argCount === 2) return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
}

export function callSpeedSingletonOpt4(
  classId: number,
  methodId: number,
  argCount: number,
  a0: GodotTypedValue,
  a1: GodotTypedValue,
  a2: GodotTypedValue,
  a3: GodotTypedValue,
): GodotVariant {
  const b = localActiveBridge;
  const fn = cachedFastSingletonFn;
  if (isFastSingletonDirectReady(b, fn)) {
    let res: unknown;
    if (argCount <= 0) res = fn!(classId, methodId);
    else if (argCount === 1) res = fn!(classId, methodId, a0);
    else if (argCount === 2) res = fn!(classId, methodId, a0, a1);
    else if (argCount === 3) res = fn!(classId, methodId, a0, a1, a2);
    else res = fn!(classId, methodId, a0, a1, a2, a3);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
    if (argCount <= 0) return b!.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1) return b!.callSingletonTypedMethod(classId, methodId, [a0]);
    if (argCount === 2) return b!.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    if (argCount === 3) return b!.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
    return b!.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
  }
  const bridge = b ?? getGodotRuntimeBridge();
  const resolved = resolveFastSingletonCall(bridge);
  if (resolved !== undefined) {
    let res: unknown;
    if (argCount <= 0) res = resolved(classId, methodId);
    else if (argCount === 1) res = resolved(classId, methodId, a0);
    else if (argCount === 2) res = resolved(classId, methodId, a0, a1);
    else if (argCount === 3) res = resolved(classId, methodId, a0, a1, a2);
    else res = resolved(classId, methodId, a0, a1, a2, a3);
    if (res !== cachedFastSingletonDecline) return res as GodotVariant;
  }
  if (argCount <= 0) return bridge.callSingletonTypedMethod(classId, methodId, []);
  if (argCount === 1) return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
  if (argCount === 2) return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
  if (argCount === 3) return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
  return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
}

export function callSpeedSingleton(
  classId: number,
  methodId: number,
  a0?: GodotTypedValue,
  a1?: GodotTypedValue,
  a2?: GodotTypedValue,
  a3?: GodotTypedValue,
): GodotVariant {
  const bridge = getGodotRuntimeBridge();
  const argc = arguments.length;
  if (argc <= 6) {
    const fn = resolveFastSingletonCall(bridge);
    if (fn !== undefined) {
      let res: unknown;
      if (argc === 2) res = fn(classId, methodId);
      else if (argc === 3) res = fn(classId, methodId, a0);
      else if (argc === 4) res = fn(classId, methodId, a0, a1);
      else if (argc === 5) res = fn(classId, methodId, a0, a1, a2);
      else res = fn(classId, methodId, a0, a1, a2, a3);
      if (res !== cachedFastSingletonDecline) {
        return res as GodotVariant;
      }
    }
  }
  const fallbackArgs: GodotTypedValue[] = [];
  for (let i = 2; i < argc; i += 1) {
    fallbackArgs.push(arguments[i] as GodotTypedValue);
  }
  return bridge.callSingletonTypedMethod(classId, methodId, fallbackArgs);
}

export function callSpeedSingletonVarargs(
  classId: number,
  methodId: number,
  argList: ArrayLike<GodotTypedValue>,
): GodotVariant {
  const bridge = getGodotRuntimeBridge();
  const len = argList.length;
  if (len <= 4) {
    const fn = resolveFastSingletonCall(bridge);
    if (fn !== undefined) {
      let res: unknown;
      if (len === 0) res = fn(classId, methodId);
      else if (len === 1) res = fn(classId, methodId, argList[0]);
      else if (len === 2) res = fn(classId, methodId, argList[0], argList[1]);
      else if (len === 3) res = fn(classId, methodId, argList[0], argList[1], argList[2]);
      else res = fn(classId, methodId, argList[0], argList[1], argList[2], argList[3]);
      if (res !== cachedFastSingletonDecline) {
        return res as GodotVariant;
      }
    }
  }
  const fallbackArgs: GodotTypedValue[] = new Array(len);
  for (let i = 0; i < len; i += 1) {
    fallbackArgs[i] = argList[i];
  }
  return bridge.callSingletonTypedMethod(classId, methodId, fallbackArgs);
}

export function createGlobalTypedBindingBridge(
  globalScope: { __godottsxTypedGodot?: GlobalTypedGodotNamespace } = globalThis as {
    __godottsxTypedGodot?: GlobalTypedGodotNamespace;
  },
): NativeTypedBindingBridge {
  const namespace = globalScope.__godottsxTypedGodot;
  if (!namespace) {
    throw new Error("JSB_METHOD_NOT_BOUND: global __godottsxTypedGodot typed bridge is not installed.");
  }
  const stockSingletonMethod = namespace.callSingletonTypedMethod;
  type NativeTypedConstructor = new () => NativeTypedGodotObject;
  const nativeConstructorCache = new Map<number, NativeTypedConstructor | null>();
  const bridge: NativeTypedBindingBridge = {
    directNativeObjectInstances: namespace.directNativeObjectInstances === true,
    constructObject(classId, className) {
      let directConstructor = nativeConstructorCache.get(classId);
      if (!nativeConstructorCache.has(classId)) {
        const candidate = namespace[className];
        directConstructor = typeof candidate === "function"
          ? candidate as NativeTypedConstructor
          : null;
        nativeConstructorCache.set(classId, directConstructor);
      }
      if (directConstructor !== null && directConstructor !== undefined) {
        return new directConstructor();
      }
      if (typeof namespace.constructObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object constructor is not installed.");
      }
      const object = namespace.constructObject(classId, className);
      if (!isNativeTypedGodotObject(object)) {
        throw new Error("JSB_TYPE_MISMATCH: native typed constructor returned an invalid object wrapper.");
      }
      return object;
    },
    callSingletonTypedMethod(classId, methodId, args) {
      if (typeof namespace.callSingletonTypedMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed singleton method bridge is not installed.");
      }
      if (
        globalScope === globalThis &&
        namespace.callSingletonTypedMethod === stockSingletonMethod &&
        args.length <= 4 &&
        typeof __godottsxFastSingletonCall === "function"
      ) {
        const fn = __godottsxFastSingletonCall;
        const len = args.length;
        let res: unknown;
        if (len === 0) res = fn(classId, methodId);
        else if (len === 1) res = fn(classId, methodId, args[0]);
        else if (len === 2) res = fn(classId, methodId, args[0], args[1]);
        else if (len === 3) res = fn(classId, methodId, args[0], args[1], args[2]);
        else res = fn(classId, methodId, args[0], args[1], args[2], args[3]);
        const declineSym =
          typeof __godottsxFastSingletonDecline === "symbol"
            ? __godottsxFastSingletonDecline
            : undefined;
        if (res !== declineSym) {
          return res as GodotVariant;
        }
      }
      return namespace.callSingletonTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
    },
    callStaticTypedMethod(classId, methodId, args) {
      if (typeof namespace.callStaticTypedMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed static method bridge is not installed.");
      }
      return namespace.callStaticTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
    },
    callUtilityFunction(functionId, args) {
      if (typeof namespace.callUtilityFunction !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed utility function bridge is not installed.");
      }
      return namespace.callUtilityFunction(functionId, args.map(normalizeTypedArgument));
    },
    callBuiltinMethod(builtinClassId, methodId, base, args) {
      if (typeof namespace.callBuiltinMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed builtin method bridge is not installed.");
      }
      return namespace.callBuiltinMethod(
        builtinClassId,
        methodId,
        normalizeTypedArgument(base),
        args.map(normalizeTypedArgument),
      );
    },
    callStaticBuiltinMethod(builtinClassId, methodId, args) {
      if (typeof namespace.callStaticBuiltinMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed static builtin method bridge is not installed.");
      }
      return namespace.callStaticBuiltinMethod(
        builtinClassId,
        methodId,
        args.map(normalizeTypedArgument),
      );
    },
    createCallableFromFunction(fn) {
      if (typeof namespace.createCallableFromFunction !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native callable function factory is not installed.");
      }
      return namespace.createCallableFromFunction(fn);
    },
  };
  if (globalScope === globalThis && typeof stockSingletonMethod === "function") {
    fastNativeSingletonBridges.add(bridge);
    lastFastSingletonBridge = bridge;
    if (bridge.directNativeObjectInstances) {
      lastDirectNativeBridge = bridge;
    }
    fastNativeSingletonNamespace = namespace;
    fastNativeSingletonStockMethod = stockSingletonMethod;
    if (typeof __godottsxFastSingletonCall === "function") {
      cachedFastSingletonFn = __godottsxFastSingletonCall;
      cachedFastSingletonDecline =
        typeof __godottsxFastSingletonDecline === "symbol"
          ? __godottsxFastSingletonDecline
          : undefined;
      cachedFastSingletonHost =
        typeof __godottsxFastSingletonHost === "object" && __godottsxFastSingletonHost !== null
          ? __godottsxFastSingletonHost
          : undefined;
    }
    if (bridge.directNativeObjectInstances) {
      warmTypedApiFastPathsOnce(bridge);
    }
  }
  return bridge;
}

export class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
  readonly directNativeObjectInstances = false;
  private nextObjectIdentity = 1;
  private readonly objectIdentities = new WeakMap<object, number>();
  readonly calls: Array<{
    classId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly propertyGets: Array<{
    classId: number;
    propertyId: number;
  }> = [];
  readonly propertySets: Array<{
    classId: number;
    propertyId: number;
    value: GodotTypedValue;
  }> = [];
  readonly signalConnections: Array<{
    classId: number;
    signalId: number;
    callbackId: string;
  }> = [];
  private readonly activeSignalConnections = new Set<string>();
  readonly singletonCalls: Array<{
    classId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly staticCalls: Array<{
    classId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly utilityCalls: Array<{
    functionId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly builtinCalls: Array<{
    builtinClassId: number;
    methodId: number;
    base: GodotTypedValue;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly staticBuiltinCalls: Array<{
    builtinClassId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly constructedObjects: Array<{
    classId: number;
    className: string;
  }> = [];
  freedObjectCount = 0;

  constructObject(classId: number, className: string): NativeTypedGodotObject {
    const objectIdentity = this.nextObjectIdentity++;
    this.constructedObjects.push({ classId, className });
    let freed = false;
    const object = {
      call: (method: string, ...args: readonly GodotTypedValue[]) =>
        this.#callTypedMethod(classId, GODOT_TYPED_METHOD_IDS["Object.call"], [method, ...args]),
      __godottsxCallById: (methodId: number, ...args: readonly GodotTypedValue[]) =>
        this.#callTypedMethod(classId, methodId, args),
      getProperty: (propertyId: number) => this.#getTypedProperty(classId, propertyId),
      setProperty: (propertyId: number, value: GodotTypedValue) =>
        this.#setTypedProperty(classId, propertyId, value),
      connectSignal: (signalId: number, callbackId: string) =>
        this.#connectTypedSignal(classId, objectIdentity, signalId, callbackId),
      isSignalConnected: (signalId: number, callbackId: string) =>
        this.#isTypedSignalConnected(objectIdentity, signalId, callbackId),
      disconnectSignal: (signalId: number, callbackId: string) =>
        this.#disconnectTypedSignal(objectIdentity, signalId, callbackId),
      free: () => {
        if (freed) return;
        freed = true;
        this.#releaseObjectSignalConnections(objectIdentity);
        releaseTypedSignalCallbacksForTarget(object);
        this.freedObjectCount += 1;
      },
    } as NativeTypedGodotObject;
    this.objectIdentities.set(object, objectIdentity);
    return object;
  }

  #callTypedMethod(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.calls.push({ classId, methodId, args });
    return undefined;
  }

  #getTypedProperty(classId: number, propertyId: number): GodotVariant {
    this.propertyGets.push({ classId, propertyId });
    return undefined;
  }

  #setTypedProperty(
    classId: number,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant {
    this.propertySets.push({ classId, propertyId, value });
    return undefined;
  }

  #connectTypedSignal(
    classId: number,
    objectIdentity: number,
    signalId: number,
    callbackId: string,
  ): GodotVariant {
    const key = this.#signalConnectionKey(objectIdentity, signalId, callbackId);
    if (this.activeSignalConnections.has(key)) {
      return undefined;
    }
    this.activeSignalConnections.add(key);
    this.signalConnections.push({ classId, signalId, callbackId });
    return undefined;
  }

  #isTypedSignalConnected(
    objectIdentity: number,
    signalId: number,
    callbackId: string,
  ): boolean {
    return this.activeSignalConnections.has(this.#signalConnectionKey(objectIdentity, signalId, callbackId));
  }

  #disconnectTypedSignal(
    objectIdentity: number,
    signalId: number,
    callbackId: string,
  ): boolean {
    return this.activeSignalConnections.delete(this.#signalConnectionKey(objectIdentity, signalId, callbackId));
  }

  #signalConnectionKey(
    objectIdentity: number,
    signalId: number,
    callbackId: string,
  ): string {
    return `${objectIdentity}:${typedSignalCallbackIdentity(signalId)}:${callbackId}`;
  }

  #releaseObjectSignalConnections(objectIdentity: number): void {
    const prefix = `${objectIdentity}:`;
    for (const key of this.activeSignalConnections) {
      if (key.startsWith(prefix)) this.activeSignalConnections.delete(key);
    }
  }

  disconnectObjectSignal(
    object: NativeTypedGodotObject,
    signalId: number,
    callbackId: string,
  ): boolean {
    const objectIdentity = this.objectIdentities.get(object);
    if (objectIdentity === undefined) {
      return false;
    }
    return this.#disconnectTypedSignal(objectIdentity, signalId, callbackId);
  }

  callSingletonTypedMethod(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.singletonCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }

  callStaticTypedMethod(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.staticCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }

  callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant {
    this.utilityCalls.push({ functionId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }

  callBuiltinMethod(
    builtinClassId: number,
    methodId: number,
    base: GodotTypedValue,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.builtinCalls.push({
      builtinClassId,
      methodId,
      base: normalizeTypedArgument(base),
      args: args.map(normalizeTypedArgument),
    });
    return undefined;
  }

  callStaticBuiltinMethod(
    builtinClassId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.staticBuiltinCalls.push({
      builtinClassId,
      methodId,
      args: args.map(normalizeTypedArgument),
    });
    return undefined;
  }
}

export function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge {
  return new MemoryTypedBindingBridge();
}

let lastDirectNativeBridge: NativeTypedBindingBridge | null = null;

export class GodotTypedApi {
  private readonly isDirectNative: boolean;

  constructor(readonly bridge: NativeTypedBindingBridge = createGlobalTypedBindingBridge()) {
    this.isDirectNative =
      bridge === lastDirectNativeBridge ? true : bridge.directNativeObjectInstances === true;
    if (localActiveBridge !== bridge) {
      setGodotRuntimeBridge(bridge);
    }
  }

  unwrapObject(
    value: TypedGodotObject | NativeTypedGodotObject,
  ): NativeTypedGodotObject {
    if (value !== null && typeof value === "object") {
      const proto = getObjectProto(value);
      if (proto !== null && isKnownDirectNativeProto(proto)) {
        return value as NativeTypedGodotObject;
      }
    }
    const nativeObject = value instanceof TypedGodotObject
      ? value.toNativeTypedObject()
      : value;
    if (!isNativeTypedGodotObject(nativeObject)) {
      throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires native backing.");
    }
    return nativeObject;
  }

  private wrapObjectSlow<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: TypedGodotObject | NativeTypedGodotObject,
  ): T {
    if (this.isDirectNative && value !== null && typeof value === "object") {
      const proto = getObjectProto(value);
      if (proto !== null) {
        const ok =
          typeof (value as { call?: unknown }).call === "function" &&
          typeof (value as { getInstanceId?: unknown }).getInstanceId === "function";
        if (ok) {
          if (
            proto !== Object.prototype &&
            !objectHasOwn(value, "call") &&
            !objectHasOwn(value, "getInstanceId")
          ) {
            rememberDirectNativeProto(proto);
          }
          return value as unknown as T;
        }
        return constructTypedGodotObject(ctor, this.unwrapObject(value));
      }
      if (isDirectNativeTypedGodotObject(value)) {
        return value as unknown as T;
      }
    }
    return constructTypedGodotObject(ctor, this.unwrapObject(value));
  }

  wrapObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: TypedGodotObject | NativeTypedGodotObject,
  ): T {
    if (localActiveBridge !== this.bridge) {
      setGodotRuntimeBridge(this.bridge);
    }
    let proto: object | null;
    if (
      !this.isDirectNative ||
      value === null ||
      typeof value !== "object" ||
      (proto = getObjectProto(value)) === null ||
      (proto !== hotDirectProto0 &&
        proto !== hotDirectProto1 &&
        proto !== hotDirectProto2 &&
        proto !== hotDirectProto3 &&
        proto !== hotDirectProto4 &&
        proto !== hotDirectProto5 &&
        proto !== hotDirectProto6 &&
        proto !== hotDirectProto7 &&
        !verifiedDirectNativePrototypes.has(proto))
    ) {
      return this.wrapObjectSlow(ctor, value);
    }
    return value as unknown as T;
  }
}

let typedApiFastPathsWarmed = false;

function warmTypedApiFastPathsOnce(bridge: NativeTypedBindingBridge): void {
  if (typedApiFastPathsWarmed || !bridge.directNativeObjectInstances) {
    return;
  }
  typedApiFastPathsWarmed = true;
  const prevBridge = localActiveBridge;
  try {
    new GodotTypedApi(bridge);
    const canWarmSingleton =
      isFastSingletonDirectReady(localActiveBridge, cachedFastSingletonFn) &&
      cachedFastSingletonFn!(0, 0x7ffffffe) === 0;
    for (let i = 0; i < 450; i += 1) {
      new GodotTypedApi(bridge);
      isGlobalDirectNativeObjectModeEnabled();
      isFastSingletonDirectReady(bridge, cachedFastSingletonFn);
      const v = new Vector3(1.5, 2.5, 3.5);
      v.toGodotVariant();
      if (canWarmSingleton) {
        callSpeedSingleton0(0, 0x7ffffffe);
        callSpeedSingleton2(0, 0x7ffffffe, "a", "b");
        callSpeedSingletonOpt1(0, 0x7ffffffe, i & 1, "a");
        callSpeedSingletonOpt2(0, 0x7ffffffe, i % 3, "a", "b");
        callSpeedSingletonOpt3(0, 0x7ffffffe, i & 3, "a", "b", 1);
      }
    }
  } finally {
    if (prevBridge !== undefined && localActiveBridge !== prevBridge) {
      setGodotRuntimeBridge(prevBridge);
    }
  }
}
