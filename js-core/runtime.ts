import { createMiniGamePlatform, type MiniGamePlatform } from "./platform.js";
import { GodotTypedApi, type NativeTypedBindingBridge } from "./godot-typed-api.js";

export interface GodotTSXRuntimeOptions {
  readonly platform?: MiniGamePlatform;
  readonly typedBridge?: NativeTypedBindingBridge;
  readonly wx?: unknown;
}

export class GodotTSXRuntime {
  readonly typed: GodotTypedApi;
  readonly platform: MiniGamePlatform;

  constructor(options: GodotTSXRuntimeOptions) {
    this.typed = new GodotTypedApi(options.typedBridge);
    this.platform = options.platform ?? createMiniGamePlatform(options.wx as never);
  }

  async preloadResource(path: string, typeHint = "Resource"): Promise<never> {
    void path;
    void typeHint;
    throw new Error("JSB_METHOD_NOT_BOUND: typed ResourceLoader binding is required for preloadResource.");
  }

  async instantiateScene(path: string): Promise<never> {
    void path;
    throw new Error("JSB_METHOD_NOT_BOUND: typed PackedScene binding is required for instantiateScene.");
  }

  async changeScene(path: string): Promise<void> {
    void path;
    throw new Error("JSB_METHOD_NOT_BOUND: typed SceneTree binding is required for changeScene.");
  }

  onShow(handler: (payload: object) => void): () => void {
    return this.platform.onShow(handler);
  }

  onHide(handler: (payload: object) => void): () => void {
    return this.platform.onHide(handler);
  }
}

export function createGodotTSXRuntime(options: GodotTSXRuntimeOptions): GodotTSXRuntime {
  return new GodotTSXRuntime(options);
}
