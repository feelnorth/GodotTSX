declare module "jsbradge/godot" {
  export type TypedObjectHandle = number | string;
  export type GodotVariant = unknown;
  export type GodotVariantInput =
    | undefined
    | null
    | boolean
    | number
    | string
    | GodotObjectHandle
    | GodotObjectRef
    | Vector3
    | readonly GodotVariantInput[]
    | { readonly [key: string]: GodotVariantInput | unknown };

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

  export interface NativeTypedGodotObject {
    objectHandle?: TypedObjectHandle;
    handle?: TypedObjectHandle;
    typedObjectHandle?: TypedObjectHandle;
    call(methodId: number, ...args: readonly GodotVariant[]): GodotVariant;
    getProperty?(propertyId: number): GodotVariant;
    setProperty?(propertyId: number, value: GodotVariant): GodotVariant;
    connectSignal?(signalId: number, callbackId: string): GodotVariant;
  }

  export interface NativeTypedBindingBridge {
    wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
    constructObject(classId: number, className: string): NativeTypedGodotObject;
    freeObject(objectHandle: TypedObjectHandle): void;
    queueFreeObject(objectHandle: TypedObjectHandle): void;
    callTypedMethod(classId: number, objectHandle: TypedObjectHandle, methodId: number, args: readonly GodotVariant[]): GodotVariant;
    getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
    setTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number, value: GodotVariant): GodotVariant;
    connectTypedSignal(classId: number, objectHandle: TypedObjectHandle, signalId: number, callbackId: string): GodotVariant;
    callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotVariant[]): GodotVariant;
  }

  export class Vector3 {
    readonly __godotType: "Vector3";
    constructor(x: number, y: number, z: number);
    readonly x: number;
    readonly y: number;
    readonly z: number;
    toArray(): [number, number, number];
    toGodotVariant(): { readonly __godotType: "Vector3"; readonly x: number; readonly y: number; readonly z: number };
  }

  export class TypedGodotObject {
    readonly typedClassId: number;
    readonly typedObjectHandle: TypedObjectHandle;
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

  export class Object extends TypedGodotObject {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject, classId?: number);
    getInstanceId(): number;
  }

  export class Node extends Object {
    static readonly typedClassId: number;
    constructor(objectHandle?: TypedObjectHandle | NativeTypedGodotObject | GodotObjectHandle, classId?: number);
    name: string;
    getNode(path: string): Node;
    addChild(node: Node): void;
    removeChild(node: Node): void;
    queueFree(): void;
  }

  export class Node3D extends Node {
    static readonly typedClassId: number;
    position: Vector3;
  }

  export class RigidBody3D extends Node3D {
    static readonly typedClassId: number;
    mass: number;
    freeze: boolean;
    linearVelocity: Vector3;
    applyCentralImpulse(impulse: Vector3): void;
  }

  export class Resource extends Object {
    static readonly typedClassId: number;
    resourcePath: string;
  }

  export class PackedScene extends Resource {
    static readonly typedClassId: number;
    instantiate(): Node;
  }

  export class ResourceLoader extends Object {
    static readonly typedClassId: number;
    static load(path: string, typeHint?: string): Resource;
    static exists(path: string, typeHint?: string): boolean;
  }

  export class GodotInputFacade {
    GetMouseButtonDown(button: number): Promise<boolean>;
    GetMouseButtonUp(button: number): Promise<boolean>;
    GetMouseButton(button: number): Promise<boolean>;
    getTouchCount(): Promise<number>;
  }

  export interface GodotCSNamespace {
    readonly Input: GodotInputFacade;
  }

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

  export class GodotObjectRef {
    constructor(bridge: GodotBridge, handle: string | number, className?: string, typedClassId?: number);
    readonly bridge: GodotBridge;
    readonly handle: string | number;
    readonly className: string;
    readonly typedClassId?: number;
    toVariant(): GodotObjectHandle;
  }

  export class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> {
    constructor(node: TNode, context: GodotBehaviourContext);
    readonly node: TNode;
    readonly context: GodotBehaviourContext;
    Awake?(): void | Promise<void>;
    Start?(): void | Promise<void>;
    Update?(delta?: number): void | Promise<void>;
    OnDestroy?(): void | Promise<void>;
    OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
  }

  export type GodotBehaviourClass<TNode extends GodotObjectRef = GodotObjectRef> = new (
    node: TNode,
    context: GodotBehaviourContext,
  ) => GodotBehaviour;

  export class GodotBehaviourRegistry {
    register<TNode extends GodotObjectRef = GodotObjectRef>(name: string, BehaviourClass: GodotBehaviourClass<TNode>): this;
    readonly factories: Record<string, (node: GodotObjectRef, context: GodotBehaviourContext) => GodotBehaviour>;
  }

  export class GodotJsBehaviourHost {
    constructor(
      factories: Record<string, (node: GodotObjectRef, context: GodotBehaviourContext) => GodotBehaviour>,
      bridge: GodotBridge,
      context?: GodotBehaviourContext,
    );
    readonly context: GodotBehaviourContext;
    dispatchEvent(event: { readonly type: string; readonly payload?: { readonly [key: string]: GodotVariantInput | unknown } }): Promise<{ readonly status: string; readonly handle?: string }>;
    dispatchTypedLifecycle(
      handle: string,
      methodId: number,
      args?: readonly unknown[],
      metadata?: { readonly [key: string]: unknown },
    ): Promise<{ readonly status: string; readonly handle?: string }>;
    getInstance(handle: string): GodotBehaviour | undefined;
    readonly snapshot: { readonly instanceCount: number; readonly handles: readonly string[] };
  }

  export function createGodotBehaviourContext(
    bridge: GodotBridge,
    options?: GodotBehaviourContextOptions,
  ): GodotBehaviourContext;
}
