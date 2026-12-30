#!/usr/bin/env node
"use strict";

// Phase 2 真实重编静态 Web WASM 模板 + 2A 128 MiB 零 MEMFS 磁盘直读压测 + 2B H5 分层安全卸载与内存回收回归测试

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { patchGodotRuntimeJs } = require("../tools/godot-web-minigame-template/godot-web-minigame-template.cjs");
const { buildGodotPckV3Buffer } = require("../tools/godottsx-asset-bundle/pck-writer.cjs");
const { createMiniGamePckDiskCache } = require("../mini-game-host/platforms/minigame-pck-disk-cache.js");
const { createMiniGameBundleDiskBridge } = require("../mini-game-host/platforms/minigame-bundle-disk-bridge.js");

const root = path.resolve(__dirname, "..");
const templateZipPath = path.join(root, "godot-js-bridge-demo", "export_templates", "web_nothreads_release.zip");
const demoWebPckPath = path.join(root, "godot-js-bridge-demo", "build", "web", "index.pck");
const bridgeSourcePath = path.join(root, "mini-game-host", "platforms", "minigame-bundle-disk-bridge.js");

const REQUIRED_PACK_EXPORTS = [
  "godottsx_pack_capabilities",
  "godottsx_pack_mount_layered",
  "godottsx_pack_mount_host_disk",
  "godottsx_pack_unmount",
  "godottsx_pack_active_open_files",
  "godottsx_pack_mounted_count",
  "godottsx_pack_has_res_path",
  "godottsx_pack_read_res_bytes",
];

function extractFilesFromZip(zipBuffer, wantedNames) {
  const wanted = new Set(wantedNames);
  const found = {};
  // Locate EOCD
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65558); i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, "无效的 ZIP 归档（未找到 EOCD）");
  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    assert.equal(zipBuffer.readUInt32LE(cursor), 0x02014b50, "ZIP Central Directory 魔数错误");
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compSize = zipBuffer.readUInt32LE(cursor + 20);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOff = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (!wanted.has(name)) continue;
    assert.equal(zipBuffer.readUInt32LE(localHeaderOff), 0x04034b50, "ZIP Local Header 魔数错误");
    const lNameLen = zipBuffer.readUInt16LE(localHeaderOff + 26);
    const lExtraLen = zipBuffer.readUInt16LE(localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
    const rawComp = zipBuffer.subarray(dataStart, dataStart + compSize);
    found[name] = method === 0 ? Buffer.from(rawComp) : zlib.inflateRawSync(rawComp);
  }
  return found;
}

function fnv1a32(buf) {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < buf.length; i += 1) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function makeDeterministicPayload(size, seed) {
  const buf = Buffer.allocUnsafe(size);
  let x = (seed * 2654435761 + 0x9e3779b9) >>> 0;
  for (let i = 0; i < size; i += 1) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    buf[i] = (x + i) & 0xff;
  }
  return buf;
}

