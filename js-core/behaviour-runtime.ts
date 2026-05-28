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
  readonly __godotType: "ObjectRef";
  readonly handle: string;
  readonly className?: string;
}

export interface GodotBridge {
  call<TValue = GodotVariant>(op: string, params: Record<string, GodotVariantInput>): TValue | Promise<TValue>;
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
}

export type GodotJsBehaviourFactory = (
  mb: GodotObjectRef,
  context: GodotBehaviourContext,
) => GodotJsBehaviourInstance;

export type GodotJsBehaviourFactoryMap = Record<string, GodotJsBehaviourFactory>;

export interface GodotBehaviourInputState {
  mouseDown: boolean;
  mouseUp: boolean;
  touchCount: number;
}

export interface GodotBehaviourContext {
  readonly bridge: GodotBridge;
  readonly input: GodotBehaviourInputState;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}

export interface GodotBehaviourContextOptions {
  readonly input?: Partial<GodotBehaviourInputState>;
  readonly now?: () => number;
  readonly setTimeout?: (callback: () => void, ms: number) => unknown;
  readonly recordEvent?: (type: string, detail?: GodotVariantInput) => void;
}

export class GodotObjectRef {
  constructor(
    readonly bridge: GodotBridge,
    readonly handle: string,
    readonly className = "Object",
  ) {}

  async set(property: string, value: GodotVariantInput): Promise<void> {
    await this.bridge.call("papi.object.set", {
      target: this.handle,
      property,
      value: toGodotVariant(value),
    });
  }

  async get<TValue = GodotVariant>(property: string): Promise<TValue> {
    return this.bridge.call<TValue>("papi.object.get", {
      target: this.handle,
      property,
    });
  }

  async call<TValue = GodotVariant>(method: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    return this.bridge.call<TValue>("papi.object.call", {
      target: this.handle,
      method,
      args: args.map(toGodotVariant),
    });
  }

  toVariant(): GodotObjectHandle {
    return {
      __godotType: "ObjectRef",
      handle: this.handle,
      className: this.className,
    };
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
    this.runtimeContext = context ?? createDefaultGodotBehaviourContext(bridge);
  }

  get context(): GodotBehaviourContext {
    return this.runtimeContext;
  }

  async dispatchEvent(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    this.applyInputEvent(event);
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

  private applyInputEvent(event: GodotBehaviourEvent): void {
    const payload = event.payload ?? {};
    if (event.type === "wechat.touch_start" || event.type === "wechat.touch_move") {
      const touches = Array.isArray(payload.touches) ? payload.touches : [];
      this.runtimeContext.input.touchCount = Math.max(1, touches.length);
      this.runtimeContext.input.mouseDown = event.type === "wechat.touch_start";
      this.runtimeContext.input.mouseUp = false;
      return;
    }
    if (event.type === "wechat.touch_end" || event.type === "wechat.touch_cancel") {
      this.runtimeContext.input.touchCount = 0;
      this.runtimeContext.input.mouseDown = false;
      this.runtimeContext.input.mouseUp = true;
    }
  }
}

export function createDefaultGodotBehaviourContext(bridge: GodotBridge): GodotBehaviourContext {
  return {
    bridge,
    input: {
      mouseDown: false,
      mouseUp: false,
      touchCount: 0,
    },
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
  return {
    bridge,
    input: {
      ...defaults.input,
      ...options.input,
    },
    now: options.now ?? defaults.now,
    setTimeout: options.setTimeout ?? defaults.setTimeout,
    recordEvent: options.recordEvent,
  };
}

export function wrapGodotObject(bridge: GodotBridge, value: GodotObjectHandle | GodotObjectRef): GodotObjectRef {
  if (value instanceof GodotObjectRef) {
    return value;
  }
  return new GodotObjectRef(bridge, value.handle, value.className ?? "Object");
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
    (value as { readonly __godotType?: unknown }).__godotType === "ObjectRef" &&
    typeof (value as { readonly handle?: unknown }).handle === "string"
  ) {
    const handle = value as GodotObjectHandle;
    return {
      __godotType: "ObjectRef",
      handle: handle.handle,
      className: handle.className ?? fallbackClassName,
    };
  }
  return {
    __godotType: "ObjectRef",
    handle: fallbackHandle,
    className: fallbackClassName,
  };
}
