import { Vector2, Vector3 } from "./godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS } from "./generated/godot.typed.ids.js";

export type StructScalarType =
  | "f32"
  | "f64"
  | "i32"
  | "u32"
  | "i16"
  | "u16"
  | "i8"
  | "u8";

export type StructSchemaSpec = Readonly<Record<string, StructScalarType>>;

export type StructSchemaOrType = StructSchemaSpec | { readonly schema: StructSchemaSpec };

export type ExtractStructSchema<T extends StructSchemaOrType> =
  T extends { readonly schema: infer S extends StructSchemaSpec }
    ? S
    : T extends StructSchemaSpec
      ? T
      : never;

export type StructFieldValuesForSchema<TSchema extends StructSchemaSpec> = {
  -readonly [K in keyof TSchema]: number;
};

export type StructFieldValues<TSchema extends StructSchemaOrType> =
  TSchema extends { readonly schema: infer S extends StructSchemaSpec }
    ? StructFieldValuesForSchema<S>
    : TSchema extends StructSchemaSpec
      ? StructFieldValuesForSchema<TSchema>
      : never;

export interface StructCursorBase {
  readonly index: number;
  bind(index: number): this;
}

export type StructCursorForSchema<TSchema extends StructSchemaSpec> = StructCursorBase &
  StructFieldValuesForSchema<TSchema>;

export type StructCursor<TSchema extends StructSchemaOrType> =
  TSchema extends { readonly schema: infer S extends StructSchemaSpec }
    ? StructCursorForSchema<S>
    : TSchema extends StructSchemaSpec
      ? StructCursorForSchema<TSchema>
      : never;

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

export type StructArrayView<TSchema extends StructSchemaOrType> =
  TSchema extends { readonly schema: infer S extends StructSchemaSpec }
    ? StructArrayViewForSchema<S>
    : TSchema extends StructSchemaSpec
      ? StructArrayViewForSchema<TSchema>
      : never;

export interface DefinedStructType<TSchema extends StructSchemaSpec> {
  readonly schema: TSchema;
  readonly layout: StructLayoutInfo;
  readonly byteStride: number;
  readonly alignment: number;
  allocate(count: number, options?: StructAllocateOptions): StructArrayViewForSchema<TSchema>;
  over(source: ArrayBufferLike | ArrayBufferView, count?: number, byteOffset?: number): StructArrayViewForSchema<TSchema>;
}

const SCALAR_TYPE_META: Record<
  StructScalarType,
  { readonly size: number; readonly align: number; readonly shift: number }
> = {
  f64: { size: 8, align: 8, shift: 3 },
  f32: { size: 4, align: 4, shift: 2 },
  i32: { size: 4, align: 4, shift: 2 },
  u32: { size: 4, align: 4, shift: 2 },
  i16: { size: 2, align: 2, shift: 1 },
  u16: { size: 2, align: 2, shift: 1 },
  i8: { size: 1, align: 1, shift: 0 },
  u8: { size: 1, align: 1, shift: 0 },
};

function alignUp(offset: number, align: number): number {
  const mask = align - 1;
  return (offset + mask) & ~mask;
}

/**
 * Defines a C-abi-compatible, naturally aligned flat struct layout backed by contiguous
 * `ArrayBuffer`, `SharedArrayBuffer`, or `PackedByteArray.toSharedTypedArray()` memory.
 *
 * Provides a reusable flyweight `cursor()` (`cursor.bind(i)`) for **0-GC** hot loops across
 * Main Isolate, `WorkerPool` Isolates, and C++ / Wasm `NativeAot` kernels.
 */