async function testNodeMiniGameDiskBridgeAndCache(tmpDir) {
  const cacheRoot = path.join(tmpDir, "wx_user_data");
  fs.mkdirSync(cacheRoot, { recursive: true });

  // 模拟微信/抖音标准 FileSystemManager（底层走真实 OS fs.openSync / readSync / closeSync）
  const wxFs = {
    accessSync(p) {
      fs.accessSync(p);
    },
    mkdirSync(p, recursive) {
      fs.mkdirSync(p, { recursive: Boolean(recursive) });
    },
    statSync(p) {
      return fs.statSync(p);
    },
    readFileSync(p, enc, pos, len) {
      if (enc === "utf8") return fs.readFileSync(p, "utf8");
      if (typeof pos === "number" && typeof len === "number") {
        const fd = fs.openSync(p, "r");
        try {
          const b = Buffer.alloc(len);
          const n = fs.readSync(fd, b, 0, len, pos);
          return b.subarray(0, n);
        } finally {
          fs.closeSync(fd);
        }
      }
      return fs.readFileSync(p);
    },
    writeFileSync(p, data, enc) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (enc === "utf8" || typeof data === "string") {
        fs.writeFileSync(p, String(data), "utf8");
      } else {
        fs.writeFileSync(p, Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
      }
    },
    unlinkSync(p) {
      fs.unlinkSync(p);
    },
    openSync({ filePath, flag }) {
      return fs.openSync(filePath, flag || "r");
    },
    readSync({ fd, arrayBuffer, offset, length, position }) {
      const view = Buffer.from(arrayBuffer, offset || 0, length);
      const bytesRead = fs.readSync(fd, view, 0, length, position);
      return { bytesRead };
    },
    closeSync({ fd }) {
      fs.closeSync(fd);
    },
  };

  const diskCache = createMiniGamePckDiskCache({
    fsManager: wxFs,
    userDataPath: cacheRoot,
  });

  // 生成 10 个分包文件测试缓存落盘 + 二次零堆命中 + maxOpenFds=4 LRU 淘汰
  const files = [];
  let fetchCount = 0;
  for (let i = 0; i < 10; i += 1) {
    const payload = makeDeterministicPayload(96 * 1024, i + 100);
    const sha256 = crypto.createHash("sha256").update(payload).digest("hex");
    const entry = {
      name: `node_pack_${i}`,
      fileName: `node_pack_${i}.pck`,
      relPath: `packs/node_pack_${i}.pck`,
      sha256,
      bytes: payload.length,
    };
    const first = await diskCache.ensureBundleFileOnDiskAsync(entry, "https://cdn.local", {
      fetchBytes: async () => {
        fetchCount += 1;
        return new Uint8Array(payload);
      },
      computeSha256Hex: (u8) => crypto.createHash("sha256").update(u8).digest("hex"),
    });
    assert.equal(first.fromCache, false);
    assert.ok(first.localPath && fs.existsSync(first.localPath));

    const second = await diskCache.ensureBundleFileOnDiskAsync(entry, "https://cdn.local", {
      fetchBytes: async () => {
        throw new Error("缓存命中时不应重新触发网络下载");
      },
    });
    assert.equal(second.fromCache, true);
    assert.equal(second.localPath, first.localPath);
    files.push({ localPath: first.localPath, payload });
  }
  assert.equal(fetchCount, 10);

  const bridge = createMiniGameBundleDiskBridge({
    fsManager: wxFs,
    pckDiskCache: diskCache,
    maxOpenFds: 4,
  });

  const handles = files.map((f) => bridge.hostDiskPackIo.open(f.localPath));
  for (let i = 0; i < handles.length; i += 1) {
    assert.ok(handles[i] > 0);
    assert.equal(bridge.hostDiskPackIo.size(handles[i]), files[i].payload.length);
  }
  // 交替跨全部 10 个句柄读取多段偏移，验证透明重开与 LRU fd 上限 <= 4
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < handles.length; i += 1) {
      const pos = 12345 + round * 17000;
      const out = new Uint8Array(4096);
      const n = bridge.hostDiskPackIo.read(handles[i], pos, out);
      assert.equal(n, 4096);
      assert.equal(
        Buffer.compare(Buffer.from(out), files[i].payload.subarray(pos, pos + 4096)),
        0,
        `LRU 句柄 ${i} round=${round} 读回字节不一致`,
      );
    }
  }
  const stBeforeClose = bridge.getStats();
  assert.ok(stBeforeClose.peakOpenFdCount <= 4, `peakOpenFdCount 必须 <= 4，实际 ${stBeforeClose.peakOpenFdCount}`);
  assert.ok(stBeforeClose.fdEvictions >= 6, `应触发至少 6 次 LRU 淘汰，实际 ${stBeforeClose.fdEvictions}`);
  assert.equal(stBeforeClose.memfsBytes, 0, "2A 模式 MEMFS 字节必须严格为 0");

  for (const h of handles) bridge.hostDiskPackIo.close(h);
  const stAfterClose = bridge.getStats();
  assert.equal(stAfterClose.openFdCount, 0);
  assert.equal(stAfterClose.activeLogicalHandles, 0);

  console.log(
    `[PASS] Node 2A Disk Bridge + Cache: 10 packs, peakOpenFds=${stBeforeClose.peakOpenFdCount}/4, evictions=${stBeforeClose.fdEvictions}, memfsBytes=0`,
  );
}

