/**
 * GodotTSX 跨平台资源分包运行时 SDK（AssetBundle）
 *
 * 统一覆盖桌面/移动原生（Windows / Android / iOS / macOS / Linux / 鸿蒙）、
 * 国内 13 大小游戏与快游戏（2A 磁盘偏移直读零 MEMFS）以及海外浏览器 H5（2B 分层安全卸载 + FS.unlink 回收 MEMFS）。
 * 编辑器开发期自动识别并跳过分包挂载，直接按 `res://` 源路径读取，做到开发/发布零侵入切换。
 */
export interface AssetBundleCompressedMeta {
    readonly brPath?: string;
    readonly brBytes?: number;
    readonly brSha256?: string;
    readonly gzPath?: string;
    readonly gzBytes?: number;
    readonly gzSha256?: string;
}
export interface AssetBundleEntry {
    readonly name: string;
    readonly fileName: string;
    readonly relPath: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly fileCount?: number;
    readonly priority?: number;
    readonly preload?: boolean;
    readonly isShared?: boolean;
    readonly dependencies?: readonly string[];
    readonly directDependencies?: readonly string[];
    readonly resources: readonly string[];
    readonly resourceDependencies?: Readonly<Record<string, readonly string[]>>;
    readonly compressed?: AssetBundleCompressedMeta;
}
export interface AssetBundleSignature {
    readonly algorithm: string;
    readonly domain: string;
    readonly publicKeyHex: string;
    readonly signatureHex: string;
}
export interface AssetBundleCatalog {
    readonly schema: "godottsx-asset-bundle-catalog-v1" | string;
    readonly version: string;
    readonly targetPlatform?: string;
    readonly compression?: string;
    readonly createdAt?: string;
    readonly stripUidCacheFromSubBundles?: boolean;
    readonly uidMap?: Readonly<Record<string, string>>;
    readonly bundles: readonly AssetBundleEntry[];
    readonly signature?: AssetBundleSignature;
}
export interface AssetBundleProgress {
    readonly bundleName: string;
    readonly phase: "downloading" | "verifying" | "mounting" | "ready";
    readonly loadedBytes: number;
    readonly totalBytes: number;
}
export interface AssetHandle<T = unknown> {
    readonly path: string;
    readonly bundleName: string | null;
    readonly resource: T;
    readonly released: boolean;
    release(): void;
}
export interface AssetBundleMountResult {
    readonly packId: number | string;
    readonly localPath: string;
    readonly memfsBytes: number;
    readonly diskBytes: number;
    readonly fromCache: boolean;
}
export interface AssetBundlePrefetchResult {
    readonly localPath: string;
    readonly bytes: number;
    readonly fromCache: boolean;
}
export interface AssetBundleUnmountResult {
    readonly ok: boolean;
    readonly busy?: boolean;
    readonly reclaimedMemfsBytes: number;
}
export interface AssetBundleMountBackend {
    readonly name: string;
    readonly supportsHostDiskZeroMemfs: boolean;
    readonly supportsUnmount: boolean;
    acquireAndMount(bundle: AssetBundleEntry, context: {
        readonly baseUrl: string;
        readonly fetchBytes?: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>;
        readonly onProgress?: (progress: AssetBundleProgress) => void;
    }): Promise<AssetBundleMountResult>;
    prefetchToDisk?(bundle: AssetBundleEntry, context: {
        readonly baseUrl: string;
        readonly fetchBytes?: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>;
    }): Promise<AssetBundlePrefetchResult>;
    unmount?(packId: number | string, localPath: string): Promise<AssetBundleUnmountResult>;
    getActiveOpenFiles?(packId: number | string): number;
}
export interface AssetBundleResourceLoaderAdapter {
    load<T = unknown>(resPath: string): Promise<T> | T;
    releaseResource?(resPath: string, resource: unknown): void;
    isEditorMode?(): boolean;
}
export interface AssetBundleInitOptions {
    readonly catalog?: AssetBundleCatalog;
    readonly catalogUrl?: string;
    readonly baseUrl?: string;
    readonly mode?: "auto" | "skip" | "pck";
    readonly unusedGraceMs?: number;
    readonly expectedPublicKeyHex?: string;
    readonly verifyCatalogSignature?: (catalog: AssetBundleCatalog, expectedPublicKeyHex?: string) => Promise<boolean> | boolean;
    readonly fetchJson?: (url: string) => Promise<AssetBundleCatalog>;
    readonly fetchBytes?: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>;
    readonly backend?: AssetBundleMountBackend;
    readonly resourceLoader?: AssetBundleResourceLoaderAdapter;
    readonly onProgress?: (progress: AssetBundleProgress) => void;
}
export interface AssetBundleGcReport {
    readonly releasedResources: number;
    readonly unmountedBundles: readonly string[];
    readonly busyDeferredBundles: readonly string[];
    readonly reclaimedMemfsBytes: number;
}
export interface AssetBundleStats {
    readonly initialized: boolean;
    readonly version: string;
    readonly mode: "skip" | "pck";
    readonly backendName: string;
    readonly supportsHostDiskZeroMemfs: boolean;
    readonly supportsUnmount: boolean;
    readonly totalCatalogBundles: number;
    readonly mountedBundleCount: number;
    readonly activeResourceCount: number;
    readonly unusedResourceCount: number;
    readonly activeHandleCount: number;
    readonly totalMountedMemfsBytes: number;
    readonly totalMountedDiskBytes: number;
    readonly cacheHits: number;
    readonly cacheMisses: number;
    readonly unmountCount: number;
    readonly busyUnmountDeferredCount: number;
}
/**
 * 自动探测宿主运行时（小游戏 2A 磁盘直读桥 > H5 2B MEMFS 可卸载桥 > 原生 Godot PCK）。
 */
