import {
  createGodotBridgeTypedBindingBridge,
  dispatchTypedCallableCallback,
  dispatchTypedSignalCallback,
  type NativeTypedBindingBridge,
} from "./godot-typed-api.js";
import { setGodotRuntimeBridge } from "./godot-runtime-context.js";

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
  readonly typedObjectHandle?: string | number;
  readonly objectHandle?: string | number;
}

export interface GodotBridge {
  call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariantInput>): TValue | Promise<TValue>;
}

const TYPED_INPUT_GET_MOUSE_BUTTON_DOWN = 6001;
const TYPED_INPUT_GET_MOUSE_BUTTON_UP = 6002;
const TYPED_INPUT_GET_MOUSE_BUTTON = 6003;
const TYPED_INPUT_GET_TOUCH_COUNT = 6004;

export class GodotInputFacade {
  constructor(private readonly bridge: GodotBridge) {}

  async GetMouseButtonDown(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON_DOWN,
      args: [button],
    });
  }

  async GetMouseButtonUp(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON_UP,
      args: [button],
    });
  }

  async GetMouseButton(button: number): Promise<boolean> {
    return this.bridge.call<boolean>("typed.input.call", {
      methodId: TYPED_INPUT_GET_MOUSE_BUTTON,
      args: [button],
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

export type GodotJsBehaviourFactory = (
  mb: GodotObjectRef,
  context: GodotBehaviourContext,
) => GodotJsBehaviourInstance;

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

export class GodotObjectRef {
  constructor(
    readonly bridge: GodotBridge,
    readonly handle: string | number,
    readonly className = "Object",
    readonly typedClassId?: number,
  ) {}

  async set(property: string, value: GodotVariantInput): Promise<void> {
    await this.bridge.call("typed.object.set", {
      target: this.handle,
      property,
      value: toGodotVariant(value),
    });
  }

  async get<TValue = GodotVariant>(property: string): Promise<TValue> {
    return this.bridge.call<TValue>("typed.object.get", {
      target: this.handle,
      property,
    });
  }

  async call<TValue = GodotVariant>(method: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    return this.bridge.call<TValue>("typed.object.call", {
      target: this.handle,
      method,
      args: args.map(toGodotVariant),
    });
  }

  toVariant(): GodotObjectHandle {
    const result: GodotObjectHandle = {
      __godotType: "ObjectRef",
      handle: this.handle,
      className: this.className,
    };
    if (this.typedClassId !== undefined) {
      return {
        ...result,
        __godotType: "TypedObjectRef",
        typedClassId: this.typedClassId,
        classId: this.typedClassId,
        typedObjectHandle: this.handle,
        objectHandle: this.handle,
      };
    }
    return result;
  }
}

export class GodotBehaviour<TNode extends GodotObjectRef = GodotObjectRef> implements GodotJsBehaviourInstance {
  constructor(
    readonly node: TNode,
    readonly context: GodotBehaviourContext,
  ) {}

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
  private readonly runtimeContext: GodotBehaviourContext;

  constructor(
    private readonly factories: GodotJsBehaviourFactoryMap,
    private readonly bridge: GodotBridge,
    context?: GodotBehaviourContext,
  ) {
    this.runtimeContext = createGodotBehaviourContext(bridge, context);
    setGodotRuntimeBridge(this.runtimeContext.typedBridge);
  }

  get context(): GodotBehaviourContext {
    return this.runtimeContext;
  }

  async dispatchEvent(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    if (event.type === "godot.behaviour.start") {
      return this.startBehaviour(event);
    }
    if (event.type === "godot.behaviour.update") {
      return this.updateBehaviour(event);
    }
    if (event.type === "godot.behaviour.destroy") {
      return this.destroyBehaviour(event);
    }
    if (event.type === "godot.behaviour.trigger_enter") {
      return this.triggerEnter(event);
    }
    return { status: "ignored" };
  }

  receiveEvent(event: GodotBehaviourEvent): { readonly status: string; readonly callbackId?: string } {
    if (event.type === "godot.callable") {
      const callbackId = typeof event.payload?.callbackId === "string" ? event.payload.callbackId : "";
      const dispatched = dispatchTypedCallableCallback({
        callbackId,
        args: Array.isArray(event.payload?.args) ? event.payload.args : [],
      });
      return dispatched !== false
        ? { status: "callable_dispatched", callbackId }
        : { status: "callable_callback_missing", callbackId };
    }
    if (event.type !== "godot.signal") {
      return { status: "ignored" };
    }
    const callbackId = typeof event.payload?.callbackId === "string" ? event.payload.callbackId : "";
    const dispatched = dispatchTypedSignalCallback({
      callbackId,
      signalName: event.payload?.signalName,
      args: Array.isArray(event.payload?.args) ? event.payload.args : [],
    });
    return dispatched ? { status: "signal_dispatched", callbackId } : { status: "signal_callback_missing", callbackId };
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
    const instance = factory(mb, this.runtimeContext);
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

export function createDefaultGodotBehaviourContext(bridge: GodotBridge): GodotBehaviourContext {
  const typedBridge = createGodotBridgeTypedBindingBridge(bridge);
  return {
    bridge,
    typedBridge,
    CS: createGodotCSNamespace(bridge),
    now: () => Date.now(),
    setTimeout: (callback, ms) => {
      const timer = (globalThis as { setTimeout?: (handler: () => void, timeout?: number) => unknown }).setTimeout;
      if (typeof timer === "function") {
        return timer(callback, ms);
      }
      callback();
      return undefined;
    },
  };
}

export function createGodotBehaviourContext(
  bridge: GodotBridge,
  options: GodotBehaviourContextOptions = {},
): GodotBehaviourContext {
  const defaults = createDefaultGodotBehaviourContext(bridge);
  const typedBridge = options.typedBridge ?? defaults.typedBridge;
  const context = {
    bridge,
    typedBridge,
    CS: options.CS ?? defaults.CS,
    now: options.now ?? defaults.now,
    setTimeout: options.setTimeout ?? defaults.setTimeout,
    recordEvent: options.recordEvent,
  };
  setGodotRuntimeBridge(typedBridge);
  return context;
}

export function createGodotCSNamespace(bridge: GodotBridge): GodotCSNamespace {
  return {
    Input: new GodotInputFacade(bridge),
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
      __godotType: "ObjectRef",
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
