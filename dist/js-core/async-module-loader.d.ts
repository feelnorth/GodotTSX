export interface AsyncModuleManifestEntry {
    readonly id: string;
    readonly url: string;
    readonly version: string;
    readonly exports: readonly string[];
}
export interface AsyncModuleManifest {
    readonly schemaVersion: 1;
    readonly contract: "jsbradge-async-module-v1";
    readonly modules: readonly AsyncModuleManifestEntry[];
}
export interface CreateAsyncModuleManifestInput {
    readonly schemaVersion: number;
    readonly contract: string;
    readonly modules: readonly AsyncModuleManifestEntry[];
}
export interface AsyncModuleDiagnostic {
    readonly code: "JSB_ASYNC_MODULE_NOT_FOUND" | "JSB_ASYNC_MODULE_LOAD_FAILED" | "JSB_ASYNC_MODULE_MANIFEST_INVALID";
    readonly message: string;
    readonly detail?: unknown;
}
export interface LoadedAsyncModule {
    readonly entry: AsyncModuleManifestEntry;
    readonly module: Record<string, unknown>;
}
export interface AsyncModuleLoader {
    readonly diagnostics: readonly AsyncModuleDiagnostic[];
    load(id: string): Promise<LoadedAsyncModule>;
    reload(id: string, version: string): Promise<LoadedAsyncModule>;
}
export interface AsyncModuleLoaderOptions {
    readonly manifest: AsyncModuleManifest;
    readonly importModule: (url: string) => Promise<Record<string, unknown>>;
}
export declare function createAsyncModuleManifest(input: CreateAsyncModuleManifestInput): AsyncModuleManifest;
export declare function validateAsyncModuleManifest(value: unknown): readonly AsyncModuleDiagnostic[];
export declare function createAsyncModuleLoader(options: AsyncModuleLoaderOptions): AsyncModuleLoader;
