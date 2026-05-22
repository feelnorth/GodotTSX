import { GodotBridgeHost, type BridgeTransport, type GodotBridgeHostOptions } from "./bridge-host.js";
import { GodotApiClient, createGodotApiClient } from "./godot-api.js";
import { createMiniGamePlatform, type MiniGamePlatform } from "./platform.js";
import { GodotPapiRuntime, createGodotPapiRuntime } from "./puerts-style-runtime.js";
import { GeneratedGodotApi } from "./generated/godot.generated.js";

export interface JsBradgeRuntimeOptions {
  readonly transport: BridgeTransport;
  readonly hostOptions?: GodotBridgeHostOptions;
  readonly platform?: MiniGamePlatform;
  readonly wx?: unknown;
}

export class JsBradgeRuntime {
  readonly host: GodotBridgeHost;
  readonly apiClient: GodotApiClient;
  readonly papi: GodotPapiRuntime;
  readonly generated: GeneratedGodotApi;
  readonly platform: MiniGamePlatform;

  constructor(options: JsBradgeRuntimeOptions) {
    this.host = new GodotBridgeHost(options.transport, options.hostOptions);
    this.apiClient = createGodotApiClient(this.host);
    this.papi = createGodotPapiRuntime(this.apiClient);
    this.generated = new GeneratedGodotApi(this.papi);
    this.platform = options.platform ?? createMiniGamePlatform(options.wx as never);
  }

  async preloadResource(path: string, typeHint = "Resource") {
    return this.papi.loadResource(this.platform.resolveAssetPath(path), typeHint);
  }

  async instantiateScene(path: string) {
    return this.papi.instantiateScene(this.platform.resolveAssetPath(path));
  }

  async changeScene(path: string): Promise<void> {
    await this.papi.changeSceneToFile(this.platform.resolveAssetPath(path));
  }

  onShow(handler: (payload: object) => void): () => void {
    return this.platform.onShow(handler);
  }

  onHide(handler: (payload: object) => void): () => void {
    return this.platform.onHide(handler);
  }
}

export function createJsBradgeRuntime(options: JsBradgeRuntimeOptions): JsBradgeRuntime {
  return new JsBradgeRuntime(options);
}
