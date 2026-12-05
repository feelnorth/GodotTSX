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
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer)) {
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

// ============================================================================
// Tier 1: Zero-Copy Multi-Isolate TypeScript WorkerPool (Task.Run equivalent)
// ============================================================================

export type WorkerTransferableBuffer =
  | ArrayBuffer
  | Uint8Array
  | Uint8ClampedArray
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array
  | Float64Array
  | BigInt64Array
  | BigUint64Array
  | DataView;

export interface WorkerTransferBox<T extends WorkerTransferableBuffer = WorkerTransferableBuffer> {
  readonly __jbTransferBox: true;
  readonly value: T;
}

export type UnwrapWorkerArg<T> = T extends WorkerTransferBox<infer U> ? U : T;

export type WrapWorkerArgs<TArgs extends readonly unknown[]> = {
  [K in keyof TArgs]: TArgs[K] | (TArgs[K] extends WorkerTransferableBuffer ? WorkerTransferBox<TArgs[K]> : never);
};

export interface WorkerTaskCallable<TArgs extends readonly unknown[] = unknown[], TResult = unknown> {
  (...args: TArgs): TResult;
  readonly __jbTaskId?: string;
  readonly _w?: string;
}

export interface WorkerPoolConfigureOptions {
  readonly maxWorkers?: number;
}

export interface WorkerPoolStats {
  readonly multiThreaded: boolean;
  readonly maxWorkers: number;
  readonly activeWorkers: number;
  readonly completedTasks: number;
  readonly mainOsThreadId: number;
}

interface NativeMultithreadGlobalScope {
  __jsb_wt?: Map<string, (...args: unknown[]) => unknown>;
  __jsb_wp?: (
    taskId: string,
    exportSpec: string,
    argsArray: unknown[],
    transferList: unknown[],
    resolve: (value: unknown) => void,
    reject: (reason: unknown) => void,
  ) => void;
  __jsb_wc?: (maxWorkers?: number) => {
    maxWorkers: number;
    activeWorkers: number;
    completedTasks: number;
    mainOsThreadId: number;
  };
  __jsb_ap?: (
    slotId: number,
    rangeOffset: number,
    totalCount: number,
    grainSize: number,
    ...args: unknown[]
  ) => void;
  __jsb_aa?: (
    slotId: number,
    argsArray: readonly unknown[],
    resolve: (value: unknown) => void,
    reject: (reason: unknown) => void,
  ) => void;
  __jsbradgeIsWorkerThread?: boolean;
  __jsbradgeOsThreadId?: number;
  __jsbradgeNativeModuleCache?: Record<string, { id: string; exports: Record<string, unknown> }>;
}

function getNativeMtScope(): NativeMultithreadGlobalScope {
  return globalThis as unknown as NativeMultithreadGlobalScope;
}

function getOrCreateWorkerTaskMap(): Map<string, (...args: unknown[]) => unknown> {
  const g = getNativeMtScope();
  if (!(g.__jsb_wt instanceof Map)) {
    const map = new Map<string, (...args: unknown[]) => unknown>();
    try {
      Object.defineProperty(globalThis, "__jsb_wt", {
        value: map,
        configurable: true,
        writable: true,
      });
    } catch {
      g.__jsb_wt = map;
    }
  }
  return g.__jsb_wt!;
}

const cachedDevExportSpecs = new WeakMap<(...args: never[]) => unknown, string>();

function resolveFunctionWorkerTarget(fn: WorkerTaskCallable<never[], unknown>): {
  taskId: string;
  exportSpec: string;
} {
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
          if ((ex as Record<string, unknown>)[k] === fn) {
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

function isTransferBox(val: unknown): val is WorkerTransferBox {
  return (
    val !== null &&
    typeof val === "object" &&
    (val as { __jbTransferBox?: unknown }).__jbTransferBox === true &&
    "value" in (val as Record<string, unknown>)
  );
}

/**
 * Registers a reusable pure-TypeScript background task callable by `WorkerPool.run(task, ...args)`.
 * Works identically in development HMR builds and AST-obfuscated `.jse` shipping builds.
 */
export function defineWorkerTask<TArgs extends readonly unknown[], TResult>(
  taskId: string,
  fn: (...args: TArgs) => TResult,
): WorkerTaskCallable<TArgs, TResult> {
  const cleanId = String(taskId || "").trim();
  if (!cleanId) {
    throw new TypeError("defineWorkerTask requires a non-empty taskId.");
  }
  const map = getOrCreateWorkerTaskMap();
  map.set(cleanId, fn as unknown as (...args: unknown[]) => unknown);
  try {
    Object.defineProperty(fn, "__jbTaskId", {
      value: cleanId,
      configurable: true,
    });
  } catch {
    // Function may be frozen; wrap transparently if needed.
    const wrapper = ((...args: TArgs) => fn(...args)) as WorkerTaskCallable<TArgs, TResult>;
    Object.defineProperty(wrapper, "__jbTaskId", {
      value: cleanId,
      configurable: true,
    });
    map.set(cleanId, wrapper as unknown as (...args: unknown[]) => unknown);
    return wrapper;
  }
  return fn as WorkerTaskCallable<TArgs, TResult>;
}

/**
 * Returns `true` when executing inside a background Worker Isolate rather than Godot's main thread.
 */
export function isWorkerThread(): boolean {
  return Boolean(getNativeMtScope().__jsbradgeIsWorkerThread);
}

/**
 * Returns the native OS thread identifier of the calling Isolate (`0` if unavailable).
 */
export function currentOsThreadId(): number {
  const id = getNativeMtScope().__jsbradgeOsThreadId;
  return typeof id === "number" ? id : 0;
}

export const WorkerPool = {
  /**
   * Marks an `ArrayBuffer` or `TypedArray` input argument for zero-copy ownership transfer
   * (`Transferable` detach) into the Worker Isolate instead of structured cloning.
   * Note: `SharedArrayBuffer` views and Worker return buffers are already zero-copy automatically.
   */
  transfer<T extends WorkerTransferableBuffer>(bufferOrView: T): WorkerTransferBox<T> {
    return {
      __jbTransferBox: true,
      value: bufferOrView,
    };
  },

  /**
   * Returns `true` when backed by native multi-Isolate V8 background threads with zero-copy `BackingStore` support.
   */
  isMultiThreaded(): boolean {
    return typeof getNativeMtScope().__jsb_wp === "function";
  },

  /**
   * Configures WorkerPool limits (such as `maxWorkers`) and returns current pool telemetry.
   */
  configure(options?: WorkerPoolConfigureOptions): WorkerPoolStats {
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
  stats(): WorkerPoolStats {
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
  run<TArgs extends readonly unknown[], TResult>(
    fn: (...args: TArgs) => TResult,
    ...args: WrapWorkerArgs<TArgs>
  ): Promise<Awaited<TResult>> {
    const rawArgs: unknown[] = new Array(args.length);
    const transferList: unknown[] = [];
    for (let i = 0; i < args.length; i += 1) {
      const item = args[i];
      if (isTransferBox(item)) {
        rawArgs[i] = item.value;
        transferList.push(item.value);
      } else {
        rawArgs[i] = item;
      }
    }

    const g = getNativeMtScope();
    const dispatch = g.__jsb_wp;
    if (typeof dispatch === "function" && !g.__jsbradgeIsWorkerThread) {
      const target = resolveFunctionWorkerTarget(fn as unknown as WorkerTaskCallable<never[], unknown>);
      if (!target.taskId && !target.exportSpec) {
        return Promise.reject(
          new Error(
            "JSB_WORKER_TASK_UNRESOLVED: Pass an `export function` from a module or wrap inline functions with `defineWorkerTask(name, fn)`.",
          ),
        );
      }
      return new Promise<Awaited<TResult>>((resolve, reject) => {
        dispatch(
          target.taskId,
          target.exportSpec,
          rawArgs,
          transferList,
          resolve as (v: unknown) => void,
          reject,
        );
      });
    }

    return Promise.resolve().then(() => fn(...(rawArgs as unknown as TArgs))) as Promise<Awaited<TResult>>;
  },
};

// ============================================================================
// Tier 2: Zero-Copy Parallel AOT Compute on Godot WorkerThreadPool (Burst Job)
// ============================================================================

export type AotTypedArray =
  | Float32Array
  | Float64Array
  | Int32Array
  | Uint32Array
  | Uint8Array
  | Uint8ClampedArray;

export type AotKernelArg = number | boolean | string | AotTypedArray;

interface AotCompiledFunctionMeta {
  readonly _s?: number;
}

/**
 * Executes a `*.aot.ts` data-parallel kernel synchronously across all CPU cores on Godot's native
 * `WorkerThreadPool` (`add_native_group_task`) with **zero memory copies** (`0` GC, sub-millisecond same-frame completion).
 *
 * In plain TypeScript development mode (before AOT machine-code compilation), seamlessly executes
 * `kernel(buf, 0, count, ...args)` directly so VS Code `F5` breakpoints and `Ctrl+S` HMR work identically.
 */
export function parallelFor<TBuf extends AotTypedArray, TArgs extends readonly AotKernelArg[]>(
  kernel: (buf: TBuf, begin: number, end: number, ...args: TArgs) => void,
  buf: TBuf,
  count: number,
  ...args: TArgs
): void;
export function parallelFor<TArgs extends readonly AotKernelArg[]>(
  kernel: (begin: number, end: number, ...args: TArgs) => void,
  count: number,
  ...args: TArgs
): void;
export function parallelFor(kernel: (...kArgs: never[]) => void, firstArg: unknown, ...rest: unknown[]): void {
  const isBufferFirst = ArrayBuffer.isView(firstArg);
  const count = Math.trunc(Number(isBufferFirst ? rest[0] : firstArg));
  if (!(count > 0)) {
    return;
  }

  const slotId = (kernel as unknown as AotCompiledFunctionMeta)?._s;
  const nativeParallel = getNativeMtScope().__jsb_ap;
  if (typeof slotId === "number" && typeof nativeParallel === "function") {
    if (isBufferFirst) {
      nativeParallel(slotId, 1, count, 0, firstArg, ...rest.slice(1));
    } else {
      nativeParallel(slotId, 0, count, 0, ...rest);
    }
    return;
  }

  const fn = kernel as unknown as (...callArgs: unknown[]) => void;
  if (isBufferFirst) {
    fn(firstArg, 0, count, ...rest.slice(1));
  } else {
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
export function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(
  kernel: (...args: TArgs) => TResult,
  ...args: TArgs
): Promise<Awaited<TResult>> {
  const slotId = (kernel as unknown as AotCompiledFunctionMeta)?._s;
  const nativeAsyncAot = getNativeMtScope().__jsb_aa;
  if (typeof slotId === "number" && typeof nativeAsyncAot === "function") {
    return new Promise<Awaited<TResult>>((resolve, reject) => {
      nativeAsyncAot(slotId, args, resolve as (v: unknown) => void, reject);
    });
  }
  return Promise.resolve().then(() => kernel(...args)) as Promise<Awaited<TResult>>;
}