export function defineStruct<const TSchema extends StructSchemaSpec>(
  schema: TSchema,
): DefinedStructType<TSchema> {
  const keys = Object.keys(schema);
  if (keys.length === 0) {
    throw new TypeError("defineStruct requires at least one scalar field.");
  }

  const fields: StructFieldLayout[] = [];
  const fieldByName = new Map<string, StructFieldLayout>();
  let currentOffset = 0;
  let maxAlign = 1;

  for (const name of keys) {
    if (name === "index" || name === "bind") {
      throw new TypeError(`defineStruct field name "${name}" is reserved by StructCursor.`);
    }
    const type = schema[name];
    const meta = SCALAR_TYPE_META[type];
    if (!meta) {
      throw new TypeError(`Unsupported struct field type "${String(type)}" on field "${name}".`);
    }
    currentOffset = alignUp(currentOffset, meta.align);
    if (meta.align > maxAlign) {
      maxAlign = meta.align;
    }
    const fieldLayout: StructFieldLayout = Object.freeze({
      name,
      type,
      byteOffset: currentOffset,
      byteSize: meta.size,
      alignment: meta.align,
      shift: meta.shift,
    });
    fields.push(fieldLayout);
    fieldByName.set(name, fieldLayout);
    currentOffset += meta.size;
  }

  const byteStride = alignUp(currentOffset, maxAlign);
  const layout: StructLayoutInfo = Object.freeze({
    byteStride,
    alignment: maxAlign,
    fields: Object.freeze(fields),
  });

  function createView(
    source: ArrayBufferLike | ArrayBufferView,
    explicitCount?: number,
    explicitByteOffset = 0,
  ): StructArrayViewForSchema<TSchema> {
    let buffer: ArrayBufferLike;
    let baseByteOffset: number;
    let availableBytes: number;

    if (ArrayBuffer.isView(source)) {
      buffer = source.buffer;
      baseByteOffset = source.byteOffset + explicitByteOffset;
      availableBytes = source.byteLength - explicitByteOffset;
    } else {
      buffer = source;
      baseByteOffset = explicitByteOffset;
      availableBytes = source.byteLength - explicitByteOffset;
    }

    if (baseByteOffset < 0 || availableBytes < 0 || baseByteOffset > buffer.byteLength) {
      throw new RangeError("StructArrayView byteOffset is out of bounds.");
    }

    const maxElements = Math.floor(availableBytes / byteStride);
    const count = explicitCount !== undefined ? Math.trunc(explicitCount) : maxElements;
    if (count < 0 || count > maxElements) {
      throw new RangeError(
        `StructArrayView count (${count}) exceeds buffer capacity (${maxElements} elements of ${byteStride} bytes).`,
      );
    }

    const totalByteLen = count * byteStride;
    const bytes = new Uint8Array(buffer, baseByteOffset, totalByteLen);
    const fastAligned = (baseByteOffset & (maxAlign - 1)) === 0;

    // Pre-create typed views once per StructArrayView (0 allocations during element access!)
    const f64 = fastAligned && (totalByteLen & 7) === 0 ? new Float64Array(buffer, baseByteOffset, totalByteLen >>> 3) : null;
    const f32 = fastAligned && (totalByteLen & 3) === 0 ? new Float32Array(buffer, baseByteOffset, totalByteLen >>> 2) : null;
    const i32 = fastAligned && (totalByteLen & 3) === 0 ? new Int32Array(buffer, baseByteOffset, totalByteLen >>> 2) : null;
    const u32 = fastAligned && (totalByteLen & 3) === 0 ? new Uint32Array(buffer, baseByteOffset, totalByteLen >>> 2) : null;
    const i16 = fastAligned && (totalByteLen & 1) === 0 ? new Int16Array(buffer, baseByteOffset, totalByteLen >>> 1) : null;
    const u16 = fastAligned && (totalByteLen & 1) === 0 ? new Uint16Array(buffer, baseByteOffset, totalByteLen >>> 1) : null;
    const i8 = new Int8Array(buffer, baseByteOffset, totalByteLen);
    const u8 = bytes;
    const dv = new DataView(buffer, baseByteOffset, totalByteLen);

    const readFieldRaw = (elemIndex: number, f: StructFieldLayout): number => {
      if (elemIndex < 0 || elemIndex >= count) {
        throw new RangeError(`Struct index ${elemIndex} out of bounds [0, ${count}).`);
      }
      const bOff = elemIndex * byteStride + f.byteOffset;
      switch (f.type) {
        case "f32": return f32 ? f32[bOff >>> 2] : dv.getFloat32(bOff, true);
        case "f64": return f64 ? f64[bOff >>> 3] : dv.getFloat64(bOff, true);
        case "i32": return i32 ? i32[bOff >>> 2] : dv.getInt32(bOff, true);
        case "u32": return u32 ? u32[bOff >>> 2] : dv.getUint32(bOff, true);
        case "i16": return i16 ? i16[bOff >>> 1] : dv.getInt16(bOff, true);
        case "u16": return u16 ? u16[bOff >>> 1] : dv.getUint16(bOff, true);
        case "i8": return i8[bOff];
        case "u8": return u8[bOff];
      }
    };

    const writeFieldRaw = (elemIndex: number, f: StructFieldLayout, val: number): void => {
      if (elemIndex < 0 || elemIndex >= count) {
        throw new RangeError(`Struct index ${elemIndex} out of bounds [0, ${count}).`);
      }
      const bOff = elemIndex * byteStride + f.byteOffset;
      switch (f.type) {
        case "f32":
          if (f32) f32[bOff >>> 2] = val;
          else dv.setFloat32(bOff, val, true);
          break;
        case "f64":
          if (f64) f64[bOff >>> 3] = val;
          else dv.setFloat64(bOff, val, true);
          break;
        case "i32":
          if (i32) i32[bOff >>> 2] = val;
          else dv.setInt32(bOff, val, true);
          break;
        case "u32":
          if (u32) u32[bOff >>> 2] = val;
          else dv.setUint32(bOff, val, true);
          break;
        case "i16":
          if (i16) i16[bOff >>> 1] = val;
          else dv.setInt16(bOff, val, true);
          break;
        case "u16":
          if (u16) u16[bOff >>> 1] = val;
          else dv.setUint16(bOff, val, true);
          break;
        case "i8":
          i8[bOff] = val;
          break;
        case "u8":
          u8[bOff] = val;
          break;
      }
    };

    // Build shared prototype for flyweight cursors over this view so creating a cursor allocates 1 tiny 2-slot object
    const cursorProto: Record<string, unknown> = {
      bind(this: { _idx: number; _bOff: number }, nextIndex: number) {
        const idx = nextIndex | 0;
        if (idx < 0 || idx >= count) {
          throw new RangeError(`StructCursor.bind(${nextIndex}) out of bounds [0, ${count}).`);
        }
        this._idx = idx;
        this._bOff = idx * byteStride;
        return this;
      },
    };
    Object.defineProperty(cursorProto, "index", {
      get(this: { _idx: number }) {
        return this._idx;
      },
      enumerable: false,
      configurable: false,
    });

    for (const f of fields) {
      const fOff = f.byteOffset;
      let getter: (this: { _bOff: number }) => number;
      let setter: (this: { _bOff: number }, v: number) => void;

      if (f.type === "f32" && f32) {
        getter = function () { return f32[(this._bOff + fOff) >>> 2]; };
        setter = function (v: number) { f32[(this._bOff + fOff) >>> 2] = v; };
      } else if (f.type === "f64" && f64) {
        getter = function () { return f64[(this._bOff + fOff) >>> 3]; };
        setter = function (v: number) { f64[(this._bOff + fOff) >>> 3] = v; };
      } else if (f.type === "i32" && i32) {
        getter = function () { return i32[(this._bOff + fOff) >>> 2]; };
        setter = function (v: number) { i32[(this._bOff + fOff) >>> 2] = v; };
      } else if (f.type === "u32" && u32) {
        getter = function () { return u32[(this._bOff + fOff) >>> 2]; };
        setter = function (v: number) { u32[(this._bOff + fOff) >>> 2] = v; };
      } else if (f.type === "i16" && i16) {
        getter = function () { return i16[(this._bOff + fOff) >>> 1]; };
        setter = function (v: number) { i16[(this._bOff + fOff) >>> 1] = v; };
      } else if (f.type === "u16" && u16) {
        getter = function () { return u16[(this._bOff + fOff) >>> 1]; };
        setter = function (v: number) { u16[(this._bOff + fOff) >>> 1] = v; };
      } else if (f.type === "i8") {
        getter = function () { return i8[this._bOff + fOff]; };
        setter = function (v: number) { i8[this._bOff + fOff] = v; };
      } else if (f.type === "u8") {
        getter = function () { return u8[this._bOff + fOff]; };
        setter = function (v: number) { u8[this._bOff + fOff] = v; };
      } else {
        getter = function () { return readFieldRaw((this._bOff / byteStride) | 0, f); };
        setter = function (v: number) { writeFieldRaw((this._bOff / byteStride) | 0, f, v); };
      }

      Object.defineProperty(cursorProto, f.name, {
        get: getter,
        set: setter,
        enumerable: true,
        configurable: false,
      });
    }

    const viewObj: StructArrayViewForSchema<TSchema> = {
      length: count,
      byteStride,
      byteOffset: baseByteOffset,
      byteLength: totalByteLen,
      buffer,
      bytes,
      layout,

      cursor(initialIndex = 0): StructCursorForSchema<TSchema> {
        const c = Object.create(cursorProto) as { _idx: number; _bOff: number; bind(i: number): unknown };
        c._idx = 0;
        c._bOff = 0;
        if (count > 0 || initialIndex !== 0) {
          c.bind(initialIndex);
        }
        return c as unknown as StructCursorForSchema<TSchema>;
      },

      getField<K extends keyof TSchema & string>(index: number, field: K): number {
        const f = fieldByName.get(field);
        if (!f) throw new TypeError(`Unknown struct field "${field}".`);
        return readFieldRaw(index, f);
      },

      setField<K extends keyof TSchema & string>(index: number, field: K, value: number): void {
        const f = fieldByName.get(field);
        if (!f) throw new TypeError(`Unknown struct field "${field}".`);
        writeFieldRaw(index, f, value);
      },

      readInto(index: number, target: Partial<StructFieldValuesForSchema<TSchema>>): StructFieldValuesForSchema<TSchema> {
        const out = target as Record<string, number>;
        for (const f of fields) {
          out[f.name] = readFieldRaw(index, f);
        }
        return out as StructFieldValuesForSchema<TSchema>;
      },

      writeFrom(index: number, values: Partial<StructFieldValuesForSchema<TSchema>>): void {
        const src = values as Record<string, number | undefined>;
        for (const f of fields) {
          const v = src[f.name];
          if (typeof v === "number") {
            writeFieldRaw(index, f, v);
          }
        }
      },

      copyElement(dstIndex: number, srcView: StructArrayViewForSchema<TSchema>, srcIndex: number): void {
        if (srcView.byteStride !== byteStride) {
          throw new TypeError("Cannot copyElement between incompatible struct layouts.");
        }
        if (dstIndex < 0 || dstIndex >= count || srcIndex < 0 || srcIndex >= srcView.length) {
          throw new RangeError("StructArrayView.copyElement index out of bounds.");
        }
        const srcOff = srcIndex * byteStride;
        const dstOff = dstIndex * byteStride;
        bytes.set(srcView.bytes.subarray(srcOff, srcOff + byteStride), dstOff);
      },
    };

    Object.defineProperty(viewObj, "_jbv", {
      value: Object.freeze({
        f64,
        f32,
        i32,
        u32,
        i16,
        u16,
        i8,
        u8,
        dv,
        len: count,
        stride: byteStride,
      }),
      enumerable: false,
      configurable: false,
      writable: false,
    });

    return viewObj;
  }

  return Object.freeze({
    schema,
    layout,
    byteStride,
    alignment: maxAlign,

    allocate(count: number, options?: StructAllocateOptions): StructArrayViewForSchema<TSchema> {
      const n = Math.max(0, Math.trunc(count));
      const totalBytes = n * byteStride;
      const useShared = Boolean(options?.shared) && typeof SharedArrayBuffer === "function";
      const buf = useShared ? new SharedArrayBuffer(totalBytes) : new ArrayBuffer(totalBytes);
      return createView(buf, n, 0);
    },

    over(source: ArrayBufferLike | ArrayBufferView, count?: number, byteOffset = 0): StructArrayViewForSchema<TSchema> {
      return createView(source, count, byteOffset);
    },
  });
}

