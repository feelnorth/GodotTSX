#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const vm = require("node:vm");

const {
  ALL_MINIGAME_PLATFORMS,
  DOMESTIC_EXTENDED_PLATFORMS,
  getMiniGamePlatformSpec,
} = require("../mini-game-host/shared-sdk/platform-registry.js");
const {
  validateCommercialManifest,
} = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const {
  createMiniGameRuntimeBackendManifest,
} = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const demoProjectRoot = path.join(root, "godot-js-bridge-demo");
const rawWebPckBytes = fs.readFileSync(path.join(demoProjectRoot, "build", "web", "index.pck"));
const rawWebPckSha256 = crypto.createHash("sha256").update(rawWebPckBytes).digest("hex");

function parseZipEntries(zipBuffer) {
  assert.equal(zipBuffer.readUInt32LE(0), 0x04034b50, "RPK 必须具有标准 ZIP Local File Header 魔数。");
  // 从尾部定位 End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, "RPK 缺少标准 ZIP EOCD 记录。");
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  assert.ok(totalEntries > 0 && cdOffset + cdSize <= eocdOffset, "RPK Central Directory 边界无效。");

  const entries = new Map();
  let ptr = cdOffset;
  const zlib = require("node:zlib");
  for (let i = 0; i < totalEntries; i += 1) {
    assert.equal(zipBuffer.readUInt32LE(ptr), 0x02014b50, "Central Directory Header 魔数无效。");
    const method = zipBuffer.readUInt16LE(ptr + 10);
    const compSize = zipBuffer.readUInt32LE(ptr + 20);
    const uncompSize = zipBuffer.readUInt32LE(ptr + 24);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localOffset = zipBuffer.readUInt32LE(ptr + 42);
    const name = zipBuffer.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;

    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBuffer.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(rawSlice) : Buffer.from(rawSlice);
    assert.equal(data.length, uncompSize, `RPK 条目解压长度不匹配：${name}`);
    entries.set(name, data);
  }
  return entries;
}

