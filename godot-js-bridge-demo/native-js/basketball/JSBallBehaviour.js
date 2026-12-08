"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSBallBehaviour = void 0;
const godot_1 = require("godottsx/godot");
const JSGameManager_1 = require("./JSGameManager");
class JSBallBehaviour extends godot_1.GodotBehaviour {
    constructor() {
        super(...arguments);
        this.prescore = false;
    }
    _ready() {
        const api = new godot_1.GodotTypedApi(this.context.typedBridge);
        const ball = api.wrapObject(godot_1.Node, this.node.nativeObject);
        const ballId = ball.getInstanceId();
        for (const areaName of ["PrescoreTrigger", "ScoredTrigger"]) {
            const area = ball.getNode("../../" + areaName);
            const trigger = new godot_1.GodotObjectRef(api.unwrapObject(area));
            this.listenSignal(trigger, "body_entered", (body) => {
                if (body.getInstanceId?.() === ballId) {
                    this.onBallEnteredArea(areaName, trigger);
                }
            });
        }
    }
    onBallEnteredArea(areaName, trigger) {
        const manager = JSGameManager_1.JSGameManager.instance;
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
    recordEvent(type, detail) {
        const context = JSGameManager_1.JSGameManager.instance?.contextForEvents();
        if (context && typeof context.recordEvent === "function") {
            context.recordEvent(type, detail);
        }
    }
    objectEventRef(value) {
        const instanceId = value.nativeObject.getInstanceId?.();
        return {
            instanceId: instanceId === undefined ? "" : String(instanceId),
            className: value.className,
            typedClassId: value.typedClassId,
        };
    }
}
exports.JSBallBehaviour = JSBallBehaviour;