// ---------------------------------------------------------------------------
// Generic Zero-GC Batch Scene Transform Synchronizers (TransformBatch3D / 2D)
// Bridges contiguous Float32Array / Float64Array or defineStruct buffers to
// Godot Node3D / Node2D / Control instances in ONE JS -> C++ boundary crossing.
// ---------------------------------------------------------------------------

interface FastVectorBatchBridge {
  bsv3?(
    nodes: readonly unknown[],
    declCid: number,
    mid: number,
    coords: Float32Array | Float64Array,
    count: number,
    strideElems: number,
    offsetElems: number,
    batchId?: number,
    topologyVersion?: number,
  ): number;
  bsv2?(
    nodes: readonly unknown[],
    declCid: number,
    mid: number,
    coords: Float32Array | Float64Array,
    count: number,
    strideElems: number,
    offsetElems: number,
    batchId?: number,
    topologyVersion?: number,
  ): number;
}

function getFastVectorBatchBridge(): FastVectorBatchBridge | undefined {
  return (globalThis as { __jsb_vf?: FastVectorBatchBridge }).__jsb_vf;
}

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

const NODE3D_CID: number = (GODOT_TYPED_CLASS_IDS as Record<string, number>).Node3D ?? 0;
const NODE3D_METHOD_IDS: Readonly<Record<Transform3DTargetKind, number>> = Object.freeze({
  position: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node3D.set_position"] ?? 0,
  globalPosition: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node3D.set_global_position"] ?? 0,
  rotation: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node3D.set_rotation"] ?? 0,
  scale: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node3D.set_scale"] ?? 0,
});

