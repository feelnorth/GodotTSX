(function (root) {
  "use strict";

  var DEFAULT_MAX_OPEN_FDS = 12;
  var MEMFS_BUNDLE_DIR = "/godottsx_bundles";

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

  function encodeUtf8Bytes(str) {
    var text = String(str || "");
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(text);
    }
    var out = [];
    for (var i = 0; i < text.length; i += 1) {
      var cp = text.charCodeAt(i);
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
        var next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
          i += 1;
        }
      }
      if (cp < 0x80) {
        out.push(cp);
      } else if (cp < 0x800) {
        out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      } else if (cp < 0x10000) {
        out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f),
        );
      }
    }
    return new Uint8Array(out);
  }

  function joinUrl(baseUrl, relPath) {
    var rel = String(relPath || "").replace(/^\/+/, "");
    if (/^https?:\/\//i.test(rel)) return rel;
    var base = String(baseUrl || "").replace(/\/+$/, "");
    return base ? base + "/" + rel : rel;
  }

  // 纯 JS SHA-256（无 Node crypto / 无 WebCrypto 环境下依然保证字节级完整性验证）
  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function computeSha256HexSync(data) {
    var bytes = toUint8(data);
    var bitLenHi = Math.floor((bytes.byteLength * 8) / 4294967296);
    var bitLenLo = (bytes.byteLength * 8) >>> 0;
    var paddedLen = ((bytes.byteLength + 9 + 63) >> 6) << 6;
    var buf = new Uint8Array(paddedLen);
    buf.set(bytes, 0);
    buf[bytes.byteLength] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, bitLenHi >>> 0, false);
    dv.setUint32(paddedLen - 4, bitLenLo >>> 0, false);

    var h0 = 0x6a09e667;
    var h1 = 0xbb67ae85;
    var h2 = 0x3c6ef372;
    var h3 = 0xa54ff53a;
    var h4 = 0x510e527f;
    var h5 = 0x9b05688c;
    var h6 = 0x1f83d9ab;
    var h7 = 0x5be0cd19;
    var w = new Int32Array(64);

    for (var offset = 0; offset < paddedLen; offset += 64) {
      for (var i = 0; i < 16; i += 1) {
        w[i] = dv.getInt32(offset + i * 4, false);
      }
      for (var j = 16; j < 64; j += 1) {
        var v15 = w[j - 15];
        var s0 = ((v15 >>> 7) | (v15 << 25)) ^ ((v15 >>> 18) | (v15 << 14)) ^ (v15 >>> 3);
        var v2 = w[j - 2];
        var s1 = ((v2 >>> 17) | (v2 << 15)) ^ ((v2 >>> 19) | (v2 << 13)) ^ (v2 >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = h0;
      var b = h1;
      var c = h2;
      var d = h3;
      var e = h4;
      var f = h5;
      var g = h6;
      var h = h7;
      for (var r = 0; r < 64; r += 1) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + SHA256_K[r] + w[r]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) | 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0;
      h1 = (h1 + b) | 0;
      h2 = (h2 + c) | 0;
      h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0;
      h5 = (h5 + f) | 0;
      h6 = (h6 + g) | 0;
      h7 = (h7 + h) | 0;
    }

    var words = [h0, h1, h2, h3, h4, h5, h6, h7];
    var hex = "";
    for (var idx = 0; idx < 8; idx += 1) {
      hex += ("00000000" + (words[idx] >>> 0).toString(16)).slice(-8);
    }
    return hex;
  }

  function safeGetEmscriptenFS(mainMod, targetRoot) {
    if (mainMod && mainMod.__godottsxEmscriptenFS) {
      return mainMod.__godottsxEmscriptenFS;
    }
    if (mainMod) {
      try {
        var desc = Object.getOwnPropertyDescriptor(mainMod, "FS");
        if (desc && !desc.get && desc.value) return desc.value;
      } catch (_e) {}
    }
    return (targetRoot && targetRoot.FS) || null;
  }

  function defaultResolveWasmContext(targetRoot) {
    var r = targetRoot || root;
    var g = (r && (r.GameGlobal || r.$global)) || null;
    var engine = (r && r.__engine) || (g && g.__engine) || null;
    var mainMod =
      (engine && engine.module) ||
      (r && (r.__godottsxGodotModule || r.__godottsxGodotWasmModule)) ||
      (g && (g.__godottsxGodotModule || g.__godottsxGodotWasmModule)) ||
      null;
    if (!mainMod) return null;
    var exportsObj =
      mainMod.__godottsxStaticWasmExports ||
      mainMod.wasmExports ||
      mainMod.asm ||
      mainMod;
    return {
      mainModule: mainMod,
      exports: exportsObj,
      FS: safeGetEmscriptenFS(mainMod, r),
      getHeapU8: function () {
        var h = mainMod.HEAPU8 || mainMod.HEAP8 || mainMod.HEAP32;
        if (h && h.buffer) return new Uint8Array(h.buffer);
        var mem = mainMod.wasmMemory || mainMod.memory || (exportsObj && exportsObj.memory);
        if (mem && mem.buffer) return new Uint8Array(mem.buffer);
        return null;
      },
      alloc: function (len) {
        if (exportsObj && typeof exportsObj.godottsx_typed_abi_alloc === "function") {
          return exportsObj.godottsx_typed_abi_alloc(len) >>> 0;
        }
        if (exportsObj && typeof exportsObj.malloc === "function") {
          return exportsObj.malloc(len) >>> 0;
        }
        if (typeof mainMod._malloc === "function") {
          return mainMod._malloc(len) >>> 0;
        }
        throw new Error("WASM 模块未暴露 alloc/_malloc 导出。");
      },
      free: function (ptr) {
        if (!ptr) return;
        if (exportsObj && typeof exportsObj.godottsx_typed_abi_free === "function") {
          exportsObj.godottsx_typed_abi_free(ptr);
          return;
        }
        if (exportsObj && typeof exportsObj.free === "function") {
          exportsObj.free(ptr);
          return;
        }
        if (typeof mainMod._free === "function") {
          mainMod._free(ptr);
        }
      },
    };
  }

  function callPackExport(exportsObj, name) {
    if (!exportsObj) return null;
    if (typeof exportsObj[name] === "function") return exportsObj[name];
    if (typeof exportsObj["_" + name] === "function") return exportsObj["_" + name];
    return null;
  }

  function createMiniGameBundleDiskBridge(options) {
    var opts = options || {};
    var hostApi = opts.hostApi || null;
    var fsManager =
      opts.fsManager ||
      (hostApi && typeof hostApi.getFileSystemManager === "function" ? hostApi.getFileSystemManager() : null);
    var pckDiskCache = opts.pckDiskCache || null;
    var maxOpenFds = Math.max(1, Number(opts.maxOpenFds) || DEFAULT_MAX_OPEN_FDS);
    var emitLog = typeof opts.emitLog === "function" ? opts.emitLog : function () {};
    var resolveWasmContext =
      typeof opts.resolveWasmContext === "function"
        ? opts.resolveWasmContext
        : function () {
            return defaultResolveWasmContext(opts.root || root);
          };

    // -------------------------------------------------------------------------
    // 1. 2A 零 MEMFS 宿主磁盘 LRU 文件句柄池（__godottsxHostDiskPackIo）
    // -------------------------------------------------------------------------
    var nextLogicalHandle = 1;
    var lruSeq = 1;
    var logicalHandles = Object.create(null); // handle -> { id, path, size, fd, lastUsedSeq, closed }
    var openFdCount = 0;
    var peakOpenFdCount = 0;
    var fdEvictions = 0;
    var readSyncCalls = 0;
    var readSyncBytes = 0;
    var activeLogicalHandles = 0;

    function supportsFdRangeRead() {
      return Boolean(
        fsManager &&
          typeof fsManager.openSync === "function" &&
          typeof fsManager.readSync === "function" &&
          typeof fsManager.closeSync === "function",
      );
    }

    function supportsPositionalReadFileSync() {
      return Boolean(fsManager && typeof fsManager.readFileSync === "function");
    }

    function statFileSizeSync(filePath) {
      if (!fsManager) return -1;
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
      if (supportsFdRangeRead() && typeof fsManager.fstatSync === "function") {
        var tmpFd = openRawFd(filePath);
        if (tmpFd === null) return -1;
        try {
          var fst = fsManager.fstatSync({ fd: tmpFd });
          if (fst && typeof fst.size === "number" && fst.size >= 0) return fst.size;
        } catch (_e3) {
          try {
            var fst2 = fsManager.fstatSync(tmpFd);
            if (fst2 && typeof fst2.size === "number" && fst2.size >= 0) return fst2.size;
          } catch (_e4) {}
        } finally {
          closeRawFd(tmpFd);
        }
      }
      return -1;
    }

    function openRawFd(filePath) {
      if (!fsManager || typeof fsManager.openSync !== "function") return null;
      try {
        // 微信/抖音/快手/QQ 标准小游戏 FileSystemManager.openSync({ filePath, flag: "r" })
        var fd = fsManager.openSync({ filePath: filePath, flag: "r" });
        if (fd !== undefined && fd !== null && fd !== "") return fd;
      } catch (_e1) {
        // 兼容 Node fs / 测试 mock 的 openSync(path, "r") 签名
        try {
          var fd2 = fsManager.openSync(filePath, "r");
          if (fd2 !== undefined && fd2 !== null && fd2 !== "") return fd2;
        } catch (_e2) {
          return null;
        }
      }
      return null;
    }

    function closeRawFd(fd) {
      if (fd === null || fd === undefined || !fsManager || typeof fsManager.closeSync !== "function") return;
      try {
        fsManager.closeSync({ fd: fd });
      } catch (_e1) {
        try {
          fsManager.closeSync(fd);
        } catch (_e2) {}
      }
    }

    function evictOneLruFd(excludeHandleId) {
      var victim = null;
      var keys = Object.keys(logicalHandles);
      for (var i = 0; i < keys.length; i += 1) {
        var entry = logicalHandles[keys[i]];
        if (!entry || entry.closed || entry.fd === null || entry.id === excludeHandleId) continue;
        if (!victim || entry.lastUsedSeq < victim.lastUsedSeq) {
          victim = entry;
        }
      }
      if (!victim) return false;
      closeRawFd(victim.fd);
      victim.fd = null;
      openFdCount = Math.max(0, openFdCount - 1);
      fdEvictions += 1;
      return true;
    }

    function ensureFdOpen(entry) {
      if (entry.fd !== null) {
        entry.lastUsedSeq = lruSeq++;
        return entry.fd;
      }
      while (openFdCount >= maxOpenFds) {
        if (!evictOneLruFd(entry.id)) break;
      }
      var fd = openRawFd(entry.path);
      if (fd === null) return null;
      entry.fd = fd;
      entry.lastUsedSeq = lruSeq++;
      openFdCount += 1;
      if (openFdCount > peakOpenFdCount) {
        peakOpenFdCount = openFdCount;
      }
      return fd;
    }

    var scratchArrayBuffer = null;
    function getScratchBuffer(minBytes) {
      if (!scratchArrayBuffer || scratchArrayBuffer.byteLength < minBytes) {
        var allocSize = Math.max(65536, minBytes);
        scratchArrayBuffer = new ArrayBuffer(allocSize);
      }
      return scratchArrayBuffer;
    }

    function readWithFdSync(fd, position, dstView) {
      var len = dstView.byteLength;
      if (len === 0) return 0;
      // 使用独立零拷贝复用 ArrayBuffer 防止微信/抖音原生层拒绝共享 WebAssembly.Memory
      var staging = getScratchBuffer(len);
      try {
        var res = fsManager.readSync({
          fd: fd,
          arrayBuffer: staging,
          offset: 0,
          length: len,
          position: position,
        });
        var bytesRead = typeof res === "number" ? res : Number(res && res.bytesRead);
        if (Number.isFinite(bytesRead) && bytesRead >= 0) {
          if (bytesRead > 0) {
            dstView.set(new Uint8Array(staging, 0, bytesRead), 0);
          }
          return bytesRead;
        }
      } catch (_e1) {
        // 兼容 Node fs / mock readSync(fd, buffer, offset, length, position)
        try {
          var tmpView = new Uint8Array(staging, 0, len);
          var n = fsManager.readSync(fd, tmpView, 0, len, position);
          if (typeof n === "number" && n >= 0) {
            if (n > 0) {
              dstView.set(tmpView.subarray(0, n), 0);
            }
            return n;
          }
        } catch (_e2) {
          return -1;
        }
      }
      return -1;
    }

    var hostDiskPackIo = {
      open: function (filePath) {
        var pathStr = String(filePath || "");
        if (!pathStr || !fsManager) return -1;
        var sz = statFileSizeSync(pathStr);
        if (sz < 0) return -2;
        var id = nextLogicalHandle++;
        var entry = {
          id: id,
          path: pathStr,
          size: sz,
          fd: null,
          lastUsedSeq: lruSeq++,
          closed: false,
        };
        logicalHandles[id] = entry;
        activeLogicalHandles += 1;
        if (supportsFdRangeRead()) {
          var fd = ensureFdOpen(entry);
          if (fd === null) {
            delete logicalHandles[id];
            activeLogicalHandles = Math.max(0, activeLogicalHandles - 1);
            return -3;
          }
        }
        return id;
      },

      size: function (handleId) {
        var entry = logicalHandles[handleId];
        if (!entry || entry.closed) return -1;
        return entry.size;
      },

      read: function (handleId, offsetNumber, dstUint8View) {
        var entry = logicalHandles[handleId];
        if (!entry || entry.closed || !dstUint8View) return -1;
        var pos = Math.max(0, Number(offsetNumber) || 0);
        if (pos >= entry.size) return 0;
        var want = Math.min(dstUint8View.byteLength, entry.size - pos);
        if (want <= 0) return 0;
        var targetSlice = want === dstUint8View.byteLength ? dstUint8View : dstUint8View.subarray(0, want);

        if (supportsFdRangeRead()) {
          var fd = ensureFdOpen(entry);
          if (fd === null) return -2;
          var n = readWithFdSync(fd, pos, targetSlice);
          if (n >= 0) {
            readSyncCalls += 1;
            readSyncBytes += n;
            return n;
          }
          return -3;
        }

        if (supportsPositionalReadFileSync()) {
          try {
            // 微信/快手/QQ 支持 readFileSync(filePath, encoding, position, length) 分片读取
            var chunk = fsManager.readFileSync(entry.path, undefined, pos, want);
            var u8 = toUint8(chunk && chunk.data !== undefined ? chunk.data : chunk);
            var copyLen = Math.min(want, u8.byteLength);
            if (copyLen > 0) {
              targetSlice.set(u8.subarray(0, copyLen), 0);
            }
            readSyncCalls += 1;
            readSyncBytes += copyLen;
            return copyLen;
          } catch (_e) {
            return -4;
          }
        }
        return -5;
      },

      close: function (handleId) {
        var entry = logicalHandles[handleId];
        if (!entry || entry.closed) return;
        entry.closed = true;
        if (entry.fd !== null) {
          closeRawFd(entry.fd);
          entry.fd = null;
          openFdCount = Math.max(0, openFdCount - 1);
        }
        delete logicalHandles[handleId];
        activeLogicalHandles = Math.max(0, activeLogicalHandles - 1);
      },
    };

    // -------------------------------------------------------------------------
    // 2. 高层 AssetBundle 宿主桥（__godottsxBundleHostBridge）
    // -------------------------------------------------------------------------
    var mountedPacks = Object.create(null); // packId -> { localPath, memfsPath, memfsBytes, diskBytes, hostDisk }
    var currentMemfsBytes = 0;

    function detectHostDiskAvailable() {
      if (!supportsFdRangeRead() && !supportsPositionalReadFileSync()) {
        return false;
      }
      var ctx = resolveWasmContext();
      if (!ctx || !ctx.exports) {
        // WASM 尚未实例化前先按宿主 FS 能力预判
        return supportsFdRangeRead();
      }
      var capFn = callPackExport(ctx.exports, "godottsx_pack_capabilities");
      var mountHostFn = callPackExport(ctx.exports, "godottsx_pack_mount_host_disk");
      if (!mountHostFn) return false;
      if (capFn) {
        var caps = Number(capFn()) >>> 0;
        return (caps & 0x2) !== 0;
      }
      return true;
    }

    function writeMemfsFile(FS, fileName, bytes) {
      if (!FS) {
        throw new Error("Emscripten FS 不可用，无法使用 MEMFS 回退挂载。");
      }
      try {
        FS.mkdir(MEMFS_BUNDLE_DIR);
      } catch (_e) {
        // 目录已存在
      }
      var memPath = MEMFS_BUNDLE_DIR + "/" + String(fileName || "bundle.pck").replace(/[^a-zA-Z0-9._-]/g, "_");
      FS.writeFile(memPath, toUint8(bytes));
      return memPath;
    }

    function ensureBundleFileOnDisk(bundle, baseUrl, fetchBytes) {
      if (pckDiskCache && typeof pckDiskCache.ensureBundleFileOnDiskAsync === "function") {
        return pckDiskCache.ensureBundleFileOnDiskAsync(bundle, baseUrl, {
          fetchBytes: fetchBytes,
          computeSha256Hex: computeSha256HexSync,
        });
      }
      // 无 pckDiskCache 时尝试本地路径直读或直接内存下载
      var expectedSha = String((bundle && bundle.sha256) || "").toLowerCase();
      var url = joinUrl(baseUrl, bundle && bundle.relPath);
      if (typeof fetchBytes !== "function") {
        return Promise.reject(new Error("小游戏 AssetBundle 缺少磁盘缓存与 fetchBytes 下载器：" + url));
      }
      return Promise.resolve(fetchBytes(url)).then(function (raw) {
        var u8 = toUint8(raw);
        if (expectedSha) {
          var actual = computeSha256HexSync(u8);
          if (actual !== expectedSha) {
            throw new Error(
              "AssetBundle SHA-256 校验失败 (" + bundle.name + "): 期望 " + expectedSha + "，实际 " + actual,
            );
          }
        }
        return {
          localPath: "",
          bytes: u8.byteLength,
          fromCache: false,
          memoryBytes: u8,
        };
      });
    }

    var bundleHostBridge = {
      get mode() {
        return detectHostDiskAvailable() ? "minigame-host-disk" : "minigame-memfs-layered";
      },
      get supportsHostDiskZeroMemfs() {
        return detectHostDiskAvailable();
      },
      supportsUnmount: true,

      prefetchToDisk: function (bundle, baseUrl, fetchBytes) {
        return ensureBundleFileOnDisk(bundle, baseUrl, fetchBytes).then(function (res) {
          return {
            localPath: res.localPath || "",
            bytes: Number(res.bytes || (bundle && bundle.bytes) || 0),
            fromCache: Boolean(res.fromCache),
          };
        });
      },

      ensureCachedAndMount: function (bundle, baseUrl, fetchBytes) {
        return ensureBundleFileOnDisk(bundle, baseUrl, fetchBytes).then(function (diskRes) {
          var ctx = resolveWasmContext();
          if (!ctx || !ctx.exports) {
            throw new Error("Godot 静态 WASM 模块尚未就绪，无法挂载分包：" + (bundle && bundle.name));
          }
          var priority = Number((bundle && bundle.priority) || 0) | 0;
          var mountHostFn = callPackExport(ctx.exports, "godottsx_pack_mount_host_disk");
          var mountLayeredFn = callPackExport(ctx.exports, "godottsx_pack_mount_layered");

          // 2A 优先路径：直接通过宿主磁盘偏移直读挂载（0 字节进入 MEMFS）
          if (diskRes.localPath && mountHostFn && (supportsFdRangeRead() || supportsPositionalReadFileSync())) {
            var pathBytes = encodeUtf8Bytes(diskRes.localPath);
            var ptr = ctx.alloc(pathBytes.byteLength);
            try {
              var heap = ctx.getHeapU8();
              heap.set(pathBytes, ptr);
              var packId = Number(mountHostFn(ptr, pathBytes.byteLength, priority, 1)) >>> 0;
              if (packId === 0) {
                throw new Error("godottsx_pack_mount_host_disk 挂载失败：" + diskRes.localPath);
              }
              mountedPacks[packId] = {
                localPath: diskRes.localPath,
                memfsPath: "",
                memfsBytes: 0,
                diskBytes: Number(diskRes.bytes || bundle.bytes || 0),
                hostDisk: true,
              };
              emitLog("info", "asset-bundle-mounted-host-disk", {
                bundle: bundle.name,
                packId: packId,
                diskBytes: diskRes.bytes,
                memfsBytes: 0,
                fromCache: diskRes.fromCache,
              });
              return {
                packId: packId,
                localPath: diskRes.localPath,
                memfsBytes: 0,
                diskBytes: Number(diskRes.bytes || bundle.bytes || 0),
                fromCache: Boolean(diskRes.fromCache),
              };
            } finally {
              ctx.free(ptr);
            }
          }

          // 回退路径（2B）：写入 Emscripten MEMFS 并通过分层挂载（卸载时 FS.unlink 彻底释放）
          if (!mountLayeredFn) {
            throw new Error("WASM 模块缺少 godottsx_pack_mount_layered 导出。");
          }
          var payloadBytes = diskRes.memoryBytes || null;
          if (!payloadBytes && diskRes.localPath && fsManager && typeof fsManager.readFileSync === "function") {
            var loaded = fsManager.readFileSync(diskRes.localPath);
            payloadBytes = toUint8(loaded && loaded.data !== undefined ? loaded.data : loaded);
          }
          if (!payloadBytes || payloadBytes.byteLength === 0) {
            throw new Error("无法读取分包字节执行 MEMFS 回退挂载：" + (bundle && bundle.name));
          }
          var memfsPath = writeMemfsFile(ctx.FS, (bundle && bundle.fileName) || "bundle.pck", payloadBytes);
          var mPathBytes = encodeUtf8Bytes(memfsPath);
          var mPtr = ctx.alloc(mPathBytes.byteLength);
          try {
            var mHeap = ctx.getHeapU8();
            mHeap.set(mPathBytes, mPtr);
            var mPackId = Number(mountLayeredFn(mPtr, mPathBytes.byteLength, priority, 1)) >>> 0;
            if (mPackId === 0) {
              try {
                ctx.FS.unlink(memfsPath);
              } catch (_e) {}
              throw new Error("godottsx_pack_mount_layered 挂载失败：" + memfsPath);
            }
            var mBytes = payloadBytes.byteLength;
            currentMemfsBytes += mBytes;
            mountedPacks[mPackId] = {
              localPath: diskRes.localPath || memfsPath,
              memfsPath: memfsPath,
              memfsBytes: mBytes,
              diskBytes: Number(diskRes.bytes || mBytes),
              hostDisk: false,
            };
            return {
              packId: mPackId,
              localPath: memfsPath,
              memfsBytes: mBytes,
              diskBytes: Number(diskRes.bytes || mBytes),
              fromCache: Boolean(diskRes.fromCache),
            };
          } finally {
            ctx.free(mPtr);
          }
        });
      },

      unmountPack: function (packId) {
        var ctx = resolveWasmContext();
        var unmountFn = ctx && ctx.exports ? callPackExport(ctx.exports, "godottsx_pack_unmount") : null;
        if (!unmountFn) {
          return Promise.resolve({ ok: false, busy: false, reclaimedMemfsBytes: 0 });
        }
        var rc = Number(unmountFn(Number(packId) >>> 0, 0)) | 0;
        if (rc === 1) {
          return Promise.resolve({ ok: false, busy: true, reclaimedMemfsBytes: 0 });
        }
        if (rc !== 0) {
          return Promise.resolve({ ok: false, busy: false, reclaimedMemfsBytes: 0 });
        }
        var rec = mountedPacks[packId];
        var reclaimed = 0;
        if (rec) {
          if (!rec.hostDisk && rec.memfsPath && ctx.FS) {
            try {
              ctx.FS.unlink(rec.memfsPath);
            } catch (_e) {}
            reclaimed = rec.memfsBytes;
            currentMemfsBytes = Math.max(0, currentMemfsBytes - reclaimed);
          }
          delete mountedPacks[packId];
        }
        return Promise.resolve({ ok: true, busy: false, reclaimedMemfsBytes: reclaimed });
      },

      getActiveOpenFiles: function (packId) {
        var ctx = resolveWasmContext();
        var fn = ctx && ctx.exports ? callPackExport(ctx.exports, "godottsx_pack_active_open_files") : null;
        if (!fn) return 0;
        return Number(fn(Number(packId) >>> 0)) >>> 0;
      },

      getStats: function () {
        return {
          mode: bundleHostBridge.mode,
          supportsHostDiskZeroMemfs: bundleHostBridge.supportsHostDiskZeroMemfs,
          openFdCount: openFdCount,
          peakOpenFdCount: peakOpenFdCount,
          maxOpenFds: maxOpenFds,
          fdEvictions: fdEvictions,
          readSyncCalls: readSyncCalls,
          readSyncBytes: readSyncBytes,
          activeLogicalHandles: activeLogicalHandles,
          memfsBytes: currentMemfsBytes,
          mountedPackCount: Object.keys(mountedPacks).length,
        };
      },
    };

    function installOnGlobal(targetRoot) {
      var t = targetRoot || root;
      if (!t || typeof t !== "object") return;
      t.__godottsxHostDiskPackIo = hostDiskPackIo;
      t.__godottsxBundleHostBridge = bundleHostBridge;
      var g = t.GameGlobal || t.$global;
      if (g && typeof g === "object" && g !== t) {
        g.__godottsxHostDiskPackIo = hostDiskPackIo;
        g.__godottsxBundleHostBridge = bundleHostBridge;
      }
    }

    return {
      hostDiskPackIo: hostDiskPackIo,
      bundleHostBridge: bundleHostBridge,
      installOnGlobal: installOnGlobal,
      getStats: bundleHostBridge.getStats,
    };
  }

  var exportsObject = {
    DEFAULT_MAX_OPEN_FDS: DEFAULT_MAX_OPEN_FDS,
    computeSha256HexSync: computeSha256HexSync,
    createMiniGameBundleDiskBridge: createMiniGameBundleDiskBridge,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameBundleDiskBridge = exportsObject;
})(typeof globalThis !== "undefined" ? globalThis : this);
