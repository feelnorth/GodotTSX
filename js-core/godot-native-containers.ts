import type { Color, GodotVariant, Vector2, Vector3, Vector4 } from "./godot-typed-api.js";

type PackedInitialValues<T> = Iterable<T> | ArrayLike<T>;
type PackedValidator<T> = (value: unknown, index: number) => asserts value is T;
type NativeContainerInitializer = (wrapper: object, initialValues: unknown) => void;
type NativeContainerFactories = Readonly<Record<string, NativeContainerConstructor<object> | undefined>>;
type NativeContainerInitializers = Record<string, NativeContainerInitializer | undefined>;
type NativePush = (wrapper: object, ...values: unknown[]) => number;
type NativeSet = (wrapper: object, key: unknown, value: unknown) => void;
type NativeCopyFrom = (wrapper: object, source: ArrayBufferView) => object;
type TypedArrayConstructor =
  | Uint8ArrayConstructor
  | Int32ArrayConstructor
  | BigInt64ArrayConstructor
  | Float32ArrayConstructor
  | Float64ArrayConstructor;
type NativeContainerConstructor<T extends object> = {
  new(initialValues?: unknown): T;
  readonly prototype: T;
};

const NATIVE_CONTAINER_FACTORIES_PROPERTY = "__jsbradgeNativeContainerFactoriesV2";
const NATIVE_CONTAINER_INITIALIZERS_PROPERTY = "__jsbradgeNativeContainerInitializersV2";
const INITIALIZATION_CHUNK_SIZE = 1024;
const INITIALIZER_REGISTRY_BRAND = Symbol.for("jsbradge.native-container-initializers.v2.brand");
const INITIALIZER_REGISTRY_SCHEMA = Symbol.for("jsbradge.native-container-initializers.v2.schema");
const NATIVE_CONTAINER_TYPE_NAMES = Object.freeze([
  "Array", "Dictionary", "PackedByteArray", "PackedInt32Array", "PackedInt64Array",
  "PackedFloat32Array", "PackedFloat64Array", "PackedStringArray", "PackedVector2Array",
  "PackedVector3Array", "PackedVector4Array", "PackedColorArray",
] as const);

export interface GodotArray<T = GodotVariant> extends Iterable<T> {
  readonly length: number;
  get(index: number): T;
  set(index: number, value: T): void;
  push(...values: T[]): number;
  erase(value: T): void;
  clear(): void;
  duplicate(deep?: boolean): GodotArray<T>;
  snapshot(): T[];
  dispose(): void;
  [Symbol.iterator](): IterableIterator<T>;
}

export interface GodotDictionary<K = GodotVariant, V = GodotVariant> extends Iterable<[K, V]> {
  get(key: K): V | undefined;
  get(key: K, defaultValue: V): V;
  set(key: K, value: V): boolean;
  has(key: K): boolean;
  erase(key: K): boolean;
  clear(): void;
  entries(): IterableIterator<[K, V]>;
  duplicate(deep?: boolean): GodotDictionary<K, V>;
  snapshot(): Array<[K, V]>;
  dispose(): void;
  [Symbol.iterator](): IterableIterator<[K, V]>;
}

export interface GodotPackedArrayRef<T, TSnapshot> extends Iterable<T> {
  readonly length: number;
  get(index: number): T;
  set(index: number, value: T): void;
  push(...values: T[]): number;
  clear(): void;
  duplicate(): GodotPackedArrayRef<T, TSnapshot>;
  snapshot(): TSnapshot;
  dispose(): void;
  [Symbol.iterator](): IterableIterator<T>;
}

export interface GodotPackedBulkTypedArrayMethods<TTypedArray> {
  /** 单次 C++ memcpy 导出为独立 ArrayBuffer 支撑的 TypedArray（零逐元素装箱） */
  toTypedArray(): TTypedArray;
  /** 单次 C++ memcpy 导出为 SharedArrayBuffer 支撑的 TypedArray，可直接零拷贝送入 WorkerPool / parallelFor / runTaskAsync */
  toSharedTypedArray(): TTypedArray;
  /** 零分配将底层连续内存拷贝至目标 TypedArray（支持 ArrayBuffer 与 SharedArrayBuffer），返回写入的 TypedArray 元素数 */
  copyTo(target: TTypedArray, targetOffset?: number): number;
  /** 单次 C++ memcpy 从源 TypedArray（支持 ArrayBuffer 与 SharedArrayBuffer）覆盖写入当前容器并复用原包装器句柄 */
  copyFrom(source: TTypedArray): this;
}

