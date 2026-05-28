import { GodotJsBehaviour } from "./Base/base";
import {
  GodotBasketballContext,
  GodotVariantInput,
  GodotObjectHandle,
  GodotObjectRef,
  createDefaultBasketballContext,
  vector3,
  wrapGodotObject,
} from "./Base/godot";

class JSGameManager extends GodotJsBehaviour<GodotObjectRef> {
  public static instance: JSGameManager;

  protected pressed = 0;
  protected useTouch = false;
  protected currentBall: GodotObjectRef | null = null;
  protected context: GodotBasketballContext;

  constructor(mb: GodotObjectRef, context?: GodotBasketballContext) {
    super(mb);
    this.context = context ?? createDefaultBasketballContext(mb.bridge);
  }

  async Start(): Promise<void> {
    JSGameManager.instance = this;
    await this.spawnBall();
  }

  async Update(): Promise<void> {
    const expectPressTimeMax = 1000;
    const input = this.context.input;
    if (!this.pressed && (input.mouseDown || input.touchCount !== 0)) {
      this.pressed = this.context.now();
      this.useTouch = input.touchCount !== 0;
    }
    if (this.pressed && (this.useTouch ? input.touchCount === 0 : input.mouseUp)) {
      const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
      await this.shootBall(power);
      this.pressed = 0;
      this.useTouch = false;
    }
  }

  async shootBall(power: number): Promise<void> {
    if (!this.currentBall) {
      await this.spawnBall();
    }
    if (!this.currentBall) {
      throw new Error("Basketball currentBall is missing.");
    }
    const velocity = vector3(1 + 2 * power, 3 + 6 * power, 0);
    await this.currentBall.set("freeze", false);
    await this.currentBall.set("linear_velocity", velocity);
    this.recordEvent("basketball-ts-shot", {
      power,
      velocity,
      ball: this.currentBall.toVariant(),
    });
    this.context.setTimeout(() => {
      void this.spawnBall();
    }, 500);
    this.recordEvent("basketball-ts-respawn-scheduled", {
      delayMs: 500,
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
