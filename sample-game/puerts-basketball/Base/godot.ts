export type GodotVariant =
  | null
  | boolean
  | number
  | string
  | GodotVector3
  | GodotObjectHandle
  | readonly GodotVariant[]
  | { readonly [key: string]: GodotVariant };

export type GodotVariantInput =
  | undefined
  | GodotVariant
  | GodotObjectRef
  | readonly GodotVariantInput[]
  | { readonly [key: string]: GodotVariantInput };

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
  readonly typedObjectHandle?: number;
  readonly objectHandle?: number;
}

export interface GodotBridge {
  call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariantInput>): TValue | Promise<TValue>;
}

const TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
const TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
const TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
const TYPED_INPUT_GET_TOUCH_COUNT = 6004;

export const TYPED_CLASS = {
  Object: 1000,
  Node: 1001,
  Node3D: 1002,
  RigidBody3D: 1003,
  Resource: 1004,
  PackedScene: 1005,
  ResourceLoader: 1006,
} as const;

const typedClassIds: Record<string, number> = {
  Object: TYPED_CLASS.Object,
  Node: TYPED_CLASS.Node,
  Node3D: TYPED_CLASS.Node3D,
  RigidBody3D: TYPED_CLASS.RigidBody3D,
  Resource: TYPED_CLASS.Resource,
  PackedScene: TYPED_CLASS.PackedScene,
  ResourceLoader: TYPED_CLASS.ResourceLoader,
};

const typedObjectMethodIds: Record<string, number> = {
  get_instance_id: 3000,
  apply_central_impulse: 3001,
  get_node: 3002,
  add_child: 3003,
  remove_child: 3004,
  queue_free: 3005,
  instantiate: 3006,
  load: 3007,
  exists: 3008,
};

const typedObjectPropertyIds: Record<string, number> = {
  position: 4001,
  mass: 4002,
  freeze: 4003,
  linear_velocity: 4004,
  name: 4005,
  resource_path: 4006,
};

export interface GodotBehaviourEvent {
  readonly type: string;
  readonly payload?: {
    readonly [key: string]: GodotVariantInput | unknown;
  };
}

export class GodotInputFacade {
  constructor(private readonly bridge: GodotBridge) {}

  async GetMouseButtonDown(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON_DOWN,
      args: [toGodotVariant(button)],
    });
  }

  async GetMouseButtonUp(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON_UP,
      args: [toGodotVariant(button)],
    });
  }

  async GetMouseButton(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON,
      args: [toGodotVariant(button)],
    });
  }

  async getTouchCount(): Promise<number> {
    return this.bridge.call<number>("typed.input.call", {
      methodId: TYPED_INPUT_GET_TOUCH_COUNT,
      args: [],
    });
  }
}

export interface GodotCSNamespace {
  readonly Input: GodotInputFacade;
  readonly ResourceLoader: GodotObjectRef;
}

export interface GodotJsBehaviourInstance {
  Awake?(): void | Promise<void>;
  Start?(): void | Promise<void>;
  Update?(delta?: number): void | Promise<void>;
  OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
  OnDestroy?(): void | Promise<void>;
  _ready?(): void | Promise<void>;
  _process?(delta?: number): void | Promise<void>;
  _physics_process?(delta?: number): void | Promise<void>;
  _input?(event: unknown): void | Promise<void>;
}

export type GodotJsBehaviourFactory = (
  mb: GodotObjectRef,
  context: GodotBasketballContext,
) => GodotJsBehaviourInstance;

export type GodotJsBehaviourFactoryMap = Record<string, GodotJsBehaviourFactory>;

export interface GodotBasketballContext {
  readonly bridge: GodotBridge;
  readonly CS: GodotCSNamespace;
  readonly runtimeKind?: string;
  readonly platform?: string;
  behaviourHost?: GodotJsBehaviourHost;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
  readonly [extension: string]: any;
}

export type GodotBehaviourContext = GodotBasketballContext;

export interface GodotBehaviourContextOptions {
  readonly now?: () => number;
  readonly setTimeout?: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}

export class GodotObjectRef {
  readonly typedClassId: number;
  readonly typedObjectHandle?: number;