export interface PackedByteArray
  extends GodotPackedArrayRef<number, Uint8Array>,
    GodotPackedBulkTypedArrayMethods<Uint8Array> {
  duplicate(): PackedByteArray;
}
export interface PackedInt32Array
  extends GodotPackedArrayRef<number, Int32Array>,
    GodotPackedBulkTypedArrayMethods<Int32Array> {
  duplicate(): PackedInt32Array;
}
export interface PackedInt64Array
  extends GodotPackedArrayRef<bigint, BigInt64Array>,
    GodotPackedBulkTypedArrayMethods<BigInt64Array> {
  duplicate(): PackedInt64Array;
}
export interface PackedFloat32Array
  extends GodotPackedArrayRef<number, Float32Array>,
    GodotPackedBulkTypedArrayMethods<Float32Array> {
  duplicate(): PackedFloat32Array;
}
export interface PackedFloat64Array
  extends GodotPackedArrayRef<number, Float64Array>,
    GodotPackedBulkTypedArrayMethods<Float64Array> {
  duplicate(): PackedFloat64Array;
}
export interface PackedStringArray extends GodotPackedArrayRef<string, readonly string[]> {
  duplicate(): PackedStringArray;
}
export interface PackedVector2Array
  extends GodotPackedArrayRef<Vector2, readonly Vector2[]>,
    GodotPackedBulkTypedArrayMethods<Float32Array> {
  duplicate(): PackedVector2Array;
}
export interface PackedVector3Array
  extends GodotPackedArrayRef<Vector3, readonly Vector3[]>,
    GodotPackedBulkTypedArrayMethods<Float32Array> {
  duplicate(): PackedVector3Array;
}
export interface PackedVector4Array
  extends GodotPackedArrayRef<Vector4, readonly Vector4[]>,
    GodotPackedBulkTypedArrayMethods<Float32Array> {
  duplicate(): PackedVector4Array;
}
export interface PackedColorArray
  extends GodotPackedArrayRef<Color, readonly Color[]>,
    GodotPackedBulkTypedArrayMethods<Float32Array> {
  duplicate(): PackedColorArray;
}

export interface GodotArrayConstructor {
  new<T = GodotVariant>(values?: Iterable<T> | readonly T[]): GodotArray<T>;
  readonly prototype: GodotArray<GodotVariant>;
}
export interface GodotDictionaryConstructor {
  new<K = GodotVariant, V = GodotVariant>(entries?: Iterable<readonly [K, V]>): GodotDictionary<K, V>;
  readonly prototype: GodotDictionary<GodotVariant, GodotVariant>;
}
export interface PackedByteArrayConstructor {
  new(values?: PackedInitialValues<number> | Uint8Array): PackedByteArray;
  readonly prototype: PackedByteArray;
}
export interface PackedInt32ArrayConstructor {
  new(values?: PackedInitialValues<number> | Int32Array): PackedInt32Array;
  readonly prototype: PackedInt32Array;
}
export interface PackedInt64ArrayConstructor {
  new(values?: PackedInitialValues<bigint> | BigInt64Array): PackedInt64Array;
  readonly prototype: PackedInt64Array;
}
export interface PackedFloat32ArrayConstructor {
  new(values?: PackedInitialValues<number> | Float32Array): PackedFloat32Array;
  readonly prototype: PackedFloat32Array;
}
export interface PackedFloat64ArrayConstructor {
  new(values?: PackedInitialValues<number> | Float64Array): PackedFloat64Array;
  readonly prototype: PackedFloat64Array;
}
export interface PackedStringArrayConstructor {
  new(values?: PackedInitialValues<string>): PackedStringArray;
  readonly prototype: PackedStringArray;
}
export interface PackedVector2ArrayConstructor {
  new(values?: PackedInitialValues<Vector2> | Float32Array): PackedVector2Array;
  readonly prototype: PackedVector2Array;
}
export interface PackedVector3ArrayConstructor {
  new(values?: PackedInitialValues<Vector3> | Float32Array): PackedVector3Array;
  readonly prototype: PackedVector3Array;
}
export interface PackedVector4ArrayConstructor {
  new(values?: PackedInitialValues<Vector4> | Float32Array): PackedVector4Array;
  readonly prototype: PackedVector4Array;
}
export interface PackedColorArrayConstructor {
  new(values?: PackedInitialValues<Color> | Float32Array): PackedColorArray;
  readonly prototype: PackedColorArray;
}

