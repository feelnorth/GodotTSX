import { type NativeTypedBindingBridge } from "./godot-typed-api.js";
export type GodotVariant = null | boolean | number | string | GodotVector3 | GodotObjectHandle | readonly GodotVariant[] | {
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
export interface GodotObjectHandle {
    readonly __godotType: "ObjectRef" | "TypedObjectRef";
    readonly handle: string | number;
    readonly className?: string;
    readonly typedClassId?: number;
    readonly classId?: number;
    readonly typedObjectHandle?: string | number;
    readonly objectHandle?: string | number;
}
export interface GodotBridge {
    call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariantInput>): TValue | Promise<TValue>;
}
export declare class GodotInputFacade {
    private readonly bridge;
    constructor(bridge: GodotBridge);
    GetMouseButtonDown(button: number): Promise<boolean>;
    GetMouseButtonUp(button: number): Promise<boolean>;
    GetMouseButton(button: number): Promise<boolean>;
    getTouchCount(): Promise<number>;
}
export interface GodotCSNamespace {
    readonly Input: GodotInputFacade;
}
export interface GodotBehaviourEvent {
    readonly type: string;
    readonly payload?: {
        readonly [key: string]: GodotVariantInput | unknown;
    };
}
export interface GodotJsBehaviourInstance {
    Awake?(): void | Promise<void>;
    Start?(): void | Promise<void>;
    Update?(delta?: number): void | Promise<void>;
    OnDestroy?(): void | Promise<void>;
    OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
    _ready?(): void | Promise<void>;
    _process?(delta?: number): void | Promise<void>;
    _physics_process?(delta?: number): void | Promise<void>;
    _input?(event: unknown): void | Promise<void>;
}
export type GodotJsBehaviourFactory = (mb: GodotObjectRef, context: GodotBehaviourContext) => GodotJsBehaviourInstance;
export type GodotJsBehaviourFactoryMap = Record<string, GodotJsBehaviourFactory>;
export interface GodotBehaviourContext {
    readonly bridge: GodotBridge;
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
    readonly bridge: GodotBridge;
    readonly handle: string | number;
    readonly className: string;
    readonly typedClassId?: number | undefined;
    constructor(bridge: GodotBridge, handle: string | number, className?: string, typedClassId?: number | undefined);
    set(property: string, value: GodotVariantInput): Promise<void>;
    get<TValue = GodotVariant>(property: string): Promise<TValue>;
    call<TValue = GodotVariant>(method: string, args?: readonly GodotVariantInput[]): Promise<TValue>;
    toVariant(): GodotObjectHandle;
}
export declare class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> implements GodotJsBehaviourInstance {
    readonly node: TNode;
    readonly context: GodotBehaviourContext;
    constructor(node: TNode, context: GodotBehaviourContext);
    Awake?(): void | Promise<void>;
    Start?(): void | Promise<void>;
    Update?(delta?: number): void | Promise<void>;
    OnDestroy?(): void | Promise<void>;
    OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
    _ready?(): void | Promise<void>;
    _process?(delta?: number): void | Promise<void>;
    _physics_process?(delta?: number): void | Promise<void>;
    _input?(event: unknown): void | Promise<void>;
}
export type GodotBehaviourClass<TNode extends GodotObjectRef = GodotObjectRef> = new (node: TNode, context: GodotBehaviourContext) => GodotJsBehaviourInstance;
export declare class GodotBehaviourRegistry {
    private readonly registeredFactories;
    register<TNode extends GodotObjectRef = GodotObjectRef>(name: string, BehaviourClass: GodotBehaviourClass<TNode>): this;
    get factories(): GodotJsBehaviourFactoryMap;
}
export declare class GodotJsBehaviourHost {
    private readonly factories;
    private readonly bridge;
    private readonly instances;
    private readonly runtimeContext;
    constructor(factories: GodotJsBehaviourFactoryMap, bridge: GodotBridge, context?: GodotBehaviourContext);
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
    getInstance(handle: string): GodotJsBehaviourInstance | undefined;
    get snapshot(): {
        readonly instanceCount: number;
        readonly handles: readonly string[];
    };
    private startBehaviour;
    private updateBehaviour;
    private destroyBehaviour;
    private triggerEnter;
}
export declare function dispatchTypedLifecycle(instance: GodotJsBehaviourInstance, methodId: number, args?: readonly unknown[]): unknown;
export declare function createDefaultGodotBehaviourContext(bridge: GodotBridge): GodotBehaviourContext;
export declare function createGodotBehaviourContext(bridge: GodotBridge, options?: GodotBehaviourContextOptions): GodotBehaviourContext;
export declare function createGodotCSNamespace(bridge: GodotBridge): GodotCSNamespace;
export declare function wrapGodotObject(bridge: GodotBridge, value: GodotObjectHandle | GodotObjectRef): GodotObjectRef;
export declare function vector3(x: number, y: number, z: number): GodotVector3;
export declare function toGodotVariant(value: GodotVariantInput): GodotVariant;
