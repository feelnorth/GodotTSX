import { GodotBehaviour, GodotObjectRef, GodotTypedApi, Node } from "godottsx/godot";
import type { GodotVariantInput, NativeTypedGodotObject } from "godottsx/godot";
import { JSGameManager } from "./JSGameManager";

class JSBallBehaviour extends GodotBehaviour<GodotObjectRef> {
  protected prescore = false;

  _ready(): void {
    const api = new GodotTypedApi(this.context.typedBridge);
    const ball = api.wrapObject(Node, this.node.nativeObject);
    const ballId = ball.getInstanceId();
    for (const areaName of ["PrescoreTrigger", "ScoredTrigger"]) {
      const area = ball.getNode("../../" + areaName);
      const trigger = new GodotObjectRef(api.unwrapObject(area));
      this.listenSignal(trigger, "body_entered", (body: NativeTypedGodotObject) => {
        if (body.getInstanceId?.() === ballId) {
          this.onBallEnteredArea(areaName, trigger);
        }
      });
    }
  }

  private onBallEnteredArea(areaName: string, trigger: GodotObjectRef): void {
    const manager = JSGameManager.instance;
    if (manager === null) {
      return;
    }
    if (areaName === "PrescoreTrigger") {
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
    if (this.prescore && areaName === "ScoredTrigger") {
      manager.recordScore(this.node);
      this.recordEvent("basketball-ts-score", {
        ball: this.objectEventRef(this.node),
        trigger: this.objectEventRef(trigger),
      });
      this.prescore = false;
    }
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
