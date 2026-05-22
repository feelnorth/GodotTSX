import { GodotJsBehaviour } from "./Base/base";
import type { GodotObjectRef } from "./Base/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotJsBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    const state = await JSGameManager.instance._mb.call<{ readonly score?: number }>("get_game_state", []);
    if (trigger.className === "Area3D" && state.score === 0) {
      this.prescore = true;
    }
    if (this.prescore && trigger.className === "Area3D" && state.score && state.score > 0) {
      console.log("score");
    }
  }
}

export { JSBallBehaviour };
