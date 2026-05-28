import { JSBallBehaviour as JSBallBehaviourClass } from "./JSBallBehaviour";
import { JSGameManager as JSGameManagerClass } from "./JSGameManager";
import {
  GodotBasketballContext,
  GodotBridge,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
} from "./Base/godot";

const registry = new GodotBehaviourRegistry()
  .register("JSBallBehaviour", JSBallBehaviourClass)
  .register("JSGameManager", JSGameManagerClass);

const factories = registry.factories;
const JSBallBehaviour = factories.JSBallBehaviour;
const JSGameManager = factories.JSGameManager;

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBasketballContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(factories, bridge, context);
}

export {
  createGodotJsBehaviourHost,
  factories,
  JSBallBehaviour,
  JSGameManager,
};
