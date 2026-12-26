"use strict";
var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var _MemoryTypedBindingBridge_instances, _MemoryTypedBindingBridge_callTypedMethod, _MemoryTypedBindingBridge_getTypedProperty, _MemoryTypedBindingBridge_setTypedProperty, _MemoryTypedBindingBridge_connectTypedSignal, _MemoryTypedBindingBridge_isTypedSignalConnected, _MemoryTypedBindingBridge_disconnectTypedSignal, _MemoryTypedBindingBridge_signalConnectionKey, _MemoryTypedBindingBridge_releaseObjectSignalConnections;
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotTypedApi = exports.MemoryTypedBindingBridge = exports.TypedGodotObject = exports.Projection = exports.Transform3D = exports.Transform2D = exports.Basis = exports.Plane = exports.Quaternion = exports.AABB = exports.Rect2i = exports.Rect2 = exports.Vector4i = exports.Vector4 = exports.Vector3i = exports.Vector2i = exports.Color = exports.Vector2 = exports.Vector3 = void 0;
exports.isNativeTypedGodotObject = isNativeTypedGodotObject;
exports.isDirectNativeTypedGodotObject = isDirectNativeTypedGodotObject;
exports.normalizeTypedSignalVector2 = normalizeTypedSignalVector2;
exports.normalizeTypedSignalVector3 = normalizeTypedSignalVector3;
exports.normalizeTypedSignalColor = normalizeTypedSignalColor;
exports.wrapTypedGodotObject = wrapTypedGodotObject;
exports.registerTypedSignalCallback = registerTypedSignalCallback;
exports.getTypedSignalCallback = getTypedSignalCallback;
exports.unregisterTypedSignalCallback = unregisterTypedSignalCallback;
exports.dispatchTypedSignalCallback = dispatchTypedSignalCallback;
exports.dispatchTypedSignalCallbackDirect0 = dispatchTypedSignalCallbackDirect0;
exports.dispatchTypedSignalCallbackDirect1 = dispatchTypedSignalCallbackDirect1;
exports.dispatchTypedSignalCallbackDirect = dispatchTypedSignalCallbackDirect;
exports.callSpeedSingleton0 = callSpeedSingleton0;
exports.tryFastSingletonBoolInt1 = tryFastSingletonBoolInt1;
exports.callSpeedSingleton1 = callSpeedSingleton1;
exports.callSpeedSingleton2 = callSpeedSingleton2;
exports.callSpeedSingleton3 = callSpeedSingleton3;
exports.callSpeedSingleton4 = callSpeedSingleton4;
exports.callSpeedSingletonOpt1 = callSpeedSingletonOpt1;
exports.callSpeedSingletonOpt2 = callSpeedSingletonOpt2;
exports.callSpeedSingletonOpt3 = callSpeedSingletonOpt3;
exports.callSpeedSingletonOpt4 = callSpeedSingletonOpt4;
exports.callSpeedSingleton = callSpeedSingleton;
exports.callSpeedSingletonVarargs = callSpeedSingletonVarargs;
exports.createGlobalTypedBindingBridge = createGlobalTypedBindingBridge;
exports.createMemoryTypedBindingBridge = createMemoryTypedBindingBridge;
const godot_runtime_context_js_1 = require("./godot-runtime-context.js");
const godot_typed_internal_js_1 = require("./godot-typed-internal.js");
const godot_typed_ids_js_1 = require("./generated/godot.typed.ids.js");
function isGlobalDirectNativeObjectModeEnabled() {
    return (typeof __godottsxTypedGodot === "object" &&
        __godottsxTypedGodot !== null &&
        __godottsxTypedGodot.directNativeObjectInstances === true);
}
function constructTypedGodotObject(ctor, nativeObject, classId) {
    if (isGlobalDirectNativeObjectModeEnabled() &&
        isDirectNativeTypedGodotObject(nativeObject) &&
        (Object.prototype.hasOwnProperty.call(ctor, "typedClassId") ||
            nativeObject instanceof ctor)) {
        return nativeObject;
    }
    return (0, godot_typed_internal_js_1.materializeTypedObject)(ctor, nativeObject, classId ?? ctor.typedClassId);
}
class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.__godotType = "Vector3";
    }
    add(other) {
        return new Vector3(this.x + other.x, this.y + other.y, this.z + other.z);
    }
    sub(other) {
        return new Vector3(this.x - other.x, this.y - other.y, this.z - other.z);
    }
    mul(other) {
        if (typeof other === "number") {
            return new Vector3(this.x * other, this.y * other, this.z * other);
        }
        return new Vector3(this.x * other.x, this.y * other.y, this.z * other.z);
    }
    scale(scalar) {
        return new Vector3(this.x * scalar, this.y * scalar, this.z * scalar);
    }
    div(other) {
        if (typeof other === "number") {
            return new Vector3(this.x / other, this.y / other, this.z / other);
        }
        return new Vector3(this.x / other.x, this.y / other.y, this.z / other.z);
    }
    neg() {
        return new Vector3(-this.x, -this.y, -this.z);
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
exports.Vector3 = Vector3;
Vector3.ZERO = Object.freeze(new Vector3(0, 0, 0));
Vector3.ONE = Object.freeze(new Vector3(1, 1, 1));
Vector3.UP = Object.freeze(new Vector3(0, 1, 0));
Vector3.DOWN = Object.freeze(new Vector3(0, -1, 0));
Vector3.FORWARD = Object.freeze(new Vector3(0, 0, -1));
Vector3.BACK = Object.freeze(new Vector3(0, 0, 1));
Vector3.LEFT = Object.freeze(new Vector3(-1, 0, 0));
Vector3.RIGHT = Object.freeze(new Vector3(1, 0, 0));
class Vector2 {
    constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
        this.__godotType = "Vector2";
    }
    add(other) {
        return new Vector2(this.x + other.x, this.y + other.y);
    }
    sub(other) {
        return new Vector2(this.x - other.x, this.y - other.y);
    }
    mul(other) {
        if (typeof other === "number") {
            return new Vector2(this.x * other, this.y * other);
        }
        return new Vector2(this.x * other.x, this.y * other.y);
    }
    scale(scalar) {
        return new Vector2(this.x * scalar, this.y * scalar);
    }
    div(other) {
        if (typeof other === "number") {
            return new Vector2(this.x / other, this.y / other);
        }
        return new Vector2(this.x / other.x, this.y / other.y);
    }
    neg() {
        return new Vector2(-this.x, -this.y);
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
exports.Vector2 = Vector2;
Vector2.ZERO = Object.freeze(new Vector2(0, 0));
Vector2.ONE = Object.freeze(new Vector2(1, 1));
Vector2.UP = Object.freeze(new Vector2(0, -1));
Vector2.DOWN = Object.freeze(new Vector2(0, 1));
Vector2.LEFT = Object.freeze(new Vector2(-1, 0));
Vector2.RIGHT = Object.freeze(new Vector2(1, 0));
class Color {
    constructor(r = 0, g = 0, b = 0, a = 1) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
        this.__godotType = "Color";
    }
    add(other) {
        return new Color(this.r + other.r, this.g + other.g, this.b + other.b, this.a + other.a);
    }
    sub(other) {
        return new Color(this.r - other.r, this.g - other.g, this.b - other.b, this.a - other.a);
    }
    mul(other) {
        if (typeof other === "number") {
            return new Color(this.r * other, this.g * other, this.b * other, this.a * other);
        }
        return new Color(this.r * other.r, this.g * other.g, this.b * other.b, this.a * other.a);
    }
    scale(scalar) {
        return new Color(this.r * scalar, this.g * scalar, this.b * scalar, this.a * scalar);
    }
    div(other) {
        if (typeof other === "number") {
            return new Color(this.r / other, this.g / other, this.b / other, this.a / other);
        }
        return new Color(this.r / other.r, this.g / other.g, this.b / other.b, this.a / other.a);
    }
    neg() {
        return new Color(1 - this.r, 1 - this.g, 1 - this.b, 1 - this.a);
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
exports.Color = Color;
class Vector2i {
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
exports.Vector2i = Vector2i;
class Vector3i {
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
exports.Vector3i = Vector3i;
class Vector4 {
    constructor(x = 0, y = 0, z = 0, w = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Vector4";
    }
    add(other) {
        return new Vector4(this.x + other.x, this.y + other.y, this.z + other.z, this.w + other.w);
    }
    sub(other) {
        return new Vector4(this.x - other.x, this.y - other.y, this.z - other.z, this.w - other.w);
    }
    mul(other) {
        if (typeof other === "number") {
            return new Vector4(this.x * other, this.y * other, this.z * other, this.w * other);
        }
        return new Vector4(this.x * other.x, this.y * other.y, this.z * other.z, this.w * other.w);
    }
    scale(scalar) {
        return new Vector4(this.x * scalar, this.y * scalar, this.z * scalar, this.w * scalar);
    }
    div(other) {
        if (typeof other === "number") {
            return new Vector4(this.x / other, this.y / other, this.z / other, this.w / other);
        }
        return new Vector4(this.x / other.x, this.y / other.y, this.z / other.z, this.w / other.w);
    }
    neg() {
        return new Vector4(-this.x, -this.y, -this.z, -this.w);
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
        target[offset + 3] = this.w;
    }
    toArray() {
        return [this.x, this.y, this.z, this.w];
    }
    toGodotVariant() {
        return { __godotType: "Vector4", x: this.x, y: this.y, z: this.z, w: this.w };
    }
}
exports.Vector4 = Vector4;
Vector4.ZERO = Object.freeze(new Vector4(0, 0, 0, 0));
Vector4.ONE = Object.freeze(new Vector4(1, 1, 1, 1));
class Vector4i {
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
exports.Vector4i = Vector4i;
class Rect2 {
    constructor(position = Vector2.ZERO, size = Vector2.ZERO) {
        this.position = position;
        this.size = size;
        this.__godotType = "Rect2";
    }
    toGodotVariant() {
        return { __godotType: "Rect2", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
exports.Rect2 = Rect2;
class Rect2i {
    constructor(position, size) {
        this.position = position;
        this.size = size;
        this.__godotType = "Rect2i";
    }
    toGodotVariant() {
        return { __godotType: "Rect2i", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
exports.Rect2i = Rect2i;
class AABB {
    constructor(position, size) {
        this.position = position;
        this.size = size;
        this.__godotType = "AABB";
    }
    toGodotVariant() {
        return { __godotType: "AABB", position: this.position.toGodotVariant(), size: this.size.toGodotVariant() };
    }
}
exports.AABB = AABB;
class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        this.__godotType = "Quaternion";
    }
    add(other) {
        return new Quaternion(this.x + other.x, this.y + other.y, this.z + other.z, this.w + other.w);
    }
    sub(other) {
        return new Quaternion(this.x - other.x, this.y - other.y, this.z - other.z, this.w - other.w);
    }
    mul(other) {
        if (typeof other === "number") {
            return new Quaternion(this.x * other, this.y * other, this.z * other, this.w * other);
        }
        return new Quaternion(this.w * other.x + this.x * other.w + this.y * other.z - this.z * other.y, this.w * other.y - this.x * other.z + this.y * other.w + this.z * other.x, this.w * other.z + this.x * other.y - this.y * other.x + this.z * other.w, this.w * other.w - this.x * other.x - this.y * other.y - this.z * other.z);
    }
    scale(scalar) {
        return new Quaternion(this.x * scalar, this.y * scalar, this.z * scalar, this.w * scalar);
    }
    div(scalar) {
        return new Quaternion(this.x / scalar, this.y / scalar, this.z / scalar, this.w / scalar);
    }
    neg() {
        return new Quaternion(-this.x, -this.y, -this.z, -this.w);
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
        target[offset + 3] = this.w;
    }
    toArray() {
        return [this.x, this.y, this.z, this.w];
    }
    toGodotVariant() {
        return { __godotType: "Quaternion", x: this.x, y: this.y, z: this.z, w: this.w };
    }
}
exports.Quaternion = Quaternion;
Quaternion.IDENTITY = Object.freeze(new Quaternion(0, 0, 0, 1));
class Plane {
    constructor(normal, d) {
        this.normal = normal;
        this.d = d;
        this.__godotType = "Plane";
    }
    toGodotVariant() {
        return { __godotType: "Plane", normal: this.normal.toGodotVariant(), d: this.d };
    }
}
exports.Plane = Plane;
class Basis {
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
exports.Basis = Basis;
class Transform2D {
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
exports.Transform2D = Transform2D;
class Transform3D {
    constructor(basis, origin) {
        this.basis = basis;
        this.origin = origin;
        this.__godotType = "Transform3D";
    }
    toGodotVariant() {
        return { __godotType: "Transform3D", basis: this.basis.toGodotVariant(), origin: this.origin.toGodotVariant() };
    }
}
exports.Transform3D = Transform3D;
class Projection {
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
exports.Projection = Projection;
const NATIVE_VALUE_PROTOTYPES_PROPERTY = "__godottsxNativeValuePrototypesV1";
const nativeValuePrototypes = Object.freeze(Object.fromEntries([
    Vector2,
    Vector2i,
    Vector3,
    Vector3i,
    Vector4,
    Vector4i,
    Color,
    Rect2,
    Rect2i,
    AABB,
    Quaternion,
    Plane,
    Basis,
    Transform2D,
    Transform3D,
    Projection,
].map((ctor) => [ctor.name, ctor.prototype])));
const nativeValuePrototypeDescriptor = Object.getOwnPropertyDescriptor(globalThis, NATIVE_VALUE_PROTOTYPES_PROPERTY);
if (nativeValuePrototypeDescriptor === undefined) {
    Object.defineProperty(globalThis, NATIVE_VALUE_PROTOTYPES_PROPERTY, {
        value: nativeValuePrototypes,
        writable: false,
        configurable: false,
        enumerable: false,
    });
}
else if (nativeValuePrototypeDescriptor.value !== nativeValuePrototypes &&
    (nativeValuePrototypeDescriptor.writable !== false ||
        nativeValuePrototypeDescriptor.configurable !== false ||
        nativeValuePrototypeDescriptor.enumerable !== false ||
        typeof nativeValuePrototypeDescriptor.value !== "object" ||
        nativeValuePrototypeDescriptor.value === null ||
        !Object.entries(nativeValuePrototypes).every(([name, prototype]) => nativeValuePrototypeDescriptor.value[name] === prototype))) {
    throw new Error("JSB_NATIVE_VALUE_PROTOTYPE_REGISTRY_INVALID: primitive prototype registry 不可用。");
}
const verifiedDirectNativePrototypes = new WeakSet();
let hotDirectProto0 = null;
let hotDirectProto1 = null;
let hotDirectProto2 = null;
let hotDirectProto3 = null;
let hotDirectProto4 = null;
let hotDirectProto5 = null;
let hotDirectProto6 = null;
let hotDirectProto7 = null;
let nextHotDirectProtoSlot = 0;
function rememberDirectNativeProto(proto) {
    if (proto instanceof TypedGodotObject) {
        return;
    }
    verifiedDirectNativePrototypes.add(proto);
    if (proto === hotDirectProto0 ||
        proto === hotDirectProto1 ||
        proto === hotDirectProto2 ||
        proto === hotDirectProto3 ||
        proto === hotDirectProto4 ||
        proto === hotDirectProto5 ||
        proto === hotDirectProto6 ||
        proto === hotDirectProto7) {
        return;
    }
    const slot = nextHotDirectProtoSlot;
    nextHotDirectProtoSlot = (slot + 1) & 7;
    if (slot === 0)
        hotDirectProto0 = proto;
    else if (slot === 1)
        hotDirectProto1 = proto;
    else if (slot === 2)
        hotDirectProto2 = proto;
    else if (slot === 3)
        hotDirectProto3 = proto;
    else if (slot === 4)
        hotDirectProto4 = proto;
    else if (slot === 5)
        hotDirectProto5 = proto;
    else if (slot === 6)
        hotDirectProto6 = proto;
    else
        hotDirectProto7 = proto;
}
function isKnownDirectNativeProto(proto) {
    return (proto === hotDirectProto0 ||
        proto === hotDirectProto1 ||
        proto === hotDirectProto2 ||
        proto === hotDirectProto3 ||
        proto === hotDirectProto4 ||
        proto === hotDirectProto5 ||
        proto === hotDirectProto6 ||
        proto === hotDirectProto7 ||
        verifiedDirectNativePrototypes.has(proto));
}
const getObjectProto = Object.getPrototypeOf;
const objectHasOwn = Object.hasOwn ??
    Function.prototype.call.bind(Object.prototype.hasOwnProperty);
function isNativeTypedGodotObject(value) {
    if (value === null || typeof value !== "object")
        return false;
    const proto = getObjectProto(value);
    if (proto !== null && isKnownDirectNativeProto(proto)) {
        return true;
    }
    if (Array.isArray(value))
        return false;
    const hasCall = typeof value.call === "function";
    if (hasCall &&
        proto !== null &&
        proto !== Object.prototype &&
        typeof value.getInstanceId === "function" &&
        !objectHasOwn(value, "call") &&
        !objectHasOwn(value, "getInstanceId")) {
        rememberDirectNativeProto(proto);
    }
    return hasCall;
}
function isDirectNativeTypedGodotObject(value) {
    if (value === null || typeof value !== "object")
        return false;
    const proto = getObjectProto(value);
    if (proto !== null && isKnownDirectNativeProto(proto)) {
        return true;
    }
    const ok = typeof value.call === "function" &&
        typeof value.getInstanceId === "function";
    if (ok &&
        proto !== null &&
        proto !== Object.prototype &&
        !objectHasOwn(value, "call") &&
        !objectHasOwn(value, "getInstanceId")) {
        rememberDirectNativeProto(proto);
    }
    return ok;
}
function isGodotVariantRecord(value) {
    return value !== null && typeof value === "object";
}
function hasGodotVariantEncoder(value) {
    return value !== null && typeof value === "object" && typeof value.toGodotVariant === "function";
}
function normalizeTypedSignalVector2(value) {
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
function normalizeTypedSignalVector3(value) {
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
function normalizeTypedSignalColor(value) {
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
function wrapTypedGodotObject(ctor, value) {
    if (value !== null && typeof value === "object") {
        const proto = Object.getPrototypeOf(value);
        if (proto !== null &&
            isKnownDirectNativeProto(proto) &&
            isGlobalDirectNativeObjectModeEnabled()) {
            return value;
        }
        if (isGlobalDirectNativeObjectModeEnabled() &&
            isDirectNativeTypedGodotObject(value)) {
            return value;
        }
    }
    const runtimeCtor = ctor;
    if (value === null || value === undefined) {
        return null;
    }
    if (value instanceof runtimeCtor) {
        return value;
    }
    if (isNativeTypedGodotObject(value)) {
        const resolver = globalThis.__godottsxResolveTypedClassCtor;
        const actualClassId = Number(value.classId) >>> 0;
        const targetCtor = actualClassId > 0 && typeof resolver === "function"
            ? resolver(actualClassId, ctor)
            : ctor;
        return constructTypedGodotObject(targetCtor, value);
    }
    throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
}
function normalizeTypedSignalPayloadValue(value, wrapObject, normalizedContainers) {
    if (isTypedBuiltinValue(value) || value instanceof TypedGodotObject) {
        return value;
    }
    if (isNativeTypedGodotObject(value)) {
        return value;
    }
    const builtinValue = normalizeTypedBuiltinVariant(value);
    if (builtinValue !== value) {
        return builtinValue;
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
const stableTypedSignalCallbackRecords = new WeakMap();
const stableTypedSignalCallbackEntriesByTarget = new WeakMap();
let nextTypedSignalCallbackId = 1;
function wrapTypedSignalCallback(callback, argumentNormalizers) {
    if (!argumentNormalizers?.some((normalizer) => typeof normalizer === "function")) {
        return callback;
    }
    if (argumentNormalizers.length === 1) {
        const n0 = argumentNormalizers[0];
        if (typeof n0 === "function") {
            return function normalizedSignal1(a0) {
                if (arguments.length === 1) {
                    return callback(n0(a0));
                }
                const normalizedArgs = new Array(arguments.length);
                for (let i = 0; i < arguments.length; i += 1) {
                    const arg = arguments[i];
                    normalizedArgs[i] = i === 0 ? n0(arg) : arg;
                }
                return callback(...normalizedArgs);
            };
        }
    }
    return (...args) => {
        const normalizedArgs = args.map((arg, index) => {
            const normalizer = argumentNormalizers[index];
            return typeof normalizer === "function" ? normalizer(arg) : arg;
        });
        return callback(...normalizedArgs);
    };
}
function registerTypedSignalCallback(callback, argumentNormalizers) {
    if (typeof callback !== "function") {
        throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a function.");
    }
    const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
    typedSignalCallbacks.set(callbackId, {
        callback: wrapTypedSignalCallback(callback, argumentNormalizers),
    });
    return callbackId;
}
function notifyTypedSignalCallbackRemoved(callbackId) {
    const onRemoved = globalThis
        .__godottsxOnSdkSignalCallbackRemoved;
    if (typeof onRemoved === "function") {
        onRemoved(callbackId);
    }
}
function getTypedSignalCallback(callbackId) {
    return typedSignalCallbacks.get(callbackId)?.callback;
}
function unregisterTypedSignalCallback(callbackId) {
    const deleted = typedSignalCallbacks.delete(callbackId);
    if (deleted) {
        notifyTypedSignalCallbackRemoved(callbackId);
    }
    return deleted;
}
function dispatchTypedSignalCallback(payload) {
    const callbackId = typeof payload.callbackId === "string" ? payload.callbackId : "";
    const registered = typedSignalCallbacks.get(callbackId);
    if (!registered) {
        return false;
    }
    const args = Array.isArray(payload.args) ? payload.args : [];
    const fn = registered.callback;
    fn(...args);
    return true;
}
function dispatchTypedSignalCallbackDirect0(callbackId) {
    const registered = typedSignalCallbacks.get(callbackId);
    if (!registered) {
        return false;
    }
    const fn = registered.callback;
    fn();
    return true;
}
function dispatchTypedSignalCallbackDirect1(callbackId, arg0) {
    const registered = typedSignalCallbacks.get(callbackId);
    if (!registered) {
        return false;
    }
    const fn = registered.callback;
    fn(arg0);
    return true;
}
function dispatchTypedSignalCallbackDirect(callbackId, args) {
    const registered = typedSignalCallbacks.get(callbackId);
    if (!registered) {
        return false;
    }
    const fn = registered.callback;
    if (args.length === 0) {
        fn();
    }
    else if (args.length === 1) {
        fn(args[0]);
    }
    else {
        fn(...args);
    }
    return true;
}
function toTypedSignalCallbackId(callback, target, signalId, argumentNormalizers) {
    if (typeof callback === "string") {
        return callback;
    }
    if (typeof callback !== "function") {
        throw new Error("JSB_TYPE_MISMATCH: typed signal callback requires a callbackId string or function.");
    }
    let record = stableTypedSignalCallbackRecords.get(callback);
    if (!record) {
        record = { entriesByTarget: new WeakMap() };
        stableTypedSignalCallbackRecords.set(callback, record);
    }
    let entriesByIdentity = record.entriesByTarget.get(target);
    if (!entriesByIdentity) {
        entriesByIdentity = new Map();
        record.entriesByTarget.set(target, entriesByIdentity);
    }
    const callbackIdentityId = typedSignalCallbackIdentity(signalId);
    const existing = entriesByIdentity.get(callbackIdentityId);
    if (existing) {
        if (!typedSignalCallbacks.has(existing.callbackId)) {
            typedSignalCallbacks.set(existing.callbackId, {
                callback: wrapTypedSignalCallback(callback, argumentNormalizers),
            });
        }
        return existing.callbackId;
    }
    const callbackId = `jsb_signal_cb_${nextTypedSignalCallbackId++}`;
    const entry = { callbackId, callbackIdentityId, signalId };
    entriesByIdentity.set(callbackIdentityId, entry);
    let targetRegistration = stableTypedSignalCallbackEntriesByTarget.get(target);
    if (!targetRegistration) {
        targetRegistration = {
            entries: new Set(),
        };
        stableTypedSignalCallbackEntriesByTarget.set(target, targetRegistration);
    }
    targetRegistration.entries.add(entry);
    typedSignalCallbacks.set(callbackId, {
        callback: wrapTypedSignalCallback(callback, argumentNormalizers),
    });
    return callbackId;
}
function typedSignalCallbackIdentity(signalId) {
    const identity = godot_typed_ids_js_1.GODOT_TYPED_SIGNAL_CALLBACK_IDENTITY_IDS[signalId];
    return Number.isSafeInteger(identity) && identity > 0 ? identity : signalId;
}
function deactivateStableTypedSignalCallback(callback, target, signalId) {
    const entry = stableTypedSignalCallbackRecords
        .get(callback)
        ?.entriesByTarget
        .get(target)
        ?.get(typedSignalCallbackIdentity(signalId));
    if (entry) {
        typedSignalCallbacks.delete(entry.callbackId);
        notifyTypedSignalCallbackRemoved(entry.callbackId);
    }
}
function isStableTypedSignalCallbackActive(callback, target, signalId) {
    const entry = stableTypedSignalCallbackRecords
        .get(callback)
        ?.entriesByTarget
        .get(target)
        ?.get(typedSignalCallbackIdentity(signalId));
    return entry !== undefined && typedSignalCallbacks.has(entry.callbackId);
}
function releaseTypedSignalCallbacksForTarget(target) {
    const registration = stableTypedSignalCallbackEntriesByTarget.get(target);
    if (!registration)
        return;
    for (const entry of registration.entries) {
        typedSignalCallbacks.delete(entry.callbackId);
        notifyTypedSignalCallbackRemoved(entry.callbackId);
    }
    registration.entries.clear();
    stableTypedSignalCallbackEntriesByTarget.delete(target);
}
class TypedSignalLifecycleStateUnknownError extends Error {
    constructor(operation, primaryError, stateQueryError) {
        super(`JSB_SIGNAL_LIFECYCLE_STATE_UNKNOWN: ${operation} failed and native commit state could not be queried.`);
        this.operation = operation;
        this.primaryError = primaryError;
        this.stateQueryError = stateQueryError;
        this.code = "JSB_SIGNAL_LIFECYCLE_STATE_UNKNOWN";
        this.name = "TypedSignalLifecycleStateUnknownError";
    }
}
const OBJECT_DISPOSED_ERROR_NODE_BUDGET = 256;
const OBJECT_DISPOSED_ERROR_DEPTH_BUDGET = 64;
const OBJECT_DISPOSED_ERROR_COLLECTION_SLOT_BUDGET = 256;
function readOwnDataProperty(target, property) {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(target, property);
        if (descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
            return { found: true, value: descriptor.value };
        }
    }
    catch {
    }
    return { found: false };
}
function isObjectDisposedError(error) {
    const pending = [];
    const visited = new Set();
    let nextPendingIndex = 0;
    let inspectedCollectionSlots = 0;
    const enqueue = (value, depth) => {
        if (depth > OBJECT_DISPOSED_ERROR_DEPTH_BUDGET ||
            pending.length >= OBJECT_DISPOSED_ERROR_NODE_BUDGET) {
            return;
        }
        if (value && typeof value === "object") {
            if (visited.has(value))
                return;
            visited.add(value);
        }
        else if (typeof value !== "string") {
            return;
        }
        pending.push({ value, depth });
    };
    enqueue(error, 0);
    while (nextPendingIndex < pending.length) {
        const current = pending[nextPendingIndex];
        nextPendingIndex += 1;
        if (typeof current.value === "string") {
            if (current.value.includes("JSB_OBJECT_DISPOSED"))
                return true;
            continue;
        }
        if (!current.value || typeof current.value !== "object")
            continue;
        for (const property of ["code", "errorCode", "message"]) {
            const field = readOwnDataProperty(current.value, property);
            if (field.found &&
                typeof field.value === "string" &&
                field.value.includes("JSB_OBJECT_DISPOSED")) {
                return true;
            }
        }
        if (current.depth >= OBJECT_DISPOSED_ERROR_DEPTH_BUDGET)
            continue;
        const childDepth = current.depth + 1;
        for (const property of ["primaryError", "stateQueryError"]) {
            const child = readOwnDataProperty(current.value, property);
            if (child.found)
                enqueue(child.value, childDepth);
        }
        for (const property of ["rollbackErrors", "errors"]) {
            const collection = readOwnDataProperty(current.value, property);
            if (!collection.found)
                continue;
            let isArray = false;
            try {
                isArray = Array.isArray(collection.value);
            }
            catch {
                continue;
            }
            if (!isArray || !collection.value || typeof collection.value !== "object")
                continue;
            const lengthField = readOwnDataProperty(collection.value, "length");
            const length = typeof lengthField.value === "number" &&
                Number.isSafeInteger(lengthField.value) && lengthField.value >= 0
                ? Math.min(lengthField.value, OBJECT_DISPOSED_ERROR_NODE_BUDGET)
                : 0;
            for (let index = 0; index < length &&
                inspectedCollectionSlots < OBJECT_DISPOSED_ERROR_COLLECTION_SLOT_BUDGET &&
                pending.length < OBJECT_DISPOSED_ERROR_NODE_BUDGET; index += 1) {
                inspectedCollectionSlots += 1;
                const item = readOwnDataProperty(collection.value, index);
                if (item.found)
                    enqueue(item.value, childDepth);
            }
        }
    }
    return false;
}
const NATIVE_VARIANT_PROTOTYPE_MARKER = "__godottsxNativeVariantPrototypeV2";
function isNativeVariantWrapper(value) {
    if (value === null || typeof value !== "object")
        return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null)
        return false;
    const marker = Object.getOwnPropertyDescriptor(prototype, NATIVE_VARIANT_PROTOTYPE_MARKER);
    return marker?.value === true &&
        marker.writable === false &&
        marker.configurable === false &&
        marker.enumerable === false;
}
function normalizeTypedArgument(value) {
    if (value instanceof TypedGodotObject) {
        return value.toNativeTypedObject();
    }
    if (isNativeVariantWrapper(value)) {
        return value;
    }
    if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color) {
        return value;
    }
    if (typeof value === "function") {
        return value;
    }
    if (hasGodotVariantEncoder(value)) {
        return value.toGodotVariant();
    }
    return value;
}
class TypedGodotObject {
    constructor(bridge, classId, nativeObject) {
        if (!isNativeTypedGodotObject(nativeObject)) {
            throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires native backing.");
        }
        this.bridge = bridge;
        this.typedClassId = classId;
        this.nativeObject = nativeObject;
    }
    callTypedMethod(methodId, args = []) {
        const typedArgs = args.map(normalizeTypedArgument);
        return this.nativeObject.__godottsxCallById(methodId, ...typedArgs);
    }
    getDirectNativeObject() {
        return this.nativeObject === this
            ? undefined
            : this.nativeObject;
    }
    callDirectTypedMethod(methodName, methodId, args = []) {
        const typedArgs = args.map(normalizeTypedArgument);
        if (this.nativeObject !== this) {
            const direct = this.nativeObject[methodName];
            if (typeof direct === "function") {
                return direct.apply(this.nativeObject, typedArgs);
            }
        }
        return this.nativeObject.__godottsxCallById(methodId, ...typedArgs);
    }
    getTypedProperty(propertyId) {
        if (this.nativeObject.getProperty) {
            return this.nativeObject.getProperty(propertyId);
        }
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property getter is not installed.");
    }
    getDirectTypedProperty(propertyName, propertyId) {
        if (this.nativeObject &&
            this.nativeObject !== this &&
            propertyName in this.nativeObject) {
            return this.nativeObject[propertyName];
        }
        return this.getTypedProperty(propertyId);
    }
    setTypedProperty(propertyId, value) {
        const typedValue = normalizeTypedArgument(value);
        if (this.nativeObject.setProperty) {
            return this.nativeObject.setProperty(propertyId, typedValue);
        }
        throw new Error("JSB_METHOD_NOT_BOUND: native typed property setter is not installed.");
    }
    setDirectTypedProperty(propertyName, propertyId, value) {
        const typedValue = normalizeTypedArgument(value);
        if (this.nativeObject &&
            this.nativeObject !== this &&
            propertyName in this.nativeObject) {
            this.nativeObject[propertyName] = typedValue;
            return undefined;
        }
        return this.setTypedProperty(propertyId, typedValue);
    }
    connectTypedSignalById(signalId, callback, argumentNormalizers) {
        if (!this.nativeObject.connectSignal) {
            throw new Error("JSB_METHOD_NOT_BOUND: native typed signal connector is not installed.");
        }
        const callbackWasActive = typeof callback === "function" &&
            isStableTypedSignalCallbackActive(callback, this.nativeObject, signalId);
        const callbackId = toTypedSignalCallbackId(callback, this.nativeObject, signalId, argumentNormalizers);
        try {
            return this.nativeObject.connectSignal(signalId, callbackId);
        }
        catch (error) {
            if (typeof callback === "function" && !callbackWasActive) {
                try {
                    if (!this.nativeObject.isSignalConnected) {
                        throw new Error("JSB_METHOD_NOT_BOUND: native typed signal connected query is not installed.");
                    }
                    const connected = this.nativeObject.isSignalConnected(signalId, callbackId);
                    if (connected === false) {
                        deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
                    }
                }
                catch (stateQueryError) {
                    throw new TypedSignalLifecycleStateUnknownError("connect", error, stateQueryError);
                }
            }
            throw error;
        }
    }
    wrapTypedObject(ctor, value) {
        if (this.bridge) {
            (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.bridge);
        }
        return wrapTypedGodotObject(ctor, value);
    }
    isTypedSignalConnectedById(signalId, callback, argumentNormalizers) {
        if (!this.nativeObject.isSignalConnected) {
            throw new Error("JSB_METHOD_NOT_BOUND: native typed signal connected query is not installed.");
        }
        const callbackWasActive = typeof callback === "function" &&
            isStableTypedSignalCallbackActive(callback, this.nativeObject, signalId);
        const callbackId = toTypedSignalCallbackId(callback, this.nativeObject, signalId, argumentNormalizers);
        try {
            const connected = this.nativeObject.isSignalConnected(signalId, callbackId);
            if (!connected && typeof callback === "function") {
                deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
            }
            return connected;
        }
        catch (error) {
            if (typeof callback === "function" && !callbackWasActive) {
                deactivateStableTypedSignalCallback(callback, this.nativeObject, signalId);
            }
            throw error;
        }
    }
    normalizeTypedSignalPayload(value) {
        return normalizeTypedSignalPayloadValue(value, (ctor, payload) => this.wrapTypedObject(ctor, payload), new WeakMap());
    }
    toNativeTypedObject() {
        return this.nativeObject;
    }
    free() {
        const target = this.nativeObject;
        const isDirectSelf = target === this;
        const nativeFree = isDirectSelf
            ? this.nativeObject.__godottsxNativeFree
            : this.nativeObject.free;
        if (nativeFree) {
            let disposalCommitted = false;
            try {
                nativeFree.call(target);
                disposalCommitted = true;
            }
            catch (error) {
                disposalCommitted = isObjectDisposedError(error);
                throw error;
            }
            finally {
                if (disposalCommitted) {
                    releaseTypedSignalCallbacksForTarget(target);
                }
            }
            return;
        }
        throw new Error("JSB_METHOD_NOT_BOUND: native typed object free is not installed.");
    }
    toVariant() {
        return this.nativeObject;
    }
}
exports.TypedGodotObject = TypedGodotObject;
TypedGodotObject.typedClassId = 0;
const fastNativeSingletonBridges = new WeakSet();
let lastFastSingletonBridge;
let fastNativeSingletonNamespace;
let fastNativeSingletonStockMethod;
let cachedFastSingletonFn;
let cachedFastSingletonDecline;
let cachedFastSingletonHost;
let localActiveBridge;
(0, godot_runtime_context_js_1.registerGodotRuntimeBridgeSync)((bridge) => {
    localActiveBridge = bridge;
});
function isFastSingletonBridge(bridge) {
    if (bridge === lastFastSingletonBridge)
        return true;
    if (fastNativeSingletonBridges.has(bridge)) {
        lastFastSingletonBridge = bridge;
        return true;
    }
    return false;
}
const globalSingletonScope = globalThis;
function resolveFastSingletonCall(bridge) {
    if (!isFastSingletonBridge(bridge))
        return undefined;
    const ns = typeof __godottsxTypedGodot === "object" ? __godottsxTypedGodot : undefined;
    if (ns === undefined ||
        ns !== fastNativeSingletonNamespace ||
        fastNativeSingletonNamespace.callSingletonTypedMethod !== fastNativeSingletonStockMethod) {
        return undefined;
    }
    const fn = typeof __godottsxFastSingletonCall === "function" ? __godottsxFastSingletonCall : undefined;
    if (fn === cachedFastSingletonFn && fn !== undefined) {
        return fn;
    }
    if (fn !== undefined) {
        cachedFastSingletonFn = fn;
        cachedFastSingletonDecline =
            typeof __godottsxFastSingletonDecline === "symbol"
                ? __godottsxFastSingletonDecline
                : undefined;
        cachedFastSingletonHost =
            typeof __godottsxFastSingletonHost === "object" && __godottsxFastSingletonHost !== null
                ? __godottsxFastSingletonHost
                : undefined;
        return fn;
    }
    return undefined;
}
function isFastSingletonDirectReady(b, fn) {
    return (b !== undefined &&
        b === lastFastSingletonBridge &&
        fn !== undefined &&
        typeof __godottsxTypedGodot === "object" &&
        __godottsxTypedGodot === fastNativeSingletonNamespace &&
        fastNativeSingletonNamespace.callSingletonTypedMethod === fastNativeSingletonStockMethod &&
        typeof __godottsxFastSingletonCall === "function" &&
        __godottsxFastSingletonCall === fn);
}
function callSpeedSingleton0(classId, methodId) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = fn(classId, methodId);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, []);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = resolved(classId, methodId);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, []);
}
function tryFastSingletonBoolInt1(classId, methodId, a0) {
    const bridge = localActiveBridge ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    if (bridge === lastFastSingletonBridge &&
        cachedFastSingletonHost !== undefined &&
        typeof __godottsxTypedGodot === "object" &&
        __godottsxTypedGodot === fastNativeSingletonNamespace &&
        fastNativeSingletonNamespace.callSingletonTypedMethod === fastNativeSingletonStockMethod) {
        return cachedFastSingletonHost.boolInt1(classId, methodId, a0);
    }
    if (resolveFastSingletonCall(bridge) !== undefined && cachedFastSingletonHost !== undefined) {
        return cachedFastSingletonHost.boolInt1(classId, methodId, a0);
    }
    return -1;
}
function callSpeedSingleton1(classId, methodId, a0) {
    if (typeof a0 === "number" && (a0 | 0) === a0) {
        const r = tryFastSingletonBoolInt1(classId, methodId, a0);
        if (r >= 0)
            return r === 1;
    }
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = fn(classId, methodId, a0);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, [a0]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = resolved(classId, methodId, a0);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
}
function callSpeedSingleton2(classId, methodId, a0, a1) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = fn(classId, methodId, a0, a1);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = resolved(classId, methodId, a0, a1);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
}
function callSpeedSingleton3(classId, methodId, a0, a1, a2) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = fn(classId, methodId, a0, a1, a2);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = resolved(classId, methodId, a0, a1, a2);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
}
function callSpeedSingleton4(classId, methodId, a0, a1, a2, a3) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = fn(classId, methodId, a0, a1, a2, a3);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = resolved(classId, methodId, a0, a1, a2, a3);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
}
function callSpeedSingletonOpt1(classId, methodId, argCount, a0) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        const res = argCount <= 0 ? fn(classId, methodId) : fn(classId, methodId, a0);
        if (res !== cachedFastSingletonDecline)
            return res;
        return b.callSingletonTypedMethod(classId, methodId, argCount <= 0 ? [] : [a0]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        const res = argCount <= 0 ? resolved(classId, methodId) : resolved(classId, methodId, a0);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    return bridge.callSingletonTypedMethod(classId, methodId, argCount <= 0 ? [] : [a0]);
}
function callSpeedSingletonOpt2(classId, methodId, argCount, a0, a1) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        let res;
        if (argCount <= 0)
            res = fn(classId, methodId);
        else if (argCount === 1)
            res = fn(classId, methodId, a0);
        else
            res = fn(classId, methodId, a0, a1);
        if (res !== cachedFastSingletonDecline)
            return res;
        if (argCount <= 0)
            return b.callSingletonTypedMethod(classId, methodId, []);
        if (argCount === 1)
            return b.callSingletonTypedMethod(classId, methodId, [a0]);
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        let res;
        if (argCount <= 0)
            res = resolved(classId, methodId);
        else if (argCount === 1)
            res = resolved(classId, methodId, a0);
        else
            res = resolved(classId, methodId, a0, a1);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    if (argCount <= 0)
        return bridge.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
}
function callSpeedSingletonOpt3(classId, methodId, argCount, a0, a1, a2) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        let res;
        if (argCount <= 0)
            res = fn(classId, methodId);
        else if (argCount === 1)
            res = fn(classId, methodId, a0);
        else if (argCount === 2)
            res = fn(classId, methodId, a0, a1);
        else
            res = fn(classId, methodId, a0, a1, a2);
        if (res !== cachedFastSingletonDecline)
            return res;
        if (argCount <= 0)
            return b.callSingletonTypedMethod(classId, methodId, []);
        if (argCount === 1)
            return b.callSingletonTypedMethod(classId, methodId, [a0]);
        if (argCount === 2)
            return b.callSingletonTypedMethod(classId, methodId, [a0, a1]);
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        let res;
        if (argCount <= 0)
            res = resolved(classId, methodId);
        else if (argCount === 1)
            res = resolved(classId, methodId, a0);
        else if (argCount === 2)
            res = resolved(classId, methodId, a0, a1);
        else
            res = resolved(classId, methodId, a0, a1, a2);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    if (argCount <= 0)
        return bridge.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
    if (argCount === 2)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
}
function callSpeedSingletonOpt4(classId, methodId, argCount, a0, a1, a2, a3) {
    const b = localActiveBridge;
    const fn = cachedFastSingletonFn;
    if (isFastSingletonDirectReady(b, fn)) {
        let res;
        if (argCount <= 0)
            res = fn(classId, methodId);
        else if (argCount === 1)
            res = fn(classId, methodId, a0);
        else if (argCount === 2)
            res = fn(classId, methodId, a0, a1);
        else if (argCount === 3)
            res = fn(classId, methodId, a0, a1, a2);
        else
            res = fn(classId, methodId, a0, a1, a2, a3);
        if (res !== cachedFastSingletonDecline)
            return res;
        if (argCount <= 0)
            return b.callSingletonTypedMethod(classId, methodId, []);
        if (argCount === 1)
            return b.callSingletonTypedMethod(classId, methodId, [a0]);
        if (argCount === 2)
            return b.callSingletonTypedMethod(classId, methodId, [a0, a1]);
        if (argCount === 3)
            return b.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
        return b.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
    }
    const bridge = b ?? (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const resolved = resolveFastSingletonCall(bridge);
    if (resolved !== undefined) {
        let res;
        if (argCount <= 0)
            res = resolved(classId, methodId);
        else if (argCount === 1)
            res = resolved(classId, methodId, a0);
        else if (argCount === 2)
            res = resolved(classId, methodId, a0, a1);
        else if (argCount === 3)
            res = resolved(classId, methodId, a0, a1, a2);
        else
            res = resolved(classId, methodId, a0, a1, a2, a3);
        if (res !== cachedFastSingletonDecline)
            return res;
    }
    if (argCount <= 0)
        return bridge.callSingletonTypedMethod(classId, methodId, []);
    if (argCount === 1)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0]);
    if (argCount === 2)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1]);
    if (argCount === 3)
        return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2]);
    return bridge.callSingletonTypedMethod(classId, methodId, [a0, a1, a2, a3]);
}
function callSpeedSingleton(classId, methodId, a0, a1, a2, a3) {
    const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const argc = arguments.length;
    if (argc <= 6) {
        const fn = resolveFastSingletonCall(bridge);
        if (fn !== undefined) {
            let res;
            if (argc === 2)
                res = fn(classId, methodId);
            else if (argc === 3)
                res = fn(classId, methodId, a0);
            else if (argc === 4)
                res = fn(classId, methodId, a0, a1);
            else if (argc === 5)
                res = fn(classId, methodId, a0, a1, a2);
            else
                res = fn(classId, methodId, a0, a1, a2, a3);
            if (res !== cachedFastSingletonDecline) {
                return res;
            }
        }
    }
    const fallbackArgs = [];
    for (let i = 2; i < argc; i += 1) {
        fallbackArgs.push(arguments[i]);
    }
    return bridge.callSingletonTypedMethod(classId, methodId, fallbackArgs);
}
function callSpeedSingletonVarargs(classId, methodId, argList) {
    const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
    const len = argList.length;
    if (len <= 4) {
        const fn = resolveFastSingletonCall(bridge);
        if (fn !== undefined) {
            let res;
            if (len === 0)
                res = fn(classId, methodId);
            else if (len === 1)
                res = fn(classId, methodId, argList[0]);
            else if (len === 2)
                res = fn(classId, methodId, argList[0], argList[1]);
            else if (len === 3)
                res = fn(classId, methodId, argList[0], argList[1], argList[2]);
            else
                res = fn(classId, methodId, argList[0], argList[1], argList[2], argList[3]);
            if (res !== cachedFastSingletonDecline) {
                return res;
            }
        }
    }
    const fallbackArgs = new Array(len);
    for (let i = 0; i < len; i += 1) {
        fallbackArgs[i] = argList[i];
    }
    return bridge.callSingletonTypedMethod(classId, methodId, fallbackArgs);
}
function createGlobalTypedBindingBridge(globalScope = globalThis) {
    const namespace = globalScope.__godottsxTypedGodot;
    if (!namespace) {
        throw new Error("JSB_METHOD_NOT_BOUND: global __godottsxTypedGodot typed bridge is not installed.");
    }
    const stockSingletonMethod = namespace.callSingletonTypedMethod;
    const nativeConstructorCache = new Map();
    const bridge = {
        directNativeObjectInstances: namespace.directNativeObjectInstances === true,
        constructObject(classId, className) {
            let directConstructor = nativeConstructorCache.get(classId);
            if (!nativeConstructorCache.has(classId)) {
                const candidate = namespace[className];
                directConstructor = typeof candidate === "function"
                    ? candidate
                    : null;
                nativeConstructorCache.set(classId, directConstructor);
            }
            if (directConstructor !== null && directConstructor !== undefined) {
                return new directConstructor();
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
        callSingletonTypedMethod(classId, methodId, args) {
            if (typeof namespace.callSingletonTypedMethod !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native typed singleton method bridge is not installed.");
            }
            if (globalScope === globalThis &&
                namespace.callSingletonTypedMethod === stockSingletonMethod &&
                args.length <= 4 &&
                typeof __godottsxFastSingletonCall === "function") {
                const fn = __godottsxFastSingletonCall;
                const len = args.length;
                let res;
                if (len === 0)
                    res = fn(classId, methodId);
                else if (len === 1)
                    res = fn(classId, methodId, args[0]);
                else if (len === 2)
                    res = fn(classId, methodId, args[0], args[1]);
                else if (len === 3)
                    res = fn(classId, methodId, args[0], args[1], args[2]);
                else
                    res = fn(classId, methodId, args[0], args[1], args[2], args[3]);
                const declineSym = typeof __godottsxFastSingletonDecline === "symbol"
                    ? __godottsxFastSingletonDecline
                    : undefined;
                if (res !== declineSym) {
                    return res;
                }
            }
            return namespace.callSingletonTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
        },
        callStaticTypedMethod(classId, methodId, args) {
            if (typeof namespace.callStaticTypedMethod !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native typed static method bridge is not installed.");
            }
            return namespace.callStaticTypedMethod(classId, methodId, args.map(normalizeTypedArgument));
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
        callStaticBuiltinMethod(builtinClassId, methodId, args) {
            if (typeof namespace.callStaticBuiltinMethod !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native typed static builtin method bridge is not installed.");
            }
            return namespace.callStaticBuiltinMethod(builtinClassId, methodId, args.map(normalizeTypedArgument));
        },
        createCallableFromFunction(fn) {
            if (typeof namespace.createCallableFromFunction !== "function") {
                throw new Error("JSB_METHOD_NOT_BOUND: native callable function factory is not installed.");
            }
            return namespace.createCallableFromFunction(fn);
        },
    };
    if (globalScope === globalThis && typeof stockSingletonMethod === "function") {
        fastNativeSingletonBridges.add(bridge);
        lastFastSingletonBridge = bridge;
        if (bridge.directNativeObjectInstances) {
            lastDirectNativeBridge = bridge;
        }
        fastNativeSingletonNamespace = namespace;
        fastNativeSingletonStockMethod = stockSingletonMethod;
        if (typeof __godottsxFastSingletonCall === "function") {
            cachedFastSingletonFn = __godottsxFastSingletonCall;
            cachedFastSingletonDecline =
                typeof __godottsxFastSingletonDecline === "symbol"
                    ? __godottsxFastSingletonDecline
                    : undefined;
            cachedFastSingletonHost =
                typeof __godottsxFastSingletonHost === "object" && __godottsxFastSingletonHost !== null
                    ? __godottsxFastSingletonHost
                    : undefined;
        }
        if (bridge.directNativeObjectInstances) {
            warmTypedApiFastPathsOnce(bridge);
        }
    }
    return bridge;
}
class MemoryTypedBindingBridge {
    constructor() {
        _MemoryTypedBindingBridge_instances.add(this);
        this.directNativeObjectInstances = false;
        this.nextObjectIdentity = 1;
        this.objectIdentities = new WeakMap();
        this.calls = [];
        this.propertyGets = [];
        this.propertySets = [];
        this.signalConnections = [];
        this.activeSignalConnections = new Set();
        this.singletonCalls = [];
        this.staticCalls = [];
        this.utilityCalls = [];
        this.builtinCalls = [];
        this.staticBuiltinCalls = [];
        this.constructedObjects = [];
        this.freedObjectCount = 0;
    }
    constructObject(classId, className) {
        const objectIdentity = this.nextObjectIdentity++;
        this.constructedObjects.push({ classId, className });
        let freed = false;
        const object = {
            call: (method, ...args) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_callTypedMethod).call(this, classId, godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Object.call"], [method, ...args]),
            __godottsxCallById: (methodId, ...args) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_callTypedMethod).call(this, classId, methodId, args),
            getProperty: (propertyId) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_getTypedProperty).call(this, classId, propertyId),
            setProperty: (propertyId, value) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_setTypedProperty).call(this, classId, propertyId, value),
            connectSignal: (signalId, callbackId) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_connectTypedSignal).call(this, classId, objectIdentity, signalId, callbackId),
            isSignalConnected: (signalId, callbackId) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_isTypedSignalConnected).call(this, objectIdentity, signalId, callbackId),
            disconnectSignal: (signalId, callbackId) => __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_disconnectTypedSignal).call(this, objectIdentity, signalId, callbackId),
            free: () => {
                if (freed)
                    return;
                freed = true;
                __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_releaseObjectSignalConnections).call(this, objectIdentity);
                releaseTypedSignalCallbacksForTarget(object);
                this.freedObjectCount += 1;
            },
        };
        this.objectIdentities.set(object, objectIdentity);
        return object;
    }
    disconnectObjectSignal(object, signalId, callbackId) {
        const objectIdentity = this.objectIdentities.get(object);
        if (objectIdentity === undefined) {
            return false;
        }
        return __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_disconnectTypedSignal).call(this, objectIdentity, signalId, callbackId);
    }
    callSingletonTypedMethod(classId, methodId, args) {
        this.singletonCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
        return undefined;
    }
    callStaticTypedMethod(classId, methodId, args) {
        this.staticCalls.push({ classId, methodId, args: args.map(normalizeTypedArgument) });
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
            base: normalizeTypedArgument(base),
            args: args.map(normalizeTypedArgument),
        });
        return undefined;
    }
    callStaticBuiltinMethod(builtinClassId, methodId, args) {
        this.staticBuiltinCalls.push({
            builtinClassId,
            methodId,
            args: args.map(normalizeTypedArgument),
        });
        return undefined;
    }
}
exports.MemoryTypedBindingBridge = MemoryTypedBindingBridge;
_MemoryTypedBindingBridge_instances = new WeakSet(), _MemoryTypedBindingBridge_callTypedMethod = function _MemoryTypedBindingBridge_callTypedMethod(classId, methodId, args) {
    this.calls.push({ classId, methodId, args });
    return undefined;
}, _MemoryTypedBindingBridge_getTypedProperty = function _MemoryTypedBindingBridge_getTypedProperty(classId, propertyId) {
    this.propertyGets.push({ classId, propertyId });
    return undefined;
}, _MemoryTypedBindingBridge_setTypedProperty = function _MemoryTypedBindingBridge_setTypedProperty(classId, propertyId, value) {
    this.propertySets.push({ classId, propertyId, value });
    return undefined;
}, _MemoryTypedBindingBridge_connectTypedSignal = function _MemoryTypedBindingBridge_connectTypedSignal(classId, objectIdentity, signalId, callbackId) {
    const key = __classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_signalConnectionKey).call(this, objectIdentity, signalId, callbackId);
    if (this.activeSignalConnections.has(key)) {
        return undefined;
    }
    this.activeSignalConnections.add(key);
    this.signalConnections.push({ classId, signalId, callbackId });
    return undefined;
}, _MemoryTypedBindingBridge_isTypedSignalConnected = function _MemoryTypedBindingBridge_isTypedSignalConnected(objectIdentity, signalId, callbackId) {
    return this.activeSignalConnections.has(__classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_signalConnectionKey).call(this, objectIdentity, signalId, callbackId));
}, _MemoryTypedBindingBridge_disconnectTypedSignal = function _MemoryTypedBindingBridge_disconnectTypedSignal(objectIdentity, signalId, callbackId) {
    return this.activeSignalConnections.delete(__classPrivateFieldGet(this, _MemoryTypedBindingBridge_instances, "m", _MemoryTypedBindingBridge_signalConnectionKey).call(this, objectIdentity, signalId, callbackId));
}, _MemoryTypedBindingBridge_signalConnectionKey = function _MemoryTypedBindingBridge_signalConnectionKey(objectIdentity, signalId, callbackId) {
    return `${objectIdentity}:${typedSignalCallbackIdentity(signalId)}:${callbackId}`;
}, _MemoryTypedBindingBridge_releaseObjectSignalConnections = function _MemoryTypedBindingBridge_releaseObjectSignalConnections(objectIdentity) {
    const prefix = `${objectIdentity}:`;
    for (const key of this.activeSignalConnections) {
        if (key.startsWith(prefix))
            this.activeSignalConnections.delete(key);
    }
};
function createMemoryTypedBindingBridge() {
    return new MemoryTypedBindingBridge();
}
let lastDirectNativeBridge = null;
class GodotTypedApi {
    constructor(bridge = createGlobalTypedBindingBridge()) {
        this.bridge = bridge;
        this.isDirectNative =
            bridge === lastDirectNativeBridge ? true : bridge.directNativeObjectInstances === true;
        if (localActiveBridge !== bridge) {
            (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(bridge);
        }
    }
    unwrapObject(value) {
        if (value !== null && typeof value === "object") {
            const proto = getObjectProto(value);
            if (proto !== null && isKnownDirectNativeProto(proto)) {
                return value;
            }
        }
        const nativeObject = value instanceof TypedGodotObject
            ? value.toNativeTypedObject()
            : value;
        if (!isNativeTypedGodotObject(nativeObject)) {
            throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires native backing.");
        }
        return nativeObject;
    }
    wrapObjectSlow(ctor, value) {
        const canReturnDirect = this.isDirectNative &&
            (objectHasOwn(ctor, "typedClassId") || value instanceof ctor);
        if (canReturnDirect && value !== null && typeof value === "object") {
            const proto = getObjectProto(value);
            if (proto !== null) {
                const ok = typeof value.call === "function" &&
                    typeof value.getInstanceId === "function";
                if (ok) {
                    if (proto !== Object.prototype &&
                        !objectHasOwn(value, "call") &&
                        !objectHasOwn(value, "getInstanceId")) {
                        rememberDirectNativeProto(proto);
                    }
                    return value;
                }
                return constructTypedGodotObject(ctor, this.unwrapObject(value));
            }
            if (isDirectNativeTypedGodotObject(value)) {
                return value;
            }
        }
        return constructTypedGodotObject(ctor, this.unwrapObject(value));
    }
    wrapObject(ctor, value) {
        if (localActiveBridge !== this.bridge) {
            (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.bridge);
        }
        let proto;
        if (!this.isDirectNative ||
            !objectHasOwn(ctor, "typedClassId") ||
            value === null ||
            typeof value !== "object" ||
            (proto = getObjectProto(value)) === null ||
            (proto !== hotDirectProto0 &&
                proto !== hotDirectProto1 &&
                proto !== hotDirectProto2 &&
                proto !== hotDirectProto3 &&
                proto !== hotDirectProto4 &&
                proto !== hotDirectProto5 &&
                proto !== hotDirectProto6 &&
                proto !== hotDirectProto7 &&
                !verifiedDirectNativePrototypes.has(proto))) {
            return this.wrapObjectSlow(ctor, value);
        }
        return value;
    }
}
exports.GodotTypedApi = GodotTypedApi;
let typedApiFastPathsWarmed = false;
function warmTypedApiFastPathsOnce(bridge) {
    if (typedApiFastPathsWarmed || !bridge.directNativeObjectInstances) {
        return;
    }
    typedApiFastPathsWarmed = true;
    const prevBridge = localActiveBridge;
    try {
        new GodotTypedApi(bridge);
        const canWarmSingleton = isFastSingletonDirectReady(localActiveBridge, cachedFastSingletonFn) &&
            cachedFastSingletonFn(0, 0x7ffffffe) === 0;
        for (let i = 0; i < 450; i += 1) {
            new GodotTypedApi(bridge);
            isGlobalDirectNativeObjectModeEnabled();
            isFastSingletonDirectReady(bridge, cachedFastSingletonFn);
            const v = new Vector3(1.5, 2.5, 3.5);
            v.toGodotVariant();
            if (canWarmSingleton) {
                callSpeedSingleton0(0, 0x7ffffffe);
                callSpeedSingleton2(0, 0x7ffffffe, "a", "b");
                callSpeedSingletonOpt1(0, 0x7ffffffe, i & 1, "a");
                callSpeedSingletonOpt2(0, 0x7ffffffe, i % 3, "a", "b");
                callSpeedSingletonOpt3(0, 0x7ffffffe, i & 3, "a", "b", 1);
            }
        }
    }
    finally {
        if (prevBridge !== undefined && localActiveBridge !== prevBridge) {
            (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(prevBridge);
        }
    }
}