const NODE2D_CID: number = (GODOT_TYPED_CLASS_IDS as Record<string, number>).Node2D ?? 0;
const NODE2D_METHOD_IDS: Readonly<Record<Transform2DTargetKind, number>> = Object.freeze({
  position: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node2D.set_position"] ?? 0,
  globalPosition: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node2D.set_global_position"] ?? 0,
  scale: (GODOT_TYPED_METHOD_IDS as Record<string, number>)["Node2D.set_scale"] ?? 0,
});

function applySlowFallback3D(
  nodes: readonly BatchNode3DLike[],
  coords: Float32Array | Float64Array,
  startIdx: number,
  endIdx: number,
  stride: number,
  offset: number,
  target: Transform3DTargetKind,
): void {
  for (let i = startIdx; i < endIdx; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    const base = i * stride + offset;
    const v = new Vector3(coords[base], coords[base + 1], coords[base + 2]);
    if (target === "position") {
      if (typeof node.setPosition === "function") node.setPosition(v);
      else node.position = v;
    } else if (target === "globalPosition") {
      if (typeof node.setGlobalPosition === "function") node.setGlobalPosition(v);
      else node.globalPosition = v;
    } else if (target === "rotation") {
      if (typeof node.setRotation === "function") node.setRotation(v);
      else node.rotation = v;
    } else {
      if (typeof node.setScale === "function") node.setScale(v);
      else node.scale = v;
    }
  }
}

