export type JsBradgeWorkerPlatform = "editor" | "windows" | "android" | "wechat" | "douyin";
export interface JsBradgeWorkerDiagnostic {
    readonly code: "JSB_WORKER_UNSUPPORTED" | "JSB_WORKER_GODOT_HANDLE_FORBIDDEN" | "JSB_WORKER_MESSAGE_INVALID";
    readonly message: string;
    readonly detail?: unknown;
}
export interface JsBradgeWorkerPayloadValidation {
    readonly ok: boolean;
    readonly diagnostic?: JsBradgeWorkerDiagnostic;
}
export interface JsBradgeWorkerMessage {
    readonly contract: "jsbradge-worker-message-v1";
    readonly moduleId: string;
    readonly type: string;
    readonly payload?: unknown;
}
export interface JsBradgeWorkerOptions {
    readonly moduleId: string;
    readonly scriptUrl: string;
}
export interface JsBradgeWorkerHandle {
    readonly moduleId: string;
    post(message: {
        readonly type: string;
        readonly payload?: unknown;
    }): void;
    terminate(): void;
}
interface WorkerLike {
    postMessage(message: unknown): void;
    terminate(): void;
}
type WorkerConstructorLike = new (scriptUrl: string) => WorkerLike;
export interface JsBradgeWorkerRuntimeOptions {
    readonly platform: JsBradgeWorkerPlatform;
    readonly globalScope?: {
        readonly Worker?: WorkerConstructorLike;
    };
}
export interface JsBradgeWorkerRuntime {
    readonly contract: "jsbradge-worker-runtime-v1";
    readonly platform: JsBradgeWorkerPlatform;
    readonly workerSupported: boolean;
    readonly diagnostics: readonly JsBradgeWorkerDiagnostic[];
    createWorker(options: JsBradgeWorkerOptions): JsBradgeWorkerHandle;
}
export declare function createJsBradgeWorkerRuntime(options: JsBradgeWorkerRuntimeOptions): JsBradgeWorkerRuntime;
export declare function validateWorkerPayload(value: unknown): JsBradgeWorkerPayloadValidation;
export {};
