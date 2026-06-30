import { GodotBehaviour } from "jsbradge/godot";
import type { GodotObjectRef, GodotVariantInput } from "jsbradge/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    if (this.isPrescoreTrigger(trigger)) {
      if (this.prescore) {
        return;
      }
      JSGameManager.instance.recordPrescore(this.node);
      this.recordEvent("basketball-ts-prescore", {
        ball: this.node.toVariant(),
        trigger: trigger.toVariant(),
      });
      this.prescore = true;
    }
    if (this.prescore && this.isScoredTrigger(trigger)) {
      JSGameManager.instance.recordScore(this.node);
      this.recordEvent("basketball-ts-score", {
        ball: this.node.toVariant(),
        trigger: trigger.toVariant(),
      });
      this.prescore = false;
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
    const handle = String(trigger.handle);
    return handle === exactHandle || handle === nodeName || handle.endsWith(`/${nodeName}`) || handle.includes(`/${nodeName}/`);
  }

  protected recordEvent(type: string, detail?: GodotVariantInput): void {
    const context = JSGameManager.instance?.contextForEvents();
    if (context && typeof context.recordEvent === "function") {
      context.recordEvent(type, detail);
    }
  }
}

export { JSBallBehaviour };
