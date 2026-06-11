import {
  GodotApiClient,
  type GodotObjectHandle,
  type GodotSignalCallback,
  type GodotSignalEvent,
  type GodotVariant,
  type GodotVariantInput,
  ObjectRef,
  SignalConnection,
  toGodotVariant,
} from "./godot-api.js";

export type GodotPapiClassKind = "object" | "node" | "resource" | "singleton";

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

let nextValueRefId = 1;
let nextRuntimeHandleId = 1;

export class GodotPapiError extends Error {
  constructor(
    message: string,
    readonly code = "godot_papi_error",
    readonly causeValue?: unknown,
  ) {
    super(message);
    this.name = "GodotPapiError";
  }
}

export class GodotPapiScope {
  private readonly values: unknown[] = [null];
  private closed = false;

  add(value: unknown): number {
    this.assertOpen();
    this.values.push(value);
    return this.values.length - 1;
  }

  get(index: number): unknown {
    this.assertOpen();
    if (index < 0 || index >= this.values.length) {
      throw new GodotPapiError(`Scope value index is out of range: ${index}`, "scope_index_out_of_range");
    }
    return this.values[index];
  }

  close(): void {
    this.closed = true;
    this.values.splice(0, this.values.length);
  }

  get size(): number {
    return this.closed ? 0 : this.values.length;
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new GodotPapiError("Scope is already closed.", "scope_closed");
    }
  }
}

export class GodotPapiValueRef<TValue = unknown> {
  constructor(
    readonly id: number,
    private value: TValue,
    private released = false,
  ) {}

  get(): TValue {
    if (this.released) {
      throw new GodotPapiError(`ValueRef has been released: ${this.id}`, "value_ref_released");
    }
    return this.value;
  }

  release(): void {
    this.value = undefined as unknown as TValue;
    this.released = true;
  }

  get isReleased(): boolean {
    return this.released;
  }
}

export class GodotPapiObjectProxy {
  constructor(
    private readonly runtime: GodotPapiRuntime,
    readonly ref: ObjectRef,
  ) {}

  get handle(): string {
    return this.ref.handle;
  }

  get className(): string {
    return this.ref.className;
  }

  toVariant(): GodotObjectHandle {
    return this.ref.toVariant();
  }

  setProperty(name: string, value: GodotVariantInput): Promise<void> {
    return this.runtime.setProperty(this, name, value);
  }

  getProperty<TValue = GodotVariant>(name: string): Promise<TValue> {
    return this.runtime.getProperty<TValue>(this, name);
  }

  callMethod<TValue = GodotVariant>(name: string, args: readonly GodotVariantInput[] = []): Promise<TValue> {
    return this.runtime.callMethod<TValue>(this, name, args);
  }

  signal(name: string): GodotPapiSignal {
    return new GodotPapiSignal(this.runtime, this, name);
  }

  release(): Promise<void> {
    return this.runtime.releaseObject(this);
  }

  isValid(): Promise<boolean> {
    return this.runtime.isObjectValid(this);
  }
}

export class GodotPapiSignal {
  constructor(
    private readonly runtime: GodotPapiRuntime,
    readonly target: GodotPapiObjectProxy,
    readonly signalName: string,
  ) {}

  connect(callback: GodotSignalCallback): Promise<GodotPapiSignalConnection> {
    return this.runtime.connectSignal(this.target, this.signalName, callback);
  }
}

export class GodotPapiSignalConnection {
  constructor(private readonly connection: SignalConnection) {}

  get callbackId(): string {
    return this.connection.callbackId;
  }

  get signalName(): string {
    return this.connection.signalName;
  }

  disconnect(): Promise<void> {
    return this.connection.disconnect();
  }
}

export class GodotPapiObjectMapper {
  private readonly handleToProxy = new Map<string, GodotPapiObjectProxy>();

  constructor(private readonly runtime: GodotPapiRuntime) {}

  wrap(value: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy): GodotPapiObjectProxy {
    if (value instanceof GodotPapiObjectProxy) {
      return value;
    }
    const ref = value instanceof ObjectRef ? value : this.runtime.client.wrapObjectHandle(value);
    const existing = this.handleToProxy.get(ref.handle);
    if (existing) {
      return existing;
    }
    const proxy = new GodotPapiObjectProxy(this.runtime, ref);
    this.handleToProxy.set(ref.handle, proxy);
    return proxy;
  }

