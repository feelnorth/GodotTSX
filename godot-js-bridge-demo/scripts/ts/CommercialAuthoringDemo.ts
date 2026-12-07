import { gdclass, gdexport } from "godottsx/godot";

@gdclass({
  name: "CommercialAuthoringDemo",
  base: "Node",
  manifest: "res://../sample-game/commercial-ts-authoring/godottsx.bundle.json",
  runtime: "../../GodotTSXRuntime",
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
