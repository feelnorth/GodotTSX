import { createRuntimeSnapshot, validateJsBundleManifest, } from "./js-runtime-backend.js";
export class NodeDevBackend {
    constructor(options) {
        this.options = options;
        this.descriptor = {
            id: "node-dev",
            kind: "node-dev",
            engine: "nodejs",
        };
        this.host = null;
        this.manifest = null;
        this.initialized = false;
        this.recentLogs = [];
    }
    async initialize(options) {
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
    async loadBundle(manifest) {
        this.assertManifest(manifest);
        this.manifest = manifest;
    }
    async dispatchBehaviourEvent(event) {
        if (!this.host)
            throw new Error("node_dev_backend_not_initialized");
        return this.host.dispatchEvent(event);
    }
    async dispose() {
        this.host = null;
        this.initialized = false;
    }
    tick(_delta) {
        return;
    }
    getSnapshot() {
        return createRuntimeSnapshot({
            backend: this.descriptor,
            initialized: this.initialized,
            bundleName: this.manifest?.name ?? "",
            instanceCount: this.host?.snapshot.instanceCount ?? 0,
            recentLogs: this.recentLogs,
        });
    }
    recordLog(level, event, detail) {
        const log = { level, event, detail, timestamp: Date.now() };
        this.recentLogs.push(log);
        while (this.recentLogs.length > 100)
            this.recentLogs.shift();
        this.options.recordLog?.(log);
    }
    assertManifest(manifest) {
        const errors = validateJsBundleManifest(manifest);
        if (!manifest.supportedBackends.includes("nodejs"))
            errors.push("supportedBackends must include nodejs");
        if (errors.length > 0)
            throw new Error(errors.join("; "));
    }
}
export function createNodeDevBackend(options) {
    return new NodeDevBackend(options);
}
