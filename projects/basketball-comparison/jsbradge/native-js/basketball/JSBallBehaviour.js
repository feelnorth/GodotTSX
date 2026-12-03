"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSBallBehaviour = void 0;
const godot_1 = require("jsbradge/godot");
const JSGameManager_1 = require("./JSGameManager");
class JSBallBehaviour extends godot_1.GodotBehaviour {
    constructor() {
        super(...arguments);
        this.prescore = false;
    }
    async OnTriggerEnter(trigger) {
        const manager = JSGameManager_1.JSGameManager.instance;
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
    isPrescoreTrigger(trigger) {
        return this.isAreaTrigger(trigger, "PrescoreTrigger");
    }
    isScoredTrigger(trigger) {
        return this.isAreaTrigger(trigger, "ScoredTrigger");
    }
    async isAreaTrigger(trigger, nodeName) {
        if (trigger.className !== "Area3D") {
            return false;
        }
        return await trigger.get("name") === nodeName;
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
