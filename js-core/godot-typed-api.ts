import { setGodotRuntimeBridge } from "./godot-runtime-context.js";

export type TypedObjectHandle = number;
export type GodotVariant = unknown;
export type GodotTypedValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | Vector3
  | TypedGodotObject
  | NativeTypedGodotObject
  | GodotVariant;

export interface NativeTypedGodotObject {
  objectHandle?: TypedObjectHandle;
  handle?: TypedObjectHandle;
  typedObjectHandle?: TypedObjectHandle;
  call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
  getProperty?(propertyId: number): GodotVariant;
  setProperty?(propertyId: number, value: GodotTypedValue): GodotVariant;
  connectSignal?(signalId: number, callbackId: string): GodotVariant;
}

export interface NativeTypedBindingBridge {
  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
  constructObject(classId: number, className: string): NativeTypedGodotObject;
  freeObject(objectHandle: TypedObjectHandle): void;
  queueFreeObject(objectHandle: TypedObjectHandle): void;
  callTypedMethod(
    classId: number,
    objectHandle: TypedObjectHandle,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
  getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant;
  setTypedProperty(
    classId: number,
    objectHandle: TypedObjectHandle,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant;
  connectTypedSignal(
    classId: number,
    objectHandle: TypedObjectHandle,
    signalId: number,
    callbackId: string,
  ): GodotVariant;
  callSingletonTypedMethod(classId: number, methodId: number, args: readonly GodotTypedValue[]): GodotVariant;
}

export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
  new (
    objectHandle?: TypedObjectHandle | NativeTypedGodotObject,
    classId?: number,
  ): T;
  readonly typedClassId: number;
}

export class Vector3 {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly z: number,
  ) {}

  toTypedBuffer(target: Float64Array, offset: number): void {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
  }

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z];
  }
}

function isNativeTypedGodotObject(value: unknown): value is NativeTypedGodotObject {
  return value !== null && typeof value === "object" && typeof (value as { call?: unknown }).call === "function";
}

function readTypedObjectHandle(value: unknown): TypedObjectHandle | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as { handle?: unknown; objectHandle?: unknown; typedObjectHandle?: unknown };
  for (const candidate of [record.objectHandle, record.typedObjectHandle, record.handle]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function normalizeTypedArgument(value: GodotTypedValue): GodotTypedValue {
  if (value instanceof TypedGodotObject) {
    return value.toNativeTypedObject();
  }
  return value;
}

export class TypedGodotObject {
  static readonly typedClassId: number = 0;
  readonly typedClassId: number;
  readonly typedObjectHandle: TypedObjectHandle;
  protected readonly bridge: NativeTypedBindingBridge;
  private readonly nativeObject?: NativeTypedGodotObject;

  constructor(
    bridge: NativeTypedBindingBridge,
    classId: number,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
  ) {
    this.bridge = bridge;
    this.typedClassId = classId;
    if (typeof objectHandle === "number") {
      this.typedObjectHandle = objectHandle;
      return;
    }
    if (!isNativeTypedGodotObject(objectHandle)) {
      throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires a numeric handle or native typed object.");
    }
    this.nativeObject = objectHandle;
    this.typedObjectHandle = readTypedObjectHandle(objectHandle) ?? 0;
  }

  protected callTypedMethod(methodId: number, args: readonly GodotTypedValue[] = []): GodotVariant {
    const typedArgs = args.map(normalizeTypedArgument);
    if (this.nativeObject) {
      return this.nativeObject.call(methodId, ...typedArgs);
    }
    return this.bridge.callTypedMethod(this.typedClassId, this.typedObjectHandle, methodId, typedArgs);
  }

  protected getTypedProperty(propertyId: number): GodotVariant {
    if (this.nativeObject?.getProperty) {
      return this.nativeObject.getProperty(propertyId);
    }
    return this.bridge.getTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId);
  }

  protected setTypedProperty(propertyId: number, value: GodotTypedValue): GodotVariant {
    const typedValue = normalizeTypedArgument(value);
    if (this.nativeObject?.setProperty) {
      return this.nativeObject.setProperty(propertyId, typedValue);
    }
    return this.bridge.setTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId, typedValue);
  }

  protected connectTypedSignalById(signalId: number, callbackId: string): GodotVariant {
    if (this.nativeObject?.connectSignal) {
      return this.nativeObject.connectSignal(signalId, callbackId);
    }
    return this.bridge.connectTypedSignal(this.typedClassId, this.typedObjectHandle, signalId, callbackId);
  }

  protected wrapTypedObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: GodotVariant,
  ): T {
    setGodotRuntimeBridge(this.bridge);
    if (value instanceof ctor) {
      return value;
    }
    if (typeof value === "number") {
      return new ctor(value);
    }
    if (isNativeTypedGodotObject(value)) {
      return new ctor(value);
    }
    const handle = readTypedObjectHandle(value);
    if (handle !== undefined) {
      return new ctor(handle);
    }
    throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
  }

  toNativeTypedObject(): NativeTypedGodotObject {
    return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
  }
}

