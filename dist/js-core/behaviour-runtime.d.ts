import { type NativeTypedBindingBridge, type NativeTypedGodotObject } from "./godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS } from "./generated/godot.typed.ids.js";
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
export type GodotComponentConstructor<T = unknown> = abstract new (...args: any[]) => T;
export declare class GodotBehaviour<TNode = GodotObjectRef, TSignals extends Record<string, readonly unknown[]> = Record<string, readonly unknown[]>> implements GodotJsBehaviourInstance {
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
    /**
     * 当前脚本挂载的 Godot 原生节点对象（可通过 `extends GodotBehaviour<Node3D>` 直接获得原生类强类型）。
     */
    protected get owner(): TNode;
    protected getNativeNode<T = unknown>(): T;
    /**
     * 按相对或绝对节点路径查找子节点（对标 GDScript `$Path` / `get_node_or_null`，支持工程 `.tscn` 路径引号提示）。
     */
    protected $<T = unknown>(nodePath: ProjectNodePath): T | null;
    /**
     * 获取当前节点、指定路径节点或任意 Godot 节点上挂载的 TypeScript 组件实例（纯 V8 内存直取，零 C++ 跨界开销）。
     * 省略 `nodeOrPath` 时，优先检查当前节点，未命中时自动检查直接子节点。
     */
    getComponent<T>(ComponentClass: GodotComponentConstructor<T>, nodeOrPath?: ProjectNodePath | unknown): T | null;
    /**
     * 沿父节点链向上查找第一个匹配的 TypeScript 组件实例。
     */
    getComponentInParent<T>(ComponentClass: GodotComponentConstructor<T>, includeSelf?: boolean): T | null;
    /**
     * 深度遍历子树，收集所有匹配的存活 TypeScript 组件实例。
     */
    getComponentsInChildren<T>(ComponentClass: GodotComponentConstructor<T>, includeSelf?: boolean): T[];
    /**
     * 跟随当前节点生命周期的异步等待（单位：秒）。若节点在等待期间被销毁，后续逻辑自动中止不触发。
     */
    protected wait(seconds: number): Promise<void>;
    /**
     * 跟随当前节点生命周期的单次延迟回调（单位：秒），返回可手动取消的函数。
     */
    protected scheduleOnce(callback: () => void, delaySeconds: number): () => void;
    /**
     * 跟随当前节点生命周期的周期定时回调（单位：秒），节点销毁或调用返回函数时自动停止。
     */
    protected schedule(callback: () => void, intervalSeconds: number, repeatCount?: number): () => void;
    /**
     * 监听任意 Godot 对象信号，并在当前节点销毁（OnDestroy）时自动解绑 disconnect，防止悬空回调泄漏。
     */
    protected listenSignal<TArgs extends unknown[] = unknown[]>(target: unknown, signalName: string, callback: (...args: TArgs) => void): () => void;
    protected emitSignal<K extends keyof TSignals & string>(signalName: K, ...args: TSignals[K]): void;
    protected emitSignal(signalName: string, ...args: readonly unknown[]): void;
}
export type GodotBehaviourClass<TNode = any> = new (node: TNode, context: GodotBehaviourContext) => GodotJsBehaviourInstance;
export declare class GodotBehaviourRegistry {
    private readonly registeredFactories;
    register<TNode = any>(name: string, BehaviourClass: GodotBehaviourClass<TNode>): this;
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
        readonly method?: string;
        readonly value?: unknown;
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
    hotPatchBehaviourClass(className: string, BehaviourClass: GodotBehaviourClass<GodotObjectRef>): boolean;
    getInstance(handle: string): GodotJsBehaviourInstance | undefined;
    resolveComponentForTarget<T>(rawTarget: unknown, ComponentClass: GodotComponentConstructor<T>): T | null;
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
export type GodotClassName = keyof typeof GODOT_TYPED_CLASS_IDS;
export type GdLifecycleName = "start" | "update" | "physics_update" | "input" | "dispose";
export type GdExportPrimitiveType = "float" | "int" | "bool" | "string" | "number" | "boolean" | "StringName" | "NodePath" | "Vector2" | "Vector2i" | "Vector3" | "Vector3i" | "Vector4" | "Color" | "Rect2" | "Rect2i" | "Array" | "Dictionary" | "Resource" | "PackedScene" | "Texture2D" | "AudioStream" | "Material" | "ShaderMaterial" | "StandardMaterial3D" | "Font" | "Theme";
export type GdExportType = GdExportPrimitiveType | GodotClassName | (string & {});
export type GdSignalArgType = "int" | "float" | "bool" | "string" | "number" | "boolean" | "StringName" | "NodePath" | "Vector2" | "Vector2i" | "Vector3" | "Vector3i" | "Vector4" | "Color" | "Rect2" | "Rect2i" | "Array" | "Dictionary" | "Object";
export type GdSignalArgSpec = GdSignalArgType | `${string}:${GdSignalArgType}`;
export interface GdClassOptions {
    readonly name?: string;
    readonly base?: GodotClassName | (string & {});
    readonly tool?: boolean;
    readonly manifest?: string;
    readonly runtime?: string;
    readonly autoProcess?: boolean;
    readonly lifecycle?: readonly GdLifecycleName[];
}
export interface GdExportOptions {
    readonly type?: GdExportType;
    readonly hint?: "none" | "range" | "enum" | "multiline" | "file" | "resource" | "nodePath";
    readonly hintString?: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly nodeTypes?: GodotClassName | (string & {});
}
export interface FastMethodOptions {
    readonly reason?: string;
}
export interface GdClassMetadataEntry {
    name?: string;
    base?: string;
    tool?: boolean;
    manifest?: string;
    runtime?: string;
    autoProcess?: boolean;
    lifecycle?: readonly string[];
    exports: Record<string, GdExportOptions | string>;
    signals: string[];
    nodes: Record<string, string>;
    fastMethods?: string[];
}
export declare function getGdClassMetadata(target: object): GdClassMetadataEntry | undefined;
export declare function gdclass(options?: GdClassOptions): any;
export declare function gdclass(className: string): any;
export declare function gdclass(target: Function, context?: unknown): any;
export declare function gdtool(): any;
export declare function gdtool(target: Function, context?: unknown): any;
/**
 * 强契约零悬崖编译门禁（`@fast` / `@hotpath`）：
 * 标记该方法必须 100% 编译进 Tier-2 强类型寄存器与 128 位 WASM SIMD 超指令核执行。
 * 若方法内部误写了会导致回退至动态解释器的语法（如读写 `any` 字典、动态闭包等），
 * 编译打包期将直接拦截报错并精确定位到违规源码行号。运行期零额外开销。
 */
export declare function fast<T extends (...args: any[]) => any>(fn: T): T;
export declare function fast(options?: FastMethodOptions): any;
export declare function fast(target: object, propertyKey: string | symbol, descriptor?: PropertyDescriptor): any;
export declare const hotpath: typeof fast;
export declare function gdexport(options?: GdExportOptions): any;
export declare function gdexport(type: GdExportType): any;
export declare function gdexport(target: object, propertyKey: string | symbol): void;
export declare function gdsignal(signalName: string, args?: readonly GdSignalArgSpec[]): any;
export declare function gdsignal(): any;
export declare function gdsignal(target: object, propertyKey: string | symbol): void;
/**
 * 工程级自动生成类型扩展槽位（由 `jsbradge-cli` 扫描工程自动在 `libs/jsbradge/types/project.env.d.ts` 中合并注入）。
 */
export interface JsBradgeProjectTypes {
}
export type BuiltinGodotInputAction = "ui_accept" | "ui_select" | "ui_cancel" | "ui_focus_next" | "ui_focus_prev" | "ui_left" | "ui_right" | "ui_up" | "ui_down" | "ui_page_up" | "ui_page_down" | "ui_home" | "ui_end";
export type ProjectInputAction = JsBradgeProjectTypes extends {
    readonly inputActions: infer A extends string;
} ? BuiltinGodotInputAction | A | (string & {}) : BuiltinGodotInputAction | (string & {});
export type ProjectResPath = JsBradgeProjectTypes extends {
    readonly resPaths: infer R extends string;
} ? R | (string & {}) : string;
export type ProjectNodePath = JsBradgeProjectTypes extends {
    readonly nodePaths: infer N extends string;
} ? N | (string & {}) : string;
/**
 * 自动绑定子节点引用（对标 GDScript `@onready var x = $Path` / Cocos `@property(Node)`）。
 * 省略路径时默认按属性名作为子节点路径查找，首次读取自动缓存为实例直接字段，且支持 HMR 热更新动态新增。
 */
export declare function gdnode(nodePath?: ProjectNodePath): any;
export declare function gdnode(target: object, propertyKey: string | symbol): void;
/**
 * 自动绑定目标节点上的 TypeScript 组件实例（纯 V8 内存直取，支持完整方法补全、F12 跳转与 HMR 热更新）。
 * 例：`@gdcomp(score_hud, "../ScoreHud") hud!: score_hud;`
 */
export declare function gdcomp<T>(ComponentClass: GodotComponentConstructor<T>, nodePath?: ProjectNodePath): any;
/**
 * 将 Godot 原生节点对象桥接转换为其挂载的 TypeScript 脚本实例（对标 GDScript `node as MyClass` / C# `GetNode<MyClass>()`）。
 */
export declare function asScript<T>(godotObject: unknown, ScriptClass: GodotComponentConstructor<T>): T | null;
export interface GodotTsEditorHostBridge {
    addBottomPanel?(title: string, control: unknown): void;
    removeBottomPanel?(control: unknown): void;
    addToolMenuItem?(title: string, callback: () => void): void;
    removeToolMenuItem?(title: string): void;
    getSelectedNodes?(): readonly unknown[];
    getEditorPluginNode?(): unknown;
}
export declare abstract class GodotTsEditorPlugin {
    protected host: GodotTsEditorHostBridge | undefined;
    onEnterTree(host: GodotTsEditorHostBridge): void;
    onExitTree(): void;
    onSelectionChanged(_nodes: readonly unknown[]): void;
}
export declare abstract class GodotTsInspectorPlugin {
    abstract canHandle(object: unknown): boolean;
    parseProperty(_object: unknown, _type: number, _name: string): boolean;
}
export declare function registerEditorPlugin(name: string, pluginCtor: new () => GodotTsEditorPlugin): void;
export declare function getRegisteredEditorPlugins(): ReadonlyArray<{
    readonly name: string;
    readonly ctor: new () => GodotTsEditorPlugin;
}>;
export {};
