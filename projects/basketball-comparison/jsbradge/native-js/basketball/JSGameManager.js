"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSGameManager = void 0;
const godot_1 = require("jsbradge/godot");
const godotMouseButtonLeft = 1;
const basketballBallScenePath = "res://scenes/basketball/basketball_ball.tscn";
class JSGameManager extends godot_1.GodotBehaviour {
    constructor(node, context) {
        super(node, context);
        this.currentBall = null;
        this.currentScoringBall = null;
        this.pressed = 0;
        this.useTouch = false;
        this.spawningBall = null;
        this.shotSequence = 0;
        this.spawnedBallSequence = 0;
        this.score = 0;
        this.prescoreBalls = new Set();
        this.typedApi = new godot_1.GodotTypedApi(context.typedBridge);
        this.root = this.typedApi.wrapObject(godot_1.Node3D, node.nativeObject);
    }
    async Start() {
        JSGameManager.instance = this;
        await this.spawnBall();
    }
    OnExitTree() {
        this.recordEvent("basketball-ts-manager-exit-tree", {
            ball: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
        });
    }
    OnDestroy() {
        this.recordEvent("basketball-ts-manager-destroyed", {
            ball: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
        });
        if (JSGameManager.instance === this) {
            JSGameManager.instance = null;
        }
        this.currentBall = null;
        this.currentScoringBall = null;
        this.prescoreBalls.clear();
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
        shotBall.freeze = false;
        shotBall.linearVelocity = new godot_1.Vector3(0, 0, 0);
        shotBall.applyCentralImpulse(velocity);
        this.recordEvent("basketball-ts-shot", {
            power,
            velocity: velocity.toGodotVariant(),
            ball: this.ballEventRef(shotBall),
        });
        this.context.setTimeout(() => {
            if (this.shotSequence === shotId && this.currentBall === null) {
                void this.spawnBall();
            }
            else {
                this.recordEvent("basketball-ts-stale-respawn-skipped", {
                    shotId,
                    shotBall: this.ballEventRef(shotBall),
                    currentBall: this.currentBall === null ? null : this.ballEventRef(this.currentBall),
                });
            }
        }, 500);
        this.recordEvent("basketball-ts-respawn-scheduled", {
            delayMs: 500,
            shotId,
            ball: this.ballEventRef(shotBall),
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
        const loadedScene = godot_1.ResourceLoader.load(basketballBallScenePath, "PackedScene");
        const packedScene = this.typedApi.wrapObject(godot_1.PackedScene, loadedScene);
        const ballNode = packedScene.instantiate();
        const ball = this.typedApi.wrapObject(godot_1.RigidBody3D, ballNode);
        const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
        ball.name = ballHandle;
        this.root.addChild(ball);
        const spawnPoint = this.asNode3D(this.root.getNode("../BallSpawnPoint"));
        ball.position = this.toVector3(spawnPoint.position);
        this.currentBall = ball;
        this.currentBall.freeze = true;
        this.currentBall.mass = 1.0;
        this.recordEvent("basketball-ts-ball-spawned", {
            ball: this.ballEventRef(this.currentBall),
        });
    }
    async getShotVelocity(power) {
        const clampedPower = Math.max(0, Math.min(1, power));
        const horizontalSpeed = 1.0 + 2.0 * clampedPower;
        const verticalSpeed = 3.0 + 6.0 * clampedPower;
        const spawnPosition = this.toVector3(this.asNode3D(this.root.getNode("../BallSpawnPoint")).position);
        const targetPosition = this.toVector3(this.asNode3D(this.root.getNode("../ScoredTrigger")).position);
        const deltaX = targetPosition.x - spawnPosition.x;
        const deltaZ = targetPosition.z - spawnPosition.z;
        const horizontalLength = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);
        const directionX = horizontalLength > 0.0001 ? deltaX / horizontalLength : 1.0;
        const directionZ = horizontalLength > 0.0001 ? deltaZ / horizontalLength : 0.0;
        return new godot_1.Vector3(directionX * horizontalSpeed, verticalSpeed, directionZ * horizontalSpeed);
    }
    recordPrescore(ball) {
        this.prescoreBalls.add(ball.nativeObject);
        this.recordEvent("basketball-ts-prescore-recorded", {
            ball: ball.toVariant(),
        });
    }
    recordScore(ball) {
        const nativeObject = ball.nativeObject;
        if (!this.prescoreBalls.has(nativeObject)) {
            return;
        }
        this.prescoreBalls.delete(nativeObject);
        this.score += 1;
        if (this.currentScoringBall !== null &&
            this.typedApi.unwrapObject(this.currentScoringBall) === nativeObject) {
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
    asNode3D(node) {
        return this.typedApi.wrapObject(godot_1.Node3D, node);
    }
    ballEventRef(ball) {
        return {
            name: ball.name,
            className: "RigidBody3D",
            typedClassId: ball.typedClassId,
        };
    }
    toVector3(value) {
        return value instanceof godot_1.Vector3 ? value : new godot_1.Vector3(value.x, value.y, value.z);
    }
}
exports.JSGameManager = JSGameManager;
JSGameManager.instance = null;
