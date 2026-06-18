export class Vector3 {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
    }
    toTypedBuffer(target, offset) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
    }
    toArray() {
        return [this.x, this.y, this.z];
    }
}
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
    }
    return undefined;
}
function normalizeTypedArgument(value) {
    if (value instanceof TypedGodotObject) {
        return value.toNativeTypedObject();
    }
    return value;
}
export class TypedGodotObject {
    constructor(bridge, classId, objectHandle) {
        this.bridge = bridge;
        this.typedClassId = classId;
        if (typeof objectHandle === "number") {
            this.typedObjectHandle = objectHandle;
            return;
        }
        if (!isNativeTypedGodotObject(objectHandle)) {
            throw new Error("JSB_TYPE_MISMATCH: typed Godot object requires a numeric handle or native typed object.");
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
    wrapTypedObject(ctor, value) {
        if (value instanceof ctor) {
            return value;
        }
        if (typeof value === "number") {
            return new ctor(this.bridge, value);
        }
        if (isNativeTypedGodotObject(value)) {
            return new ctor(this.bridge, value);
        }
        const handle = readTypedObjectHandle(value);
        if (handle !== undefined) {
            return new ctor(this.bridge, handle);
        }
        throw new Error(`JSB_TYPE_MISMATCH: typed result cannot be wrapped as class ${ctor.typedClassId}.`);
    }
    toNativeTypedObject() {
        return this.nativeObject ?? this.bridge.wrapTypedObject(this.typedClassId, this.typedObjectHandle);
    }
}
TypedGodotObject.typedClassId = 0;
export function createGlobalTypedBindingBridge(globalScope = globalThis) {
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
        callTypedMethod(classId, objectHandle, methodId, args) {
            return this.wrapTypedObject(classId, objectHandle).call(methodId, ...args);
        },
    };
}
export class MemoryTypedBindingBridge {
    constructor() {
        this.calls = [];
    }
    wrapTypedObject(classId, objectHandle) {
        return {
            objectHandle,
            call: (methodId, ...args) => this.callTypedMethod(classId, objectHandle, methodId, args),
        };
    }
    callTypedMethod(classId, objectHandle, methodId, args) {
        this.calls.push({ classId, methodId, objectHandle, args });
        return undefined;
    }
}
export function createMemoryTypedBindingBridge() {
    return new MemoryTypedBindingBridge();
}
export class GodotTypedApi {
    constructor(bridge = createGlobalTypedBindingBridge()) {
        this.bridge = bridge;
    }
    wrapObject(ctor, objectHandle) {
        return new ctor(this.bridge, objectHandle);
    }
}
