import { gdclass, gdexport } from "jsbradge/godot";

@gdclass({
  name: "CommercialAuthoringDemo",
  base: "Node",
  manifest: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  runtime: "../../JsBradgeRuntime",
  lifecycle: ["start", "update", "physics_update", "input", "dispose"],
})
export class CommercialAuthoringDemo {
  @gdexport("number")
  speed = 0;

  @gdexport("boolean")
  enabled = false;

  start(_context: Record<string, unknown>) {}
  update(_context: Record<string, unknown>) {}
  physicsUpdate(_context: Record<string, unknown>) {}
  input(_context: Record<string, unknown>) {}
  dispose(_context: Record<string, unknown>) {}
}
