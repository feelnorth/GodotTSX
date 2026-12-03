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
    private downMask;
    private upMask;
    private downOverflow?;
    private upOverflow?;
    /** @internal */
    bindFastHost(): void;
    private sampleButtonPressed;
    isMouseButtonDownSync(button: number): boolean;
    isMouseButtonUpSync(button: number): boolean;
    isMouseButtonSync(button: number): boolean;
    getTouchCountSync(): number;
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
    /** 同步重绑现存节点上的脚本引用。候选会话在此阶段仍未提交。 */
    OnReload?(): void;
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
    readonly clearTimeout?: (handle: unknown) => void;
    readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}
export declare class GodotObjectRef {
    readonly nativeObject: NativeTypedGodotObject;
    constructor(nativeObject: NativeTypedGodotObject, trusted?: symbol | undefined);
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
    OnReload?(): void;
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
interface BehaviourResult {
    readonly status: string;
    readonly handle?: string;
}
export declare class GodotJsBehaviourHost {
    private readonly factories;
    private readonly instances;
    private readonly runtimeContext;
    private readonly clearTimer?;
    private readonly timerHostConfig;
    private readonly hostTimersCtor;
    private hostTimersWarmed;
    constructor(factories: GodotJsBehaviourFactoryMap, context?: GodotBehaviourContextOptions | NativeTypedBindingBridge);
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
    }): Promise<BehaviourResult>;
    dispatchNativeTypedLifecycle(handle: string, methodId: number, args?: readonly unknown[], metadata?: {
        readonly [key: string]: unknown;
    }): BehaviourResult | Promise<BehaviourResult>;
    private dispatchRegisteredNativeLifecycle;
    private slotFlags;
    private slotCtrl;
    private slotHandles;
    private registerHooklessProto;
    private readonly slotRecords;
    private isFastSlotEnabled;
    private disableFastSlots;
    private syncSlotsToInstances;
    private fastFac0;
    private fastRun0;
    private fastFac1;
    private fastRun1;
    private fastFac2;
    private fastRun2;
    private fastFac3;
    private fastRun3;
    private nextFastFacSlot;
    private resolveFastFactoryRunner;
    private recordHooklessFlags;
    private registerVerifiedNativeInstance;
    private startVerifiedBehaviour;
    private dispatchVerifiedNativeLifecycle;
    private unregisterVerifiedNativeInstance;
    private dispatchLifecycleToInstance;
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
    unregisterTypedInstance(handle: string): Promise<BehaviourResult>;
    resumeTypedInstance(handle: string): BehaviourResult;
    restoreTypedInstancesAfterReload(handles: readonly string[]): {
        ok: boolean;
        errorCode?: string;
        handle?: string;
    };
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
    unregisterNativeTypedInstance(handle: string): BehaviourResult | Promise<BehaviourResult>;
    private triggerEnter;
}
export declare function dispatchTypedLifecycle(instance: GodotJsBehaviourInstance, methodId: number, args?: readonly unknown[]): unknown;
export declare function createDefaultGodotBehaviourContext(): GodotBehaviourContext;
export declare function createGodotBehaviourContext(options?: GodotBehaviourContextOptions | NativeTypedBindingBridge): GodotBehaviourContext;
export declare function createGodotCSNamespace(): GodotCSNamespace;
export declare function wrapGodotObject(value: NativeTypedGodotObject | GodotObjectRef): GodotObjectRef;
export declare function vector3(x: number, y: number, z: number): GodotVector3;
export declare function toGodotVariant(value: GodotVariantInput): GodotVariant;
export {};
