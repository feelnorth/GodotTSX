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
  ): StructArrayView<TSchema> {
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

    const viewObj: StructArrayView<TSchema> = {
      length: count,
      byteStride,
      byteOffset: baseByteOffset,
      byteLength: totalByteLen,
      buffer,
      bytes,
      layout,

      cursor(initialIndex = 0): StructCursor<TSchema> {
        const c = Object.create(cursorProto) as { _idx: number; _bOff: number; bind(i: number): unknown };
        c._idx = 0;
        c._bOff = 0;
        if (count > 0 || initialIndex !== 0) {
          c.bind(initialIndex);
        }
        return c as unknown as StructCursor<TSchema>;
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

      readInto(index: number, target: Partial<StructFieldValues<TSchema>>): StructFieldValues<TSchema> {
        const out = target as Record<string, number>;
        for (const f of fields) {
          out[f.name] = readFieldRaw(index, f);
        }
        return out as StructFieldValues<TSchema>;
      },

      writeFrom(index: number, values: Partial<StructFieldValues<TSchema>>): void {
        const src = values as Record<string, number | undefined>;
        for (const f of fields) {
          const v = src[f.name];
          if (typeof v === "number") {
            writeFieldRaw(index, f, v);
          }
        }
      },

      copyElement(dstIndex: number, srcView: StructArrayView<TSchema>, srcIndex: number): void {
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

    allocate(count: number, options?: StructAllocateOptions): StructArrayView<TSchema> {
      const n = Math.max(0, Math.trunc(count));
      const totalBytes = n * byteStride;
      const useShared = Boolean(options?.shared) && typeof SharedArrayBuffer === "function";
      const buf = useShared ? new SharedArrayBuffer(totalBytes) : new ArrayBuffer(totalBytes);
      return createView(buf, n, 0);
    },

    over(source: ArrayBufferLike | ArrayBufferView, count?: number, byteOffset = 0): StructArrayView<TSchema> {
      return createView(source, count, byteOffset);
    },
  });
}