function applySlowFallback2D(
  nodes: readonly BatchNode2DLike[],
  coords: Float32Array | Float64Array,
  startIdx: number,
  endIdx: number,
  stride: number,
  offset: number,
  target: Transform2DTargetKind,
): void {
  for (let i = startIdx; i < endIdx; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    const base = i * stride + offset;
    const v = new Vector2(coords[base], coords[base + 1]);
    if (target === "position") {
      if (typeof node.setPosition === "function") node.setPosition(v);
      else node.position = v;
    } else if (target === "globalPosition") {
      if (typeof node.setGlobalPosition === "function") node.setGlobalPosition(v);
      else node.globalPosition = v;
    } else {
      if (typeof node.setScale === "function") node.setScale(v);
      else node.scale = v;
    }
  }
}

function unwrapFastBatchReceiver(node: unknown): unknown {
  if (node !== null && typeof node === "object") {
    const raw = (node as { nativeObject?: unknown }).nativeObject;
    if (raw !== null && raw !== undefined) return raw;
  }
  return node;
}

let nextTransformBatchId = 0;

function allocTransformBatchId(): number {
  nextTransformBatchId = (nextTransformBatchId + 1) >>> 0;
  if (nextTransformBatchId === 0) nextTransformBatchId = 1;
  return nextTransformBatchId;
}

export class TransformBatch3D<TNode extends BatchNode3DLike = BatchNode3DLike> {
  readonly nodes: TNode[] = [];
  coords: Float32Array;
  private readonly batchId: number = allocTransformBatchId();
  private topologyVersion = 1;
  private readonly nativeTargets: unknown[] = [];
  private cachedStructBuf: ArrayBufferLike | null = null;
  private cachedStructByteOffset = -1;
  private cachedStructByteLen = -1;
  private cachedStructF32: Float32Array | null = null;
  private cachedStructF64: Float64Array | null = null;

  constructor(initialCapacity = 256) {
    const cap = Math.max(16, Math.trunc(initialCapacity));
    this.coords = new Float32Array(cap * 3);
  }

  static fromNodes<T extends BatchNode3DLike>(nodes: readonly T[]): TransformBatch3D<T> {
    const batch = new TransformBatch3D<T>(Math.max(16, nodes.length));
    for (let i = 0; i < nodes.length; i += 1) {
      batch.add(nodes[i]);
    }
    return batch;
  }

  get length(): number {
    return this.nodes.length;
  }

  private ensureCapacity(minCount: number): void {
    const needed = minCount * 3;
    if (needed <= this.coords.length) return;
    let nextLen = Math.max(48, this.coords.length * 2);
    while (nextLen < needed) nextLen *= 2;
    const next = new Float32Array(nextLen);
    next.set(this.coords);
    this.coords = next;
  }

  add(node: TNode, x = 0, y = 0, z = 0): number {
    const idx = this.nodes.length;
    this.ensureCapacity(idx + 1);
    this.nodes.push(node);
    this.nativeTargets.push(unwrapFastBatchReceiver(node));
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    const o = idx * 3;
    this.coords[o] = x;
    this.coords[o + 1] = y;
    this.coords[o + 2] = z;
    return idx;
  }

