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
    getClass() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getClass === "function") {
            return nativeObject.getClass();
        }
        return this.callDirectTypedMethod("getClass", GODOT_TYPED_METHOD_IDS["Object.get_class"], []);
    }
    toString() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.toString === "function") {
            return nativeObject.toString();
        }
        return this.callDirectTypedMethod("toString", GODOT_TYPED_METHOD_IDS["Object.to_string"], []);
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
    lookAt(target) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.lookAt === "function") {
            nativeObject.lookAt(target);
            return;
        }
        this.callDirectTypedMethod("lookAt", GODOT_TYPED_METHOD_IDS["Node3D.look_at"], [target]);
    }
}
Node3D.typedClassId = GODOT_TYPED_CLASS_IDS.Node3D;
export class Camera3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Camera3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Camera3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get current() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "current" in nativeObject) {
            return nativeObject.current;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"]);
    }
    set current(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "current" in nativeObject) {
            nativeObject.current = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"], value);
    }
    getCurrent() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getCurrent === "function") {
            return nativeObject.getCurrent();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"]);
    }
    setCurrent(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setCurrent === "function") {
            nativeObject.setCurrent(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Camera3D.current"], value);
    }
}
Camera3D.typedClassId = GODOT_TYPED_CLASS_IDS.Camera3D;
export class MeshInstance3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.MeshInstance3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "MeshInstance3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get mesh() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "mesh" in nativeObject) {
            return nativeObject.mesh;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"]);
    }
    set mesh(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "mesh" in nativeObject) {
            nativeObject.mesh = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"], value);
    }
    getMesh() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getMesh === "function") {
            return nativeObject.getMesh();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"]);
    }
    setMesh(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setMesh === "function") {
            nativeObject.setMesh(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["MeshInstance3D.mesh"], value);
    }
}
MeshInstance3D.typedClassId = GODOT_TYPED_CLASS_IDS.MeshInstance3D;
export class PhysicsBody3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.PhysicsBody3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "PhysicsBody3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
}
PhysicsBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.PhysicsBody3D;
export class RigidBody3D extends PhysicsBody3D {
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
export class CharacterBody3D extends PhysicsBody3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.CharacterBody3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "CharacterBody3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get velocity() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "velocity" in nativeObject) {
            return nativeObject.velocity;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"]);
    }
    set velocity(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "velocity" in nativeObject) {
            nativeObject.velocity = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"], value);
    }
    getVelocity() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getVelocity === "function") {
            return nativeObject.getVelocity();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"]);
    }
    setVelocity(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setVelocity === "function") {
            nativeObject.setVelocity(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CharacterBody3D.velocity"], value);
    }
    moveAndSlide() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.moveAndSlide === "function") {
            return nativeObject.moveAndSlide();
        }
        return this.callDirectTypedMethod("moveAndSlide", GODOT_TYPED_METHOD_IDS["CharacterBody3D.move_and_slide"], []);
    }
}
CharacterBody3D.typedClassId = GODOT_TYPED_CLASS_IDS.CharacterBody3D;
export class RayCast3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.RayCast3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "RayCast3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get enabled() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "enabled" in nativeObject) {
            return nativeObject.enabled;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"]);
    }
    set enabled(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "enabled" in nativeObject) {
            nativeObject.enabled = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"], value);
    }
    getEnabled() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getEnabled === "function") {
            return nativeObject.getEnabled();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"]);
    }
    setEnabled(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setEnabled === "function") {
            nativeObject.setEnabled(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.enabled"], value);
    }
    get targetPosition() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "targetPosition" in nativeObject) {
            return nativeObject.targetPosition;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"]);
    }
    set targetPosition(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "targetPosition" in nativeObject) {
            nativeObject.targetPosition = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"], value);
    }
    getTargetPosition() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getTargetPosition === "function") {
            return nativeObject.getTargetPosition();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"]);
    }
    setTargetPosition(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setTargetPosition === "function") {
            nativeObject.setTargetPosition(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["RayCast3D.target_position"], value);
    }
    isColliding() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.isColliding === "function") {
            return nativeObject.isColliding();
        }
        return this.callDirectTypedMethod("isColliding", GODOT_TYPED_METHOD_IDS["RayCast3D.is_colliding"], []);
    }
    getCollider() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getCollider === "function") {
            return this.wrapTypedObject(Node3D, nativeObject.getCollider());
        }
        return this.wrapTypedObject(Node3D, this.callDirectTypedMethod("getCollider", GODOT_TYPED_METHOD_IDS["RayCast3D.get_collider"], []));
    }
}
RayCast3D.typedClassId = GODOT_TYPED_CLASS_IDS.RayCast3D;
export class Area3D extends Node3D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Area3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Area3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get monitoring() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "monitoring" in nativeObject) {
            return nativeObject.monitoring;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"]);
    }
    set monitoring(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "monitoring" in nativeObject) {
            nativeObject.monitoring = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"], value);
    }
    getMonitoring() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getMonitoring === "function") {
            return nativeObject.getMonitoring();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"]);
    }
    setMonitoring(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setMonitoring === "function") {
            nativeObject.setMonitoring(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Area3D.monitoring"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectBodyEntered(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Area3D.body_entered"], callbackId);
    }
}
Area3D.typedClassId = GODOT_TYPED_CLASS_IDS.Area3D;
export class CanvasItem extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.CanvasItem) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "CanvasItem");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get visible() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "visible" in nativeObject) {
            return nativeObject.visible;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"]);
    }
    set visible(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "visible" in nativeObject) {
            nativeObject.visible = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"], value);
    }
    getVisible() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getVisible === "function") {
            return nativeObject.getVisible();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"]);
    }
    setVisible(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setVisible === "function") {
            nativeObject.setVisible(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.visible"], value);
    }
    get modulate() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "modulate" in nativeObject) {
            return nativeObject.modulate;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"]);
    }
    set modulate(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "modulate" in nativeObject) {
            nativeObject.modulate = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"], value);
    }
    getModulate() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getModulate === "function") {
            return nativeObject.getModulate();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"]);
    }
    setModulate(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setModulate === "function") {
            nativeObject.setModulate(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["CanvasItem.modulate"], value);
    }
    show() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.show === "function") {
            nativeObject.show();
            return;
        }
        this.callDirectTypedMethod("show", GODOT_TYPED_METHOD_IDS["CanvasItem.show"], []);
    }
    hide() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.hide === "function") {
            nativeObject.hide();
            return;
        }
        this.callDirectTypedMethod("hide", GODOT_TYPED_METHOD_IDS["CanvasItem.hide"], []);
    }
}
CanvasItem.typedClassId = GODOT_TYPED_CLASS_IDS.CanvasItem;
export class Control extends CanvasItem {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Control) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Control");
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
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"]);
    }
    set position(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "position" in nativeObject) {
            nativeObject.position = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"], value);
    }
    getPosition() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getPosition === "function") {
            return nativeObject.getPosition();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"]);
    }
    setPosition(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setPosition === "function") {
            nativeObject.setPosition(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.position"], value);
    }
    get size() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "size" in nativeObject) {
            return nativeObject.size;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"]);
    }
    set size(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "size" in nativeObject) {
            nativeObject.size = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"], value);
    }
    getSize() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getSize === "function") {
            return nativeObject.getSize();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"]);
    }
    setSize(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setSize === "function") {
            nativeObject.setSize(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Control.size"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectGuiInput(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Control.gui_input"], callbackId);
    }
    grabFocus() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.grabFocus === "function") {
            nativeObject.grabFocus();
            return;
        }
        this.callDirectTypedMethod("grabFocus", GODOT_TYPED_METHOD_IDS["Control.grab_focus"], []);
    }
}
Control.typedClassId = GODOT_TYPED_CLASS_IDS.Control;
export class Label extends Control {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Label) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Label");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get text() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "text" in nativeObject) {
            return nativeObject.text;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"]);
    }
    set text(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "text" in nativeObject) {
            nativeObject.text = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"], value);
    }
    getText() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getText === "function") {
            return nativeObject.getText();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"]);
    }
    setText(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setText === "function") {
            nativeObject.setText(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Label.text"], value);
    }
}
Label.typedClassId = GODOT_TYPED_CLASS_IDS.Label;
export class Button extends Control {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Button) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Button");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get text() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "text" in nativeObject) {
            return nativeObject.text;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"]);
    }
    set text(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "text" in nativeObject) {
            nativeObject.text = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"], value);
    }
    getText() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getText === "function") {
            return nativeObject.getText();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"]);
    }
    setText(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setText === "function") {
            nativeObject.setText(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.text"], value);
    }
    get disabled() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "disabled" in nativeObject) {
            return nativeObject.disabled;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"]);
    }
    set disabled(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "disabled" in nativeObject) {
            nativeObject.disabled = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"], value);
    }
    getDisabled() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getDisabled === "function") {
            return nativeObject.getDisabled();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"]);
    }
    setDisabled(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setDisabled === "function") {
            nativeObject.setDisabled(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Button.disabled"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectPressed(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Button.pressed"], callbackId);
    }
}
Button.typedClassId = GODOT_TYPED_CLASS_IDS.Button;
export class Node2D extends CanvasItem {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Node2D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Node2D");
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
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"]);
    }
    set position(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "position" in nativeObject) {
            nativeObject.position = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"], value);
    }
    getPosition() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getPosition === "function") {
            return nativeObject.getPosition();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"]);
    }
    setPosition(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setPosition === "function") {
            nativeObject.setPosition(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.position"], value);
    }
    get rotation() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "rotation" in nativeObject) {
            return nativeObject.rotation;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"]);
    }
    set rotation(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "rotation" in nativeObject) {
            nativeObject.rotation = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"], value);
    }
    getRotation() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getRotation === "function") {
            return nativeObject.getRotation();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"]);
    }
    setRotation(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setRotation === "function") {
            nativeObject.setRotation(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.rotation"], value);
    }
    get scale() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "scale" in nativeObject) {
            return nativeObject.scale;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"]);
    }
    set scale(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "scale" in nativeObject) {
            nativeObject.scale = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"], value);
    }
    getScale() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getScale === "function") {
            return nativeObject.getScale();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"]);
    }
    setScale(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setScale === "function") {
            nativeObject.setScale(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Node2D.scale"], value);
    }
    lookAt(point) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.lookAt === "function") {
            nativeObject.lookAt(point);
            return;
        }
        this.callDirectTypedMethod("lookAt", GODOT_TYPED_METHOD_IDS["Node2D.look_at"], [point]);
    }
}
Node2D.typedClassId = GODOT_TYPED_CLASS_IDS.Node2D;
export class Sprite2D extends Node2D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Sprite2D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Sprite2D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get texture() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "texture" in nativeObject) {
            return nativeObject.texture;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"]);
    }
    set texture(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "texture" in nativeObject) {
            nativeObject.texture = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"], value);
    }
    getTexture() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getTexture === "function") {
            return nativeObject.getTexture();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"]);
    }
    setTexture(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setTexture === "function") {
            nativeObject.setTexture(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Sprite2D.texture"], value);
    }
}
Sprite2D.typedClassId = GODOT_TYPED_CLASS_IDS.Sprite2D;
export class ColorRect extends Control {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.ColorRect) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "ColorRect");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get color() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "color" in nativeObject) {
            return nativeObject.color;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"]);
    }
    set color(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "color" in nativeObject) {
            nativeObject.color = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"], value);
    }
    getColor() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getColor === "function") {
            return nativeObject.getColor();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"]);
    }
    setColor(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setColor === "function") {
            nativeObject.setColor(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["ColorRect.color"], value);
    }
}
ColorRect.typedClassId = GODOT_TYPED_CLASS_IDS.ColorRect;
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
export class Texture2D extends Resource {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Texture2D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Texture2D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    getWidth() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getWidth === "function") {
            return nativeObject.getWidth();
        }
        return this.callDirectTypedMethod("getWidth", GODOT_TYPED_METHOD_IDS["Texture2D.get_width"], []);
    }
    getHeight() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getHeight === "function") {
            return nativeObject.getHeight();
        }
        return this.callDirectTypedMethod("getHeight", GODOT_TYPED_METHOD_IDS["Texture2D.get_height"], []);
    }
}
Texture2D.typedClassId = GODOT_TYPED_CLASS_IDS.Texture2D;
export class CompressedTexture2D extends Texture2D {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.CompressedTexture2D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "CompressedTexture2D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
}
CompressedTexture2D.typedClassId = GODOT_TYPED_CLASS_IDS.CompressedTexture2D;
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
export class Material extends Resource {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Material) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Material");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
}
Material.typedClassId = GODOT_TYPED_CLASS_IDS.Material;
export class StandardMaterial3D extends Material {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.StandardMaterial3D) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "StandardMaterial3D");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get albedoColor() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "albedoColor" in nativeObject) {
            return nativeObject.albedoColor;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"]);
    }
    set albedoColor(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "albedoColor" in nativeObject) {
            nativeObject.albedoColor = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"], value);
    }
    getAlbedoColor() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getAlbedoColor === "function") {
            return nativeObject.getAlbedoColor();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"]);
    }
    setAlbedoColor(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setAlbedoColor === "function") {
            nativeObject.setAlbedoColor(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["StandardMaterial3D.albedo_color"], value);
    }
}
StandardMaterial3D.typedClassId = GODOT_TYPED_CLASS_IDS.StandardMaterial3D;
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
export class Engine extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Engine) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Engine");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    static getFramesPerSecond() {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Engine, GODOT_TYPED_METHOD_IDS["Engine.get_frames_per_second"], []);
    }
}
Engine.typedClassId = GODOT_TYPED_CLASS_IDS.Engine;
export class ProjectSettings extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.ProjectSettings) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "ProjectSettings");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    static getSetting(name) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.ProjectSettings, GODOT_TYPED_METHOD_IDS["ProjectSettings.get_setting"], [name]);
    }
}
ProjectSettings.typedClassId = GODOT_TYPED_CLASS_IDS.ProjectSettings;
export class Input extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Input) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Input");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    static getMouseButtonDown(button) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button_down"], [button]);
    }
    static getMouseButtonUp(button) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button_up"], [button]);
    }
    static getMouseButton(button) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_button"], [button]);
    }
    static getTouchCount() {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_count"], []);
    }
    static getTouchPosition(index) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_position"], [index]);
    }
    static getTouchPositions() {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_touch_positions"], []);
    }
    static getMousePosition() {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_mouse_position"], []);
    }
    static getKeyDown(keycode) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_key_down"], [keycode]);
    }
    static getKeyUp(keycode) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_key_up"], [keycode]);
    }
    static isKeyPressed(keycode) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_key_pressed"], [keycode]);
    }
    static isPhysicalKeyPressed(keycode) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_physical_key_pressed"], [keycode]);
    }
    static isActionPressed(action) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.is_action_pressed"], [action]);
    }
    static getVector(negativeX, positiveX, negativeY, positiveY) {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Input, GODOT_TYPED_METHOD_IDS["Input.get_vector"], [negativeX, positiveX, negativeY, positiveY]);
    }
}
Input.typedClassId = GODOT_TYPED_CLASS_IDS.Input;
export class Time extends Object {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Time) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Time");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    static getTicksMsec() {
        return getGodotRuntimeBridge().callSingletonTypedMethod(GODOT_TYPED_CLASS_IDS.Time, GODOT_TYPED_METHOD_IDS["Time.get_ticks_msec"], []);
    }
}
Time.typedClassId = GODOT_TYPED_CLASS_IDS.Time;
export class AnimationPlayer extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.AnimationPlayer) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "AnimationPlayer");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get currentAnimation() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "currentAnimation" in nativeObject) {
            return nativeObject.currentAnimation;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"]);
    }
    set currentAnimation(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "currentAnimation" in nativeObject) {
            nativeObject.currentAnimation = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"], value);
    }
    getCurrentAnimation() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getCurrentAnimation === "function") {
            return nativeObject.getCurrentAnimation();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"]);
    }
    setCurrentAnimation(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setCurrentAnimation === "function") {
            nativeObject.setCurrentAnimation(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AnimationPlayer.current_animation"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectAnimationFinished(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["AnimationPlayer.animation_finished"], callbackId);
    }
    play(name = "") {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.play === "function") {
            nativeObject.play(name);
            return;
        }
        this.callDirectTypedMethod("play", GODOT_TYPED_METHOD_IDS["AnimationPlayer.play"], [name]);
    }
    stop() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.stop === "function") {
            nativeObject.stop();
            return;
        }
        this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["AnimationPlayer.stop"], []);
    }
    isPlaying() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.isPlaying === "function") {
            return nativeObject.isPlaying();
        }
        return this.callDirectTypedMethod("isPlaying", GODOT_TYPED_METHOD_IDS["AnimationPlayer.is_playing"], []);
    }
}
AnimationPlayer.typedClassId = GODOT_TYPED_CLASS_IDS.AnimationPlayer;
export class AudioStreamPlayer extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.AudioStreamPlayer) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "AudioStreamPlayer");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get stream() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "stream" in nativeObject) {
            return nativeObject.stream;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"]);
    }
    set stream(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "stream" in nativeObject) {
            nativeObject.stream = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"], value);
    }
    getStream() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getStream === "function") {
            return nativeObject.getStream();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"]);
    }
    setStream(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setStream === "function") {
            nativeObject.setStream(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.stream"], value);
    }
    get volumeDb() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "volumeDb" in nativeObject) {
            return nativeObject.volumeDb;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"]);
    }
    set volumeDb(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "volumeDb" in nativeObject) {
            nativeObject.volumeDb = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"], value);
    }
    getVolumeDb() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getVolumeDb === "function") {
            return nativeObject.getVolumeDb();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"]);
    }
    setVolumeDb(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setVolumeDb === "function") {
            nativeObject.setVolumeDb(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["AudioStreamPlayer.volume_db"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectFinished(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["AudioStreamPlayer.finished"], callbackId);
    }
    play(fromPosition = 0.0) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.play === "function") {
            nativeObject.play(fromPosition);
            return;
        }
        this.callDirectTypedMethod("play", GODOT_TYPED_METHOD_IDS["AudioStreamPlayer.play"], [fromPosition]);
    }
    stop() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.stop === "function") {
            nativeObject.stop();
            return;
        }
        this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["AudioStreamPlayer.stop"], []);
    }
}
AudioStreamPlayer.typedClassId = GODOT_TYPED_CLASS_IDS.AudioStreamPlayer;
export class Timer extends Node {
    constructor(objectHandle, classId = GODOT_TYPED_CLASS_IDS.Timer) {
        const bridge = getGodotRuntimeBridge();
        let nativeObject = objectHandle ?? bridge.constructObject(classId, "Timer");
        if (bridge.directNativeObjectInstances === true) {
            if (typeof objectHandle === "number" || typeof objectHandle === "string") {
                nativeObject = bridge.wrapTypedObject(classId, objectHandle);
            }
            return nativeObject;
        }
        super(nativeObject, classId);
    }
    get waitTime() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "waitTime" in nativeObject) {
            return nativeObject.waitTime;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"]);
    }
    set waitTime(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "waitTime" in nativeObject) {
            nativeObject.waitTime = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"], value);
    }
    getWaitTime() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getWaitTime === "function") {
            return nativeObject.getWaitTime();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"]);
    }
    setWaitTime(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setWaitTime === "function") {
            nativeObject.setWaitTime(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.wait_time"], value);
    }
    get oneShot() {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "oneShot" in nativeObject) {
            return nativeObject.oneShot;
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"]);
    }
    set oneShot(value) {
        const nativeObject = this.getDirectNativeObject();
        if (nativeObject && "oneShot" in nativeObject) {
            nativeObject.oneShot = value;
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"], value);
    }
    getOneShot() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.getOneShot === "function") {
            return nativeObject.getOneShot();
        }
        return this.getTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"]);
    }
    setOneShot(value) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.setOneShot === "function") {
            nativeObject.setOneShot(value);
            return;
        }
        this.setTypedProperty(GODOT_TYPED_PROPERTY_IDS["Timer.one_shot"], value);
    }
    connectTypedSignal(signalId, callbackId) {
        this.connectTypedSignalById(signalId, callbackId);
    }
    connectTimeout(callbackId) {
        this.connectTypedSignal(GODOT_TYPED_SIGNAL_IDS["Timer.timeout"], callbackId);
    }
    start(timeSec = -1.0) {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.start === "function") {
            nativeObject.start(timeSec);
            return;
        }
        this.callDirectTypedMethod("start", GODOT_TYPED_METHOD_IDS["Timer.start"], [timeSec]);
    }
    stop() {
        const nativeObject = this.getDirectNativeObject();
        if (typeof nativeObject?.stop === "function") {
            nativeObject.stop();
            return;
        }
        this.callDirectTypedMethod("stop", GODOT_TYPED_METHOD_IDS["Timer.stop"], []);
    }
}
Timer.typedClassId = GODOT_TYPED_CLASS_IDS.Timer;
