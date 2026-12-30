/**
 * GodotTSX 跨平台资源分包运行时 SDK（AssetBundle）
 *
 * 统一覆盖桌面/移动原生（Windows / Android / iOS / macOS / Linux / 鸿蒙）、
 * 国内 13 大小游戏与快游戏（2A 磁盘偏移直读零 MEMFS）以及海外浏览器 H5（2B 分层安全卸载 + FS.unlink 回收 MEMFS）。
 * 编辑器开发期自动识别并跳过分包挂载，直接按 `res://` 源路径读取，做到开发/发布零侵入切换。
 */
import { computeSha256Hex } from "./hot-update.js";
function normalizeResPath(raw) {
    const clean = String(raw || "")
        .trim()
        .replace(/\\/g, "/");
    if (!clean)
        return "";
    if (clean.startsWith("uid://"))
        return clean;
    if (clean.startsWith("res://"))
        return clean;
    return `res://${clean.replace(/^\/+/, "")}`;
}
function joinUrl(baseUrl, relPath) {
    const rel = String(relPath || "").replace(/^\/+/, "");
    if (/^https?:\/\//i.test(rel))
        return rel;
    const base = String(baseUrl || "").replace(/\/+$/, "");
    return base ? `${base}/${rel}` : rel;
}
function deriveBaseUrlFromCatalogUrl(catalogUrl) {
    if (!catalogUrl)
        return "";
    const clean = String(catalogUrl).split("?")[0].split("#")[0];
    const slash = clean.lastIndexOf("/");
    return slash >= 0 ? clean.slice(0, slash) : "";
}
async function defaultFetchJson(url) {
    const gFetch = globalThis.fetch;
    if (typeof gFetch !== "function") {
        throw new Error(`AssetBundle 缺少 fetchJson 实现且全局 fetch 不可用：${url}`);
    }
    const resp = await gFetch(url);
    if (!resp.ok) {
        throw new Error(`AssetBundle 拉取清单失败 (${resp.status})：${url}`);
    }
    return (await resp.json());
}
async function defaultFetchBytes(url) {
    const gFetch = globalThis.fetch;
    if (typeof gFetch !== "function") {
        throw new Error(`AssetBundle 缺少 fetchBytes 实现且全局 fetch 不可用：${url}`);
    }
    const resp = await gFetch(url);
    if (!resp.ok) {
        throw new Error(`AssetBundle 下载分包失败 (${resp.status})：${url}`);
    }
    return new Uint8Array(await resp.arrayBuffer());
}
function assertBundleSha256(bundle, bytes) {
    if (!bundle.sha256)
        return;
    const expected = bundle.sha256.trim().toLowerCase();
    const actual = computeSha256Hex(bytes);
    if (actual !== expected) {
        throw new Error(`AssetBundle 分包 "${bundle.name}" SHA-256 校验失败：期望 ${expected}，实际 ${actual}`);
    }
}
function validateCatalogAcyclic(bundlesByName) {
    const visiting = new Set();
    const visited = new Set();
    const dfs = (name) => {
        if (visited.has(name))
            return;
        if (visiting.has(name)) {
            throw new Error(`AssetBundle 清单检测到循环依赖：${name}`);
        }
        visiting.add(name);
        const b = bundlesByName.get(name);
        if (b && Array.isArray(b.dependencies)) {
            for (const dep of b.dependencies) {
                if (!bundlesByName.has(dep)) {
                    throw new Error(`AssetBundle 分包 "${name}" 依赖了不存在的分包 "${dep}"。`);
                }
                dfs(dep);
            }
        }
        visiting.delete(name);
        visited.add(name);
    };
    for (const name of bundlesByName.keys()) {
        dfs(name);
    }
}
/**
 * 自动探测宿主运行时（小游戏 2A 磁盘直读桥 > H5 2B MEMFS 可卸载桥 > 原生 Godot PCK）。
 */
export function detectDefaultAssetBundleBackend(explicitRoot) {
    const root = (explicitRoot || globalThis);
    const gameGlobal = (root.GameGlobal || root.$global || null);
    // 1. 优先对接国内小游戏 2A 零 MEMFS 磁盘直读桥（minigame-bundle-disk-bridge.js + 静态 WASM）
    const miniGameBridge = (root.__godottsxBundleHostBridge ||
        (gameGlobal && gameGlobal.__godottsxBundleHostBridge) ||
        null);
    if (miniGameBridge && typeof miniGameBridge.ensureCachedAndMount === "function") {
        return {
            name: miniGameBridge.mode || "minigame-host-disk",
            supportsHostDiskZeroMemfs: Boolean(miniGameBridge.supportsHostDiskZeroMemfs),
            supportsUnmount: Boolean(miniGameBridge.supportsUnmount),
            acquireAndMount(bundle, ctx) {
                return miniGameBridge.ensureCachedAndMount(bundle, ctx.baseUrl, ctx.fetchBytes);
            },
            prefetchToDisk: typeof miniGameBridge.prefetchToDisk === "function"
                ? (bundle, ctx) => miniGameBridge.prefetchToDisk(bundle, ctx.baseUrl, ctx.fetchBytes)
                : undefined,
            unmount: typeof miniGameBridge.unmountPack === "function"
                ? (packId, localPath) => miniGameBridge.unmountPack(packId, localPath)
                : undefined,
            getActiveOpenFiles: typeof miniGameBridge.getActiveOpenFiles === "function"
                ? (packId) => miniGameBridge.getActiveOpenFiles(packId)
                : undefined,
        };
    }
    // 2. 海外浏览器 H5 2B 后端（IndexedDB 持久化 + 按需 MEMFS + unmount 即 FS.unlink 释放）
    const webHost = (root.GodotTSXWebHost || null);
    const h5Bundles = (webHost && webHost.bundles);
    if (h5Bundles && typeof h5Bundles.ensureCachedAndMount === "function") {
        return {
            name: h5Bundles.mode || "web-h5-memfs",
            supportsHostDiskZeroMemfs: Boolean(h5Bundles.supportsHostDiskZeroMemfs),
            supportsUnmount: Boolean(h5Bundles.supportsUnmount),
            acquireAndMount(bundle, ctx) {
                return h5Bundles.ensureCachedAndMount(bundle, ctx.baseUrl, ctx.fetchBytes);
            },
            prefetchToDisk: typeof h5Bundles.prefetchToDisk === "function"
                ? (bundle, ctx) => h5Bundles.prefetchToDisk(bundle, ctx.baseUrl, ctx.fetchBytes)
                : undefined,
            unmount: typeof h5Bundles.unmountPack === "function"
                ? (packId, localPath) => h5Bundles.unmountPack(packId, localPath)
                : undefined,
            getActiveOpenFiles: typeof h5Bundles.getActiveOpenFiles === "function"
                ? (packId) => h5Bundles.getActiveOpenFiles(packId)
                : undefined,
        };
    }
    // 3. 原生端（Windows / Android / iOS / macOS / Linux / OHOS）：写入 user://godottsx_bundles/ 后直接 OS 磁盘 seek 挂载（0 正文 RAM）
    let nativeSeq = 0;
    return {
        name: "native-pck",
        supportsHostDiskZeroMemfs: true,
        supportsUnmount: false,
        async acquireAndMount(bundle, ctx) {
            const godot = resolveGlobalGodotSingletons(root);
            const localPath = `user://godottsx_bundles/${bundle.fileName}`;
            let fromCache = false;
            const exists = godot.fileExists && godot.fileExists(localPath);
            if (exists && godot.readFileBytes) {
                const cached = godot.readFileBytes(localPath);
                if (cached && (!bundle.sha256 || computeSha256Hex(cached) === bundle.sha256.toLowerCase())) {
                    fromCache = true;
                }
            }
            if (!fromCache) {
                const url = joinUrl(ctx.baseUrl, bundle.relPath);
                const fetcher = ctx.fetchBytes || defaultFetchBytes;
                const bytes = await fetcher(url);
                assertBundleSha256(bundle, bytes);
                if (!godot.writeFileBytes) {
                    throw new Error("原生 AssetBundle 后端无法写入 user://godottsx_bundles/（缺少 FileAccess 写入器）。");
                }
                godot.writeFileBytes(localPath, bytes);
            }
            if (!godot.loadResourcePack) {
                throw new Error("原生 AssetBundle 后端缺少 ProjectSettings.load_resource_pack 绑定。");
            }
            const mounted = godot.loadResourcePack(localPath, true, 0);
            if (!mounted) {
                throw new Error(`ProjectSettings.load_resource_pack 挂载失败：${localPath}`);
            }
            nativeSeq += 1;
            return {
                packId: `native:${nativeSeq}:${bundle.name}`,
                localPath,
                memfsBytes: 0,
                diskBytes: bundle.bytes,
                fromCache,
            };
        },
        async unmount() {
            // 官方原生导出模板本身不占正文 RAM，卸载返回不支持（由操作系统回收已释资源显存/内存）
            return { ok: false, reclaimedMemfsBytes: 0 };
        },
    };
}
function resolveGlobalGodotSingletons(root) {
    const api = (root.godottsx || root.Godot || root);
    const OS = api.OS;
    const ProjectSettings = api.ProjectSettings;
    const ResourceLoader = api.ResourceLoader;
    const FileAccess = api.FileAccess;
    const DirAccess = api.DirAccess;
    return {
        isEditor: OS && (typeof OS.has_feature === "function" || typeof OS.hasFeature === "function")
            ? () => {
                const fn = (OS.has_feature || OS.hasFeature);
                return Boolean(fn.call(OS, "editor"));
            }
            : undefined,
        loadResourcePack: ProjectSettings &&
            (typeof ProjectSettings.load_resource_pack === "function" ||
                typeof ProjectSettings.loadResourcePack === "function")
            ? (p, rep, ofs) => {
                const fn = (ProjectSettings.load_resource_pack || ProjectSettings.loadResourcePack);
                return Boolean(fn.call(ProjectSettings, p, rep, ofs));
            }
            : undefined,
        loadResource: ResourceLoader && typeof ResourceLoader.load === "function"
            ? (p) => ResourceLoader.load.call(ResourceLoader, p)
            : undefined,
        fileExists: FileAccess && (typeof FileAccess.file_exists === "function" || typeof FileAccess.fileExists === "function")
            ? (p) => {
                const fn = (FileAccess.file_exists || FileAccess.fileExists);
                return Boolean(fn.call(FileAccess, p));
            }
            : undefined,
        readFileBytes: FileAccess &&
            (typeof FileAccess.get_file_as_bytes === "function" || typeof FileAccess.getFileAsBytes === "function")
            ? (p) => {
                const fn = (FileAccess.get_file_as_bytes || FileAccess.getFileAsBytes);
                const raw = fn.call(FileAccess, p);
                if (raw instanceof Uint8Array)
                    return raw;
                if (ArrayBuffer.isView(raw))
                    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
                return null;
            }
            : undefined,
        writeFileBytes: FileAccess && typeof FileAccess.open === "function"
            ? (p, bytes) => {
                if (DirAccess && typeof DirAccess.make_dir_recursive_absolute === "function") {
                    const slash = p.lastIndexOf("/");
                    if (slash > "user://".length) {
                        DirAccess.make_dir_recursive_absolute.call(DirAccess, p.slice(0, slash));
                    }
                }
                const handle = FileAccess.open.call(FileAccess, p, 2);
                if (!handle)
                    throw new Error(`FileAccess.open WRITE 失败：${p}`);
                const storeFn = (handle.store_buffer || handle.storeBuffer);
                storeFn.call(handle, bytes);
                if (typeof handle.close === "function")
                    handle.close.call(handle);
            }
            : undefined,
    };
}
export class AssetBundleManager {
    constructor() {
        this._initialized = false;
        this._catalog = null;
        this._baseUrl = "";
        this._mode = "pck";
        this._unusedGraceMs = 15000;
        this._backend = null;
        this._resourceLoader = null;
        this._bundlesByName = new Map();
        this._resToBundleName = new Map();
        this._uidToResPath = new Map();
        this._mounted = new Map();
        this._mountingPromises = new Map();
        this._activeResources = new Map();
        this._unusedResources = new Map();
        this._loadingResources = new Map();
        this._activeHandleCount = 0;
        this._cacheHits = 0;
        this._cacheMisses = 0;
        this._unmountCount = 0;
        this._busyUnmountDeferredCount = 0;
    }
    async init(options) {
        if (!options) {
            throw new Error("AssetBundle.init 需要配置对象。");
        }
        let catalog = options.catalog || null;
        if (!catalog) {
            if (!options.catalogUrl) {
                throw new Error("AssetBundle.init 必须提供 catalog 或 catalogUrl。");
            }
            const fetchJson = options.fetchJson || defaultFetchJson;
            catalog = await fetchJson(options.catalogUrl);
        }
        if (!catalog || catalog.schema !== "godottsx-asset-bundle-catalog-v1" || !Array.isArray(catalog.bundles)) {
            throw new Error(`无效的 AssetBundle catalog 清单（schema=${String(catalog && catalog.schema)}）。`);
        }
        if (options.verifyCatalogSignature) {
            const ok = await options.verifyCatalogSignature(catalog, options.expectedPublicKeyHex);
            if (!ok) {
                throw new Error("AssetBundle catalog 签名校验失败，拒绝加载。");
            }
        }
        else if (options.expectedPublicKeyHex) {
            const actualPub = catalog.signature && catalog.signature.publicKeyHex;
            if (!actualPub || actualPub.toLowerCase() !== options.expectedPublicKeyHex.trim().toLowerCase()) {
                throw new Error("AssetBundle catalog 签名公钥不匹配，请同时传入 verifyCatalogSignature。");
            }
        }
        const nextBundles = new Map();
        const nextResOwner = new Map();
        for (const entry of catalog.bundles) {
            if (!entry || !entry.name) {
                throw new Error("AssetBundle catalog 包含空分包名条目。");
            }
            if (nextBundles.has(entry.name)) {
                throw new Error(`AssetBundle catalog 存在重复分包名：${entry.name}`);
            }
            nextBundles.set(entry.name, entry);
            for (const rawRes of entry.resources || []) {
                const norm = normalizeResPath(rawRes);
                if (norm)
                    nextResOwner.set(norm, entry.name);
            }
        }
        validateCatalogAcyclic(nextBundles);
        this._bundlesByName.clear();
        this._resToBundleName.clear();
        this._uidToResPath.clear();
        for (const [k, v] of nextBundles.entries())
            this._bundlesByName.set(k, v);
        for (const [k, v] of nextResOwner.entries())
            this._resToBundleName.set(k, v);
        if (catalog.uidMap) {
            for (const [uid, resPath] of Object.entries(catalog.uidMap)) {
                this._uidToResPath.set(uid, normalizeResPath(resPath));
            }
        }
        this._catalog = catalog;
        this._baseUrl =
            options.baseUrl !== undefined
                ? String(options.baseUrl).replace(/\/+$/, "")
                : deriveBaseUrlFromCatalogUrl(options.catalogUrl);
        this._unusedGraceMs =
            options.unusedGraceMs !== undefined && Number.isFinite(options.unusedGraceMs)
                ? Math.max(0, Number(options.unusedGraceMs))
                : 15000;
        this._fetchBytes = options.fetchBytes;
        this._onProgress = options.onProgress;
        this._resourceLoader = options.resourceLoader || this._createDefaultResourceLoader();
        this._backend = options.backend || detectDefaultAssetBundleBackend();
        const requestedMode = options.mode || "auto";
        if (requestedMode === "skip") {
            this._mode = "skip";
        }
        else if (requestedMode === "pck") {
            this._mode = "pck";
        }
        else {
            const isEditor = this._resourceLoader.isEditorMode && this._resourceLoader.isEditorMode();
            this._mode = isEditor ? "skip" : "pck";
        }
        this._initialized = true;
        return catalog;
    }
    resolvePath(pathOrUid) {
        const clean = normalizeResPath(pathOrUid);
        if (clean.startsWith("uid://")) {
            const mapped = this._uidToResPath.get(clean);
            if (mapped)
                return mapped;
        }
        return clean;
    }
    getOwnerBundleName(pathOrUid) {
        const resolved = this.resolvePath(pathOrUid);
        return this._resToBundleName.get(resolved) || null;
    }
    isBundleMounted(bundleName) {
        return this._mounted.has(bundleName);
    }
    async preloadBundle(bundleName, options) {
        this._assertInitialized();
        const closure = this._getBundleClosureNames(bundleName);
        if (this._mode === "skip") {
            return { bundleCount: closure.length, cachedCount: closure.length, downloadedBytes: 0 };
        }
        if (options && options.mount) {
            await this.ensureBundle(bundleName, options.onProgress);
            return { bundleCount: closure.length, cachedCount: 0, downloadedBytes: 0 };
        }
        const backend = this._backend;
        let cachedCount = 0;
        let downloadedBytes = 0;
        if (typeof backend.prefetchToDisk === "function") {
            const results = await Promise.all(closure.map((name) => backend.prefetchToDisk(this._bundlesByName.get(name), {
                baseUrl: this._baseUrl,
                fetchBytes: this._fetchBytes,
            })));
            for (const r of results) {
                if (r.fromCache)
                    cachedCount += 1;
                else
                    downloadedBytes += r.bytes;
            }
            return { bundleCount: closure.length, cachedCount, downloadedBytes };
        }
        // 后端无独立预热落盘接口时退化为挂载
        await this.ensureBundle(bundleName, options && options.onProgress);
        return { bundleCount: closure.length, cachedCount, downloadedBytes };
    }
    async ensureBundle(bundleName, onProgress) {
        this._assertInitialized();
        if (this._mode === "skip")
            return;
        const closure = this._getBundleClosureNames(bundleName);
        // 先按拓扑依赖顺序挂载（依赖在前、目标包在后）
        for (const depName of closure) {
            await this._mountSingleBundle(depName, onProgress);
        }
    }
    async loadAsset(pathOrUid, options) {
        this._assertInitialized();
        const resPath = this.resolvePath(pathOrUid);
        if (!resPath) {
            throw new Error("AssetBundle.loadAsset 路径不能为空。");
        }
        const ownerBundle = this._resToBundleName.get(resPath) || null;
        // 1. 命中活跃资源缓存
        const active = this._activeResources.get(resPath);
        if (active) {
            active.refCount += 1;
            this._retainResourceDependencies(active.dependencies);
            if (ownerBundle)
                this._retainBundleClosure(ownerBundle);
            return this._createHandle(active);
        }
        // 2. 命中延迟回收池（宽限期内复用，零重复 IO）
        const unused = this._unusedResources.get(resPath);
        if (unused) {
            this._unusedResources.delete(resPath);
            unused.refCount = 1;
            unused.unusedSinceMs = 0;
            this._activeResources.set(resPath, unused);
            this._retainResourceDependencies(unused.dependencies);
            if (ownerBundle)
                this._retainBundleClosure(ownerBundle);
            return this._createHandle(unused);
        }
        // 3. 并发在途加载合并
        const inFlight = this._loadingResources.get(resPath);
        if (inFlight) {
            const rec = await inFlight;
            rec.refCount += 1;
            this._retainResourceDependencies(rec.dependencies);
            if (ownerBundle)
                this._retainBundleClosure(ownerBundle);
            return this._createHandle(rec);
        }
        const loadPromise = (async () => {
            if (ownerBundle && this._mode === "pck") {
                await this.ensureBundle(ownerBundle, options && options.onProgress);
            }
            const resource = await this._resourceLoader.load(resPath);
            if (resource === null || resource === undefined) {
                throw new Error(`AssetBundle 加载资源返回空：${resPath}`);
            }
            const bundleEntry = ownerBundle ? this._bundlesByName.get(ownerBundle) : undefined;
            const deps = (bundleEntry &&
                bundleEntry.resourceDependencies &&
                bundleEntry.resourceDependencies[resPath]) ||
                [];
            const record = {
                resPath,
                bundleName: ownerBundle,
                dependencies: [...deps],
                resource,
                refCount: 1,
                unusedSinceMs: 0,
            };
            this._activeResources.set(resPath, record);
            this._retainResourceDependencies(record.dependencies);
            if (ownerBundle && this._mode === "pck") {
                this._retainBundleClosure(ownerBundle);
            }
            return record;
        })();
        this._loadingResources.set(resPath, loadPromise);
        try {
            const record = await loadPromise;
            return this._createHandle(record);
        }
        finally {
            this._loadingResources.delete(resPath);
        }
    }
    /** `loadAsset` 的便捷别名 */
    load(pathOrUid, options) {
        return this.loadAsset(pathOrUid, options);
    }
    release(handle) {
        if (!handle || handle.released)
            return;
        handle.release();
    }
    async gcUnused(options) {
        const immediate = Boolean(options && (options.immediate || options.force));
        const nowMs = options && options.nowMs !== undefined ? options.nowMs : Date.now();
        let releasedResources = 0;
        for (const [resPath, rec] of [...this._unusedResources.entries()]) {
            if (immediate || nowMs - rec.unusedSinceMs >= this._unusedGraceMs) {
                this._unusedResources.delete(resPath);
                if (this._resourceLoader && typeof this._resourceLoader.releaseResource === "function") {
                    this._resourceLoader.releaseResource(resPath, rec.resource);
                }
                rec.resource = null;
                releasedResources += 1;
            }
        }
        const unmountedBundles = [];
        const busyDeferredBundles = [];
        let reclaimedMemfsBytes = 0;
        const backend = this._backend;
        if (backend && backend.supportsUnmount && typeof backend.unmount === "function") {
            // 反向拓扑序卸载（依赖多的业务包优先卸载，底层共享依赖包最后卸载）
            const candidates = [...this._mounted.values()]
                .filter((m) => m.refCount <= 0 && !this._hasAnyCachedResourceInBundle(m.entry.name))
                .sort((a, b) => {
                const depDiff = (b.entry.dependencies ? b.entry.dependencies.length : 0) -
                    (a.entry.dependencies ? a.entry.dependencies.length : 0);
                if (depDiff !== 0)
                    return depDiff;
                return (b.entry.priority || 0) - (a.entry.priority || 0);
            });
            for (const rec of candidates) {
                if (!immediate && rec.pendingUnmountAtMs > 0 && nowMs - rec.pendingUnmountAtMs < this._unusedGraceMs) {
                    continue;
                }
                // 若仍有其他处于挂载状态的分包依赖当前分包（例如依赖方因 ERR_BUSY 延迟卸载），则保留当前共享包
                let stillNeededByMountedDependent = false;
                for (const other of this._mounted.values()) {
                    if (other.entry.name === rec.entry.name)
                        continue;
                    if (Array.isArray(other.entry.dependencies) && other.entry.dependencies.includes(rec.entry.name)) {
                        stillNeededByMountedDependent = true;
                        break;
                    }
                }
                if (stillNeededByMountedDependent) {
                    continue;
                }
                if (typeof backend.getActiveOpenFiles === "function") {
                    const openFiles = backend.getActiveOpenFiles(rec.packId);
                    if (openFiles > 0) {
                        this._busyUnmountDeferredCount += 1;
                        busyDeferredBundles.push(rec.entry.name);
                        continue;
                    }
                }
                const res = await backend.unmount(rec.packId, rec.localPath);
                if (res.busy) {
                    this._busyUnmountDeferredCount += 1;
                    busyDeferredBundles.push(rec.entry.name);
                    continue;
                }
                if (res.ok) {
                    this._mounted.delete(rec.entry.name);
                    this._unmountCount += 1;
                    reclaimedMemfsBytes += Number(res.reclaimedMemfsBytes || 0);
                    unmountedBundles.push(rec.entry.name);
                }
            }
        }
        return {
            releasedResources,
            unmountedBundles,
            busyDeferredBundles,
            reclaimedMemfsBytes,
        };
    }
    getStats() {
        let totalMountedMemfsBytes = 0;
        let totalMountedDiskBytes = 0;
        for (const rec of this._mounted.values()) {
            totalMountedMemfsBytes += rec.memfsBytes;
            totalMountedDiskBytes += rec.diskBytes;
        }
        return {
            initialized: this._initialized,
            version: this._catalog ? this._catalog.version : "",
            mode: this._mode,
            backendName: this._backend ? this._backend.name : "uninitialized",
            supportsHostDiskZeroMemfs: Boolean(this._backend && this._backend.supportsHostDiskZeroMemfs),
            supportsUnmount: Boolean(this._backend && this._backend.supportsUnmount),
            totalCatalogBundles: this._bundlesByName.size,
            mountedBundleCount: this._mounted.size,
            activeResourceCount: this._activeResources.size,
            unusedResourceCount: this._unusedResources.size,
            activeHandleCount: this._activeHandleCount,
            totalMountedMemfsBytes,
            totalMountedDiskBytes,
            cacheHits: this._cacheHits,
            cacheMisses: this._cacheMisses,
            unmountCount: this._unmountCount,
            busyUnmountDeferredCount: this._busyUnmountDeferredCount,
        };
    }
    async reset() {
        this._activeResources.clear();
        this._unusedResources.clear();
        this._activeHandleCount = 0;
        for (const rec of this._mounted.values()) {
            rec.refCount = 0;
            rec.pendingUnmountAtMs = 0;
        }
        await this.gcUnused({ immediate: true });
        this._mounted.clear();
        this._mountingPromises.clear();
        this._loadingResources.clear();
        this._bundlesByName.clear();
        this._resToBundleName.clear();
        this._uidToResPath.clear();
        this._catalog = null;
        this._initialized = false;
    }
    _assertInitialized() {
        if (!this._initialized || !this._catalog) {
            throw new Error("AssetBundle 尚未初始化，请先调用 AssetBundle.init(...)。");
        }
    }
    _createDefaultResourceLoader() {
        const godot = resolveGlobalGodotSingletons(globalThis);
        return {
            isEditorMode: godot.isEditor,
            load(resPath) {
                if (!godot.loadResource) {
                    throw new Error(`AssetBundle 缺少 ResourceLoader.load 绑定，无法加载：${resPath}`);
                }
                return godot.loadResource(resPath);
            },
        };
    }
    _getBundleClosureNames(bundleName) {
        const entry = this._bundlesByName.get(bundleName);
        if (!entry) {
            throw new Error(`AssetBundle 未在 catalog 中找到分包：${bundleName}`);
        }
        const deps = Array.isArray(entry.dependencies) ? entry.dependencies : [];
        return [...deps, bundleName];
    }
    async _mountSingleBundle(bundleName, onProgress) {
        const existing = this._mounted.get(bundleName);
        if (existing) {
            existing.pendingUnmountAtMs = 0;
            return existing;
        }
        const inFlight = this._mountingPromises.get(bundleName);
        if (inFlight)
            return inFlight;
        const entry = this._bundlesByName.get(bundleName);
        if (!entry) {
            throw new Error(`AssetBundle 未找到分包定义：${bundleName}`);
        }
        const p = (async () => {
            const mountRes = await this._backend.acquireAndMount(entry, {
                baseUrl: this._baseUrl,
                fetchBytes: this._fetchBytes,
                onProgress: onProgress || this._onProgress,
            });
            if (mountRes.fromCache)
                this._cacheHits += 1;
            else
                this._cacheMisses += 1;
            const rec = {
                entry,
                packId: mountRes.packId,
                localPath: mountRes.localPath,
                memfsBytes: Number(mountRes.memfsBytes || 0),
                diskBytes: Number(mountRes.diskBytes || entry.bytes || 0),
                refCount: 0,
                pendingUnmountAtMs: 0,
            };
            this._mounted.set(bundleName, rec);
            return rec;
        })();
        this._mountingPromises.set(bundleName, p);
        try {
            return await p;
        }
        finally {
            this._mountingPromises.delete(bundleName);
        }
    }
    _retainBundleClosure(bundleName) {
        for (const name of this._getBundleClosureNames(bundleName)) {
            const rec = this._mounted.get(name);
            if (rec) {
                rec.refCount += 1;
                rec.pendingUnmountAtMs = 0;
            }
        }
    }
    _releaseBundleClosure(bundleName) {
        const now = Date.now();
        for (const name of this._getBundleClosureNames(bundleName)) {
            const rec = this._mounted.get(name);
            if (rec) {
                if (rec.refCount > 0)
                    rec.refCount -= 1;
                if (rec.refCount <= 0 && rec.pendingUnmountAtMs === 0) {
                    rec.pendingUnmountAtMs = now;
                }
            }
        }
    }
    _retainResourceDependencies(deps) {
        for (const depPath of deps) {
            const active = this._activeResources.get(depPath);
            if (active) {
                active.refCount += 1;
                continue;
            }
            const unused = this._unusedResources.get(depPath);
            if (unused) {
                this._unusedResources.delete(depPath);
                unused.refCount = 1;
                unused.unusedSinceMs = 0;
                this._activeResources.set(depPath, unused);
                continue;
            }
            this._activeResources.set(depPath, {
                resPath: depPath,
                bundleName: this._resToBundleName.get(depPath) || null,
                dependencies: [],
                resource: null,
                refCount: 1,
                unusedSinceMs: 0,
            });
        }
    }
    _releaseResourceDependencies(deps) {
        const now = Date.now();
        for (const depPath of deps) {
            const active = this._activeResources.get(depPath);
            if (!active)
                continue;
            if (active.refCount > 0)
                active.refCount -= 1;
            if (active.refCount <= 0) {
                this._activeResources.delete(depPath);
                active.unusedSinceMs = now;
                this._unusedResources.set(depPath, active);
            }
        }
    }
    _hasAnyCachedResourceInBundle(bundleName) {
        for (const rec of this._activeResources.values()) {
            if (rec.bundleName === bundleName)
                return true;
        }
        for (const rec of this._unusedResources.values()) {
            if (rec.bundleName === bundleName)
                return true;
        }
        return false;
    }
    _createHandle(record) {
        let released = false;
        this._activeHandleCount += 1;
        const manager = this;
        return {
            get path() {
                return record.resPath;
            },
            get bundleName() {
                return record.bundleName;
            },
            get resource() {
                return record.resource;
            },
            get released() {
                return released;
            },
            release() {
                if (released)
                    return;
                released = true;
                if (manager._activeHandleCount > 0)
                    manager._activeHandleCount -= 1;
                const active = manager._activeResources.get(record.resPath);
                if (active) {
                    if (active.refCount > 0)
                        active.refCount -= 1;
                    if (active.refCount <= 0) {
                        manager._activeResources.delete(record.resPath);
                        active.unusedSinceMs = Date.now();
                        manager._unusedResources.set(record.resPath, active);
                    }
                    manager._releaseResourceDependencies(active.dependencies);
                }
                if (record.bundleName && manager._mode === "pck") {
                    manager._releaseBundleClosure(record.bundleName);
                }
            },
        };
    }
}
export const AssetBundle = new AssetBundleManager();
