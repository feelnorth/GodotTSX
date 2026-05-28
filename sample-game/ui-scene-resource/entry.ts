import { JSUiSceneManager as JSUiSceneManagerClass } from "./JSUiSceneManager";
import {
  GodotBehaviourContext,
  GodotBridge,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
} from "./Base/godot";

const registry = new GodotBehaviourRegistry()
  .register("JSUiSceneManager", JSUiSceneManagerClass);

const factories = registry.factories;
const JSUiSceneManager = factories.JSUiSceneManager;

function createGodotJsBehaviourHost(bridge: GodotBridge, context?: GodotBehaviourContext): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(factories, bridge, context);
}

export {
  createGodotJsBehaviourHost,
  JSUiSceneManager,
};