export interface GlobalTypedGodotNamespace {
  wrap(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
  constructObject?(classId: number, className: string): NativeTypedGodotObject;
  freeObject?(objectHandle: TypedObjectHandle): void;
  queueFreeObject?(objectHandle: TypedObjectHandle): void;
  callSingletonTypedMethod?(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
}

export function createGlobalTypedBindingBridge(
  globalScope: { __jsbradgeTypedGodot?: GlobalTypedGodotNamespace } = globalThis as {
    __jsbradgeTypedGodot?: GlobalTypedGodotNamespace;
  },
): NativeTypedBindingBridge {
  const namespace = globalScope.__jsbradgeTypedGodot;
  if (!namespace || typeof namespace.wrap !== "function") {
    throw new Error("JSB_METHOD_NOT_BOUND: global __jsbradgeTypedGodot typed bridge is not installed.");
  }
  return {
    wrapTypedObject(classId, objectHandle) {
      const object = namespace.wrap(classId, objectHandle);
      if (!isNativeTypedGodotObject(object)) {
        throw new Error("JSB_TYPE_MISMATCH: native typed bridge returned an invalid object wrapper.");
      }
      return object;
    },
    constructObject(classId, className) {
      if (typeof namespace.constructObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object constructor is not installed.");
      }
      const object = namespace.constructObject(classId, className);
      if (!isNativeTypedGodotObject(object)) {
        throw new Error("JSB_TYPE_MISMATCH: native typed constructor returned an invalid object wrapper.");
      }
      return object;
    },
    freeObject(objectHandle) {
      if (typeof namespace.freeObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object free is not installed.");
      }
      namespace.freeObject(objectHandle);
    },
    queueFreeObject(objectHandle) {
      if (typeof namespace.queueFreeObject !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object queueFree is not installed.");
      }
      namespace.queueFreeObject(objectHandle);
    },
    callTypedMethod(classId, objectHandle, methodId, args) {
      return this.wrapTypedObject(classId, objectHandle).call(methodId, ...args);
    },
    getTypedProperty(classId, objectHandle, propertyId) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.getProperty !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property getter is not installed.");
      }
      return object.getProperty(propertyId);
    },
    setTypedProperty(classId, objectHandle, propertyId, value) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.setProperty !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property setter is not installed.");
      }
      return object.setProperty(propertyId, normalizeTypedArgument(value));
    },
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
      const object = this.wrapTypedObject(classId, objectHandle);
      if (typeof object.connectSignal !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed signal bridge is not installed.");
      }
      return object.connectSignal(signalId, callbackId);
    },
    callSingletonTypedMethod(classId, methodId, args) {
      if (typeof namespace.callSingletonTypedMethod !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: native typed singleton method bridge is not installed.");
      }
      return namespace.callSingletonTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
    },
  };
}

export class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
  private nextObjectHandle = 1;
  readonly calls: Array<{
    classId: number;
    methodId: number;
    objectHandle: TypedObjectHandle;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly propertyGets: Array<{
    classId: number;
    propertyId: number;
    objectHandle: TypedObjectHandle;
  }> = [];
  readonly propertySets: Array<{
    classId: number;
    propertyId: number;
    objectHandle: TypedObjectHandle;
    value: GodotTypedValue;
  }> = [];
  readonly signalConnections: Array<{
    classId: number;
    signalId: number;
    objectHandle: TypedObjectHandle;
    callbackId: string;
  }> = [];
  readonly singletonCalls: Array<{
    classId: number;
    methodId: number;
    args: readonly GodotTypedValue[];
  }> = [];
  readonly constructedObjects: Array<{
    classId: number;
    className: string;
    objectHandle: TypedObjectHandle;
  }> = [];
  readonly freedObjects: TypedObjectHandle[] = [];
  readonly queuedFreeObjects: TypedObjectHandle[] = [];

  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject {
    return {
      objectHandle,
      call: (methodId: number, ...args: readonly GodotTypedValue[]) =>
        this.callTypedMethod(classId, objectHandle, methodId, args),
      getProperty: (propertyId: number) => this.getTypedProperty(classId, objectHandle, propertyId),
      setProperty: (propertyId: number, value: GodotTypedValue) =>
        this.setTypedProperty(classId, objectHandle, propertyId, value),
      connectSignal: (signalId: number, callbackId: string) =>
        this.connectTypedSignal(classId, objectHandle, signalId, callbackId),
    } as NativeTypedGodotObject;
  }

  constructObject(classId: number, className: string): NativeTypedGodotObject {
    const objectHandle = this.nextObjectHandle++;
    this.constructedObjects.push({ classId, className, objectHandle });
    return this.wrapTypedObject(classId, objectHandle);
  }

  freeObject(objectHandle: TypedObjectHandle): void {
    this.freedObjects.push(objectHandle);
  }

  queueFreeObject(objectHandle: TypedObjectHandle): void {
    this.queuedFreeObjects.push(objectHandle);
  }

  callTypedMethod(
    classId: number,
    objectHandle: TypedObjectHandle,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.calls.push({ classId, methodId, objectHandle, args });
    return undefined;
  }

  getTypedProperty(classId: number, objectHandle: TypedObjectHandle, propertyId: number): GodotVariant {
    this.propertyGets.push({ classId, propertyId, objectHandle });
    return undefined;
  }

  setTypedProperty(
    classId: number,
    objectHandle: TypedObjectHandle,
    propertyId: number,
    value: GodotTypedValue,
  ): GodotVariant {
    this.propertySets.push({ classId, propertyId, objectHandle, value });
    return undefined;
  }

  connectTypedSignal(
    classId: number,
    objectHandle: TypedObjectHandle,
    signalId: number,
    callbackId: string,
  ): GodotVariant {
    this.signalConnections.push({ classId, signalId, objectHandle, callbackId });
    return undefined;
  }

  callSingletonTypedMethod(
    classId: number,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant {
    this.singletonCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
    return undefined;
  }
}

export function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge {
  return new MemoryTypedBindingBridge();
}

export class GodotTypedApi {
  constructor(readonly bridge: NativeTypedBindingBridge = createGlobalTypedBindingBridge()) {
    setGodotRuntimeBridge(bridge);
  }

  wrapObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
  ): T {
    setGodotRuntimeBridge(this.bridge);
    return new ctor(objectHandle);
  }
}
