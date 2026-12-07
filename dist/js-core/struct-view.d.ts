export type StructScalarType = "f32" | "f64" | "i32" | "u32" | "i16" | "u16" | "i8" | "u8";
export type StructSchemaSpec = Readonly<Record<string, StructScalarType>>;
export type StructFieldValues<TSchema extends StructSchemaSpec> = {
    -readonly [K in keyof TSchema]: number;
};
export interface StructCursorBase {
    readonly index: number;
    bind(index: number): this;
}
export type StructCursor<TSchema extends StructSchemaSpec> = StructCursorBase & StructFieldValues<TSchema>;
export interface StructFieldLayout {
    readonly name: string;
    readonly type: StructScalarType;
    readonly byteOffset: number;
    readonly byteSize: number;
    readonly alignment: number;
    readonly shift: number;
}
export interface StructLayoutInfo {
    readonly byteStride: number;
    readonly alignment: number;
    readonly fields: readonly StructFieldLayout[];
}
export interface StructAllocateOptions {
    readonly shared?: boolean;
}
export interface StructArrayView<TSchema extends StructSchemaSpec> {
    readonly length: number;
    readonly byteStride: number;
    readonly byteOffset: number;
    readonly byteLength: number;
    readonly buffer: ArrayBufferLike;
    readonly bytes: Uint8Array;
    readonly layout: StructLayoutInfo;
    cursor(initialIndex?: number): StructCursor<TSchema>;
    getField<K extends keyof TSchema & string>(index: number, field: K): number;
    setField<K extends keyof TSchema & string>(index: number, field: K, value: number): void;
    readInto(index: number, target: Partial<StructFieldValues<TSchema>>): StructFieldValues<TSchema>;
    writeFrom(index: number, values: Partial<StructFieldValues<TSchema>>): void;
    copyElement(dstIndex: number, srcView: StructArrayView<TSchema>, srcIndex: number): void;
}
export interface DefinedStructType<TSchema extends StructSchemaSpec> {
    readonly schema: TSchema;
    readonly layout: StructLayoutInfo;
    readonly byteStride: number;
    readonly alignment: number;
    allocate(count: number, options?: StructAllocateOptions): StructArrayView<TSchema>;
    over(source: ArrayBufferLike | ArrayBufferView, count?: number, byteOffset?: number): StructArrayView<TSchema>;
}
/**
 * Defines a C-abi-compatible, naturally aligned flat struct layout backed by contiguous
 * `ArrayBuffer`, `SharedArrayBuffer`, or `PackedByteArray.toSharedTypedArray()` memory.
 *
 * Provides a reusable flyweight `cursor()` (`cursor.bind(i)`) for **0-GC** hot loops across
 * Main Isolate, `WorkerPool` Isolates, and C++ / Wasm `NativeAot` kernels.
 */
export declare function defineStruct<const TSchema extends StructSchemaSpec>(schema: TSchema): DefinedStructType<TSchema>;
