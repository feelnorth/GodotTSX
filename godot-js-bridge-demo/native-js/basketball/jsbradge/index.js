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
exports.wrapGodotObject = exports.vector3 = exports.behaviourToGodotVariant = exports.createGodotBehaviourContext = exports.createDefaultGodotBehaviourContext = exports.GodotObjectRef = exports.GodotJsBehaviourHost = exports.GodotBehaviourRegistry = exports.GodotBehaviour = exports.Vector4i = exports.Vector4 = exports.Vector3i = exports.Vector2i = exports.Transform3D = exports.Transform2D = exports.Rect2i = exports.Rect2 = exports.Quaternion = exports.Projection = exports.Plane = exports.Basis = exports.AABB = void 0;
require("./generated/godot.full.generated.js");
__exportStar(require("./generated/godot.full.public.js"), exports);
__exportStar(require("./godot-typed-api.js"), exports);
__exportStar(require("./godot-variant-types.js"), exports);
__exportStar(require("./godot-native-containers.js"), exports);
var godot_typed_api_js_1 = require("./godot-typed-api.js");
globalThis.Object.defineProperty(exports, "AABB", { enumerable: true, get: function () { return godot_typed_api_js_1.AABB; } });
globalThis.Object.defineProperty(exports, "Basis", { enumerable: true, get: function () { return godot_typed_api_js_1.Basis; } });
globalThis.Object.defineProperty(exports, "Plane", { enumerable: true, get: function () { return godot_typed_api_js_1.Plane; } });
globalThis.Object.defineProperty(exports, "Projection", { enumerable: true, get: function () { return godot_typed_api_js_1.Projection; } });
globalThis.Object.defineProperty(exports, "Quaternion", { enumerable: true, get: function () { return godot_typed_api_js_1.Quaternion; } });
globalThis.Object.defineProperty(exports, "Rect2", { enumerable: true, get: function () { return godot_typed_api_js_1.Rect2; } });
globalThis.Object.defineProperty(exports, "Rect2i", { enumerable: true, get: function () { return godot_typed_api_js_1.Rect2i; } });
globalThis.Object.defineProperty(exports, "Transform2D", { enumerable: true, get: function () { return godot_typed_api_js_1.Transform2D; } });
globalThis.Object.defineProperty(exports, "Transform3D", { enumerable: true, get: function () { return godot_typed_api_js_1.Transform3D; } });
globalThis.Object.defineProperty(exports, "Vector2i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector2i; } });
globalThis.Object.defineProperty(exports, "Vector3i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector3i; } });
globalThis.Object.defineProperty(exports, "Vector4", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector4; } });
globalThis.Object.defineProperty(exports, "Vector4i", { enumerable: true, get: function () { return godot_typed_api_js_1.Vector4i; } });
__exportStar(require("./godot-runtime-context.js"), exports);
__exportStar(require("./worker-runtime.js"), exports);
__exportStar(require("./async-module-loader.js"), exports);
__exportStar(require("./generated/godot.typed.ids.js"), exports);
__exportStar(require("./generated/godot.typed.generated.js"), exports);
var behaviour_runtime_js_1 = require("./behaviour-runtime.js");
globalThis.Object.defineProperty(exports, "GodotBehaviour", { enumerable: true, get: function () { return behaviour_runtime_js_1.GodotBehaviour; } });
globalThis.Object.defineProperty(exports, "GodotBehaviourRegistry", { enumerable: true, get: function () { return behaviour_runtime_js_1.GodotBehaviourRegistry; } });
globalThis.Object.defineProperty(exports, "GodotJsBehaviourHost", { enumerable: true, get: function () { return behaviour_runtime_js_1.GodotJsBehaviourHost; } });
globalThis.Object.defineProperty(exports, "GodotObjectRef", { enumerable: true, get: function () { return behaviour_runtime_js_1.GodotObjectRef; } });
globalThis.Object.defineProperty(exports, "createDefaultGodotBehaviourContext", { enumerable: true, get: function () { return behaviour_runtime_js_1.createDefaultGodotBehaviourContext; } });
globalThis.Object.defineProperty(exports, "createGodotBehaviourContext", { enumerable: true, get: function () { return behaviour_runtime_js_1.createGodotBehaviourContext; } });
globalThis.Object.defineProperty(exports, "behaviourToGodotVariant", { enumerable: true, get: function () { return behaviour_runtime_js_1.toGodotVariant; } });
globalThis.Object.defineProperty(exports, "vector3", { enumerable: true, get: function () { return behaviour_runtime_js_1.vector3; } });
globalThis.Object.defineProperty(exports, "wrapGodotObject", { enumerable: true, get: function () { return behaviour_runtime_js_1.wrapGodotObject; } });
