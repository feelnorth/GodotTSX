import { GodotBridgeHost } from "./bridge-host.js";
import { createGodotApiClient } from "./godot-api.js";
import { createMiniGamePlatform } from "./platform.js";
import { createGodotPapiRuntime } from "./puerts-style-runtime.js";
import { GeneratedGodotApi } from "./generated/godot.generated.js";
export class JsBradgeRuntime {
    constructor(options) {
        this.host = new GodotBridgeHost(options.transport, options.hostOptions);
        this.apiClient = createGodotApiClient(this.host);
        this.papi = createGodotPapiRuntime(this.apiClient);
        this.generated = new GeneratedGodotApi(this.papi);
        this.platform = options.platform ?? createMiniGamePlatform(options.wx);
    }
    async preloadResource(path, typeHint = "Resource") {
        return this.papi.loadResource(this.platform.resolveAssetPath(path), typeHint);
    }
    async instantiateScene(path) {
        return this.papi.instantiateScene(this.platform.resolveAssetPath(path));
    }
    async changeScene(path) {
        await this.papi.changeSceneToFile(this.platform.resolveAssetPath(path));
    }
    onShow(handler) {
        return this.platform.onShow(handler);
    }
    onHide(handler) {
        return this.platform.onHide(handler);
    }
}
export function createJsBradgeRuntime(options) {
    return new JsBradgeRuntime(options);
}
