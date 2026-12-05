import type { Color, GodotVariant, Vector2, Vector3, Vector4 } from "./godot-typed-api.js";
type PackedInitialValues<T> = Iterable<T> | ArrayLike<T>;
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
export interface PackedByteArray extends GodotPackedArrayRef<number, Uint8Array>, GodotPackedBulkTypedArrayMethods<Uint8Array> {
    duplicate(): PackedByteArray;
}
export interface PackedInt32Array extends GodotPackedArrayRef<number, Int32Array>, GodotPackedBulkTypedArrayMethods<Int32Array> {
    duplicate(): PackedInt32Array;
}
export interface PackedInt64Array extends GodotPackedArrayRef<bigint, BigInt64Array>, GodotPackedBulkTypedArrayMethods<BigInt64Array> {
    duplicate(): PackedInt64Array;
}
export interface PackedFloat32Array extends GodotPackedArrayRef<number, Float32Array>, GodotPackedBulkTypedArrayMethods<Float32Array> {
    duplicate(): PackedFloat32Array;
}
export interface PackedFloat64Array extends GodotPackedArrayRef<number, Float64Array>, GodotPackedBulkTypedArrayMethods<Float64Array> {
    duplicate(): PackedFloat64Array;
}
export interface PackedStringArray extends GodotPackedArrayRef<string, readonly string[]> {
    duplicate(): PackedStringArray;
}
export interface PackedVector2Array extends GodotPackedArrayRef<Vector2, readonly Vector2[]>, GodotPackedBulkTypedArrayMethods<Float32Array> {
    duplicate(): PackedVector2Array;
}
export interface PackedVector3Array extends GodotPackedArrayRef<Vector3, readonly Vector3[]>, GodotPackedBulkTypedArrayMethods<Float32Array> {
    duplicate(): PackedVector3Array;
}
export interface PackedVector4Array extends GodotPackedArrayRef<Vector4, readonly Vector4[]>, GodotPackedBulkTypedArrayMethods<Float32Array> {
    duplicate(): PackedVector4Array;
}
export interface PackedColorArray extends GodotPackedArrayRef<Color, readonly Color[]>, GodotPackedBulkTypedArrayMethods<Float32Array> {
    duplicate(): PackedColorArray;
}
export interface GodotArrayConstructor {
    new <T = GodotVariant>(values?: Iterable<T> | readonly T[]): GodotArray<T>;
    readonly prototype: GodotArray<GodotVariant>;
}
export interface GodotDictionaryConstructor {
    new <K = GodotVariant, V = GodotVariant>(entries?: Iterable<readonly [K, V]>): GodotDictionary<K, V>;
    readonly prototype: GodotDictionary<GodotVariant, GodotVariant>;
}
export interface PackedByteArrayConstructor {
    new (values?: PackedInitialValues<number> | Uint8Array): PackedByteArray;
    readonly prototype: PackedByteArray;
}
export interface PackedInt32ArrayConstructor {
    new (values?: PackedInitialValues<number> | Int32Array): PackedInt32Array;
    readonly prototype: PackedInt32Array;
}
export interface PackedInt64ArrayConstructor {
    new (values?: PackedInitialValues<bigint> | BigInt64Array): PackedInt64Array;
    readonly prototype: PackedInt64Array;
}
export interface PackedFloat32ArrayConstructor {
    new (values?: PackedInitialValues<number> | Float32Array): PackedFloat32Array;
    readonly prototype: PackedFloat32Array;
}
export interface PackedFloat64ArrayConstructor {
    new (values?: PackedInitialValues<number> | Float64Array): PackedFloat64Array;
    readonly prototype: PackedFloat64Array;
}
export interface PackedStringArrayConstructor {
    new (values?: PackedInitialValues<string>): PackedStringArray;
    readonly prototype: PackedStringArray;
}
export interface PackedVector2ArrayConstructor {
    new (values?: PackedInitialValues<Vector2> | Float32Array): PackedVector2Array;
    readonly prototype: PackedVector2Array;
}
export interface PackedVector3ArrayConstructor {
    new (values?: PackedInitialValues<Vector3> | Float32Array): PackedVector3Array;
    readonly prototype: PackedVector3Array;
}
export interface PackedVector4ArrayConstructor {
    new (values?: PackedInitialValues<Vector4> | Float32Array): PackedVector4Array;
    readonly prototype: PackedVector4Array;
}
export interface PackedColorArrayConstructor {
    new (values?: PackedInitialValues<Color> | Float32Array): PackedColorArray;
    readonly prototype: PackedColorArray;
}
export declare const GodotArray: GodotArrayConstructor;
export declare const GodotDictionary: GodotDictionaryConstructor;
export declare const PackedByteArray: PackedByteArrayConstructor;
export declare const PackedInt32Array: PackedInt32ArrayConstructor;
export declare const PackedInt64Array: PackedInt64ArrayConstructor;
export declare const PackedFloat32Array: PackedFloat32ArrayConstructor;
export declare const PackedFloat64Array: PackedFloat64ArrayConstructor;
export declare const PackedStringArray: PackedStringArrayConstructor;
export declare const PackedVector2Array: PackedVector2ArrayConstructor;
export declare const PackedVector3Array: PackedVector3ArrayConstructor;
export declare const PackedVector4Array: PackedVector4ArrayConstructor;
export declare const PackedColorArray: PackedColorArrayConstructor;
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
export { PackedByteArray as GodotPackedByteArray, PackedInt32Array as GodotPackedInt32Array, PackedInt64Array as GodotPackedInt64Array, PackedFloat32Array as GodotPackedFloat32Array, PackedFloat64Array as GodotPackedFloat64Array, PackedStringArray as GodotPackedStringArray, PackedVector2Array as GodotPackedVector2Array, PackedVector3Array as GodotPackedVector3Array, PackedVector4Array as GodotPackedVector4Array, PackedColorArray as GodotPackedColorArray, };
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
export declare function inout<T>(value: T): InOut<T>;
export declare function isCallOutcome<R = unknown, A = readonly unknown[]>(value: unknown): value is CallOutcome<R, A>;
