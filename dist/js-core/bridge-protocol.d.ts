export declare type BridgeCommandType = "api_call" | "api_batch" | "engine_event";
export interface BridgeCommand<TPayload extends object = object> {
    readonly id: string;
    readonly type: BridgeCommandType;
    readonly payload: TPayload;
}
export declare type BridgeCommandPayload = Record<string, unknown>;
export interface BridgeResult {
    readonly ok: boolean;
    readonly commandId: string;
    readonly errorCode?: string;
    readonly error?: string;
    readonly details?: unknown;
    readonly value?: unknown;
}
export interface BridgeEvent<TPayload extends object = object> {
    readonly type: string;
    readonly payload: TPayload;
    readonly timestamp: number;
}
export interface BridgeBatchPayload {
    readonly commands: readonly BridgeCommand[];
}
export declare function createBridgeCommand<TPayload extends object>(type: BridgeCommandType, payload: TPayload): BridgeCommand<TPayload>;
export declare function createBridgeEvent<TPayload extends object>(type: string, payload: TPayload, timestamp?: number): BridgeEvent<TPayload>;
export declare function bridgeOk(commandId: string, value?: unknown): BridgeResult;
export declare function bridgeFail(commandId: string, error: string, errorCode?: string): BridgeResult;
export declare function createBridgeBatch(commands: readonly BridgeCommand[]): BridgeCommand<BridgeBatchPayload>;
export declare function validateBridgeCommand(command: BridgeCommand): readonly string[];
