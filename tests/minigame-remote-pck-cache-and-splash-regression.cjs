#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");

const { createMiniGamePckDiskCache } = require("../mini-game-host/platforms/minigame-pck-disk-cache.js");
const { createMiniGameBootSplash } = require("../mini-game-host/platforms/minigame-boot-splash.js");
const { createMiniGameBinaryIo } = require("../mini-game-host/shared-sdk/minigame-binary-io.js");
const { getMiniGamePlatformSpec } = require("../mini-game-host/shared-sdk/platform-registry.js");
const { validateCommercialManifest } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { runExportMiniGame } = require("../tools/godottsx-cli/godottsx-cli.cjs");

const root = path.resolve(__dirname, "..");
const binaryIo = createMiniGameBinaryIo({ root: globalThis });

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function createSyntheticPckBuffer(seedLabel, byteLength = 64 * 1024) {
  const buf = Buffer.alloc(byteLength);
  // Godot PCK 魔数 "GDPC"，其余字节使用确定性伪随机流以模拟真实已压缩纹理/音频资源的体积特征
  buf.write("GDPC", 0, "ascii");
  const key = crypto.createHash("sha256").update(seedLabel).digest().subarray(0, 16);
  const iv = crypto.createHash("md5").update(seedLabel).digest();
  const cipher = crypto.createCipheriv("aes-128-ctr", key, iv);
  const stream = cipher.update(Buffer.alloc(byteLength - 4));
  stream.copy(buf, 4);
  return buf;
}

