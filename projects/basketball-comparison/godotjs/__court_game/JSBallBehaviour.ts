import { GodotBehaviour } from "jsbradge/godot";
import type { GodotObjectRef, GodotVariantInput } from "jsbradge/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotBehaviour<GodotObjectRef> {
  protected prescore = false;

  async OnTriggerEnter(trigger: GodotObjectRef): Promise<void> {
    const manager = JSGameManager.instance;
    if (manager === null) {
      return;
    }
    if (await this.isPrescoreTrigger(trigger)) {
      if (this.prescore) {
        return;
      }
      manager.recordPrescore(this.node);
      this.recordEvent("basketball-ts-prescore", {
        ball: this.objectEventRef(this.node),
        trigger: this.objectEventRef(trigger),
      });
      this.prescore = true;
    }
    if (this.prescore && await this.isScoredTrigger(trigger)) {
      manager.recordScore(this.node);
      this.recordEvent("basketball-ts-score", {
        ball: this.objectEventRef(this.node),
        trigger: this.objectEventRef(trigger),
      });
      this.prescore = false;
    }
  }

  protected isPrescoreTrigger(trigger: GodotObjectRef): Promise<boolean> {
    return this.isAreaTrigger(trigger, "PrescoreTrigger");
  }

  protected isScoredTrigger(trigger: GodotObjectRef): Promise<boolean> {
    return this.isAreaTrigger(trigger, "ScoredTrigger");
  }

  protected async isAreaTrigger(trigger: GodotObjectRef, nodeName: string): Promise<boolean> {
    if (trigger.className !== "Area3D") {
      return false;
    }
    return await trigger.get<string>("name") === nodeName;
  }

  protected recordEvent(type: string, detail?: GodotVariantInput): void {
    const context = JSGameManager.instance?.contextForEvents();
    if (context && typeof context.recordEvent === "function") {
      context.recordEvent(type, detail);
    }
  }

  protected objectEventRef(value: GodotObjectRef): GodotVariantInput {
    const instanceId = value.nativeObject.getInstanceId?.();
    return {
      instanceId: instanceId === undefined ? "" : String(instanceId),
      className: value.className,
      typedClassId: value.typedClassId,
    };
  }
}

export { JSBallBehaviour };