  async release(proxy: GodotPapiObjectProxy): Promise<void> {
    await this.runtime.releaseObject(proxy);
  }

  forget(handle: string): void {
    this.handleToProxy.delete(handle);
  }

  get size(): number {
    return this.handleToProxy.size;
  }
}

export class GodotPapiClassRegistry {
  private readonly definitions = new Map<string, GodotPapiClassDefinition>();

  constructor(private readonly runtime: GodotPapiRuntime) {}

  define(definition: GodotPapiClassDefinition): GodotPapiClassFacade {
    if (!definition.className) {
      throw new GodotPapiError("Class definition requires className.", "class_name_required");
    }
    const normalized = normalizeClassDefinition(definition);
    this.definitions.set(normalized.className, normalized);
    return this.getFacade(normalized.className);
  }

  get(className: string): GodotPapiClassDefinition | undefined {
    return this.definitions.get(className);
  }

  has(className: string): boolean {
    return this.definitions.has(className);
  }

  getFacade(className: string): GodotPapiClassFacade {
    const definition = this.definitions.get(className);
    if (!definition) {
      throw new GodotPapiError(`Godot class is not registered: ${className}`, "class_not_registered");
    }
    return {
      className,
      definition,
      newInstance: (...args: readonly GodotVariantInput[]) => this.runtime.createObject(className, args),
      wrap: (handle: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy) => this.runtime.wrapObject(handle),
    };
  }

  property(className: string, propertyName: string): GodotPapiPropertyDefinition | undefined {
    return findMember(this.collectClassChain(className), "properties", propertyName);
  }

  method(className: string, methodName: string): GodotPapiMethodDefinition | undefined {
    return findMember(this.collectClassChain(className), "methods", methodName);
  }

  signal(className: string, signalName: string): GodotPapiSignalDefinition | undefined {
    return findMember(this.collectClassChain(className), "signals", signalName);
  }

  listClassNames(): readonly string[] {
    return [...this.definitions.keys()].sort();
  }

  private collectClassChain(className: string): readonly GodotPapiClassDefinition[] {
    const chain: GodotPapiClassDefinition[] = [];
    let current = this.definitions.get(className);
    while (current) {
      chain.unshift(current);
      current = current.superClassName ? this.definitions.get(current.superClassName) : undefined;
    }
    return chain;
  }
}

export class GodotPapiRuntime {
  readonly objectMapper: GodotPapiObjectMapper;
  readonly classRegistry: GodotPapiClassRegistry;

  private readonly scopes: GodotPapiScope[] = [];
  private readonly valueRefs = new Map<number, GodotPapiValueRef>();
  private lastException: unknown;

  constructor(readonly client: GodotApiClient) {
    this.objectMapper = new GodotPapiObjectMapper(this);
    this.classRegistry = new GodotPapiClassRegistry(this);
  }

  openScope(): GodotPapiScope {
    const scope = new GodotPapiScope();
    this.scopes.push(scope);
    return scope;
  }

  closeScope(scope = this.currentScope()): void {
    const active = this.scopes.pop();
    if (!active || active !== scope) {
      throw new GodotPapiError("Scope close order is invalid.", "scope_order_invalid");
    }
    active.close();
  }

  currentScope(): GodotPapiScope {
    const scope = this.scopes[this.scopes.length - 1];
    if (!scope) {
      throw new GodotPapiError("No active scope.", "scope_missing");
    }
    return scope;
  }

  createValueRef<TValue>(value: TValue): GodotPapiValueRef<TValue> {
    const ref = new GodotPapiValueRef<TValue>(nextValueRefId, value);
    nextValueRefId += 1;
    this.valueRefs.set(ref.id, ref as GodotPapiValueRef);
    return ref;
  }

  getValueRef<TValue = unknown>(id: number): TValue {
    const ref = this.valueRefs.get(id);
    if (!ref) {
      throw new GodotPapiError(`ValueRef does not exist: ${id}`, "value_ref_not_found");
    }
    return ref.get() as TValue;
  }

