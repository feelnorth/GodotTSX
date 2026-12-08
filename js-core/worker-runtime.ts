export type GodotTSXWorkerPlatform = "editor" | "windows" | "android" | "wechat" | "douyin";

export interface GodotTSXWorkerDiagnostic {
  readonly code:
    | "JSB_WORKER_UNSUPPORTED"
    | "JSB_WORKER_GODOT_HANDLE_FORBIDDEN"
    | "JSB_WORKER_MESSAGE_INVALID";
  readonly message: string;
  readonly detail?: unknown;
}

export interface GodotTSXWorkerPayloadValidation {
  readonly ok: boolean;
  readonly diagnostic?: GodotTSXWorkerDiagnostic;
}

export interface GodotTSXWorkerMessage {
  readonly contract: "godottsx-worker-message-v1";
  readonly moduleId: string;
  readonly type: string;
  readonly payload?: unknown;
}

export interface GodotTSXWorkerOptions {
  readonly moduleId: string;
  readonly scriptUrl: string;
}

export interface GodotTSXWorkerHandle {
  readonly moduleId: string;
  post(message: { readonly type: string; readonly payload?: unknown }): void;
  terminate(): void;
}

interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
}

type WorkerConstructorLike = new (scriptUrl: string) => WorkerLike;

export interface GodotTSXWorkerRuntimeOptions {
  readonly platform: GodotTSXWorkerPlatform;
  readonly globalScope?: { readonly Worker?: WorkerConstructorLike };
}

export interface GodotTSXWorkerRuntime {
  readonly contract: "godottsx-worker-runtime-v1";
  readonly platform: GodotTSXWorkerPlatform;
  readonly workerSupported: boolean;
  readonly diagnostics: readonly GodotTSXWorkerDiagnostic[];
  createWorker(options: GodotTSXWorkerOptions): GodotTSXWorkerHandle;
}

export function createGodotTSXWorkerRuntime(options: GodotTSXWorkerRuntimeOptions): GodotTSXWorkerRuntime {
  const diagnostics: GodotTSXWorkerDiagnostic[] = [];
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
          const envelope: GodotTSXWorkerMessage = {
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

export function validateWorkerPayload(value: unknown): GodotTSXWorkerPayloadValidation {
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

export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  onabort?: ((ev?: unknown) => void) | null;
  addEventListener?(
    type: "abort",
    listener: () => void,
    options?: { readonly once?: boolean } | boolean,
  ): void;
  removeEventListener?(type: "abort", listener: () => void): void;
}

export class WorkerAbortSignal implements AbortSignalLike {
  private _aborted = false;
  private _reason: unknown = undefined;
  private readonly _listeners = new Set<() => void>();
  public onabort: ((ev?: unknown) => void) | null = null;

  public get aborted(): boolean {
    return this._aborted;
  }

  public get reason(): unknown {
    return this._reason;
  }

  public addEventListener(_type: "abort", listener: () => void): void {
    if (typeof listener !== "function" || this._aborted) {
      return;
    }
    this._listeners.add(listener);
  }

  public removeEventListener(_type: "abort", listener: () => void): void {
    this._listeners.delete(listener);
  }

  public throwIfAborted(): void {
    if (this._aborted) {
      throw this._reason ?? new Error("JSB_WORKER_TASK_ABORTED: Operation was aborted.");
    }
  }

  /** @internal */
  public _triggerAbort(reason?: unknown): void {
    if (this._aborted) return;
    this._aborted = true;
    this._reason =
      reason !== undefined
        ? reason
        : new Error("JSB_WORKER_TASK_ABORTED: Worker task was aborted.");
    const snapshot = Array.from(this._listeners);
    this._listeners.clear();
    if (typeof this.onabort === "function") {
      try {
        this.onabort({ type: "abort", target: this });
      } catch {
        // ignore user handler exceptions
      }
    }
    for (const fn of snapshot) {
      try {
        fn();
      } catch {
        // ignore user handler exceptions
      }
    }
  }

  public static abort(reason?: unknown): WorkerAbortSignal {
    const sig = new WorkerAbortSignal();
    sig._triggerAbort(reason);
    return sig;
  }
}

export class WorkerAbortController {
  public readonly signal: WorkerAbortSignal = new WorkerAbortSignal();

  public abort(reason?: unknown): void {
    this.signal._triggerAbort(reason);
  }
}

// Install spec-compatible AbortController / AbortSignal on bare V8, QuickJS, JSC, or minigame JSVMs
(function ensureGlobalAbortControllerPolyfill() {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.AbortController === "undefined") {
    try {
      Object.defineProperty(globalThis, "AbortController", {
        value: WorkerAbortController,
        configurable: true,
        writable: true,
      });
    } catch {
      g.AbortController = WorkerAbortController;
    }
  }
  if (typeof g.AbortSignal === "undefined") {
    try {
      Object.defineProperty(globalThis, "AbortSignal", {
        value: WorkerAbortSignal,
        configurable: true,
        writable: true,
      });
    } catch {
      g.AbortSignal = WorkerAbortSignal;
    }
  }
})();

export interface WorkerRunOptions {
  readonly signal?: AbortSignalLike;
  readonly timeoutMs?: number;
}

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

export interface GodotTSXWasmAotDispatcher {
  callSync(slotId: number, ...args: unknown[]): unknown;
  parallelRange(slotId: number, rangeOffset: number, totalCount: number, ...args: unknown[]): void;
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
    timeoutMs?: number,
  ) => number | void;
  __jsb_wx?: (jobId: number, reasonText?: string, reasonKind?: number) => boolean;
  __jsb_wc?: (maxWorkers?: number) => {
    maxWorkers: number;
    activeWorkers: number;
    completedTasks: number;
    mainOsThreadId: number;
  };
  __jsb_a?: (slotId: number, ...args: unknown[]) => unknown;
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
    timeoutMs?: number,
  ) => number | void;
  __jsb_wasm_aot?: GodotTSXWasmAotDispatcher;
  __godottsxIsWorkerThread?: boolean;
  __godottsxOsThreadId?: number;
  __godottsxNativeModuleCache?: Record<string, { id: string; exports: Record<string, unknown> }>;
  setTimeout?: (cb: () => void, ms?: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  TextEncoder?: new () => { encode(input: string): Uint8Array };
  TextDecoder?: new (label?: string) => { decode(input: Uint8Array): string };
}

