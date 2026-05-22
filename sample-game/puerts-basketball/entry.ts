import { JSBallBehaviour } from "./JSBallBehaviour";
import { JSGameManager } from "./JSGameManager";
import {
  GodotBasketballContext,
  GodotBridge,
  GodotJsBehaviourHost,
} from "./Base/godot";

function makeFactory<TArgs extends readonly unknown[], TValue>(cls: new (...args: TArgs) => TValue) {
  return function create(...args: TArgs): TValue {
    return new cls(...args);
  };
}

const JSBallBehaviourFactory = makeFactory(JSBallBehaviour);
const JSGameManagerFactory = makeFactory(JSGameManager);

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBasketballContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost({
    JSBallBehaviour: JSBallBehaviourFactory,
    JSGameManager: JSGameManagerFactory,
  }, bridge, context);
}

export {
  createGodotJsBehaviourHost,
  JSBallBehaviourFactory as JSBallBehaviour,
  JSGameManagerFactory as JSGameManager,
};
