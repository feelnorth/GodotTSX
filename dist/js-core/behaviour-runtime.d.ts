import { type NativeTypedBindingBridge, type NativeTypedGodotObject } from "./godot-typed-api.js";
export type GodotVariant = null | boolean | number | string | GodotVector3 | GodotObjectRef | NativeTypedGodotObject | readonly GodotVariant[] | {
    readonly [key: string]: GodotVariant;
};
export type GodotVariantInput = undefined | GodotVariant | GodotObjectRef | readonly GodotVariantInput[] | {
    readonly [key: string]: GodotVariantInput;
};
export interface GodotVector3 {
    readonly __godotType: "Vector3";
    readonly x: number;
    readonly y: number;
    readonly z: number;
}
export interface GodotBehaviourEvent {
    readonly type: string;
    readonly payload?: {
        readonly [key: string]: GodotVariantInput | unknown;
    };
}
export declare class GodotInputFacade {
    private readonly downState;
    private readonly upState;
    GetMouseButtonDown(button: number): Promise<boolean>;
    GetMouseButtonUp(button: number): Promise<boolean>;
    GetMouseButton(button: number): Promise<boolean>;
    getTouchCount(): Promise<number>;
}
export interface GodotCSNamespace {
    readonly Input: GodotInputFacade;
}
export interface GodotJsBehaviourInstance {
    Awake?(): void | Promise<void>;
    Start?(): void | Promise<void>;
    Update?(delta?: number): void | Promise<void>;
    OnExitTree?(): void | Promise<void>;
    OnDestroy?(): void | Promise<void>;
    OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
    _ready?(): void | Promise<void>;
    _process?(delta?: number): void | Promise<void>;
    _physics_process?(delta?: number): void | Promise<void>;
    _input?(event: unknown): void | Promise<void>;
    _exit_tree?(): void | Promise<void>;
}
export type GodotJsBehaviourFactory = (mb: GodotObjectRef, context: GodotBehaviourContext) => GodotJsBehaviourInstance;
export type GodotJsBehaviourFactoryMap = Record<string, GodotJsBehaviourFactory>;
export interface GodotBehaviourContext {
    readonly typedBridge: NativeTypedBindingBridge;
    readonly CS: GodotCSNamespace;
    readonly now: () => number;
    readonly setTimeout: (callback: () => void, ms: number) => unknown;
    readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}
export interface GodotBehaviourContextOptions {
    readonly typedBridge?: NativeTypedBindingBridge;
    readonly CS?: GodotCSNamespace;
    readonly now?: () => number;
    readonly setTimeout?: (callback: () => void, ms: number) => unknown;
    readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}
export declare class GodotObjectRef {
    readonly nativeObject: NativeTypedGodotObject;
    constructor(nativeObject: NativeTypedGodotObject);
    get className(): string;
    get handle(): string | number;
    get typedClassId(): number | undefined;
    set(property: string, value: GodotVariantInput): Promise<void>;
    get<TValue = GodotVariant>(property: string): Promise<TValue>;
    call<TValue = GodotVariant>(method: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    toVariant(): NativeTypedGodotObject;
}
export declare class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> implements GodotJsBehaviourInstance {
    readonly node: TNode;
    readonly context: GodotBehaviourContext;
    constructor(node: TNode, context: GodotBehaviourContext);
    Awake?(): void | Promise<void>;
    Start?(): void | Promise<void>;
    Update?(delta?: number): void | Promise<void>;
    OnExitTree?(): void | Promise<void>;
    OnDestroy?(): void | Promise<void>;
    OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
    _ready?(): void | Promise<void>;
    _process?(delta?: number): void | Promise<void>;
    _physics_process?(delta?: number): void | Promise<void>;
    _input?(event: unknown): void | Promise<void>;
    _exit_tree?(): void | Promise<void>;
}
export type GodotBehaviourClass<TNode extends GodotObjectRef = GodotObjectRef> = new (node: TNode, context: GodotBehaviourContext) => GodotJsBehaviourInstance;
export declare class GodotBehaviourRegistry {
    private readonly registeredFactories;
    register<TNode extends GodotObjectRef = GodotObjectRef>(name: string, BehaviourClass: GodotBehaviourClass<TNode>): this;
    get factories(): GodotJsBehaviourFactoryMap;
}
export declare class GodotJsBehaviourHost {
    private readonly factories;
    private readonly instances;
    private readonly startedHandles;
    private readonly runtimeContext;
    constructor(factories: GodotJsBehaviourFactoryMap, context?: GodotBehaviourContextOptions);
    get context(): GodotBehaviourContext;
    dispatchEvent(event: GodotBehaviourEvent): Promise<{
        readonly status: string;
        readonly handle?: string;
    }>;
    receiveEvent(event: GodotBehaviourEvent): {
        readonly status: string;
        readonly callbackId?: string;
    };
    dispatchTypedLifecycle(handle: string, methodId: number, args?: readonly unknown[], metadata?: {
        readonly [key: string]: unknown;
    }): Promise<{
        readonly status: string;
        readonly handle?: string;
    }>;
    /**
     * Register a native Godot ScriptInstance without running a lifecycle hook.
     *
     * Native ScriptLanguage drives `_ready`/`Start` through
     * `dispatchTypedLifecycle`. Keeping construction separate from lifecycle
     * dispatch prevents a CommonJS bundle from running `Start` twice (once at
     * registration and once for Godot's READY notification).
     */
    registerTypedInstance(handle: string, metadata?: {
        readonly [key: string]: unknown;
    }): {
        readonly status: string;
        readonly handle?: string;
    };
    unregisterTypedInstance(handle: string): Promise<{
        readonly status: string;
        readonly handle?: string;
    }>;
    getInstance(handle: string): GodotJsBehaviourInstance | undefined;
    get snapshot(): {
        readonly instanceCount: number;
        readonly handles: readonly string[];
        readonly startedInstanceCount: number;
        readonly startedHandles: readonly string[];
    };
    private startBehaviour;
    private startRegisteredBehaviour;
    private registerBehaviourInstance;
    private updateBehaviour;
    private destroyBehaviour;
    private triggerEnter;
}
export declare function dispatchTypedLifecycle(instance: GodotJsBehaviourInstance, methodId: number, args?: readonly unknown[]): unknown;
export declare function createDefaultGodotBehaviourContext(): GodotBehaviourContext;
export declare function createGodotBehaviourContext(options?: GodotBehaviourContextOptions): GodotBehaviourContext;
export declare function createGodotCSNamespace(): GodotCSNamespace;
export declare function wrapGodotObject(value: NativeTypedGodotObject | GodotObjectRef): GodotObjectRef;
export declare function vector3(x: number, y: number, z: number): GodotVector3;
export declare function toGodotVariant(value: GodotVariantInput): GodotVariant;