function buildStressFixturePcks(stressDir) {
  fs.mkdirSync(stressDir, { recursive: true });
  const PACK_COUNT = 16;
  const PAD_BYTES = 7 * 1024 * 1024 + 900 * 1024; // ~7.88 MiB padding -> each PCK > 8 MiB -> total > 128 MiB!
  const MULTI_WINDOW_BYTES = 160 * 1024; // 160 KiB (> 2.5x 64 KiB read-ahead window)
  const sharedPad = Buffer.alloc(PAD_BYTES, 0x33);

  const stressMeta = [];
  let totalStressBytes = 0;

  for (let i = 0; i < PACK_COUNT; i += 1) {
    const id = String(i).padStart(2, "0");
    const smallText = `STRESS_PACK_${id}_SMALL_OK`;
    const multiPayload = makeDeterministicPayload(MULTI_WINDOW_BYTES, 700 + i);
    const multiCrc = fnv1a32(multiPayload);

    const entries = [
      { path: `res://stress/pack_${id}/small.txt`, data: Buffer.from(smallText, "utf8") },
      { path: `res://stress/pack_${id}/multi_window.bin`, data: multiPayload },
      { path: `res://stress/pack_${id}/bulk_pad.bin`, data: sharedPad },
    ];
    if (i === 0) {
      entries.push({ path: "res://stress/shared_override.txt", data: Buffer.from("HOST_DISK_V1", "utf8") });
    } else if (i === 1) {
      entries.push({ path: "res://stress/shared_override.txt", data: Buffer.from("HOST_DISK_V2", "utf8") });
    }

    const pckBuf = buildGodotPckV3Buffer(entries).buffer;
    const fileName = `stress_${id}.pck`;
    const absPath = path.join(stressDir, fileName);
    fs.writeFileSync(absPath, pckBuf);
    totalStressBytes += pckBuf.length;
    stressMeta.push({
      id,
      fileName,
      absPath,
      bytes: pckBuf.length,
      priority: i === 1 ? 20 : 10,
      smallPath: `res://stress/pack_${id}/small.txt`,
      smallExpected: smallText,
      multiPath: `res://stress/pack_${id}/multi_window.bin`,
      multiSize: MULTI_WINDOW_BYTES,
      multiCrc,
    });
  }

  // 2B H5 分层挂载与覆盖回退测试包
  const h5BaseBuf = buildGodotPckV3Buffer([
    { path: "res://h5_test/msg.txt", data: Buffer.from("H5_BASE_V1", "utf8") },
    { path: "res://h5_test/only_base.txt", data: Buffer.from("ONLY_BASE_CONTENT", "utf8") },
    { path: "res://h5_test/pad.bin", data: Buffer.alloc(128 * 1024, 0xaa) },
  ]).buffer;
  const h5PatchBuf = buildGodotPckV3Buffer([
    { path: "res://h5_test/msg.txt", data: Buffer.from("H5_PATCH_V2", "utf8") },
    { path: "res://h5_test/only_patch.txt", data: Buffer.from("ONLY_PATCH_CONTENT", "utf8") },
    { path: "res://h5_test/pad.bin", data: Buffer.alloc(64 * 1024, 0xbb) },
  ]).buffer;
  fs.writeFileSync(path.join(stressDir, "h5_base.pck"), h5BaseBuf);
  fs.writeFileSync(path.join(stressDir, "h5_patch.pck"), h5PatchBuf);

  assert.ok(
    totalStressBytes >= 128 * 1024 * 1024,
    `压测分包总量必须 >= 128 MiB，实际 ${(totalStressBytes / 1024 / 1024).toFixed(2)} MiB`,
  );
  return {
    stressMeta,
    totalStressBytes,
    h5BaseBytes: h5BaseBuf.length,
    h5PatchBytes: h5PatchBuf.length,
  };
}

