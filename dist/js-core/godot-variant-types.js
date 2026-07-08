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
export class SignalVariant {
    constructor(target, signalName) {
        this.target = target;
        this.signalName = signalName;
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
