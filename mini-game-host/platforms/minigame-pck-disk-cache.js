(function (root) {
  "use strict";

  var DEFAULT_MAX_CACHE_BYTES = 160 * 1024 * 1024; // 160 MiB（安全低于各小游戏平台 200 MiB USER_DATA_PATH 配额）
  var CACHE_DIR_NAME = "godottsx_pck_cache";
  var INDEX_FILE_NAME = "cache_index_v1.json";

  function toUint8(data) {
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
      return new Uint8Array(data);
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return new Uint8Array(0);
  }

  function toExactArrayBuffer(u8) {
    var view = toUint8(u8);
    if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
      return view.buffer;
    }
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
  }

  // 轻量 32-bit FNV-1a 校验指纹（结合精确文件大小 + 首尾魔数 + 全量或采样字节指纹，零 WebCrypto 异步阻塞）
  function computeFastContentDigestHex(bytes) {
    var view = toUint8(bytes);
    var h1 = 0x811c9dc5 >>> 0;
    var h2 = 0x9e3779b9 >>> 0;
    var len = view.byteLength;
    var step = len > 4 * 1024 * 1024 ? Math.max(1, Math.floor(len / (512 * 1024))) : 1;
    for (var i = 0; i < len; i += step) {
      var b = view[i];
      h1 ^= b;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (b + (i & 0xff)) & 0xff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    // 始终覆盖首尾 256 字节防止截断损坏漏检
    var tailStart = Math.max(0, len - 256);
    for (var t = tailStart; t < len; t += 1) {
      h1 ^= view[t];
      h1 = Math.imul(h1, 0x01000193) >>> 0;
    }
    return (
      ("00000000" + h1.toString(16)).slice(-8) +
      ("00000000" + h2.toString(16)).slice(-8) +
      "_" +
      String(len)
    );
  }

  function joinPosix(base, sub) {
    return String(base || "").replace(/\/+$/, "") + "/" + String(sub || "").replace(/^\/+/, "");
  }

  function isQuotaExceededError(err) {
    var msg = String((err && (err.errMsg || err.errorMessage || err.message)) || err || "").toLowerCase();
    return (
      msg.indexOf("enospc") >= 0 ||
      msg.indexOf("storage limit") >= 0 ||
      msg.indexOf("maximum size") >= 0 ||
      msg.indexOf("quota") >= 0 ||
      msg.indexOf("no space") >= 0
    );
  }

  function createMiniGamePckDiskCache(options) {
    var opts = options || {};
    var hostApi = opts.hostApi || null;
    var fsManager =
      opts.fsManager ||
      (hostApi && typeof hostApi.getFileSystemManager === "function" ? hostApi.getFileSystemManager() : null);
    var userDataPath = String(
      opts.userDataPath ||
        (hostApi && hostApi.env && hostApi.env.USER_DATA_PATH) ||
        "",
    ).replace(/\/+$/, "");
    var maxCacheBytes =
      Number(opts.maxCacheBytes) > 0 ? Number(opts.maxCacheBytes) : DEFAULT_MAX_CACHE_BYTES;
    var inflateRawBytesAsync = opts.inflateRawBytesAsync || null;
    var emitLog = typeof opts.emitLog === "function" ? opts.emitLog : function () {};

    var cacheDir = userDataPath ? joinPosix(userDataPath, CACHE_DIR_NAME) : "";
    var indexFilePath = cacheDir ? joinPosix(cacheDir, INDEX_FILE_NAME) : "";

    function canUseDiskCache() {
      return Boolean(
        fsManager &&
          cacheDir &&
          (typeof fsManager.readFile === "function" || typeof fsManager.readFileSync === "function"),
      );
    }

    function ensureCacheDirSync() {
      if (!canUseDiskCache()) return false;
      if (typeof fsManager.accessSync === "function") {
        try {
          fsManager.accessSync(cacheDir);
          return true;
        } catch (_e) {
          // 目录不存在，继续创建
        }
      }
      if (typeof fsManager.mkdirSync === "function") {
        try {
          fsManager.mkdirSync(cacheDir, true);
          return true;
        } catch (_e1) {
          try {
            fsManager.mkdirSync(cacheDir);
            return true;
          } catch (_e2) {
            return false;
          }
        }
      }
      return true;
    }

    function readTextSyncSafe(filePath) {
      if (!fsManager) return "";
      if (typeof fsManager.readFileSync === "function") {
        try {
          var res = fsManager.readFileSync(filePath, "utf8");
          if (typeof res === "string") return res;
          if (res && typeof res.data === "string") return res.data;
          var u8 = toUint8(res && res.data !== undefined ? res.data : res);
          var out = "";
          for (var i = 0; i < u8.byteLength; i += 1) out += String.fromCharCode(u8[i]);
          return out;
        } catch (_e) {
          return "";
        }
      }
      return "";
    }

    function writeTextSyncSafe(filePath, text) {
      if (!fsManager) return false;
      if (typeof fsManager.writeFileSync === "function") {
        try {
          fsManager.writeFileSync(filePath, String(text), "utf8");
          return true;
        } catch (_e) {
          return false;
        }
      }
      return false;
    }

    function unlinkSafe(filePath) {
      if (!fsManager || !filePath) return false;
      if (typeof fsManager.unlinkSync === "function") {
        try {
          fsManager.unlinkSync(filePath);
          return true;
        } catch (_e) {
          return false;
        }
      }
      if (typeof fsManager.unlink === "function") {
        try {
          fsManager.unlink({ filePath: filePath });
          return true;
        } catch (_e2) {
          return false;
        }
      }
      return false;
    }

    function loadIndex() {
      var raw = readTextSyncSafe(indexFilePath);
      if (!raw) return { version: 1, entries: [] };
      try {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.entries)) {
          return parsed;
        }
      } catch (_e) {
        // 索引损坏时自动重建
      }
      return { version: 1, entries: [] };
    }

    function saveIndex(indexObj) {
      ensureCacheDirSync();
      writeTextSyncSafe(indexFilePath, JSON.stringify(indexObj));
    }

    function readBinaryFileAsync(filePath) {
      if (!fsManager) return Promise.resolve(null);
      if (typeof fsManager.readFile === "function") {
        return new Promise(function (resolve) {
          fsManager.readFile({
            filePath: filePath,
            success: function (res) {
              var payload = res && res.data !== undefined ? res.data : res;
              resolve(payload ? toExactArrayBuffer(payload) : null);
            },
            fail: function () {
              resolve(null);
            },
          });
        });
      }
      if (typeof fsManager.readFileSync === "function") {
        try {
          var syncRes = fsManager.readFileSync(filePath);
          var payload = syncRes && syncRes.data !== undefined ? syncRes.data : syncRes;
          return Promise.resolve(payload ? toExactArrayBuffer(payload) : null);
        } catch (_e) {
          return Promise.resolve(null);
        }
      }
      return Promise.resolve(null);
    }

    function writeBinaryFileAsync(filePath, arrayBuffer) {
      if (!fsManager) return Promise.reject(new Error("文件系统不可用"));
      if (typeof fsManager.writeFile === "function") {
        return new Promise(function (resolve, reject) {
          fsManager.writeFile({
            filePath: filePath,
            data: arrayBuffer,
            encoding: "binary",
            success: function () {
              resolve(true);
            },
            fail: function (err) {
              reject(err || new Error("writeFile failed"));
            },
          });
        });
      }
      if (typeof fsManager.writeFileSync === "function") {
        try {
          fsManager.writeFileSync(filePath, arrayBuffer);
          return Promise.resolve(true);
        } catch (err) {
          return Promise.reject(err);
        }
      }
      return Promise.reject(new Error("writeFile 接口不可用"));
    }

    function evictStaleAndEnforceQuota(indexObj, assetKey, currentSha256, incomingBytes) {
      var entries = Array.isArray(indexObj.entries) ? indexObj.entries.slice() : [];
      var kept = [];
      var evictedFiles = [];

      // 1. 淘汰同一逻辑资源（如 godot/index.pck）的所有旧版本缓存文件
      for (var i = 0; i < entries.length; i += 1) {
        var entry = entries[i];
        if (!entry || !entry.fileName) continue;
        if (entry.assetKey === assetKey && entry.sha256 !== currentSha256) {
          unlinkSafe(joinPosix(cacheDir, entry.fileName));
          evictedFiles.push(entry.fileName);
        } else {
          kept.push(entry);
        }
      }

      // 2. 按最后访问时间 (LRU) 淘汰超出 maxCacheBytes 配额的旧缓存包
      kept.sort(function (a, b) {
        return Number(a.lastAccessAt || 0) - Number(b.lastAccessAt || 0);
      });
      var totalBytes = 0;
      for (var k = 0; k < kept.length; k += 1) {
        totalBytes += Number(kept[k].byteLength || 0);
      }
      while (kept.length > 0 && totalBytes + incomingBytes > maxCacheBytes) {
        var victim = kept.shift();
        if (victim.assetKey === assetKey && victim.sha256 === currentSha256) {
          kept.push(victim);
          break;
        }
        unlinkSafe(joinPosix(cacheDir, victim.fileName));
        totalBytes -= Number(victim.byteLength || 0);
        evictedFiles.push(victim.fileName);
      }

      indexObj.entries = kept;
      if (evictedFiles.length > 0) {
        emitLog("info", "pck-disk-cache-evicted", {
          assetKey: assetKey,
          evictedFiles: evictedFiles,
          remainingBytes: totalBytes,
        });
      }
      return evictedFiles;
    }

    function clearAllCachedFiles() {
      var indexObj = loadIndex();
      var removed = [];
      for (var i = 0; i < indexObj.entries.length; i += 1) {
        var entry = indexObj.entries[i];
        if (entry && entry.fileName) {
          unlinkSafe(joinPosix(cacheDir, entry.fileName));
          removed.push(entry.fileName);
        }
      }
      if (fsManager && typeof fsManager.readdirSync === "function" && cacheDir) {
        try {
          var names = fsManager.readdirSync(cacheDir) || [];
          for (var n = 0; n < names.length; n += 1) {
            if (names[n] !== INDEX_FILE_NAME) {
              unlinkSafe(joinPosix(cacheDir, names[n]));
            }
          }
        } catch (_e) {
          // 忽略列目录失败
        }
      }
      saveIndex({ version: 1, entries: [] });
      return removed;
    }

    function downloadRemoteBytesWithProgress(url, expectedBytes, onProgress) {
      if (!hostApi) {
        return Promise.reject(new Error("小游戏宿主网络接口不可用：" + url));
      }
      if (typeof hostApi.downloadFile === "function") {
        return new Promise(function (resolve, reject) {
          var task = hostApi.downloadFile({
            url: url,
            success: function (res) {
              var status = Number((res && res.statusCode) || 200);
              var tmpPath = res && (res.tempFilePath || res.apFilePath || res.filePath);
              if (status < 200 || status >= 300 || !tmpPath) {
                reject(new Error("远程 PCK 下载失败（HTTP " + status + "）：" + url));
                return;
              }
              readBinaryFileAsync(tmpPath).then(function (buf) {
                unlinkSafe(tmpPath);
                if (!buf || buf.byteLength === 0) {
                  reject(new Error("远程 PCK 下载临时文件读取为空：" + tmpPath));
                  return;
                }
                if (typeof onProgress === "function") {
                  onProgress({
                    loadedBytes: buf.byteLength,
                    totalBytes: expectedBytes || buf.byteLength,
                    ratio: 1,
                  });
                }
                resolve(buf);
              });
            },
            fail: function (err) {
              var detail = (err && (err.errMsg || err.errorMessage || err.message)) || String(err || "未知网络错误");
              reject(new Error("远程 PCK 下载请求失败：" + detail));
            },
          });
          if (task && typeof task.onProgressUpdate === "function" && typeof onProgress === "function") {
            task.onProgressUpdate(function (prog) {
              var written = Number((prog && (prog.totalBytesWritten || prog.written)) || 0);
              var total = Number((prog && (prog.totalBytesExpectedToWrite || prog.total)) || expectedBytes || 0);
              var ratio = total > 0 ? Math.min(1, Math.max(0, written / total)) : (Number(prog && prog.progress) || 0) / 100;
              onProgress({
                loadedBytes: written,
                totalBytes: total,
                ratio: ratio,
              });
            });
          }
        });
      }

      var reqFn =
        typeof hostApi.request === "function"
          ? hostApi.request.bind(hostApi)
          : typeof hostApi.httpRequest === "function"
            ? hostApi.httpRequest.bind(hostApi)
            : null;
      if (!reqFn) {
        return Promise.reject(new Error("宿主未提供 downloadFile 或 request 接口：" + url));
      }
      return new Promise(function (resolve, reject) {
        reqFn({
          url: url,
          method: "GET",
          responseType: "arraybuffer",
          dataType: "arraybuffer",
          success: function (res) {
            var status = Number((res && (res.statusCode || res.status)) || 200);
            if (status < 200 || status >= 300 || !res || !res.data) {
              reject(new Error("远程 PCK 请求失败（HTTP " + status + "）：" + url));
              return;
            }
            var ab = toExactArrayBuffer(res.data);
            if (typeof onProgress === "function") {
              onProgress({ loadedBytes: ab.byteLength, totalBytes: expectedBytes || ab.byteLength, ratio: 1 });
            }
            resolve(ab);
          },
          fail: function (err) {
            reject(new Error("远程 PCK 请求失败：" + String((err && (err.errMsg || err.message)) || err)));
          },
        });
      });
    }

    function decodePackPayloadAsync(storedBuffer, descriptor, onProgress) {
      var encoding = String((descriptor && descriptor.encoding) || "identity").toLowerCase();
      var rawSize = Number((descriptor && descriptor.rawSize) || 0);
      if (encoding === "deflate-raw") {
        if (typeof inflateRawBytesAsync !== "function") {
          return Promise.reject(new Error("缺少 deflate-raw 解压器 inflateRawBytesAsync。"));
        }
        if (typeof onProgress === "function") {
          onProgress({ phase: "pck-inflate", ratio: 0.1 });
        }
        return inflateRawBytesAsync(storedBuffer, rawSize).then(function (inflated) {
          var exact = toExactArrayBuffer(inflated);
          if (rawSize > 0 && exact.byteLength !== rawSize) {
            throw new Error("远程 PCK 解压后字节数不匹配：期望 " + rawSize + "，实际 " + exact.byteLength);
          }
          if (typeof onProgress === "function") {
            onProgress({ phase: "pck-inflate", ratio: 1 });
          }
          return exact;
        });
      }
      if (rawSize > 0 && storedBuffer.byteLength !== rawSize) {
        return Promise.reject(
          new Error("远程 PCK 字节长度校验失败：期望 " + rawSize + "，实际 " + storedBuffer.byteLength),
        );
      }
      return Promise.resolve(storedBuffer);
    }

    function loadOrDownloadRemotePack(assetKey, descriptor, optionsOrProgress) {
      var onProgress =
        typeof optionsOrProgress === "function"
          ? optionsOrProgress
          : optionsOrProgress && typeof optionsOrProgress.onProgress === "function"
            ? optionsOrProgress.onProgress
            : null;
      if (!descriptor || !descriptor.url) {
        return Promise.reject(new Error("远程 PCK 描述符缺少有效的 CDN url。"));
      }
      var sha256 = String(descriptor.compressedSha256 || descriptor.sha256 || "").toLowerCase();
      var shortHash = sha256 ? sha256.slice(0, 16) : "unhashed";
      var ext = String(descriptor.encoding || "") === "deflate-raw" ? ".deflate.bin" : ".pck";
      var safeAsset = String(assetKey || "index_pck")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(-40);
      var cacheFileName = safeAsset + "_" + shortHash + ext;
      var cacheFilePath = cacheDir ? joinPosix(cacheDir, cacheFileName) : "";
      var expectedStoredBytes = Number(descriptor.compressedSize || descriptor.rawSize || 0);

      // 1. 尝试本地持久化磁盘缓存命中（二次启动零流量秒开！）
      var tryDiskHit = canUseDiskCache()
        ? (function () {
            ensureCacheDirSync();
            var indexObj = loadIndex();
            var hitRecord = null;
            for (var i = 0; i < indexObj.entries.length; i += 1) {
              var cand = indexObj.entries[i];
              if (cand && cand.assetKey === assetKey && cand.sha256 === sha256 && cand.fileName === cacheFileName) {
                hitRecord = cand;
                break;
              }
            }
            return readBinaryFileAsync(cacheFilePath).then(function (diskBuf) {
              if (!diskBuf || diskBuf.byteLength === 0) {
                return null;
              }
              if (expectedStoredBytes > 0 && diskBuf.byteLength !== expectedStoredBytes) {
                emitLog("warn", "pck-disk-cache-size-mismatch", {
                  fileName: cacheFileName,
                  expected: expectedStoredBytes,
                  actual: diskBuf.byteLength,
                });
                unlinkSafe(cacheFilePath);
                return null;
              }
              if (hitRecord && hitRecord.fastDigest) {
                var actualFast = computeFastContentDigestHex(diskBuf);
                if (actualFast !== hitRecord.fastDigest) {
                  emitLog("warn", "pck-disk-cache-corrupted-evicted", {
                    fileName: cacheFileName,
                    expectedDigest: hitRecord.fastDigest,
                    actualDigest: actualFast,
                  });
                  unlinkSafe(cacheFilePath);
                  return null;
                }
              }
              // 更新 LRU 访问时间戳
              var refreshed = loadIndex();
              var updated = false;
              for (var j = 0; j < refreshed.entries.length; j += 1) {
                if (refreshed.entries[j].fileName === cacheFileName) {
                  refreshed.entries[j].lastAccessAt = Date.now();
                  updated = true;
                }
              }
              if (!updated) {
                refreshed.entries.push({
                  assetKey: assetKey,
                  fileName: cacheFileName,
                  sha256: sha256,
                  byteLength: diskBuf.byteLength,
                  fastDigest: computeFastContentDigestHex(diskBuf),
                  lastAccessAt: Date.now(),
                  url: descriptor.url,
                });
              }
              saveIndex(refreshed);
              if (typeof onProgress === "function") {
                onProgress({
                  phase: "pck-cache-hit",
                  loadedBytes: diskBuf.byteLength,
                  totalBytes: diskBuf.byteLength,
                  ratio: 1,
                });
              }
              emitLog("info", "pck-disk-cache-hit", {
                assetKey: assetKey,
                fileName: cacheFileName,
                byteLength: diskBuf.byteLength,
              });
              return decodePackPayloadAsync(diskBuf, descriptor, onProgress).then(function (decoded) {
                return {
                  source: "disk-cache-hit",
                  cacheFilePath: cacheFilePath,
                  arrayBuffer: decoded,
                };
              });
            });
          })()
        : Promise.resolve(null);

      return tryDiskHit.then(function (cachedOutcome) {
        if (cachedOutcome) {
          return cachedOutcome;
        }

        // 2. 缓存未命中：先清理同资源旧版本与超配额旧包，再从 CDN 流式下载
        if (canUseDiskCache()) {
          ensureCacheDirSync();
          var preIndex = loadIndex();
          evictStaleAndEnforceQuota(preIndex, assetKey, sha256, expectedStoredBytes);
          saveIndex(preIndex);
        }

        return downloadRemoteBytesWithProgress(descriptor.url, expectedStoredBytes, function (dlProg) {
          if (typeof onProgress === "function") {
            onProgress({
              phase: "pck-download",
              loadedBytes: dlProg.loadedBytes,
              totalBytes: dlProg.totalBytes,
              ratio: dlProg.ratio,
            });
          }
        }).then(function (downloadedBuf) {
          if (expectedStoredBytes > 0 && downloadedBuf.byteLength !== expectedStoredBytes) {
            throw new Error(
              "下载的远程 PCK 压缩包大小校验失败：期望 " +
                expectedStoredBytes +
                " 字节，实际 " +
                downloadedBuf.byteLength +
                " 字节。",
            );
          }

          var persistPromise = canUseDiskCache()
            ? writeBinaryFileAsync(cacheFilePath, downloadedBuf)
                .then(function () {
                  return "persisted";
                })
                .catch(function (writeErr) {
                  if (isQuotaExceededError(writeErr)) {
                    // 用户存储空间满 (ENOSPC) 时清空旧缓存重试一次；若仍满则优雅降级走内存直接启动！
                    clearAllCachedFiles();
                    return writeBinaryFileAsync(cacheFilePath, downloadedBuf)
                      .then(function () {
                        return "persisted-after-quota-purge";
                      })
                      .catch(function () {
                        emitLog("warn", "pck-disk-cache-quota-fallback-memory", {
                          assetKey: assetKey,
                          byteLength: downloadedBuf.byteLength,
                        });
                        return "memory-fallback-quota-full";
                      });
                  }
                  return "memory-fallback-write-error";
                })
            : Promise.resolve("memory-only");

          return persistPromise.then(function (persistState) {
            if (persistState === "persisted" || persistState === "persisted-after-quota-purge") {
              var idxObj = loadIndex();
              idxObj.entries = idxObj.entries.filter(function (e) {
                return e && e.fileName !== cacheFileName;
              });
              idxObj.entries.push({
                assetKey: assetKey,
                fileName: cacheFileName,
                sha256: sha256,
                byteLength: downloadedBuf.byteLength,
                fastDigest: computeFastContentDigestHex(downloadedBuf),
                lastAccessAt: Date.now(),
                url: descriptor.url,
              });
              saveIndex(idxObj);
              emitLog("info", "pck-disk-cache-stored", {
                assetKey: assetKey,
                fileName: cacheFileName,
                persistState: persistState,
                byteLength: downloadedBuf.byteLength,
              });
            }
            return decodePackPayloadAsync(downloadedBuf, descriptor, onProgress).then(function (decoded) {
              return {
                source: persistState.indexOf("persisted") === 0 ? "cdn-downloaded-and-cached" : "cdn-downloaded-memory-fallback",
                persistState: persistState,
                cacheFilePath: persistState.indexOf("persisted") === 0 ? cacheFilePath : "",
                arrayBuffer: decoded,
              };
            });
          });
        });
      });
    }

    function statSizeSyncSafe(filePath) {
      if (!fsManager || !filePath) return -1;
      if (typeof fsManager.statSync === "function") {
        try {
          var st = fsManager.statSync(filePath, false);
          if (st && typeof st.size === "number" && st.size >= 0) return st.size;
        } catch (_e1) {
          try {
            var st2 = fsManager.statSync(filePath);
            if (st2 && typeof st2.size === "number" && st2.size >= 0) return st2.size;
          } catch (_e2) {
            return -1;
          }
        }
      }
      return -1;
    }

    // 2A 零 MEMFS 分包磁盘缓存：直接将分包 .pck 落盘至 USER_DATA_PATH/godottsx_pck_cache 并返回本地磁盘路径，
    // 命中时不把整个文件读入 JS 堆或 Emscripten MEMFS，由 C++ PackSourceHostDisk 按 64KiB 窗口直读！
    function ensureBundleFileOnDiskAsync(bundleEntry, baseUrl, extraOpts) {
      var optsObj = extraOpts || {};
      var fetchBytesFn = typeof optsObj.fetchBytes === "function" ? optsObj.fetchBytes : null;
      var computeSha256Hex = typeof optsObj.computeSha256Hex === "function" ? optsObj.computeSha256Hex : null;
      if (!bundleEntry || !bundleEntry.name) {
        return Promise.reject(new Error("AssetBundle 条目缺少 name。"));
      }
      var sha256 = String(bundleEntry.sha256 || "").trim().toLowerCase();
      var expectedBytes = Number(bundleEntry.bytes || 0);
      var shortHash = sha256 ? sha256.slice(0, 16) : "unhashed";
      var safeName = String(bundleEntry.name || "bundle")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(0, 40);
      var assetKey = "bundle:" + bundleEntry.name;
      var cacheFileName = "bundle_" + safeName + "_" + shortHash + ".pck";
      var cacheFilePath = cacheDir ? joinPosix(cacheDir, cacheFileName) : "";
      var relPath = String(bundleEntry.relPath || bundleEntry.fileName || "").replace(/^\/+/, "");
      var url = /^https?:\/\//i.test(relPath)
        ? relPath
        : String(baseUrl || "").replace(/\/+$/, "") + "/" + relPath;

      // 1. 磁盘缓存命中检测（零全量读入内存！仅校验索引 + 磁盘实际字节大小）
      if (canUseDiskCache() && cacheFilePath) {
        ensureCacheDirSync();
        var idx = loadIndex();
        var hit = null;
        for (var i = 0; i < idx.entries.length; i += 1) {
          var cand = idx.entries[i];
          if (cand && cand.assetKey === assetKey && cand.sha256 === sha256 && cand.fileName === cacheFileName) {
            hit = cand;
            break;
          }
        }
        var diskSize = statSizeSyncSafe(cacheFilePath);
        if (hit && diskSize > 0 && (expectedBytes <= 0 || diskSize === expectedBytes)) {
          hit.lastAccessAt = Date.now();
          saveIndex(idx);
          emitLog("info", "bundle-disk-cache-hit", {
            bundle: bundleEntry.name,
            fileName: cacheFileName,
            bytes: diskSize,
          });
          return Promise.resolve({
            localPath: cacheFilePath,
            bytes: diskSize,
            fromCache: true,
          });
        }
      }

      // 2. 未命中：清理同分包旧版与超配额文件后下载
      if (canUseDiskCache()) {
        ensureCacheDirSync();
        var preIndex = loadIndex();
        evictStaleAndEnforceQuota(preIndex, assetKey, sha256, expectedBytes);
        saveIndex(preIndex);
      }

      var downloadPromise = fetchBytesFn
        ? Promise.resolve(fetchBytesFn(url)).then(function (u8) {
            return toExactArrayBuffer(u8);
          })
        : downloadRemoteBytesWithProgress(url, expectedBytes, optsObj.onProgress || null);

      return downloadPromise.then(function (ab) {
        var u8 = toUint8(ab);
        if (expectedBytes > 0 && u8.byteLength !== expectedBytes) {
          throw new Error(
            "AssetBundle 分包 " + bundleEntry.name + " 字节数不匹配：期望 " + expectedBytes + "，实际 " + u8.byteLength,
          );
        }
        if (sha256 && computeSha256Hex) {
          var actualSha = String(computeSha256Hex(u8) || "").toLowerCase();
          if (actualSha !== sha256) {
            throw new Error(
              "AssetBundle 分包 " + bundleEntry.name + " SHA-256 校验失败：期望 " + sha256 + "，实际 " + actualSha,
            );
          }
        }

        if (!canUseDiskCache() || !cacheFilePath) {
          return {
            localPath: "",
            bytes: u8.byteLength,
            fromCache: false,
            memoryBytes: u8,
          };
        }

        return writeBinaryFileAsync(cacheFilePath, ab)
          .catch(function (writeErr) {
            if (isQuotaExceededError(writeErr)) {
              clearAllCachedFiles();
              return writeBinaryFileAsync(cacheFilePath, ab);
            }
            throw writeErr;
          })
          .then(function () {
            var postIdx = loadIndex();
            postIdx.entries = postIdx.entries.filter(function (e) {
              return e && e.fileName !== cacheFileName;
            });
            postIdx.entries.push({
              assetKey: assetKey,
              fileName: cacheFileName,
              sha256: sha256,
              byteLength: u8.byteLength,
              fastDigest: computeFastContentDigestHex(u8),
              lastAccessAt: Date.now(),
              url: url,
            });
            saveIndex(postIdx);
            emitLog("info", "bundle-disk-cache-stored", {
              bundle: bundleEntry.name,
              fileName: cacheFileName,
              bytes: u8.byteLength,
            });
            return {
              localPath: cacheFilePath,
              bytes: u8.byteLength,
              fromCache: false,
            };
          });
      });
    }

    return {
      cacheDir: cacheDir,
      maxCacheBytes: maxCacheBytes,
      canUseDiskCache: canUseDiskCache,
      loadIndex: loadIndex,
      clearAllCachedFiles: clearAllCachedFiles,
      loadOrDownloadRemotePack: loadOrDownloadRemotePack,
      ensureBundleFileOnDiskAsync: ensureBundleFileOnDiskAsync,
    };
  }

  var exportsObject = {
    DEFAULT_MAX_CACHE_BYTES: DEFAULT_MAX_CACHE_BYTES,
    CACHE_DIR_NAME: CACHE_DIR_NAME,
    computeFastContentDigestHex: computeFastContentDigestHex,
    createMiniGamePckDiskCache: createMiniGamePckDiskCache,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGamePckDiskCache = exportsObject;
})(typeof globalThis !== "undefined" ? globalThis : this);