const sequenceHelperPrototype = {
  *[Symbol.iterator](this: { readonly length: number; get(index: number): unknown }): IterableIterator<unknown> {
    for (let index = 0; index < this.length; index += 1) yield this.get(index);
  },
};

const dictionaryHelperPrototype = {
  [Symbol.iterator](this: { entries(): IterableIterator<[unknown, unknown]> }): IterableIterator<[unknown, unknown]> {
    return this.entries();
  },
};

const TrustedUint8Array = Uint8Array;
const TrustedInt32Array = Int32Array;
const TrustedBigInt64Array = BigInt64Array;
const TrustedFloat32Array = Float32Array;
const TrustedFloat64Array = Float64Array;

const factoryRegistry = readFactoryRegistry();
const arrayBinding = bindNativeConstructor("Array", sequenceHelperPrototype, "push");
const dictionaryBinding = bindNativeConstructor("Dictionary", dictionaryHelperPrototype, "set");
const packedByteBinding = bindNativeConstructor("PackedByteArray", sequenceHelperPrototype, "push");
const packedInt32Binding = bindNativeConstructor("PackedInt32Array", sequenceHelperPrototype, "push");
const packedInt64Binding = bindNativeConstructor("PackedInt64Array", sequenceHelperPrototype, "push");
const packedFloat32Binding = bindNativeConstructor("PackedFloat32Array", sequenceHelperPrototype, "push");
const packedFloat64Binding = bindNativeConstructor("PackedFloat64Array", sequenceHelperPrototype, "push");
const packedStringBinding = bindNativeConstructor("PackedStringArray", sequenceHelperPrototype, "push");
const packedVector2Binding = bindNativeConstructor("PackedVector2Array", sequenceHelperPrototype, "push");
const packedVector3Binding = bindNativeConstructor("PackedVector3Array", sequenceHelperPrototype, "push");
const packedVector4Binding = bindNativeConstructor("PackedVector4Array", sequenceHelperPrototype, "push");
const packedColorBinding = bindNativeConstructor("PackedColorArray", sequenceHelperPrototype, "push");

installInitializerRegistry({
  Array: initializeArray(arrayBinding.nativePush),
  Dictionary: initializeDictionary(dictionaryBinding.nativeSet),
  PackedByteArray: packedInitializer("PackedByteArray", validateByte, packedByteBinding.nativePush, packedByteBinding.nativeCopyFrom, TrustedUint8Array),
  PackedInt32Array: packedInitializer("PackedInt32Array", validateInt32, packedInt32Binding.nativePush, packedInt32Binding.nativeCopyFrom, TrustedInt32Array),
  PackedInt64Array: packedInitializer("PackedInt64Array", validateInt64, packedInt64Binding.nativePush, packedInt64Binding.nativeCopyFrom, TrustedBigInt64Array),
  PackedFloat32Array: packedInitializer("PackedFloat32Array", validateFloat, packedFloat32Binding.nativePush, packedFloat32Binding.nativeCopyFrom, TrustedFloat32Array),
  PackedFloat64Array: packedInitializer("PackedFloat64Array", validateFloat, packedFloat64Binding.nativePush, packedFloat64Binding.nativeCopyFrom, TrustedFloat64Array),
  PackedStringArray: packedInitializer("PackedStringArray", validateString, packedStringBinding.nativePush),
  PackedVector2Array: packedInitializer("PackedVector2Array", vectorValidator("Vector2", ["x", "y"]), packedVector2Binding.nativePush, packedVector2Binding.nativeCopyFrom, TrustedFloat32Array),
  PackedVector3Array: packedInitializer("PackedVector3Array", vectorValidator("Vector3", ["x", "y", "z"]), packedVector3Binding.nativePush, packedVector3Binding.nativeCopyFrom, TrustedFloat32Array),
  PackedVector4Array: packedInitializer("PackedVector4Array", vectorValidator("Vector4", ["x", "y", "z", "w"]), packedVector4Binding.nativePush, packedVector4Binding.nativeCopyFrom, TrustedFloat32Array),
  PackedColorArray: packedInitializer("PackedColorArray", vectorValidator("Color", ["r", "g", "b", "a"]), packedColorBinding.nativePush, packedColorBinding.nativeCopyFrom, TrustedFloat32Array),
});

