"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSGameManager = void 0;
const godot_1 = require("godottsx/godot");
const godotMouseButtonLeft = 1;
const basketballBallScenePath = "res://scenes/basketball/basketball_ball.tscn";
const basketballBallName = /^basketball_ball_(\d+)$/;
const ZERO_VECTOR3 = new godot_1.Vector3(0, 0, 0);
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
        this.readyBallEvent = null;
        this.resumeRespawn = false;
        this.cachedBallScene = null;
        this.cachedSpawnPosition = null;
        this.cachedTargetPosition = null;
        this.typedApi = new godot_1.GodotTypedApi(context.typedBridge);
        this.root = this.typedApi.wrapObject(godot_1.Node3D, node.nativeObject);
    }
    async _ready() {
        JSGameManager.instance = this;
        await this.spawnBall();
    }
    OnReload() {
        JSGameManager.instance = this;
        this.cachedBallScene = null;
        this.cachedSpawnPosition = null;
        this.cachedTargetPosition = null;
        let newestReady = 0;
        const childCount = Number(this.root.getChildCount());
        for (let index = 0; index < childCount; index += 1) {
            const child = this.root.getChild(index);
            const name = basketballBallName.exec(child.name);
            if (!name || !child.isClass("RigidBody3D"))
                continue;
            const sequence = Number(name[1]);
            this.spawnedBallSequence = Math.max(this.spawnedBallSequence, sequence);
            const ball = this.typedApi.wrapObject(godot_1.RigidBody3D, child);
            if (ball.freeze && sequence > newestReady) {
                newestReady = sequence;
                this.currentBall = ball;
                this.readyBallEvent = this.ballEventRef(ball);
            }
        }
        this.resumeRespawn = this.currentBall === null;
    }
    _exit_tree() {
        this.pressed = 0;
        this.useTouch = false;
        this.resumeRespawn = this.currentBall === null;
        this.recordEvent("basketball-ts-manager-exit-tree", {
            ball: this.readyBallEvent,
        });
    }
    _notification(what) {
        if (what !== godot_1.NOTIFICATION_PREDELETE)
            return;
        const ball = this.readyBallEvent;
        if (JSGameManager.instance === this) {
            JSGameManager.instance = null;
        }
        this.currentBall = null;
        this.currentScoringBall = null;
        this.prescoreBalls.clear();
        this.readyBallEvent = null;
        this.cachedBallScene = null;
        this.cachedSpawnPosition = null;
        this.cachedTargetPosition = null;
        this.recordEvent("basketball-ts-manager-destroyed", { ball });
    }
    _process() {
        if (this.resumeRespawn && this.root.isInsideTree()) {
            this.resumeRespawn = false;
            this.scheduleRespawn(this.shotSequence, null);
        }
        const expectPressTimeMax = 1000;
        const input = this.context.CS.Input;
        const contacts = typeof input.getTouchCountSync === "function" ? input.getTouchCountSync() : 0;
        const primaryDown = typeof input.isMouseButtonDownSync === "function"
            ? input.isMouseButtonDownSync(godotMouseButtonLeft)
            : false;
        if (!this.pressed && (primaryDown || contacts !== 0)) {
            this.pressed = this.context.now();
            this.useTouch = contacts !== 0;
        }
        const primaryUp = typeof input.isMouseButtonUpSync === "function"
            ? input.isMouseButtonUpSync(godotMouseButtonLeft)
            : false;
        if (this.pressed && (this.useTouch ? contacts === 0 : primaryUp)) {
            const power = Math.min(expectPressTimeMax, this.context.now() - this.pressed) / expectPressTimeMax;
            this.pressed = 0;
            this.useTouch = false;
            void this.shootBall(power);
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
        const shotBallEvent = this.readyBallEvent ?? this.ballEventRef(shotBall);
        const shotId = ++this.shotSequence;
        this.currentBall = null;
        this.readyBallEvent = null;
        this.currentScoringBall = shotBall;
        const velocity = await this.getShotVelocity(power);
        shotBall.freeze = false;
        shotBall.linearVelocity = ZERO_VECTOR3;
        shotBall.applyCentralImpulse(velocity);
        this.recordEvent("basketball-ts-shot", {
            power,
            velocity: velocity.toGodotVariant(),
            ball: shotBallEvent,
        });
        this.scheduleRespawn(shotId, shotBallEvent);
    }
    scheduleRespawn(shotId, shotBall) {
        this.context.setTimeout(() => {
            if (this.shotSequence === shotId && this.currentBall === null) {
                void this.spawnBall();
            }
            else {
                this.recordEvent("basketball-ts-stale-respawn-skipped", {
                    shotId,
                    shotBall,
                    currentBall: this.readyBallEvent,
                });
            }
        }, 500);
        this.recordEvent("basketball-ts-respawn-scheduled", {
            delayMs: 500,
            shotId,
            ball: shotBall,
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
        let packedScene = this.cachedBallScene;
        if (packedScene === null) {
            const loadedScene = godot_1.ResourceLoader.load(basketballBallScenePath, "PackedScene");
            packedScene = this.typedApi.wrapObject(godot_1.PackedScene, loadedScene);
            this.cachedBallScene = packedScene;
        }
        const ballNode = packedScene.instantiate();
        const ball = this.typedApi.wrapObject(godot_1.RigidBody3D, ballNode);
        const ballHandle = `basketball_ball_${++this.spawnedBallSequence}`;
        ball.name = ballHandle;
        this.root.addChild(ball);
        ball.position = this.getSpawnPosition();
        this.currentBall = ball;
        this.currentBall.freeze = true;
        this.currentBall.mass = 1.0;
        this.readyBallEvent = this.ballEventRef(ball);
        this.recordEvent("basketball-ts-ball-spawned", {
            ball: this.readyBallEvent,
        });
    }
    async getShotVelocity(power) {
        const clampedPower = Math.max(0, Math.min(1, power));
        const horizontalSpeed = 1.0 + 2.0 * clampedPower;
        const verticalSpeed = 3.0 + 6.0 * clampedPower;
        const spawnPosition = this.getSpawnPosition();
        const targetPosition = this.getTargetPosition();
        const deltaX = targetPosition.x - spawnPosition.x;
        const deltaZ = targetPosition.z - spawnPosition.z;
        const horizontalLength = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);
        const directionX = horizontalLength > 0.0001 ? deltaX / horizontalLength : 1.0;
        const directionZ = horizontalLength > 0.0001 ? deltaZ / horizontalLength : 0.0;
        return new godot_1.Vector3(directionX * horizontalSpeed, verticalSpeed, directionZ * horizontalSpeed);
    }
    getSpawnPosition() {
        if (this.cachedSpawnPosition === null) {
            this.cachedSpawnPosition = this.toVector3(this.asNode3D(this.root.getNode("../BallSpawnPoint")).position);
        }
        return this.cachedSpawnPosition;
    }
    getTargetPosition() {
        if (this.cachedTargetPosition === null) {
            this.cachedTargetPosition = this.toVector3(this.asNode3D(this.root.getNode("../ScoredTrigger")).position);
        }
        return this.cachedTargetPosition;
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
