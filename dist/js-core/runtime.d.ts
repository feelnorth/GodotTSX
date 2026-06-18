import { GodotBridgeHost, type BridgeTransport, type GodotBridgeHostOptions } from "./bridge-host.js";
import { GodotApiClient } from "./godot-api.js";
import { type MiniGamePlatform } from "./platform.js";
import { GodotTypedApi, type NativeTypedBindingBridge } from "./godot-typed-api.js";
export interface JsBradgeRuntimeOptions {
    readonly transport?: BridgeTransport;
    readonly hostOptions?: GodotBridgeHostOptions;
    readonly platform?: MiniGamePlatform;
    readonly typedBridge?: NativeTypedBindingBridge;
    readonly wx?: unknown;
}
export declare class JsBradgeRuntime {
    readonly host?: GodotBridgeHost;
    readonly apiClient?: GodotApiClient;
    readonly typed: GodotTypedApi;
    readonly platform: MiniGamePlatform;
    constructor(options: JsBradgeRuntimeOptions);
    preloadResource(path: string, typeHint?: string): Promise<never>;
    instantiateScene(path: string): Promise<never>;
    changeScene(path: string): Promise<void>;
    onShow(handler: (payload: object) => void): () => void;
    onHide(handler: (payload: object) => void): () => void;
}
export declare function createJsBradgeRuntime(options: JsBradgeRuntimeOptions): JsBradgeRuntime;
