import type { GodotVariantInput } from "./behaviour-runtime.js";
export type EditorTsHostMessageType = "behaviour_event" | "api_call" | "api_batch" | "api_result" | "godot.signal" | "godot.callable" | "runtime_log" | "fatal";
export interface EditorTsHostMessage<TPayload extends Record<string, unknown> = Record<string, unknown>> {
    readonly id: string;
    readonly type: EditorTsHostMessageType;
    readonly payload: TPayload;
    readonly timestamp: number;
}
export interface EditorTsHostBehaviourEventPayload {
    readonly event: {
        readonly type: string;
        readonly payload?: Record<string, GodotVariantInput | unknown>;
    };
}
export interface EditorTsHostApiCallPayload {
    readonly op: string;
    readonly params: Record<string, GodotVariantInput>;
}
export interface EditorTsHostApiBatchPayload {
    readonly commands: readonly EditorTsHostApiCallPayload[];
}
export interface EditorTsHostApiResultPayload {
    readonly requestId: string;
    readonly ok: boolean;
    readonly value?: GodotVariantInput;
    readonly error?: string;
    readonly errorCode?: string;
    readonly details?: unknown;
}
export interface EditorTsHostRuntimeLogPayload {
    readonly level: string;
    readonly event: string;
    readonly detail?: unknown;
}
export interface EditorTsHostFatalPayload {
    readonly message: string;
    readonly stack?: string;
    readonly detail?: unknown;
}
export declare function createEditorTsHostMessage<TPayload extends Record<string, unknown>>(type: EditorTsHostMessageType, payload: TPayload): EditorTsHostMessage<TPayload>;
export declare function isEditorTsHostMessage(value: unknown): value is EditorTsHostMessage;
export declare function validateEditorTsHostMessage(value: unknown): string[];
