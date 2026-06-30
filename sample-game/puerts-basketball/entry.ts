import { JSBallBehaviour as JSBallBehaviourClass } from "./JSBallBehaviour";
import { JSGameManager as JSGameManagerClass } from "./JSGameManager";
import {
  GodotBehaviourContext,
  GodotBridge,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
} from "jsbradge/godot";

const registry = new GodotBehaviourRegistry()
  .register("JSBallBehaviour", JSBallBehaviourClass)
  .register("JSGameManager", JSGameManagerClass);

const factories = registry.factories;
const JSBallBehaviour = factories.JSBallBehaviour;
const JSGameManager = factories.JSGameManager;

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBehaviourContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(factories, bridge, context);
}

export {
  createGodotJsBehaviourHost,
  factories,
  JSBallBehaviour,
  JSGameManager,
};
