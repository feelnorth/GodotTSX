import {
  createGlobalTypedBindingBridge,
  dispatchTypedSignalCallback,
  type NativeTypedBindingBridge,
  type NativeTypedGodotObject,
} from "./godot-typed-api.js";
import { setGodotRuntimeBridge } from "./godot-runtime-context.js";
import { Input } from "./generated/godot.typed.generated.js";

export type GodotVariant =
  | null
  | boolean
  | number
  | string
  | GodotVector3
  | GodotObjectRef
  | NativeTypedGodotObject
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

export interface GodotBehaviourEvent {
  readonly type: string;
  readonly payload?: {
    readonly [key: string]: GodotVariantInput | unknown;
  };
}

export class GodotInputFacade {
  private readonly downState = new Map<number, boolean>();
  private readonly upState = new Map<number, boolean>();

  async GetMouseButtonDown(button: number): Promise<boolean> {
    const pressed = Input.isMouseButtonPressed(button);
    const previous = this.downState.get(button) ?? false;
    this.downState.set(button, pressed);
    return pressed && !previous;
  }

  async GetMouseButtonUp(button: number): Promise<boolean> {
    const pressed = Input.isMouseButtonPressed(button);
    const previous = this.upState.get(button) ?? false;
    this.upState.set(button, pressed);
    return !pressed && previous;
  }

  async GetMouseButton(button: number): Promise<boolean> {
    return Input.isMouseButtonPressed(button);
  }

  async getTouchCount(): Promise<number> {
    return 0;
  }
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

export type GodotJsBehaviourFactory = (
  mb: GodotObjectRef,
  context: GodotBehaviourContext,
) => GodotJsBehaviourInstance;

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

export class GodotObjectRef {
  constructor(readonly nativeObject: NativeTypedGodotObject) {
    if (!isNativeTypedGodotObject(nativeObject)) {
      throw new TypeError("GodotObjectRef requires an engine-returned NativeTypedGodotObject.");
    }
  }

  get className(): string {
    const constructorName = (this.nativeObject as { constructor?: { name?: unknown } }).constructor?.name;
    return typeof constructorName === "string" && constructorName.length > 0
      ? constructorName
      : "Object";
  }

  get handle(): string | number {
    const candidate = this.nativeObject as {
      readonly handle?: unknown;
      readonly typedObjectHandle?: unknown;
      readonly objectHandle?: unknown;
      readonly getInstanceId?: () => unknown;
    };
    for (const value of [candidate.typedObjectHandle, candidate.objectHandle, candidate.handle]) {
      if (typeof value === "string" || typeof value === "number") return value;
    }
    if (typeof candidate.getInstanceId === "function") {
      const value = candidate.getInstanceId();
      if (typeof value === "string" || typeof value === "number") return value;
    }
    return "";
  }

  get typedClassId(): number | undefined {
    const record = this.nativeObject as { readonly typedClassId?: unknown; readonly classId?: unknown };
    if (typeof record.typedClassId === "number") return record.typedClassId;
    return typeof record.classId === "number" ? record.classId : undefined;
  }

  async set(property: string, value: GodotVariantInput): Promise<void> {
    const target = this.nativeObject as Record<string, unknown>;
    const converted = toGodotVariant(value);
    const directProperty = toCamelCase(property);
    const setter = target[`set${capitalize(directProperty)}`];
    if (typeof setter === "function") {
      setter.call(this.nativeObject, converted);
      return;
    }
    target[directProperty] = converted;
  }

  async get<TValue = GodotVariant>(property: string): Promise<TValue> {
    const target = this.nativeObject as Record<string, unknown>;
    const directProperty = toCamelCase(property);
    const getter = target[`get${capitalize(directProperty)}`];
    return (typeof getter === "function"
      ? getter.call(this.nativeObject)
      : target[directProperty]) as TValue;
  }

