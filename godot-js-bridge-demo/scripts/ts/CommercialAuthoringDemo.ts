import { GodotBehaviour, InputEvent, gdclass, gdexport } from "godottsx/godot";

@gdclass({
  name: "CommercialAuthoringDemo",
  base: "Node",
  manifest: "res://../sample-game/commercial-ts-authoring/godottsx.bundle.json",
  runtime: "../../GodotTSXRuntime",
})
export class CommercialAuthoringDemo extends GodotBehaviour {
  @gdexport("number")
  speed = 0;

  @gdexport("boolean")
  enabled = false;

  _ready(): void {}
  _process(_delta: number): void {}
  _physics_process(_delta: number): void {}
  _input(_event: InputEvent): void {}
  _exit_tree(): void {}
}