  releaseValueRef(id: number): void {
    const ref = this.valueRefs.get(id);
    if (!ref) {
      return;
    }
    ref.release();
    this.valueRefs.delete(id);
  }

  defineClass(definition: GodotPapiClassDefinition): GodotPapiClassFacade {
    return this.classRegistry.define(definition);
  }

  getClass(className: string): GodotPapiClassFacade {
    return this.classRegistry.getFacade(className);
  }

  async createObject(className: string, args: readonly GodotVariantInput[] = []): Promise<GodotPapiObjectProxy> {
    const definition = this.classRegistry.get(className);
    if (!definition) {
      throw new GodotPapiError(`Godot class is not registered: ${className}`, "class_not_registered");
    }
    if (args.length > 0) {
      throw new GodotPapiError("Constructor arguments are not supported by the current Godot dispatcher.", "constructor_args_unsupported");
    }
    const handle = `papi_${nextRuntimeHandleId}_${className}`;
    nextRuntimeHandleId += 1;
    const objectHandle = await this.client.callApi<GodotObjectHandle>("papi.class.create", {
      className,
      handle,
      args: args.map(arg => toGodotVariant(arg)),
    });
    return this.wrapObject(objectHandle);
  }

  async getNode(path: string, typeHint = "Node"): Promise<GodotPapiObjectProxy> {
    const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
    nextRuntimeHandleId += 1;
    const objectHandle = await this.client.callApi<GodotObjectHandle>("papi.node.get", {
      path,
      handle,
      typeHint,
    });
    return this.wrapObject(objectHandle);
  }

  async loadResource(path: string, typeHint = "Resource"): Promise<GodotPapiObjectProxy> {
    const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
    nextRuntimeHandleId += 1;
    const objectHandle = await this.client.callApi<GodotObjectHandle>("papi.resource.load", {
      path,
      typeHint,
      handle,
    });
    return this.wrapObject(objectHandle);
  }

  async instantiateScene(path: string): Promise<GodotPapiObjectProxy> {
    const handle = `papi_${nextRuntimeHandleId}_Node`;
    nextRuntimeHandleId += 1;
    const objectHandle = await this.client.callApi<GodotObjectHandle>("papi.scene.instantiate", {
      path,
      handle,
    });
    return this.wrapObject(objectHandle);
  }

  async changeSceneToFile(path: string): Promise<void> {
    await this.client.callApi("papi.scene.change_to_file", { path });
  }

  async reloadCurrentScene(): Promise<void> {
    await this.client.callApi("papi.scene.reload_current", {});
  }

  async getSingleton(name: string, typeHint = name): Promise<GodotPapiObjectProxy> {
    const handle = `papi_${nextRuntimeHandleId}_${typeHint}`;
    nextRuntimeHandleId += 1;
    const objectHandle = await this.client.callApi<GodotObjectHandle>("papi.singleton.get", {
      name,
      typeHint,
      handle,
    });
    return this.wrapObject(objectHandle);
  }

  wrapObject(value: GodotObjectHandle | ObjectRef | GodotPapiObjectProxy): GodotPapiObjectProxy {
    return this.objectMapper.wrap(value);
  }

  async setProperty(proxy: GodotPapiObjectProxy, propertyName: string, value: GodotVariantInput): Promise<void> {
    const property = this.classRegistry.property(proxy.className, propertyName);
    if (property?.readOnly) {
      throw new GodotPapiError(`Property is readonly: ${proxy.className}.${propertyName}`, "property_readonly");
    }
    await this.client.callApi("papi.object.set", {
      target: proxy.handle,
      property: property?.godotName ?? propertyName,
      value,
    });
  }

  async getProperty<TValue = GodotVariant>(proxy: GodotPapiObjectProxy, propertyName: string): Promise<TValue> {
    const property = this.classRegistry.property(proxy.className, propertyName);
    const value = await this.client.callApi<GodotVariant>("papi.object.get", {
      target: proxy.handle,
      property: property?.godotName ?? propertyName,
    });
    return this.normalizeReturnValue(value) as TValue;
  }