function getNativeMtScope(): NativeMultithreadGlobalScope {
  return globalThis as unknown as NativeMultithreadGlobalScope;
}

function normalizeAbortReasonText(signal: AbortSignalLike | undefined): string {
  if (!signal) return "";
  const r = signal.reason;
  if (typeof r === "string") return r;
  if (r instanceof Error && typeof r.message === "string") return r.message;
  return "";
}

function createAbortedTaskError(signal: AbortSignalLike | undefined): Error {
  const detail = normalizeAbortReasonText(signal);
  if (detail && detail.includes("JSB_WORKER_TASK_ABORTED")) {
    return new Error(detail);
  }
  return new Error(
    detail
      ? `JSB_WORKER_TASK_ABORTED: ${detail}`
      : "JSB_WORKER_TASK_ABORTED: Worker task was aborted.",
  );
}

function attachAbortSignalListener(
  signal: AbortSignalLike | undefined,
  onAbort: () => void,
): () => void {
  if (!signal) {
    return () => {};
  }
  if (typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", onAbort, { once: true });
    return () => {
      if (typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
    };
  }
  const prevOnAbort = signal.onabort;
  signal.onabort = (ev?: unknown) => {
    if (typeof prevOnAbort === "function") {
      prevOnAbort(ev);
    }
    onAbort();
  };
  return () => {
    if (signal.onabort !== prevOnAbort) {
      signal.onabort = prevOnAbort ?? null;
    }
  };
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
  const modCache = g.__godottsxNativeModuleCache;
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

function isWorkerRunOptions(val: unknown): val is WorkerRunOptions {
  return val !== null && typeof val === "object" && typeof val !== "function";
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
  return Boolean(getNativeMtScope().__godottsxIsWorkerThread);
}

/**
 * Returns the native OS thread identifier of the calling Isolate (`0` if unavailable).
 */
export function currentOsThreadId(): number {
  const id = getNativeMtScope().__godottsxOsThreadId;
  return typeof id === "number" ? id : 0;
}

function executeWorkerPoolRunInternal<TArgs extends readonly unknown[], TResult>(
  options: WorkerRunOptions | undefined,
  fn: (...args: TArgs) => TResult,
  args: WrapWorkerArgs<TArgs>,
): Promise<Awaited<TResult>> {
  const signal = options?.signal;
  if (signal?.aborted) {
    return Promise.reject(createAbortedTaskError(signal));
  }

  const rawTimeout = options?.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === "number" && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : 0;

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
  if (typeof dispatch === "function" && !g.__godottsxIsWorkerThread) {
    const target = resolveFunctionWorkerTarget(fn as unknown as WorkerTaskCallable<never[], unknown>);
    if (!target.taskId && !target.exportSpec) {
      return Promise.reject(
        new Error(
          "JSB_WORKER_TASK_UNRESOLVED: Pass an `export function` from a module or wrap inline functions with `defineWorkerTask(name, fn)`.",
        ),
      );
    }
    return new Promise<Awaited<TResult>>((resolve, reject) => {
      let settled = false;
      let nativeJobId = 0;
      let detachAbort = () => {};

      const finishResolve = (value: unknown) => {
        if (settled) return;
        settled = true;
        detachAbort();
        resolve(value as Awaited<TResult>);
      };
      const finishReject = (reason: unknown) => {
        if (settled) return;
        settled = true;
        detachAbort();
        reject(reason);
      };

      const maybeId = dispatch(
        target.taskId,
        target.exportSpec,
        rawArgs,
        transferList,
        finishResolve,
        finishReject,
        timeoutMs > 0 ? timeoutMs : undefined,
      );
      if (typeof maybeId === "number" && maybeId > 0) {
        nativeJobId = maybeId;
      }

      if (!settled && signal) {
        if (signal.aborted) {
          if (nativeJobId > 0 && typeof g.__jsb_wx === "function") {
            g.__jsb_wx(nativeJobId, normalizeAbortReasonText(signal), 1);
          } else {
            finishReject(createAbortedTaskError(signal));
          }
        } else {
          detachAbort = attachAbortSignalListener(signal, () => {
            if (settled) return;
            if (nativeJobId > 0 && typeof g.__jsb_wx === "function") {
              g.__jsb_wx(nativeJobId, normalizeAbortReasonText(signal), 1);
            } else {
              finishReject(createAbortedTaskError(signal));
            }
          });
        }
      }
    });
  }

  return new Promise<Awaited<TResult>>((resolve, reject) => {
    let settled = false;
    let timerHandle: unknown;
    const setTimer = g.setTimeout;
    const clearTimer = g.clearTimeout;
    const cleanup = attachAbortSignalListener(signal, () => {
      if (settled) return;
      settled = true;
      if (timerHandle !== undefined && typeof clearTimer === "function") {
        clearTimer(timerHandle);
      }
      reject(createAbortedTaskError(signal));
    });

    if (timeoutMs > 0 && typeof setTimer === "function") {
      timerHandle = setTimer(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("JSB_WORKER_TASK_TIMEOUT: Worker task exceeded timeoutMs."));
      }, timeoutMs);
    }

    Promise.resolve()
      .then(() => {
        if (settled) return undefined as unknown as TResult;
        if (signal?.aborted) {
          throw createAbortedTaskError(signal);
        }
        return fn(...(rawArgs as unknown as TArgs));
      })
      .then(
        (res) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (timerHandle !== undefined && typeof clearTimer === "function") {
            clearTimer(timerHandle);
          }
          resolve(res as Awaited<TResult>);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (timerHandle !== undefined && typeof clearTimer === "function") {
            clearTimer(timerHandle);
          }
          reject(err);
        },
      );
  });
}