export const GodotArray = arrayBinding.factory as GodotArrayConstructor;
export const GodotDictionary = dictionaryBinding.factory as GodotDictionaryConstructor;
export const PackedByteArray = packedByteBinding.factory as PackedByteArrayConstructor;
export const PackedInt32Array = packedInt32Binding.factory as PackedInt32ArrayConstructor;
export const PackedInt64Array = packedInt64Binding.factory as PackedInt64ArrayConstructor;
export const PackedFloat32Array = packedFloat32Binding.factory as PackedFloat32ArrayConstructor;
export const PackedFloat64Array = packedFloat64Binding.factory as PackedFloat64ArrayConstructor;
export const PackedStringArray = packedStringBinding.factory as PackedStringArrayConstructor;
export const PackedVector2Array = packedVector2Binding.factory as PackedVector2ArrayConstructor;
export const PackedVector3Array = packedVector3Binding.factory as PackedVector3ArrayConstructor;
export const PackedVector4Array = packedVector4Binding.factory as PackedVector4ArrayConstructor;
export const PackedColorArray = packedColorBinding.factory as PackedColorArrayConstructor;

export type GodotArrayRef<T = GodotVariant> = GodotArray<T>;
export type GodotDictionaryRef<K = GodotVariant, V = GodotVariant> = GodotDictionary<K, V>;
export type GodotPackedByteArrayRef = PackedByteArray;
export type GodotPackedInt32ArrayRef = PackedInt32Array;
export type GodotPackedInt64ArrayRef = PackedInt64Array;
export type GodotPackedFloat32ArrayRef = PackedFloat32Array;
export type GodotPackedFloat64ArrayRef = PackedFloat64Array;
export type GodotPackedStringArrayRef = PackedStringArray;
export type GodotPackedVector2ArrayRef = PackedVector2Array;
export type GodotPackedVector3ArrayRef = PackedVector3Array;
export type GodotPackedVector4ArrayRef = PackedVector4Array;
export type GodotPackedColorArrayRef = PackedColorArray;

export {
  PackedByteArray as GodotPackedByteArray,
  PackedInt32Array as GodotPackedInt32Array,
  PackedInt64Array as GodotPackedInt64Array,
  PackedFloat32Array as GodotPackedFloat32Array,
  PackedFloat64Array as GodotPackedFloat64Array,
  PackedStringArray as GodotPackedStringArray,
  PackedVector2Array as GodotPackedVector2Array,
  PackedVector3Array as GodotPackedVector3Array,
  PackedVector4Array as GodotPackedVector4Array,
  PackedColorArray as GodotPackedColorArray,
};

export type GodotStructuredDictionaryEntry<T extends object> = {
  [K in Extract<keyof T, string | number>]-?: readonly [K, T[K]];
}[Extract<keyof T, string | number>];

export interface GodotStructuredDictionaryRef<T extends object> {
  get<K extends Extract<keyof T, string | number>>(key: K): T[K] | undefined;
  set<K extends Extract<keyof T, string | number>>(key: K, value: T[K]): boolean;
  has(key: Extract<keyof T, string | number>): boolean;
  erase(key: Extract<keyof T, string | number>): boolean;
  clear(): void;
  entries(): IterableIterator<GodotStructuredDictionaryEntry<T>>;
  duplicate(deep?: boolean): GodotStructuredDictionaryRef<T>;
  snapshot(): Array<GodotStructuredDictionaryEntry<T>>;
  dispose(): void;
  [Symbol.iterator](): IterableIterator<GodotStructuredDictionaryEntry<T>>;
}

