export type BridgeCommandType =
  | "api_call"
  | "api_batch"
  | "engine_event";

export interface BridgeCommand<TPayload extends object = object> {
  readonly id: string;
  readonly type: BridgeCommandType;
  readonly payload: TPayload;
}

export type BridgeCommandPayload = Record<string, unknown>;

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

let nextCommandId = 1;

export function createBridgeCommand<TPayload extends object>(
  type: BridgeCommandType,
  payload: TPayload,
): BridgeCommand<TPayload> {
  const id = `cmd_${nextCommandId}`;
  nextCommandId += 1;
  return { id, type, payload };
}

export function createBridgeEvent<TPayload extends object>(
  type: string,
  payload: TPayload,
  timestamp = Date.now(),
): BridgeEvent<TPayload> {
  return { type, payload, timestamp };
}

export function bridgeOk(commandId: string, value?: unknown): BridgeResult {
  return { ok: true, commandId, value };
}

export function bridgeFail(commandId: string, error: string, errorCode = "bridge_error"): BridgeResult {
  return { ok: false, commandId, error, errorCode };
}

export function createBridgeBatch(commands: readonly BridgeCommand[]): BridgeCommand<BridgeBatchPayload> {
  return createBridgeCommand("api_batch", { commands });
}

export function validateBridgeCommand(command: BridgeCommand): readonly string[] {
  const errors: string[] = [];
  if (!command.id) {
    errors.push("command.id is required");
  }
  if (!command.type) {
    errors.push("command.type is required");
  }
  if (!command.payload || typeof command.payload !== "object") {
    errors.push("command.payload must be an object");
  }
  return errors;
}
