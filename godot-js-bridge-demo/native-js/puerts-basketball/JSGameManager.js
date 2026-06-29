"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSGameManager = void 0;
const godot_1 = require("./Base/godot");
const godotMouseButtonLeft = 1;
const basketballBallScenePath = "res://scenes/basketball/basketball_ball.tscn";
class JSGameManager extends godot_1.GodotBehaviour {
    constructor(mb, context) {
        super(mb, (0, godot_1.createGodotBehaviourContext)(mb.bridge, context));
        this.pressed = 0;
        this.useTouch = false;
        this.currentBall = null;
        this.currentScoringBall = null;
        this.spawningBall = null;
        this.shotSequence = 0;
        this.spawnedBallSequence = 0;
        this.score = 0;
        this.prescoreBallHandles = new Set();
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
            if (!this.currentScoringBall) {
                await this.spawnBall();
            }
            return;
        }
        const shotBall = this.currentBall;
        const shotId = ++this.shotSequence;
        this.currentBall = null;
        this.currentScoringBall = shotBall;
        const velocity = await this.getShotVelocity(power);
        await shotBall.set("freeze", false);
        await shotBall.set("linear_velocity", (0, godot_1.vector3)(0, 0, 0));
        await shotBall.call("apply_central_impulse", [velocity]);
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
        if (this.currentBall) {
            return;
        }
        if (this.spawningBall) {
            await this.spawningBall;
            return;
        }
        this.spawningBall = this.createBall();
        try {
            await this.spawningBall;
        }
        finally {
            this.spawningBall = null;
        }
    }
    async createBall() {
        const loadedScene = await this.context.CS.ResourceLoader.call("load", [
            basketballBallScenePath,
            "PackedScene",
        ]);
        const packedScene = (0, godot_1.wrapGodotObject)(this.context.bridge, loadedScene).asClass("PackedScene");
        const ballNode = await packedScene.call("instantiate", []);
        const ball = (0, godot_1.wrapGodotObject)(this.context.bridge, ballNode).asClass("RigidBody3D");
        const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
        await ball.set("name", ballHandle);
        await this._mb.call("add_child", [ball]);
        const spawnPoint = await this._mb.call("get_node", ["../BallSpawnPoint"]);
        const spawnPosition = await (0, godot_1.wrapGodotObject)(this.context.bridge, spawnPoint).asClass("Node3D").get("position");
        await ball.set("position", spawnPosition);
        this.currentBall = ball;
        await this.currentBall.set("freeze", true);
        await this.currentBall.set("mass", 1.0);
        this.recordEvent("basketball-ts-ball-spawned", {
            ball: this.currentBall.toVariant(),
        });
    }
    async getShotVelocity(power) {
        const clampedPower = Math.max(0, Math.min(1, power));
        const horizontalSpeed = 1.0 + 2.0 * clampedPower;
        const verticalSpeed = 3.0 + 6.0 * clampedPower;
        const spawnPoint = await this._mb.call("get_node", ["../BallSpawnPoint"]);
        const scoredTrigger = await this._mb.call("get_node", ["../ScoredTrigger"]);
        const spawnPosition = await (0, godot_1.wrapGodotObject)(this.context.bridge, spawnPoint).asClass("Node3D").get("position");
        const targetPosition = await (0, godot_1.wrapGodotObject)(this.context.bridge, scoredTrigger).asClass("Node3D").get("position");
        const deltaX = targetPosition.x - spawnPosition.x;
        const deltaZ = targetPosition.z - spawnPosition.z;
        const horizontalLength = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);
        const directionX = horizontalLength > 0.0001 ? deltaX / horizontalLength : 1.0;
        const directionZ = horizontalLength > 0.0001 ? deltaZ / horizontalLength : 0.0;
        return (0, godot_1.vector3)(directionX * horizontalSpeed, verticalSpeed, directionZ * horizontalSpeed);
    }
    recordPrescore(ball) {
        this.prescoreBallHandles.add(String(ball.handle));
        this.recordEvent("basketball-ts-prescore-recorded", {
            ball: ball.toVariant(),
        });
    }
    recordScore(ball) {
        const handle = String(ball.handle);
        if (!this.prescoreBallHandles.has(handle)) {
            return;
        }
        this.prescoreBallHandles.delete(handle);
        this.score += 1;
        if (this.currentScoringBall && String(this.currentScoringBall.handle) === handle) {
            this.currentScoringBall = null;
        }
        this.recordEvent("basketball-ts-score-recorded", {
            score: this.score,
            ball: ball.toVariant(),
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
