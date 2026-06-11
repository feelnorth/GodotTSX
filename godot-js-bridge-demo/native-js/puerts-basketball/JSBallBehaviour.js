"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSBallBehaviour = void 0;
const godot_1 = require("./Base/godot");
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
            await JSGameManager_1.JSGameManager.instance._mb.call("record_prescore", [this._mb]);
            this.recordEvent("basketball-ts-prescore", {
                ball: this._mb.toVariant(),
                trigger: trigger.toVariant(),
            });
            this.prescore = true;
        }
        if (this.prescore && this.isScoredTrigger(trigger)) {
            await JSGameManager_1.JSGameManager.instance._mb.call("record_score", [this._mb]);
            this.recordEvent("basketball-ts-score", {
                ball: this._mb.toVariant(),
                trigger: trigger.toVariant(),
            });
            this.prescore = false;
            console.log("score");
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
        const handle = trigger.handle;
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
