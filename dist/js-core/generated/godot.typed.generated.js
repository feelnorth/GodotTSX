import { TypedGodotObject } from "../godot-typed-api.js";
import { getGodotRuntimeBridge } from "../godot-runtime-context.js";
import { GODOT_TYPED_CLASS_IDS, GODOT_TYPED_METHOD_IDS, GODOT_TYPED_PROPERTY_IDS, GODOT_TYPED_SIGNAL_IDS } from "./godot.typed.ids.js";
void GODOT_TYPED_CLASS_IDS;
void GODOT_TYPED_METHOD_IDS;
void GODOT_TYPED_PROPERTY_IDS;
void GODOT_TYPED_SIGNAL_IDS;
export class Object extends TypedGodotObject {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Object) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Object");
        super(bridge, classId, nativeObject);
    }
    getInstanceId() {
        return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []);
    }
}
Object.typedClassId = GODOT_TYPED_CLASS_IDS.Object;
export class Node extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node");
        super(nativeObject, classId);
    }
    getName() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]);
    }
    setName(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"], value);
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
    addChild(node) {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.add_child"], [node]);
    }
    removeChild(node) {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.remove_child"], [node]);
    }
    queueFree() {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["Node.queue_free"], []);
    }
}
Node.typedClassId = GODOT_TYPED_CLASS_IDS.Node;
export class Node3D extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node3D) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
        super(nativeObject, classId);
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
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "RigidBody3D");
        super(nativeObject, classId);
    }
    getMass() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]);
    }
    setMass(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
    }
    getFreeze() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]);
    }
    setFreeze(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
    }
    getLinearVelocity() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]);
    }
    setLinearVelocity(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectBodyEntered(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["RigidBody3D.body_entered"], callbackId);
    }
    applyCentralImpulse(impulse) {
        this.callTypedMethod(GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
    }
}
RigidBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.RigidBody3D;
export class Resource extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Resource) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Resource");
        super(nativeObject, classId);
    }
    getResourcePath() {
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]);
    }
    setResourcePath(value) {
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
    }
}
Resource.typedClassId = GODOT_TYPED_CLASS_IDS.Resource;
export class PackedScene extends Resource {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.PackedScene) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "PackedScene");
        super(nativeObject, classId);
    }
    instantiate() {
        return this.wrapTypedObject(Node, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["PackedScene.instantiate"], []));
    }
}
PackedScene.typedClassId = GODOT_TYPED_CLASS_IDS.PackedScene;
export class ResourceLoader extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.ResourceLoader) {
        const bridge = getGodotRuntimeBridge();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "ResourceLoader");
        super(nativeObject, classId);
    }
    load(path, typeHint) {
        return this.wrapTypedObject(Resource, this.callTypedMethod(GODOT_TYPED_METHOD_IDS["ResourceLoader.load"], [path, typeHint]));
    }
    exists(path, typeHint) {
        return this.callTypedMethod(GODOT_TYPED_METHOD_IDS["ResourceLoader.exists"], [path, typeHint]);
    }
}
ResourceLoader.typedClassId = GODOT_TYPED_CLASS_IDS.ResourceLoader;
