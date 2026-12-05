export type JsBradgeWorkerPlatform = "editor" | "windows" | "android" | "wechat" | "douyin";
export interface JsBradgeWorkerDiagnostic {
    readonly code: "JSB_WORKER_UNSUPPORTED" | "JSB_WORKER_GODOT_HANDLE_FORBIDDEN" | "JSB_WORKER_MESSAGE_INVALID";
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
    post(message: {
        readonly type: string;
        readonly payload?: unknown;
    }): void;
    terminate(): void;
}
interface WorkerLike {
    postMessage(message: unknown): void;
    terminate(): void;
}
type WorkerConstructorLike = new (scriptUrl: string) => WorkerLike;
export interface JsBradgeWorkerRuntimeOptions {
    readonly platform: JsBradgeWorkerPlatform;
    readonly globalScope?: {
        readonly Worker?: WorkerConstructorLike;
    };
}
export interface JsBradgeWorkerRuntime {
    readonly contract: "jsbradge-worker-runtime-v1";
    readonly platform: JsBradgeWorkerPlatform;
    readonly workerSupported: boolean;
    readonly diagnostics: readonly JsBradgeWorkerDiagnostic[];
    createWorker(options: JsBradgeWorkerOptions): JsBradgeWorkerHandle;
}
export declare function createJsBradgeWorkerRuntime(options: JsBradgeWorkerRuntimeOptions): JsBradgeWorkerRuntime;
export declare function validateWorkerPayload(value: unknown): JsBradgeWorkerPayloadValidation;
export type WorkerTransferableBuffer = ArrayBuffer | Uint8Array | Uint8ClampedArray | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array | DataView;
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
/**
 * Registers a reusable pure-TypeScript background task callable by `WorkerPool.run(task, ...args)`.
 * Works identically in development HMR builds and AST-obfuscated `.jse` shipping builds.
 */
export declare function defineWorkerTask<TArgs extends readonly unknown[], TResult>(taskId: string, fn: (...args: TArgs) => TResult): WorkerTaskCallable<TArgs, TResult>;
/**
 * Returns `true` when executing inside a background Worker Isolate rather than Godot's main thread.
 */
export declare function isWorkerThread(): boolean;
/**
 * Returns the native OS thread identifier of the calling Isolate (`0` if unavailable).
 */
export declare function currentOsThreadId(): number;
export declare const WorkerPool: {
    /**
     * Marks an `ArrayBuffer` or `TypedArray` input argument for zero-copy ownership transfer
     * (`Transferable` detach) into the Worker Isolate instead of structured cloning.
     * Note: `SharedArrayBuffer` views and Worker return buffers are already zero-copy automatically.
     */
    transfer<T extends WorkerTransferableBuffer>(bufferOrView: T): WorkerTransferBox<T>;
    /**
     * Returns `true` when backed by native multi-Isolate V8 background threads with zero-copy `BackingStore` support.
     */
    isMultiThreaded(): boolean;
    /**
     * Configures WorkerPool limits (such as `maxWorkers`) and returns current pool telemetry.
     */
    configure(options?: WorkerPoolConfigureOptions): WorkerPoolStats;
    /**
     * Returns current WorkerPool thread count and completed task metrics.
     */
    stats(): WorkerPoolStats;
    /**
     * Executes a module-exported TypeScript function or `defineWorkerTask(...)` handle on a background
     * V8 Worker Isolate and resolves the returned `Promise` on Godot's main thread at frame safepoint.
     *
     * - Inside the worker function, 100% standard TypeScript (`class`, `Map`, `JSON`, `TextDecoder`, etc.) is supported.
     * - `SharedArrayBuffer` views, `WorkerPool.transfer(buf)` inputs, and returned `TypedArray`/`ArrayBuffer`s cross Isolates with **0 byte copies**.
     * - On single-threaded or minigame hosts without zero-copy `BackingStore` support, runs asynchronously without incurring `postMessage` deep-copy overhead.
     */
    run<TArgs extends readonly unknown[], TResult>(fn: (...args: TArgs) => TResult, ...args: WrapWorkerArgs<TArgs>): Promise<Awaited<TResult>>;
};
export type AotTypedArray = Float32Array | Float64Array | Int32Array | Uint32Array | Uint8Array | Uint8ClampedArray;
export type AotKernelArg = number | boolean | string | AotTypedArray;
/**
 * Executes a `*.aot.ts` data-parallel kernel synchronously across all CPU cores on Godot's native
 * `WorkerThreadPool` (`add_native_group_task`) with **zero memory copies** (`0` GC, sub-millisecond same-frame completion).
 *
 * In plain TypeScript development mode (before AOT machine-code compilation), seamlessly executes
 * `kernel(buf, 0, count, ...args)` directly so VS Code `F5` breakpoints and `Ctrl+S` HMR work identically.
 */
export declare function parallelFor<TBuf extends AotTypedArray, TArgs extends readonly AotKernelArg[]>(kernel: (buf: TBuf, begin: number, end: number, ...args: TArgs) => void, buf: TBuf, count: number, ...args: TArgs): void;
export declare function parallelFor<TArgs extends readonly AotKernelArg[]>(kernel: (begin: number, end: number, ...args: TArgs) => void, count: number, ...args: TArgs): void;
/**
 * Executes a `*.aot.ts` compute function asynchronously on Godot's native `WorkerThreadPool` (`add_native_task`)
 * without blocking main-thread rendering, pinning any `TypedArray` `BackingStore`s in place with **zero memory copies**,
 * and resolving the `Promise` on Godot's main thread inside `_frame()`.
 *
 * Ideal for heavy post-download binary verification, hashing, decryption, or decompression.
 */
export declare function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(kernel: (...args: TArgs) => TResult, ...args: TArgs): Promise<Awaited<TResult>>;
export {};
