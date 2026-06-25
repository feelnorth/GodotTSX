import { TypedGodotObject } from "../godot-typed-api.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS, GODOT_TYPED_PROPERTY_IDS, GODOT_TYPED_SIGNAL_IDS } from "./godot.typed.ids.js";
void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;
void GODOT_TYPED_PROPERTY_IDS;
void GODOT_TYPED_SIGNAL_IDS;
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
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectReady(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Node.ready"], callbackId);
    }
    connectTreeExited(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Node.tree_exited"], callbackId);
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
    getPosition() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]);
    }
    setPosition(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
    }
}
Node3D.typedClassId = GODOT_TYPED_CLASS_IDS.Node3D;
export class RigidBody3D extends Node3D {
    constructor(bridge, objectHandle, classId = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
        super(bridge, objectHandle, classId);
    }
    applyCentralImpulse(impulse) {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
    }
}
RigidBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.RigidBody3D;
