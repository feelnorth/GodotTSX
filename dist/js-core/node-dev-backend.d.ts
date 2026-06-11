import type { GodotBehaviourContext, GodotBehaviourEvent, GodotBridge, GodotJsBehaviourHost } from "./behaviour-runtime.js";
import { type JsBundleManifest, type JsRuntimeBackendDescriptor, type JsRuntimeSnapshot, type RuntimeLogEntry } from "./js-runtime-backend.js";
export interface NodeDevBackendOptions {
    readonly createGodotJsBehaviourHost: (bridge: GodotBridge, context: GodotBehaviourContext) => GodotJsBehaviourHost;
    readonly bridge: GodotBridge;
    readonly context: GodotBehaviourContext;
    readonly recordLog?: (log: RuntimeLogEntry) => void;
}
export interface NodeDevBackendInitializeOptions {
    readonly manifest: JsBundleManifest;
}
export interface NodeDevBackendDescriptor extends JsRuntimeBackendDescriptor {
    readonly id: "node-dev";
    readonly kind: "node-dev";
    readonly engine: "nodejs";
}
export declare class NodeDevBackend {
    private readonly options;
    readonly descriptor: NodeDevBackendDescriptor;
    private host;
    private manifest;
    private initialized;
    private readonly recentLogs;
    constructor(options: NodeDevBackendOptions);
    initialize(options: NodeDevBackendInitializeOptions): Promise<JsRuntimeSnapshot>;
    loadBundle(manifest: JsBundleManifest): Promise<void>;
    dispatchBehaviourEvent(event: GodotBehaviourEvent): Promise<{
        readonly status: string;
        readonly handle?: string;
    }>;
    dispose(): Promise<void>;
    tick(_delta: number): void;
    getSnapshot(): JsRuntimeSnapshot;
    private recordLog;
    private assertManifest;
}
export declare function createNodeDevBackend(options: NodeDevBackendOptions): NodeDevBackend;