export interface GodotTSXWorkerPoolApi {
  transfer<T extends WorkerTransferableBuffer>(bufferOrView: T): WorkerTransferBox<T>;
  isMultiThreaded(): boolean;
  configure(options?: WorkerPoolConfigureOptions): WorkerPoolStats;
  stats(): WorkerPoolStats;
  run<TArgs extends readonly unknown[], TResult>(
    fn: (...args: TArgs) => TResult,
    ...args: WrapWorkerArgs<TArgs>
  ): Promise<Awaited<TResult>>;
  run<TArgs extends readonly unknown[], TResult>(
    options: WorkerRunOptions,
    fn: (...args: TArgs) => TResult,
    ...args: WrapWorkerArgs<TArgs>
  ): Promise<Awaited<TResult>>;
  runWithOptions<TArgs extends readonly unknown[], TResult>(
    options: WorkerRunOptions,
    fn: (...args: TArgs) => TResult,
    ...args: WrapWorkerArgs<TArgs>
  ): Promise<Awaited<TResult>>;
}

export const WorkerPool: GodotTSXWorkerPoolApi = {
  transfer<T extends WorkerTransferableBuffer>(bufferOrView: T): WorkerTransferBox<T> {
    return {
      __jbTransferBox: true,
      value: bufferOrView,
    };
  },

  isMultiThreaded(): boolean {
    return typeof getNativeMtScope().__jsb_wp === "function";
  },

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

  stats(): WorkerPoolStats {
    return WorkerPool.configure();
  },

  run<TArgs extends readonly unknown[], TResult>(
    first: ((...args: TArgs) => TResult) | WorkerRunOptions,
    ...rest: unknown[]
  ): Promise<Awaited<TResult>> {
    if (isWorkerRunOptions(first)) {
      const fn = rest[0] as (...args: TArgs) => TResult;
      if (typeof fn !== "function") {
        return Promise.reject(
          new TypeError("WorkerPool.run(options, fn, ...args) requires a function as second argument."),
        );
      }
      return executeWorkerPoolRunInternal(first, fn, rest.slice(1) as unknown as WrapWorkerArgs<TArgs>);
    }
    return executeWorkerPoolRunInternal(undefined, first, rest as unknown as WrapWorkerArgs<TArgs>);
  },

  runWithOptions<TArgs extends readonly unknown[], TResult>(
    options: WorkerRunOptions,
    fn: (...args: TArgs) => TResult,
    ...args: WrapWorkerArgs<TArgs>
  ): Promise<Awaited<TResult>> {
    return executeWorkerPoolRunInternal(options, fn, args);
  },
};