  async call<TValue = GodotVariant>(method: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    const target = this.nativeObject as Record<string, unknown>;
    const directMethod = target[method] ?? target[toCamelCase(method)];
    if (typeof directMethod !== "function") {
      throw new TypeError(`JSB_METHOD_NOT_BOUND: ${this.className}.${method}`);
    }
    return directMethod.apply(this.nativeObject, args.map(toGodotVariant)) as TValue;
  }

  toVariant(): NativeTypedGodotObject {
    return this.nativeObject;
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
  OnExitTree?(): void | Promise<void>;
  OnDestroy?(): void | Promise<void>;
  OnTriggerEnter?(other: GodotObjectRef): void | Promise<void>;
  _ready?(): void | Promise<void>;
  _process?(delta?: number): void | Promise<void>;
  _physics_process?(delta?: number): void | Promise<void>;
  _input?(event: unknown): void | Promise<void>;
  _exit_tree?(): void | Promise<void>;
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
  private readonly startedHandles = new Set<string>();
  private readonly runtimeContext: GodotBehaviourContext;

  constructor(
    private readonly factories: GodotJsBehaviourFactoryMap,
    context: GodotBehaviourContextOptions = {},
  ) {
    this.runtimeContext = createGodotBehaviourContext(context);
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

  receiveEvent(event: GodotBehaviourEvent): {
    readonly status: string;
    readonly callbackId?: string;
  } {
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
      const existing = this.instances.get(handle);
      if (existing) {
        return this.startRegisteredBehaviour(handle, existing);
      }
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
      const instance = this.instances.get(handle);
      if (!instance) {
        return { status: "missing_instance", handle };
      }
      if (typeof instance._exit_tree === "function") {
        await instance._exit_tree();
      } else if (typeof instance.OnExitTree === "function") {
        await instance.OnExitTree();
      }
      return { status: "exited_tree", handle };
    }
    throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
  }

  /**
   * Register a native Godot ScriptInstance without running a lifecycle hook.
   *
   * Native ScriptLanguage drives `_ready`/`Start` through
   * `dispatchTypedLifecycle`. Keeping construction separate from lifecycle
   * dispatch prevents a CommonJS bundle from running `Start` twice (once at
   * registration and once for Godot's READY notification).
   */
  registerTypedInstance(
    handle: string,
    metadata: { readonly [key: string]: unknown } = {},
  ): { readonly status: string; readonly handle?: string } {
    return this.registerBehaviourInstance(
      normalizeTypedLifecyclePayload(handle, metadata, undefined),
    );
  }

  async unregisterTypedInstance(
    handle: string,
  ): Promise<{ readonly status: string; readonly handle?: string }> {
    return this.destroyBehaviour({
      type: "godot.behaviour.destroy",
      payload: { handle },
    });
  }

  getInstance(handle: string): GodotJsBehaviourInstance | undefined {
    return this.instances.get(handle);
  }

  get snapshot(): {
    readonly instanceCount: number;
    readonly handles: readonly string[];
    readonly startedInstanceCount: number;
    readonly startedHandles: readonly string[];
  } {
    return {
      instanceCount: this.instances.size,
      handles: [...this.instances.keys()].sort(),
      startedInstanceCount: this.startedHandles.size,
      startedHandles: [...this.startedHandles].sort(),
    };
  }

  private async startBehaviour(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const handle = String(payload.handle ?? "");
    const registration = this.registerBehaviourInstance(payload);
    if (registration.status !== "registered") {
      return registration;
    }
    const instance = this.instances.get(handle);
    if (!instance) {
      return { status: "missing_instance", handle };
    }
    return this.startRegisteredBehaviour(handle, instance, false);
  }

  private async startRegisteredBehaviour(
    handle: string,
    instance: GodotJsBehaviourInstance,
    preferReadyHook = true,
  ): Promise<{ readonly status: string; readonly handle?: string }> {
    if (this.startedHandles.has(handle)) {
      return { status: "already_started", handle };
    }
    if (typeof instance.Awake === "function") {
      await instance.Awake();
    }
    if (preferReadyHook && typeof instance._ready === "function") {
      await instance._ready();
    } else if (typeof instance.Start === "function") {
      await instance.Start();
    }
    this.startedHandles.add(handle);
    return { status: "started", handle };
  }

  private registerBehaviourInstance(
    payload: { readonly [key: string]: unknown },
  ): { readonly status: string; readonly handle?: string } {
    const className = String(payload.className ?? "");
    const handle = String(payload.handle ?? "");
    if (!className || !handle) {
      return { status: "missing_start_payload", handle: handle || undefined };
    }
    if (this.instances.has(handle)) {
      return { status: "already_registered", handle };
    }
    const factory = this.factories[className];
    if (typeof factory !== "function") {
      return { status: "missing_factory", handle };
    }
    const mb = wrapBehaviourObject(payload.object);
    const instance = factory(mb, this.runtimeContext);
    this.instances.set(handle, instance);
    return { status: "registered", handle };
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
    try {
      if (typeof instance.OnDestroy === "function") {
        await instance.OnDestroy();
      }
    } finally {
      this.startedHandles.delete(handle);
      this.instances.delete(handle);
    }
    return { status: "destroyed", handle };
  }

  private async triggerEnter(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    const payload = event.payload ?? {};
    const handle = String(payload.handle ?? "");
    const instance = this.instances.get(handle);
    if (!instance || typeof instance.OnTriggerEnter !== "function") {
      return { status: "missing_instance", handle };
    }
    const other = wrapBehaviourObject(payload.other);
    await instance.OnTriggerEnter(other);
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
  if (methodId === 5) return instance._exit_tree?.() ?? instance.OnExitTree?.();
  throw new Error(`JSB_METHOD_NOT_BOUND: lifecycle method ${methodId}`);
}

export function createDefaultGodotBehaviourContext(): GodotBehaviourContext {
  const typedBridge = createGlobalTypedBindingBridge();
  return {
    typedBridge,
    CS: createGodotCSNamespace(),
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
  options: GodotBehaviourContextOptions = {},
): GodotBehaviourContext {
  const typedBridge = options.typedBridge ?? createGlobalTypedBindingBridge();
  const context: GodotBehaviourContext = {
    typedBridge,
    CS: options.CS ?? createGodotCSNamespace(),
    now: options.now ?? (() => Date.now()),
    setTimeout: options.setTimeout ?? ((callback, ms) => {
      const timer = (globalThis as { setTimeout?: (handler: () => void, timeout?: number) => unknown }).setTimeout;
      if (typeof timer === "function") return timer(callback, ms);
      callback();
      return undefined;
    }),
    recordEvent: options.recordEvent,
  };
  setGodotRuntimeBridge(typedBridge);
  return context;
}

export function createGodotCSNamespace(): GodotCSNamespace {
  return { Input: new GodotInputFacade() };
}

export function wrapGodotObject(value: NativeTypedGodotObject | GodotObjectRef): GodotObjectRef {
  if (value instanceof GodotObjectRef) {
    return value;
  }
  return new GodotObjectRef(value);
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
  if (isNativeTypedGodotObject(value)) {
    return value;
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

function wrapBehaviourObject(value: unknown): GodotObjectRef {
  if (value instanceof GodotObjectRef) return value;
  if (isNativeTypedGodotObject(value)) return new GodotObjectRef(value);
  throw new TypeError("JSB_OBJECT_DISPOSED: lifecycle payload must contain an engine-returned NativeTypedGodotObject.");
}

function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.getInstanceId === "function" ||
    typeof candidate.getClass === "function" ||
    typeof candidate.free === "function" ||
    typeof candidate.call === "function"
  ) {
    return true;
  }
  const marker = (value as { readonly __godotType?: unknown }).__godotType;
  if (marker === "ObjectRef" || marker === "TypedObjectRef") return false;
  return false;
}

function toCamelCase(value: string): string {
  return value.replace(/_([a-z0-9])/g, (_match, character: string) => character.toUpperCase());
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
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
    object: source.object,
  };
}
