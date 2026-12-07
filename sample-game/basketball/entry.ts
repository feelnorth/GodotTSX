import { JSBallBehaviour as JSBallBehaviourClass } from "./JSBallBehaviour";
import { JSGameManager as JSGameManagerClass } from "./JSGameManager";
import {
  GodotBehaviourContextOptions,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
} from "godottsx/godot";

const registry = new GodotBehaviourRegistry()
  .register("JSBallBehaviour", JSBallBehaviourClass)
  .register("JSGameManager", JSGameManagerClass);

const factories = registry.factories;
const JSBallBehaviour = factories.JSBallBehaviour;
const JSGameManager = factories.JSGameManager;

function createGodotJsBehaviourHost(context?: GodotBehaviourContextOptions): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(factories, context);
}

export {
  createGodotJsBehaviourHost,
  factories,
  JSBallBehaviour,
  JSGameManager,
};
