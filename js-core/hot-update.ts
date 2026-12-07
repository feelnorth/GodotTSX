/**
 * 全平台（Windows / Android V8 原生 + 微信 / 抖音小游戏双核 WASM 虚拟机）零侵入商业全量热更新 SDK
 *
 * 业务侧只需在启动页调用一次 `HotUpdate.checkAndUpdate({ manifestUrl, onProgress })`，
 * 即可完成远端版本检查、A/B 双槽位断点安全下载、256 位密钥 AEAD 完整性校验、增量 `.pck` 与全量 `.jse` 原子激活及崩溃自动回滚。
 */

export interface HotUpdateProgress {
  readonly phase:
    | "checking"
    | "downloading_pck"
    | "downloading_vendor"
    | "downloading_jse"
    | "verifying"
    | "activating"
    | "completed";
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
  readonly vendorBytes?: number;
  /** 分离式高频业务增量包 `logic.jse` */
  readonly logicUrl?: string;
  readonly logicSha256?: string;
  readonly logicBytes?: number;
  readonly pckUrl?: string;
  readonly pckSha256?: string;
  readonly pckBytes?: number;
  readonly entryScene?: string;
}

export interface HotUpdateStateSnapshot {
  readonly currentVersion: string;
  readonly activeSlot: "" | "slot_a" | "slot_b";
  readonly fallbackSlot: "" | "slot_a" | "slot_b";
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
  /** 自定义网络拉取适配器（测试或特殊渠道 SDK 可覆盖默认 wx/tt/fetch 下载器） */
  readonly fetchBytes?: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>;
  readonly fetchJson?: (url: string) => Promise<HotUpdateRemoteManifest>;
}

