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
function normalizeTypedSignalPayloadValue(value, wrapObject, normalizedContainers) {
    if (value instanceof Vector2 || value instanceof Vector3 || value instanceof Color || value instanceof TypedGodotObject) {
        return value;
    }
    const vector2 = normalizeTypedSignalVector2(value);
    if (vector2 !== value) {
        return vector2;
    }
    const vector3 = normalizeTypedSignalVector3(value);
    if (vector3 !== value) {
        return vector3;
    }
    const color = normalizeTypedSignalColor(value);
    if (color !== value) {
        return color;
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
        const runtimeCtor = ctor;
        if (value instanceof runtimeCtor) {
            return value;
        }
        if (typeof value === "number") {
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
    normalizeTypedSignalPayload(value) {
        return normalizeTypedSignalPayloadValue(value, (ctor, payload) => this.wrapTypedObject(ctor, payload), new WeakMap());
    }
    toNativeTypedObject() {
        return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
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
