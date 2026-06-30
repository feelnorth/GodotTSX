"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GodotTypedApi = exports.MemoryTypedBindingBridge = exports.TypedGodotObject = exports.Vector3 = void 0;
exports.createGodotBridgeTypedBindingBridge = createGodotBridgeTypedBindingBridge;
exports.createGlobalTypedBindingBridge = createGlobalTypedBindingBridge;
exports.createMemoryTypedBindingBridge = createMemoryTypedBindingBridge;
const godot_runtime_context_js_1 = require("./godot-runtime-context.js");
class Vector3 {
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
exports.Vector3 = Vector3;
function isNativeTypedGodotObject(value) {
    return value !== null && typeof value === "object" && typeof value.call === "function";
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
function normalizeTypedArgument(value) {
    if (value instanceof TypedGodotObject) {
        return value.toNativeTypedObject();
    }
    return value;
}
function normalizeBridgeArgument(value) {
    if (value instanceof TypedGodotObject) {
        return value.toVariant();
    }
    if (value instanceof Vector3) {
        return value.toGodotVariant();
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
class TypedGodotObject {
    constructor(bridge, classId, objectHandle) {
        this.bridge = bridge;
        this.typedClassId = classId;
        if (typeof objectHandle === "number" || typeof objectHandle === "string") {
            this.typedObjectHandle = objectHandle;
            return;
        }
        const bridgedHandle = readTypedObjectHandle(objectHandle);
        if (bridgedHandle !== undefined && !isNativeTypedGodotObject(objectHandle)) {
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
    getTypedProperty(propertyId) {
        if (this.nativeObject?.getProperty) {
            return this.nativeObject.getProperty(propertyId);
        }
        return this.bridge.getTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId);
    }
    setTypedProperty(propertyId, value) {
        const typedValue = normalizeTypedArgument(value);
        if (this.nativeObject?.setProperty) {
            return this.nativeObject.setProperty(propertyId, typedValue);
        }
        return this.bridge.setTypedProperty(this.typedClassId, this.typedObjectHandle, propertyId, typedValue);
    }
    connectTypedSignalById(signalId, callbackId) {
        if (this.nativeObject?.connectSignal) {
            return this.nativeObject.connectSignal(signalId, callbackId);
        }
        return this.bridge.connectTypedSignal(this.typedClassId, this.typedObjectHandle, signalId, callbackId);
    }
    wrapTypedObject(ctor, value) {
        (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.bridge);
        if (value instanceof ctor) {
            return value;
        }
        if (typeof value === "number") {
            return new ctor(value);
        }
        if (isNativeTypedGodotObject(value)) {
            return new ctor(value);
        }
        const handle = readTypedObjectHandle(value);
        if (handle !== undefined) {
            return new ctor(handle);
        }
        throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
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
exports.TypedGodotObject = TypedGodotObject;
TypedGodotObject.typedClassId = 0;
function createGodotBridgeTypedBindingBridge(bridge, options = {}) {
    const singletonTargets = {
        1006: "ResourceLoader",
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
    };
}
function createGlobalTypedBindingBridge(globalScope = globalThis) {
    const namespace = globalScope.__jsbradgeTypedGodot;
    if (!namespace || typeof namespace.wrap !== "function") {
        throw new Error("JSB_METHOD_NOT_BOUND: global __jsbradgeTypedGodot typed bridge is not installed.");
    }
    return {
        wrapTypedObject(classId, objectHandle) {
            const object = namespace.wrap(classId, objectHandle);
            if (!isNativeTypedGodotObject(object)) {
                throw new Error("JSB_TYPE_MISMATCH: native typed bridge returned an invalid object wrapper.");
            }
            return object;
        },
        constructObject(classId, className) {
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
    };
}
class MemoryTypedBindingBridge {
    constructor() {
        this.nextObjectHandle = 1;
        this.calls = [];
        this.propertyGets = [];
        this.propertySets = [];
        this.signalConnections = [];
        this.singletonCalls = [];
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
}
exports.MemoryTypedBindingBridge = MemoryTypedBindingBridge;
function createMemoryTypedBindingBridge() {
    return new MemoryTypedBindingBridge();
}
class GodotTypedApi {
    constructor(bridge = createGlobalTypedBindingBridge()) {
        this.bridge = bridge;
        (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(bridge);
    }
    wrapObject(ctor, objectHandle) {
        (0, godot_runtime_context_js_1.setGodotRuntimeBridge)(this.bridge);
        return new ctor(objectHandle);
    }
}
exports.GodotTypedApi = GodotTypedApi;
