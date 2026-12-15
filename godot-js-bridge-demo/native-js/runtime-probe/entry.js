"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProbeController = exports.ProbeBody = exports.factories = void 0;
exports.createGodotJsBehaviourHost = createGodotJsBehaviourHost;
const ProbeBody_1 = require("./ProbeBody");
const ProbeController_1 = require("./ProbeController");
const godot_1 = require("godottsx/godot");
const registry = new godot_1.GodotBehaviourRegistry()
    .register("ProbeBody", ProbeBody_1.ProbeBody)
    .register("ProbeController", ProbeController_1.ProbeController);
const factories = registry.factories;
exports.factories = factories;
const ProbeBody = factories.ProbeBody;
exports.ProbeBody = ProbeBody;
const ProbeController = factories.ProbeController;
exports.ProbeController = ProbeController;
function createGodotJsBehaviourHost(context) {
    return new godot_1.GodotJsBehaviourHost(factories, context);
}