// ============================================================================
// Tier 2: Zero-Copy Parallel AOT Compute (Native C++ & Web/Minigame Wasm SIMD)
// ============================================================================

export interface AotStructByteViewLike {
  readonly bytes: Uint8Array;
  readonly byteStride: number;
  readonly length: number;
}

export type AotTypedArray =
  | Float32Array
  | Float64Array
  | Int32Array
  | Uint32Array
  | Uint8Array
  | Uint8ClampedArray;

export type AotBufferView = AotTypedArray | AotStructByteViewLike;

export type AotKernelArg = number | boolean | string | AotBufferView;

interface AotCompiledFunctionMeta {
  readonly _s?: number;
}

export interface WasmLinearMemoryLike {
  readonly buffer: ArrayBufferLike;
  grow(pages: number): number;
}

export interface WasmAotModuleExports {
  readonly memory: WasmLinearMemoryLike;
  jb_wasm_init?(slotMask: number, keyLo: number, keyHi: number): void;
  jb_wasm_arena_reset(): void;
  jb_wasm_arena_alloc(byteLength: number): number;
  jb_wasm_dispatch(slotId: number, argc: number, argvPtr: number, outResPtr: number): number;
  jb_wasm_parallel_range(
    slotId: number,
    rangeOffset: number,
    begin: number,
    end: number,
    baseArgc: number,
    baseArgvPtr: number,
  ): number;
}

export interface WasmSideModuleExportsLike {
  jb_wasm_init?(slotMask: number, keyLo: number, keyHi: number): void;
  _jb_wasm_init?(slotMask: number, keyLo: number, keyHi: number): void;
  jb_wasm_arena_reset?(): void;
  _jb_wasm_arena_reset?(): void;
  jb_wasm_arena_alloc?(byteLength: number): number;
  _jb_wasm_arena_alloc?(byteLength: number): number;
  jb_wasm_dispatch?(slotId: number, argc: number, argvPtr: number, outResPtr: number): number;
  _jb_wasm_dispatch?(slotId: number, argc: number, argvPtr: number, outResPtr: number): number;
  jb_wasm_parallel_range?(
    slotId: number,
    rangeOffset: number,
    begin: number,
    end: number,
    baseArgc: number,
    baseArgvPtr: number,
  ): number;
  _jb_wasm_parallel_range?(
    slotId: number,
    rangeOffset: number,
    begin: number,
    end: number,
    baseArgc: number,
    baseArgvPtr: number,
  ): number;
  __wasm_apply_data_relocs?(): void;
  __wasm_call_ctors?(): void;
}

export interface InstallWasmAotOptions {
  readonly sessionSlotMask?: number;
  readonly constKeyLo?: number;
  readonly constKeyHi?: number;
}

