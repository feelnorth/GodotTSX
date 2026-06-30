"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.ResourceLoader = exports.PackedScene = exports.Resource = exports.RigidBody3D = exports.Node3D = exports.Node = exports.Object = void 0;
const godot_typed_api_js_1 = require("../godot-typed-api.js");
const godot_runtime_context_js_1 = require("../godot-runtime-context.js");
const godot_typed_ids_js_1 = require("./godot.typed.ids.js");
void godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS;
void godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS;
void godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS;
void godot_typed_ids_js_1.GODOT_TYPED_SIGNAL_IDS;
class Object extends godot_typed_api_js_1.TypedGodotObject {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Object) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Object");
        super(bridge, classId, nativeObject);
    }
    getInstanceId() {
        return this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Object.get_instance_id"], []);
    }
}
exports.Object = Object;
Object.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Object;
class Node extends Object {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node");
        super(nativeObject, classId);
    }
    get name() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Node.name"]);
    }
    set name(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Node.name"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectReady(callbackId) {
        this.connectTypedSignal(godot_typed_ids_js_1.GODOT_TYPED_SIGNAL_IDS["Node.ready"], callbackId);
    }
    connectTreeExited(callbackId) {
        this.connectTypedSignal(godot_typed_ids_js_1.GODOT_TYPED_SIGNAL_IDS["Node.tree_exited"], callbackId);
    }
    getNode(path) {
        return this.wrapTypedObject(Node, this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node.get_node"], [path]));
    }
    addChild(node) {
        this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node.add_child"], [node]);
    }
    removeChild(node) {
        this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node.remove_child"], [node]);
    }
    queueFree() {
        this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["Node.queue_free"], []);
    }
}
exports.Node = Node;
Node.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node;
class Node3D extends Node {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node3D) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Node3D");
        super(nativeObject, classId);
    }
    get position() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Node3D.position"]);
    }
    set position(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Node3D.position"], value);
    }
}
exports.Node3D = Node3D;
Node3D.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Node3D;
class RigidBody3D extends Node3D {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.RigidBody3D) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "RigidBody3D");
        super(nativeObject, classId);
    }
    get mass() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"]);
    }
    set mass(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.mass"], value);
    }
    get freeze() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"]);
    }
    set freeze(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.freeze"], value);
    }
    get linearVelocity() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"]);
    }
    set linearVelocity(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["RigidBody3D.linear_velocity"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectBodyEntered(callbackId) {
        this.connectTypedSignal(godot_typed_ids_js_1.GODOT_TYPED_SIGNAL_IDS["RigidBody3D.body_entered"], callbackId);
    }
    applyCentralImpulse(impulse) {
        this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"], [impulse]);
    }
}
exports.RigidBody3D = RigidBody3D;
RigidBody3D.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.RigidBody3D;
class Resource extends Object {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Resource) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "Resource");
        super(nativeObject, classId);
    }
    get resourcePath() {
        return this.getTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"]);
    }
    set resourcePath(value) {
        this.setTypedProperty(godot_typed_ids_js_1.GODOT_TYPED_PROPERTY_IDS["Resource.resource_path"], value);
    }
}
exports.Resource = Resource;
Resource.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.Resource;
class PackedScene extends Resource {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.PackedScene) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "PackedScene");
        super(nativeObject, classId);
    }
    instantiate() {
        return this.wrapTypedObject(Node, this.callTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["PackedScene.instantiate"], []));
    }
}
exports.PackedScene = PackedScene;
PackedScene.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.PackedScene;
class ResourceLoader extends Object {
    constructor(objectHandle, classId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.ResourceLoader) {
        const bridge = (0, godot_runtime_context_js_1.getGodotRuntimeBridge)();
        const nativeObject = objectHandle ?? bridge.constructObject(classId, "ResourceLoader");
        super(nativeObject, classId);
    }
    static load(path, typeHint = "") {
        return new Resource((0, godot_runtime_context_js_1.getGodotRuntimeBridge)().callSingletonTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.ResourceLoader, godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["ResourceLoader.load"], [path, typeHint]));
    }
    static exists(path, typeHint = "") {
        return (0, godot_runtime_context_js_1.getGodotRuntimeBridge)().callSingletonTypedMethod(godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.ResourceLoader, godot_typed_ids_js_1.GODOT_TYPED_METHOD_IDS["ResourceLoader.exists"], [path, typeHint]);
    }
}
exports.ResourceLoader = ResourceLoader;
ResourceLoader.typedClassId = godot_typed_ids_js_1.GODOT_TYPED_CLASS_IDS.ResourceLoader;