export type StructuredDictionaryRef<T extends object> = GodotStructuredDictionaryRef<T>;

export interface InOut<T> {
  readonly mode: "inout";
  readonly value: T;
}

export interface CallOutcome<R, A> {
  readonly __jsbradgeType: "CallOutcome";
  readonly value: R;
  readonly args: A;
  readonly mutationCount: number;
}

export function inout<T>(value: T): InOut<T> {
  return Object.freeze({ mode: "inout" as const, value });
}

export function isCallOutcome<R = unknown, A = readonly unknown[]>(value: unknown): value is CallOutcome<R, A> {
  return typeof value === "object" && value !== null &&
    (value as { readonly __jsbradgeType?: unknown }).__jsbradgeType === "CallOutcome";
}

function installInitializerRegistry(initializers: Record<typeof NATIVE_CONTAINER_TYPE_NAMES[number], NativeContainerInitializer>): NativeContainerInitializers {
  const runtimeGlobal = globalThis as Record<string, unknown>;
  const descriptor = Object.getOwnPropertyDescriptor(runtimeGlobal, NATIVE_CONTAINER_INITIALIZERS_PROPERTY);
  if (descriptor) {
    const installed = descriptor.value as NativeContainerInitializers & Record<symbol, unknown>;
    const validDescriptor = descriptor.enumerable === false && descriptor.writable === false && descriptor.configurable === false;
    const validRegistry = validDescriptor && installed && typeof installed === "object" && Object.isFrozen(installed) &&
      installed[INITIALIZER_REGISTRY_BRAND] === factoryRegistry && installed[INITIALIZER_REGISTRY_SCHEMA] === 2 &&
      Object.getOwnPropertyNames(installed).length === NATIVE_CONTAINER_TYPE_NAMES.length &&
      NATIVE_CONTAINER_TYPE_NAMES.every((name) => {
        const entry = Object.getOwnPropertyDescriptor(installed, name);
        return entry?.enumerable === false && entry.writable === false && entry.configurable === false && typeof entry.value === "function";
      });
    if (!validRegistry) {
      throw new Error("JSB_NATIVE_CONTAINER_INITIALIZER_REGISTRY_INVALID: 当前 context 的 initializer registry 品牌或 schema 无效。");
    }
    return installed;
  }

  const registry = Object.create(null) as NativeContainerInitializers & Record<symbol, unknown>;
  for (const name of NATIVE_CONTAINER_TYPE_NAMES) {
    Object.defineProperty(registry, name, {
      value: initializers[name],
      configurable: false,
      writable: false,
      enumerable: false,
    });
  }
  Object.defineProperty(registry, INITIALIZER_REGISTRY_BRAND, { value: factoryRegistry });
  Object.defineProperty(registry, INITIALIZER_REGISTRY_SCHEMA, { value: 2 });
  Object.freeze(registry);
  Object.defineProperty(runtimeGlobal, NATIVE_CONTAINER_INITIALIZERS_PROPERTY, {
    value: registry,
    configurable: false,
    writable: false,
    enumerable: false,
  });
  return registry;
}

function readFactoryRegistry(): NativeContainerFactories | null {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, NATIVE_CONTAINER_FACTORIES_PROPERTY);
  if (!isImmutableOwnDataPropertyDescriptor(descriptor) || typeof descriptor.value !== "object" || descriptor.value === null) {
    return null;
  }
  const registry = descriptor.value as Record<string, unknown>;
  const valid = NATIVE_CONTAINER_TYPE_NAMES.every((name) => {
    const entry = Object.getOwnPropertyDescriptor(registry, name);
    return isImmutableOwnDataPropertyDescriptor(entry) && typeof entry.value === "function";
  });
  return valid ? registry as NativeContainerFactories : null;
}