  setAt(index: number, x: number, y: number, z: number): void {
    const o = (index | 0) * 3;
    this.coords[o] = x;
    this.coords[o + 1] = y;
    this.coords[o + 2] = z;
  }

  removeAtSwap(index: number): TNode | undefined {
    const n = this.nodes.length;
    if (index < 0 || index >= n) return undefined;
    const removed = this.nodes[index];
    const last = n - 1;
    if (index !== last) {
      this.nodes[index] = this.nodes[last];
      this.nativeTargets[index] = this.nativeTargets[last];
      const dst = index * 3;
      const src = last * 3;
      this.coords[dst] = this.coords[src];
      this.coords[dst + 1] = this.coords[src + 1];
      this.coords[dst + 2] = this.coords[src + 2];
    }
    this.nodes.pop();
    this.nativeTargets.pop();
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    return removed;
  }

  clear(): void {
    this.nodes.length = 0;
    this.nativeTargets.length = 0;
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
  }

  flush(target: Transform3DTargetKind = "position", explicitCount?: number): void {
    const n = explicitCount !== undefined
      ? Math.min(this.nodes.length, Math.max(0, Math.trunc(explicitCount)))
      : this.nodes.length;
    if (n === 0) return;
    const mid = NODE3D_METHOD_IDS[target];
    const vf = getFastVectorBatchBridge();
    if (vf && typeof vf.bsv3 === "function" && NODE3D_CID !== 0 && mid !== 0) {
      const done = vf.bsv3(this.nativeTargets, NODE3D_CID, mid, this.coords, n, 3, 0, this.batchId, this.topologyVersion);
      if (done >= n) return;
      applySlowFallback3D(this.nodes, this.coords, Math.max(0, done), n, 3, 0, target);
      return;
    }
    applySlowFallback3D(this.nodes, this.coords, 0, n, 3, 0, target);
  }

  flushPositions(count?: number): void {
    this.flush("position", count);
  }

  flushGlobalPositions(count?: number): void {
    this.flush("globalPosition", count);
  }

  flushRotations(count?: number): void {
    this.flush("rotation", count);
  }

  flushScales(count?: number): void {
    this.flush("scale", count);
  }

  syncFromStruct<TSchema extends StructSchemaSpec>(
    view: StructArrayViewForSchema<TSchema>,
    firstComponentField: keyof TSchema & string,
    explicitCount?: number,
    target: Transform3DTargetKind = "position",
  ): void {
    const n = explicitCount !== undefined
      ? Math.min(this.nodes.length, view.length, Math.max(0, Math.trunc(explicitCount)))
      : Math.min(this.nodes.length, view.length);
    if (n === 0) return;
    const fields = view.layout.fields;
    let fIdx = -1;
    for (let i = 0; i < fields.length; i += 1) {
      if (fields[i].name === firstComponentField) {
        fIdx = i;
        break;
      }
    }
    if (fIdx < 0 || fIdx + 2 >= fields.length) {
      throw new TypeError(`TransformBatch3D.syncFromStruct requires 3 consecutive f32/f64 fields starting at "${firstComponentField}".`);
    }
    const f0 = fields[fIdx];
    const f1 = fields[fIdx + 1];
    const f2 = fields[fIdx + 2];
    const isF32 = f0.type === "f32" && f1.type === "f32" && f2.type === "f32" &&
      f1.byteOffset === f0.byteOffset + 4 && f2.byteOffset === f0.byteOffset + 8;
    const isF64 = f0.type === "f64" && f1.type === "f64" && f2.type === "f64" &&
      f1.byteOffset === f0.byteOffset + 8 && f2.byteOffset === f0.byteOffset + 16;
    if (!isF32 && !isF64) {
      throw new TypeError(`TransformBatch3D.syncFromStruct requires 3 contiguous f32 or f64 fields starting at "${firstComponentField}".`);
    }

    const elemSize = isF32 ? 4 : 8;
    if ((view.byteOffset & (elemSize - 1)) === 0 && (view.byteStride & (elemSize - 1)) === 0) {
      if (
        this.cachedStructBuf !== view.buffer ||
        this.cachedStructByteOffset !== view.byteOffset ||
        this.cachedStructByteLen !== view.byteLength
      ) {
        this.cachedStructBuf = view.buffer;
        this.cachedStructByteOffset = view.byteOffset;
        this.cachedStructByteLen = view.byteLength;
        this.cachedStructF32 = (view.byteOffset & 3) === 0 && (view.byteLength & 3) === 0
          ? new Float32Array(view.buffer, view.byteOffset, view.byteLength >>> 2)
          : null;
        this.cachedStructF64 = (view.byteOffset & 7) === 0 && (view.byteLength & 7) === 0
          ? new Float64Array(view.buffer, view.byteOffset, view.byteLength >>> 3)
          : null;
      }
      const typedView = isF32 ? this.cachedStructF32! : this.cachedStructF64!;
      const strideElems = view.byteStride / elemSize;
      const offsetElems = f0.byteOffset / elemSize;
      const mid = NODE3D_METHOD_IDS[target];
      const vf = getFastVectorBatchBridge();
      if (vf && typeof vf.bsv3 === "function" && NODE3D_CID !== 0 && mid !== 0) {
        const done = vf.bsv3(this.nativeTargets, NODE3D_CID, mid, typedView, n, strideElems, offsetElems, this.batchId, this.topologyVersion);
        if (done >= n) return;
        applySlowFallback3D(this.nodes, typedView, Math.max(0, done), n, strideElems, offsetElems, target);
        return;
      }
      applySlowFallback3D(this.nodes, typedView, 0, n, strideElems, offsetElems, target);
      return;
    }

    this.ensureCapacity(n);
    for (let i = 0; i < n; i += 1) {
      const o = i * 3;
      this.coords[o] = view.getField(i, f0.name as keyof TSchema & string);
      this.coords[o + 1] = view.getField(i, f1.name as keyof TSchema & string);
      this.coords[o + 2] = view.getField(i, f2.name as keyof TSchema & string);
    }
    this.flush(target, n);
  }
}

