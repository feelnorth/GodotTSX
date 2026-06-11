"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSGameManager = void 0;
const godot_1 = require("./Base/godot");
const godotMouseButtonLeft = 1;
class JSGameManager extends godot_1.GodotBehaviour {
    constructor(mb, context) {
        super(mb, (0, godot_1.createGodotBehaviourContext)(mb.bridge, context));
        this.pressed = 0;
        this.useTouch = false;
        this.currentBall = null;
        this.shotSequence = 0;
    }
    async Start() {
        JSGameManager.instance = this;
        await this.spawnBall();
    }
    async Update() {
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
    async shootBall(power) {
        if (!this.currentBall) {
            this.recordEvent("basketball-ts-shot-skipped", {
                reason: "no-ready-ball",
            });
            return;
        }
        const shotBall = this.currentBall;
        const shotId = ++this.shotSequence;
        this.currentBall = null;
        const velocity = await this._mb.call("get_shot_velocity", [power]);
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
            }
            else {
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
    async spawnBall() {
        const ball = await this._mb.call("spawn_ball", []);
        this.currentBall = (0, godot_1.wrapGodotObject)(this.context.bridge, ball);
        await this.currentBall.set("freeze", true);
        this.recordEvent("basketball-ts-ball-spawned", {
            ball: this.currentBall.toVariant(),
        });
    }
    contextForEvents() {
        return this.context;
    }
    recordEvent(type, detail) {
        if (typeof this.context.recordEvent === "function") {
            this.context.recordEvent(type, detail);
        }
    }
}
exports.JSGameManager = JSGameManager;