function bindNativeConstructor(typeName: string, helperPrototype: object, methodName: "push" | "set"): {
  factory: NativeContainerConstructor<object>;
  nativePush?: NativePush;
  nativeSet?: NativeSet;
  nativeCopyFrom?: NativeCopyFrom;
} {
  const factoryDescriptor = factoryRegistry === null
    ? undefined
    : Object.getOwnPropertyDescriptor(factoryRegistry, typeName);
  const factory = isImmutableOwnDataPropertyDescriptor(factoryDescriptor) ? factoryDescriptor.value : undefined;
  if (typeof factory === "function") {
    const prototypeDescriptor = Object.getOwnPropertyDescriptor(factory, "prototype");
    const prototype = isImmutableOwnDataPropertyDescriptor(prototypeDescriptor) ? prototypeDescriptor.value : undefined;
    if (typeof prototype !== "object" || prototype === null) {
      throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: ${typeName} 的原生 prototype descriptor 无效。`);
    }
    const methodDescriptor = Object.getOwnPropertyDescriptor(prototype, methodName);
    const method = isImmutableOwnDataPropertyDescriptor(methodDescriptor) ? methodDescriptor.value : undefined;
    if (typeof method !== "function") {
      throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: ${typeName} 缺少可信的原生 ${methodName} 方法。`);
    }
    const copyFromDescriptor = Object.getOwnPropertyDescriptor(prototype, "copyFrom");
    const nativeCopyFrom = isImmutableOwnDataPropertyDescriptor(copyFromDescriptor) && typeof copyFromDescriptor.value === "function"
      ? (copyFromDescriptor.value as NativeCopyFrom)
      : undefined;
    Object.setPrototypeOf(prototype, helperPrototype);
    return methodName === "push"
      ? { factory, nativePush: method as NativePush, nativeCopyFrom }
      : { factory, nativeSet: method as NativeSet };
  }

  function NativeContainerBackendUnavailable(): never {
    throw new Error(
      `JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: 当前运行时未安装 Godot 原生容器 backend，无法构造 ${typeName}。`,
    );
  }
  Object.defineProperty(NativeContainerBackendUnavailable, "name", { value: typeName });
  Object.setPrototypeOf(NativeContainerBackendUnavailable.prototype, helperPrototype);
  return { factory: NativeContainerBackendUnavailable as unknown as NativeContainerConstructor<object> };
}

function initializeArray(nativePush: NativePush | undefined): NativeContainerInitializer {
  return (wrapper, values) => initializeSequence(nativePush, wrapper, materializeIterable(values, "GodotArray"));
}

function initializeDictionary(nativeSet: NativeSet | undefined): NativeContainerInitializer {
  return (wrapper, entries) => {
    requireNativeMethod(nativeSet, "Dictionary.set");
    for (const [key, value] of materializeDictionaryEntries(entries)) nativeSet(wrapper, key, value);
  };
}

function packedInitializer<T>(
  label: string,
  validate: PackedValidator<T>,
  nativePush: NativePush | undefined,
  nativeCopyFrom?: NativeCopyFrom,
  fastTypedArrayCtor?: TypedArrayConstructor,
): NativeContainerInitializer {
  return (wrapper, values) => {
    if (nativeCopyFrom !== undefined && fastTypedArrayCtor !== undefined && values instanceof fastTypedArrayCtor) {
      nativeCopyFrom(wrapper, values);
      return;
    }
    initializeSequence(nativePush, wrapper, materializePackedValues(values, label, validate));
  };
}

function initializeSequence<T>(nativePush: NativePush | undefined, wrapper: object, values: readonly T[]): void {
  requireNativeMethod(nativePush, "container.push");
  for (let offset = 0; offset < values.length; offset += INITIALIZATION_CHUNK_SIZE) {
    nativePush(wrapper, ...values.slice(offset, offset + INITIALIZATION_CHUNK_SIZE));
  }
}

function requireNativeMethod<T extends Function>(method: T | undefined, label: string): asserts method is T {
  if (typeof method !== "function") {
    throw new Error(`JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE: 原生初始化方法 ${label} 不可用。`);
  }
}

