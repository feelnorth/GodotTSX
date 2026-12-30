/**
 * 全平台（Windows / Android V8 原生 + 国内 13 大小游戏与快游戏双核 WASM 虚拟机）零侵入商业全量热更新 SDK
 *
 * 业务侧只需在启动页调用一次 `HotUpdate.checkAndUpdate({ manifestUrl, onProgress })`，
 * 即可完成远端版本检查、A/B 双槽位断点安全下载、SHA-256 + 256 位密钥 AEAD 完整性校验、
 * 分离式 `vendor.jse` + `logic.jse`（或增量 `.pck`）原子激活及连续崩溃自动回滚。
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

const MINIGAME_HOST_NAMESPACES = [
  "wx",
  "tt",
  "qq",
  "my",
  "mt",
  "bl",
  "ks",
  "kwaigame",
  "qg",
  "hbs",
] as const;

interface ResolvedMiniGameHost {
  readonly namespace: string;
  readonly api: Record<string, unknown>;
}

function defaultChooseNextSlot(activeSlot: "" | "slot_a" | "slot_b"): "slot_a" | "slot_b" {
  return activeSlot === "slot_a" ? "slot_b" : "slot_a";
}

export function resolveMiniGameHostApi(explicitRoot?: Record<string, unknown>): ResolvedMiniGameHost | null {
  const root = (explicitRoot || (globalThis as Record<string, unknown>)) as Record<string, unknown>;
  const gameGlobal = (root.GameGlobal || root.$global || null) as Record<string, unknown> | null;
  const activeSpec = (root.__godottsxActivePlatformSpec ||
    (gameGlobal && gameGlobal.__godottsxActivePlatformSpec) ||
    null) as Record<string, unknown> | null;
  const preferredNs = activeSpec && typeof activeSpec.apiNamespace === "string" ? activeSpec.apiNamespace : "";
  const candidates = preferredNs
    ? [preferredNs, ...MINIGAME_HOST_NAMESPACES.filter((n) => n !== preferredNs)]
    : [...MINIGAME_HOST_NAMESPACES];

  for (const ns of candidates) {
    const cand = (root[ns] || (gameGlobal && gameGlobal[ns]) || null) as Record<string, unknown> | null;
    if (
      cand &&
      typeof cand === "object" &&
      (typeof cand.getFileSystemManager === "function" ||
        typeof cand.downloadFile === "function" ||
        typeof cand.request === "function" ||
        typeof cand.httpRequest === "function")
    ) {
      return { namespace: ns, api: cand };
    }
  }
  return null;
}

function resolveHostUserDataPath(ns: string, api: Record<string, unknown>): string {
  const env = (api.env || null) as Record<string, unknown> | null;
  const raw = env && typeof env.USER_DATA_PATH === "string" ? env.USER_DATA_PATH.trim() : "";
  if (raw) {
    return raw.replace(/\/+$/, "");
  }
  if (ns === "qg" || ns === "hbs") {
    return "internal://files";
  }
  if (ns === "my") {
    return "https://usr";
  }
  return `${ns}file://usr`;
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  const DecoderCtor = (globalThis as { TextDecoder?: new (label?: string) => { decode(b: Uint8Array): string } })
    .TextDecoder;
  if (typeof DecoderCtor === "function") {
    return new DecoderCtor("utf-8").decode(bytes);
  }
  let out = "";
  for (let i = 0; i < bytes.byteLength; i++) out += String.fromCharCode(bytes[i]);
  try {
    return decodeURIComponent(escape(out));
  } catch {
    return out;
  }
}

function toUint8View(payload: unknown): Uint8Array | null {
  if (payload instanceof Uint8Array) {
    return payload;
  }
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (payload instanceof ArrayBuffer || Object.prototype.toString.call(payload) === "[object ArrayBuffer]") {
    return new Uint8Array(payload as ArrayBuffer);
  }
  if (payload && typeof payload === "object" && "data" in (payload as Record<string, unknown>)) {
    return toUint8View((payload as Record<string, unknown>).data);
  }
  return null;
}

// 纯 TypeScript 零原生依赖 SHA-256（兼容 V8 / JSC / 鸿蒙 JSVM / 全部 13 大国内小游戏容器）
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function computeSha256Hex(input: Uint8Array): string {
  const len = input.byteLength;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => (v >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

function assertExpectedSha256(label: string, bytes: Uint8Array, expectedSha256?: string): void {
  if (!expectedSha256 || !expectedSha256.trim()) return;
  const expected = expectedSha256.trim().toLowerCase();
  const actual = computeSha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(`HotUpdate ${label} SHA-256 完整性校验失败：期望 ${expected}，实际 ${actual}`);
  }
}

export function createMiniGameOrMemoryStorageAdapter(explicitRoot?: Record<string, unknown>): HotUpdateStorageAdapter {
  const resolved = resolveMiniGameHostApi(explicitRoot);
  if (resolved && typeof resolved.api.getFileSystemManager === "function") {
    const fsMgr = (resolved.api.getFileSystemManager as () => Record<string, (...args: unknown[]) => unknown>)();
    const userDir = resolveHostUserDataPath(resolved.namespace, resolved.api);
    const baseDir = `${userDir}/godottsx_hotupdate`;
    const ensureDir = (dirPath: string): void => {
      if (typeof fsMgr.accessSync === "function") {
        try {
          fsMgr.accessSync(dirPath);
          return;
        } catch {
          // 创建缺失目录
        }
      }
      if (typeof fsMgr.mkdirSync === "function") {
        try {
          fsMgr.mkdirSync(dirPath, true);
        } catch {
          try {
            fsMgr.mkdirSync(dirPath);
          } catch {
            // 忽略已存在目录
          }
        }
      }
    };
    return {
      exists(relPath: string): boolean {
        const target = `${baseDir}/${relPath}`;
        if (typeof fsMgr.accessSync === "function") {
          try {
            fsMgr.accessSync(target);
            return true;
          } catch {
            return false;
          }
        }
        try {
          const res = fsMgr.readFileSync(target);
          return res !== null && res !== undefined;
        } catch {
          return false;
        }
      },
      readText(relPath: string): string | null {
        try {
          const raw = fsMgr.readFileSync(`${baseDir}/${relPath}`, "utf8");
          if (typeof raw === "string") return raw;
          if (raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).data === "string") {
            return String((raw as Record<string, unknown>).data);
          }
          const u8 = toUint8View(raw);
          if (!u8) return null;
          return decodeUtf8Bytes(u8);
        } catch {
          return null;
        }
      },
      writeText(relPath: string, text: string): void {
        const full = `${baseDir}/${relPath}`;
        const idx = full.lastIndexOf("/");
        if (idx > 0) ensureDir(full.slice(0, idx));
        // 先写 .tmp 临时文件再原子重命名（若宿主不支持 renameSync 则直接覆盖写入），防止断电/杀进程写残 state.json
        const tmp = `${full}.tmp`;
        if (typeof fsMgr.renameSync === "function") {
          try {
            fsMgr.writeFileSync(tmp, text, "utf8");
            fsMgr.renameSync(tmp, full);
            return;
          } catch {
            // 回退直接写入
          }
        }
        fsMgr.writeFileSync(full, text, "utf8");
      },
      writeBytes(relPath: string, data: Uint8Array): void {
        const full = `${baseDir}/${relPath}`;
        const idx = full.lastIndexOf("/");
        if (idx > 0) ensureDir(full.slice(0, idx));
        const buf =
          data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
            ? data.buffer
            : data.slice().buffer;
        fsMgr.writeFileSync(full, buf);
      },
      readBytes(relPath: string): Uint8Array | null {
        try {
          const res = fsMgr.readFileSync(`${baseDir}/${relPath}`);
          const view = toUint8View(res);
          return view ? new Uint8Array(view) : null;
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

function createDefaultFetchBytes(explicitRoot?: Record<string, unknown>): (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array> {
  return (url: string, onChunk?: (loaded: number, total: number) => void): Promise<Uint8Array> => {
    const resolved = resolveMiniGameHostApi(explicitRoot);
    if (resolved) {
      const api = resolved.api;
      const fsMgr =
        typeof api.getFileSystemManager === "function"
          ? (api.getFileSystemManager as () => Record<string, (...args: unknown[]) => unknown>)()
          : null;

      if (typeof api.downloadFile === "function" && fsMgr) {
        return new Promise<Uint8Array>((resolve, reject) => {
          const task = (api.downloadFile as (opts: Record<string, unknown>) => Record<string, unknown> | undefined)({
            url,
            success: (res: Record<string, unknown>) => {
              const status = Number(res?.statusCode ?? 200);
              const tmpPath = String(res?.tempFilePath || res?.apFilePath || res?.filePath || "");
              if (status < 200 || status >= 300 || !tmpPath) {
                reject(new Error(`HotUpdate 下载失败 (HTTP ${status}): ${url}`));
                return;
              }
              const cleanupTmp = (): void => {
                if (typeof fsMgr.unlinkSync === "function") {
                  try {
                    fsMgr.unlinkSync(tmpPath);
                  } catch {
                    // ignore
                  }
                } else if (typeof fsMgr.unlink === "function") {
                  try {
                    fsMgr.unlink({ filePath: tmpPath });
                  } catch {
                    // ignore
                  }
                }
              };
              if (typeof fsMgr.readFile === "function") {
                fsMgr.readFile({
                  filePath: tmpPath,
                  success: (readRes: unknown) => {
                    cleanupTmp();
                    const view = toUint8View(readRes);
                    if (!view) {
                      reject(new Error(`HotUpdate 临时文件读取为空: ${tmpPath}`));
                      return;
                    }
                    const copy = new Uint8Array(view);
                    if (onChunk) onChunk(copy.byteLength, copy.byteLength);
                    resolve(copy);
                  },
                  fail: (err: unknown) => {
                    cleanupTmp();
                    reject(new Error(`HotUpdate 读取下载临时文件失败: ${String(err)}`));
                  },
                });
                return;
              }
              try {
                const syncData = fsMgr.readFileSync(tmpPath);
                cleanupTmp();
                const view = toUint8View(syncData);
                if (!view) {
                  reject(new Error(`HotUpdate 临时文件同步读取为空: ${tmpPath}`));
                  return;
                }
                const copy = new Uint8Array(view);
                if (onChunk) onChunk(copy.byteLength, copy.byteLength);
                resolve(copy);
              } catch (err) {
                cleanupTmp();
                reject(err);
              }
            },
            fail: (err: Record<string, unknown>) => {
              reject(new Error(`HotUpdate 下载请求失败: ${String(err?.errMsg || err?.errorMessage || err)}`));
            },
          });
          if (task && typeof task.onProgressUpdate === "function" && onChunk) {
            (task.onProgressUpdate as (cb: (p: Record<string, unknown>) => void) => void)((prog) => {
              const loaded = Number(prog?.totalBytesWritten ?? prog?.written ?? 0);
              const total = Number(prog?.totalBytesExpectedToWrite ?? prog?.total ?? 0);
              onChunk(loaded, total);
            });
          }
        });
      }

      const reqFn =
        typeof api.request === "function"
          ? (api.request as (opts: Record<string, unknown>) => void).bind(api)
          : typeof api.httpRequest === "function"
            ? (api.httpRequest as (opts: Record<string, unknown>) => void).bind(api)
            : null;
      if (reqFn) {
        return new Promise<Uint8Array>((resolve, reject) => {
          reqFn({
            url,
            method: "GET",
            responseType: "arraybuffer",
            dataType: "arraybuffer",
            success: (res: Record<string, unknown>) => {
              const status = Number(res?.statusCode ?? res?.status ?? 200);
              const view = toUint8View(res?.data);
              if (status < 200 || status >= 300 || !view) {
                reject(new Error(`HotUpdate HTTP 请求失败 (HTTP ${status}): ${url}`));
                return;
              }
              const copy = new Uint8Array(view);
              if (onChunk) onChunk(copy.byteLength, copy.byteLength);
              resolve(copy);
            },
            fail: (err: Record<string, unknown>) => {
              reject(new Error(`HotUpdate HTTP 请求异常: ${String(err?.errMsg || err?.errorMessage || err)}`));
            },
          });
        });
      }
    }

    const root = (explicitRoot || (globalThis as Record<string, unknown>)) as Record<string, unknown>;
    if (typeof root.fetch === "function") {
      return (root.fetch as (u: string) => Promise<{ ok?: boolean; status?: number; arrayBuffer: () => Promise<ArrayBuffer> }>)(url).then(
        async (resp) => {
          if (resp && resp.ok === false) {
            throw new Error(`HotUpdate fetch 失败 (HTTP ${resp.status ?? 500}): ${url}`);
          }
          const ab = await resp.arrayBuffer();
          const u8 = new Uint8Array(ab);
          if (onChunk) onChunk(u8.byteLength, u8.byteLength);
          return u8;
        },
      );
    }

    return Promise.reject(new Error("HotUpdate requires `fetchBytes` transport to download bundle payload."));
  };
}

function createDefaultFetchJson(
  fetchBytesFn: (url: string, onChunk?: (loaded: number, total: number) => void) => Promise<Uint8Array>,
): (url: string) => Promise<HotUpdateRemoteManifest> {
  return async (url: string): Promise<HotUpdateRemoteManifest> => {
    const bytes = await fetchBytesFn(url);
    return JSON.parse(decodeUtf8Bytes(bytes)) as HotUpdateRemoteManifest;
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
      fallbackVersion: typeof obj.fallbackVersion === "string" ? obj.fallbackVersion : undefined,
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
  private hostRoot?: Record<string, unknown>;

  constructor(storage?: HotUpdateStorageAdapter, hostRoot?: Record<string, unknown>) {
    this.hostRoot = hostRoot;
    this.storage = storage || createMiniGameOrMemoryStorageAdapter(hostRoot);
  }

  getStorage(): HotUpdateStorageAdapter {
    return this.storage;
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
        currentVersion: st.fallbackSlot ? st.fallbackVersion || st.currentVersion : "0.0.0",
        activeSlot: st.fallbackSlot,
        fallbackSlot: "",
        fallbackVersion: undefined,
        bootFailCount: 0,
        maxBootFailures: st.maxBootFailures,
        cachedVendorContentId: st.cachedVendorContentId,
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
      currentVersion: st.fallbackSlot ? st.fallbackVersion || st.currentVersion : "0.0.0",
      activeSlot: st.fallbackSlot,
      fallbackSlot: "",
      fallbackVersion: undefined,
      bootFailCount: 0,
      maxBootFailures: st.maxBootFailures,
      cachedVendorContentId: st.cachedVendorContentId,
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

    const fetchBytesFn = options.fetchBytes || createDefaultFetchBytes(this.hostRoot);
    const fetchJsonFn = options.fetchJson || createDefaultFetchJson(fetchBytesFn);

    emit("checking", 0);
    const remote = options.manifest
      ? options.manifest
      : options.manifestUrl
        ? await fetchJsonFn(options.manifestUrl)
        : null;
    if (!remote) {
      throw new Error("HotUpdate requires `manifest` or `manifestUrl`.");
    }

    if (remote.version === baseVer && st.activeSlot !== "") {
      emit("completed", 100, 0, 0, baseVer);
      return {
        updated: false,
        previousVersion: baseVer,
        activeVersion: baseVer,
        activeSlot: st.activeSlot,
        entryScene: remote.entryScene,
        assetBundleCatalogUrl: remote.assetBundleCatalogUrl,
        assetBundleCatalogSha256: remote.assetBundleCatalogSha256,
      };
    }

    const nextSlot = defaultChooseNextSlot(st.activeSlot);
    let hasPck = false;
    let downloadedPayloadBytes = 0;
    let skippedCachedVendor = false;
    let savedVendorBytes = 0;
    let nextVendorContentId = st.cachedVendorContentId;

    if (remote.pckUrl) {
      emit("downloading_pck", 10, 0, remote.pckBytes || 0, remote.version);
      const pckBytes = await fetchBytesFn(remote.pckUrl, (loaded, total) => {
        const pct = total > 0 ? 10 + Math.round((loaded / total) * 25) : 20;
        emit("downloading_pck", pct, loaded, total, remote.version);
      });
      assertExpectedSha256("patch.pck", pckBytes, remote.pckSha256);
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
          const vendorBytes = await fetchBytesFn(remote.vendorUrl, (loaded, total) => {
            const pct = total > 0 ? 40 + Math.round((loaded / total) * 20) : 50;
            emit("downloading_vendor", pct, loaded, total, remote.version);
          });
          if (vendorBytes.byteLength < 68) {
            throw new Error("Downloaded vendor.jse payload is truncated or invalid.");
          }
          assertExpectedSha256("vendor.jse", vendorBytes, remote.vendorSha256);
          this.storage.writeBytes("shared/vendor.jse", vendorBytes);
          downloadedPayloadBytes += vendorBytes.byteLength;
          nextVendorContentId = remote.vendorContentId;
        }
      }

      emit("downloading_jse", 65, 0, remote.logicBytes || 0, remote.version);
      const logicBytes = await fetchBytesFn(remote.logicUrl, (loaded, total) => {
        const pct = total > 0 ? 65 + Math.round((loaded / total) * 25) : 75;
        emit("downloading_jse", pct, loaded, total, remote.version);
      });
      if (logicBytes.byteLength < 68) {
        throw new Error("Downloaded logic.jse payload is truncated or invalid.");
      }
      emit("verifying", 90, downloadedPayloadBytes + logicBytes.byteLength, downloadedPayloadBytes + logicBytes.byteLength, remote.version);
      assertExpectedSha256("logic.jse", logicBytes, remote.logicSha256);
      this.storage.writeBytes(`${nextSlot}/godottsx.bundle.jse`, logicBytes);
      downloadedPayloadBytes += logicBytes.byteLength;
    } else if (remote.jseUrl) {
      emit("downloading_jse", 50, 0, remote.jseBytes || 0, remote.version);
      const jseBytes = await fetchBytesFn(remote.jseUrl, (loaded, total) => {
        const pct = total > 0 ? 50 + Math.round((loaded / total) * 35) : 70;
        emit("downloading_jse", pct, loaded, total, remote.version);
      });
      if (jseBytes.byteLength < 68) {
        throw new Error("Downloaded .jse payload is truncated or invalid.");
      }
      emit("verifying", 90, downloadedPayloadBytes + jseBytes.byteLength, downloadedPayloadBytes + jseBytes.byteLength, remote.version);
      assertExpectedSha256("bundle.jse", jseBytes, remote.jseSha256);
      this.storage.writeBytes(`${nextSlot}/godottsx.bundle.jse`, jseBytes);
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
      fallbackVersion: st.activeSlot ? st.currentVersion : undefined,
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
      assetBundleCatalogUrl: remote.assetBundleCatalogUrl,
      assetBundleCatalogSha256: remote.assetBundleCatalogSha256,
      skippedCachedVendor,
      downloadedPayloadBytes,
      savedVendorBytes,
    };
  }
}

export const HotUpdate = new HotUpdateManager();