export declare function detectDefaultAssetBundleBackend(explicitRoot?: Record<string, unknown>): AssetBundleMountBackend;
export declare class AssetBundleManager {
    private _initialized;
    private _catalog;
    private _baseUrl;
    private _mode;
    private _unusedGraceMs;
    private _backend;
    private _resourceLoader;
    private _fetchBytes?;
    private _onProgress?;
    private readonly _bundlesByName;
    private readonly _resToBundleName;
    private readonly _uidToResPath;
    private readonly _mounted;
    private readonly _mountingPromises;
    private readonly _activeResources;
    private readonly _unusedResources;
    private readonly _loadingResources;
    private _activeHandleCount;
    private _cacheHits;
    private _cacheMisses;
    private _unmountCount;
    private _busyUnmountDeferredCount;
    init(options: AssetBundleInitOptions): Promise<AssetBundleCatalog>;
    resolvePath(pathOrUid: string): string;
    getOwnerBundleName(pathOrUid: string): string | null;
    isBundleMounted(bundleName: string): boolean;
    preloadBundle(bundleName: string, options?: {
        readonly mount?: boolean;
        readonly onProgress?: (progress: AssetBundleProgress) => void;
    }): Promise<{
        readonly bundleCount: number;
        readonly cachedCount: number;
        readonly downloadedBytes: number;
    }>;
    ensureBundle(bundleName: string, onProgress?: (progress: AssetBundleProgress) => void): Promise<void>;
    loadAsset<T = unknown>(pathOrUid: string, options?: {
        readonly onProgress?: (progress: AssetBundleProgress) => void;
    }): Promise<AssetHandle<T>>;
    /** `loadAsset` 的便捷别名 */
    load<T = unknown>(pathOrUid: string, options?: {
        readonly onProgress?: (progress: AssetBundleProgress) => void;
    }): Promise<AssetHandle<T>>;
    release(handle: AssetHandle<unknown>): void;
    gcUnused(options?: {
        readonly immediate?: boolean;
        readonly force?: boolean;
        readonly nowMs?: number;
    }): Promise<AssetBundleGcReport>;
    getStats(): AssetBundleStats;
    reset(): Promise<void>;
    private _assertInitialized;
    private _createDefaultResourceLoader;
    private _getBundleClosureNames;
    private _mountSingleBundle;
    private _retainBundleClosure;
    private _releaseBundleClosure;
    private _retainResourceDependencies;
    private _releaseResourceDependencies;
    private _hasAnyCachedResourceInBundle;
    private _createHandle;
}
export declare const AssetBundle: AssetBundleManager;
