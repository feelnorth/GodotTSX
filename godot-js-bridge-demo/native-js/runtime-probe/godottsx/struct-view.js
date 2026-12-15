"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.TransformBatch2D = exports.TransformBatch3D = void 0;
exports.defineStruct = defineStruct;
const godot_typed_api_js_1 = require("./godot-typed-api.js");
const godot_typed_ids_js_1 = require("./generated/godot.typed.ids.js");
const SCALAR_TYPE_META = {
    f64: { size: 8, align: 8, shift: 3 },
    f32: { size: 4, align: 4, shift: 2 },
    i32: { size: 4, align: 4, shift: 2 },
    u32: { size: 4, align: 4, shift: 2 },
    i16: { size: 2, align: 2, shift: 1 },
    u16: { size: 2, align: 2, shift: 1 },
    i8: { size: 1, align: 1, shift: 0 },
    u8: { size: 1, align: 1, shift: 0 },
};
function alignUp(offset, align) {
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
function defineStruct(schema) {
    const keys = Object.keys(schema);
    if (keys.length === 0) {
        throw new TypeError("defineStruct requires at least one scalar field.");
    }
    const fields = [];
    const fieldByName = new Map();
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
        const fieldLayout = Object.freeze({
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
    const layout = Object.freeze({
        byteStride,
        alignment: maxAlign,
        fields: Object.freeze(fields),
    });
    function createView(source, explicitCount, explicitByteOffset = 0) {
        let buffer;
        let baseByteOffset;
        let availableBytes;
        if (ArrayBuffer.isView(source)) {
            buffer = source.buffer;
            baseByteOffset = source.byteOffset + explicitByteOffset;
            availableBytes = source.byteLength - explicitByteOffset;
        }
        else {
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
            throw new RangeError(`StructArrayView count (${count}) exceeds buffer capacity (${maxElements} elements of ${byteStride} bytes).`);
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
        const readFieldRaw = (elemIndex, f) => {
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
        const writeFieldRaw = (elemIndex, f, val) => {
            if (elemIndex < 0 || elemIndex >= count) {
                throw new RangeError(`Struct index ${elemIndex} out of bounds [0, ${count}).`);
            }
            const bOff = elemIndex * byteStride + f.byteOffset;
            switch (f.type) {
                case "f32":
                    if (f32)
                        f32[bOff >>> 2] = val;
                    else
                        dv.setFloat32(bOff, val, true);
                    break;
                case "f64":
                    if (f64)
                        f64[bOff >>> 3] = val;
                    else
                        dv.setFloat64(bOff, val, true);
                    break;
                case "i32":
                    if (i32)
                        i32[bOff >>> 2] = val;
                    else
                        dv.setInt32(bOff, val, true);
                    break;
                case "u32":
                    if (u32)
                        u32[bOff >>> 2] = val;
                    else
                        dv.setUint32(bOff, val, true);
                    break;
                case "i16":
                    if (i16)
                        i16[bOff >>> 1] = val;
                    else
                        dv.setInt16(bOff, val, true);
                    break;
                case "u16":
                    if (u16)
                        u16[bOff >>> 1] = val;
                    else
                        dv.setUint16(bOff, val, true);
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
        const cursorProto = {
            bind(nextIndex) {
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
            get() {
                return this._idx;
            },
            enumerable: false,
            configurable: false,
        });
        for (const f of fields) {
            const fOff = f.byteOffset;
            let getter;
            let setter;
            if (f.type === "f32" && f32) {
                getter = function () { return f32[(this._bOff + fOff) >>> 2]; };
                setter = function (v) { f32[(this._bOff + fOff) >>> 2] = v; };
            }
            else if (f.type === "f64" && f64) {
                getter = function () { return f64[(this._bOff + fOff) >>> 3]; };
                setter = function (v) { f64[(this._bOff + fOff) >>> 3] = v; };
            }
            else if (f.type === "i32" && i32) {
                getter = function () { return i32[(this._bOff + fOff) >>> 2]; };
                setter = function (v) { i32[(this._bOff + fOff) >>> 2] = v; };
            }
            else if (f.type === "u32" && u32) {
                getter = function () { return u32[(this._bOff + fOff) >>> 2]; };
                setter = function (v) { u32[(this._bOff + fOff) >>> 2] = v; };
            }
            else if (f.type === "i16" && i16) {
                getter = function () { return i16[(this._bOff + fOff) >>> 1]; };
                setter = function (v) { i16[(this._bOff + fOff) >>> 1] = v; };
            }
            else if (f.type === "u16" && u16) {
                getter = function () { return u16[(this._bOff + fOff) >>> 1]; };
                setter = function (v) { u16[(this._bOff + fOff) >>> 1] = v; };
            }
            else if (f.type === "i8") {
                getter = function () { return i8[this._bOff + fOff]; };
                setter = function (v) { i8[this._bOff + fOff] = v; };
            }
            else if (f.type === "u8") {
                getter = function () { return u8[this._bOff + fOff]; };
                setter = function (v) { u8[this._bOff + fOff] = v; };
            }
            else {
                getter = function () { return readFieldRaw((this._bOff / byteStride) | 0, f); };
                setter = function (v) { writeFieldRaw((this._bOff / byteStride) | 0, f, v); };
            }
            Object.defineProperty(cursorProto, f.name, {
                get: getter,
                set: setter,
                enumerable: true,
                configurable: false,
            });
        }
        const viewObj = {
            length: count,
            byteStride,
            byteOffset: baseByteOffset,
            byteLength: totalByteLen,
            buffer,
            bytes,
            layout,
            cursor(initialIndex = 0) {
                const c = Object.create(cursorProto);
                c._idx = 0;
                c._bOff = 0;
                if (count > 0 || initialIndex !== 0) {
                    c.bind(initialIndex);
                }
                return c;
            },
            getField(index, field) {
                const f = fieldByName.get(field);
                if (!f)
                    throw new TypeError(`Unknown struct field "${field}".`);
                return readFieldRaw(index, f);
            },
            setField(index, field, value) {
                const f = fieldByName.get(field);
                if (!f)
                    throw new TypeError(`Unknown struct field "${field}".`);
                writeFieldRaw(index, f, value);
            },
            readInto(index, target) {
                const out = target;
                for (const f of fields) {
                    out[f.name] = readFieldRaw(index, f);
                }
                return out;
            },
            writeFrom(index, values) {
                const src = values;
                for (const f of fields) {
                    const v = src[f.name];
                    if (typeof v === "number") {
                        writeFieldRaw(index, f, v);
                    }
                }
            },
            copyElement(dstIndex, srcView, srcIndex) {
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
        allocate(count, options) {
            const n = Math.max(0, Math.trunc(count));
            const totalBytes = n * byteStride;
            const useShared = Boolean(options?.shared) && typeof SharedArrayBuffer === "function";
            const buf = useShared ? new SharedArrayBuffer(totalBytes) : new ArrayBuffer(totalBytes);
            return createView(buf, n, 0);
        },
        over(source, count, byteOffset = 0) {
            return createView(source, count, byteOffset);
        },
    });
}
function getFastVectorBatchBridge() {
    return globalThis.__jsb_vf;
}
const NODE3D_CID = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node3D ?? 0;
const NODE3D_METHOD_IDS = Object.freeze({
    position: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node3D.set_position"] ?? 0,
    globalPosition: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node3D.set_global_position"] ?? 0,
    rotation: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node3D.set_rotation"] ?? 0,
    scale: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node3D.set_scale"] ?? 0,
});
const NODE2D_CID = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node2D ?? 0;
const NODE2D_METHOD_IDS = Object.freeze({
    position: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node2D.set_position"] ?? 0,
    globalPosition: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node2D.set_global_position"] ?? 0,
    scale: godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node2D.set_scale"] ?? 0,
});
function applySlowFallback3D(nodes, coords, startIdx, endIdx, stride, offset, target) {
    for (let i = startIdx; i < endIdx; i += 1) {
        const node = nodes[i];
        if (!node)
            continue;
        const base = i * stride + offset;
        const v = new godot_typed_api_js_1.Vector3(coords[base], coords[base + 1], coords[base + 2]);
        if (target === "position") {
            if (typeof node.setPosition === "function")
                node.setPosition(v);
            else
                node.position = v;
        }
        else if (target === "globalPosition") {
            if (typeof node.setGlobalPosition === "function")
                node.setGlobalPosition(v);
            else
                node.globalPosition = v;
        }
        else if (target === "rotation") {
            if (typeof node.setRotation === "function")
                node.setRotation(v);
            else
                node.rotation = v;
        }
        else {
            if (typeof node.setScale === "function")
                node.setScale(v);
            else
                node.scale = v;
        }
    }
}
function applySlowFallback2D(nodes, coords, startIdx, endIdx, stride, offset, target) {
    for (let i = startIdx; i < endIdx; i += 1) {
        const node = nodes[i];
        if (!node)
            continue;
        const base = i * stride + offset;
        const v = new godot_typed_api_js_1.Vector2(coords[base], coords[base + 1]);
        if (target === "position") {
            if (typeof node.setPosition === "function")
                node.setPosition(v);
            else
                node.position = v;
        }
        else if (target === "globalPosition") {
            if (typeof node.setGlobalPosition === "function")
                node.setGlobalPosition(v);
            else
                node.globalPosition = v;
        }
        else {
            if (typeof node.setScale === "function")
                node.setScale(v);
            else
                node.scale = v;
        }
    }
}
function unwrapFastBatchReceiver(node) {
    if (node !== null && typeof node === "object") {
        const raw = node.nativeObject;
        if (raw !== null && raw !== undefined)
            return raw;
    }
    return node;
}
let nextTransformBatchId = 0;
function allocTransformBatchId() {
    nextTransformBatchId = (nextTransformBatchId + 1) >>> 0;
    if (nextTransformBatchId === 0)
        nextTransformBatchId = 1;
    return nextTransformBatchId;
}
class TransformBatch3D {
    constructor(initialCapacity = 256) {
        this.nodes = [];
        this.batchId = allocTransformBatchId();
        this.topologyVersion = 1;
        this.nativeTargets = [];
        this.cachedStructBuf = null;
        this.cachedStructByteOffset = -1;
        this.cachedStructByteLen = -1;
        this.cachedStructF32 = null;
        this.cachedStructF64 = null;
        const cap = Math.max(16, Math.trunc(initialCapacity));
        this.coords = new Float32Array(cap * 3);
    }
    static fromNodes(nodes) {
        const batch = new TransformBatch3D(Math.max(16, nodes.length));
        for (let i = 0; i < nodes.length; i += 1) {
            batch.add(nodes[i]);
        }
        return batch;
    }
    get length() {
        return this.nodes.length;
    }
    ensureCapacity(minCount) {
        const needed = minCount * 3;
        if (needed <= this.coords.length)
            return;
        let nextLen = Math.max(48, this.coords.length * 2);
        while (nextLen < needed)
            nextLen *= 2;
        const next = new Float32Array(nextLen);
        next.set(this.coords);
        this.coords = next;
    }
    add(node, x = 0, y = 0, z = 0) {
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
    setAt(index, x, y, z) {
        const o = (index | 0) * 3;
        this.coords[o] = x;
        this.coords[o + 1] = y;
        this.coords[o + 2] = z;
    }
    removeAtSwap(index) {
        const n = this.nodes.length;
        if (index < 0 || index >= n)
            return undefined;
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
    clear() {
        this.nodes.length = 0;
        this.nativeTargets.length = 0;
        this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    }
    flush(target = "position", explicitCount) {
        const n = explicitCount !== undefined
            ? Math.min(this.nodes.length, Math.max(0, Math.trunc(explicitCount)))
            : this.nodes.length;
        if (n === 0)
            return;
        const mid = NODE3D_METHOD_IDS[target];
        const vf = getFastVectorBatchBridge();
        if (vf && typeof vf.bsv3 === "function" && NODE3D_CID !== 0 && mid !== 0) {
            const done = vf.bsv3(this.nativeTargets, NODE3D_CID, mid, this.coords, n, 3, 0, this.batchId, this.topologyVersion);
            if (done >= n)
                return;
            applySlowFallback3D(this.nodes, this.coords, Math.max(0, done), n, 3, 0, target);
            return;
        }
        applySlowFallback3D(this.nodes, this.coords, 0, n, 3, 0, target);
    }
    flushPositions(count) {
        this.flush("position", count);
    }
    flushGlobalPositions(count) {
        this.flush("globalPosition", count);
    }
    flushRotations(count) {
        this.flush("rotation", count);
    }
    flushScales(count) {
        this.flush("scale", count);
    }
    syncFromStruct(view, firstComponentField, explicitCount, target = "position") {
        const n = explicitCount !== undefined
            ? Math.min(this.nodes.length, view.length, Math.max(0, Math.trunc(explicitCount)))
            : Math.min(this.nodes.length, view.length);
        if (n === 0)
            return;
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
            if (this.cachedStructBuf !== view.buffer ||
                this.cachedStructByteOffset !== view.byteOffset ||
                this.cachedStructByteLen !== view.byteLength) {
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
            const typedView = isF32 ? this.cachedStructF32 : this.cachedStructF64;
            const strideElems = view.byteStride / elemSize;
            const offsetElems = f0.byteOffset / elemSize;
            const mid = NODE3D_METHOD_IDS[target];
            const vf = getFastVectorBatchBridge();
            if (vf && typeof vf.bsv3 === "function" && NODE3D_CID !== 0 && mid !== 0) {
                const done = vf.bsv3(this.nativeTargets, NODE3D_CID, mid, typedView, n, strideElems, offsetElems, this.batchId, this.topologyVersion);
                if (done >= n)
                    return;
                applySlowFallback3D(this.nodes, typedView, Math.max(0, done), n, strideElems, offsetElems, target);
                return;
            }
            applySlowFallback3D(this.nodes, typedView, 0, n, strideElems, offsetElems, target);
            return;
        }
        this.ensureCapacity(n);
        for (let i = 0; i < n; i += 1) {
            const o = i * 3;
            this.coords[o] = view.getField(i, f0.name);
            this.coords[o + 1] = view.getField(i, f1.name);
            this.coords[o + 2] = view.getField(i, f2.name);
        }
        this.flush(target, n);
    }
}
exports.TransformBatch3D = TransformBatch3D;
class TransformBatch2D {
    constructor(initialCapacity = 256) {
        this.nodes = [];
        this.batchId = allocTransformBatchId();
        this.topologyVersion = 1;
        this.nativeTargets = [];
        this.cachedStructBuf = null;
        this.cachedStructByteOffset = -1;
        this.cachedStructByteLen = -1;
        this.cachedStructF32 = null;
        this.cachedStructF64 = null;
        const cap = Math.max(16, Math.trunc(initialCapacity));
        this.coords = new Float32Array(cap * 2);
    }
    static fromNodes(nodes) {
        const batch = new TransformBatch2D(Math.max(16, nodes.length));
        for (let i = 0; i < nodes.length; i += 1) {
            batch.add(nodes[i]);
        }
        return batch;
    }
    get length() {
        return this.nodes.length;
    }
    ensureCapacity(minCount) {
        const needed = minCount * 2;
        if (needed <= this.coords.length)
            return;
        let nextLen = Math.max(32, this.coords.length * 2);
        while (nextLen < needed)
            nextLen *= 2;
        const next = new Float32Array(nextLen);
        next.set(this.coords);
        this.coords = next;
    }
    add(node, x = 0, y = 0) {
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
    setAt(index, x, y) {
        const o = (index | 0) * 2;
        this.coords[o] = x;
        this.coords[o + 1] = y;
    }
    removeAtSwap(index) {
        const n = this.nodes.length;
        if (index < 0 || index >= n)
            return undefined;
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
    clear() {
        this.nodes.length = 0;
        this.nativeTargets.length = 0;
        this.topologyVersion = ((this.topologyVersion + 1) >>> 0) || 1;
    }
    flush(target = "position", explicitCount) {
        const n = explicitCount !== undefined
            ? Math.min(this.nodes.length, Math.max(0, Math.trunc(explicitCount)))
            : this.nodes.length;
        if (n === 0)
            return;
        const mid = NODE2D_METHOD_IDS[target];
        const vf = getFastVectorBatchBridge();
        if (vf && typeof vf.bsv2 === "function" && NODE2D_CID !== 0 && mid !== 0) {
            const done = vf.bsv2(this.nativeTargets, NODE2D_CID, mid, this.coords, n, 2, 0, this.batchId, this.topologyVersion);
            if (done >= n)
                return;
            applySlowFallback2D(this.nodes, this.coords, Math.max(0, done), n, 2, 0, target);
            return;
        }
        applySlowFallback2D(this.nodes, this.coords, 0, n, 2, 0, target);
    }
    flushPositions(count) {
        this.flush("position", count);
    }
    flushGlobalPositions(count) {
        this.flush("globalPosition", count);
    }
    flushScales(count) {
        this.flush("scale", count);
    }
    syncFromStruct(view, firstComponentField, explicitCount, target = "position") {
        const n = explicitCount !== undefined
            ? Math.min(this.nodes.length, view.length, Math.max(0, Math.trunc(explicitCount)))
            : Math.min(this.nodes.length, view.length);
        if (n === 0)
            return;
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
            if (this.cachedStructBuf !== view.buffer ||
                this.cachedStructByteOffset !== view.byteOffset ||
                this.cachedStructByteLen !== view.byteLength) {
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
            const typedView = isF32 ? this.cachedStructF32 : this.cachedStructF64;
            const strideElems = view.byteStride / elemSize;
            const offsetElems = f0.byteOffset / elemSize;
            const mid = NODE2D_METHOD_IDS[target];
            const vf = getFastVectorBatchBridge();
            if (vf && typeof vf.bsv2 === "function" && NODE2D_CID !== 0 && mid !== 0) {
                const done = vf.bsv2(this.nativeTargets, NODE2D_CID, mid, typedView, n, strideElems, offsetElems, this.batchId, this.topologyVersion);
                if (done >= n)
                    return;
                applySlowFallback2D(this.nodes, typedView, Math.max(0, done), n, strideElems, offsetElems, target);
                return;
            }
            applySlowFallback2D(this.nodes, typedView, 0, n, strideElems, offsetElems, target);
            return;
        }
        this.ensureCapacity(n);
        for (let i = 0; i < n; i += 1) {
            const o = i * 2;
            this.coords[o] = view.getField(i, f0.name);
            this.coords[o + 1] = view.getField(i, f1.name);
        }
        this.flush(target, n);
    }
}
exports.TransformBatch2D = TransformBatch2D;