  constructor(
    readonly bridge: GodotBridge,
    readonly handle: string | number,
    readonly className = "Object",
    typedClassId?: number,
  ) {
    this.typedClassId = typedClassId ?? typedClassIds[className] ?? TYPED_CLASS.Object;
    this.typedObjectHandle = typeof handle === "number" && Number.isFinite(handle) ? handle : undefined;
  }

  async set(property: string, value: GodotVariantInput): Promise<void> {
    const propertyId = typedObjectPropertyIds[property];
    if (propertyId === undefined) {
      throw new Error(`JSB_PROPERTY_NOT_BOUND: ${property}`);
    }
    await this.bridge.call("typed.object.set", {
      target: this.handle,
      typedClassId: this.typedClassId,
      typedObjectHandle: this.typedObjectHandle,
      propertyId,
      value: toGodotVariant(value),
    });
  }

  async get<TValue = GodotVariant>(property: string): Promise<TValue> {
    const propertyId = typedObjectPropertyIds[property];
    if (propertyId === undefined) {
      throw new Error(`JSB_PROPERTY_NOT_BOUND: ${property}`);
    }
    return this.bridge.call<TValue>("typed.object.get", {
      target: this.handle,
      typedClassId: this.typedClassId,
      typedObjectHandle: this.typedObjectHandle,
      propertyId,
    });
  }

  async call<TValue = GodotVariant>(method: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    const methodId = typedObjectMethodIds[method];
    if (methodId === undefined) {
      throw new Error(`JSB_METHOD_NOT_BOUND: ${method}`);
    }
    return this.bridge.call<TValue>("typed.object.call", {
      target: this.handle,
      typedClassId: this.typedClassId,
      typedObjectHandle: this.typedObjectHandle,
      methodId,
      args: args.map(toGodotVariant),
    });
  }

  asClass(className: string): GodotObjectRef {
    return new GodotObjectRef(this.bridge, this.typedObjectHandle ?? this.handle, className, typedClassIds[className] ?? this.typedClassId);
  }

  toVariant(): GodotObjectHandle {
    if (this.typedObjectHandle !== undefined) {
      return {
        __godotType: "TypedObjectRef",
        handle: this.typedObjectHandle,
        className: this.className,
        typedClassId: this.typedClassId,
        typedObjectHandle: this.typedObjectHandle,
        objectHandle: this.typedObjectHandle,
      };
    }
    return {
      __godotType: "ObjectRef",
      handle: this.handle,
      className: this.className,
      typedClassId: this.typedClassId,
    };
  }
}

export class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> implements GodotJsBehaviourInstance {
  public readonly _mb: TNode;
  public readonly node: TNode;

  constructor(
    mb: TNode,
    readonly context: GodotBehaviourContext,
  ) {
    this._mb = mb;
    this.node = mb;
  }

  Awake?(): void | Promise<void>;
  Start?(): void | Promise<void>;
  Update?(delta?: number): void | Promise<void>;
  OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
  OnDestroy?(): void | Promise<void>;
  _ready?(): void | Promise<void>;
  _process?(delta?: number): void | Promise<void>;
  _physics_process?(delta?: number): void | Promise<void>;
  _input?(event: unknown): void | Promise<void>;
}

export type GodotBehaviourClass<TNode extends GodotObjectRef = GodotObjectRef> = new (
  node: TNode,
  context: GodotBehaviourContext,
) => GodotJsBehaviourInstance;

export class GodotBehaviourRegistry {
  private readonly registeredFactories: GodotJsBehaviourFactoryMap = {};

  register<TNode extends GodotObjectRef = GodotObjectRef>(
    name: string,
    BehaviourClass: GodotBehaviourClass<TNode>,
  ): this {
    this.registeredFactories[name] = (node, context) => new BehaviourClass(node as TNode, context);
    return this;
  }

  get factories(): GodotJsBehaviourFactoryMap {
    return { ...this.registeredFactories };
  }
}

export class GodotJsBehaviourHost {
  private readonly instances = new Map<string, GodotJsBehaviourInstance>();
  private readonly context: GodotBasketballContext;

  constructor(
    private readonly factories: GodotJsBehaviourFactoryMap,
    private readonly bridge: GodotBridge,
    context?: GodotBasketballContext,
  ) {
    this.context = createGodotBehaviourContext(bridge, context);
    this.context.behaviourHost = this;
  }

