import { TypedGodotObject } from "../godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS } from "./godot.typed.ids.js";
void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;
export class Object extends TypedGodotObject {
    constructor(bridge, objectHandle, classId = GODOT_TYPED_CLASS_IDS.Object) {
        super(bridge, classId, objectHandle);
    }
    getInstanceId() {
        return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []);
    }
}
Object.typedClassId = GODOT_TYPED_CLASS_IDS.Object;
export class Node extends Object {
    constructor(bridge, objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node) {
        super(bridge, objectHandle, classId);
    }
    getNode(path) {
        return this.wrapTypedObject(Node, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
    }
}
Node.typedClassId = GODOT_TYPED_CLASS_IDS.Node;
export class Node3D extends Node {
    constructor(bridge, objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node3D) {
        super(bridge, objectHandle, classId);
    }
}
Node3D.typedClassId = GODOT_TYPED_CLASS_IDS.Node3D;
export class RigidBody3D extends TypedGodotObject {
    constructor(bridge, objectHandle, classId = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
        super(bridge, classId, objectHandle);
    }
    applyCentralImpulse(impulse) {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
    }
}
RigidBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.RigidBody3D;