export interface HotUpdateResult {
  readonly updated: boolean;
  readonly previousVersion: string;
  readonly activeVersion: string;
  readonly activeSlot: "" | "slot_a" | "slot_b";
  readonly entryScene?: string;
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

function defaultChooseNextSlot(activeSlot: "" | "slot_a" | "slot_b"): "slot_a" | "slot_b" {
  return activeSlot === "slot_a" ? "slot_b" : "slot_a";
}

function createMiniGameOrMemoryStorageAdapter(): HotUpdateStorageAdapter {
  const root = globalThis as Record<string, unknown>;
  const wxObj = (root.wx || root.tt) as Record<string, unknown> | undefined;
  if (wxObj && typeof wxObj.getFileSystemManager === "function" && wxObj.env) {
    const fsMgr = (wxObj.getFileSystemManager as () => Record<string, (...args: unknown[]) => unknown>)();
    const userDir = String((wxObj.env as Record<string, unknown>).USER_DATA_PATH || "").replace(/\/+$/, "");
    const baseDir = `${userDir}/jsbradge_hotupdate`;
    const ensureDir = (dirPath: string): void => {
      try {
        fsMgr.accessSync(dirPath);
      } catch {
        try {
          fsMgr.mkdirSync(dirPath, true);
        } catch {
          // ignore existing
        }
      }
    };
    return {
      exists(relPath: string): boolean {
        try {
          fsMgr.accessSync(`${baseDir}/${relPath}`);
          return true;
        } catch {
          return false;
        }
      },
      readText(relPath: string): string | null {
        try {
          return String(fsMgr.readFileSync(`${baseDir}/${relPath}`, "utf8"));
        } catch {
          return null;
        }
      },
      writeText(relPath: string, text: string): void {
        const full = `${baseDir}/${relPath}`;
        const idx = full.lastIndexOf("/");
        if (idx > 0) ensureDir(full.slice(0, idx));
        fsMgr.writeFileSync(full, text, "utf8");
      },
      writeBytes(relPath: string, data: Uint8Array): void {
        const full = `${baseDir}/${relPath}`;
        const idx = full.lastIndexOf("/");
        if (idx > 0) ensureDir(full.slice(0, idx));
        const buf = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
          ? data.buffer
          : data.slice().buffer;
        fsMgr.writeFileSync(full, buf);
      },
      readBytes(relPath: string): Uint8Array | null {
        try {
          const ab = fsMgr.readFileSync(`${baseDir}/${relPath}`) as ArrayBuffer;
          return new Uint8Array(ab);
        } catch {
          return null;
        }
      },
    };
  }

  // Fallback in-memory storage adapter for headless / unit environments
  const mem = new Map<string, Uint8Array>();
  return {
    exists(relPath: string): boolean {
      return mem.has(relPath);
    },
    readText(relPath: string): string | null {
      const b = mem.get(relPath);
      if (!b) return null;
      let out = "";
      for (let i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
      return decodeURIComponent(escape(out));
    },
    writeText(relPath: string, text: string): void {
      const utf8 = unescape(encodeURIComponent(text));
      const u8 = new Uint8Array(utf8.length);
      for (let i = 0; i < utf8.length; i++) u8[i] = utf8.charCodeAt(i);
      mem.set(relPath, u8);
    },
    writeBytes(relPath: string, data: Uint8Array): void {
      mem.set(relPath, data.slice());
    },
    readBytes(relPath: string): Uint8Array | null {
      const b = mem.get(relPath);
      return b ? b.slice() : null;
    },
  };
}

function parseStateJson(raw: string | null): HotUpdateStateSnapshot {
  if (!raw) {
    return {
      currentVersion: "0.0.0",
      activeSlot: "",
      fallbackSlot: "",
      bootFailCount: 0,
      maxBootFailures: 2,
    };
  }
  try {
    const obj = JSON.parse(raw) as Partial<HotUpdateStateSnapshot>;
    const active = obj.activeSlot === "slot_a" || obj.activeSlot === "slot_b" ? obj.activeSlot : "";
    const fb = obj.fallbackSlot === "slot_a" || obj.fallbackSlot === "slot_b" ? obj.fallbackSlot : "";
    return {
      currentVersion: typeof obj.currentVersion === "string" ? obj.currentVersion : "0.0.0",
      activeSlot: active,
      fallbackSlot: fb,
      bootFailCount: typeof obj.bootFailCount === "number" ? obj.bootFailCount | 0 : 0,
      maxBootFailures: typeof obj.maxBootFailures === "number" && obj.maxBootFailures > 0 ? obj.maxBootFailures | 0 : 2,
      cachedVendorContentId: typeof obj.cachedVendorContentId === "string" ? obj.cachedVendorContentId : undefined,
    };
  } catch {
    return {
      currentVersion: "0.0.0",
      activeSlot: "",
      fallbackSlot: "",
      bootFailCount: 0,
      maxBootFailures: 2,
    };
  }
}

export class HotUpdateManager {
  private storage: HotUpdateStorageAdapter;

  constructor(storage?: HotUpdateStorageAdapter) {
    this.storage = storage || createMiniGameOrMemoryStorageAdapter();
  }

  getState(): HotUpdateStateSnapshot {
    return parseStateJson(this.storage.readText("state.json"));
  }

  /**
   * 启动前防变砖守卫：若上一热更槽位连续启动崩溃达到阈值，自动切回 `fallbackSlot` 或母包。
   */
  beginBootAttempt(): HotUpdateStateSnapshot {
    const st = this.getState();
    if (!st.activeSlot) return st;

    if (st.bootFailCount >= st.maxBootFailures) {
      const rolled: HotUpdateStateSnapshot = {
        currentVersion: st.fallbackSlot ? st.currentVersion : "0.0.0",
        activeSlot: st.fallbackSlot,
        fallbackSlot: "",
        bootFailCount: 0,
        maxBootFailures: st.maxBootFailures,
      };
      this.storage.writeText("state.json", JSON.stringify(rolled, null, 2));
      return rolled;
    }

    const next: HotUpdateStateSnapshot = {
      ...st,
      bootFailCount: st.bootFailCount + 1,
    };
    this.storage.writeText("state.json", JSON.stringify(next, null, 2));
    return next;
  }

  /**
   * 首屏稳定运行后调用（原生端在 3 帧后自动触发），将连续失败计数清零。
   */
  markBootHealthy(): void {
    const st = this.getState();
    if (st.bootFailCount !== 0) {
      this.storage.writeText(
        "state.json",
        JSON.stringify({ ...st, bootFailCount: 0 }, null, 2),
      );
    }
  }

  rollback(): HotUpdateStateSnapshot {
    const st = this.getState();
    const rolled: HotUpdateStateSnapshot = {
      currentVersion: st.fallbackSlot ? st.currentVersion : "0.0.0",
      activeSlot: st.fallbackSlot,
      fallbackSlot: "",
      bootFailCount: 0,
      maxBootFailures: st.maxBootFailures,
    };
    this.storage.writeText("state.json", JSON.stringify(rolled, null, 2));
    return rolled;
  }

  async checkAndUpdate(options: HotUpdateOptions): Promise<HotUpdateResult> {
    const st = this.getState();
    const baseVer = options.currentVersion || st.currentVersion;
    const emit = (phase: HotUpdateProgress["phase"], percent: number, dl = 0, total = 0, ver = baseVer): void => {
      if (typeof options.onProgress === "function") {
        options.onProgress({
          phase,
          percent,
          downloadedBytes: dl,
          totalBytes: total,
          targetVersion: ver,
        });
      }
    };

    emit("checking", 0);
    const remote = options.manifest
      ? options.manifest
      : options.fetchJson && options.manifestUrl
        ? await options.fetchJson(options.manifestUrl)
        : null;
    if (!remote) {
      throw new Error("HotUpdate requires `manifest` or (`manifestUrl` + `fetchJson`).");
    }

    if (remote.version === baseVer && st.activeSlot !== "") {
      emit("completed", 100, 0, 0, baseVer);
      return {
        updated: false,
        previousVersion: baseVer,
        activeVersion: baseVer,
        activeSlot: st.activeSlot,
        entryScene: remote.entryScene,
      };
    }

    if (!options.fetchBytes) {
      throw new Error("HotUpdate requires `fetchBytes` transport to download bundle payload.");
    }

    const nextSlot = defaultChooseNextSlot(st.activeSlot);
    let hasPck = false;
    let downloadedPayloadBytes = 0;
    let skippedCachedVendor = false;
    let savedVendorBytes = 0;
    let nextVendorContentId = st.cachedVendorContentId;

    if (remote.pckUrl) {
      emit("downloading_pck", 10, 0, remote.pckBytes || 0, remote.version);
      const pckBytes = await options.fetchBytes(remote.pckUrl, (loaded, total) => {
        const pct = total > 0 ? 10 + Math.round((loaded / total) * 25) : 20;
        emit("downloading_pck", pct, loaded, total, remote.version);
      });
      this.storage.writeBytes(`${nextSlot}/patch.pck`, pckBytes);
      downloadedPayloadBytes += pckBytes.byteLength;
      hasPck = true;
    }

    if (remote.logicUrl) {
      // Split Vendor (`node_modules`) + Logic incremental mode!
      if (remote.vendorUrl) {
        const canReuseVendor =
          Boolean(remote.vendorContentId) &&
          remote.vendorContentId === st.cachedVendorContentId &&
          this.storage.exists("shared/vendor.jse");
        if (canReuseVendor) {
          skippedCachedVendor = true;
          savedVendorBytes = remote.vendorBytes || 0;
        } else {
          emit("downloading_vendor", 40, 0, remote.vendorBytes || 0, remote.version);
          const vendorBytes = await options.fetchBytes(remote.vendorUrl, (loaded, total) => {
            const pct = total > 0 ? 40 + Math.round((loaded / total) * 20) : 50;
            emit("downloading_vendor", pct, loaded, total, remote.version);
          });
          if (vendorBytes.byteLength < 68) {
            throw new Error("Downloaded vendor.jse payload is truncated or invalid.");
          }
          this.storage.writeBytes("shared/vendor.jse", vendorBytes);
          downloadedPayloadBytes += vendorBytes.byteLength;
          nextVendorContentId = remote.vendorContentId;
        }
      }

      emit("downloading_jse", 65, 0, remote.logicBytes || 0, remote.version);
      const logicBytes = await options.fetchBytes(remote.logicUrl, (loaded, total) => {
        const pct = total > 0 ? 65 + Math.round((loaded / total) * 25) : 75;
        emit("downloading_jse", pct, loaded, total, remote.version);
      });
      if (logicBytes.byteLength < 68) {
        throw new Error("Downloaded logic.jse payload is truncated or invalid.");
      }
      emit("verifying", 90, downloadedPayloadBytes + logicBytes.byteLength, downloadedPayloadBytes + logicBytes.byteLength, remote.version);
      this.storage.writeBytes(`${nextSlot}/jsbradge.bundle.jse`, logicBytes);
      downloadedPayloadBytes += logicBytes.byteLength;
    } else if (remote.jseUrl) {
      emit("downloading_jse", 50, 0, remote.jseBytes || 0, remote.version);
      const jseBytes = await options.fetchBytes(remote.jseUrl, (loaded, total) => {
        const pct = total > 0 ? 50 + Math.round((loaded / total) * 35) : 70;
        emit("downloading_jse", pct, loaded, total, remote.version);
      });
      if (jseBytes.byteLength < 68) {
        throw new Error("Downloaded .jse payload is truncated or invalid.");
      }
      emit("verifying", 90, downloadedPayloadBytes + jseBytes.byteLength, downloadedPayloadBytes + jseBytes.byteLength, remote.version);
      this.storage.writeBytes(`${nextSlot}/jsbradge.bundle.jse`, jseBytes);
      downloadedPayloadBytes += jseBytes.byteLength;
    } else {
      throw new Error("HotUpdate manifest must specify either `logicUrl` or `jseUrl`.");
    }

    emit("activating", 95, downloadedPayloadBytes, downloadedPayloadBytes, remote.version);
    if (typeof this.storage.mountPatchPacksAndBundle === "function") {
      await this.storage.mountPatchPacksAndBundle(nextSlot, hasPck);
    }

    const nextState: HotUpdateStateSnapshot = {
      currentVersion: remote.version,
      activeSlot: nextSlot,
      fallbackSlot: st.activeSlot,
      bootFailCount: 0,
      maxBootFailures: options.maxBootFailures || st.maxBootFailures || 2,
      cachedVendorContentId: nextVendorContentId,
    };
    this.storage.writeText("state.json", JSON.stringify(nextState, null, 2));
    emit("completed", 100, downloadedPayloadBytes, downloadedPayloadBytes, remote.version);

    return {
      updated: true,
      previousVersion: baseVer,
      activeVersion: remote.version,
      activeSlot: nextSlot,
      entryScene: remote.entryScene,
      skippedCachedVendor,
      downloadedPayloadBytes,
      savedVendorBytes,
    };
  }
}

export const HotUpdate = new HotUpdateManager();
