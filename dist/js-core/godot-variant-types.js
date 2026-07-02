export class Quaternion {
    constructor(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }
}
export class Basis {
    constructor(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
    }
}
export class Transform3D {
    constructor(basis, origin) {
        this.basis = basis;
        this.origin = origin;
    }
}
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
export class SignalVariant {
    constructor(target, signalName) {
        this.target = target;
        this.signalName = signalName;
    }
}
export class RidVariant {
    constructor(id) {
        this.id = id;
    }
}
