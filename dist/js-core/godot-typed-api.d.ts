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
export type GodotTypedValue = null | undefined | boolean | number | bigint | string | Vector2 | Vector3 | Color | TypedGodotObject | NativeTypedGodotObject | GodotVariant;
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
    callBuiltinMethod(builtinClassId: number, methodId: number, base: GodotTypedValue, args: readonly GodotTypedValue[]): GodotVariant;
    callStaticBuiltinMethod(builtinClassId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    createCallableFromFunction?(fn: GodotCallableFunction): GodotVariant;
}
export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
    readonly prototype: T;
    readonly typedClassId: number;
}
export declare class Vector3 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    static readonly ZERO: Vector3;
    static readonly ONE: Vector3;
    static readonly UP: Vector3;
    static readonly DOWN: Vector3;
    static readonly FORWARD: Vector3;
    static readonly BACK: Vector3;
    static readonly LEFT: Vector3;
    static readonly RIGHT: Vector3;
    readonly __godotType = "Vector3";
    constructor(x?: number, y?: number, z?: number);
    add(other: Vector3): Vector3;
    sub(other: Vector3): Vector3;
    mul(other: Vector3 | number): Vector3;
    scale(scalar: number): Vector3;
    div(other: Vector3 | number): Vector3;
    neg(): Vector3;
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector3";
        readonly x: number;
        readonly y: number;
        readonly z: number;
    };
}
export declare class Vector2 {
    readonly x: number;
    readonly y: number;
    static readonly ZERO: Vector2;
    static readonly ONE: Vector2;
    static readonly UP: Vector2;
    static readonly DOWN: Vector2;
    static readonly LEFT: Vector2;
    static readonly RIGHT: Vector2;
    readonly __godotType = "Vector2";
    constructor(x?: number, y?: number);
    add(other: Vector2): Vector2;
    sub(other: Vector2): Vector2;
    mul(other: Vector2 | number): Vector2;
    scale(scalar: number): Vector2;
    div(other: Vector2 | number): Vector2;
    neg(): Vector2;
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector2";
        readonly x: number;
        readonly y: number;
    };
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
export declare class Color {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
    readonly __godotType = "Color";
    constructor(r?: number, g?: number, b?: number, a?: number);
    add(other: Color): Color;
    sub(other: Color): Color;
    mul(other: Color | number): Color;
    scale(scalar: number): Color;
    div(other: Color | number): Color;
    neg(): Color;
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Color";
        readonly r: number;
        readonly g: number;
        readonly b: number;
        readonly a: number;
    };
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
export declare class Vector2i {
    readonly x: number;
    readonly y: number;
    readonly __godotType = "Vector2i";
    constructor(x: number, y: number);
    toArray(): [number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector2i";
        readonly x: number;
        readonly y: number;
    };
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
export declare class Vector3i {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly __godotType = "Vector3i";
    constructor(x: number, y: number, z: number);
    toArray(): [number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector3i";
        readonly x: number;
        readonly y: number;
        readonly z: number;
    };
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
export declare class Vector4 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    static readonly ZERO: Vector4;
    static readonly ONE: Vector4;
    readonly __godotType = "Vector4";
    constructor(x?: number, y?: number, z?: number, w?: number);
    add(other: Vector4): Vector4;
    sub(other: Vector4): Vector4;
    mul(other: Vector4 | number): Vector4;
    scale(scalar: number): Vector4;
    div(other: Vector4 | number): Vector4;
    neg(): Vector4;
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector4";
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly w: number;
    };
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
export declare class Vector4i {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    readonly __godotType = "Vector4i";
    constructor(x: number, y: number, z: number, w: number);
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector4i";
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly w: number;
    };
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
export declare class Rect2 {
    readonly position: Vector2;
    readonly size: Vector2;
    readonly __godotType = "Rect2";
    constructor(position?: Vector2, size?: Vector2);
    toGodotVariant(): {
        readonly __godotType: "Rect2";
        readonly position: ReturnType<Vector2["toGodotVariant"]>;
        readonly size: ReturnType<Vector2["toGodotVariant"]>;
    };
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
export declare class Rect2i {
    readonly position: Vector2i;
    readonly size: Vector2i;
    readonly __godotType = "Rect2i";
    constructor(position: Vector2i, size: Vector2i);
    toGodotVariant(): {
        readonly __godotType: "Rect2i";
        readonly position: ReturnType<Vector2i["toGodotVariant"]>;
        readonly size: ReturnType<Vector2i["toGodotVariant"]>;
    };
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
export declare class AABB {
    readonly position: Vector3;
    readonly size: Vector3;
    readonly __godotType = "AABB";
    constructor(position: Vector3, size: Vector3);
    toGodotVariant(): {
        readonly __godotType: "AABB";
        readonly position: ReturnType<Vector3["toGodotVariant"]>;
        readonly size: ReturnType<Vector3["toGodotVariant"]>;
    };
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
export declare class Quaternion {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    static readonly IDENTITY: Quaternion;
    readonly __godotType = "Quaternion";
    constructor(x?: number, y?: number, z?: number, w?: number);
    add(other: Quaternion): Quaternion;
    sub(other: Quaternion): Quaternion;
    mul(other: Quaternion | number): Quaternion;
    scale(scalar: number): Quaternion;
    div(scalar: number): Quaternion;
    neg(): Quaternion;
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Quaternion";
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly w: number;
    };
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
export declare class Plane {
    readonly normal: Vector3;
    readonly d: number;
    readonly __godotType = "Plane";
    constructor(normal: Vector3, d: number);
    toGodotVariant(): {
        readonly __godotType: "Plane";
        readonly normal: ReturnType<Vector3["toGodotVariant"]>;
        readonly d: number;
    };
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
export declare class Basis {
    readonly x: Vector3;
    readonly y: Vector3;
    readonly z: Vector3;
    readonly __godotType = "Basis";
    constructor(x: Vector3, y: Vector3, z: Vector3);
    toGodotVariant(): {
        readonly __godotType: "Basis";
        readonly x: ReturnType<Vector3["toGodotVariant"]>;
        readonly y: ReturnType<Vector3["toGodotVariant"]>;
        readonly z: ReturnType<Vector3["toGodotVariant"]>;
    };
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
export declare class Transform2D {
    readonly x: Vector2;
    readonly y: Vector2;
    readonly origin: Vector2;
    readonly __godotType = "Transform2D";
    constructor(x: Vector2, y: Vector2, origin: Vector2);
    toGodotVariant(): {
        readonly __godotType: "Transform2D";
        readonly x: ReturnType<Vector2["toGodotVariant"]>;
        readonly y: ReturnType<Vector2["toGodotVariant"]>;
        readonly origin: ReturnType<Vector2["toGodotVariant"]>;
    };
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
export declare class Transform3D {
    readonly basis: Basis;
    readonly origin: Vector3;
    readonly __godotType = "Transform3D";
    constructor(basis: Basis, origin: Vector3);
    toGodotVariant(): {
        readonly __godotType: "Transform3D";
        readonly basis: ReturnType<Basis["toGodotVariant"]>;
        readonly origin: ReturnType<Vector3["toGodotVariant"]>;
    };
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
export declare class Projection {
    readonly x: Vector4;
    readonly y: Vector4;
    readonly z: Vector4;
    readonly w: Vector4;
    readonly __godotType = "Projection";
    constructor(x: Vector4, y: Vector4, z: Vector4, w: Vector4);
    toGodotVariant(): {
        readonly __godotType: "Projection";
        readonly x: ReturnType<Vector4["toGodotVariant"]>;
        readonly y: ReturnType<Vector4["toGodotVariant"]>;
        readonly z: ReturnType<Vector4["toGodotVariant"]>;
        readonly w: ReturnType<Vector4["toGodotVariant"]>;
    };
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
export declare function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject;
export declare function isDirectNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject;
export declare function normalizeTypedSignalVector2(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalVector3(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalColor(value: GodotVariant): GodotVariant;
export declare function wrapTypedGodotObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: GodotVariant): T;
export declare function registerTypedSignalCallback(callback: TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): string;
export declare function getTypedSignalCallback(callbackId: string): TypedSignalCallback | undefined;
export declare function unregisterTypedSignalCallback(callbackId: string): boolean;
export declare function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean;
export declare function dispatchTypedSignalCallbackDirect0(callbackId: string): boolean;
export declare function dispatchTypedSignalCallbackDirect1(callbackId: string, arg0: GodotVariant): boolean;
export declare function dispatchTypedSignalCallbackDirect(callbackId: string, args: readonly GodotVariant[]): boolean;
export declare class TypedGodotObject {
    static readonly typedClassId: number;
    readonly typedClassId: number;
    protected readonly bridge: NativeTypedBindingBridge;
    private readonly nativeObject;
    constructor(bridge: NativeTypedBindingBridge, classId: number, nativeObject: NativeTypedGodotObject);
    protected callTypedMethod(methodId: number, args?: readonly GodotTypedValue[]): GodotVariant;
    protected getDirectNativeObject(): NativeTypedGodotObject | undefined;
    protected callDirectTypedMethod(methodName: keyof NativeTypedGodotObject & string, methodId: number, args?: readonly GodotTypedValue[]): GodotVariant;
    protected getTypedProperty(propertyId: number): GodotVariant;
    protected getDirectTypedProperty(propertyName: keyof NativeTypedGodotObject & string, propertyId: number): GodotVariant;
    protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant;
    protected setDirectTypedProperty(propertyName: keyof NativeTypedGodotObject & string, propertyId: number, value: GodotTypedValue): GodotVariant;
    protected connectTypedSignalById(signalId: number, callback: string | TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): GodotVariant;
    protected wrapTypedObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: GodotVariant): T;
    protected isTypedSignalConnectedById(signalId: number, callback: string | TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): boolean;
    protected normalizeTypedSignalPayload(value: GodotVariant): GodotVariant;
    toNativeTypedObject(): NativeTypedGodotObject;
    free(): void;
    toVariant(): NativeTypedGodotObject;
}
export interface GlobalTypedGodotNamespace {
    [className: string]: unknown;
    readonly directNativeObjectInstances?: boolean;
    constructObject?(classId: number, className: string): NativeTypedGodotObject;
    callSingletonTypedMethod?(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callStaticTypedMethod?(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callUtilityFunction?(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callBuiltinMethod?(builtinClassId: number, methodId: number, base: GodotTypedValue, args: readonly GodotTypedValue[]): GodotVariant;
    callStaticBuiltinMethod?(builtinClassId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    createCallableFromFunction?(fn: GodotCallableFunction): GodotVariant;
}
export declare function callSpeedSingleton0(classId: number, methodId: number): GodotVariant;
export declare function tryFastSingletonBoolInt1(classId: number, methodId: number, a0: number): number;
export declare function callSpeedSingleton1(classId: number, methodId: number, a0: GodotTypedValue): GodotVariant;
export declare function callSpeedSingleton2(classId: number, methodId: number, a0: GodotTypedValue, a1: GodotTypedValue): GodotVariant;
export declare function callSpeedSingleton3(classId: number, methodId: number, a0: GodotTypedValue, a1: GodotTypedValue, a2: GodotTypedValue): GodotVariant;
export declare function callSpeedSingleton4(classId: number, methodId: number, a0: GodotTypedValue, a1: GodotTypedValue, a2: GodotTypedValue, a3: GodotTypedValue): GodotVariant;
export declare function callSpeedSingletonOpt1(classId: number, methodId: number, argCount: number, a0: GodotTypedValue): GodotVariant;
export declare function callSpeedSingletonOpt2(classId: number, methodId: number, argCount: number, a0: GodotTypedValue, a1: GodotTypedValue): GodotVariant;
export declare function callSpeedSingletonOpt3(classId: number, methodId: number, argCount: number, a0: GodotTypedValue, a1: GodotTypedValue, a2: GodotTypedValue): GodotVariant;
export declare function callSpeedSingletonOpt4(classId: number, methodId: number, argCount: number, a0: GodotTypedValue, a1: GodotTypedValue, a2: GodotTypedValue, a3: GodotTypedValue): GodotVariant;
export declare function callSpeedSingleton(classId: number, methodId: number, a0?: GodotTypedValue, a1?: GodotTypedValue, a2?: GodotTypedValue, a3?: GodotTypedValue): GodotVariant;
export declare function callSpeedSingletonVarargs(classId: number, methodId: number, argList: ArrayLike<GodotTypedValue>): GodotVariant;
export declare function createGlobalTypedBindingBridge(globalScope?: {
    __godottsxTypedGodot?: GlobalTypedGodotNamespace;
}): NativeTypedBindingBridge;
export declare class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
    #private;
    readonly directNativeObjectInstances = false;
    private nextObjectIdentity;
    private readonly objectIdentities;
    readonly calls: Array<{
        classId: number;
        methodId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly propertyGets: Array<{
        classId: number;
        propertyId: number;
    }>;
    readonly propertySets: Array<{
        classId: number;
        propertyId: number;
        value: GodotTypedValue;
    }>;
    readonly signalConnections: Array<{
        classId: number;
        signalId: number;
        callbackId: string;
    }>;
    private readonly activeSignalConnections;
    readonly singletonCalls: Array<{
        classId: number;
        methodId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly staticCalls: Array<{
        classId: number;
        methodId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly utilityCalls: Array<{
        functionId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly builtinCalls: Array<{
        builtinClassId: number;
        methodId: number;
        base: GodotTypedValue;
        args: readonly GodotTypedValue[];
    }>;
    readonly staticBuiltinCalls: Array<{
        builtinClassId: number;
        methodId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly constructedObjects: Array<{
        classId: number;
        className: string;
    }>;
    freedObjectCount: number;
    constructObject(classId: number, className: string): NativeTypedGodotObject;
    disconnectObjectSignal(object: NativeTypedGodotObject, signalId: number, callbackId: string): boolean;
    callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callStaticTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callBuiltinMethod(builtinClassId: number, methodId: number, base: GodotTypedValue, args: readonly GodotTypedValue[]): GodotVariant;
    callStaticBuiltinMethod(builtinClassId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export declare function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge;
export declare class GodotTypedApi {
    readonly bridge: NativeTypedBindingBridge;
    private readonly isDirectNative;
    constructor(bridge?: NativeTypedBindingBridge);
    unwrapObject(value: TypedGodotObject | NativeTypedGodotObject): NativeTypedGodotObject;
    private wrapObjectSlow;
    wrapObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: TypedGodotObject | NativeTypedGodotObject): T;
}