function utf8EncodeAsciiOrMultiByte(str: string): Uint8Array {
  const TextEncoderCtor = getNativeMtScope().TextEncoder;
  if (typeof TextEncoderCtor === "function") {
    return new TextEncoderCtor().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xdc00 && c2 <= 0xdfff) {
        c = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        i += 1;
        bytes.push(
          0xf0 | (c >> 18),
          0x80 | ((c >> 12) & 0x3f),
          0x80 | ((c >> 6) & 0x3f),
          0x80 | (c & 0x3f),
        );
        continue;
      }
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function utf8DecodeBytes(bytes: Uint8Array): string {
  const TextDecoderCtor = getNativeMtScope().TextDecoder;
  if (typeof TextDecoderCtor === "function") {
    return new TextDecoderCtor("utf-8").decode(bytes);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function createWasmAotHostImports(getMemoryBuffer: () => ArrayBufferLike) {
  return {
    env: {
      jb_m1(op: number, x: number): number {
        switch (op | 0) {
          case 5: return Math.sin(x);
          case 6: return Math.cos(x);
          case 7: return Math.tan(x);
          case 8: return Math.asin(x);
          case 9: return Math.acos(x);
          case 10: return Math.atan(x);
          case 11: return Math.exp(x);
          case 12: return Math.log(x);
          case 13: return Math.log2(x);
          case 14: return Math.log10(x);
          default: return 0;
        }
      },
      jb_m2(op: number, x: number, y: number): number {
        switch (op | 0) {
          case 0: return x % y;
          case 1: return Math.pow(x, y);
          case 2: return Math.atan2(x, y);
          default: return 0;
        }
      },
      jb_f2s(val: number, dstPtr: number, cap: number): number {
        const s = String(val);
        const enc = utf8EncodeAsciiOrMultiByte(s);
        const n = Math.min(enc.byteLength, Math.max(0, (cap | 0) - 1));
        const u8 = new Uint8Array(getMemoryBuffer());
        if (n > 0) {
          u8.set(enc.subarray(0, n), dstPtr >>> 0);
        }
        u8[(dstPtr >>> 0) + n] = 0;
        return n;
      },
    },
  };
}

/**
 * Installs an instantiated `godottsx_aot.wasm` module into GodotTSX's AOT runtime bridge
 * so `parallelFor`, `runTaskAsync`, and direct `*.aot.ts` calls execute native Wasm SIMD code
 * on Web, WeChat Minigame (`WXWebAssembly`), and Douyin Minigame (`TTWebAssembly`).
 */
export function installWasmAotFromExports(
  wasmExports: WasmAotModuleExports,
  options?: InstallWasmAotOptions,
): GodotTSXWasmAotDispatcher {
  if (typeof wasmExports.jb_wasm_init === "function") {
    wasmExports.jb_wasm_init(
      (options?.sessionSlotMask ?? 0) >>> 0,
      (options?.constKeyLo ?? 0) >>> 0,
      (options?.constKeyHi ?? 0) >>> 0,
    );
  }

  const ensureAlloc = (byteLen: number): number => {
    const aligned = (Math.max(8, byteLen) + 7) & ~7;
    let ptr = wasmExports.jb_wasm_arena_alloc(aligned) >>> 0;
    if (ptr === 0) {
      const neededPages = Math.max(2, Math.ceil((aligned + 65536) / 65536));
      wasmExports.memory.grow(neededPages);
      ptr = wasmExports.jb_wasm_arena_alloc(aligned) >>> 0;
      if (ptr === 0) {
        throw new RangeError(`JSB_WASM_AOT_OOM: Cannot allocate ${byteLen} bytes in Wasm linear memory.`);
      }
    }
    return ptr;
  };

  interface WriteBackView {
    readonly targetBytes: Uint8Array;
    readonly wasmPtr: number;
    readonly byteLen: number;
  }

  const marshalArgs = (args: readonly unknown[]): { argvPtr: number; writeBacks: WriteBackView[] } => {
    const argc = args.length;
    const argvPtr = argc > 0 ? ensureAlloc(argc * 24) : 0;
    const writeBacks: WriteBackView[] = [];

    for (let i = 0; i < argc; i += 1) {
      const rawArg = args[i];
      const arg =
        !ArrayBuffer.isView(rawArg) &&
        rawArg !== null &&
        typeof rawArg === "object" &&
        (rawArg as { bytes?: unknown }).bytes instanceof Uint8Array
          ? (rawArg as { bytes: Uint8Array }).bytes
          : rawArg;
      const cellOff = argvPtr + i * 24;
      let tag = 0;
      let lenField = 0;
      let numField = 0;
      let ptrField = 0;

      if (typeof arg === "number") {
        tag = 1;
        numField = arg;
      } else if (typeof arg === "boolean") {
        tag = 2;
        numField = arg ? 1 : 0;
      } else if (typeof arg === "string") {
        tag = 3;
        const utf8 = utf8EncodeAsciiOrMultiByte(arg);
        lenField = utf8.byteLength;
        if (lenField > 0) {
          ptrField = ensureAlloc(lenField + 1);
          const memU8 = new Uint8Array(wasmExports.memory.buffer);
          memU8.set(utf8, ptrField);
          memU8[ptrField + lenField] = 0;
        }
      } else if (ArrayBuffer.isView(arg)) {
        if (arg instanceof Float32Array) tag = 4;
        else if (arg instanceof Float64Array) tag = 5;
        else if (arg instanceof Int32Array) tag = 6;
        else if (arg instanceof Uint32Array) tag = 7;
        else if (arg instanceof Uint8Array || arg instanceof Uint8ClampedArray) tag = 8;

        if (tag !== 0) {
          const typed = arg as AotTypedArray;
          lenField = typed.length;
          const byteLen = typed.byteLength;
          if (byteLen > 0) {
            if (typed.buffer === wasmExports.memory.buffer) {
              ptrField = typed.byteOffset;
            } else {
              ptrField = ensureAlloc(byteLen);
              const srcBytes = new Uint8Array(typed.buffer, typed.byteOffset, byteLen);
              new Uint8Array(wasmExports.memory.buffer, ptrField, byteLen).set(srcBytes);
              writeBacks.push({
                targetBytes: srcBytes,
                wasmPtr: ptrField,
                byteLen,
              });
            }
          }
        }
      }

      const dv = new DataView(wasmExports.memory.buffer, cellOff, 24);
      dv.setUint8(0, tag);
      dv.setUint8(1, 0);
      dv.setUint16(2, 0, true);
      dv.setUint32(4, lenField >>> 0, true);
      dv.setFloat64(8, numField, true);
      dv.setUint32(16, ptrField >>> 0, true);
      dv.setUint32(20, 0, true);
    }

    return { argvPtr, writeBacks };
  };

  const flushWriteBacks = (writeBacks: readonly WriteBackView[]) => {
    const buf = wasmExports.memory.buffer;
    for (let i = 0; i < writeBacks.length; i += 1) {
      const wb = writeBacks[i];
      wb.targetBytes.set(new Uint8Array(buf, wb.wasmPtr, wb.byteLen));
    }
  };

  const dispatcher: GodotTSXWasmAotDispatcher = {
    callSync(slotId: number, ...args: unknown[]): unknown {
      wasmExports.jb_wasm_arena_reset();
      try {
        const { argvPtr, writeBacks } = marshalArgs(args);
        const outResPtr = ensureAlloc(24);
        const rc = wasmExports.jb_wasm_dispatch(slotId >>> 0, args.length, argvPtr, outResPtr);
        if (rc !== 0) {
          throw new Error(`JSB_WASM_AOT_DISPATCH_FAILED:${rc}`);
        }
        flushWriteBacks(writeBacks);
        const dv = new DataView(wasmExports.memory.buffer, outResPtr, 24);
        const outTag = dv.getUint8(0);
        if (outTag === 1) return dv.getFloat64(8, true);
        if (outTag === 2) return dv.getFloat64(8, true) !== 0;
        if (outTag === 3) {
          const slen = dv.getUint32(4, true);
          const sptr = dv.getUint32(16, true);
          if (slen === 0 || sptr === 0) return "";
          return utf8DecodeBytes(new Uint8Array(wasmExports.memory.buffer, sptr, slen));
        }
        return undefined;
      } finally {
        wasmExports.jb_wasm_arena_reset();
      }
    },

    parallelRange(slotId: number, rangeOffset: number, totalCount: number, ...args: unknown[]): void {
      if (!(totalCount > 0)) return;
      wasmExports.jb_wasm_arena_reset();
      try {
        const { argvPtr, writeBacks } = marshalArgs(args);
        const rc = wasmExports.jb_wasm_parallel_range(
          slotId >>> 0,
          rangeOffset | 0,
          0,
          totalCount | 0,
          args.length,
          argvPtr,
        );
        if (rc !== 0) {
          throw new Error(`JSB_WASM_AOT_PARALLEL_FAILED:${rc}`);
        }
        flushWriteBacks(writeBacks);
      } finally {
        wasmExports.jb_wasm_arena_reset();
      }
    },
  };

  const g = getNativeMtScope();
  g.__jsb_wasm_aot = dispatcher;
  if (typeof g.__jsb_a !== "function") {
    g.__jsb_a = (slotId: number, ...args: unknown[]) => dispatcher.callSync(slotId, ...args);
  }
  return dispatcher;
}

/**
 * Installs Auto-AOT kernels compiled directly into Godot's `godottsx_runtime.wasm`
 * Emscripten `-sSIDE_MODULE=2` side module, sharing Godot's linear `WebAssembly.Memory`
 * with zero extra `.wasm` downloads and zero-copy access to shared Wasm heap buffers.
 */
export function installWasmAotFromSideModule(
  sideExports: WasmSideModuleExportsLike,
  wasmMemory: WasmLinearMemoryLike | (() => ArrayBufferLike),
  options?: InstallWasmAotOptions,
): GodotTSXWasmAotDispatcher {
  if (typeof sideExports.__wasm_apply_data_relocs === "function") {
    try {
      sideExports.__wasm_apply_data_relocs();
    } catch {
      // already applied by dlopen host
    }
  }
  if (typeof sideExports.__wasm_call_ctors === "function") {
    try {
      sideExports.__wasm_call_ctors();
    } catch {
      // already initialized by dlopen host
    }
  }

  const initFn = sideExports.jb_wasm_init ?? sideExports._jb_wasm_init;
  const resetFn = sideExports.jb_wasm_arena_reset ?? sideExports._jb_wasm_arena_reset;
  const allocFn = sideExports.jb_wasm_arena_alloc ?? sideExports._jb_wasm_arena_alloc;
  const dispatchFn = sideExports.jb_wasm_dispatch ?? sideExports._jb_wasm_dispatch;
  const parallelFn = sideExports.jb_wasm_parallel_range ?? sideExports._jb_wasm_parallel_range;

  if (
    typeof resetFn !== "function" ||
    typeof allocFn !== "function" ||
    typeof dispatchFn !== "function" ||
    typeof parallelFn !== "function"
  ) {
    throw new Error("JSB_WASM_SIDE_AOT_MISSING_EXPORTS: Side module was not built with Auto-AOT exports.");
  }

  const memoryAdapter: WasmLinearMemoryLike =
    typeof wasmMemory === "function"
      ? {
          get buffer(): ArrayBufferLike {
            return wasmMemory();
          },
          grow(): number {
            return -1;
          },
        }
      : wasmMemory;

  return installWasmAotFromExports(
    {
      memory: memoryAdapter,
      jb_wasm_init: typeof initFn === "function" ? initFn.bind(sideExports) : undefined,
      jb_wasm_arena_reset: resetFn.bind(sideExports),
      jb_wasm_arena_alloc: allocFn.bind(sideExports),
      jb_wasm_dispatch: dispatchFn.bind(sideExports),
      jb_wasm_parallel_range: parallelFn.bind(sideExports),
    },
    options,
  );
}

/**
 * Loads and installs a compiled `godottsx_aot.wasm` module across Web (`WebAssembly`),
 * WeChat Minigame (`WXWebAssembly`), and Douyin Minigame (`TTWebAssembly`).
 */
export async function loadWasmAotModule(
  wasmSourceOrMiniGamePath: string | ArrayBuffer | Uint8Array,
  options?: InstallWasmAotOptions,
): Promise<GodotTSXWasmAotDispatcher> {
  let boundExports: WasmAotModuleExports | null = null;
  const imports = createWasmAotHostImports(() => boundExports!.memory.buffer);
  const g = globalThis as Record<string, unknown>;

  if (typeof wasmSourceOrMiniGamePath === "string") {
    const wxWasm = g.WXWebAssembly as
      | { instantiate(path: string, imp: Record<string, unknown>): Promise<{ instance: { exports: WasmAotModuleExports } }> }
      | undefined;
    if (wxWasm && typeof wxWasm.instantiate === "function") {
      const res = await wxWasm.instantiate(wasmSourceOrMiniGamePath, imports);
      boundExports = res.instance.exports;
      return installWasmAotFromExports(boundExports, options);
    }
    const ttWasm = g.TTWebAssembly as
      | { instantiate(path: string, imp: Record<string, unknown>): Promise<{ instance: { exports: WasmAotModuleExports } }> }
      | undefined;
    if (ttWasm && typeof ttWasm.instantiate === "function") {
      const res = await ttWasm.instantiate(wasmSourceOrMiniGamePath, imports);
      boundExports = res.instance.exports;
      return installWasmAotFromExports(boundExports, options);
    }
    const fetchFn = g.fetch as ((url: string) => Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>) | undefined;
    if (typeof fetchFn === "function") {
      const resp = await fetchFn(wasmSourceOrMiniGamePath);
      const bytes = await resp.arrayBuffer();
      const stdWasm = g.WebAssembly as {
        instantiate(buf: ArrayBuffer, imp: Record<string, unknown>): Promise<{ instance: { exports: WasmAotModuleExports } }>;
      };
      const res = await stdWasm.instantiate(bytes, imports);
      boundExports = res.instance.exports;
      return installWasmAotFromExports(boundExports, options);
    }
    throw new Error(`JSB_WASM_AOT_LOAD_UNSUPPORTED: Cannot load Wasm path "${wasmSourceOrMiniGamePath}" in current host.`);
  }

  const stdWasm = g.WebAssembly as
    | { instantiate(buf: ArrayBuffer | Uint8Array, imp: Record<string, unknown>): Promise<{ instance: { exports: WasmAotModuleExports } }> }
    | undefined;
  if (!stdWasm || typeof stdWasm.instantiate !== "function") {
    throw new Error("JSB_WASM_AOT_UNSUPPORTED: WebAssembly is not available in current host.");
  }
  const inst = await stdWasm.instantiate(wasmSourceOrMiniGamePath, imports);
  boundExports = inst.instance.exports;
  return installWasmAotFromExports(boundExports, options);
}

/**
 * Executes a `*.aot.ts` data-parallel kernel synchronously across all CPU cores on Godot's native
 * `WorkerThreadPool` (`add_native_group_task`) with **zero memory copies** (`0` GC, sub-millisecond same-frame completion),
 * or dispatches to compiled `Wasm SIMD` on Web / WeChat / Douyin Minigame when installed.
 */
export function parallelFor<TBuf extends AotBufferView, TArgs extends readonly AotKernelArg[]>(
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
  const isBufferFirst =
    ArrayBuffer.isView(firstArg) ||
    (firstArg !== null &&
      typeof firstArg === "object" &&
      (firstArg as { bytes?: unknown }).bytes instanceof Uint8Array);
  const count = Math.trunc(Number(isBufferFirst ? rest[0] : firstArg));
  if (!(count > 0)) {
    return;
  }

  const slotId = (kernel as unknown as AotCompiledFunctionMeta)?._s;
  const g = getNativeMtScope();
  if (typeof slotId === "number") {
    const nativeParallel = g.__jsb_ap;
    if (typeof nativeParallel === "function") {
      if (isBufferFirst) {
        nativeParallel(slotId, 1, count, 0, firstArg, ...rest.slice(1));
      } else {
        nativeParallel(slotId, 0, count, 0, ...rest);
      }
      return;
    }
    const wasmAot = g.__jsb_wasm_aot;
    if (wasmAot) {
      if (isBufferFirst) {
        wasmAot.parallelRange(slotId, 1, count, firstArg, ...rest.slice(1));
      } else {
        wasmAot.parallelRange(slotId, 0, count, ...rest);
      }
      return;
    }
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
 */
export function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(
  kernel: (...args: TArgs) => TResult,
  ...args: TArgs
): Promise<Awaited<TResult>>;
export function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(
  options: WorkerRunOptions,
  kernel: (...args: TArgs) => TResult,
  ...args: TArgs
): Promise<Awaited<TResult>>;
export function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(
  first: ((...args: TArgs) => TResult) | WorkerRunOptions,
  ...rest: unknown[]
): Promise<Awaited<TResult>> {
  let options: WorkerRunOptions | undefined;
  let kernel: (...args: TArgs) => TResult;
  let args: TArgs;
  if (isWorkerRunOptions(first)) {
    options = first;
    kernel = rest[0] as (...args: TArgs) => TResult;
    args = rest.slice(1) as unknown as TArgs;
  } else {
    kernel = first;
    args = rest as unknown as TArgs;
  }

  const signal = options?.signal;
  if (signal?.aborted) {
    return Promise.reject(createAbortedTaskError(signal));
  }
  const rawTimeout = options?.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === "number" && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : 0;

  const slotId = (kernel as unknown as AotCompiledFunctionMeta)?._s;
  const g = getNativeMtScope();
  const nativeAsyncAot = g.__jsb_aa;
  if (typeof slotId === "number" && typeof nativeAsyncAot === "function") {
    return new Promise<Awaited<TResult>>((resolve, reject) => {
      let settled = false;
      let nativeJobId = 0;
      let detachAbort = () => {};

      const finishResolve = (value: unknown) => {
        if (settled) return;
        settled = true;
        detachAbort();
        resolve(value as Awaited<TResult>);
      };
      const finishReject = (reason: unknown) => {
        if (settled) return;
        settled = true;
        detachAbort();
        reject(reason);
      };

      const maybeId = nativeAsyncAot(
        slotId,
        args,
        finishResolve,
        finishReject,
        timeoutMs > 0 ? timeoutMs : undefined,
      );
      if (typeof maybeId === "number" && maybeId > 0) {
        nativeJobId = maybeId;
      }

      if (!settled && signal) {
        if (signal.aborted) {
          if (nativeJobId > 0 && typeof g.__jsb_wx === "function") {
            g.__jsb_wx(nativeJobId, normalizeAbortReasonText(signal), 1);
          } else {
            finishReject(createAbortedTaskError(signal));
          }
        } else {
          detachAbort = attachAbortSignalListener(signal, () => {
            if (settled) return;
            if (nativeJobId > 0 && typeof g.__jsb_wx === "function") {
              g.__jsb_wx(nativeJobId, normalizeAbortReasonText(signal), 1);
            } else {
              finishReject(createAbortedTaskError(signal));
            }
          });
        }
      }
    });
  }

  return Promise.resolve().then(() => {
    if (signal?.aborted) {
      throw createAbortedTaskError(signal);
    }
    if (typeof slotId === "number" && g.__jsb_wasm_aot) {
      return g.__jsb_wasm_aot.callSync(slotId, ...args) as Awaited<TResult>;
    }
    return kernel(...args) as Awaited<TResult>;
  });
}
