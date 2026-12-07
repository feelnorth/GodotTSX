"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.wrapGodotObject = exports.vector3 = exports.behaviourToGodotVariant = exports.createGodotBehaviourContext = exports.createDefaultGodotBehaviourContext = exports.GodotObjectRef = exports.GodotJsBehaviourHost = exports.GodotBehaviourRegistry = exports.GodotBehaviour = exports.createMemoryTypedBindingBridge = exports.createGlobalTypedBindingBridge = exports.Vector4i = exports.Vector4 = exports.Vector3i = exports.Vector3 = exports.Vector2i = exports.Vector2 = exports.TypedGodotObject = exports.Transform3D = exports.Transform2D = exports.Rect2i = exports.Rect2 = exports.Quaternion = exports.Projection = exports.Plane = exports.GodotTypedApi = exports.Color = exports.Basis = exports.AABB = void 0;
require("./generated/godot.full.generated.js");
const godot_typed_api_js_1 = require("./godot-typed-api.js");
const behaviour_runtime_js_1 = require("./behaviour-runtime.js");
exports.AABB = godot_typed_api_js_1.AABB;
exports.Basis = godot_typed_api_js_1.Basis;
exports.Color = godot_typed_api_js_1.Color;
exports.GodotTypedApi = godot_typed_api_js_1.GodotTypedApi;
exports.Plane = godot_typed_api_js_1.Plane;
exports.Projection = godot_typed_api_js_1.Projection;
exports.Quaternion = godot_typed_api_js_1.Quaternion;
exports.Rect2 = godot_typed_api_js_1.Rect2;
exports.Rect2i = godot_typed_api_js_1.Rect2i;
exports.Transform2D = godot_typed_api_js_1.Transform2D;
exports.Transform3D = godot_typed_api_js_1.Transform3D;
exports.TypedGodotObject = godot_typed_api_js_1.TypedGodotObject;
exports.Vector2 = godot_typed_api_js_1.Vector2;
exports.Vector2i = godot_typed_api_js_1.Vector2i;
exports.Vector3 = godot_typed_api_js_1.Vector3;
exports.Vector3i = godot_typed_api_js_1.Vector3i;
exports.Vector4 = godot_typed_api_js_1.Vector4;
exports.Vector4i = godot_typed_api_js_1.Vector4i;
exports.createGlobalTypedBindingBridge = godot_typed_api_js_1.createGlobalTypedBindingBridge;
exports.createMemoryTypedBindingBridge = godot_typed_api_js_1.createMemoryTypedBindingBridge;
exports.GodotBehaviour = behaviour_runtime_js_1.GodotBehaviour;
exports.GodotBehaviourRegistry = behaviour_runtime_js_1.GodotBehaviourRegistry;
exports.GodotJsBehaviourHost = behaviour_runtime_js_1.GodotJsBehaviourHost;
exports.GodotObjectRef = behaviour_runtime_js_1.GodotObjectRef;
exports.createDefaultGodotBehaviourContext = behaviour_runtime_js_1.createDefaultGodotBehaviourContext;
exports.createGodotBehaviourContext = behaviour_runtime_js_1.createGodotBehaviourContext;
exports.behaviourToGodotVariant = behaviour_runtime_js_1.toGodotVariant;
exports.vector3 = behaviour_runtime_js_1.vector3;
exports.wrapGodotObject = behaviour_runtime_js_1.wrapGodotObject;
__exportStar(require("./generated/godot.full.public.js"), exports);
__exportStar(require("./godot-typed-api.js"), exports);
__exportStar(require("./godot-variant-types.js"), exports);
__exportStar(require("./godot-native-containers.js"), exports);
__exportStar(require("./godot-runtime-context.js"), exports);
__exportStar(require("./worker-runtime.js"), exports);
__exportStar(require("./async-module-loader.js"), exports);
__exportStar(require("./generated/godot.typed.ids.js"), exports);
__exportStar(require("./generated/godot.typed.generated.js"), exports);
