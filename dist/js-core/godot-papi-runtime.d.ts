import { GodotApiClient, type GodotObjectHandle, type GodotSignalCallback, type GodotVariant, type GodotVariantInput, ObjectRef, SignalConnection } from "./godot-api.js";
export declare type GodotPapiClassKind = "object" | "node" | "resource" | "singleton";
export interface GodotPapiPropertyDefinition {
    readonly name: string;
    readonly godotName?: string;
    readonly type?: string;
    readonly readOnly?: boolean;
}
export interface GodotPapiMethodDefinition {
    readonly name: string;
    readonly godotName?: string;
    readonly returnType?: string;
    readonly argumentTypes?: readonly string[];
}
export interface GodotPapiSignalDefinition {
    readonly name: string;
    readonly godotName?: string;
    readonly argumentTypes?: readonly string[];
}
export interface GodotPapiClassDefinition {
    readonly className: string;
    readonly superClassName?: string;
    readonly kind?: GodotPapiClassKind;
    readonly properties?: readonly GodotPapiPropertyDefinition[];
    readonly methods?: readonly GodotPapiMethodDefinition[];
    readonly signals?: readonly GodotPapiSignalDefinition[];
}
export interface GodotPapiClassFacade {
    readonly className: string;
    readonly definition: GodotPapiClassDefinition;
    newInstance(...args: readonly GodotVariantInput[]): Promise<GodotPapiObjectProxy>;
    wrap(handle: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy): GodotPapiObjectProxy;
}
export interface GodotPapiRuntimeSnapshot {
    readonly scopeDepth: number;
    readonly retainedValueRefs: number;
    readonly mappedObjects: number;
    readonly registeredClasses: readonly string[];
    readonly lastException?: string;
}
export declare class GodotPapiError extends Error {
    readonly code: string;
    readonly causeValue?: unknown;
    constructor(message: string, code?: string, causeValue?: unknown);
}
export declare class GodotPapiScope {
    private readonly values;
    private closed;
    add(value: unknown): number;
    get(index: number): unknown;
    close(): void;
    get size(): number;
    private assertOpen;
}
export declare class GodotPapiValueRef<TValue = unknown> {
    readonly id: number;
    private value;
    private released;
    constructor(id: number, value: TValue, released?: boolean);
    get(): TValue;
    release(): void;
    get isReleased(): boolean;
}
export declare class GodotPapiObjectProxy {
    private readonly runtime;
    readonly ref: ObjectRef;
    constructor(runtime: GodotPapiRuntime, ref: ObjectRef);
    get handle(): string;
    get className(): string;
    toVariant(): GodotObjectHandle;
    setProperty(name: string, value: GodotVariantInput): Promise<void>;
    getProperty<TValue = GodotVariant>(name: string): Promise<TValue>;
    callMethod<TValue = GodotVariant>(name: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    signal(name: string): GodotPapiSignal;
    release(): Promise<void>;
    isValid(): Promise<boolean>;
}
export declare class GodotPapiSignal {
    private readonly runtime;
    readonly target: GodotPapiObjectProxy;
    readonly signalName: string;
    constructor(runtime: GodotPapiRuntime, target: GodotPapiObjectProxy, signalName: string);
    connect(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
}
export declare class GodotPapiSignalConnection {
    private readonly connection;
    constructor(connection: SignalConnection);
    get callbackId(): string;
    get signalName(): string;
    disconnect(): Promise<void>;
}
export declare class GodotPapiObjectMapper {
    private readonly runtime;
    private readonly handleToProxy;
    constructor(runtime: GodotPapiRuntime);
    wrap(value: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy): GodotPapiObjectProxy;
    release(proxy: GodotPapiObjectProxy): Promise<void>;
    forget(handle: string): void;
    get size(): number;
}
export declare class GodotPapiClassRegistry {
    private readonly runtime;
    private readonly definitions;
    constructor(runtime: GodotPapiRuntime);
    define(definition: GodotPapiClassDefinition): GodotPapiClassFacade;
    get(className: string): GodotPapiClassDefinition | undefined;
    has(className: string): boolean;
    getFacade(className: string): GodotPapiClassFacade;
    property(className: string, propertyName: string): GodotPapiPropertyDefinition | undefined;
    method(className: string, methodName: string): GodotPapiMethodDefinition | undefined;
    signal(className: string, signalName: string): GodotPapiSignalDefinition | undefined;
    listClassNames(): readonly string[];
    private collectClassChain;
}
export declare class GodotPapiRuntime {
    readonly client: GodotApiClient;
    readonly objectMapper: GodotPapiObjectMapper;
    readonly classRegistry: GodotPapiClassRegistry;
    private readonly scopes;
    private readonly valueRefs;
    private lastException;
    constructor(client: GodotApiClient);
    openScope(): GodotPapiScope;
    closeScope(scope?: GodotPapiScope): void;
    currentScope(): GodotPapiScope;
    createValueRef<TValue>(value: TValue): GodotPapiValueRef<TValue>;
    getValueRef<TValue = unknown>(id: number): TValue;
    releaseValueRef(id: number): void;
    defineClass(definition: GodotPapiClassDefinition): GodotPapiClassFacade;
    getClass(className: string): GodotPapiClassFacade;
    createObject(className: string, args?: readonly GodotVariantInput[]): Promise<GodotPapiObjectProxy>;
    getNode(path: string, typeHint?: string): Promise<GodotPapiObjectProxy>;
    loadResource(path: string, typeHint?: string): Promise<GodotPapiObjectProxy>;
    instantiateScene(path: string): Promise<GodotPapiObjectProxy>;
    changeSceneToFile(path: string): Promise<void>;
    reloadCurrentScene(): Promise<void>;
    getSingleton(name: string, typeHint?: string): Promise<GodotPapiObjectProxy>;
    wrapObject(value: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy): GodotPapiObjectProxy;
    setProperty(proxy: GodotPapiObjectProxy, propertyName: string, value: GodotVariantInput): Promise<void>;
    getProperty<TValue = GodotVariant>(proxy: GodotPapiObjectProxy, propertyName: string): Promise<TValue>;
    callMethod<TValue = GodotVariant>(proxy: GodotPapiObjectProxy, methodName: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    connectSignal(proxy: GodotPapiObjectProxy, signalName: string, callback: GodotSignalCallback): Promise<GodotPapiSignalConnection>;
    releaseObject(proxy: GodotPapiObjectProxy): Promise<void>;
    isObjectValid(proxy: GodotPapiObjectProxy): Promise<boolean>;
    capture<TValue>(operation: () => TValue | Promise<TValue>): Promise<TValue>;
    getLastException(): unknown;
    snapshot(): GodotPapiRuntimeSnapshot;
    private normalizeReturnValue;
    private normalizeSignalEvent;
}
export declare function createGodotPapiRuntime(client: GodotApiClient): GodotPapiRuntime;
export declare function isGodotObjectHandle(value: unknown): value is GodotObjectHandle;
export declare function toGodotPapiVariant(value: GodotVariantInput): GodotVariant;
