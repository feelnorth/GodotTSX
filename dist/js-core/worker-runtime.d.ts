export type GodotTSXWorkerPlatform = "editor" | "windows" | "android" | "wechat" | "douyin";
export interface GodotTSXWorkerDiagnostic {
    readonly code: "JSB_WORKER_UNSUPPORTED" | "JSB_WORKER_GODOT_HANDLE_FORBIDDEN" | "JSB_WORKER_MESSAGE_INVALID";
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
export interface GodotTSXWorkerRuntimeOptions {
    readonly platform: GodotTSXWorkerPlatform;
    readonly globalScope?: {
        readonly Worker?: WorkerConstructorLike;
    };
}
export interface GodotTSXWorkerRuntime {
    readonly contract: "godottsx-worker-runtime-v1";
    readonly platform: GodotTSXWorkerPlatform;
    readonly workerSupported: boolean;
    readonly diagnostics: readonly GodotTSXWorkerDiagnostic[];
    createWorker(options: GodotTSXWorkerOptions): GodotTSXWorkerHandle;
}
export declare function createGodotTSXWorkerRuntime(options: GodotTSXWorkerRuntimeOptions): GodotTSXWorkerRuntime;
export declare function validateWorkerPayload(value: unknown): GodotTSXWorkerPayloadValidation;
export type WorkerTransferableBuffer = ArrayBuffer | Uint8Array | Uint8ClampedArray | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array | DataView;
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
    addEventListener?(type: "abort", listener: () => void, options?: {
        readonly once?: boolean;
    } | boolean): void;
    removeEventListener?(type: "abort", listener: () => void): void;
}
export declare class WorkerAbortSignal implements AbortSignalLike {
    private _aborted;
    private _reason;
    private readonly _listeners;
    onabort: ((ev?: unknown) => void) | null;
    get aborted(): boolean;
    get reason(): unknown;
    addEventListener(_type: "abort", listener: () => void): void;
    removeEventListener(_type: "abort", listener: () => void): void;
    throwIfAborted(): void;
    /** @internal */
    _triggerAbort(reason?: unknown): void;
    static abort(reason?: unknown): WorkerAbortSignal;
}
export declare class WorkerAbortController {
    readonly signal: WorkerAbortSignal;
    abort(reason?: unknown): void;
}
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
export interface GodotTSXWorkerPoolApi {
    transfer<T extends WorkerTransferableBuffer>(bufferOrView: T): WorkerTransferBox<T>;
    isMultiThreaded(): boolean;
    configure(options?: WorkerPoolConfigureOptions): WorkerPoolStats;
    stats(): WorkerPoolStats;
    run<TArgs extends readonly unknown[], TResult>(fn: (...args: TArgs) => TResult, ...args: WrapWorkerArgs<TArgs>): Promise<Awaited<TResult>>;
    run<TArgs extends readonly unknown[], TResult>(options: WorkerRunOptions, fn: (...args: TArgs) => TResult, ...args: WrapWorkerArgs<TArgs>): Promise<Awaited<TResult>>;
    runWithOptions<TArgs extends readonly unknown[], TResult>(options: WorkerRunOptions, fn: (...args: TArgs) => TResult, ...args: WrapWorkerArgs<TArgs>): Promise<Awaited<TResult>>;
}
export declare const WorkerPool: GodotTSXWorkerPoolApi;
export interface AotStructByteViewLike {
    readonly bytes: Uint8Array;
    readonly byteStride: number;
    readonly length: number;
}
export type AotTypedArray = Float32Array | Float64Array | Int32Array | Uint32Array | Uint8Array | Uint8ClampedArray;
export type AotBufferView = AotTypedArray | AotStructByteViewLike;
export type AotKernelArg = number | boolean | string | AotBufferView;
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
    jb_wasm_parallel_range(slotId: number, rangeOffset: number, begin: number, end: number, baseArgc: number, baseArgvPtr: number): number;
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
    jb_wasm_parallel_range?(slotId: number, rangeOffset: number, begin: number, end: number, baseArgc: number, baseArgvPtr: number): number;
    _jb_wasm_parallel_range?(slotId: number, rangeOffset: number, begin: number, end: number, baseArgc: number, baseArgvPtr: number): number;
    __wasm_apply_data_relocs?(): void;
    __wasm_call_ctors?(): void;
}
export interface InstallWasmAotOptions {
    readonly sessionSlotMask?: number;
    readonly constKeyLo?: number;
    readonly constKeyHi?: number;
}
/**
 * Installs an instantiated `godottsx_aot.wasm` module into GodotTSX's AOT runtime bridge
 * so `parallelFor`, `runTaskAsync`, and direct `*.aot.ts` calls execute native Wasm SIMD code
 * on Web, WeChat Minigame (`WXWebAssembly`), and Douyin Minigame (`TTWebAssembly`).
 */
export declare function installWasmAotFromExports(wasmExports: WasmAotModuleExports, options?: InstallWasmAotOptions): GodotTSXWasmAotDispatcher;
/**
 * Installs Auto-AOT kernels compiled directly into Godot's `godottsx_runtime.wasm`
 * Emscripten `-sSIDE_MODULE=2` side module, sharing Godot's linear `WebAssembly.Memory`
 * with zero extra `.wasm` downloads and zero-copy access to shared Wasm heap buffers.
 */
export declare function installWasmAotFromSideModule(sideExports: WasmSideModuleExportsLike, wasmMemory: WasmLinearMemoryLike | (() => ArrayBufferLike), options?: InstallWasmAotOptions): GodotTSXWasmAotDispatcher;
/**
 * Loads and installs a compiled `godottsx_aot.wasm` module across Web (`WebAssembly`),
 * WeChat Minigame (`WXWebAssembly`), and Douyin Minigame (`TTWebAssembly`).
 */
export declare function loadWasmAotModule(wasmSourceOrMiniGamePath: string | ArrayBuffer | Uint8Array, options?: InstallWasmAotOptions): Promise<GodotTSXWasmAotDispatcher>;
/**
 * Executes a `*.aot.ts` data-parallel kernel synchronously across all CPU cores on Godot's native
 * `WorkerThreadPool` (`add_native_group_task`) with **zero memory copies** (`0` GC, sub-millisecond same-frame completion),
 * or dispatches to compiled `Wasm SIMD` on Web / WeChat / Douyin Minigame when installed.
 */
export declare function parallelFor<TBuf extends AotBufferView, TArgs extends readonly AotKernelArg[]>(kernel: (buf: TBuf, begin: number, end: number, ...args: TArgs) => void, buf: TBuf, count: number, ...args: TArgs): void;
export declare function parallelFor<TArgs extends readonly AotKernelArg[]>(kernel: (begin: number, end: number, ...args: TArgs) => void, count: number, ...args: TArgs): void;
/**
 * Executes a `*.aot.ts` compute function asynchronously on Godot's native `WorkerThreadPool` (`add_native_task`)
 * without blocking main-thread rendering, pinning any `TypedArray` `BackingStore`s in place with **zero memory copies**,
 * and resolving the `Promise` on Godot's main thread inside `_frame()`.
 */
export declare function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(kernel: (...args: TArgs) => TResult, ...args: TArgs): Promise<Awaited<TResult>>;
export declare function runTaskAsync<TArgs extends readonly AotKernelArg[], TResult>(options: WorkerRunOptions, kernel: (...args: TArgs) => TResult, ...args: TArgs): Promise<Awaited<TResult>>;
export {};