export class TransformBatch2D<TNode extends BatchNode2DLike = BatchNode2DLike> {
  readonly nodes: TNode[] = [];
  coords: Float32Array;
  private readonly batchId: number = allocTransformBatchId();
  private topologyVersion = 1;
  private readonly nativeTargets: unknown[] = [];
  private cachedStructBuf: ArrayBufferLike | null = null;
  private cachedStructByteOffset = -1;
  private cachedStructByteLen = -1;
  private cachedStructF32: Float32Array | null = null;
  private cachedStructF64: Float64Array | null = null;

  constructor(initialCapacity = 256) {
    const cap = Math.max(16, Math.trunc(initialCapacity));
    this.coords = new Float32Array(cap * 2);
  }

  static fromNodes<T extends BatchNode2DLike>(nodes: readonly T[]): TransformBatch2D<T> {
    const batch = new TransformBatch2D<T>(Math.max(16, nodes.length));
    for (let i = 0; i < nodes.length; i += 1) {
      batch.add(nodes[i]);
    }
    return batch;
  }

  get length(): number {
    return this.nodes.length;
  }

  private ensureCapacity(minCount: number): void {
    const needed = minCount * 2;
    if (needed <= this.coords.length) return;
    let nextLen = Math.max(32, this.coords.length * 2);
    while (nextLen < needed) nextLen *= 2;
    const next = new Float32Array(nextLen);
    next.set(this.coords);
    this.coords = next;
  }

  add(node: TNode, x = 0, y = 0): number {
    const idx = this.nodes.length;
    this.ensureCapacity(idx + 1);
    this.nodes.push(node);
    this.nativeTargets.push(unwrapFastBatchReceiver(node));
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    const o = idx * 2;
    this.coords[o] = x;
    this.coords[o + 1] = y;
    return idx;
  }

  setAt(index: number, x: number, y: number): void {
    const o = (index | 0) * 2;
    this.coords[o] = x;
    this.coords[o + 1] = y;
  }

  removeAtSwap(index: number): TNode | undefined {
    const n = this.nodes.length;
    if (index < 0 || index >= n) return undefined;
    const removed = this.nodes[index];
    const last = n - 1;
    if (index !== last) {
      this.nodes[index] = this.nodes[last];
      this.nativeTargets[index] = this.nativeTargets[last];
      const dst = index * 2;
      const src = last * 2;
      this.coords[dst] = this.coords[src];
      this.coords[dst + 1] = this.coords[src + 1];
    }
    this.nodes.pop();
    this.nativeTargets.pop();
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    return removed;
  }

  clear(): void {
    this.nodes.length = 0;
    this.nativeTargets.length = 0;
    this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
  }

