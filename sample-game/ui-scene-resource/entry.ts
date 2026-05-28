import { JSUiSceneManager } from "./JSUiSceneManager";
import {
  GodotBehaviourContext,
  GodotBridge,
  GodotJsBehaviourHost,
} from "./Base/godot";

function makeFactory<TArgs extends readonly unknown[], TValue>(cls: new (...args: TArgs) => TValue) {
  return function create(...args: TArgs): TValue {
    return new cls(...args);
  };
}

const JSUiSceneManagerFactory = makeFactory(JSUiSceneManager);

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBehaviourContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost({
    JSUiSceneManager: JSUiSceneManagerFactory,
  }, bridge, context);
}

export {
  createGodotJsBehaviourHost,
  JSUiSceneManagerFactory as JSUiSceneManager,
};
