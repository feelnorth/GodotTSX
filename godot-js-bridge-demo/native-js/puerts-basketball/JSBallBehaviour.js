"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSBallBehaviour = void 0;
const godot_1 = require("./jsbradge/godot");
const JSGameManager_1 = require("./JSGameManager");
class JSBallBehaviour extends godot_1.GodotBehaviour {
    constructor() {
        super(...arguments);
        this.prescore = false;
    }
    async OnTriggerEnter(trigger) {
        if (this.isPrescoreTrigger(trigger)) {
            if (this.prescore) {
                return;
            }
            JSGameManager_1.JSGameManager.instance.recordPrescore(this.node);
            this.recordEvent("basketball-ts-prescore", {
                ball: this.node.toVariant(),
                trigger: trigger.toVariant(),
            });
            this.prescore = true;
        }
        if (this.prescore && this.isScoredTrigger(trigger)) {
            JSGameManager_1.JSGameManager.instance.recordScore(this.node);
            this.recordEvent("basketball-ts-score", {
                ball: this.node.toVariant(),
                trigger: trigger.toVariant(),
            });
            this.prescore = false;
        }
    }
    isPrescoreTrigger(trigger) {
        return this.isAreaTriggerHandle(trigger, "prescore_trigger", "PrescoreTrigger");
    }
    isScoredTrigger(trigger) {
        return this.isAreaTriggerHandle(trigger, "scored_trigger", "ScoredTrigger");
    }
    isAreaTriggerHandle(trigger, exactHandle, nodeName) {
        if (trigger.className !== "Area3D") {
            return false;
        }
        const handle = String(trigger.handle);
        return handle === exactHandle || handle === nodeName || handle.endsWith(`/${nodeName}`) || handle.includes(`/${nodeName}/`);
    }
    recordEvent(type, detail) {
        const context = JSGameManager_1.JSGameManager.instance?.contextForEvents();
        if (context && typeof context.recordEvent === "function") {
            context.recordEvent(type, detail);
        }
    }
}
exports.JSBallBehaviour = JSBallBehaviour;