function createRealWasmTestHtml(stressMeta, totalStressBytes) {
  const clientMeta = stressMeta.map((m) => ({
    id: m.id,
    fileName: m.fileName,
    bytes: m.bytes,
    priority: m.priority,
    smallPath: m.smallPath,
    smallExpected: m.smallExpected,
    multiPath: m.multiPath,
    multiSize: m.multiSize,
    multiCrc: m.multiCrc,
  }));

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>GodotTSX Phase 2 Real WASM 2A+2B 128MiB Stress</title></head>
<body>
<canvas id="canvas" width="320" height="240"></canvas>
<pre id="result" data-status="running">running</pre>
<script>
(function () {
  window.GameGlobal = window;
  var out = document.getElementById("result");
  function fail(ev) {
    out.dataset.status = "failed";
    out.textContent = String((ev.reason && ev.reason.stack) || (ev.error && ev.error.stack) || ev.message || ev);
  }
  window.addEventListener("error", fail);
  window.addEventListener("unhandledrejection", fail);
})();
</script>
<script src="/index.js"></script>
<script src="/minigame-bundle-disk-bridge.js"></script>
<script>
(function runRealWasmPackStress() {
  "use strict";
  var STRESS_META = ${JSON.stringify(clientMeta)};
  var TOTAL_STRESS_BYTES = ${JSON.stringify(totalStressBytes)};
  var out = document.getElementById("result");

  function assertEq(actual, expected, msg) {
    if (!Object.is(actual, expected)) {
      throw new Error(msg + " (actual=" + JSON.stringify(actual) + ", expected=" + JSON.stringify(expected) + ")");
    }
  }
  function assertTrue(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  function fnv1a32(u8) {
    var h = 0x811c9dc5 >>> 0;
    for (var i = 0; i < u8.byteLength; i += 1) {
      h ^= u8[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function getWasmCtx(mainMod) {
    var ex = mainMod.__godottsxStaticWasmExports || mainMod.wasmExports || mainMod.asm || mainMod;
    return {
      mainModule: mainMod,
      exports: ex,
      FS: mainMod.__godottsxEmscriptenFS,
      getHeapU8: function () {
        var h = mainMod.HEAPU8 || mainMod.HEAP8 || mainMod.HEAP32;
        return h ? new Uint8Array(h.buffer) : new Uint8Array((mainMod.wasmMemory || mainMod.memory || ex.memory).buffer);
      },
      alloc: function (n) {
        return (ex.godottsx_typed_abi_alloc ? ex.godottsx_typed_abi_alloc(n) : mainMod._malloc(n)) >>> 0;
      },
      free: function (p) {
        if (!p) return;
        if (ex.godottsx_typed_abi_free) ex.godottsx_typed_abi_free(p);
        else if (mainMod._free) mainMod._free(p);
      },
    };
  }

  function callFn(ex, name) {
    return ex[name] || ex["_" + name];
  }

  function writeUtf8(ctx, str) {
    var bytes = new TextEncoder().encode(str);
    var ptr = ctx.alloc(bytes.byteLength);
    ctx.getHeapU8().set(bytes, ptr);
    return { ptr: ptr, len: bytes.byteLength };
  }

  function readResBytes(ctx, resPath, maxBytes) {
    var p = writeUtf8(ctx, resPath);
    var outPtr = ctx.alloc(maxBytes);
    try {
      var n = callFn(ctx.exports, "godottsx_pack_read_res_bytes")(p.ptr, p.len, outPtr, maxBytes) | 0;
      if (n < 0) return null;
      return new Uint8Array(ctx.getHeapU8().slice(outPtr, outPtr + n));
    } finally {
      ctx.free(p.ptr);
      ctx.free(outPtr);
    }
  }

  function readResText(ctx, resPath) {
    var bytes = readResBytes(ctx, resPath, 4096);
    assertTrue(bytes !== null, "读取资源失败：" + resPath);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function hasResPath(ctx, resPath) {
    var p = writeUtf8(ctx, resPath);
    try {
      return callFn(ctx.exports, "godottsx_pack_has_res_path")(p.ptr, p.len) | 0;
    } finally {
      ctx.free(p.ptr);
    }
  }

  function mountLayered(ctx, pathStr, priority) {
    var p = writeUtf8(ctx, pathStr);
    try {
      return callFn(ctx.exports, "godottsx_pack_mount_layered")(p.ptr, p.len, priority | 0, 1) >>> 0;
    } finally {
      ctx.free(p.ptr);
    }
  }

  function mountHostDisk(ctx, pathStr, priority) {
    var p = writeUtf8(ctx, pathStr);
    try {
      return callFn(ctx.exports, "godottsx_pack_mount_host_disk")(p.ptr, p.len, priority | 0, 1) >>> 0;
    } finally {
      ctx.free(p.ptr);
    }
  }

  function countMemfsDirBytes(FS, dir) {
    try {
      var names = FS.readdir(dir);
      var sum = 0;
      for (var i = 0; i < names.length; i += 1) {
        if (names[i] === "." || names[i] === "..") continue;
        var st = FS.stat(dir + "/" + names[i]);
        sum += Number(st.size || 0);
      }
      return sum;
    } catch (_e) {
      return 0;
    }
  }

  // 同步 HTTP Range 磁盘文件系统模拟小游戏原生 FileSystemManager.openSync/readSync/closeSync
  // 关键：浏览器从未下载整包 128 MiB，也绝不写入 Emscripten MEMFS，仅按 C++ PackSourceHostDisk 的 64 KiB 偏移窗按需读盘！
  var sizeByHostPath = Object.create(null);
  for (var si = 0; si < STRESS_META.length; si += 1) {
    sizeByHostPath["/host_disk/" + STRESS_META[si].fileName] = STRESS_META[si].bytes;
  }
  var mockFdSeq = 1;
  var mockFdTable = Object.create(null);
  var mockSyncFs = {
    statSync: function (filePath) {
      var sz = sizeByHostPath[filePath];
      if (typeof sz !== "number") throw new Error("ENOENT: " + filePath);
      return { size: sz };
    },
    openSync: function (opts) {
      var filePath = typeof opts === "string" ? opts : opts.filePath;
      if (typeof sizeByHostPath[filePath] !== "number") throw new Error("ENOENT: " + filePath);
      var fd = mockFdSeq++;
      mockFdTable[fd] = filePath;
      return fd;
    },
    readSync: function (opts) {
      var filePath = mockFdTable[opts.fd];
      if (!filePath) throw new Error("EBADF: " + opts.fd);
      var sz = sizeByHostPath[filePath];
      var pos = Math.max(0, Number(opts.position) || 0);
      if (pos >= sz) return { bytesRead: 0 };
      var len = Math.min(Number(opts.length) || 0, sz - pos);
      if (len <= 0) return { bytesRead: 0 };
      var xhr = new XMLHttpRequest();
      xhr.open("GET", "/stress_range/" + filePath.slice("/host_disk/".length), false);
      xhr.setRequestHeader("Range", "bytes=" + pos + "-" + (pos + len - 1));
      xhr.overrideMimeType("text/plain; charset=x-user-defined");
      xhr.send(null);
      if (xhr.status !== 206 && xhr.status !== 200) {
        throw new Error("HTTP Range failed: " + xhr.status);
      }
      var text = xhr.responseText;
      var dst = new Uint8Array(opts.arrayBuffer, opts.offset || 0, len);
      var n = Math.min(len, text.length);
      for (var i = 0; i < n; i += 1) {
        dst[i] = text.charCodeAt(i) & 0xff;
      }
      return { bytesRead: n };
    },
    closeSync: function (opts) {
      var fd = typeof opts === "number" ? opts : opts.fd;
      delete mockFdTable[fd];
    },
  };

  var config = {
    args: [],
    canvas: document.getElementById("canvas"),
    canvasResizePolicy: 0,
    executable: "index",
    mainPack: "index.pck",
    staticSingleWasm: true,
    hasSideWasm: false,
    dynamicLibraries: [],
    gdextensionLibs: [],
    focusCanvas: false,
    fileSizes: { "index.pck": 1024, "index.wasm": 1024 },
    onPrint: function () {},
    onPrintError: function () {},
  };

  var engine = new window.Engine(config);
  engine
    .startGame({ canvas: config.canvas })
    .then(waitForStaticWasm)
    .then(runAllPackTests)
    .then(function (report) {
      out.dataset.status = "passed";
      out.textContent = JSON.stringify(report);
    })
    .catch(function (err) {
      out.dataset.status = "failed";
      out.textContent = String((err && err.stack) || err);
    });

  function waitForStaticWasm() {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      (function poll() {
        var m = engine.module || globalThis.__godottsxGodotModule;
        var ex = m && (m.__godottsxStaticWasmExports || m.wasmExports || m.asm);
        if (m && ex && typeof callFn(ex, "godottsx_pack_capabilities") === "function") {
          resolve(getWasmCtx(m));
          return;
        }
        if (Date.now() - started > 45000) {
          reject(new Error("等待静态 WASM godottsx_pack_* 导出超时"));
          return;
        }
        setTimeout(poll, 50);
      })();
    });
  }

  async function runAllPackTests(ctx) {
    // 0. 能力位检查（2B bit0 | 2A bit1 == 0x3）
    var caps = callFn(ctx.exports, "godottsx_pack_capabilities")() >>> 0;
    assertEq(caps, 3, "godottsx_pack_capabilities 必须返回 0x3 (LAYERED_UNMOUNT | HOST_DISK_PACK)");
    var baselineMountedCount = callFn(ctx.exports, "godottsx_pack_mounted_count")() >>> 0;

    // -------------------------------------------------------------------------
    // 1. 2B H5 分层挂载 + 优先级覆盖 + 卸载回退 + MEMFS 100% 回收
    // -------------------------------------------------------------------------
    try { ctx.FS.mkdir("/godottsx_bundles"); } catch (_e) {}
    var h5BaseBuf = new Uint8Array(await (await fetch("/h5_pck/h5_base.pck")).arrayBuffer());
    var h5PatchBuf = new Uint8Array(await (await fetch("/h5_pck/h5_patch.pck")).arrayBuffer());
    ctx.FS.writeFile("/godottsx_bundles/h5_base.pck", h5BaseBuf);
    ctx.FS.writeFile("/godottsx_bundles/h5_patch.pck", h5PatchBuf);

    var memfsDuring2B = countMemfsDirBytes(ctx.FS, "/godottsx_bundles");
    assertEq(memfsDuring2B, h5BaseBuf.byteLength + h5PatchBuf.byteLength, "2B 挂载期 MEMFS 字节应等于两个分包大小");

    var baseId = mountLayered(ctx, "/godottsx_bundles/h5_base.pck", 10);
    assertTrue(baseId > 0, "2B h5_base.pck 挂载失败");
    assertEq(readResText(ctx, "res://h5_test/msg.txt"), "H5_BASE_V1", "base 层读取内容错误");
    assertEq(readResText(ctx, "res://h5_test/only_base.txt"), "ONLY_BASE_CONTENT", "base 独占文件错误");

    var patchId = mountLayered(ctx, "/godottsx_bundles/h5_patch.pck", 20);
    assertTrue(patchId > 0, "2B h5_patch.pck 挂载失败");
    assertEq(readResText(ctx, "res://h5_test/msg.txt"), "H5_PATCH_V2", "高优先级 patch 层应覆盖 base 层");
    assertEq(readResText(ctx, "res://h5_test/only_patch.txt"), "ONLY_PATCH_CONTENT", "patch 独占文件错误");
    assertEq(callFn(ctx.exports, "godottsx_pack_active_open_files")(patchId) >>> 0, 0, "读完关闭后活跃句柄应为 0");

    // 卸载 patch 层 -> 必须自动回退暴露出 base 层的 H5_BASE_V1！
    var unmountPatchRc = callFn(ctx.exports, "godottsx_pack_unmount")(patchId, 0) | 0;
    assertEq(unmountPatchRc, 0, "卸载 patch 层应返回 OK (0)");
    ctx.FS.unlink("/godottsx_bundles/h5_patch.pck");
    assertEq(hasResPath(ctx, "res://h5_test/only_patch.txt"), 0, "patch 独占文件卸载后应立即移除");
    assertEq(readResText(ctx, "res://h5_test/msg.txt"), "H5_BASE_V1", "卸载高优先级层后必须回退还原被遮蔽的 base 层内容");

    // 卸载 base 层并 unlink -> MEMFS 字节归零！
    var unmountBaseRc = callFn(ctx.exports, "godottsx_pack_unmount")(baseId, 0) | 0;
    assertEq(unmountBaseRc, 0, "卸载 base 层应返回 OK (0)");
    ctx.FS.unlink("/godottsx_bundles/h5_base.pck");
    assertEq(hasResPath(ctx, "res://h5_test/msg.txt"), 0, "base 卸载后路径应彻底消失");
    var memfsAfter2B = countMemfsDirBytes(ctx.FS, "/godottsx_bundles");
    assertEq(memfsAfter2B, 0, "2B 全卸载 + FS.unlink 后 MEMFS 必须 100% 回收至 0 字节");

    // -------------------------------------------------------------------------
    // 2. 2A 小游戏 128 MiB 零 MEMFS 磁盘直读压测 + LRU fd 池 (maxOpenFds = 6)
    // -------------------------------------------------------------------------
    var diskBridge = globalThis.__godottsxMiniGameBundleDiskBridge.createMiniGameBundleDiskBridge({
      root: globalThis,
      fsManager: mockSyncFs,
      maxOpenFds: 6,
      resolveWasmContext: function () { return ctx; },
    });
    diskBridge.installOnGlobal(globalThis);

    var mountedIds = [];
    for (var i = 0; i < STRESS_META.length; i += 1) {
      var meta = STRESS_META[i];
      var hostPath = "/host_disk/" + meta.fileName;
      var pid = mountHostDisk(ctx, hostPath, meta.priority);
      assertTrue(pid > 0, "2A 挂载 128 MiB 分包失败: " + meta.fileName);
      mountedIds.push(pid);
    }

    assertEq(
      callFn(ctx.exports, "godottsx_pack_mounted_count")() >>> 0,
      baselineMountedCount + STRESS_META.length,
      "16 个 2A 分包必须同时在线挂载",
    );
    var memfsDuring128MiB = countMemfsDirBytes(ctx.FS, "/godottsx_bundles");
    assertEq(memfsDuring128MiB, 0, "128 MiB 分包全量挂载期间 Emscripten MEMFS 占用必须严格为 0 字节");

    // 跨全部 16 个分包验证小文件 + 160 KiB 跨窗口文件（超过 2.5 倍 64 KiB 预读窗）字节级无损！
    for (var k = 0; k < STRESS_META.length; k += 1) {
      var m = STRESS_META[k];
      assertEq(readResText(ctx, m.smallPath), m.smallExpected, "2A 分包小文件读取校验失败: " + m.smallPath);
      var bigBytes = readResBytes(ctx, m.multiPath, m.multiSize + 1024);
      assertTrue(bigBytes !== null, "2A 跨窗口 160 KiB 读取失败: " + m.multiPath);
      assertEq(bigBytes.byteLength, m.multiSize, "2A 跨窗口 160 KiB 长度不匹配: " + m.multiPath);
      assertEq(fnv1a32(bigBytes), m.multiCrc, "2A 跨窗口 160 KiB 校验和不匹配: " + m.multiPath);
    }

    // 验证 2A 宿主磁盘层的优先级覆盖与卸载回退
    assertEq(readResText(ctx, "res://stress/shared_override.txt"), "HOST_DISK_V2", "2A 高优先级分包应覆盖低优先级");
    assertEq(callFn(ctx.exports, "godottsx_pack_unmount")(mountedIds[1], 0) | 0, 0, "卸载 2A pack_01 应成功");
    assertEq(readResText(ctx, "res://stress/shared_override.txt"), "HOST_DISK_V1", "卸载 2A 高优先级层后应回退还原 V1");

    var peakStats = diskBridge.getStats();
    assertTrue(peakStats.peakOpenFdCount <= 6, "2A LRU fd 池峰值必须 <= 6，实际 " + peakStats.peakOpenFdCount);
    assertTrue(peakStats.fdEvictions >= 10, "16 分包在 maxOpenFds=6 下必须发生 >= 10 次 LRU 淘汰，实际 " + peakStats.fdEvictions);
    assertEq(peakStats.memfsBytes, 0, "diskBridge 统计 MEMFS 字节必须为 0");

    // 卸载剩余 15 个 2A 分包
    for (var u = 0; u < mountedIds.length; u += 1) {
      if (u === 1) continue;
      assertEq(callFn(ctx.exports, "godottsx_pack_unmount")(mountedIds[u], 0) | 0, 0, "卸载 2A 分包失败 idx=" + u);
    }
    var finalStats = diskBridge.getStats();
    assertEq(finalStats.activeLogicalHandles, 0, "全卸载后所有 2A 逻辑句柄必须已释放");
    assertEq(finalStats.openFdCount, 0, "全卸载后所有 2A 底层 fd 必须已关闭");
    assertEq(callFn(ctx.exports, "godottsx_pack_mounted_count")() >>> 0, baselineMountedCount, "挂载层数应回到基线");

    return {
      ok: true,
      capabilities: caps,
      phase2B: {
        memfsPeakBytes: memfsDuring2B,
        memfsAfterUnmountBytes: memfsAfter2B,
        shadowOverrideAndRollbackVerified: true,
      },
      phase2A: {
        mountedPackCount: STRESS_META.length,
        totalMountedDiskBytes: TOTAL_STRESS_BYTES,
        totalMountedDiskMiB: Number((TOTAL_STRESS_BYTES / 1024 / 1024).toFixed(2)),
        memfsBytes: memfsDuring128MiB,
        peakOpenFdCount: peakStats.peakOpenFdCount,
        maxOpenFds: peakStats.maxOpenFds,
        fdEvictions: peakStats.fdEvictions,
        readSyncCalls: peakStats.readSyncCalls,
        readSyncBytes: peakStats.readSyncBytes,
        finalOpenFdCount: finalStats.openFdCount,
        finalActiveHandles: finalStats.activeLogicalHandles,
      },
    };
  }
})();
</script>
</body>
</html>`;
}

async function runChromeSession(args, profileDir, chromePath) {
  const child = childProcess.spawn(chromePath, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  const stderr = [];
  child.stderr.on("data", (c) => stderr.push(c));
  const deadline = Date.now() + 120000;
  try {
    const activePortPath = path.join(profileDir, "DevToolsActivePort");
    while (!fs.existsSync(activePortPath)) {
      assert.ok(Date.now() < deadline, "Chrome DevTools 端口启动超时");
      await new Promise((r) => setTimeout(r, 50));
    }
    const [port] = fs.readFileSync(activePortPath, "utf8").trim().split(/\r?\n/);
    let target = null;
    while (!target) {
      assert.ok(Date.now() < deadline, "Chrome target 启动超时");
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      target = targets.find((t) => t.type === "page");
      if (!target) await new Promise((r) => setTimeout(r, 50));
    }
    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    try {
      await cdp.send("Runtime.enable");
      let status = "running";
      while (status === "running" || !status) {
        assert.ok(Date.now() < deadline, "真实 WASM 2A/2B 压测超过 120 秒未完成");
        const ev = await cdp.send("Runtime.evaluate", {
          expression: "document.getElementById('result') && document.getElementById('result').dataset.status",
          returnByValue: true,
        });
        status = ev.result && ev.result.value;
        if (status === "running" || !status) await new Promise((r) => setTimeout(r, 100));
      }
      const txt = await cdp.send("Runtime.evaluate", {
        expression: "document.getElementById('result').textContent",
        returnByValue: true,
      });
      return { status, text: String((txt.result && txt.result.value) || ""), stderr: Buffer.concat(stderr).toString("utf8") };
    } finally {
      cdp.close();
    }
  } finally {
    if (child.exitCode === null) {
      childProcess.spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    }
    child.stderr.destroy();
    await Promise.race([new Promise((r) => child.once("close", r)), new Promise((r) => setTimeout(r, 3000))]);
  }
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 1;
    socket.addEventListener("error", reject, { once: true });
    socket.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (!msg.id || !pending.has(msg.id)) return;
      const h = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) h.reject(new Error(msg.error.message));
      else h.resolve(msg.result || {});
    });
    socket.addEventListener(
      "open",
      () =>
        resolve({
          send(method, params = {}) {
            const id = nextId++;
            return new Promise((res, rej) => {
              pending.set(id, { resolve: res, reject: rej });
              socket.send(JSON.stringify({ id, method, params }));
            });
          },
          close() {
            socket.close();
          },
        }),
      { once: true },
    );
  });
}

function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  const resolved = candidates.find((c) => fs.existsSync(c));
  assert.ok(resolved, "Phase 2 真实静态 WASM 压测需要本机 Chrome。");
  return resolved;
}

async function main() {
  assert.ok(fs.existsSync(templateZipPath), `缺少静态 Web 模板压缩包：${templateZipPath}`);
  assert.ok(fs.existsSync(demoWebPckPath), `缺少基线 Web index.pck：${demoWebPckPath}`);

  // 1. 提取最新重编的静态 Web WASM 模板并校验全部 8 个 godottsx_pack_* 导出
  const zipBuf = fs.readFileSync(templateZipPath);
  const extracted = extractFilesFromZip(zipBuf, ["godot.js", "godot.wasm"]);
  assert.ok(extracted["godot.js"] && extracted["godot.wasm"], "静态模板 ZIP 缺少 godot.js 或 godot.wasm");
  const wasmMod = new WebAssembly.Module(extracted["godot.wasm"]);
  const exportMap = new Map(WebAssembly.Module.exports(wasmMod).map((e) => [e.name, e.kind]));
  for (const sym of REQUIRED_PACK_EXPORTS) {
    assert.equal(exportMap.get(sym), "function", `静态 Web WASM 模板缺少关键分包导出：${sym}`);
  }
  console.log(`[PASS] Static Web WASM Template Contract: all ${REQUIRED_PACK_EXPORTS.length} godottsx_pack_* exports present`);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-wasm-2a-2b-stress-"));
  const profileDir = path.join(tmpRoot, "chrome-profile");
  const stressDir = path.join(tmpRoot, "stress-pcks");
  fs.mkdirSync(profileDir, { recursive: true });

  let server = null;
  try {
    // 2. Node 端直接验证 2A 磁盘缓存与 LRU fd 池
    await testNodeMiniGameDiskBridgeAndCache(path.join(tmpRoot, "node-bridge-test"));

    // 3. 在磁盘生成 16 × 8+ MiB = 128+ MiB 真实 Godot 4 PCK v3 分包
    const { stressMeta, totalStressBytes } = buildStressFixturePcks(stressDir);
    const stressByName = new Map(stressMeta.map((m) => [m.fileName, m]));

    const runtimeJs = patchGodotRuntimeJs(extracted["godot.js"].toString("utf8"));
    const bridgeJs = fs.readFileSync(bridgeSourcePath, "utf8");
    const html = createRealWasmTestHtml(stressMeta, totalStressBytes);

    server = http.createServer((req, res) => {
      const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
      if (urlPath === "/") {
        const b = Buffer.from(html, "utf8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": b.length });
        return res.end(b);
      }
      if (urlPath === "/index.js") {
        const b = Buffer.from(runtimeJs, "utf8");
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Content-Length": b.length });
        return res.end(b);
      }
      if (urlPath === "/minigame-bundle-disk-bridge.js") {
        const b = Buffer.from(bridgeJs, "utf8");
        res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Content-Length": b.length });
        return res.end(b);
      }
      if (urlPath === "/index.wasm") {
        res.writeHead(200, { "Content-Type": "application/wasm", "Content-Length": extracted["godot.wasm"].length });
        return res.end(extracted["godot.wasm"]);
      }
      if (urlPath === "/index.pck") {
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": fs.statSync(demoWebPckPath).size });
        return fs.createReadStream(demoWebPckPath).pipe(res);
      }
      if (urlPath === "/h5_pck/h5_base.pck" || urlPath === "/h5_pck/h5_patch.pck") {
        const f = path.join(stressDir, path.basename(urlPath));
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": fs.statSync(f).size });
        return fs.createReadStream(f).pipe(res);
      }
      if (urlPath.startsWith("/stress_range/")) {
        const name = urlPath.slice("/stress_range/".length);
        const meta = stressByName.get(name);
        if (!meta) {
          res.writeHead(404);
          return res.end("not found");
        }
        const rangeHeader = String(req.headers.range || "");
        const m = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
        if (!m) {
          res.writeHead(416);
          return res.end("range required");
        }
        const start = Number(m[1]);
        const end = Math.min(Number(m[2]), meta.bytes - 1);
        const len = Math.max(0, end - start + 1);
        const chunk = Buffer.allocUnsafe(len);
        const fd = fs.openSync(meta.absPath, "r");
        try {
          fs.readSync(fd, chunk, 0, len, start);
        } finally {
          fs.closeSync(fd);
        }
        res.writeHead(206, {
          "Content-Type": "application/octet-stream",
          "Content-Range": `bytes ${start}-${end}/${meta.bytes}`,
          "Content-Length": len,
        });
        return res.end(chunk);
      }
      res.writeHead(404);
      return res.end("not found");
    });

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const chromePath = resolveChrome();
    const port = server.address().port;
    const outcome = await runChromeSession(
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--enable-unsafe-swiftshader",
        "--use-angle=swiftshader",
        "--ignore-gpu-blocklist",
        "--run-all-compositor-stages-before-draw",
        `--user-data-dir=${profileDir}`,
        "--remote-debugging-port=0",
        `http://127.0.0.1:${port}/`,
      ],
      profileDir,
      chromePath,
    );

    assert.equal(outcome.status, "passed", `真实 WASM 2A/2B 压测失败：\n${outcome.text}\n${outcome.stderr.slice(-1500)}`);
    const report = JSON.parse(outcome.text);
    assert.equal(report.ok, true);
    assert.equal(report.phase2A.memfsBytes, 0);
    assert.equal(report.phase2B.memfsAfterUnmountBytes, 0);
    console.log("[PASS] Real Rebuilt Static Web WASM 2A (128+ MiB Zero-MEMFS) + 2B (Safe Unmount & Rollback):");
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