// 构建真实可持久化的虚拟小游戏 USER_DATA_PATH 文件系统与 CDN 下载桩
function createMockMiniGameFsAndNetwork(backingRootDir, cdnMap, options = {}) {
  const stats = {
    downloadCalls: 0,
    downloadedUrls: [],
    writeCalls: 0,
    unlinkCalls: 0,
    forceWriteQuotaExceeded: Boolean(options.forceWriteQuotaExceeded),
  };

  function toHostAbsPath(virtualPath) {
    const cleaned = String(virtualPath || "")
      .replace(/^[a-z0-9_+-]+:\/\/usr\/?/i, "")
      .replace(/^internal:\/\/files\/?/i, "")
      .replace(/^https?:\/\/usr\/?/i, "")
      .replace(/^\/+/, "");
    return path.join(backingRootDir, cleaned);
  }

  const fsManager = {
    accessSync(filePath) {
      if (!fs.existsSync(toHostAbsPath(filePath))) {
        throw new Error(`accessSync:fail no such file or directory, ${filePath}`);
      }
    },
    mkdirSync(dirPath, recursive) {
      fs.mkdirSync(toHostAbsPath(dirPath), { recursive: Boolean(recursive) });
    },
    readdirSync(dirPath) {
      const abs = toHostAbsPath(dirPath);
      if (!fs.existsSync(abs)) return [];
      return fs.readdirSync(abs);
    },
    unlinkSync(filePath) {
      const abs = toHostAbsPath(filePath);
      if (fs.existsSync(abs)) {
        stats.unlinkCalls += 1;
        fs.unlinkSync(abs);
      }
    },
    readFileSync(filePath, encoding) {
      const abs = toHostAbsPath(filePath);
      if (!fs.existsSync(abs)) {
        throw new Error(`readFileSync:fail no such file ${filePath}`);
      }
      if (encoding === "utf8" || encoding === "utf-8") {
        return fs.readFileSync(abs, "utf8");
      }
      const b = fs.readFileSync(abs);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
    writeFileSync(filePath, data, encoding) {
      const abs = toHostAbsPath(filePath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      if (encoding === "utf8" || encoding === "utf-8" || typeof data === "string") {
        fs.writeFileSync(abs, String(data), "utf8");
      } else {
        fs.writeFileSync(abs, Buffer.from(data));
      }
    },
    readFile(opts) {
      const abs = toHostAbsPath(opts.filePath);
      if (!fs.existsSync(abs)) {
        if (typeof opts.fail === "function") opts.fail({ errMsg: `ENOENT:${opts.filePath}` });
        return;
      }
      const b = fs.readFileSync(abs);
      const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      if (typeof opts.success === "function") opts.success({ data: ab });
    },
    writeFile(opts) {
      stats.writeCalls += 1;
      if (stats.forceWriteQuotaExceeded) {
        if (typeof opts.fail === "function") {
          opts.fail({
            errMsg: "writeFile:fail maximum size of the file storage limit is exceeded (ENOSPC)",
          });
        }
        return;
      }
      const abs = toHostAbsPath(opts.filePath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const buf = Buffer.isBuffer(opts.data)
        ? opts.data
        : opts.data instanceof ArrayBuffer
          ? Buffer.from(opts.data)
          : Buffer.from(opts.data.buffer, opts.data.byteOffset, opts.data.byteLength);
      fs.writeFileSync(abs, buf);
      if (typeof opts.success === "function") opts.success({ errMsg: "writeFile:ok" });
    },
  };

  let tmpSeq = 0;
  function downloadFile(opts) {
    stats.downloadCalls += 1;
    stats.downloadedUrls.push(opts.url);
    let progressCb = null;
    const task = {
      onProgressUpdate(cb) {
        progressCb = cb;
      },
    };
    setImmediate(() => {
      const payload = cdnMap.get(opts.url);
      if (!payload) {
        if (typeof opts.fail === "function") opts.fail({ errMsg: `404:${opts.url}` });
        return;
      }
      if (typeof progressCb === "function") {
        const total = payload.length;
        progressCb({ totalBytesWritten: Math.floor(total * 0.35), totalBytesExpectedToWrite: total });
        progressCb({ totalBytesWritten: Math.floor(total * 0.75), totalBytesExpectedToWrite: total });
        progressCb({ totalBytesWritten: total, totalBytesExpectedToWrite: total });
      }
      tmpSeq += 1;
      const tmpVirtual = `wxfile://usr/__tmp_dl_${tmpSeq}.bin`;
      fs.mkdirSync(path.dirname(toHostAbsPath(tmpVirtual)), { recursive: true });
      fs.writeFileSync(toHostAbsPath(tmpVirtual), payload);
      if (typeof opts.success === "function") {
        opts.success({ statusCode: 200, tempFilePath: tmpVirtual });
      }
    });
    return task;
  }

  return { fsManager, downloadFile, stats, toHostAbsPath };
}

// 创建严禁 2D 上下文污染的 WebGL2 画布探针
function createStrictWebGlCanvasProbe() {
  const glCalls = [];
  let scissorEnabled = false;
  let context2dCalls = 0;
  const glMock = {
    COLOR_BUFFER_BIT: 0x4000,
    SCISSOR_TEST: 0x0c11,
    enable(cap) {
      if (cap === this.SCISSOR_TEST) scissorEnabled = true;
      glCalls.push(["enable", cap]);
    },
    disable(cap) {
      if (cap === this.SCISSOR_TEST) scissorEnabled = false;
      glCalls.push(["disable", cap]);
    },
    scissor(x, y, w, h) {
      glCalls.push(["scissor", x, y, w, h]);
    },
    clearColor(r, g, b, a) {
      glCalls.push(["clearColor", r, g, b, a]);
    },
    clear(mask) {
      glCalls.push(["clear", mask]);
    },
  };
  const canvas = {
    id: "godot-canvas",
    width: 1280,
    height: 720,
    getContext(kind) {
      if (String(kind).toLowerCase() === "2d") {
        context2dCalls += 1;
        throw new Error("致命违规：主画布被调用 getContext('2d')，将永久破坏 Godot WebGL2 上下文！");
      }
      if (kind === "webgl2" || kind === "webgl") {
        return glMock;
      }
      return null;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return {
    canvas,
    glCalls,
    getContext2dCalls: () => context2dCalls,
    isScissorEnabled: () => scissorEnabled,
  };
}

async function testSplashAndDiskCacheUnit() {
  // 1. 验证首屏进度条（零 2D 上下文污染 + WebGL Scissor 状态完好复位 + 快游戏 qg 原生加载条）
  const probe = createStrictWebGlCanvasProbe();
  const qgProgressHistory = [];
  let qgCompletedCalls = 0;
  const mockQg = {
    setLoadingProgress({ progress }) {
      qgProgressHistory.push(progress);
    },
    loadingComplete(opts) {
      qgCompletedCalls += 1;
      if (opts && typeof opts.complete === "function") opts.complete();
    },
  };
  const splashRoot = { GameGlobal: {} };
  const splash = createMiniGameBootSplash({
    root: splashRoot,
    hostApi: mockQg,
    canvas: probe.canvas,
  });

  splash.updatePhase("boot", 1);
  assert.equal( probe.isScissorEnabled(), false, "每次绘制进度条后必须立即关闭 SCISSOR_TEST。");
  splash.updatePhase("subpackages", 0.5);
  splash.updatePhase("subpackages", 1);
  splash.updatePhase("pck-download", 0.5);
  splash.updatePhase("pck-inflate", 1);
  splash.updatePhase("wasm-instantiate", 1);
  assert.equal( probe.getContext2dCalls(), 0, "严禁任何 2D 上下文调用。");
  assert.ok(probe.glCalls.some(c => c[0] === "scissor"), "必须在 WebGL 画布上绘制硬件加速 Scissor 进度条。");
  splash.complete({ runtimeId: 1 });

  assert.equal(qgCompletedCalls, 1, "引擎就绪后必须调用 qg.loadingComplete。");
  assert.equal(qgProgressHistory[qgProgressHistory.length - 1], 100);
  for (let i = 1; i < qgProgressHistory.length; i += 1) {
    assert.ok(
      qgProgressHistory[i] >= qgProgressHistory[i - 1],
      `启动进度必须单调非递减：${JSON.stringify(qgProgressHistory)}`,
    );
  }
  assert.equal(probe.isScissorEnabled(), false, "complete() 后 WebGL SCISSOR_TEST 必须处于关闭状态。");

  // 2. 验证远程 PCK 首次下载落盘 -> 二次冷启动 0 网络命中 -> 磁盘损坏自愈 -> 版本升级自动淘汰旧包 -> LRU 与 ENOSPC 内存降级
  const tmpFsDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-pck-cache-unit-"));
  try {
    const pckV1 = createSyntheticPckBuffer("pck-version-1", 72 * 1024);
    const pckV1Sha = sha256Hex(pckV1);
    const pckV1Deflated = zlib.deflateRawSync(pckV1, { level: 9 });

    const pckV2 = createSyntheticPckBuffer("pck-version-2-upgraded", 80 * 1024);
    const pckV2Sha = sha256Hex(pckV2);
    const pckV2Deflated = zlib.deflateRawSync(pckV2, { level: 9 });

    const dlcPack = createSyntheticPckBuffer("dlc-extra-pack", 90 * 1024);
    const dlcSha = sha256Hex(dlcPack);
    const dlcDeflated = zlib.deflateRawSync(dlcPack, { level: 9 });

    const cdnUrlV1 = "https://cdn.example.com/v1/index.pck.v1.deflate.bin";
    const cdnUrlV2 = "https://cdn.example.com/v2/index.pck.v2.deflate.bin";
    const cdnUrlDlc = "https://cdn.example.com/v2/dlc.pck.deflate.bin";
    const cdnMap = new Map([
      [cdnUrlV1, pckV1Deflated],
      [cdnUrlV2, pckV2Deflated],
      [cdnUrlDlc, dlcDeflated],
    ]);

    const mockEnv = createMockMiniGameFsAndNetwork(tmpFsDir, cdnMap);
    const hostApi = {
      env: { USER_DATA_PATH: "wxfile://usr" },
      getFileSystemManager: () => mockEnv.fsManager,
      downloadFile: mockEnv.downloadFile,
    };

    const cache = createMiniGamePckDiskCache({
      hostApi,
      inflateRawBytesAsync: binaryIo.inflateRawBytesAsync,
      maxCacheBytes: 130 * 1024, // 130 KiB 配额用于验证 LRU 自动驱逐（单包 ~80-90 KiB，两包之和 > 130 KiB）
    });

    const descV1 = {
      url: cdnUrlV1,
      sha256: pckV1Sha,
      rawSize: pckV1.length,
      compressedSize: pckV1Deflated.length,
      encoding: "deflate-raw",
    };

    // 2a. 首次冷启动：走 CDN 流式下载并落盘缓存
    const progressPhases = [];
    const coldRes = await cache.loadOrDownloadRemotePack("godot/index.pck", descV1, p => {
      progressPhases.push(p.phase);
    });
    assert.equal(coldRes.source, "cdn-downloaded-and-cached");
    assert.equal(mockEnv.stats.downloadCalls, 1);
    assert.equal(sha256Hex(Buffer.from(coldRes.arrayBuffer)), pckV1Sha);
    assert.ok(progressPhases.includes("pck-download") && progressPhases.includes("pck-inflate"));

    // 2b. 二次启动：100% 命中本地 USER_DATA_PATH 缓存，0 网络请求！
    const warmRes = await cache.loadOrDownloadRemotePack("godot/index.pck", descV1);
    assert.equal(warmRes.source, "disk-cache-hit");
    assert.equal(mockEnv.stats.downloadCalls, 1, "二次启动命中磁盘缓存时不得发起任何 CDN 网络下载！");
    assert.equal(sha256Hex(Buffer.from(warmRes.arrayBuffer)), pckV1Sha);

    // 2c. 模拟本地缓存文件字节损坏 -> FNV-1a 指纹校验拦截、自动删除坏包并重新下载修复
    const cachePhysicalDir = path.join(tmpFsDir, "godottsx_pck_cache");
    const cachedFilesAfterV1 = fs.readdirSync(cachePhysicalDir).filter(f => f.endsWith(".deflate.bin"));
    assert.equal(cachedFilesAfterV1.length, 1);
    const v1CacheFileAbs = path.join(cachePhysicalDir, cachedFilesAfterV1[0]);
    const corrupted = fs.readFileSync(v1CacheFileAbs);
    corrupted[Math.min(128, corrupted.length - 1)] ^= 0xff;
    fs.writeFileSync(v1CacheFileAbs, corrupted);

    const healedRes = await cache.loadOrDownloadRemotePack("godot/index.pck", descV1);
    assert.equal(healedRes.source, "cdn-downloaded-and-cached", "检测到缓存字节损坏后必须自动驱逐并重新从 CDN 拉取。");
    assert.equal(mockEnv.stats.downloadCalls, 2);
    assert.equal(sha256Hex(Buffer.from(healedRes.arrayBuffer)), pckV1Sha);

    // 2d. 游戏发版升级 v1 -> v2：自动下载 v2 并物理清理旧版 v1 缓存文件
    const descV2 = {
      url: cdnUrlV2,
      sha256: pckV2Sha,
      rawSize: pckV2.length,
      compressedSize: pckV2Deflated.length,
      encoding: "deflate-raw",
    };
    const upgradeRes = await cache.loadOrDownloadRemotePack("godot/index.pck", descV2);
    assert.equal(upgradeRes.source, "cdn-downloaded-and-cached");
    assert.equal(sha256Hex(Buffer.from(upgradeRes.arrayBuffer)), pckV2Sha);
    assert.equal(fs.existsSync(v1CacheFileAbs), false, "升级到 v2 后必须自动物理删除旧版 v1 磁盘缓存文件！");
    const cachedFilesAfterV2 = fs.readdirSync(cachePhysicalDir).filter(f => f.endsWith(".deflate.bin"));
    assert.equal(cachedFilesAfterV2.length, 1);
    assert.ok(cachedFilesAfterV2[0].includes(pckV2Sha.slice(0, 16)));

    // 2e. 超出 130 KiB 配额时加载 90 KiB DLC 包 -> LRU 自动淘汰较早的缓存条目
    const descDlc = {
      url: cdnUrlDlc,
      sha256: dlcSha,
      rawSize: dlcPack.length,
      compressedSize: dlcDeflated.length,
      encoding: "deflate-raw",
    };
    const dlcRes = await cache.loadOrDownloadRemotePack("godot/dlc.pck", descDlc);
    assert.equal(dlcRes.source, "cdn-downloaded-and-cached");
    const indexAfterLru = cache.loadIndex();
    const totalBytesAfterLru = indexAfterLru.entries.reduce((sum, e) => sum + Number(e.byteLength || 0), 0);
    assert.ok(totalBytesAfterLru <= 130 * 1024, `LRU 淘汰后总体积必须不超过配额：${totalBytesAfterLru}`);
    assert.equal(indexAfterLru.entries.length, 1);
    assert.equal(indexAfterLru.entries[0].assetKey, "godot/dlc.pck");

    // 2f. 模拟玩家手机存储空间彻底耗尽 (ENOSPC) -> 自动清空重试仍满时优雅降级为纯内存启动，绝不崩溃！
    mockEnv.stats.forceWriteQuotaExceeded = true;
    const fallbackRes = await cache.loadOrDownloadRemotePack("godot/index.pck", descV2);
    assert.equal(fallbackRes.source, "cdn-downloaded-memory-fallback");
    assert.equal(sha256Hex(Buffer.from(fallbackRes.arrayBuffer)), pckV2Sha);
  } finally {
    fs.rmSync(tmpFsDir, { recursive: true, force: true });
  }
}

async function testEndToEndRemotePackagingAndBoot() {
  // 构建隔离的临时小游戏工程，测试 CLI `export-minigame --remote-url` 在 QQ 小游戏 + 华为快游戏 (.rpk) 上的端到端表现
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-remote-pck-e2e-"));
  const tmpUserDisk = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-remote-pck-usr-"));
  try {
    const projectId = "remote-pck-fixture-game";
    const projectName = "remote-pck-fixture";
    const profileName = "remote-commercial";
    const mainScene = "res://scenes/main.tscn";
    const resourceDir = path.join(tmpProj, "game-ts");
    const webBuildDir = path.join(tmpProj, "build", "web");

    fs.mkdirSync(path.join(tmpProj, "scenes"), { recursive: true });
    fs.mkdirSync(path.join(tmpProj, "scripts"), { recursive: true });
    fs.mkdirSync(resourceDir, { recursive: true });
    fs.mkdirSync(webBuildDir, { recursive: true });

    fs.writeFileSync(path.join(tmpProj, "project.godot"), '[application]\nconfig/name="RemotePckFixture"\n', "utf8");
    fs.writeFileSync(
      path.join(tmpProj, "scenes", "main.tscn"),
      '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://scripts/MainController.ts" id="1"]\n[node name="Main" type="Node"]\nscript = ExtResource("1")\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmpProj, "scripts", "MainController.ts"),
      '@gdclass("MainController")\nexport class MainController {}\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(resourceDir, "entry.js"),
      'const godot = require("godottsx/godot");\nmodule.exports = { ok: Boolean(godot) };\n',
      "utf8",
    );

    // 复用 demo 已有的 index.js + index.wasm（命中 os.tmpdir() Brotli 缓存零耗时），搭配 96 KB 合成 index.pck
    const demoWebDir = path.join(root, "godot-js-bridge-demo", "build", "web");
    fs.copyFileSync(path.join(demoWebDir, "index.js"), path.join(webBuildDir, "index.js"));
    fs.copyFileSync(path.join(demoWebDir, "index.wasm"), path.join(webBuildDir, "index.wasm"));
    const syntheticPck = createSyntheticPckBuffer("e2e-remote-godot-pck", 96 * 1024);
    const syntheticPckSha256 = sha256Hex(syntheticPck);
    fs.writeFileSync(path.join(webBuildDir, "index.pck"), syntheticPck);

    const configPath = path.join(tmpProj, "godottsx.minigame.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify(
        {
          schemaVersion: 1,
          projectId,
          projectName,
          profileName,
          displayName: "远程PCK测试项目",
          mainScene,
          resourceSourceDir: "game-ts",
          webBuildDir: "build/web",
          commercialProbe: {
            probeId: "remote-pck-probe",
            event: "ready",
            handler: "onReady",
            targetType: "Node",
            expectedResult: "ok",
          },
          platforms: {
            qq: { appId: "1109998888", outputDir: "build/qqgame", orientation: "landscape" },
            huawei: {
              appId: "109888777",
              packageName: "com.godottsx.remotepck",
              outputDir: "build/huaweiquickgame",
              orientation: "landscape",
            },
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    const configSha256 = sha256Hex(fs.readFileSync(configPath));
    const demoMeta = JSON.parse(fs.readFileSync(path.join(demoWebDir, "godottsx.web-export.json"), "utf8"));
    fs.writeFileSync(
      path.join(webBuildDir, "godottsx.web-export.json"),
      JSON.stringify(
        {
          ...demoMeta,
          wasmMode: "static-single-wasm",
          projectId,
          projectConfigSha256: configSha256,
          profile: profileName,
          mainScene,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    const remoteBaseUrl = "https://cdn.godottsx-test.com/releases/v1.2.0";
    for (const platformId of ["qq", "huawei"]) {
      const cliSummary = runExportMiniGame(tmpProj, {
        platform: platformId,
        "remote-url": remoteBaseUrl,
        silent: true,
      });
      assert.equal(cliSummary.ok, true);
      assert.equal(cliSummary.remoteAssetBaseUrl, remoteBaseUrl);
    }

    // 校验华为快游戏 RPK 与 QQ 小游戏产物：本地包已彻底剔除 godot-pack/ 与 index.pck，且产出 <outputDir>-remote-cdn/
    for (const [platformId, relOut] of [
      ["qq", "build/qqgame"],
      ["huawei", "build/huaweiquickgame"],
    ]) {
      const spec = getMiniGamePlatformSpec(platformId);
      const pkgDir = path.join(tmpProj, relOut);
      const cdnDir = `${pkgDir}-remote-cdn`;

      assert.equal(fs.existsSync(path.join(pkgDir, "godot-pack")), false, `${platformId} 远程模式下本地包不得残留 godot-pack 分包！`);
      assert.equal(fs.existsSync(path.join(pkgDir, "godot", "index.pck")), false);
      assert.equal(fs.existsSync(path.join(pkgDir, "godot", "index.bin")), false);
      assert.ok(fs.existsSync(path.join(pkgDir, "adapter", "minigame-pck-disk-cache.js")));
      assert.ok(fs.existsSync(path.join(pkgDir, "adapter", "minigame-boot-splash.js")));

      const pkgManifest = JSON.parse(fs.readFileSync(path.join(pkgDir, "godottsx.package.json"), "utf8"));
      validateCommercialManifest(pkgManifest.commercialManifest);
      assert.equal(pkgManifest.godot.mainPackPackaging, "remote");
      assert.equal(pkgManifest.commercialManifest.godot.dispatcher.sourceAudit.mainPackPackaging, "remote");
      assert.equal(pkgManifest.commercialManifest.godot.dispatcher.sourceAudit.mainPackSha256, syntheticPckSha256);

      const cdnManifest = JSON.parse(fs.readFileSync(path.join(cdnDir, "remote-assets.manifest.json"), "utf8"));
      const remoteAsset = cdnManifest.assets["godot/index.pck"];
      assert.ok(remoteAsset && remoteAsset.url.startsWith(`${remoteBaseUrl}/index.pck.`));
      const cdnPackFileBytes = fs.readFileSync(path.join(cdnDir, remoteAsset.fileName));
      assert.equal(sha256Hex(zlib.inflateRawSync(cdnPackFileBytes)), syntheticPckSha256);

      // 在 Node VM 中真实启动打包后的 game.js / main.js：首次冷启动走 CDN 下载并缓存，二次冷启动 0 网络直接命中本地磁盘缓存！
      const cdnMap = new Map([[remoteAsset.url, cdnPackFileBytes]]);
      const platformDiskDir = path.join(tmpUserDisk, platformId);
      const mockEnv = createMockMiniGameFsAndNetwork(platformDiskDir, cdnMap);

      for (const launchRound of [1, 2]) {
        const canvasProbe = createStrictWebGlCanvasProbe();
        const qgProgress = [];
        let qgCompleteCount = 0;

        function resolveLocalPkgFile(candidate) {
          const clean = String(candidate || "")
            .replace(/^internal:\/\/files\//i, "")
            .replace(/^\/+/, "")
            .replace(/^\.\//, "");
          const abs = path.join(pkgDir, clean);
          if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            return fs.readFileSync(abs);
          }
          return null;
        }

        const mergedFsManager = {
          ...mockEnv.fsManager,
          readFile(opts) {
            if (/^(?:wxfile|qqfile|internal):\/\//i.test(String(opts.filePath || ""))) {
              mockEnv.fsManager.readFile(opts);
              return;
            }
            const localBuf = resolveLocalPkgFile(opts.filePath);
            if (!localBuf) {
              if (typeof opts.fail === "function") opts.fail({ errMsg: `ENOENT:${opts.filePath}` });
              return;
            }
            const ab = localBuf.buffer.slice(localBuf.byteOffset, localBuf.byteOffset + localBuf.byteLength);
            if (typeof opts.success === "function") opts.success({ data: ab });
          },
          readFileSync(filePath, encoding) {
            if (/^(?:wxfile|qqfile|internal):\/\//i.test(String(filePath || ""))) {
              return mockEnv.fsManager.readFileSync(filePath, encoding);
            }
            const localBuf = resolveLocalPkgFile(filePath);
            if (!localBuf) throw new Error(`ENOENT:${filePath}`);
            if (encoding === "utf8" || encoding === "utf-8") return localBuf.toString("utf8");
            return localBuf.buffer.slice(localBuf.byteOffset, localBuf.byteOffset + localBuf.byteLength);
          },
        };

        const loadedSubpackages = [];
        const hostApi = {
          env: {
            USER_DATA_PATH: spec.family === "quickgame-rpk" ? "internal://files/usr" : "qqfile://usr",
          },
          getSystemInfoSync: () => ({
            platform: platformId,
            windowWidth: 1280,
            windowHeight: 720,
            screenWidth: 1280,
            screenHeight: 720,
            pixelRatio: 2,
          }),
          createCanvas: () => canvasProbe.canvas,
          setLoadingProgress: ({ progress }) => qgProgress.push(progress),
          loadingComplete: () => {
            qgCompleteCount += 1;
          },
          loadSubpackage(opts) {
            loadedSubpackages.push(opts.subpackage || opts.name);
            if (typeof opts.success === "function") opts.success({ errMsg: "loadSubpackage:ok" });
            return { onProgressUpdate() {} };
          },
          getFileSystemManager: () => mergedFsManager,
          downloadFile: mockEnv.downloadFile,
          onShow() {},
          onHide() {},
          onTouchStart() {},
          onTouchMove() {},
          onTouchEnd() {},
          onTouchCancel() {},
        };

        const gameGlobal = {};
        const sandbox = {
          console,
          Buffer,
          ArrayBuffer,
          Uint8Array,
          Int32Array,
          Float32Array,
          Float64Array,
          DataView,
          Promise,
          WeakMap,
          Map,
          Set,
          Math,
          Date,
          JSON,
          Error,
          TypeError,
          RegExp,
          Object,
          Array,
          Number,
          String,
          Boolean,
          setTimeout,
          clearTimeout,
          WebAssembly,
          GameGlobal: gameGlobal,
        };
        sandbox.globalThis = sandbox;
        sandbox[spec.apiNamespace] = hostApi;

        const entryAbs = path.join(pkgDir, spec.family === "quickgame-rpk" ? "main.js" : "game.js");
        const pkgRequire = createRequire(entryAbs);
        const modCache = new Map();

        function runVmCjs(absPath) {
          const resolved = path.resolve(absPath);
          if (modCache.has(resolved)) return modCache.get(resolved).exports;
          const rel = path.relative(pkgDir, resolved).replace(/\\/g, "/");
          if (rel === "godot/index.js") {
            const fake = { exports: {} };
            modCache.set(resolved, fake);
            sandbox.Engine = function MockGodotEngine() {
              this.startGame = async function () {
                const resp = await sandbox.fetch("godot/index.pck");
                assert.equal(resp.status, 200);
                const ab = await resp.arrayBuffer();
                assert.equal(sha256Hex(Buffer.from(ab)), syntheticPckSha256);

                const wasmMem = new WebAssembly.Memory({ initial: 4 });
                gameGlobal.__godottsxGodotModule = {
                  wasmMemory: wasmMem,
                  HEAPU8: new Uint8Array(wasmMem.buffer),
                  __godottsxStaticWasmExports: {
                    godottsx_typed_abi_version: () => 2,
                    godottsx_typed_abi_capabilities: () => 0xfff,
                    godottsx_typed_abi_runtime_id: () => 202,
                    godottsx_typed_abi_alloc: () => 1024,
                    godottsx_typed_abi_free: () => {},
                    godottsx_typed_abi_dispatch_v2: () => 0,
                    godottsx_typed_abi_resume_v2: () => 0,
                    godottsx_typed_abi_discard_v2: () => {},
                    godottsx_typed_container_batch_read: () => 0,
                    godottsx_typed_container_batch_write: () => 0,
                  },
                };
              };
            };
            return fake.exports;
          }
          const src = fs.readFileSync(resolved, "utf8");
          const m = { id: resolved, filename: resolved, exports: {} };
          modCache.set(resolved, m);
          const dir = path.dirname(resolved);
          const localReq = req => {
            if (req.startsWith(".") || req.startsWith("/")) {
              let cand = path.resolve(dir, req);
              if (!fs.existsSync(cand) && fs.existsSync(`${cand}.js`)) cand = `${cand}.js`;
              else if (fs.existsSync(cand) && fs.statSync(cand).isDirectory()) cand = path.join(cand, "index.js");
              return runVmCjs(cand);
            }
            return pkgRequire(req);
          };
          const fn = vm.runInNewContext(
            `(function(exports, require, module, __filename, __dirname) { ${src}\n})`,
            sandbox,
            { filename: resolved },
          );
          fn(m.exports, localReq, m, resolved, dir);
          return m.exports;
        }

        runVmCjs(entryAbs);
        await sandbox.__godottsxGodotStartPromise;

        assert.deepEqual(
          loadedSubpackages.sort(),
          ["godot", "godottsx-resources"],
          `${platformId} 远程 PCK 模式只应加载 godot 与 godottsx-resources 两个代码分包。`,
        );
        assert.equal(canvasProbe.getContext2dCalls(), 0, `${platformId} 启动全程不得触碰 Canvas 2D 上下文。`);
        assert.equal(canvasProbe.isScissorEnabled(), false);
        assert.equal(qgCompleteCount, 1);
        assert.equal(qgProgress[qgProgress.length - 1], 100);
        assert.equal(sandbox.__godottsxBootProgressState.completed, true);

        if (launchRound === 1) {
          assert.equal(sandbox.__godottsxLastPckLoadSource, "cdn-downloaded-and-cached");
          assert.equal(mockEnv.stats.downloadCalls, 1);
        } else {
          assert.equal(sandbox.__godottsxLastPckLoadSource, "disk-cache-hit");
          assert.equal(mockEnv.stats.downloadCalls, 1, `${platformId} 第二次启动必须 0 网络直读磁盘缓存！`);
        }
      }
    }
  } finally {
    fs.rmSync(tmpProj, { recursive: true, force: true });
    fs.rmSync(tmpUserDisk, { recursive: true, force: true });
  }
}

async function main() {
  const startedAt = Date.now();
  await testSplashAndDiskCacheUnit();
  await testEndToEndRemotePackagingAndBoot();
  console.log(
    `[PASS] 13 平台远程 CDN PCK 磁盘缓存、版本/LRU 淘汰、ENOSPC 降级与零 2D 污染首屏进度条回归测试全部通过 (${Date.now() - startedAt} ms)`,
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
