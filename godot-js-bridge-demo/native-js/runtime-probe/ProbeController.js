"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProbeController = void 0;
const godot_1 = require("godottsx/godot");
// 运行时验证工程使用的 TS 行为：启动时生成一个刚体；鼠标左键或触屏按下再松开时发射它，
// 然后重新生成。每一步都通过 recordEvent 写入运行时控制台，供各平台的验证脚本检查。
const mouseButtonLeft = 1;
const bodyScenePath = "res://scenes/runtime_probe/probe_body.tscn";
const pressTimeMaxMs = 1000;
const respawnDelayMs = 500;
const ZERO_VECTOR3 = new godot_1.Vector3(0, 0, 0);
class ProbeController extends godot_1.GodotBehaviour {
    constructor(node, context) {
        super(node, context);
        this.currentBody = null;
        this.pressedAt = 0;
        this.useTouch = false;
        this.spawning = null;
        this.actionSequence = 0;
        this.spawnedSequence = 0;
        this.readyBodyEvent = null;
        this.resumeRespawn = false;
        this.cachedBodyScene = null;
        this.typedApi = new godot_1.GodotTypedApi(context.typedBridge);
        this.root = this.typedApi.wrapObject(godot_1.Node3D, node.nativeObject);
    }
    async _ready() {
        ProbeController.instance = this;
        await this.spawnBody();
    }
    OnReload() {
        ProbeController.instance = this;
        this.cachedBodyScene = null;
        this.resumeRespawn = this.currentBody === null;
    }
    _exit_tree() {
        this.pressedAt = 0;
        this.useTouch = false;
        this.resumeRespawn = this.currentBody === null;
        this.recordEvent("probe-ts-manager-exit-tree", { body: this.readyBodyEvent });
    }
    _notification(what) {
        if (what !== godot_1.NOTIFICATION_PREDELETE)
            return;
        const body = this.readyBodyEvent;
        if (ProbeController.instance === this) {
            ProbeController.instance = null;
        }
        this.currentBody = null;
        this.readyBodyEvent = null;
        this.cachedBodyScene = null;
        this.recordEvent("probe-ts-manager-destroyed", { body });
    }
    _process() {
        if (this.resumeRespawn && this.root.isInsideTree()) {
            this.resumeRespawn = false;
            this.scheduleRespawn(this.actionSequence);
        }
        const input = this.context.CS.Input;
        const contacts = typeof input.getTouchCountSync === "function" ? input.getTouchCountSync() : 0;
        const primaryDown = typeof input.isMouseButtonDownSync === "function"
            ? input.isMouseButtonDownSync(mouseButtonLeft)
            : false;
        if (!this.pressedAt && (primaryDown || contacts !== 0)) {
            this.pressedAt = this.context.now();
            this.useTouch = contacts !== 0;
        }
        const primaryUp = typeof input.isMouseButtonUpSync === "function"
            ? input.isMouseButtonUpSync(mouseButtonLeft)
            : false;
        if (this.pressedAt && (this.useTouch ? contacts === 0 : primaryUp)) {
            const power = Math.min(pressTimeMaxMs, this.context.now() - this.pressedAt) / pressTimeMaxMs;
            this.pressedAt = 0;
            this.useTouch = false;
            this.launch(power);
        }
    }
    launch(power) {
        const body = this.currentBody;
        if (body === null) {
            this.recordEvent("probe-ts-action-skipped", { reason: "no-ready-body" });
            void this.spawnBody();
            return;
        }
        const bodyEvent = this.readyBodyEvent ?? this.bodyEventRef(body);
        const actionId = ++this.actionSequence;
        this.currentBody = null;
        this.readyBodyEvent = null;
        const clamped = Math.max(0, Math.min(1, power));
        const impulse = new godot_1.Vector3(0, 3 + 6 * clamped, -(1 + 2 * clamped));
        body.freeze = false;
        body.linearVelocity = ZERO_VECTOR3;
        body.applyCentralImpulse(impulse);
        this.recordEvent("probe-ts-action", {
            power: clamped,
            impulse: impulse.toGodotVariant(),
            body: bodyEvent,
        });
        this.scheduleRespawn(actionId);
    }
    scheduleRespawn(actionId) {
        this.context.setTimeout(() => {
            if (this.actionSequence === actionId && this.currentBody === null) {
                void this.spawnBody();
            }
            else {
                this.recordEvent("probe-ts-stale-respawn-skipped", { actionId });
            }
        }, respawnDelayMs);
        this.recordEvent("probe-ts-respawn-scheduled", { delayMs: respawnDelayMs, actionId });
    }
    async spawnBody() {
        if (this.currentBody)
            return;
        if (this.spawning) {
            await this.spawning;
            return;
        }
        this.spawning = this.createBody();
        try {
            await this.spawning;
        }
        finally {
            this.spawning = null;
        }
    }
    async createBody() {
        let scene = this.cachedBodyScene;
        if (scene === null) {
            scene = this.typedApi.wrapObject(godot_1.PackedScene, godot_1.ResourceLoader.load(bodyScenePath, "PackedScene"));
            this.cachedBodyScene = scene;
        }
        const body = this.typedApi.wrapObject(godot_1.RigidBody3D, scene.instantiate());
        body.name = `probe_body_${++this.spawnedSequence}`;
        this.root.addChild(body);
        body.position = new godot_1.Vector3(0, 1, 0);
        body.freeze = true;
        this.currentBody = body;
        this.readyBodyEvent = this.bodyEventRef(body);
        this.recordEvent("probe-ts-body-spawned", { body: this.readyBodyEvent });
    }
    recordEvent(type, detail) {
        if (typeof this.context.recordEvent === "function") {
            this.context.recordEvent(type, detail);
        }
    }
    bodyEventRef(body) {
        return {
            name: body.name,
            className: "RigidBody3D",
            typedClassId: body.typedClassId,
        };
    }
}
exports.ProbeController = ProbeController;
ProbeController.instance = null;
