"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.GODOT_TYPED_SIGNAL_IDS = exports.GODOT_TYPED_PROPERTY_IDS = exports.GODOT_TYPED_METHOD_IDS = exports.GODOT_TYPED_CLASS_IDS = void 0;
exports.GODOT_TYPED_CLASS_IDS = {
    Object: 1000,
    Node: 1001,
    Node3D: 1002,
    RigidBody3D: 1003,
    Resource: 1004,
    PackedScene: 1005,
    ResourceLoader: 1006,
};
exports.GODOT_TYPED_METHOD_IDS = {
    "Object.get_instance_id": 3000,
    "RigidBody3D.apply_central_impulse": 3001,
    "Node.get_node": 3002,
    "Node.add_child": 3003,
    "Node.remove_child": 3004,
    "Node.queue_free": 3005,
    "PackedScene.instantiate": 3006,
    "ResourceLoader.load": 3007,
    "ResourceLoader.exists": 3008
};
exports.GODOT_TYPED_PROPERTY_IDS = {
    "Node3D.position": 4001,
    "RigidBody3D.mass": 4002,
    "RigidBody3D.freeze": 4003,
    "RigidBody3D.linear_velocity": 4004,
    "Node.name": 4005,
    "Resource.resource_path": 4006
};
exports.GODOT_TYPED_SIGNAL_IDS = {
    "Node.ready": 5000,
    "Node.tree_exited": 5001,
    "RigidBody3D.body_entered": 5002
};
