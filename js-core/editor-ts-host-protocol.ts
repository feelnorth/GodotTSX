import type { GodotVariantInput } from "./behaviour-runtime.js";

export type EditorTsHostMessageType =
  | "behaviour_event"
  | "api_call"
  | "api_batch"
  | "api_result"
  | "godot.signal"
  | "runtime_log"
  | "fatal";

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

let nextMessageId = 1;

export function createEditorTsHostMessage<TPayload extends Record<string, unknown>>(
  type: EditorTsHostMessageType,
  payload: TPayload,
): EditorTsHostMessage<TPayload> {
  const id = `editor-ts-host-${nextMessageId}`;
  nextMessageId += 1;
  return {
    id,
    type,
    payload,
    timestamp: Date.now(),
  };
}

export function isEditorTsHostMessage(value: unknown): value is EditorTsHostMessage {
  return validateEditorTsHostMessage(value).length === 0;
}

export function validateEditorTsHostMessage(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== "object") {
    return ["message must be an object"];
  }
  const message = value as Partial<EditorTsHostMessage>;
  if (typeof message.id !== "string" || message.id.length === 0) {
    errors.push("message.id is required");
  }
  if (!isMessageType(message.type)) {
    errors.push("message.type is invalid");
  }
  if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    errors.push("message.payload must be an object");
  }
  if (message.timestamp !== undefined && (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp))) {
    errors.push("message.timestamp must be a finite number");
  }
  return errors;
}

function isMessageType(value: unknown): value is EditorTsHostMessageType {
  return (
    value === "behaviour_event" ||
    value === "api_call" ||
    value === "api_batch" ||
    value === "api_result" ||
    value === "godot.signal" ||
    value === "runtime_log" ||
    value === "fatal"
  );
}
