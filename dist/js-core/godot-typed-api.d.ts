export type TypedObjectHandle = number | string;
export type GodotVariant = unknown;
export type GodotTypedValue = null | undefined | boolean | number | string | Vector3 | TypedGodotObject | NativeTypedGodotObject | GodotVariant;
export interface NativeTypedGodotObject {
    objectHandle?: TypedObjectHandle;
    handle?: TypedObjectHandle;
    typedObjectHandle?: TypedObjectHandle;
    call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
    getProperty?(propertyId: number): GodotVariant;
    setProperty?(propertyId: number, value: GodotTypedValue): GodotVariant;
    connectSignal?(signalId: number, callbackId: string): GodotVariant;
}
export interface NativeTypedBindingBridge {
    wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject(classId: number, className: string): NativeTypedGodotObject;
    freeObject(objectHandle: TypedObjectHandle): void;
    queueFreeObject(objectHandle: TypedObjectHandle): void;
    callTypedMethod(classId: number, objectHandle: TypedObjectHandle, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
    getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
    setTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number, value: GodotTypedValue): GodotVariant;
    connectTypedSignal(classId: number, objectHandle: TypedObjectHandle, signalId: number, callbackId: string): GodotVariant;
    callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export interface GodotBridgeLike {
    call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariant>): TValue | Promise<TValue>;
}
export interface GodotBridgeTypedBindingOptions {
    readonly singletonTargets?: Readonly<Record<number, string>>;
}
export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
    new (objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number): T;
    readonly typedClassId: number;
}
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
export declare class TypedGodotObject {
    static readonly typedClassId: number;
    readonly typedClassId: number;
    readonly typedObjectHandle: TypedObjectHandle;
    protected readonly bridge: NativeTypedBindingBridge;
    private readonly nativeObject?;
    constructor(bridge: NativeTypedBindingBridge, classId: number, objectHandle: TypedObjectHandle | NativeTypedGodotObject);
    protected callTypedMethod(methodId: number, args?: readonly GodotTypedValue[]): GodotVariant;
    protected getTypedProperty(propertyId: number): GodotVariant;
    protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant;
    protected connectTypedSignalById(signalId: number, callbackId: string): GodotVariant;
    protected wrapTypedObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, value: GodotVariant): T;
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
    wrap(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject?(classId: number, className: string): NativeTypedGodotObject;
    freeObject?(objectHandle: TypedObjectHandle): void;
    queueFreeObject?(objectHandle: TypedObjectHandle): void;
    callSingletonTypedMethod?(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
}
export declare function createGodotBridgeTypedBindingBridge(bridge: GodotBridgeLike, options?: GodotBridgeTypedBindingOptions): NativeTypedBindingBridge;
export declare function createGlobalTypedBindingBridge(globalScope?: {
    __jsbradgeTypedGodot?: GlobalTypedGodotNamespace;
}): NativeTypedBindingBridge;
export declare class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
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
}
export declare function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge;
export declare class GodotTypedApi {
    readonly bridge: NativeTypedBindingBridge;
    constructor(bridge?: NativeTypedBindingBridge);
    wrapObject<T extends TypedGodotObject>(ctor: TypedGodotObjectConstructor<T>, objectHandle: TypedObjectHandle | NativeTypedGodotObject): T;
}