  async dispatchEvent(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    if (event.type === "godot.behaviour.start") {
      return this.startBehaviour(event);
    }
    if (event.type === "godot.behaviour.update") {
      return this.updateBehaviour(event);
    }
    if (event.type === "godot.behaviour.trigger_enter") {
      return this.triggerEnter(event);
    }
    if (event.type === "godot.behaviour.destroy") {
      return this.destroyBehaviour(event);
    }
    return { status: "ignored" };
  }

  async dispatchTypedLifecycle(
    handle: string,
    methodId: number,
    args: readonly unknown[] = [],
    metadata: { readonly [key: string]: unknown } = {},
  ): Promise<{ readonly status: string; readonly handle?: string }> {
    if (methodId === 1) {
      return this.startBehaviour({
        type: "godot.behaviour.start",
        payload: normalizeTypedLifecyclePayload(handle, metadata, args[0]),
      });
    }
    if (methodId === 2) {
      const instance = this.instances.get(handle);
      if (instance && typeof instance._process === "function") {
        await instance._process(Number(args[0] ?? 0));
        return { status: "updated", handle };
      }
      return this.updateBehaviour({
        type: "godot.behaviour.update",
        payload: { handle, delta: Number(args[0] ?? 0) },
      });
    }
    if (methodId === 3) {
      const instance = this.instances.get(handle);
      if (!instance || typeof instance._physics_process !== "function") {
        return { status: "missing_instance", handle };
      }
      await instance._physics_process(Number(args[0] ?? 0));
      return { status: "physics_updated", handle };
    }
    if (methodId === 4) {
      const instance = this.instances.get(handle);
      if (!instance || typeof instance._input !== "function") {
        return { status: "missing_instance", handle };
      }
      await instance._input(args[0]);
      return { status: "input_dispatched", handle };
    }
    if (methodId === 5) {
      return this.destroyBehaviour({
        type: "godot.behaviour.destroy",
        payload: { handle },
      });
    }
    throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
  }

  getInstance(handle: string): GodotJsBehaviourInstance | undefined {
    return this.instances.get(handle);
  }

  get snapshot(): { readonly instanceCount: number; readonly handles: readonly string[] } {
    return {
      instanceCount: this.instances.size,
      handles: [...this.instances.keys()].sort(),
    };
  }

  private async startBehaviour(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const className = String(payload.className ?? "");
    const handle = String(payload.handle ?? "");
    if (!className || !handle) {
      return { status: "missing_start_payload" };
    }
    const factory = this.factories[className];
    if (typeof factory !== "function") {
      return { status: "missing_factory", handle };
    }
    const objectHandle = normalizeObjectHandle(payload.object, handle, className);
    const mb = wrapGodotObject(this.bridge, objectHandle);
    const instance = factory(mb, this.context);
    this.instances.set(handle, instance);
    if (typeof instance.Awake === "function") {
      await instance.Awake();
    }
    if (typeof instance.Start === "function") {
      await instance.Start();
    }
    return { status: "started", handle };
  }

  private async updateBehaviour(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const handle = String(payload.handle ?? "");
    const instance = this.instances.get(handle);
    if (!instance || typeof instance.Update !== "function") {
      return { status: "missing_instance", handle };
    }
    const delta = typeof payload.delta === "number" ? payload.delta : undefined;
    await instance.Update(delta);
    return { status: "updated", handle };
  }

  private async triggerEnter(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const handle = String(payload.handle ?? "");
    const instance = this.instances.get(handle);
    if (!instance || typeof instance.OnTriggerEnter !== "function") {
      return { status: "missing_instance", handle };
    }
    const other = normalizeObjectHandle(payload.other, "trigger_other", "Object");
    await instance.OnTriggerEnter(wrapGodotObject(this.bridge, other));
    return { status: "triggered", handle };
  }

  private async destroyBehaviour(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const handle = String(payload.handle ?? "");
    const instance = this.instances.get(handle);
    if (!instance) {
      return { status: "missing_instance", handle };
    }
    if (typeof instance.OnDestroy === "function") {
      await instance.OnDestroy();
    }
    this.instances.delete(handle);
    return { status: "destroyed", handle };
  }
}

export function createDefaultBasketballContext(bridge: GodotBridge): GodotBasketballContext {
  return {
    bridge,
    CS: createGodotCSNamespace(bridge),
    now: () => Date.now(),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
  };
}

