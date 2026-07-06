export type TypedObjectHandle = number | string;
export type GodotVariant = unknown;
export type TypedSignalCallback = (...args: any[]) => unknown;
export type GodotCallableFunction = (...args: readonly GodotVariant[]) => GodotVariant | void;
export type TypedSignalArgumentNormalizer = (value: GodotVariant) => GodotVariant;
export interface TypedSignalEventPayload {
    readonly callbackId?: unknown;
    readonly signalName?: unknown;
    readonly args?: readonly GodotVariant[] | unknown;
}
export interface TypedCallableEventPayload {
    readonly callbackId?: unknown;
    readonly args?: readonly GodotVariant[] | unknown;
}
export type GodotTypedValue = null | undefined | boolean | number | string | Vector2 | Vector3 | Color | TypedGodotObject | NativeTypedGodotObject | GodotVariant;
export interface NativeTypedGodotObject {
    [member: string]: any;
    objectHandle?: TypedObjectHandle;
    handle?: TypedObjectHandle;
    typedObjectHandle?: TypedObjectHandle;
    getInstanceId?(): number;
    hasSignal?(signal: string): boolean;
    getNode?(path: string): GodotVariant;
    addChild?(node: GodotTypedValue, forceReadableName?: boolean, internal?: GodotTypedValue): GodotVariant;
    removeChild?(node: GodotTypedValue): GodotVariant;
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
}
export interface NativeTypedBindingBridge {
    readonly directNativeObjectInstances?: boolean;
    wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject(classId: number, className: string): NativeTypedGodotObject;
    freeObject(objectHandle: TypedObjectHandle): void;
    queueFreeObject(objectHandle: TypedObjectHandle): void;
    callTypedMethod(classId: number, objectHandle: TypedObjectHandle, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
    setTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number, value: GodotTypedValue): GodotVariant;
    connectTypedSignal(classId: number, objectHandle: TypedObjectHandle, signalId: number, callbackId: string): GodotVariant;
    callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export interface GodotBridgeLike {
    call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariant>): TValue | Promise<TValue>;
}
export interface GodotBridgeTypedBindingOptions {
    readonly singletonTargets?: Readonly<Record<number, string>>;
}
export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
    readonly prototype: T;
    readonly typedClassId: number;
}
export declare function registerTypedSignalObjectConstructors(constructors: readonly TypedGodotObjectConstructor<TypedGodotObject>[]): void;
export declare class Vector3 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly __godotType = "Vector3";
    constructor(x: number, y: number, z: number);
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
    readonly __godotType = "Vector2";
    constructor(x: number, y: number);
    toTypedBuffer(target: Float64Array, offset: number): void;
    toArray(): [number, number];
    toGodotVariant(): {
        readonly __godotType: "Vector2";
        readonly x: number;
        readonly y: number;
    };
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
export declare function isDirectNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject;
export declare function normalizeTypedSignalVector2(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalVector3(value: GodotVariant): GodotVariant;
export declare function normalizeTypedSignalColor(value: GodotVariant): GodotVariant;
export declare function registerTypedSignalCallback(callback: TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): string;
export declare function unregisterTypedSignalCallback(callbackId: string): boolean;
export declare function dispatchTypedSignalCallback(payload: TypedSignalEventPayload): boolean;
export declare function registerTypedCallableCallback(callback: GodotCallableFunction): string;
export declare function unregisterTypedCallableCallback(callbackId: string): boolean;
export declare function dispatchTypedCallableCallback(payload: TypedCallableEventPayload): GodotVariant | false;
export declare class TypedGodotObject {
    static readonly typedClassId: number;
    readonly typedClassId: number;
    readonly typedObjectHandle: TypedObjectHandle;
    protected readonly bridge: NativeTypedBindingBridge;
    private readonly nativeObject?;
    constructor(bridge: NativeTypedBindingBridge, classId: number, objectHandle: TypedObjectHandle | NativeTypedGodotObject);
    protected callTypedMethod(methodId: number, args?: readonly GodotTypedValue[]): GodotVariant;
    protected getDirectNativeObject(): NativeTypedGodotObject | undefined;
    protected callDirectTypedMethod(methodName: keyof NativeTypedGodotObject & string, methodId: number, args?: readonly GodotTypedValue[]): GodotVariant;
    protected getTypedProperty(propertyId: number): GodotVariant;
    protected getDirectTypedProperty(propertyName: keyof NativeTypedGodotObject & string, propertyId: number): GodotVariant;
    protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant;
    protected setDirectTypedProperty(propertyName: keyof NativeTypedGodotObject & string, propertyId: number, value: GodotTypedValue): GodotVariant;
    protected connectTypedSignalById(signalId: number, callback: string | TypedSignalCallback, argumentNormalizers?: readonly (TypedSignalArgumentNormalizer | undefined)[]): GodotVariant;
    protected wrapTypedObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: GodotVariant): T;
    protected normalizeTypedSignalPayload(value: GodotVariant): GodotVariant;
    toNativeTypedObject(): NativeTypedGodotObject;
    toVariant(): {
        readonly __godotType: "TypedObjectRef";
        readonly handle: TypedObjectHandle;
        readonly typedObjectHandle: TypedObjectHandle;
        readonly objectHandle: TypedObjectHandle;
        readonly typedClassId: number;
        readonly classId: number;
    };
}
export interface GlobalTypedGodotNamespace {
    [className: string]: unknown;
    wrap(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject?(classId: number, className: string): NativeTypedGodotObject;
    freeObject?(objectHandle: TypedObjectHandle): void;
    queueFreeObject?(objectHandle: TypedObjectHandle): void;
    callSingletonTypedMethod?(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callUtilityFunction?(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export declare function createGodotBridgeTypedBindingBridge(bridge: GodotBridgeLike, options?: GodotBridgeTypedBindingOptions): NativeTypedBindingBridge;
export declare function createGlobalTypedBindingBridge(globalScope?: {
    __jsbradgeTypedGodot?: GlobalTypedGodotNamespace;
}): NativeTypedBindingBridge;
export declare class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
    readonly directNativeObjectInstances = false;
    private nextObjectHandle;
    readonly calls: Array<{
        classId: number;
        methodId: number;
        objectHandle: TypedObjectHandle;
        args: readonly GodotTypedValue[];
    }>;
    readonly propertyGets: Array<{
        classId: number;
        propertyId: number;
        objectHandle: TypedObjectHandle;
    }>;
    readonly propertySets: Array<{
        classId: number;
        propertyId: number;
        objectHandle: TypedObjectHandle;
        value: GodotTypedValue;
    }>;
    readonly signalConnections: Array<{
        classId: number;
        signalId: number;
        objectHandle: TypedObjectHandle;
        callbackId: string;
    }>;
    readonly singletonCalls: Array<{
        classId: number;
        methodId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly utilityCalls: Array<{
        functionId: number;
        args: readonly GodotTypedValue[];
    }>;
    readonly constructedObjects: Array<{
        classId: number;
        className: string;
        objectHandle: TypedObjectHandle;
    }>;
    readonly freedObjects: TypedObjectHandle[];
    readonly queuedFreeObjects: TypedObjectHandle[];
    wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject(classId: number, className: string): NativeTypedGodotObject;
    freeObject(objectHandle: TypedObjectHandle): void;
    queueFreeObject(objectHandle: TypedObjectHandle): void;
    callTypedMethod(classId: number, objectHandle: TypedObjectHandle, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
    setTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number, value: GodotTypedValue): GodotVariant;
    connectTypedSignal(classId: number, objectHandle: TypedObjectHandle, signalId: number, callbackId: string): GodotVariant;
    callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    callUtilityFunction(functionId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export declare function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge;
export declare class GodotTypedApi {
    readonly bridge: NativeTypedBindingBridge;
    constructor(bridge?: NativeTypedBindingBridge);
    wrapObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, objectHandle: TypedObjectHandle | NativeTypedGodotObject): T;
}
