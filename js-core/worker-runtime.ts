export type JsBradgeWorkerPlatform = "editor" | "windows" | "android" | "wechat" | "douyin";

export interface JsBradgeWorkerDiagnostic {
  readonly code:
    | "JSB_WORKER_UNSUPPORTED"
    | "JSB_WORKER_GODOT_HANDLE_FORBIDDEN"
    | "JSB_WORKER_MESSAGE_INVALID";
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
  post(message: { readonly type: string; readonly payload?: unknown }): void;
  terminate(): void;
}

interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
}

type WorkerConstructorLike = new (scriptUrl: string) => WorkerLike;

export interface JsBradgeWorkerRuntimeOptions {
  readonly platform: JsBradgeWorkerPlatform;
  readonly globalScope?: { readonly Worker?: WorkerConstructorLike };
}

export interface JsBradgeWorkerRuntime {
  readonly contract: "jsbradge-worker-runtime-v1";
  readonly platform: JsBradgeWorkerPlatform;
  readonly workerSupported: boolean;
  readonly diagnostics: readonly JsBradgeWorkerDiagnostic[];
  createWorker(options: JsBradgeWorkerOptions): JsBradgeWorkerHandle;
}

export function createJsBradgeWorkerRuntime(options: JsBradgeWorkerRuntimeOptions): JsBradgeWorkerRuntime {
  const diagnostics: JsBradgeWorkerDiagnostic[] = [];
  const globalScope = options.globalScope ?? (globalThis as { readonly Worker?: WorkerConstructorLike });
  const WorkerCtor = globalScope.Worker;
  const minigameUnsupported = options.platform === "wechat" || options.platform === "douyin";
  const workerSupported = !minigameUnsupported && typeof WorkerCtor === "function";

  if (!workerSupported) {
    diagnostics.push({
      code: "JSB_WORKER_UNSUPPORTED",
      message:
        minigameUnsupported
          ? `${options.platform} host JSVM does not expose a commercial Worker runtime in this target.`
          : "Worker constructor is not available in the current JS runtime.",
      detail: { platform: options.platform },
    });
  }

  return {
    contract: "jsbradge-worker-runtime-v1",
    platform: options.platform,
    workerSupported,
    diagnostics,
    createWorker(workerOptions) {
      if (!workerSupported || typeof WorkerCtor !== "function") {
        throw new Error(`JSB_WORKER_UNSUPPORTED: Worker is not available for ${options.platform}.`);
      }
      const worker = new WorkerCtor(workerOptions.scriptUrl);
      return {
        moduleId: workerOptions.moduleId,
        post(message) {
          const payloadValidation = validateWorkerPayload(message.payload);
          if (!payloadValidation.ok) {
            const diagnostic = payloadValidation.diagnostic;
            throw new Error(`${diagnostic?.code ?? "JSB_WORKER_MESSAGE_INVALID"}: ${diagnostic?.message ?? "invalid worker message"}`);
          }
          const envelope: JsBradgeWorkerMessage = {
            contract: "jsbradge-worker-message-v1",
            moduleId: workerOptions.moduleId,
            type: message.type,
            payload: message.payload,
          };
          worker.postMessage(envelope);
        },
        terminate() {
          worker.terminate();
        },
      };
    },
  };
}

export function validateWorkerPayload(value: unknown): JsBradgeWorkerPayloadValidation {
  const forbiddenPath = findForbiddenGodotHandlePath(value);
  if (forbiddenPath) {
    return {
      ok: false,
      diagnostic: {
        code: "JSB_WORKER_GODOT_HANDLE_FORBIDDEN",
        message: "Worker messages must not carry live Godot object handles; pass serializable ids or value data instead.",
        detail: { path: forbiddenPath },
      },
    };
  }
  return { ok: true };
}

function findForbiddenGodotHandlePath(value: unknown, path = "$", seen = new Set<unknown>()): string | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  if (seen.has(value)) {
    return undefined;
  }
  seen.add(value);

  const record = value as Record<string, unknown>;
  if (
    record.__godotType === "TypedObjectRef" ||
    typeof record.call === "function" ||
    (("typedObjectHandle" in record || "objectHandle" in record) && ("typedClassId" in record || "classId" in record))
  ) {
    return path;
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const nested = findForbiddenGodotHandlePath(value[index], `${path}[${index}]`, seen);
      if (nested) return nested;
    }
    return undefined;
  }

  for (const [key, nestedValue] of Object.entries(record)) {
    const nested = findForbiddenGodotHandlePath(nestedValue, `${path}.${key}`, seen);
    if (nested) return nested;
  }
  return undefined;
}