export function createGodotBehaviourContext(
  bridge: GodotBridge,
  options: GodotBehaviourContextOptions = {},
): GodotBehaviourContext {
  const defaults = createDefaultBasketballContext(bridge);
  return {
    ...options,
    bridge,
    CS: (options as Partial<GodotBehaviourContext>).CS ?? defaults.CS,
    now: options.now ?? defaults.now,
    setTimeout: options.setTimeout ?? defaults.setTimeout,
    recordEvent: options.recordEvent,
  };
}

export function createGodotCSNamespace(bridge: GodotBridge): GodotCSNamespace {
  return {
    Input: new GodotInputFacade(bridge),
    ResourceLoader: new GodotObjectRef(bridge, "ResourceLoader", "ResourceLoader", TYPED_CLASS.ResourceLoader),
  };
}

export function wrapGodotObject(bridge: GodotBridge, value: GodotObjectHandle | GodotObjectRef): GodotObjectRef {
  if (value instanceof GodotObjectRef) {
    return value;
  }
  return new GodotObjectRef(
    bridge,
    value.typedObjectHandle ?? value.objectHandle ?? value.handle,
    value.className ?? "Object",
    value.typedClassId ?? value.classId,
  );
}

export function vector3(x: number, y: number, z: number): GodotVector3 {
  return { __godotType: "Vector3", x, y, z };
}

export function toGodotVariant(value: GodotVariantInput): GodotVariant {
  if (value === undefined) {
    return null;
  }
  if (value instanceof GodotObjectRef) {
    return value.toVariant();
  }
  if (Array.isArray(value)) {
    return value.map(toGodotVariant);
  }
  if (value && typeof value === "object" && "__godotType" in value) {
    return value as GodotVariant;
  }
  if (value && typeof value === "object") {
    const result: Record<string, GodotVariant> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = toGodotVariant(item);
    }
    return result;
  }
  return value;
}

export function dispatchTypedLifecycle(
  instance: GodotJsBehaviourInstance,
  methodId: number,
  args: readonly unknown[] = [],
): unknown {
  if (!instance) {
    throw new Error("JSB_OBJECT_DISPOSED: script instance is not registered");
  }
  if (methodId === 1) return instance._ready?.() ?? instance.Start?.();
  if (methodId === 2) return instance._process?.(Number(args[0] ?? 0)) ?? instance.Update?.(Number(args[0] ?? 0));
  if (methodId === 3) return instance._physics_process?.(Number(args[0] ?? 0));
  if (methodId === 4) return instance._input?.(args[0]);
  if (methodId === 5) return instance.OnDestroy?.();
  throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}

function normalizeObjectHandle(value: unknown, fallbackHandle: string, fallbackClassName: string): GodotObjectHandle {
  if (
    value &&
    typeof value === "object" &&
    ((value as { readonly __godotType?: unknown }).__godotType === "ObjectRef" ||
      (value as { readonly __godotType?: unknown }).__godotType === "TypedObjectRef") &&
    (typeof (value as { readonly handle?: unknown }).handle === "string" ||
      typeof (value as { readonly handle?: unknown }).handle === "number")
  ) {
    const handle = value as GodotObjectHandle;
    return {
      __godotType: handle.__godotType,
      handle: handle.typedObjectHandle ?? handle.objectHandle ?? handle.handle,
      className: handle.className ?? fallbackClassName,
      typedClassId: handle.typedClassId ?? handle.classId,
      typedObjectHandle: handle.typedObjectHandle ?? handle.objectHandle,
      objectHandle: handle.objectHandle,
    };
  }
  return {
    __godotType: "ObjectRef",
    handle: fallbackHandle,
    className: fallbackClassName,
  };
}

function normalizeTypedLifecyclePayload(
  handle: string,
  metadata: { readonly [key: string]: unknown },
  firstArg: unknown,
): { readonly [key: string]: GodotVariantInput | unknown } {
  const source =
    firstArg && typeof firstArg === "object" && !Array.isArray(firstArg)
      ? { ...metadata, ...(firstArg as { readonly [key: string]: unknown }) }
      : metadata;
  const className = String(source.className ?? source.name ?? "");
  return {
    ...source,
    className,
    handle,
    object: normalizeObjectHandle(source.object, handle, className || "Object"),
  };
}
