import { createMiniGamePlatform } from "./platform.js";
import { GodotTypedApi } from "./godot-typed-api.js";
export class GodotTSXRuntime {
    constructor(options) {
        this.typed = new GodotTypedApi(options.typedBridge);
        this.platform = options.platform ?? createMiniGamePlatform(options.wx);
    }
    async preloadResource(path, typeHint = "Resource") {
        void path;
        void typeHint;
        throw new Error("JSB_METHOD_NOT_BOUND: typed ResourceLoader binding is required for preloadResource.");
    }
    async instantiateScene(path) {
        void path;
        throw new Error("JSB_METHOD_NOT_BOUND: typed PackedScene binding is required for instantiateScene.");
    }
    async changeScene(path) {
        void path;
        throw new Error("JSB_METHOD_NOT_BOUND: typed SceneTree binding is required for changeScene.");
    }
    onShow(handler) {
        return this.platform.onShow(handler);
    }
    onHide(handler) {
        return this.platform.onHide(handler);
    }
}
export function createGodotTSXRuntime(options) {
    return new GodotTSXRuntime(options);
}
