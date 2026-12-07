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
    call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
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
export declare class Color {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
    readonly __godotType = "Color";
    constructor(r: number, g: number, b: number, a?: number);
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
export declare class Vector4 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    readonly __godotType = "Vector4";
    constructor(x: number, y: number, z: number, w: number);
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector4";
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly w: number;
    };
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
export declare class Rect2 {
    readonly position: Vector2;
    readonly size: Vector2;
    readonly __godotType = "Rect2";
    constructor(position: Vector2, size: Vector2);
    toGodotVariant(): {
        readonly __godotType: "Rect2";
        readonly position: ReturnType<Vector2["toGodotVariant"]>;
        readonly size: ReturnType<Vector2["toGodotVariant"]>;
    };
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
export declare class Quaternion {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    readonly __godotType = "Quaternion";
    constructor(x: number, y: number, z: number, w: number);
    toArray(): [number, number, number, number];
    toGodotVariant(): {
        readonly __godotType: "Quaternion";
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly w: number;
    };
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
export declare function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject;
export declare function isDirectNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject;
export declare function normalizeTypedSignalVector2(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalVector3(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalColor(value: GodotVariant): GodotVariant;
export declare function wrapTypedGodotObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: GodotVariant): T;
export declare function registerTypedSignalCallback(callback: TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): string;
export declare function unregisterTypedSignalCallback(callbackId: string): boolean;
export declare function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean;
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
    __jsbradgeTypedGodot?: GlobalTypedGodotNamespace;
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