function materializeIterable(values: unknown, label: string): unknown[] {
  if (values === undefined) return [];
  const iterator = (values as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (typeof iterator !== "function") {
    throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 初始值必须是 iterable。`);
  }
  return Array.from(values as Iterable<unknown>);
}

function materializeDictionaryEntries(entries: unknown): Array<[unknown, unknown]> {
  const values = materializeIterable(entries, "GodotDictionary");
  return values.map((entry, index) => {
    if (entry === null || entry === undefined || typeof (entry as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== "function") {
      throw new TypeError(`JSB_TYPE_MISMATCH: GodotDictionary 第 ${index} 项必须是 [key, value] entry。`);
    }
    const pair = Array.from(entry as Iterable<unknown>);
    if (pair.length !== 2) {
      throw new TypeError(`JSB_TYPE_MISMATCH: GodotDictionary 第 ${index} 项必须恰好包含 key 和 value。`);
    }
    return [pair[0], pair[1]];
  });
}

function materializePackedValues<T>(values: unknown, label: string, validate: PackedValidator<T>): T[] {
  if (values === undefined) return [];
  let materialized: unknown[];
  if (typeof (values as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function") {
    materialized = Array.from(values as Iterable<unknown>);
  } else {
    const arrayLike = values as ArrayLike<unknown>;
    const length = Number(arrayLike.length);
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 初始值必须是 iterable 或有效 ArrayLike。`);
    }
    materialized = Array.from({ length }, (_, index) => arrayLike[index]);
  }
  for (let index = 0; index < materialized.length; index += 1) validate(materialized[index], index);
  return materialized as T[];
}

function validateByte(value: unknown, index: number): asserts value is number {
  validateInteger(value, index, "PackedByteArray", 0, 255);
}

function validateInt32(value: unknown, index: number): asserts value is number {
  validateInteger(value, index, "PackedInt32Array", -2147483648, 2147483647);
}

function validateInteger(value: unknown, index: number, label: string, minimum: number, maximum: number): asserts value is number {
  if (typeof value !== "number") {
    throw new TypeError(`JSB_TYPE_MISMATCH: ${label} 第 ${index} 项必须是 number。`);
  }
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`JSB_OUT_OF_RANGE: ${label} 第 ${index} 项超出精确范围。`);
  }
}

function validateInt64(value: unknown, index: number): asserts value is bigint {
  if (typeof value !== "bigint") {
    throw new TypeError(`JSB_TYPE_MISMATCH: PackedInt64Array 第 ${index} 项必须是 bigint。`);
  }
  if (value < -9223372036854775808n || value > 9223372036854775807n) {
    throw new RangeError(`JSB_OUT_OF_RANGE: PackedInt64Array 第 ${index} 项超出 int64 范围。`);
  }
}

function validateFloat(value: unknown, index: number): asserts value is number {
  if (typeof value !== "number") {
    throw new TypeError(`JSB_TYPE_MISMATCH: Packed float array 第 ${index} 项必须是 number。`);
  }
}

function validateString(value: unknown, index: number): asserts value is string {
  if (typeof value !== "string") {
    throw new TypeError(`JSB_TYPE_MISMATCH: PackedStringArray 第 ${index} 项必须是 string。`);
  }
}

function vectorValidator<T>(godotType: string, components: readonly string[]): PackedValidator<T> {
  return (value: unknown, index: number): asserts value is T => {
    if (typeof value !== "object" || value === null ||
        (value as { readonly __godotType?: unknown }).__godotType !== godotType ||
        components.some((component) => !Number.isFinite((value as Record<string, unknown>)[component]))) {
      throw new TypeError(`JSB_TYPE_MISMATCH: Packed${godotType}Array 第 ${index} 项必须是有限 ${godotType}。`);
    }
  };
}

function isImmutableOwnDataPropertyDescriptor(
  descriptor: PropertyDescriptor | undefined,
): descriptor is PropertyDescriptor & { value: unknown } {
  return descriptor !== undefined && "value" in descriptor &&
    descriptor.writable === false && descriptor.configurable === false && descriptor.enumerable === false;
}
