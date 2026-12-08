import { GodotBehaviour, gdclass, gdexport, gdtool, Vector2, Color } from "godottsx/godot";

@gdclass({ name: "PlayerController", base: "Node2D" })
export class PlayerController extends GodotBehaviour {
  @gdexport({ type: "float", min: 0, max: 1000, step: 5 })
  speed = 180;

  @gdexport("Vector2")
  offset = new Vector2(0, 0);

  @gdexport("Color")
  tint = new Color(1, 1, 1, 1);

  _ready(): void {
    console.log("[PlayerController] _ready");
  }

  _process(delta: number): void {
    void delta;
  }
}
