"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.RidVariant = exports.SignalVariant = exports.NodePathVariant = exports.CallableVariant = exports.Vector4i = exports.Vector4 = exports.Vector3i = exports.Vector2i = exports.Transform3D = exports.Transform2D = exports.Rect2i = exports.Rect2 = exports.Quaternion = exports.Projection = exports.Plane = exports.Basis = exports.AABB = void 0;
const godot_typed_api_js_1 = require("./godot-typed-api.js");
globalThis.Object.defineProperty(exports, "AABB", { enumerable: true, get: function () { return godot_typed_api_js_1.AABB; } });
globalThis.Object.defineProperty(exports, "Basis", { enumerable: true, get: function () { return godot_typed_api_js_1.Basis; } });
globalThis.Object.defineProperty(exports, "Plane", { enumerable: true, get: function () { return godot_typed_api_js_1.Plane; } });
globalThis.Object.defineProperty(exports, "Projection", { enumerable: true, get: function () { return godot_typed_api_js_1.Projection; } });
globalThis.Object.defineProperty(exports, "Quaternion", { enumerable: true, get: function () { return godot_typed_api_js_1.Quaternion; } });
globalThis.Object.defineProperty(exports, "Rect2", { enumerable: true, get: function () { return godot_typed_api_js_1.Rect2; } });
globalThis.Object.defineProperty(exports, "Rect2i", { enumerable: true, get: function () { return godot_typed_api_js_1.Rect2i; } });
globalThis.Object.defineProperty(exports, "Transform2D", { enumerable: true, get: function () { return godot_typed_api_js_1.Transform2D; } });
globalThis.Object.defineProperty(exports, "Transform3D", { enumerable: true, get: function () { return godot_typed_api_js_1.Transform3D; } });
globalThis.Object.defineProperty(exports, "Vector2i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector2i; } });
globalThis.Object.defineProperty(exports, "Vector3i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector3i; } });
globalThis.Object.defineProperty(exports, "Vector4", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector4; } });
globalThis.Object.defineProperty(exports, "Vector4i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector4i; } });
class CallableVariant {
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
exports.CallableVariant = CallableVariant;
class NodePathVariant {
    constructor(value = "") {
        this.value = value;
        this.__godotType = "NodePath";
    }
    toGodotVariant() {
        return { __godotType: "NodePath", value: this.value };
    }
}
exports.NodePathVariant = NodePathVariant;
class SignalVariant {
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
exports.SignalVariant = SignalVariant;
class RidVariant {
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
exports.RidVariant = RidVariant;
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
