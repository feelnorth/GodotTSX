import { type MiniGamePlatform } from "./platform.js";
import { GodotTypedApi, type NativeTypedBindingBridge } from "./godot-typed-api.js";
export interface GodotTSXRuntimeOptions {
    readonly platform?: MiniGamePlatform;
    readonly typedBridge?: NativeTypedBindingBridge;
    readonly wx?: unknown;
}
export declare class GodotTSXRuntime {
    readonly typed: GodotTypedApi;
    readonly platform: MiniGamePlatform;
    constructor(options: GodotTSXRuntimeOptions);
    preloadResource(path: string, typeHint?: string): Promise<never>;
    instantiateScene(path: string): Promise<never>;
    changeScene(path: string): Promise<void>;
    onShow(handler: (payload: object) => void): () => void;
    onHide(handler: (payload: object) => void): () => void;
}
export declare function createGodotTSXRuntime(options: GodotTSXRuntimeOptions): GodotTSXRuntime;
