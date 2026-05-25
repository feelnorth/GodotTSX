import { GodotJsBehaviour } from "./Base/base";
import type { GodotObjectRef } from "./Base/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotJsBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    if (this.isPrescoreTrigger(trigger)) {
      if (this.prescore) {
        return;
      }
      await JSGameManager.instance._mb.call("record_prescore", [this._mb]);
      this.prescore = true;
    }
    if (this.prescore && this.isScoredTrigger(trigger)) {
      await JSGameManager.instance._mb.call("record_score", [this._mb]);
      this.prescore = false;
      console.log("score");
    }
  }

  protected isPrescoreTrigger(trigger: GodotObjectRef): boolean {
    return this.isAreaTriggerHandle(trigger, "prescore_trigger", "PrescoreTrigger");
  }

  protected isScoredTrigger(trigger: GodotObjectRef): boolean {
    return this.isAreaTriggerHandle(trigger, "scored_trigger", "ScoredTrigger");
  }

  protected isAreaTriggerHandle(trigger: GodotObjectRef, exactHandle: string, nodeName: string): boolean {
    if (trigger.className !== "Area3D") {
      return false;
    }
    const handle = trigger.handle;
    return handle === exactHandle || handle === nodeName || handle.endsWith(`/${nodeName}`) || handle.includes(`/${nodeName}/`);
  }
}

export { JSBallBehaviour };
