import { AABB, Basis, Plane, Projection, Quaternion, Rect2, Rect2i, Transform2D, Transform3D, Vector2i, Vector3i, Vector4, Vector4i, } from "./godot-typed-api.js";
export { AABB, Basis, Plane, Projection, Quaternion, Rect2, Rect2i, Transform2D, Transform3D, Vector2i, Vector3i, Vector4, Vector4i, };
export class CallableVariant {
    constructor(target, method) {
        this.target = target;
        this.method = method;
        this.__godotType = "Callable";
    }
    toGodotVariant() {
        return {
            __godotType: "Callable",
            target: this.target,
            method: this.method,
        };
    }
}
export class NodePathVariant {
    constructor(value = "") {
        this.value = value;
        this.__godotType = "NodePath";
    }
    toGodotVariant() {
        return { __godotType: "NodePath", value: this.value };
    }
}
export class SignalVariant {
    constructor(target, signalName) {
        this.target = target;
        this.signalName = signalName;
        this.__godotType = "Signal";
    }
    toGodotVariant() {
        return {
            __godotType: "Signal",
            target: this.target,
            signalName: this.signalName,
        };
    }
}
export class RidVariant {
    constructor(id, valid = true, handle) {
        this.id = id;
        this.valid = valid;
        this.handle = handle;
        this.__godotType = "RID";
    }
    toGodotVariant() {
        return {
            __godotType: "RID",
            id: this.id,
            valid: this.valid,
            ...(this.handle ? { handle: this.handle } : {}),
        };
    }
}
function attachNativeBuiltinPrototype(typeName, facadePrototype) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeContainerFactoriesV2");
    if (!descriptor || typeof descriptor.value !== "object" || descriptor.value === null)
        return;
    const registry = descriptor.value;
    const factoryDescriptor = Object.getOwnPropertyDescriptor(registry, typeName);
    const factory = factoryDescriptor?.value;
    if (typeof factory !== "function")
        return;
    const prototypeDescriptor = Object.getOwnPropertyDescriptor(factory, "prototype");
    const nativePrototype = prototypeDescriptor?.value;
    if (typeof nativePrototype !== "object" || nativePrototype === null) {
        throw new Error(`JSB_NATIVE_BUILTIN_BACKEND_INVALID: ${typeName} native prototype is invalid.`);
    }
    Object.setPrototypeOf(nativePrototype, facadePrototype);
}
attachNativeBuiltinPrototype("NodePath", NodePathVariant.prototype);
attachNativeBuiltinPrototype("RID", RidVariant.prototype);
attachNativeBuiltinPrototype("Callable", CallableVariant.prototype);
attachNativeBuiltinPrototype("Signal", SignalVariant.prototype);