  async callMethod<TValue = GodotVariant>(
    proxy: GodotPapiObjectProxy,
    methodName: string,
    args: readonly GodotVariantInput[] = [],
  ): Promise<TValue> {
    const method = this.classRegistry.method(proxy.className, methodName);
    const value = await this.client.callApi<GodotVariant>("papi.object.call", {
      target: proxy.handle,
      method: method?.godotName ?? methodName,
      args,
    });
    return this.normalizeReturnValue(value) as TValue;
  }

  async connectSignal(
    proxy: GodotPapiObjectProxy,
    signalName: string,
    callback: GodotSignalCallback,
  ): Promise<GodotPapiSignalConnection> {
    const signal = this.classRegistry.signal(proxy.className, signalName);
    const connection = await this.client.connectSignalRefWithOperation(
      proxy.ref,
      signal?.godotName ?? signalName,
      event => {
        callback(this.normalizeSignalEvent(event));
      },
      "papi.signal.connect",
      "papi.signal.disconnect",
    );
    return new GodotPapiSignalConnection(connection);
  }

  async releaseObject(proxy: GodotPapiObjectProxy): Promise<void> {
    this.objectMapper.forget(proxy.handle);
    await this.client.callApi("papi.object.release", {
      target: proxy.handle,
    });
  }

  async isObjectValid(proxy: GodotPapiObjectProxy): Promise<boolean> {
    return this.client.callApi<boolean>("papi.object.is_valid", {
      target: proxy.handle,
    });
  }

  async capture<TValue>(operation: () => TValue | Promise<TValue>): Promise<TValue> {
    try {
      const value = await operation();
      this.lastException = undefined;
      return value;
    } catch (error) {
      this.lastException = error;
      throw error;
    }
  }

  getLastException(): unknown {
    return this.lastException;
  }

  snapshot(): GodotPapiRuntimeSnapshot {
    return {
      scopeDepth: this.scopes.length,
      retainedValueRefs: this.valueRefs.size,
      mappedObjects: this.objectMapper.size,
      registeredClasses: this.classRegistry.listClassNames(),
      lastException: this.lastException instanceof Error ? this.lastException.message : undefined,
    };
  }

  private normalizeReturnValue(value: GodotVariant): unknown {
    if (isGodotObjectHandle(value)) {
      return this.wrapObject(value);
    }
    if (Array.isArray(value)) {
      return value.map(item => this.normalizeReturnValue(item));
    }
    if (value && typeof value === "object" && !("__godotType" in value)) {
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        result[key] = this.normalizeReturnValue(item as GodotVariant);
      }
      return result;
    }
    return value;
  }

  private normalizeSignalEvent(event: GodotSignalEvent): GodotSignalEvent {
    return {
      callbackId: event.callbackId,
      signalName: event.signalName,
      args: event.args.map(arg => this.normalizeReturnValue(arg) as GodotVariant),
    };
  }
}

export function createGodotPapiRuntime(client: GodotApiClient): GodotPapiRuntime {
  return new GodotPapiRuntime(client);
}

export function isGodotObjectHandle(value: unknown): value is GodotObjectHandle {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as { readonly __godotType?: unknown }).__godotType === "ObjectRef" &&
      typeof (value as { readonly handle?: unknown }).handle === "string",
  );
}

function normalizeClassDefinition(definition: GodotPapiClassDefinition): GodotPapiClassDefinition {
  return {
    ...definition,
    kind: definition.kind ?? "object",
    properties: (definition.properties ?? []).map(property => ({
      ...property,
      godotName: property.godotName ?? property.name,
    })),
    methods: (definition.methods ?? []).map(method => ({
      ...method,
      godotName: method.godotName ?? method.name,
    })),
    signals: (definition.signals ?? []).map(signal => ({
      ...signal,
      godotName: signal.godotName ?? signal.name,
    })),
  };
}

function findMember<TMember extends { readonly name: string; readonly godotName?: string }>(
  chain: readonly GodotPapiClassDefinition[],
  key: "properties" | "methods" | "signals",
  name: string,
): TMember | undefined {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const members = (chain[index][key] ?? []) as readonly TMember[];
    const found = members.find(member => member.name === name || member.godotName === name);
    if (found) {
      return found as TMember;
    }
  }
  return undefined;
}

export function toGodotPapiVariant(value: GodotVariantInput): GodotVariant {
  return toGodotVariant(value);
}
