import { GodotBehaviour, gdclass } from "godottsx/godot";

@gdclass({ name: "EditorPlayerController", base: "Node" })
export class EditorPlayerController extends GodotBehaviour {
  _ready() {
    return { event: "ready" };
  }

  _process(delta: number) {
    return { event: "process", delta };
  }
}
