import type {
  GodotBehaviourContext,
  GodotBehaviourEvent,
  GodotBridge,
  GodotJsBehaviourHost,
} from "./behaviour-runtime.js";
import {
  createRuntimeSnapshot,
  type JsBundleManifest,
  type JsRuntimeBackendDescriptor,
  type JsRuntimeSnapshot,
  type RuntimeLogEntry,
  validateJsBundleManifest,
} from "./js-runtime-backend.js";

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

export class NodeDevBackend {
  readonly descriptor: NodeDevBackendDescriptor = {
    id: "node-dev",
    kind: "node-dev",
    engine: "nodejs",
  };

  private host: GodotJsBehaviourHost | null = null;
  private manifest: JsBundleManifest | null = null;
  private initialized = false;
  private readonly recentLogs: RuntimeLogEntry[] = [];

  constructor(private readonly options: NodeDevBackendOptions) {}

  async initialize(options: NodeDevBackendInitializeOptions): Promise<JsRuntimeSnapshot> {
    this.assertManifest(options.manifest);
    this.manifest = options.manifest;
    this.host = this.options.createGodotJsBehaviourHost(this.options.bridge, {
      ...this.options.context,
      recordEvent: (event, detail) => {
        this.options.context.recordEvent?.(event, detail);
        this.recordLog("info", event, detail);
      },
    });
    this.initialized = true;
    return this.getSnapshot();
  }

  async loadBundle(manifest: JsBundleManifest): Promise<void> {
    this.assertManifest(manifest);
    this.manifest = manifest;
  }

  async dispatchBehaviourEvent(event: GodotBehaviourEvent): Promise<{ readonly status: string; readonly handle?: string }> {
    if (!this.host) throw new Error("node_dev_backend_not_initialized");
    return this.host.dispatchEvent(event);
  }

  async dispose(): Promise<void> {
    this.host = null;
    this.initialized = false;
  }

  tick(_delta: number): void {
    return;
  }

  getSnapshot(): JsRuntimeSnapshot {
    return createRuntimeSnapshot({
      backend: this.descriptor,
      initialized: this.initialized,
      bundleName: this.manifest?.name ?? "",
      instanceCount: this.host?.snapshot.instanceCount ?? 0,
      recentLogs: this.recentLogs,
    });
  }

  private recordLog(level: RuntimeLogEntry["level"], event: string, detail?: unknown): void {
    const log = { level, event, detail, timestamp: Date.now() };
    this.recentLogs.push(log);
    while (this.recentLogs.length > 100) this.recentLogs.shift();
    this.options.recordLog?.(log);
  }

  private assertManifest(manifest: JsBundleManifest): void {
    const errors = validateJsBundleManifest(manifest);
    if (!manifest.supportedBackends.includes("nodejs")) errors.push("supportedBackends must include nodejs");
    if (errors.length > 0) throw new Error(errors.join("; "));
  }
}

export function createNodeDevBackend(options: NodeDevBackendOptions): NodeDevBackend {
  return new NodeDevBackend(options);
}
