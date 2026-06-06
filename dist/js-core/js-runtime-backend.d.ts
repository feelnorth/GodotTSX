export declare type JsRuntimeBackendKind = "native-embedded" | "minigame-host" | "node-dev";
export declare type JsRuntimeEngine = "quickjs" | "quickjs-ng" | "v8" | "javascriptcore" | "wechat-jsvm" | "douyin-jsvm" | "nodejs";
export declare type JsBundleModuleFormat = "commonjs" | "esm";
export interface JsRuntimeBackendDescriptor {
    readonly id: string;
    readonly kind: JsRuntimeBackendKind;
    readonly engine: JsRuntimeEngine;
}
export interface JsRuntimeBackendCapabilityDescriptor {
    readonly engine: JsRuntimeEngine;
    readonly implemented: boolean;
    readonly commercialSelectable: boolean;
    readonly selectionPolicy: "default-native-commercial" | "no-fallback";
    readonly fallbackAllowed: boolean;
    readonly dependencyProbe: "native-runtime-backend-dependencies";
    readonly dependencyGate: "test:native-runtime-backend-dependencies";
    readonly dependencyStatus: "present" | "missing";
    readonly defaultEngine?: boolean;
    readonly reason?: string;
}
export interface JsBundleManifest {
    readonly name: string;
    readonly entry: string;
    readonly factory: "createGodotJsBehaviourHost";
    readonly moduleFormat: JsBundleModuleFormat;
    readonly resources: readonly string[];
    readonly sourceMap: boolean;
    readonly runtimeContract: "jsbradge-jsenv-v1";
    readonly supportedBackends: readonly JsRuntimeEngine[];
    readonly businessLogicOwner: "typescript";
}
export interface RuntimeLogEntry {
    readonly level: "debug" | "info" | "warn" | "error";
    readonly event: string;
    readonly detail?: unknown;
    readonly timestamp?: number;
}
export interface JsRuntimeSnapshot {
    readonly backend: JsRuntimeBackendDescriptor;
    readonly initialized: boolean;
    readonly bundleName: string;
    readonly instanceCount: number;
    readonly recentLogs: readonly RuntimeLogEntry[];
}
export interface CreateJsBundleManifestInput {
    readonly name: string;
    readonly entry: string;
    readonly factory: string;
    readonly moduleFormat: JsBundleModuleFormat;
    readonly resources: readonly string[];
    readonly sourceMap: boolean;
    readonly runtimeContract: string;
    readonly supportedBackends: readonly JsRuntimeEngine[];
    readonly businessLogicOwner: string;
}
export declare function createJsBundleManifest(input: CreateJsBundleManifestInput): JsBundleManifest;
export declare function validateJsBundleManifest(value: unknown): string[];
export declare function createRuntimeSnapshot(snapshot: JsRuntimeSnapshot): JsRuntimeSnapshot;
export declare function validateRuntimeBackendDescriptor(value: unknown): string[];
export declare function getNativeRuntimeBackendCapabilities(): readonly JsRuntimeBackendCapabilityDescriptor[];
export declare function assertNativeRuntimeEngineImplemented(engine: JsRuntimeEngine): {
    readonly ok: boolean;
    readonly engine: JsRuntimeEngine;
    readonly selectionPolicy: "default-native-commercial" | "no-fallback";
    readonly errorCode?: "native_engine_not_implemented";
    readonly fallbackAllowed?: boolean;
    readonly commercialSelectable?: boolean;
};
