"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.createGodotTSXWorkerRuntime = createGodotTSXWorkerRuntime;
exports.validateWorkerPayload = validateWorkerPayload;
function createGodotTSXWorkerRuntime(options) {
    const diagnostics = [];
    const globalScope = options.globalScope ?? globalThis;
    const WorkerCtor = globalScope.Worker;
    const minigameUnsupported = options.platform === "wechat" || options.platform === "douyin";
    const workerSupported = !minigameUnsupported && typeof WorkerCtor === "function";
    if (!workerSupported) {
        diagnostics.push({
            code: "JSB_WORKER_UNSUPPORTED",
            message: minigameUnsupported
                ? `${options.platform} host JSVM does not expose a commercial Worker runtime in this target.`
                : "Worker constructor is not available in the current JS runtime.",
            detail: { platform: options.platform },
        });
    }
    return {
        contract: "godottsx-worker-runtime-v1",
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
                    const envelope = {
                        contract: "godottsx-worker-message-v1",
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
function validateWorkerPayload(value) {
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
function findForbiddenGodotHandlePath(value, path = "$", seen = new Set()) {
    if (value === null || typeof value !== "object") {
        return undefined;
    }
    if (seen.has(value)) {
        return undefined;
    }
    seen.add(value);
    const record = value;
    if (record.__godotType === "TypedObjectRef" ||
        typeof record.call === "function" ||
        (("typedObjectHandle" in record || "objectHandle" in record) && ("typedClassId" in record || "classId" in record))) {
        return path;
    }
    if (Array.isArray(value)) {
        for (let index = 0; index < value.length; index += 1) {
            const nested = findForbiddenGodotHandlePath(value[index], `${path}[${index}]`, seen);
            if (nested)
                return nested;
        }
        return undefined;
    }
    for (const [key, nestedValue] of Object.entries(record)) {
        const nested = findForbiddenGodotHandlePath(nestedValue, `${path}.${key}`, seen);
        if (nested)
            return nested;
    }
    return undefined;
}