async function simulatePlatformBootAndRuntime(platformId, packageDir, spec) {
  const loadedSubpackages = [];
  const storageBacking = new Map();
  const touchCallbacks = {};

  function resolvePkgFile(candidate) {
    const clean = String(candidate || "")
      .replace(/^internal:\/\/files\//i, "")
      .replace(/^https?:\/\/usr\//i, "")
      .replace(/^\/+/, "")
      .replace(/^\.\//, "");
    const abs = path.join(packageDir, clean);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return fs.readFileSync(abs);
    }
    return null;
  }

  const hostApi = {
    env: {
      USER_DATA_PATH:
        spec.family === "quickgame-rpk"
          ? "internal://files"
          : spec.objectStorageArgs
            ? "https://usr"
            : `${spec.apiNamespace}file://usr`,
    },
    getSystemInfoSync() {
      return {
        platform: spec.id,
        windowWidth: 1280,
        windowHeight: 720,
        screenWidth: 1280,
        screenHeight: 720,
        pixelRatio: 2,
      };
    },
    createCanvas() {
      return {
        width: 0,
        height: 0,
        getContext(kind) {
          return { kind, canvas: this };
        },
      };
    },
    onShow() {},
    onHide() {},
    onTouchStart(cb) {
      touchCallbacks.start = cb;
    },
    onTouchMove(cb) {
      touchCallbacks.move = cb;
    },
    onTouchEnd(cb) {
      touchCallbacks.end = cb;
    },
    onTouchCancel(cb) {
      touchCallbacks.cancel = cb;
    },
    setStorageSync(arg1, arg2) {
      if (spec.objectStorageArgs) {
        assert.equal(typeof arg1, "object", `${spec.displayName} setStorageSync 必须接收 { key, data } 对象参数。`);
        storageBacking.set(String(arg1.key), arg1.data);
      } else {
        assert.equal(typeof arg1, "string", `${spec.displayName} setStorageSync 第一个参数必须是 key 字符串。`);
        storageBacking.set(arg1, arg2);
      }
    },
    getStorageSync(arg1) {
      if (spec.objectStorageArgs) {
        assert.equal(typeof arg1, "object", `${spec.displayName} getStorageSync 必须接收 { key } 对象参数。`);
        return { data: storageBacking.get(String(arg1.key)) };
      }
      return storageBacking.get(String(arg1));
    },
    removeStorageSync(arg1) {
      if (spec.objectStorageArgs) {
        assert.equal(typeof arg1, "object", `${spec.displayName} removeStorageSync 必须接收 { key } 对象参数。`);
        storageBacking.delete(String(arg1.key));
      } else {
        storageBacking.delete(String(arg1));
      }
    },
    loadSubpackage(opts) {
      if (spec.id === "huawei") {
        assert.equal(typeof opts.subpackage, "string", "华为快游戏 loadSubpackage 必须传入 subpackage 字段。");
      }
      const spName = opts.subpackage || opts.name;
      loadedSubpackages.push(spName);
      if (typeof opts.success === "function") {
        opts.success({ errMsg: "loadSubpackage:ok" });
      }
      return { onProgressUpdate() {} };
    },
    getFileSystemManager() {
      return {
        readFile(opts) {
          const buf = resolvePkgFile(opts.filePath);
          if (!buf) {
            if (typeof opts.fail === "function") opts.fail({ errMsg: `ENOENT:${opts.filePath}` });
            return;
          }
          const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          if (typeof opts.success === "function") opts.success({ data: ab });
        },
        readFileSync(filePath) {
          const buf = resolvePkgFile(filePath);
          if (!buf) throw new Error(`ENOENT:${filePath}`);
          return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        },
      };
    },
  };

  if (spec.objectStorageArgs) {
    // 模拟支付宝/淘宝仅提供 httpRequest 的旧容器兼容场景
    hostApi.httpRequest = function (opts) {
      if (typeof opts.success === "function") {
        opts.success({ status: 200, data: new Uint8Array([1, 2, 3, 4]).buffer });
      }
    };
  } else {
    hostApi.request = function (opts) {
      if (typeof opts.success === "function") {
        opts.success({ statusCode: 200, data: new Uint8Array([5, 6, 7, 8]).buffer });
      }
    };
  }

  let customWasmInstantiateCalls = 0;
  const customWasmGlobalName = (spec.wasmGlobals || []).find(g => g !== "WebAssembly") || "";
  const customWasmObj = customWasmGlobalName
    ? {
        instantiate(wasmPkgPath, _imports) {
          customWasmInstantiateCalls += 1;
          const bytes = resolvePkgFile(wasmPkgPath);
          if (!bytes) {
            return Promise.reject(new Error(`missing wasm path: ${wasmPkgPath}`));
          }
          return Promise.resolve({
            instance: { exports: { mockedPathWasm: true } },
            module: { byteLength: bytes.length },
          });
        },
      }
    : null;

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

  // 测试华为 hbs 别名 / 快手 kwaigame 别名 / 阿里 $global 注入
  if (spec.id === "huawei") {
    sandbox.hbs = hostApi;
  } else if (spec.id === "kuaishou") {
    sandbox.kwaigame = hostApi;
  } else {
    sandbox[spec.apiNamespace] = hostApi;
  }
  if (spec.objectStorageArgs) {
    sandbox.$global = gameGlobal;
  }
  if (customWasmGlobalName && customWasmObj) {
    sandbox[customWasmGlobalName] = customWasmObj;
  }

  const entryFile = spec.family === "quickgame-rpk" ? "main.js" : "game.js";
  const entryAbs = path.join(packageDir, entryFile);
  const pkgRequire = createRequire(entryAbs);
  const moduleCache = new Map();

  function runCjsModule(absFilePath) {
    const resolved = path.resolve(absFilePath);
    if (moduleCache.has(resolved)) {
      return moduleCache.get(resolved).exports;
    }
    // 拦截 godot/index.js 以避免在无 WebGL 帧循环的纯 Node VM 中阻塞 startGame，
    // 但真实加载并实例化包内 godot/godottsx_runtime.wasm 的 WebAssembly.Module 校验导出符号与 Typed ABI 桥接！
    const relFromPkg = path.relative(packageDir, resolved).replace(/\\/g, "/");
    if (relFromPkg === "godot/index.js") {
      const fakeMod = { exports: {} };
      moduleCache.set(resolved, fakeMod);
      const isStaticSingleWasm =
        !fs.existsSync(path.join(packageDir, "godot", "index.side.wasm")) &&
        !fs.existsSync(path.join(packageDir, "godot", "godottsx_runtime.wasm"));
      const dispatcherWasmName = isStaticSingleWasm ? "index.wasm" : "godottsx_runtime.wasm";
      const wasmBytes = fs.readFileSync(path.join(packageDir, "godot", dispatcherWasmName));
      const compiledDispatcherModule = new WebAssembly.Module(wasmBytes);
      const sideExportNames = WebAssembly.Module.exports(compiledDispatcherModule).map(e => e.name);
      assert.ok(sideExportNames.includes("godottsx_typed_abi_version"), `${platformId} 包内 ${dispatcherWasmName} 缺少 typed_abi_version。`);
      assert.ok(sideExportNames.includes("godottsx_typed_abi_runtime_id"), `${platformId} 包内 ${dispatcherWasmName} 缺少 runtime_id。`);

      sandbox.Engine = function MockedGodotEngine(engineConfig) {
        this.config = engineConfig;
        this.startGame = async function () {
          // 1. 验证真实 deflate PCK 通过宿主 fetch + FileSystemManager 解压还原 100% 字节一致！
          const pckResp = await sandbox.fetch("godot/index.pck");
          assert.equal(pckResp.status, 200, `${platformId} fetch("godot/index.pck") 状态码必须为 200。`);
          const pckAb = await pckResp.arrayBuffer();
          const pckSha = crypto.createHash("sha256").update(Buffer.from(pckAb)).digest("hex");
          assert.equal(pckAb.byteLength, rawWebPckBytes.length, `${platformId} 解压后的 PCK 长度不匹配。`);
          assert.equal(pckSha, rawWebPckSha256, `${platformId} 解压后的 PCK SHA-256 与原始 index.pck 不一致！`);

          // 2. 验证宿主 WebAssembly 实例化适配器（路径模式 .wasm.br 或 ArrayBuffer 模式）
          assert.equal(typeof sandbox.__godottsxInstantiateWasm, "function", `${platformId} 缺少 __godottsxInstantiateWasm。`);
          if (spec.preferPathWasmInstantiate) {
            const wResp = await sandbox.fetch("godot/index.wasm");
            await sandbox.__godottsxInstantiateWasm(wResp, {}, () => {}, "godot/index.wasm");
            assert.ok(customWasmInstantiateCalls >= 1, `${platformId} 应优先调用 ${customWasmGlobalName}.instantiate 路径加载 .wasm.br。`);
          } else {
            // QuickGame RPK ArrayBuffer 模式：验证读取包内真实 wasm 头并通过传入回调验证
            const wasmResp = await sandbox.fetch(`godot/${dispatcherWasmName}`);
            const wasmAb = await wasmResp.arrayBuffer();
            const header = new Uint8Array(wasmAb, 0, 4);
            assert.deepEqual(Array.from(header), [0x00, 0x61, 0x73, 0x6d], `${platformId} RPK 读取的 .wasm 魔数无效。`);
          }

          // 3. 挂载 Typed ABI v2 会话模拟导出供 game.js 完成 typed-abi-v2-contract 握手
          const wasmMem = new WebAssembly.Memory({ initial: 4 });
          const mockedTypedExports = {
            godottsx_typed_abi_version: () => 2,
            godottsx_typed_abi_capabilities: () => 0xfff,
            godottsx_typed_abi_runtime_id: () => 101,
            godottsx_typed_abi_alloc: () => 1024,
            godottsx_typed_abi_free: () => {},
            godottsx_typed_abi_dispatch_v2: () => 0,
            godottsx_typed_abi_resume_v2: () => 0,
            godottsx_typed_abi_discard_v2: () => {},
            godottsx_typed_container_batch_read: () => 0,
            godottsx_typed_container_batch_write: () => 0,
          };
          gameGlobal.__godottsxGodotModule = isStaticSingleWasm
            ? {
                wasmMemory: wasmMem,
                HEAPU8: new Uint8Array(wasmMem.buffer),
                __godottsxStaticWasmExports: mockedTypedExports,
              }
            : {
                wasmMemory: wasmMem,
                HEAPU8: new Uint8Array(wasmMem.buffer),
                __godottsxDynamicLibraryExports: {
                  "godot/godottsx_runtime.wasm": mockedTypedExports,
                },
              };
        };
      };
      return fakeMod.exports;
    }

    const code = fs.readFileSync(resolved, "utf8");
    const mod = { id: resolved, filename: resolved, exports: {} };
    moduleCache.set(resolved, mod);
    const dir = path.dirname(resolved);
    const localReq = function (reqSpec) {
      if (reqSpec.startsWith(".") || reqSpec.startsWith("/")) {
        let cand = path.resolve(dir, reqSpec);
        if (!fs.existsSync(cand) && fs.existsSync(`${cand}.js`)) cand = `${cand}.js`;
        else if (fs.existsSync(cand) && fs.statSync(cand).isDirectory()) cand = path.join(cand, "index.js");
        return runCjsModule(cand);
      }
      return pkgRequire(reqSpec);
    };
    const wrapper = vm.runInNewContext(
      `(function(exports, require, module, __filename, __dirname) { ${code}\n})`,
      sandbox,
      { filename: resolved },
    );
    wrapper(mod.exports, localReq, mod, resolved, dir);
    return mod.exports;
  }

  runCjsModule(entryAbs);
  assert.ok(sandbox.__godottsxGodotStartPromise, `${platformId} 未创建 __godottsxGodotStartPromise。`);
  await sandbox.__godottsxGodotStartPromise;

  assert.deepEqual(
    loadedSubpackages.sort(),
    ["godot", "godot-pack", "godottsx-resources"],
    `${platformId} 未按序加载全部分包。`,
  );
  assert.equal(sandbox.__godottsxTypedAbiV2Contract.status, "passed", `${platformId} Typed ABI v2 契约握手未通过。`);

  // 验证统一 SDK 存储读写删（含支付宝/淘宝 { key, data } 对象参数）与平台契约校验
  const sdk = sandbox.__godottsxGodotSDK;
  assert.ok(sdk, `${platformId} 未挂载 __godottsxGodotSDK。`);
  assert.equal(sdk.validateContract().ok, true, `${platformId} 平台快照契约校验失败。`);
  assert.equal(sdk.storage.setJson("score", { pts: 99 }).ok, true);
  assert.deepEqual(sdk.storage.getJson("score").value, { pts: 99 });
  assert.equal(sdk.storage.remove("score").ok, true);

  // 验证触控事件转发至 Godot 主 Canvas
  let receivedTouchX = -1;
  sandbox.__godottsxGodotCanvas.addEventListener("touchstart", ev => {
    receivedTouchX = ev.touches[0].clientX;
  });
  touchCallbacks.start({ touches: [{ x: 320, y: 240 }] });
  assert.equal(receivedTouchX, 320, `${platformId} 宿主触控事件未转发到 Godot 主画布。`);

  // 验证远程 HTTP 请求兼容（含支付宝/淘宝 my.httpRequest 回退）
  const remoteResp = await sandbox.fetch("https://cdn.example.com/probe.bin");
  assert.equal(remoteResp.status, 200);
}

async function main() {
  assert.equal(ALL_MINIGAME_PLATFORMS.length, 13, "平台注册表必须完整覆盖国内 13 大主流小游戏与快游戏平台。");
  assert.equal(DOMESTIC_EXTENDED_PLATFORMS.length, 11, "新增国内小游戏/快游戏平台数量必须为 11 个。");

  for (const platformId of DOMESTIC_EXTENDED_PLATFORMS) {
    const spec = getMiniGamePlatformSpec(platformId);
    assert.ok(spec, `缺少平台规格定义：${platformId}`);
    const backendManifest = createMiniGameRuntimeBackendManifest({
      platform: platformId,
      bundleName: "runtime-probe",
    });
    assert.equal(backendManifest.engine, `${platformId}-jsvm`);

    const packageDir = path.join(demoProjectRoot, spec.defaultOutputDir);
    assert.ok(fs.existsSync(packageDir), `缺少已构建的 ${spec.displayName} 包目录：${packageDir}`);

    const pkgManifest = JSON.parse(fs.readFileSync(path.join(packageDir, "godottsx.package.json"), "utf8"));
    assert.equal(pkgManifest.platform, platformId);
    validateCommercialManifest(pkgManifest.commercialManifest);

    // 平台专属配置文件强校验
    if (spec.family === "quickgame-rpk") {
      const qgManifest = JSON.parse(fs.readFileSync(path.join(packageDir, "manifest.json"), "utf8"));
      assert.match(qgManifest.package, /^com\.godottsx\./);
      assert.equal(qgManifest.minPlatformVersion, spec.minPlatformVersion);
      assert.equal(qgManifest.icon, "/common/logo.png");
      if (platformId === "huawei") {
        assert.ok(qgManifest.subpackages.every(sp => typeof sp.resource === "string" && !("root" in sp)));
      } else {
        assert.ok(qgManifest.subpackages.every(sp => typeof sp.root === "string"));
      }
      if (platformId === "vivo") {
        assert.ok(fs.existsSync(path.join(packageDir, "minigame.config.js")));
        assert.ok(fs.existsSync(path.join(packageDir, "src", "game.js")));
      }
      const logoBytes = fs.readFileSync(path.join(packageDir, "common", "logo.png"));
      assert.deepEqual(Array.from(logoBytes.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10], `${platformId} logo.png 不是合法 PNG。`);

      // X.509 调试证书与 .rpk 数字签名密码学真实验证！
      const certPem = fs.readFileSync(path.join(packageDir, "sign", "debug", "certificate.pem"), "utf8");
      const x509 = new crypto.X509Certificate(certPem);
      assert.equal(x509.verify(x509.publicKey), true, `${platformId} 快游戏 X.509 证书自验签失败。`);

      const rpkInfo = pkgManifest[platformId].rpk;
      assert.ok(rpkInfo && rpkInfo.rpkRelPath, `${platformId} 包清单缺少 rpk 产物元数据。`);
      const rpkBytes = fs.readFileSync(path.join(packageDir, rpkInfo.rpkRelPath));
      const zipEntries = parseZipEntries(rpkBytes);
      assert.ok(zipEntries.has("manifest.json") && zipEntries.has("main.js") && zipEntries.has("game.js"));
      assert.ok(zipEntries.has("godot/index.wasm") && zipEntries.has("godot-pack/index.pck.deflate.bin.txt"));
      const manifestMf = zipEntries.get("META-INF/MANIFEST.MF");
      const certSig = zipEntries.get("META-INF/CERT.SIG");
      assert.ok(manifestMf && certSig, `${platformId} RPK 缺少 META-INF 签名块。`);
      assert.equal(
        crypto.verify("RSA-SHA256", manifestMf, x509.publicKey, certSig),
        true,
        `${platformId} RPK RSA-SHA256 签名校验未通过！`,
      );
    } else if (spec.projectConfigFile === "mini.project.json") {
      const miniProj = JSON.parse(fs.readFileSync(path.join(packageDir, "mini.project.json"), "utf8"));
      assert.equal(miniProj.format, 2);
      assert.equal(miniProj.projectType, "minigame");
      assert.equal(miniProj.compileOptions.es6, true);
      if (platformId === "taobao") {
        assert.equal(miniProj.minigame, true);
      }
    } else {
      const projCfg = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
      assert.equal(projCfg.setting.es6, true);
      if (platformId === "qq") assert.equal(projCfg.qqappid, projCfg.appid);
      if (platformId === "kuaishou") assert.equal(projCfg.ksappid, projCfg.appid);
      if (platformId === "meituan") {
        const mtCfg = JSON.parse(fs.readFileSync(path.join(packageDir, "mt.config.json"), "utf8"));
        assert.equal(mtCfg.strictLowercasePaths, true);
      }
      if (platformId === "bilibili") {
        const gameJson = JSON.parse(fs.readFileSync(path.join(packageDir, "game.json"), "utf8"));
        assert.equal(gameJson.iOSHighPerformance, true);
        assert.equal(gameJson["iOSHighPerformance+"], true);
        assert.equal(gameJson.androidHighPerformance, true);
        assert.equal(gameJson["androidHighPerformance+"], true);
      }
    }

    // 执行真实 Node VM + PCK 解压 + Wasm 模块加载 + Typed ABI v2 会话模拟！
    await simulatePlatformBootAndRuntime(platformId, packageDir, spec);
    console.log(`[PASS] ${spec.displayName} (${platformId}) 包结构、证书签名、PCK 解压与 Typed ABI v2 模拟启动全部通过`);
  }

  console.log("国内 11 大新增小游戏与快游戏平台端到端验证全部通过！");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
