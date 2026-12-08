import { Vector2, Vector3 } from "./godot-typed-api.js";
export type StructScalarType = "f32" | "f64" | "i32" | "u32" | "i16" | "u16" | "i8" | "u8";
export type StructSchemaSpec = Readonly<Record<string, StructScalarType>>;
export type StructSchemaOrType = StructSchemaSpec | {
    readonly schema: StructSchemaSpec;
};
export type ExtractStructSchema<T extends StructSchemaOrType> = T extends {
    readonly schema: infer S extends StructSchemaSpec;
} ? S : T extends StructSchemaSpec ? T : never;
export type StructFieldValuesForSchema<TSchema extends StructSchemaSpec> = {
    -readonly [K in keyof TSchema]: number;
};
export type StructFieldValues<TSchema extends StructSchemaOrType> = TSchema extends {
    readonly schema: infer S extends StructSchemaSpec;
} ? StructFieldValuesForSchema<S> : TSchema extends StructSchemaSpec ? StructFieldValuesForSchema<TSchema> : never;
export interface StructCursorBase {
    readonly index: number;
    bind(index: number): this;
}
export type StructCursorForSchema<TSchema extends StructSchemaSpec> = StructCursorBase & StructFieldValuesForSchema<TSchema>;
export type StructCursor<TSchema extends StructSchemaOrType> = TSchema extends {
    readonly schema: infer S extends StructSchemaSpec;
} ? StructCursorForSchema<S> : TSchema extends StructSchemaSpec ? StructCursorForSchema<TSchema> : never;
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
export interface StructArrayViewForSchema<TSchema extends StructSchemaSpec> {
    readonly length: number;
    readonly byteStride: number;
    readonly byteOffset: number;
    readonly byteLength: number;
    readonly buffer: ArrayBufferLike;
    readonly bytes: Uint8Array;
    readonly layout: StructLayoutInfo;
    cursor(initialIndex?: number): StructCursorForSchema<TSchema>;
    getField<K extends keyof TSchema & string>(index: number, field: K): number;
    setField<K extends keyof TSchema & string>(index: number, field: K, value: number): void;
    readInto(index: number, target: Partial<StructFieldValuesForSchema<TSchema>>): StructFieldValuesForSchema<TSchema>;
    writeFrom(index: number, values: Partial<StructFieldValuesForSchema<TSchema>>): void;
    copyElement(dstIndex: number, srcView: StructArrayViewForSchema<TSchema>, srcIndex: number): void;
}
export type StructArrayView<TSchema extends StructSchemaOrType> = TSchema extends {
    readonly schema: infer S extends StructSchemaSpec;
} ? StructArrayViewForSchema<S> : TSchema extends StructSchemaSpec ? StructArrayViewForSchema<TSchema> : never;
export interface DefinedStructType<TSchema extends StructSchemaSpec> {
    readonly schema: TSchema;
    readonly layout: StructLayoutInfo;
    readonly byteStride: number;
    readonly alignment: number;
    allocate(count: number, options?: StructAllocateOptions): StructArrayViewForSchema<TSchema>;
    over(source: ArrayBufferLike | ArrayBufferView, count?: number, byteOffset?: number): StructArrayViewForSchema<TSchema>;
}
/**
 * Defines a C-abi-compatible, naturally aligned flat struct layout backed by contiguous
 * `ArrayBuffer`, `SharedArrayBuffer`, or `PackedByteArray.toSharedTypedArray()` memory.
 *
 * Provides a reusable flyweight `cursor()` (`cursor.bind(i)`) for **0-GC** hot loops across
 * Main Isolate, `WorkerPool` Isolates, and C++ / Wasm `NativeAot` kernels.
 */
export declare function defineStruct<const TSchema extends StructSchemaSpec>(schema: TSchema): DefinedStructType<TSchema>;
export type Transform3DTargetKind = "position" | "globalPosition" | "rotation" | "scale";
export type Transform2DTargetKind = "position" | "globalPosition" | "scale";
export interface BatchNode3DLike {
    position?: Vector3;
    globalPosition?: Vector3;
    rotation?: Vector3;
    scale?: Vector3;
    setPosition?(value: Vector3): void;
    setGlobalPosition?(value: Vector3): void;
    setRotation?(value: Vector3): void;
    setScale?(value: Vector3): void;
}
export interface BatchNode2DLike {
    position?: Vector2;
    globalPosition?: Vector2;
    scale?: Vector2;
    setPosition?(value: Vector2): void;
    setGlobalPosition?(value: Vector2): void;
    setScale?(value: Vector2): void;
}
export declare class TransformBatch3D<TNode extends BatchNode3DLike = BatchNode3DLike> {
    readonly nodes: TNode[];
    coords: Float32Array;
    private readonly batchId;
    private topologyVersion;
    private readonly nativeTargets;
    private cachedStructBuf;
    private cachedStructByteOffset;
    private cachedStructByteLen;
    private cachedStructF32;
    private cachedStructF64;
    constructor(initialCapacity?: number);
    static fromNodes<T extends BatchNode3DLike>(nodes: readonly T[]): TransformBatch3D<T>;
    get length(): number;
    private ensureCapacity;
    add(node: TNode, x?: number, y?: number, z?: number): number;
    setAt(index: number, x: number, y: number, z: number): void;
    removeAtSwap(index: number): TNode | undefined;
    clear(): void;
    flush(target?: Transform3DTargetKind, explicitCount?: number): void;
    flushPositions(count?: number): void;
    flushGlobalPositions(count?: number): void;
    flushRotations(count?: number): void;
    flushScales(count?: number): void;
    syncFromStruct<TSchema extends StructSchemaSpec>(view: StructArrayViewForSchema<TSchema>, firstComponentField: keyof TSchema & string, explicitCount?: number, target?: Transform3DTargetKind): void;
}
export declare class TransformBatch2D<TNode extends BatchNode2DLike = BatchNode2DLike> {
    readonly nodes: TNode[];
    coords: Float32Array;
    private readonly batchId;
    private topologyVersion;
    private readonly nativeTargets;
    private cachedStructBuf;
    private cachedStructByteOffset;
    private cachedStructByteLen;
    private cachedStructF32;
    private cachedStructF64;
    constructor(initialCapacity?: number);
    static fromNodes<T extends BatchNode2DLike>(nodes: readonly T[]): TransformBatch2D<T>;
    get length(): number;
    private ensureCapacity;
    add(node: TNode, x?: number, y?: number): number;
    setAt(index: number, x: number, y: number): void;
    removeAtSwap(index: number): TNode | undefined;
    clear(): void;
    flush(target?: Transform2DTargetKind, explicitCount?: number): void;
    flushPositions(count?: number): void;
    flushGlobalPositions(count?: number): void;
    flushScales(count?: number): void;
    syncFromStruct<TSchema extends StructSchemaSpec>(view: StructArrayViewForSchema<TSchema>, firstComponentField: keyof TSchema & string, explicitCount?: number, target?: Transform2DTargetKind): void;
}
