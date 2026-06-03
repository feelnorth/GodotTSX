import {
  GodotBehaviour,
  GodotBasketballContext,
  GodotVariantInput,
  GodotObjectHandle,
  GodotObjectRef,
  createGodotBehaviourContext,
  vector3,
  wrapGodotObject,
} from "./Base/godot";

const godotMouseButtonLeft = 1;

class JSGameManager extends GodotBehaviour<GodotObjectRef> {
  public static instance: JSGameManager;

  protected pressed = 0;
  protected useTouch = false;
  protected currentBall: GodotObjectRef | null = null;
  protected shotSequence = 0;

  constructor(mb: GodotObjectRef, context?: GodotBasketballContext) {
    super(mb, createGodotBehaviourContext(mb.bridge, context));
  }

  async Start(): Promise<void> {
    JSGameManager.instance = this;
    await this.spawnBall();
  }

  async Update(): Promise<void> {
    const expectPressTimeMax = 1000;
    const input = this.context.CS.Input;
    const contacts = await input.getTouchCount();
    const primaryDown = await input.GetMouseButtonDown(godotMouseButtonLeft);
    if (!this.pressed && (primaryDown || contacts !== 0)) {
      this.pressed = this.context.now();
      this.useTouch = contacts !== 0;
    }
    const primaryUp = await input.GetMouseButtonUp(godotMouseButtonLeft);
    if (this.pressed && (this.useTouch ? contacts === 0 : primaryUp)) {
      const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
      await this.shootBall(power);
      this.pressed = 0;
      this.useTouch = false;
    }
  }

  async shootBall(power: number): Promise<void> {
    if (!this.currentBall) {
      this.recordEvent("basketball-ts-shot-skipped", {
        reason: "no-ready-ball",
      });
      return;
    }
    const shotBall = this.currentBall;
    const shotId = ++this.shotSequence;
    this.currentBall = null;
    const velocity = await this._mb.call<ReturnType<typeof vector3>>("get_shot_velocity", [power]);
    await shotBall.set("freeze", false);
    await shotBall.set("linear_velocity", velocity);
    this.recordEvent("basketball-ts-shot", {
      power,
      velocity,
      ball: shotBall.toVariant(),
    });
    this.context.setTimeout(() => {
      if (this.shotSequence === shotId && this.currentBall === null) {
        void this.spawnBall();
      } else {
        this.recordEvent("basketball-ts-stale-respawn-skipped", {
          shotId,
          shotBall: shotBall.toVariant(),
          currentBall: this.currentBall?.toVariant(),
        });
      }
    }, 500);
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
      shotId,
      ball: shotBall.toVariant(),
    });
  }

  async spawnBall(): Promise<void> {
    const ball = await this._mb.call<GodotObjectHandle>("spawn_ball", []);
    this.currentBall = wrapGodotObject(this.context.bridge, ball);
    await this.currentBall.set("freeze", true);
    this.recordEvent("basketball-ts-ball-spawned", {
      ball: this.currentBall.toVariant(),
    });
  }

  contextForEvents(): GodotBasketballContext {
    return this.context;
  }

  protected recordEvent(type: string, detail?: GodotVariantInput): void {
    if (typeof this.context.recordEvent === "function") {
      this.context.recordEvent(type, detail);
    }
  }
}

export { JSGameManager };
