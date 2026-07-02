import type { GodotVariantInput } from "./behaviour-runtime.js";

export type EditorTsHostMessageType =
  | "behaviour_event"
  | "api_call"
  | "api_batch"
  | "api_result"
  | "godot.signal"
  | "godot.callable"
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
  } else if (isMessageType(message.type)) {
    validatePayload(message.type, message.payload, errors);
  }
  if (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp)) {
    errors.push("message.timestamp must be a finite number");
  }
  return errors;
}

function validatePayload(type: EditorTsHostMessageType, payload: Record<string, unknown>, errors: string[]): void {
  if (type === "behaviour_event") {
    const event = payload.event;
    if (!event || typeof event !== "object" || Array.isArray(event)) {
      errors.push("payload.event must be an object");
      return;
    }
    if (typeof (event as { readonly type?: unknown }).type !== "string" || (event as { readonly type: string }).type.length === 0) {
      errors.push("payload.event.type is required");
    }
    return;
  }

  if (type === "api_call") {
    validateApiCallPayload(payload, "payload", errors);
    return;
  }

  if (type === "api_batch") {
    if (!Array.isArray(payload.commands)) {
      errors.push("payload.commands must be an array");
      return;
    }
    payload.commands.forEach((command, index) => {
      if (!command || typeof command !== "object" || Array.isArray(command)) {
        errors.push(`payload.commands[${index}] must be an object`);
        return;
      }
      validateApiCallPayload(command as Record<string, unknown>, `payload.commands[${index}]`, errors);
    });
    return;
  }

  if (type === "api_result") {
    if (typeof payload.requestId !== "string" || payload.requestId.length === 0) {
      errors.push("payload.requestId is required");
    }
    if (typeof payload.ok !== "boolean") {
      errors.push("payload.ok is required");
    }
    if (payload.ok === false) {
      if (typeof payload.errorCode !== "string" || payload.errorCode.length === 0) {
        errors.push("payload.errorCode is required when ok is false");
      }
      if (typeof payload.error !== "string" || payload.error.length === 0) {
        errors.push("payload.error is required when ok is false");
      }
    }
    return;
  }

  if (type === "runtime_log") {
    if (typeof payload.level !== "string" || payload.level.length === 0) {
      errors.push("payload.level is required");
    }
    if (typeof payload.event !== "string" || payload.event.length === 0) {
      errors.push("payload.event is required");
    }
    return;
  }

  if (type === "fatal" && (typeof payload.message !== "string" || payload.message.length === 0)) {
    errors.push("payload.message is required");
  }
}

function validateApiCallPayload(payload: Record<string, unknown>, path: string, errors: string[]): void {
  if (typeof payload.op !== "string" || payload.op.length === 0) {
    errors.push(`${path}.op is required`);
  }
  if (!payload.params || typeof payload.params !== "object" || Array.isArray(payload.params)) {
    errors.push(`${path}.params must be an object`);
  }
}

function isMessageType(value: unknown): value is EditorTsHostMessageType {
  return (
    value === "behaviour_event" ||
    value === "api_call" ||
    value === "api_batch" ||
    value === "api_result" ||
    value === "godot.signal" ||
    value === "godot.callable" ||
    value === "runtime_log" ||
    value === "fatal"
  );
}