  flush(target: Transform2DTargetKind = "position", explicitCount?: number): void {
    const n = explicitCount !== undefined
      ? Math.min(this.nodes.length, Math.max(0, Math.trunc(explicitCount)))
      : this.nodes.length;
    if (n === 0) return;
    const mid = NODE2D_METHOD_IDS[target];
    const vf = getFastVectorBatchBridge();
    if (vf && typeof vf.bsv2 === "function" && NODE2D_CID !== 0 && mid !== 0) {
      const done = vf.bsv2(this.nativeTargets, NODE2D_CID, mid, this.coords, n, 2, 0, this.batchId, this.topologyVersion);
      if (done >= n) return;
      applySlowFallback2D(this.nodes, this.coords, Math.max(0, done), n, 2, 0, target);
      return;
    }
    applySlowFallback2D(this.nodes, this.coords, 0, n, 2, 0, target);
  }

  flushPositions(count?: number): void {
    this.flush("position", count);
  }

  flushGlobalPositions(count?: number): void {
    this.flush("globalPosition", count);
  }

  flushScales(count?: number): void {
    this.flush("scale", count);
  }

  syncFromStruct<TSchema extends StructSchemaSpec>(
    view: StructArrayViewForSchema<TSchema>,
    firstComponentField: keyof TSchema & string,
    explicitCount?: number,
    target: Transform2DTargetKind = "position",
  ): void {
    const n = explicitCount !== undefined
      ? Math.min(this.nodes.length, view.length, Math.max(0, Math.trunc(explicitCount)))
      : Math.min(this.nodes.length, view.length);
    if (n === 0) return;
    const fields = view.layout.fields;
    let fIdx = -1;
    for (let i = 0; i < fields.length; i += 1) {
      if (fields[i].name === firstComponentField) {
        fIdx = i;
        break;
      }
    }
    if (fIdx < 0 || fIdx + 1 >= fields.length) {
      throw new TypeError(`TransformBatch2D.syncFromStruct requires 2 consecutive f32/f64 fields starting at "${firstComponentField}".`);
    }
    const f0 = fields[fIdx];
    const f1 = fields[fIdx + 1];
    const isF32 = f0.type === "f32" && f1.type === "f32" && f1.byteOffset === f0.byteOffset + 4;
    const isF64 = f0.type === "f64" && f1.type === "f64" && f1.byteOffset === f0.byteOffset + 8;
    if (!isF32 && !isF64) {
      throw new TypeError(`TransformBatch2D.syncFromStruct requires 2 contiguous f32 or f64 fields starting at "${firstComponentField}".`);
    }

    const elemSize = isF32 ? 4 : 8;
    if ((view.byteOffset & (elemSize - 1)) === 0 && (view.byteStride & (elemSize - 1)) === 0) {
      if (
        this.cachedStructBuf !== view.buffer ||
        this.cachedStructByteOffset !== view.byteOffset ||
        this.cachedStructByteLen !== view.byteLength
      ) {
        this.cachedStructBuf = view.buffer;
        this.cachedStructByteOffset = view.byteOffset;
        this.cachedStructByteLen = view.byteLength;
        this.cachedStructF32 = (view.byteOffset & 3) === 0 && (view.byteLength & 3) === 0
          ? new Float32Array(view.buffer, view.byteOffset, view.byteLength >>> 2)
          : null;
        this.cachedStructF64 = (view.byteOffset & 7) === 0 && (view.byteLength & 7) === 0
          ? new Float64Array(view.buffer, view.byteOffset, view.byteLength >>> 3)
          : null;
      }
      const typedView = isF32 ? this.cachedStructF32! : this.cachedStructF64!;
      const strideElems = view.byteStride / elemSize;
      const offsetElems = f0.byteOffset / elemSize;
      const mid = NODE2D_METHOD_IDS[target];
      const vf = getFastVectorBatchBridge();
      if (vf && typeof vf.bsv2 === "function" && NODE2D_CID !== 0 && mid !== 0) {
        const done = vf.bsv2(this.nativeTargets, NODE2D_CID, mid, typedView, n, strideElems, offsetElems, this.batchId, this.topologyVersion);
        if (done >= n) return;
        applySlowFallback2D(this.nodes, typedView, Math.max(0, done), n, strideElems, offsetElems, target);
        return;
      }
      applySlowFallback2D(this.nodes, typedView, 0, n, strideElems, offsetElems, target);
      return;
    }

    this.ensureCapacity(n);
    for (let i = 0; i < n; i += 1) {
      const o = i * 2;
      this.coords[o] = view.getField(i, f0.name as keyof TSchema & string);
      this.coords[o + 1] = view.getField(i, f1.name as keyof TSchema & string);
    }
    this.flush(target, n);
  }
}
