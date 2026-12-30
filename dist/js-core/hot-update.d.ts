/**
 * 全平台（Windows / Android V8 原生 + 国内 13 大小游戏与快游戏双核 WASM 虚拟机）零侵入商业全量热更新 SDK
 *
 * 业务侧只需在启动页调用一次 `HotUpdate.checkAndUpdate({ manifestUrl, onProgress })`，
 * 即可完成远端版本检查、A/B 双槽位断点安全下载、SHA-256 + 256 位密钥 AEAD 完整性校验、
 * 分离式 `vendor.jse` + `logic.jse`（或增量 `.pck`）原子激活及连续崩溃自动回滚。
 */
export interface HotUpdateProgress {
    readonly phase: "checking" | "downloading_pck" | "downloading_vendor" | "downloading_jse" | "verifying" | "activating" | "completed";
    readonly percent: number;
    readonly downloadedBytes: number;
    readonly totalBytes: number;
    readonly targetVersion: string;
}
export interface HotUpdateRemoteManifest {
    readonly version: string;
    readonly jseUrl?: string;
    readonly jseSha256?: string;
    readonly jseBytes?: number;
    /** 分离式 `vendor.jse`（第三方 `node_modules` 生态包），内容哈希不变时自动零流量复用本地缓存 */
    readonly vendorUrl?: string;
    readonly vendorContentId?: string;
    readonly vendorSha256?: string;
    readonly vendorBytes?: number;
    /** 分离式高频业务增量包 `logic.jse` */
    readonly logicUrl?: string;
    readonly logicSha256?: string;
    readonly logicBytes?: number;
    readonly pckUrl?: string;
    readonly pckSha256?: string;
    readonly pckBytes?: number;
    /** 可选：协同发布的跨平台资源分包目录（`asset-bundles.catalog.json`）URL 与 SHA-256 摘要 */
    readonly assetBundleCatalogUrl?: string;
    readonly assetBundleCatalogSha256?: string;
    readonly assetBundleCount?: number;
    readonly assetBundleTotalBytes?: number;
    readonly entryScene?: string;
}
export interface HotUpdateStateSnapshot {
    readonly currentVersion: string;
    readonly activeSlot: "" | "slot_a" | "slot_b";
    readonly fallbackSlot: "" | "slot_a" | "slot_b";
    readonly fallbackVersion?: string;
    readonly bootFailCount: number;
    readonly maxBootFailures: number;
    readonly cachedVendorContentId?: string;
}
export interface HotUpdateOptions {
    readonly manifestUrl?: string;
    readonly manifest?: HotUpdateRemoteManifest;
    readonly currentVersion?: string;
    readonly maxBootFailures?: number;
    readonly onProgress?: (progress: HotUpdateProgress) => void;
    /** 自定义网络拉取适配器（测试或特殊渠道 SDK 可覆盖默认 13 平台小游戏 / fetch 下载器） */
    readonly fetchBytes?: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>;
    readonly fetchJson?: (url: string) => Promise<HotUpdateRemoteManifest>;
}
export interface HotUpdateResult {
    readonly updated: boolean;
    readonly previousVersion: string;
    readonly activeVersion: string;
    readonly activeSlot: "" | "slot_a" | "slot_b";
    readonly entryScene?: string;
    readonly assetBundleCatalogUrl?: string;
    readonly assetBundleCatalogSha256?: string;
    readonly skippedCachedVendor?: boolean;
    readonly downloadedPayloadBytes?: number;
    readonly savedVendorBytes?: number;
}
export interface HotUpdateStorageAdapter {
    readText(relPath: string): string | null;
    writeText(relPath: string, text: string): void;
    writeBytes(relPath: string, data: Uint8Array): void;
    readBytes(relPath: string): Uint8Array | null;
    exists(relPath: string): boolean;
    mountPatchPacksAndBundle?(slotDir: string, hasPck: boolean): Promise<void> | void;
}
interface ResolvedMiniGameHost {
    readonly namespace: string;
    readonly api: Record<string, unknown>;
}
export declare function resolveMiniGameHostApi(explicitRoot?: Record<string, unknown>): ResolvedMiniGameHost | null;
export declare function computeSha256Hex(input: Uint8Array): string;
export declare function createMiniGameOrMemoryStorageAdapter(explicitRoot?: Record<string, unknown>): HotUpdateStorageAdapter;
export declare class HotUpdateManager {
    private storage;
    private hostRoot?;
    constructor(storage?: HotUpdateStorageAdapter, hostRoot?: Record<string, unknown>);
    getStorage(): HotUpdateStorageAdapter;
    getState(): HotUpdateStateSnapshot;
    /**
     * 启动前防变砖守卫：若上一热更槽位连续启动崩溃达到阈值，自动切回 `fallbackSlot` 或母包。
     */
    beginBootAttempt(): HotUpdateStateSnapshot;
    /**
     * 首屏稳定运行后调用（原生端在 3 帧后自动触发），将连续失败计数清零。
     */
    markBootHealthy(): void;
    rollback(): HotUpdateStateSnapshot;
    checkAndUpdate(options: HotUpdateOptions): Promise<HotUpdateResult>;
}
export declare const HotUpdate: HotUpdateManager;
export {};
