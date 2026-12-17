#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..");
const { ALL_MINIGAME_PLATFORMS, getMiniGamePlatformSpec } = require("../mini-game-host/shared-sdk/platform-registry.js");
const {
  compileProjectMinigameHotUpdateJse,
} = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");
const {
  instantiateUniversalHotUpdateVm,
  bootOrRollbackMiniGameHotUpdate,
} = require("../mini-game-host/platforms/universal-hotupdate-runtime.js");
const {
  MiniGameDualHotUpdateVm,
  createStandaloneWasmImports,
} = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function createVirtualHostEnvironment(backingDir, spec, remoteFilesMap, rawHotUpdateWasmBytes) {
  let tmpCounter = 0;

  function toHostPath(vpath) {
    const cleaned = String(vpath || "")
      .replace(/^internal:\/\/files\/?/i, "")
      .replace(/^https?:\/\/usr\/?/i, "")
      .replace(/^[a-z0-9_+-]+file:\/\/usr\/?/i, "")
      .replace(/^\/+/, "")
      .replace(/^\.\//, "");
    if (cleaned === "wasm/godottsx_hotupdate_vm.wasm") {
      const pkgWasm = path.join(backingDir, "__pkg_wasm", "godottsx_hotupdate_vm.wasm");
      return pkgWasm;
    }
    return path.join(backingDir, "usr", cleaned);
  }

  // 预置包内未压缩 .wasm 供硬件快游戏 (.rpk) ArrayBuffer 模式回退读取
  const pkgWasmPath = path.join(backingDir, "__pkg_wasm", "godottsx_hotupdate_vm.wasm");
  fs.mkdirSync(path.dirname(pkgWasmPath), { recursive: true });
  fs.writeFileSync(pkgWasmPath, rawHotUpdateWasmBytes);

  const fsManager = {
    accessSync(p) {
      if (!fs.existsSync(toHostPath(p))) {
        throw new Error(`ENOENT: ${p}`);
      }
    },
    mkdirSync(p, recursive) {
      fs.mkdirSync(toHostPath(p), { recursive: Boolean(recursive) });
    },
    renameSync(src, dst) {
      const s = toHostPath(src);
      const d = toHostPath(dst);
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.renameSync(s, d);
    },
    unlinkSync(p) {
      const abs = toHostPath(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    },
    writeFileSync(p, data, encoding) {
      const abs = toHostPath(p);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      if (encoding === "utf8" || encoding === "utf-8" || typeof data === "string") {
        fs.writeFileSync(abs, String(data), "utf8");
      } else {
        const buf = Buffer.isBuffer(data)
          ? data
          : data instanceof ArrayBuffer
            ? Buffer.from(data)
            : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        fs.writeFileSync(abs, buf);
      }
    },
    readFileSync(p, encoding) {
      const abs = toHostPath(p);
      if (!fs.existsSync(abs)) {
        throw new Error(`ENOENT: ${p}`);
      }
      if (encoding === "utf8" || encoding === "utf-8") {
        const txt = fs.readFileSync(abs, "utf8");
        // 模拟支付宝/淘宝返回 { data } 包装对象的容器差异
        return spec.objectStorageArgs ? { data: txt } : txt;
      }
      const b = fs.readFileSync(abs);
      const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      return spec.objectStorageArgs ? { data: ab } : ab;
    },
    readFile(opts) {
      const abs = toHostPath(opts.filePath);
      if (!fs.existsSync(abs)) {
        if (typeof opts.fail === "function") opts.fail({ errMsg: `ENOENT:${opts.filePath}` });
        return;
      }
      const b = fs.readFileSync(abs);
      const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      if (typeof opts.success === "function") opts.success({ data: ab });
    },
  };

  const api = {
    // 故意在部分快游戏/支付宝平台上省略 env.USER_DATA_PATH 以测试默认路径推导
    env:
      spec.family === "quickgame-rpk" || spec.id === "alipay"
        ? {}
        : { USER_DATA_PATH: `${spec.apiNamespace}file://usr` },
    getFileSystemManager: () => fsManager,
  };

  if (spec.objectStorageArgs) {
    // 模拟支付宝/淘宝 httpRequest 下载通道
    api.httpRequest = function (opts) {
      const payload = remoteFilesMap.get(opts.url);
      if (!payload) {
        if (typeof opts.fail === "function") opts.fail({ errorMessage: `404:${opts.url}` });
        return;
      }
      const ab = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
      if (typeof opts.success === "function") opts.success({ status: 200, data: ab });
    };
  } else {
    // 标准 downloadFile + onProgressUpdate 流式下载通道
    api.downloadFile = function (opts) {
      let progCb = null;
      const task = {
        onProgressUpdate(cb) {
          progCb = cb;
        },
      };
      setImmediate(() => {
        const payload = remoteFilesMap.get(opts.url);
        if (!payload) {
          if (typeof opts.fail === "function") opts.fail({ errMsg: `404:${opts.url}` });
          return;
        }
        if (progCb) {
          progCb({ totalBytesWritten: Math.floor(payload.length / 2), totalBytesExpectedToWrite: payload.length });
          progCb({ totalBytesWritten: payload.length, totalBytesExpectedToWrite: payload.length });
        }
        tmpCounter += 1;
        const vTmp = `${spec.apiNamespace}file://usr/__dl_tmp_${tmpCounter}.bin`;
        fsManager.writeFileSync(vTmp, payload);
        if (typeof opts.success === "function") {
          opts.success({ statusCode: 200, tempFilePath: vTmp });
        }
      });
      return task;
    };
  }

  const hostRoot = { GameGlobal: {} };
  if (spec.id === "huawei") {
    hostRoot.hbs = api;
  } else if (spec.id === "kuaishou") {
    hostRoot.kwaigame = api;
  } else {
    hostRoot[spec.apiNamespace] = api;
  }
  hostRoot.__godottsxActivePlatformSpec = spec;

  // 在非快游戏平台上挂载各自专属的 *WebAssembly（如 QQWebAssembly / MYWebAssembly / MTWebAssembly 等）
  const customWasmGlobal = (spec.wasmGlobals || []).find(g => g !== "WebAssembly");
  if (customWasmGlobal && spec.family !== "quickgame-rpk") {
    hostRoot[customWasmGlobal] = {
      instantiate(_pkgPath, imports) {
        return WebAssembly.instantiate(rawHotUpdateWasmBytes, imports);
      },
    };
  }

  return { hostRoot, fsManager };
}

function buildHotUpdateFixtureVersion(tmpProjDir, masterKey32, version, multiplier, poisonThrow = false) {
  fs.mkdirSync(path.join(tmpProjDir, "node_modules", "math-vendor"), { recursive: true });
  fs.writeFileSync(
    path.join(tmpProjDir, "node_modules", "math-vendor", "package.json"),
    JSON.stringify({ name: "math-vendor", main: "index.js" }),
    "utf8",
  );
  fs.writeFileSync(
    path.join(tmpProjDir, "node_modules", "math-vendor", "index.js"),
    "exports.baseBonus = function(x) { return x + 100; };\n",
    "utf8",
  );
  fs.mkdirSync(path.join(tmpProjDir, "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(tmpProjDir, "scripts", "entry.ts"),
    [
      'import { baseBonus } from "math-vendor";',
      poisonThrow ? 'throw new Error("POISONED_PATCH_BOOT_CRASH");' : "",
      `export function computeDamage(raw: number): number { return baseBonus(raw) * ${multiplier}; }`,
      "",
    ].join("\n"),
    "utf8",
  );
  return compileProjectMinigameHotUpdateJse({
    repoRoot: root,
    projectDir: tmpProjDir,
    masterKey32,
    version,
    enforceFastContract: false,
    splitVendor: true,
  });
}

async function main() {
  const startedAt = Date.now();
  const hotUpdateEsm = await import("../dist/js-core/hot-update.js");
  const { HotUpdateManager, computeSha256Hex } = hotUpdateEsm;

  // 校验纯 TS SHA-256 与 Node OpenSSL SHA-256 完全一致
  for (const sample of ["", "abc", "GodotTSX-13-Platform-HotUpdate-SHA256-Test-Payload-2026!"]) {
    const bytes = new Uint8Array(Buffer.from(sample, "utf8"));
    assert.equal(computeSha256Hex(bytes), sha256Hex(Buffer.from(sample, "utf8")));
  }

  const vmBrPath = path.join(root, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm.br");
  assert.ok(fs.existsSync(vmBrPath), `缺少预编译小游戏双核热更虚拟机：${vmBrPath}`);
  const rawHotUpdateWasmBytes = zlib.brotliDecompressSync(fs.readFileSync(vmBrPath));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-13p-hotupdate-"));
  try {
    const masterKey = crypto.createHash("sha256").update("godottsx-13p-hotupdate-key").digest();
    const fixtureProj = path.join(tmpRoot, "fixture-proj");
    const v1Bundle = buildHotUpdateFixtureVersion(fixtureProj, masterKey, "1.1.0", 2, false);
    const v2Bundle = buildHotUpdateFixtureVersion(fixtureProj, masterKey, "1.2.0", 3, false);
    const v3PoisonBundle = buildHotUpdateFixtureVersion(fixtureProj, masterKey, "1.3.0", 9, true);

    assert.equal(
      v1Bundle.vendorSplit.vendorContentId,
      v2Bundle.vendorSplit.vendorContentId,
      "第三方 npm 依赖未变时 vendorContentId 必须保持恒定。",
    );

    const baseUrl = "https://hotupdate.godottsx-test.com";
    const remoteFiles = new Map();

    function registerRemoteRelease(ver, bundle) {
      const vendorUrl = `${baseUrl}/${ver}/godottsx.vendor.jse`;
      const logicUrl = `${baseUrl}/${ver}/godottsx.logic.jse`;
      const manifestUrl = `${baseUrl}/${ver}/manifest.json`;
      const vendorBuf = bundle.vendorSplit.vendorJseBuffer;
      const logicBuf = bundle.vendorSplit.logicJseBuffer;
      const manifest = {
        version: ver,
        vendorUrl,
        vendorContentId: bundle.vendorSplit.vendorContentId,
        vendorSha256: sha256Hex(vendorBuf),
        vendorBytes: vendorBuf.length,
        logicUrl,
        logicSha256: bundle.vendorSplit.logicSha256,
        logicBytes: logicBuf.length,
      };
      remoteFiles.set(vendorUrl, vendorBuf);
      remoteFiles.set(logicUrl, logicBuf);
      remoteFiles.set(manifestUrl, Buffer.from(JSON.stringify(manifest), "utf8"));
      return { manifestUrl, manifest, vendorBuf, logicBuf };
    }

    const relV1 = registerRemoteRelease("1.1.0", v1Bundle);
    const relV2 = registerRemoteRelease("1.2.0", v2Bundle);
    const relV3Poison = registerRemoteRelease("1.3.0", v3PoisonBundle);

    // 构造篡改了 1 字节的损坏发布清单用于验证 SHA-256 原子拦截
    const tamperedLogicBuf = Buffer.from(v2Bundle.vendorSplit.logicJseBuffer);
    tamperedLogicBuf[tamperedLogicBuf.length - 8] ^= 0xff;
    const tamperedLogicUrl = `${baseUrl}/1.2.9-bad/godottsx.logic.jse`;
    const tamperedManifestUrl = `${baseUrl}/1.2.9-bad/manifest.json`;
    remoteFiles.set(tamperedLogicUrl, tamperedLogicBuf);
    remoteFiles.set(
      tamperedManifestUrl,
      Buffer.from(
        JSON.stringify({
          version: "1.2.9-bad",
          vendorUrl: relV2.manifest.vendorUrl,
          vendorContentId: relV2.manifest.vendorContentId,
          vendorSha256: relV2.manifest.vendorSha256,
          vendorBytes: relV2.manifest.vendorBytes,
          logicUrl: tamperedLogicUrl,
          logicSha256: relV2.manifest.logicSha256, // 期望正常哈希，但实际字节已篡改
          logicBytes: tamperedLogicBuf.length,
        }),
        "utf8",
      ),
    );

    assert.equal(ALL_MINIGAME_PLATFORMS.length, 13);

    // 1. 全量遍历全部 13 大国内小游戏与硬件快游戏平台：验证默认宿主探测、默认下载器、vendor+logic 分离落盘与双核 Wasm 虚拟机真实执行！
    for (const platformId of ALL_MINIGAME_PLATFORMS) {
      const spec = getMiniGamePlatformSpec(platformId);
      const platformBackingDir = path.join(tmpRoot, `host-${platformId}`);
      const { hostRoot } = createVirtualHostEnvironment(
        platformBackingDir,
        spec,
        remoteFiles,
        rawHotUpdateWasmBytes,
      );

      const manager = new HotUpdateManager(undefined, hostRoot);
      const upd1 = await manager.checkAndUpdate({ manifestUrl: relV1.manifestUrl });
      assert.equal(upd1.updated, true, `${platformId} v1.1.0 热更应成功激活`);
      assert.equal(upd1.activeSlot, "slot_a");
      assert.equal(upd1.skippedCachedVendor, false);

      const mounted1 = await bootOrRollbackMiniGameHotUpdate({
        root: hostRoot,
        manager,
        masterKeyBytes: masterKey,
        entryHint: "scripts/entry.js",
      });
      assert.equal(mounted1.status, "mounted", `${platformId} 双核热更 VM 挂载失败`);
      assert.equal(mounted1.activeVersion, "1.1.0");
      // (25 + 100) * 2 = 250
      const dmgV1 = mounted1.vm.callModuleExport("scripts/entry.js", "computeDamage", [25]);
      assert.equal(dmgV1, 250, `${platformId} 热更 v1.1.0 函数返回值不正确`);
      mounted1.vm.dispose();

      // 在代表性平台（QQ 小游戏 + 支付宝小游戏 + 华为快游戏 RPK）上继续完整走完：
      // (a) v1.2.0 零流量复用 vendor.jse；(b) SHA-256 篡改包原子拦截；(c) v1.3.0 毒补丁崩溃自动回滚回 v1.2.0！
      if (platformId === "qq" || platformId === "alipay" || platformId === "huawei") {
        const upd2 = await manager.checkAndUpdate({ manifestUrl: relV2.manifestUrl });
        assert.equal(upd2.updated, true);
        assert.equal(upd2.activeSlot, "slot_b");
        assert.equal(upd2.skippedCachedVendor, true, `${platformId} 升级 v1.2.0 时必须零流量复用本地 shared/vendor.jse！`);
        assert.ok(upd2.savedVendorBytes > 0);

        // SHA-256 校验失败必须在改写 state.json 之前原子抛错，确保当前 v1.2.0 毫发无损
        await assert.rejects(
          () => manager.checkAndUpdate({ manifestUrl: tamperedManifestUrl }),
          /SHA-256 完整性校验失败/,
        );
        assert.equal(manager.getState().currentVersion, "1.2.0");
        assert.equal(manager.getState().activeSlot, "slot_b");

        // 推送含有启动期崩溃异常的毒补丁 v1.3.0（写入 slot_a，fallbackSlot 为 slot_b v1.2.0）
        const upd3 = await manager.checkAndUpdate({ manifestUrl: relV3Poison.manifestUrl });
        assert.equal(upd3.activeSlot, "slot_a");
        assert.equal(manager.getState().currentVersion, "1.3.0");
        assert.equal(manager.getState().fallbackSlot, "slot_b");
        assert.equal(manager.getState().fallbackVersion, "1.2.0");

        // 下次游戏启动：v1.3.0 入口抛出 POISONED_PATCH_BOOT_CRASH -> 自动无感回滚至 slot_b (v1.2.0) 并正常执行！
        const recovered = await bootOrRollbackMiniGameHotUpdate({
          root: hostRoot,
          manager,
          masterKeyBytes: masterKey,
          entryHint: "scripts/entry.js",
        });
        assert.equal(recovered.rolledBack, true, `${platformId} 遇到毒补丁崩溃时必须自动触发防变砖回滚！`);
        assert.equal(recovered.status, "rolled-back-to-fallback-slot");
        assert.equal(recovered.activeVersion, "1.2.0");
        assert.equal(recovered.activeSlot, "slot_b");
        assert.equal(manager.getState().currentVersion, "1.2.0");
        // (25 + 100) * 3 = 375
        const dmgRecovered = recovered.vm.callModuleExport("scripts/entry.js", "computeDamage", [25]);
        assert.equal(dmgRecovered, 375, `${platformId} 回滚到 v1.2.0 后业务逻辑必须 100% 正常恢复运行！`);
        recovered.vm.dispose();
      }
    }

    // 额外验证 instantiateUniversalHotUpdateVm 支持显式 WebAssembly.Module
    const explicitModVm = await instantiateUniversalHotUpdateVm({
      wasmSource: new WebAssembly.Module(rawHotUpdateWasmBytes),
    });
    explicitModVm.dispose();

    // 2. §2 P1 同址静态单 WASM 宿主、零独立 .wasm 加载、Emscripten ASSERTIONS 防误触、
    //    商业保护（错密钥/篡改密文/明文拒绝）与毒补丁自动回滚回归验证
    {
      let colocInstRef = null;
      const colocImports = createStandaloneWasmImports(() => (colocInstRef ? colocInstRef.exports.memory : null));
      const colocRes = await WebAssembly.instantiate(rawHotUpdateWasmBytes, colocImports);
      colocInstRef = colocRes.instance;
      if (typeof colocInstRef.exports._initialize === "function") {
        colocInstRef.exports._initialize();
      }

      // 构造模拟静态单 WASM Emscripten 模块：
      // - __godottsxStaticWasmExports 暴露 `_jb_hu_*`（与静态链接 EXPORTED_FUNCTIONS 命名一致）
      // - wasmExports / asm / memory 定义与 Emscripten `-sASSERTIONS=1` 一致的抛错 trap getter
      const prefixedExports = { memory: colocInstRef.exports.memory };
      for (const [k, v] of Object.entries(colocInstRef.exports)) {
        if (typeof v === "function") {
          prefixedExports[`_${k}`] = v;
        }
      }
      const mockColocatedModule = {
        __godottsxStaticWasmExports: prefixedExports,
        wasmMemory: colocInstRef.exports.memory,
      };
      for (const trapProp of ["wasmExports", "asm", "memory"]) {
        Object.defineProperty(mockColocatedModule, trapProp, {
          configurable: true,
          enumerable: true,
          get() {
            throw new Error(`Aborted('${trapProp}' was not exported on Emscripten module)`);
          },
        });
      }

      assert.equal(MiniGameDualHotUpdateVm.hasColocatedExports(mockColocatedModule), true);

      let standaloneInstantiateCalls = 0;
      const colocPlatforms = ["wechat", "douyin", "qq", "alipay", "h5"];
      for (const tag of colocPlatforms) {
        const colocBackingDir = path.join(tmpRoot, `coloc-${tag}`);
        let hostRoot;
        if (tag === "h5") {
          // 模拟 Web H5 静态单 WASM 宿主：仅挂载 __godottsxGodotWasmModule，无任何 *WebAssembly 扩展全局
          const spec = getMiniGamePlatformSpec("wechat");
          const env = createVirtualHostEnvironment(colocBackingDir, spec, remoteFiles, rawHotUpdateWasmBytes);
          hostRoot = env.hostRoot;
          delete hostRoot.WXWebAssembly;
          hostRoot.__godottsxGodotWasmModule = mockColocatedModule;
        } else {
          const spec = getMiniGamePlatformSpec(tag);
          const env = createVirtualHostEnvironment(colocBackingDir, spec, remoteFiles, rawHotUpdateWasmBytes);
          hostRoot = env.hostRoot;
          // 删除包内独立 .wasm 并下毒 *WebAssembly.instantiate，证明绝对不会触碰独立 VM！
          fs.rmSync(path.join(colocBackingDir, "__pkg_wasm"), { recursive: true, force: true });
          const customGlobal = (spec.wasmGlobals || []).find(g => g !== "WebAssembly");
          if (customGlobal) {
            hostRoot[customGlobal] = {
              instantiate() {
                standaloneInstantiateCalls += 1;
                throw new Error(`COLOCATED_VIOLATION: ${tag} 不应再调用 ${customGlobal}.instantiate 加载独立 VM！`);
              },
            };
          }
          hostRoot.GameGlobal.__godottsxGodotModule = mockColocatedModule;
        }

        // (a) MiniGameDualHotUpdateVm.instantiate 自动识别同址内核且不触发 ASSERTIONS trap
        const directVm = await MiniGameDualHotUpdateVm.instantiate({ root: hostRoot });
        assert.equal(directVm.isColocated(), true, `${tag} 必须复用同址单 WASM 内核`);
        assert.equal(directVm.exports.memory.buffer, colocInstRef.exports.memory.buffer);

        // (b) 商业保护验证：错密钥、篡改密文、明文 JS 在同址内核上必须全部拒绝
        const wrongKey = crypto.createHash("sha256").update("wrong-colocated-key").digest();
        directVm.setMasterKey(wrongKey);
        assert.throws(
          () => directVm.loadJseBundle(v1Bundle.vendorSplit.logicJseBuffer, "scripts/entry.js"),
          /失败|鉴权|解密|code=/i,
          `${tag} 同址内核必须拒绝错误主密钥`,
        );
        directVm.setMasterKey(masterKey);
        const tamperedCipher = Buffer.from(v1Bundle.vendorSplit.logicJseBuffer);
        tamperedCipher[tamperedCipher.length - 4] ^= 0x5a;
        assert.throws(
          () => directVm.loadJseBundle(tamperedCipher, "scripts/entry.js"),
          /失败|鉴权|解密|code=/i,
          `${tag} 同址内核必须拒绝被篡改的 .jse v2 密文/标签`,
        );
        assert.throws(
          () => directVm.loadJseBundle(Buffer.from("exports.computeDamage = () => 999;\n", "utf8"), "scripts/entry.js"),
          /失败|鉴权|解密|code=/i,
          `${tag} 同址内核必须拒绝未加密明文 JS`,
        );
        directVm.dispose();

        // (c) 完整热更新挂载 -> 增量复用 vendor -> 毒补丁崩溃自动回滚全链路均运行在同址单 WASM 上
        const manager = new HotUpdateManager(undefined, hostRoot);
        const u1 = await manager.checkAndUpdate({ manifestUrl: relV1.manifestUrl });
        assert.equal(u1.updated, true);
        const m1 = await bootOrRollbackMiniGameHotUpdate({
          root: hostRoot,
          manager,
          masterKeyBytes: masterKey,
          entryHint: "scripts/entry.js",
        });
        assert.equal(m1.status, "mounted");
        assert.equal(m1.vm.isColocated(), true);
        assert.equal(m1.vm.callModuleExport("scripts/entry.js", "computeDamage", [25]), 250);
        m1.vm.dispose();

        const u2 = await manager.checkAndUpdate({ manifestUrl: relV2.manifestUrl });
        assert.equal(u2.skippedCachedVendor, true);
        const u3 = await manager.checkAndUpdate({ manifestUrl: relV3Poison.manifestUrl });
        assert.equal(u3.activeSlot, "slot_a");

        const rec = await bootOrRollbackMiniGameHotUpdate({
          root: hostRoot,
          manager,
          masterKeyBytes: masterKey,
          entryHint: "scripts/entry.js",
        });
        assert.equal(rec.rolledBack, true, `${tag} 同址内核遇到毒补丁必须自动回滚`);
        assert.equal(rec.status, "rolled-back-to-fallback-slot");
        assert.equal(rec.activeVersion, "1.2.0");
        assert.equal(rec.vm.isColocated(), true, `${tag} 回滚后仍必须运行在同一同址单 WASM 内核上`);
        assert.equal(rec.vm.callModuleExport("scripts/entry.js", "computeDamage", [25]), 375);
        rec.vm.dispose();
      }
      assert.equal(standaloneInstantiateCalls, 0, "同址宿主全程不得触发任何独立 VM 加载");
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log(
    `[PASS] 国内全部 13 大平台双核热更新包 (vendor.jse + logic.jse) 原子落盘、SHA-256 防篡改与毒补丁崩溃自动回滚验证全部通过 (${Date.now() - startedAt} ms)`,
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
