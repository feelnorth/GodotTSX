import { GodotJsBehaviour } from "./Base/base";
import type { GodotObjectRef } from "./Base/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotJsBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    if (this.isPrescoreTrigger(trigger)) {
      this.prescore = true;
      await JSGameManager.instance._mb.call("record_prescore", [this._mb]);
    }
    if (this.prescore && this.isScoredTrigger(trigger)) {
      this.prescore = false;
      await JSGameManager.instance._mb.call("record_score", [this._mb]);
      console.log("得分");
    }
  }

  protected isPrescoreTrigger(trigger: GodotObjectRef): boolean {
    return trigger.handle === "prescore_trigger" || trigger.handle.includes("PrescoreTrigger");
  }

  protected isScoredTrigger(trigger: GodotObjectRef): boolean {
    return trigger.handle === "scored_trigger" || trigger.handle.includes("ScoredTrigger");
  }
}

export { JSBallBehaviour };
