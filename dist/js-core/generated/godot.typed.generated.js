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
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Object");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(bridge, classId, nativeObject);
    }
    getInstanceId() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getInstanceId === "function") {
            return nativeObject.getInstanceId();
        }
        return this.callDirectTypedMethod("getInstanceId", GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []);
    }
    hasSignal(signal) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.hasSignal === "function") {
            return nativeObject.hasSignal(signal);
        }
        return this.callDirectTypedMethod("hasSignal", GODOT_TYPED_METHOD_IDS["Object.has_signal"], [signal]);
    }
}
Object.typedClassId = GODOT_TYPED_CLASS_IDS.Object;
export class Node extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Node");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get name() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "name" in nativeObject) {
            return nativeObject.name;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]);
    }
    set name(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "name" in nativeObject) {
            nativeObject.name = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"], value);
    }
    getName() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getName === "function") {
            return nativeObject.getName();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node.name"]);
    }
    setName(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setName === "function") {
            nativeObject.setName(value);
            return;
        }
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
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getNode === "function") {
            return this.wrapTypedObject(Node, nativeObject.getNode(path));
        }
        return this.wrapTypedObject(Node, this.callDirectTypedMethod("getNode", GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
    }
    addChild(node) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.addChild === "function") {
            nativeObject.addChild(node.toNativeTypedObject());
            return;
        }
        this.callDirectTypedMethod("addChild", GODOT_TYPED_METHOD_IDS["Node.add_child"], [node]);
    }
    removeChild(node) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.removeChild === "function") {
            nativeObject.removeChild(node.toNativeTypedObject());
            return;
        }
        this.callDirectTypedMethod("removeChild", GODOT_TYPED_METHOD_IDS["Node.remove_child"], [node]);
    }
    queueFree() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.queueFree === "function") {
            nativeObject.queueFree();
            return;
        }
        this.callDirectTypedMethod("queueFree", GODOT_TYPED_METHOD_IDS["Node.queue_free"], []);
    }
}
Node.typedClassId = GODOT_TYPED_CLASS_IDS.Node;
export class Node3D extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get position() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "position" in nativeObject) {
            return nativeObject.position;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]);
    }
    set position(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "position" in nativeObject) {
            nativeObject.position = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
    }
    getPosition() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getPosition === "function") {
            return nativeObject.getPosition();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"]);
    }
    setPosition(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setPosition === "function") {
            nativeObject.setPosition(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
    }
}
Node3D.typedClassId = GODOT_TYPED_CLASS_IDS.Node3D;
export class RigidBody3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.RigidBody3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "RigidBody3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get mass() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "mass" in nativeObject) {
            return nativeObject.mass;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]);
    }
    set mass(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "mass" in nativeObject) {
            nativeObject.mass = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
    }
    getMass() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getMass === "function") {
            return nativeObject.getMass();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]);
    }
    setMass(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setMass === "function") {
            nativeObject.setMass(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
    }
    get freeze() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "freeze" in nativeObject) {
            return nativeObject.freeze;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]);
    }
    set freeze(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "freeze" in nativeObject) {
            nativeObject.freeze = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
    }
    getFreeze() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getFreeze === "function") {
            return nativeObject.getFreeze();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]);
    }
    setFreeze(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setFreeze === "function") {
            nativeObject.setFreeze(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
    }
    get linearVelocity() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "linearVelocity" in nativeObject) {
            return nativeObject.linearVelocity;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]);
    }
    set linearVelocity(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "linearVelocity" in nativeObject) {
            nativeObject.linearVelocity = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
    }
    getLinearVelocity() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getLinearVelocity === "function") {
            return nativeObject.getLinearVelocity();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]);
    }
    setLinearVelocity(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setLinearVelocity === "function") {
            nativeObject.setLinearVelocity(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectBodyEntered(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["RigidBody3D.body_entered"], callbackId);
    }
    applyCentralImpulse(impulse) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.applyCentralImpulse === "function") {
            nativeObject.applyCentralImpulse(impulse);
            return;
        }
        this.callDirectTypedMethod("applyCentralImpulse", GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
    }
}
RigidBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.RigidBody3D;
export class Resource extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Resource) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Resource");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get resourcePath() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "resourcePath" in nativeObject) {
            return nativeObject.resourcePath;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]);
    }
    set resourcePath(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "resourcePath" in nativeObject) {
            nativeObject.resourcePath = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
    }
    getResourcePath() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getResourcePath === "function") {
            return nativeObject.getResourcePath();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]);
    }
    setResourcePath(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setResourcePath === "function") {
            nativeObject.setResourcePath(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
    }
}
Resource.typedClassId = GODOT_TYPED_CLASS_IDS.Resource;
export class PackedScene extends Resource {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.PackedScene) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "PackedScene");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    instantiate() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.instantiate === "function") {
            return this.wrapTypedObject(Node, nativeObject.instantiate());
        }
        return this.wrapTypedObject(Node, this.callDirectTypedMethod("instantiate", GODOT_TYPED_METHOD_IDS["PackedScene.instantiate"], []));
    }
}
PackedScene.typedClassId = GODOT_TYPED_CLASS_IDS.PackedScene;
export class ResourceLoader extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.ResourceLoader) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "ResourceLoader");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    static load(path, typeHint = "") {
        return new Resource(getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ResourceLoader, GODOT_TYPED_METHOD_IDS["ResourceLoader.load"], [path, typeHint]));
    }
    static exists(path, typeHint = "") {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ResourceLoader, GODOT_TYPED_METHOD_IDS["ResourceLoader.exists"], [path, typeHint]);
    }
}
ResourceLoader.typedClassId = GODOT_TYPED_CLASS_IDS.ResourceLoader;
