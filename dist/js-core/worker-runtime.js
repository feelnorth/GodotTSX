export function createJsBradgeWorkerRuntime(options) {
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
                    const envelope = {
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
export function validateWorkerPayload(value) {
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
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer)) {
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
function getNativeMtScope() {
    return globalThis;
}
function getOrCreateWorkerTaskMap() {
    const g = getNativeMtScope();
    if (!(g.__jsb_wt instanceof Map)) {
        const map = new Map();
        try {
            Object.defineProperty(globalThis, "__jsb_wt", {
                value: map,
                configurable: true,
                writable: true,
            });
        }
        catch {
            g.__jsb_wt = map;
        }
    }
    return g.__jsb_wt;
}
const cachedDevExportSpecs = new WeakMap();
function resolveFunctionWorkerTarget(fn) {
    if (typeof fn.__jbTaskId === "string" && fn.__jbTaskId.length > 0) {
        return { taskId: fn.__jbTaskId, exportSpec: "" };
    }
    if (typeof fn._w === "string" && fn._w.length > 0) {
        return { taskId: "", exportSpec: fn._w };
    }
    const cached = cachedDevExportSpecs.get(fn);
    if (cached) {
        return { taskId: "", exportSpec: cached };
    }
    const g = getNativeMtScope();
    const modCache = g.__jsbradgeNativeModuleCache;
    if (modCache && typeof modCache === "object") {
        for (const modId of Object.keys(modCache)) {
            const mod = modCache[modId];
            const ex = mod && mod.exports;
            if (ex && (typeof ex === "object" || typeof ex === "function")) {
                for (const k of Object.keys(ex)) {
                    if (ex[k] === fn) {
                        const spec = `${modId}::${k}`;
                        cachedDevExportSpecs.set(fn, spec);
                        return { taskId: "", exportSpec: spec };
                    }
                }
            }
        }
    }
    return { taskId: "", exportSpec: "" };
}
function isTransferBox(val) {
    return (val !== null &&
        typeof val === "object" &&
        val.__jbTransferBox === true &&
        "value" in val);
}
/**
 * Registers a reusable pure-TypeScript background task callable by `WorkerPool.run(task, ...args)`.
 * Works identically in development HMR builds and AST-obfuscated `.jse` shipping builds.
 */
export function defineWorkerTask(taskId, fn) {
    const cleanId = String(taskId || "").trim();
    if (!cleanId) {
        throw new TypeError("defineWorkerTask requires a non-empty taskId.");
    }
    const map = getOrCreateWorkerTaskMap();
    map.set(cleanId, fn);
    try {
        Object.defineProperty(fn, "__jbTaskId", {
            value: cleanId,
            configurable: true,
        });
    }
    catch {
        // Function may be frozen; wrap transparently if needed.
        const wrapper = ((...args) => fn(...args));
        Object.defineProperty(wrapper, "__jbTaskId", {
            value: cleanId,
            configurable: true,
        });
        map.set(cleanId, wrapper);
        return wrapper;
    }
    return fn;
}
/**
 * Returns `true` when executing inside a background Worker Isolate rather than Godot's main thread.
 */
export function isWorkerThread() {
    return Boolean(getNativeMtScope().__jsbradgeIsWorkerThread);
}
/**
 * Returns the native OS thread identifier of the calling Isolate (`0` if unavailable).
 */
export function currentOsThreadId() {
    const id = getNativeMtScope().__jsbradgeOsThreadId;
    return typeof id === "number" ? id : 0;
}
export const WorkerPool = {
    /**
     * Marks an `ArrayBuffer` or `TypedArray` input argument for zero-copy ownership transfer
     * (`Transferable` detach) into the Worker Isolate instead of structured cloning.
     * Note: `SharedArrayBuffer` views and Worker return buffers are already zero-copy automatically.
     */
    transfer(bufferOrView) {
        return {
            __jbTransferBox: true,
            value: bufferOrView,
        };
    },
    /**
     * Returns `true` when backed by native multi-Isolate V8 background threads with zero-copy `BackingStore` support.
     */
    isMultiThreaded() {
        return typeof getNativeMtScope().__jsb_wp === "function";
    },
    /**
     * Configures WorkerPool limits (such as `maxWorkers`) and returns current pool telemetry.
     */
    configure(options) {
        const g = getNativeMtScope();
        if (typeof g.__jsb_wc === "function") {
            const raw = g.__jsb_wc(options?.maxWorkers);
            return {
                multiThreaded: true,
                maxWorkers: raw.maxWorkers,
                activeWorkers: raw.activeWorkers,
                completedTasks: raw.completedTasks,
                mainOsThreadId: raw.mainOsThreadId,
            };
        }
        return {
            multiThreaded: false,
            maxWorkers: 0,
            activeWorkers: 0,
            completedTasks: 0,
            mainOsThreadId: currentOsThreadId(),
        };
    },
    /**
     * Returns current WorkerPool thread count and completed task metrics.
     */
    stats() {
        return WorkerPool.configure();
    },
    /**
     * Executes a module-exported TypeScript function or `defineWorkerTask(...)` handle on a background
     * V8 Worker Isolate and resolves the returned `Promise` on Godot's main thread at frame safepoint.
     *
     * - Inside the worker function, 100% standard TypeScript (`class`, `Map`, `JSON`, `TextDecoder`, etc.) is supported.
     * - `SharedArrayBuffer` views, `WorkerPool.transfer(buf)` inputs, and returned `TypedArray`/`ArrayBuffer`s cross Isolates with **0 byte copies**.
     * - On single-threaded or minigame hosts without zero-copy `BackingStore` support, runs asynchronously without incurring `postMessage` deep-copy overhead.
     */
    run(fn, ...args) {
        const rawArgs = new Array(args.length);
        const transferList = [];
        for (let i = 0; i < args.length; i += 1) {
            const item = args[i];
            if (isTransferBox(item)) {
                rawArgs[i] = item.value;
                transferList.push(item.value);
            }
            else {
                rawArgs[i] = item;
            }
        }
        const g = getNativeMtScope();
        const dispatch = g.__jsb_wp;
        if (typeof dispatch === "function" && !g.__jsbradgeIsWorkerThread) {
            const target = resolveFunctionWorkerTarget(fn);
            if (!target.taskId && !target.exportSpec) {
                return Promise.reject(new Error("JSB_WORKER_TASK_UNRESOLVED: Pass an `export function` from a module or wrap inline functions with `defineWorkerTask(name, fn)`."));
            }
            return new Promise((resolve, reject) => {
                dispatch(target.taskId, target.exportSpec, rawArgs, transferList, resolve, reject);
            });
        }
        return Promise.resolve().then(() => fn(...rawArgs));
    },
};
export function parallelFor(kernel, firstArg, ...rest) {
    const isBufferFirst = ArrayBuffer.isView(firstArg);
    const count = Math.trunc(Number(isBufferFirst ? rest[0] : firstArg));
    if (!(count > 0)) {
        return;
    }
    const slotId = kernel?._s;
    const nativeParallel = getNativeMtScope().__jsb_ap;
    if (typeof slotId === "number" && typeof nativeParallel === "function") {
        if (isBufferFirst) {
            nativeParallel(slotId, 1, count, 0, firstArg, ...rest.slice(1));
        }
        else {
            nativeParallel(slotId, 0, count, 0, ...rest);
        }
        return;
    }
    const fn = kernel;
    if (isBufferFirst) {
        fn(firstArg, 0, count, ...rest.slice(1));
    }
    else {
        fn(0, count, ...rest);
    }
}
/**
 * Executes a `*.aot.ts` compute function asynchronously on Godot's native `WorkerThreadPool` (`add_native_task`)
 * without blocking main-thread rendering, pinning any `TypedArray` `BackingStore`s in place with **zero memory copies**,
 * and resolving the `Promise` on Godot's main thread inside `_frame()`.
 *
 * Ideal for heavy post-download binary verification, hashing, decryption, or decompression.
 */
export function runTaskAsync(kernel, ...args) {
    const slotId = kernel?._s;
    const nativeAsyncAot = getNativeMtScope().__jsb_aa;
    if (typeof slotId === "number" && typeof nativeAsyncAot === "function") {
        return new Promise((resolve, reject) => {
            nativeAsyncAot(slotId, args, resolve, reject);
        });
    }
    return Promise.resolve().then(() => kernel(...args));
}
