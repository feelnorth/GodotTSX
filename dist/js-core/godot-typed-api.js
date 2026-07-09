import { setGodotRuntimeBridge } from "./godot-runtime-context.js";
function constructTypedGodotObject(ctor, objectHandle, classId) {
    return new ctor(objectHandle, classId);
}
const typedSignalObjectConstructors = new Map();
export function registerTypedSignalObjectConstructors(constructors) {
    for (const ctor of constructors) {
        if (typeof ctor?.typedClassId === "number") {
            typedSignalObjectConstructors.set(ctor.typedClassId, ctor);
        }
    }
}
export class Vector3 {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.__godotType = "Vector3";
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
    }
    toArray() {
        return [this.x, this.y, this.z];
    }
    toGodotVariant() {
        return { __godotType: "Vector3", x: this.x, y: this.y, z: this.z };
    }
}
export class Vector2 {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.__godotType = "Vector2";
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
    }
    toArray() {
        return [this.x, this.y];
    }
    toGodotVariant() {
        return { __godotType: "Vector2", x: this.x, y: this.y };
    }
}
export class Color {
    constructor(r, g, b, a = 1) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
        this.__godotType = "Color";
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.r;
        target[offset + 1] = this.g;
        target[offset + 2] = this.b;
        target[offset + 3] = this.a;
    }
    toArray() {
        return [this.r, this.g, this.b, this.a];
    }
    toGodotVariant() {
        return { __godotType: "Color", r: this.r, g: this.g, b: this.b, a: this.a };
    }
}
export class Vector2i {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.__godotType = "Vector2i";
    }
    toArray() {
        return [this.x, this.y];
    }
    toGodotVariant() {
        return { __godotType: "Vector2i", x: this.x, y: this.y };
    }
}
export class Vector3i {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.__godotType = "Vector3i";
    }
    toArray() {
        return [this.x, this.y, this.z];
    }
    toGodotVariant() {
        return { __godotType: "Vector3i", x: this.x, y: this.y, z: this.z };
    }
}
export class Vector4 {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Vector4";
    }
    toArray() {
        return [this.x, this.y, this.z, this.w];
    }
    toGodotVariant() {
        return { __godotType: "Vector4", x: this.x, y: this.y, z: this.z, w: this.w };
    }
}
export class Vector4i {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Vector4i";
    }
    toArray() {
        return [this.x, this.y, this.z, this.w];
    }
    toGodotVariant() {
        return { __godotType: "Vector4i", x: this.x, y: this.y, z: this.z, w: this.w };
    }
}
export class Rect2 {
    constructor(position, size) {
        this.position = position;
        this.size = size;
        this.__godotType = "Rect2";
    }
    toGodotVariant() {
        return { __godotType: "Rect2", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
export class Rect2i {
    constructor(position, size) {
        this.position = position;
        this.size = size;
        this.__godotType = "Rect2i";
    }
    toGodotVariant() {
        return { __godotType: "Rect2i", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
export class AABB {
    constructor(position, size) {
        this.position = position;
        this.size = size;
        this.__godotType = "AABB";
    }
    toGodotVariant() {
        return { __godotType: "AABB", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
export class Quaternion {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Quaternion";
    }
    toArray() {
        return [this.x, this.y, this.z, this.w];
    }
    toGodotVariant() {
        return { __godotType: "Quaternion", x: this.x, y: this.y, z: this.z, w: this.w };
    }
}
export class Plane {
    constructor(normal, d) {
        this.normal = normal;
        this.d = d;
        this.__godotType = "Plane";
    }
    toGodotVariant() {
        return { __godotType: "Plane", normal: this.normal.toGodotVariant(), d: this.d };
    }
}
export class Basis {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.__godotType = "Basis";
    }
    toGodotVariant() {
        return { __godotType: "Basis", x: this.x.toGodotVariant(), y: this.y.toGodotVariant(), z: this.z.toGodotVariant() };
    }
}
export class Transform2D {
    constructor(x, y, origin) {
        this.x = x;
        this.y = y;
        this.origin = origin;
        this.__godotType = "Transform2D";
    }
    toGodotVariant() {
        return {
            __godotType: "Transform2D",
            x: this.x.toGodotVariant(),
            y: this.y.toGodotVariant(),
            origin: this.origin.toGodotVariant(),
        };
    }
}
export class Transform3D {
    constructor(basis, origin) {
        this.basis = basis;
        this.origin = origin;
        this.__godotType = "Transform3D";
    }
    toGodotVariant() {
        return { __godotType: "Transform3D", basis: this.basis.toGodotVariant(), origin: this.origin.toGodotVariant() };
    }
}
export class Projection {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Projection";
    }
    toGodotVariant() {
        return {
            __godotType: "Projection",
            x: this.x.toGodotVariant(),
            y: this.y.toGodotVariant(),
            z: this.z.toGodotVariant(),
            w: this.w.toGodotVariant(),
        };
    }
}
function isNativeTypedGodotObject(value) {
    return value !== null && typeof value === "object" && typeof value.call === "function";
}
export function isDirectNativeTypedGodotObject(value) {
    return isNativeTypedGodotObject(value) && typeof value.getInstanceId === "function";
}
function isGodotVariantRecord(value) {
    return value !== null && typeof value === "object";
}
function hasGodotVariantEncoder(value) {
    return value !== null && typeof value === "object" && typeof value.toGodotVariant === "function";
}
export function normalizeTypedSignalVector2(value) {
    if (value instanceof Vector2) {
        return value;
    }
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2") {
        return value;
    }
    if (typeof value.x !== "number" || typeof value.y !== "number") {
        return value;
    }
    return new Vector2(value.x, value.y);
}
export function normalizeTypedSignalVector3(value) {
    if (value instanceof Vector3) {
        return value;
    }
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3") {
        return value;
    }
    if (typeof value.x !== "number" || typeof value.y !== "number" || typeof value.z !== "number") {
        return value;
    }
    return new Vector3(value.x, value.y, value.z);
}
export function normalizeTypedSignalColor(value) {
    if (value instanceof Color) {
        return value;
    }
    if (!isGodotVariantRecord(value) || value.__godotType !== "Color") {
        return value;
    }
    if (typeof value.r !== "number" || typeof value.g !== "number" || typeof value.b !== "number") {
        return value;
    }
    return new Color(value.r, value.g, value.b, typeof value.a === "number" ? value.a : 1);
}
function isTypedBuiltinValue(value) {
    return value instanceof Vector2 ||
        value instanceof Vector2i ||
        value instanceof Vector3 ||
        value instanceof Vector3i ||
        value instanceof Vector4 ||
        value instanceof Vector4i ||
        value instanceof Color ||
        value instanceof Rect2 ||
        value instanceof Rect2i ||
        value instanceof AABB ||
        value instanceof Quaternion ||
        value instanceof Plane ||
        value instanceof Basis ||
        value instanceof Transform2D ||
        value instanceof Transform3D ||
        value instanceof Projection;
}
function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}
function normalizeBuiltinVector2(value) {
    if (value instanceof Vector2)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) ? new Vector2(value.x, value.y) : undefined;
}
function normalizeBuiltinVector2i(value) {
    if (value instanceof Vector2i)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector2i")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) ? new Vector2i(value.x, value.y) : undefined;
}
function normalizeBuiltinVector3(value) {
    if (value instanceof Vector3)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z)
        ? new Vector3(value.x, value.y, value.z)
        : undefined;
}
function normalizeBuiltinVector3i(value) {
    if (value instanceof Vector3i)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector3i")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z)
        ? new Vector3i(value.x, value.y, value.z)
        : undefined;
}
function normalizeBuiltinVector4(value) {
    if (value instanceof Vector4)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector4")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
        ? new Vector4(value.x, value.y, value.z, value.w)
        : undefined;
}
function normalizeBuiltinVector4i(value) {
    if (value instanceof Vector4i)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Vector4i")
        return undefined;
    return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
        ? new Vector4i(value.x, value.y, value.z, value.w)
        : undefined;
}
function normalizeBuiltinColor(value) {
    if (value instanceof Color)
        return value;
    if (!isGodotVariantRecord(value) || value.__godotType !== "Color")
        return undefined;
    return finiteNumber(value.r) && finiteNumber(value.g) && finiteNumber(value.b)
        ? new Color(value.r, value.g, value.b, finiteNumber(value.a) ? value.a : 1)
        : undefined;
}
function normalizeTypedBuiltinVariant(value) {
    if (isTypedBuiltinValue(value)) {
        return value;
    }
    const vector2 = normalizeBuiltinVector2(value);
    if (vector2)
        return vector2;
    const vector2i = normalizeBuiltinVector2i(value);
    if (vector2i)
        return vector2i;
    const vector3 = normalizeBuiltinVector3(value);
    if (vector3)
        return vector3;
    const vector3i = normalizeBuiltinVector3i(value);
    if (vector3i)
        return vector3i;
    const vector4 = normalizeBuiltinVector4(value);
    if (vector4)
        return vector4;
    const vector4i = normalizeBuiltinVector4i(value);
    if (vector4i)
        return vector4i;
    const color = normalizeBuiltinColor(value);
    if (color)
        return color;
    if (!isGodotVariantRecord(value)) {
        return value;
    }
    if (value.__godotType === "Rect2") {
        const position = normalizeBuiltinVector2(value.position);
        const size = normalizeBuiltinVector2(value.size);
        return position && size ? new Rect2(position, size) : value;
    }
    if (value.__godotType === "Rect2i") {
        const position = normalizeBuiltinVector2i(value.position);
        const size = normalizeBuiltinVector2i(value.size);
        return position && size ? new Rect2i(position, size) : value;
    }
    if (value.__godotType === "AABB") {
        const position = normalizeBuiltinVector3(value.position);
        const size = normalizeBuiltinVector3(value.size);
        return position && size ? new AABB(position, size) : value;
    }
    if (value.__godotType === "Quaternion") {
        return finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z) && finiteNumber(value.w)
            ? new Quaternion(value.x, value.y, value.z, value.w)
            : value;
    }
    if (value.__godotType === "Plane") {
        const normal = normalizeBuiltinVector3(value.normal);
        return normal && finiteNumber(value.d) ? new Plane(normal, value.d) : value;
    }
    if (value.__godotType === "Basis") {
        const x = normalizeBuiltinVector3(value.x);
        const y = normalizeBuiltinVector3(value.y);
        const z = normalizeBuiltinVector3(value.z);
        return x && y && z ? new Basis(x, y, z) : value;
    }
    if (value.__godotType === "Transform2D") {
        const x = normalizeBuiltinVector2(value.x);
        const y = normalizeBuiltinVector2(value.y);
        const origin = normalizeBuiltinVector2(value.origin);
        return x && y && origin ? new Transform2D(x, y, origin) : value;
    }
    if (value.__godotType === "Transform3D") {
        const basisValue = normalizeTypedBuiltinVariant(value.basis);
        const origin = normalizeBuiltinVector3(value.origin);
        return basisValue instanceof Basis && origin ? new Transform3D(basisValue, origin) : value;
    }
    if (value.__godotType === "Projection") {
        const x = normalizeBuiltinVector4(value.x);
        const y = normalizeBuiltinVector4(value.y);
        const z = normalizeBuiltinVector4(value.z);
        const w = normalizeBuiltinVector4(value.w);
        return x && y && z && w ? new Projection(x, y, z, w) : value;
    }
    return value;
}
function readTypedObjectHandle(value) {
    if (value === null || typeof value !== "object") {
        return undefined;
    }
    const record = value;
    for (const candidate of [record.objectHandle, record.typedObjectHandle, record.handle]) {
        if (typeof candidate === "number" && Number.isFinite(candidate)) {
            return candidate;
        }
        if (typeof candidate === "string" && candidate.length > 0) {
            return candidate;
        }
    }
    return undefined;
}
function readTypedClassId(value) {
    if (value === null || typeof value !== "object") {
        return undefined;
    }
    const record = value;
    for (const candidate of [record.typedClassId, record.classId]) {
        if (typeof candidate === "number" && Number.isFinite(candidate)) {
            return candidate;
        }
    }
    return undefined;
}
export function wrapTypedGodotObject(ctor, value) {
    const runtimeCtor = ctor;
    if (value instanceof runtimeCtor) {
        return value;
    }
    if (typeof value === "number" || typeof value === "string") {
        return constructTypedGodotObject(ctor, value);
    }
    if (isNativeTypedGodotObject(value)) {
        return constructTypedGodotObject(ctor, value);
    }
    const handle = readTypedObjectHandle(value);
    if (handle !== undefined) {
        return constructTypedGodotObject(ctor, handle);
    }
    throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
}
function normalizeTypedSignalPayloadValue(value, wrapObject, normalizedContainers) {
    if (isTypedBuiltinValue(value) || value instanceof TypedGodotObject) {
        return value;
    }
    const builtinValue = normalizeTypedBuiltinVariant(value);
    if (builtinValue !== value) {
        return builtinValue;
    }
    if (isGodotVariantRecord(value) && value.__godotType === "TypedObjectRef") {
        const typedClassId = readTypedClassId(value);
        const ctor = typedClassId === undefined ? undefined : typedSignalObjectConstructors.get(typedClassId);
        if (ctor) {
            return wrapObject(ctor, value);
        }
    }
    if (Array.isArray(value)) {
        const cached = normalizedContainers.get(value);
        if (cached !== undefined) {
            return cached;
        }
        const normalized = [];
        normalizedContainers.set(value, normalized);
        let changed = false;
        for (const item of value) {
            const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
            changed = changed || next !== item;
            normalized.push(next);
        }
        if (!changed) {
            normalizedContainers.set(value, value);
        }
        return changed ? normalized : value;
    }
    if (isGodotVariantRecord(value)) {
        const cached = normalizedContainers.get(value);
        if (cached !== undefined) {
            return cached;
        }
        const normalized = {};
        normalizedContainers.set(value, normalized);
        let changed = false;
        for (const [key, item] of Object.entries(value)) {
            const next = normalizeTypedSignalPayloadValue(item, wrapObject, normalizedContainers);
            changed = changed || next !== item;
            normalized[key] = next;
        }
        if (!changed) {
            normalizedContainers.set(value, value);
        }
        return changed ? normalized : value;
    }
    return value;
}
const typedSignalCallbacks = new Map();
let nextTypedSignalCallbackId = 1;
const typedCallableCallbacks = new Map();
let nextTypedCallableCallbackId = 1;
function wrapTypedSignalCallback(callback, argumentNormalizers) {
    if (!argumentNormalizers?.some((normalizer) => typeof normalizer === "function")) {
        return callback;
    }
    return (...args) => {
        const normalizedArgs = args.map((arg, index) => {
            const normalizer = argumentNormalizers[index];
            return typeof normalizer === "function" ? normalizer(arg) : arg;
        });
        return callback(...normalizedArgs);
    };
}
export function registerTypedSignalCallback(callback, argumentNormalizers) {
    const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
    typedSignalCallbacks.set(callbackId, wrapTypedSignalCallback(callback, argumentNormalizers));
    return callbackId;
}
export function unregisterTypedSignalCallback(callbackId) {
    return typedSignalCallbacks.delete(callbackId);
}
export function dispatchTypedSignalCallback(payload) {
    const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
    const callback = typedSignalCallbacks.get(callbackId);
    if (typeof callback !== "function") {
        return false;
    }
    const args = Array.isArray(payload.args) ? payload.args : [];
    callback(...args);
    return true;
}
export function registerTypedCallableCallback(callback) {
    if (typeof callback !== "function") {
        throw new Error("JSB_TYPE_MISMATCH: typed callable callback requires a function.");
    }
    const callbackId = `jsb_callable_cb_${nextTypedCallableCallbackId++}`;
    typedCallableCallbacks.set(callbackId, callback);
    return callbackId;
}
export function unregisterTypedCallableCallback(callbackId) {
    return typedCallableCallbacks.delete(callbackId);
}
export function dispatchTypedCallableCallback(payload) {
    const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
    const callback = typedCallableCallbacks.get(callbackId);
    if (typeof callback !== "function") {
        return false;
    }
    const args = Array.isArray(payload.args) ? payload.args : [];
    return callback(...args);
}
function toTypedSignalCallbackId(callback, argumentNormalizers) {
    if (typeof callback === "string") {
        return callback;
    }
    if (typeof callback !== "function") {
        throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a callbackId string or function.");
    }
    return registerTypedSignalCallback(callback, argumentNormalizers);
}
function normalizeTypedArgument(value) {
    if (value instanceof TypedGodotObject) {
        return value.toNativeTypedObject();
    }
    if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
        return value;
    }
    if (typeof value === "function" || hasGodotVariantEncoder(value)) {
        return normalizeBridgeArgument(value);
    }
    return value;
}
function normalizeBridgeArgument(value) {
    if (typeof value === "function") {
        return {
            __godotType: "Callable",
            callbackId: registerTypedCallableCallback(value),
            argumentCount: Math.max(0, Math.min(4, value.length)),
        };
    }
    if (value instanceof TypedGodotObject) {
        return value.toVariant();
    }
    if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
        return value.toGodotVariant();
    }
    if (hasGodotVariantEncoder(value)) {
        return normalizeBridgeArgument(value.toGodotVariant());
    }
    if (isNativeTypedGodotObject(value)) {
        const handle = readTypedObjectHandle(value);
        return {
            __godotType: "TypedObjectRef",
            handle: handle ?? 0,
            typedObjectHandle: handle,
            objectHandle: handle,
        };
    }
    if (Array.isArray(value)) {
        return value.map((item) => normalizeBridgeArgument(item));
    }
    if (value && typeof value === "object") {
        const record = {};
        for (const [key, item] of Object.entries(value)) {
            record[key] = normalizeBridgeArgument(item);
        }
        return record;
    }
    return value;
}
function decodeBridgeResult(value) {
    if (value && typeof value === "object") {
        const record = value;
        if (record.ok === false) {
            throw new Error(String(record.message || record.errorCode || "JSB_TYPED_BRIDGE_CALL_FAILED"));
        }
        if (Object.prototype.hasOwnProperty.call(record, "value")) {
            return record.value;
        }
    }
    return value;
}
function requireSynchronousBridgeResult(value, op) {
    if (value && typeof value.then === "function") {
        throw new Error(`JSB_ASYNC_BRIDGE_NOT_SUPPORTED: ${op} returned a Promise in a synchronous typed API call.`);
    }
    return decodeBridgeResult(value);
}
export class TypedGodotObject {
    constructor(bridge, classId, objectHandle) {
        this.bridge = bridge;
        this.typedClassId = classId;
        if (typeof objectHandle === "number" || typeof objectHandle === "string") {
            this.nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            this.typedObjectHandle = objectHandle;
            return;
        }
        const bridgedHandle = readTypedObjectHandle(objectHandle);
        if (bridgedHandle !== undefined && !isNativeTypedGodotObject(objectHandle)) {
            this.nativeObject = bridge.wrapTypedObject(classId, bridgedHandle);
            this.typedObjectHandle = bridgedHandle;
            return;
        }
        if (!isNativeTypedGodotObject(objectHandle)) {
            throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires a handle or native typed object.");
        }
        this.nativeObject = objectHandle;
        this.typedObjectHandle = readTypedObjectHandle(objectHandle) ?? 0;
    }
    callTypedMethod(methodId, args = []) {
        const typedArgs = args.map(normalizeTypedArgument);
        if (this.nativeObject) {
            return this.nativeObject.call(methodId, ...typedArgs);
        }
        return this.bridge.callTypedMethod(this.typedClassId, this.typedObjectHandle, methodId, typedArgs);
    }
    getDirectNativeObject() {
        return this.nativeObject;
    }
    callDirectTypedMethod(methodName, methodId, args = []) {
        const typedArgs = args.map(normalizeTypedArgument);
        const direct = this.nativeObject
            ? this.nativeObject[methodName]
            : undefined;
        if (typeof direct === "function") {
            return direct.apply(this.nativeObject, typedArgs);
        }
        if (this.nativeObject) {
            return this.nativeObject.call(methodId, ...typedArgs);
        }
        return this.bridge.callTypedMethod(this.typedClassId, this.typedObjectHandle, methodId, typedArgs);
    }
    getTypedProperty(propertyId) {
        if (this.nativeObject?.getProperty) {
            return this.nativeObject.getProperty(propertyId);
        }
        return this.bridge.getTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId);
    }
    getDirectTypedProperty(propertyName, propertyId) {
        if (this.nativeObject && propertyName in this.nativeObject) {
            return this.nativeObject[propertyName];
        }
        return this.getTypedProperty(propertyId);
    }
    setTypedProperty(propertyId, value) {
        const typedValue = normalizeTypedArgument(value);
        if (this.nativeObject?.setProperty) {
            return this.nativeObject.setProperty(propertyId, typedValue);
        }
        return this.bridge.setTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId, typedValue);
    }
    setDirectTypedProperty(propertyName, propertyId, value) {
        const typedValue = normalizeTypedArgument(value);
        if (this.nativeObject && propertyName in this.nativeObject) {
            this.nativeObject[propertyName] = typedValue;
            return undefined;
        }
        return this.setTypedProperty(propertyId, typedValue);
    }
    connectTypedSignalById(signalId, callback, argumentNormalizers) {
        const callbackId = toTypedSignalCallbackId(callback, argumentNormalizers);
        if (this.nativeObject?.connectSignal) {
            return this.nativeObject.connectSignal(signalId, callbackId);
        }
        return this.bridge.connectTypedSignal(this.typedClassId, this.typedObjectHandle, signalId, callbackId);
    }
    wrapTypedObject(ctor, value) {
        setGodotRuntimeBridge(this.bridge);
        return wrapTypedGodotObject(ctor, value);
    }
    normalizeTypedSignalPayload(value) {
        return normalizeTypedSignalPayloadValue(value, (ctor, payload) => this.wrapTypedObject(ctor, payload), new WeakMap());
    }
    toNativeTypedObject() {
        return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
    }
    free() {
        if (this.nativeObject?.free) {
            this.nativeObject.free();
            return;
        }
        this.bridge.freeObject(this.typedObjectHandle);
    }
    toVariant() {
        return {
            __godotType: "TypedObjectRef",
            handle: this.typedObjectHandle,
            typedObjectHandle: this.typedObjectHandle,
            objectHandle: this.typedObjectHandle,
            typedClassId: this.typedClassId,
            classId: this.typedClassId,
        };
    }
}
TypedGodotObject.typedClassId = 0;
export function createGodotBridgeTypedBindingBridge(bridge, options = {}) {
    const singletonTargets = {
        1006: "ResourceLoader",
        1024: "Engine",
        1025: "ProjectSettings",
        1026: "Input",
        1027: "Time",
        ...(options.singletonTargets ?? {}),
    };
    const callBridge = (op, params) => requireSynchronousBridgeResult(bridge.call(op, params), op);
    const wrapTypedObject = (classId, objectHandle) => ({
        objectHandle,
        typedObjectHandle: objectHandle,
        handle: objectHandle,
        call(methodId, ...args) {
            return callBridge("typed.object.call", {
                target: objectHandle,
                typedClassId: classId,
                classId,
                typedObjectHandle: objectHandle,
                objectHandle,
                methodId,
                args: args.map(normalizeBridgeArgument),
            });
        },
        getProperty(propertyId) {
            return callBridge("typed.object.get", {
                target: objectHandle,
                typedClassId: classId,
                classId,
                typedObjectHandle: objectHandle,
                objectHandle,
                propertyId,
            });
        },
        setProperty(propertyId, value) {
            return callBridge("typed.object.set", {
                target: objectHandle,
                typedClassId: classId,
                classId,
                typedObjectHandle: objectHandle,
                objectHandle,
                propertyId,
                value: normalizeBridgeArgument(value),
            });
        },
        connectSignal(signalId, callbackId) {
            return callBridge("typed.object.connect_signal", {
                target: objectHandle,
                typedClassId: classId,
                classId,
                typedObjectHandle: objectHandle,
                objectHandle,
                signalId,
                callbackId,
            });
        },
        free() {
            return callBridge("typed.object.free", {
                objectHandle,
                typedObjectHandle: objectHandle,
                target: objectHandle,
            });
        },
    });
    return {
        directNativeObjectInstances: false,
        wrapTypedObject,
        constructObject(classId, className) {
            const constructed = callBridge("typed.object.construct", { classId, className });
            if (isNativeTypedGodotObject(constructed)) {
                return constructed;
            }
            const handle = readTypedObjectHandle(constructed);
            if (handle === undefined) {
                throw new Error(`JSB_TYPE_MISMATCH: typed constructor did not return a handle for ${className}.`);
            }
            return wrapTypedObject(classId, handle);
        },
        freeObject(objectHandle) {
            callBridge("typed.object.free", { objectHandle, typedObjectHandle: objectHandle, target: objectHandle });
        },
        queueFreeObject(objectHandle) {
            callBridge("typed.object.queue_free", { objectHandle, typedObjectHandle: objectHandle, target: objectHandle });
        },
        callTypedMethod(classId, objectHandle, methodId, args) {
            return wrapTypedObject(classId, objectHandle).call(methodId, ...args);
        },
        getTypedProperty(classId, objectHandle, propertyId) {
            return wrapTypedObject(classId, objectHandle).getProperty?.(propertyId);
        },
        setTypedProperty(classId, objectHandle, propertyId, value) {
            return wrapTypedObject(classId, objectHandle).setProperty?.(propertyId, value);
        },
        connectTypedSignal(classId, objectHandle, signalId, callbackId) {
            return wrapTypedObject(classId, objectHandle).connectSignal?.(signalId, callbackId);
        },
        callSingletonTypedMethod(classId, methodId, args) {
            const target = singletonTargets[classId] ?? String(classId);
            return callBridge("typed.object.call", {
                target,
                typedClassId: classId,
                classId,
                methodId,
                args: args.map(normalizeBridgeArgument),
            });
        },
        callUtilityFunction(functionId, args) {
            return callBridge("typed.utility.call", {
                functionId,
                args: args.map(normalizeBridgeArgument),
            });
        },
        callBuiltinMethod(builtinClassId, methodId, base, args) {
            return callBridge("typed.builtin.call", {
                builtinClassId,
                methodId,
                base: normalizeBridgeArgument(base),
                args: args.map(normalizeBridgeArgument),
            });
        },
    };
}
export function createGlobalTypedBindingBridge(globalScope = globalThis) {
    const namespace = globalScope.__jsbradgeTypedGodot;
    if (!namespace || typeof namespace.wrap !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: global __jsbradgeTypedGodot typed bridge is not installed.");
    }
    return {
        directNativeObjectInstances: true,
        wrapTypedObject(classId, objectHandle) {
            const object = namespace.wrap(classId, objectHandle);
            if (!isNativeTypedGodotObject(object)) {
                throw new Error("JSB_TYPE_MISMATCH: native typed bridge returned an invalid object wrapper.");
            }
            return object;
        },
        constructObject(classId, className) {
            const directConstructor = namespace[className];
            if (typeof directConstructor === "function") {
                const object = new directConstructor();
                if (!isNativeTypedGodotObject(object)) {
                    throw new Error("JSB_TYPE_MISMATCH: native typed constructor returned an invalid object wrapper.");
                }
                return object;
            }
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
        callUtilityFunction(functionId, args) {
            if (typeof namespace.callUtilityFunction !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native typed utility function bridge is not installed.");
            }
            return namespace.callUtilityFunction(functionId, args.map(normalizeTypedArgument));
        },
        callBuiltinMethod(builtinClassId, methodId, base, args) {
            if (typeof namespace.callBuiltinMethod !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native typed builtin method bridge is not installed.");
            }
            return namespace.callBuiltinMethod(builtinClassId, methodId, normalizeTypedArgument(base), args.map(normalizeTypedArgument));
        },
    };
}
export class MemoryTypedBindingBridge {
    constructor() {
        this.directNativeObjectInstances = false;
        this.nextObjectHandle = 1;
        this.calls = [];
        this.propertyGets = [];
        this.propertySets = [];
        this.signalConnections = [];
        this.singletonCalls = [];
        this.utilityCalls = [];
        this.builtinCalls = [];
        this.constructedObjects = [];
        this.freedObjects = [];
        this.queuedFreeObjects = [];
    }
    wrapTypedObject(classId, objectHandle) {
        return {
            objectHandle,
            call: (methodId, ...args) => this.callTypedMethod(classId, objectHandle, methodId, args),
            getProperty: (propertyId) => this.getTypedProperty(classId, objectHandle, propertyId),
            setProperty: (propertyId, value) => this.setTypedProperty(classId, objectHandle, propertyId, value),
            connectSignal: (signalId, callbackId) => this.connectTypedSignal(classId, objectHandle, signalId, callbackId),
        };
    }
    constructObject(classId, className) {
        const objectHandle = this.nextObjectHandle++;
        this.constructedObjects.push({ classId, className, objectHandle });
        return this.wrapTypedObject(classId, objectHandle);
    }
    freeObject(objectHandle) {
        this.freedObjects.push(objectHandle);
    }
    queueFreeObject(objectHandle) {
        this.queuedFreeObjects.push(objectHandle);
    }
    callTypedMethod(classId, objectHandle, methodId, args) {
        this.calls.push({ classId, methodId, objectHandle, args });
        return undefined;
    }
    getTypedProperty(classId, objectHandle, propertyId) {
        this.propertyGets.push({ classId, propertyId, objectHandle });
        return undefined;
    }
    setTypedProperty(classId, objectHandle, propertyId, value) {
        this.propertySets.push({ classId, propertyId, objectHandle, value });
        return undefined;
    }
    connectTypedSignal(classId, objectHandle, signalId, callbackId) {
        this.signalConnections.push({ classId, signalId, objectHandle, callbackId });
        return undefined;
    }
    callSingletonTypedMethod(classId, methodId, args) {
        this.singletonCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
        return undefined;
    }
    callUtilityFunction(functionId, args) {
        this.utilityCalls.push({ functionId, args: args.map(normalizeTypedArgument) });
        return undefined;
    }
    callBuiltinMethod(builtinClassId, methodId, base, args) {
        this.builtinCalls.push({
            builtinClassId,
            methodId,
            base: normalizeBridgeArgument(base),
            args: args.map(normalizeBridgeArgument),
        });
        return undefined;
    }
}
export function createMemoryTypedBindingBridge() {
    return new MemoryTypedBindingBridge();
}
export class GodotTypedApi {
    constructor(bridge = createGlobalTypedBindingBridge()) {
        this.bridge = bridge;
        setGodotRuntimeBridge(bridge);
    }
    wrapObject(ctor, objectHandle) {
        setGodotRuntimeBridge(this.bridge);
        return constructTypedGodotObject(ctor, objectHandle);
    }
}
