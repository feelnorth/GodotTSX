"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.RidVariant = exports.SignalVariant = exports.CallableVariant = exports.Transform3D = exports.Basis = exports.Quaternion = void 0;
class Quaternion {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }
}
exports.Quaternion = Quaternion;
class Basis {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
    }
}
exports.Basis = Basis;
class Transform3D {
    constructor(basis, origin) {
        this.basis = basis;
        this.origin = origin;
    }
}
exports.Transform3D = Transform3D;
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
class SignalVariant {
    constructor(target, signalName) {
        this.target = target;
        this.signalName = signalName;
    }
}
exports.SignalVariant = SignalVariant;
class RidVariant {
    constructor(id) {
        this.id = id;
    }
}
exports.RidVariant = RidVariant;
