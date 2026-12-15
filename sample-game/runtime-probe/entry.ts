import { ProbeBody as ProbeBodyClass } from "./ProbeBody";
import { ProbeController as ProbeControllerClass } from "./ProbeController";
import {
  GodotBehaviourContextOptions,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
} from "godottsx/godot";

const registry = new GodotBehaviourRegistry()
  .register("ProbeBody", ProbeBodyClass)
  .register("ProbeController", ProbeControllerClass);

const factories = registry.factories;
const ProbeBody = factories.ProbeBody;
const ProbeController = factories.ProbeController;

function createGodotJsBehaviourHost(context?: GodotBehaviourContextOptions): GodotJsBehaviourHost {
  return new GodotJsBehaviourHost(factories, context);
}

export {
  createGodotJsBehaviourHost,
  factories,
  ProbeBody,
  ProbeController,
};
