import { GodotBridgeHost, type BridgeTransport, type GodotBridgeHostOptions } from "./bridge-host.js";
import { GodotApiClient } from "./godot-api.js";
import { type MiniGamePlatform } from "./platform.js";
import { GodotPapiRuntime } from "./puerts-style-runtime.js";
import { GeneratedGodotApi } from "./generated/godot.generated.js";
export interface JsBradgeRuntimeOptions {
    readonly transport: BridgeTransport;
    readonly hostOptions?: GodotBridgeHostOptions;
    readonly platform?: MiniGamePlatform;
    readonly wx?: unknown;
}
export declare class JsBradgeRuntime {
    readonly host: GodotBridgeHost;
    readonly apiClient: GodotApiClient;
    readonly papi: GodotPapiRuntime;
    readonly generated: GeneratedGodotApi;
    readonly platform: MiniGamePlatform;
    constructor(options: JsBradgeRuntimeOptions);
    preloadResource(path: string, typeHint?: string): Promise<import("./puerts-style-runtime.js").GodotPapiObjectProxy>;
    instantiateScene(path: string): Promise<import("./puerts-style-runtime.js").GodotPapiObjectProxy>;
    changeScene(path: string): Promise<void>;
    onShow(handler: (payload: object) => void): () => void;
    onHide(handler: (payload: object) => void): () => void;
}
export declare function createJsBradgeRuntime(options: JsBradgeRuntimeOptions): JsBradgeRuntime;
