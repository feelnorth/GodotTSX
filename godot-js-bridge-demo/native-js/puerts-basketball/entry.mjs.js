"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSGameManager = exports.JSBallBehaviour = exports.factories = void 0;
exports.createGodotJsBehaviourHost = createGodotJsBehaviourHost;
const JSBallBehaviour_1 = require("./JSBallBehaviour");
const JSGameManager_1 = require("./JSGameManager");
const godot_1 = require("./jsbradge/godot");
const registry = new godot_1.GodotBehaviourRegistry()
    .register("JSBallBehaviour", JSBallBehaviour_1.JSBallBehaviour)
    .register("JSGameManager", JSGameManager_1.JSGameManager);
const factories = registry.factories;
exports.factories = factories;
const JSBallBehaviour = factories.JSBallBehaviour;
exports.JSBallBehaviour = JSBallBehaviour;
const JSGameManager = factories.JSGameManager;
exports.JSGameManager = JSGameManager;
function createGodotJsBehaviourHost(bridge, context) {
    return new godot_1.GodotJsBehaviourHost(factories, bridge, context);
}
