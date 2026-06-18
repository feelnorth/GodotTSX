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
  call(methodId: number, ...args: readonly GodotTypedValue[]): GodotVariant;
}

export interface NativeTypedBindingBridge {
  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
  callTypedMethod(
    classId: number,
    objectHandle: TypedObjectHandle,
    methodId: number,
    args: readonly GodotTypedValue[],
  ): GodotVariant;
}

export interface TypedGodotObjectConstructor<T extends TypedGodotObject> {
  new (
    bridge: NativeTypedBindingBridge,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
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

  protected wrapTypedObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    value: GodotVariant,
  ): T {
    if (value instanceof ctor) {
      return value;
    }
    if (typeof value === "number") {
      return new ctor(this.bridge, value);
    }
    if (isNativeTypedGodotObject(value)) {
      return new ctor(this.bridge, value);
    }
    const handle = readTypedObjectHandle(value);
    if (handle !== undefined) {
      return new ctor(this.bridge, handle);
    }
    throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
  }

  toNativeTypedObject(): NativeTypedGodotObject {
    return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
  }
}

export interface GlobalTypedGodotNamespace {
  wrap(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject;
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
    callTypedMethod(classId, objectHandle, methodId, args) {
      return this.wrapTypedObject(classId, objectHandle).call(methodId, ...args);
    },
  };
}

export class MemoryTypedBindingBridge implements NativeTypedBindingBridge {
  readonly calls: Array<{
    classId: number;
    methodId: number;
    objectHandle: TypedObjectHandle;
    args: readonly GodotTypedValue[];
  }> = [];

  wrapTypedObject(classId: number, objectHandle: TypedObjectHandle): NativeTypedGodotObject {
    return {
      objectHandle,
      call: (methodId: number, ...args: readonly GodotTypedValue[]) =>
        this.callTypedMethod(classId, objectHandle, methodId, args),
    } as NativeTypedGodotObject;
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
}

export function createMemoryTypedBindingBridge(): MemoryTypedBindingBridge {
  return new MemoryTypedBindingBridge();
}

export class GodotTypedApi {
  constructor(readonly bridge: NativeTypedBindingBridge = createGlobalTypedBindingBridge()) {}

  wrapObject<T extends TypedGodotObject>(
    ctor: TypedGodotObjectConstructor<T>,
    objectHandle: TypedObjectHandle | NativeTypedGodotObject,
  ): T {
    return new ctor(this.bridge, objectHandle);
  }
}
