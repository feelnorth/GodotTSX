(function (root) {
  "use strict";

  // 国内 13 大小游戏与硬件快游戏通用双核热更新虚拟机（QuickJS + Typed TVM）挂载与防变砖崩溃自动回滚底座。
  // 不修改 mini-game-host/shared-sdk/hotupdate-wasm-client.js，通过组合复用其 MiniGameDualHotUpdateVm 并扩展至全部 13 平台。

  var CUSTOM_WASM_GLOBALS = [
    "WXWebAssembly",
    "TTWebAssembly",
    "QQWebAssembly",
    "MYWebAssembly",
    "MTWebAssembly",
    "BLWebAssembly",
    "KSWebAssembly",
    "QGWebAssembly",
  ];

  var HOST_NAMESPACES = ["wx", "tt", "qq", "my", "mt", "bl", "ks", "kwaigame", "qg", "hbs"];

  function loadSharedHotUpdateVmClient() {
    if (typeof require === "function") {
      var rels = [
        "../mini-game-host/shared-sdk/hotupdate-wasm-client.js",
        "../shared-sdk/hotupdate-wasm-client.js",
      ];
      for (var i = 0; i < rels.length; i += 1) {
        try {
          return require(rels[i]);
        } catch (_e) {
          // 尝试下一路径
        }
      }
    }
    return null;
  }

  function resolveHostApiFromRoot(targetRoot) {
    var r = targetRoot || root;
    var gg = (r && (r.GameGlobal || r.$global)) || null;
    var spec = (r && r.__godottsxActivePlatformSpec) || (gg && gg.__godottsxActivePlatformSpec) || null;
    var list = spec && spec.apiNamespace ? [spec.apiNamespace].concat(HOST_NAMESPACES) : HOST_NAMESPACES;
    for (var i = 0; i < list.length; i += 1) {
      var ns = list[i];
      var api = (r && r[ns]) || (gg && gg[ns]) || null;
      if (api && typeof api === "object") {
        return { namespace: ns, api: api };
      }
    }
    return null;
  }

  function toArrayBuffer(data) {
    if (data instanceof ArrayBuffer) return data;
    if (ArrayBuffer.isView(data)) {
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    }
    if (data && typeof data === "object" && data.data !== undefined) {
      return toArrayBuffer(data.data);
    }
    return null;
  }

  function readPackageWasmBytesFallback(targetRoot, wasmPath) {
    var resolved = resolveHostApiFromRoot(targetRoot);
    if (!resolved || typeof resolved.api.getFileSystemManager !== "function") {
      return Promise.resolve(null);
    }
    var fsMgr = resolved.api.getFileSystemManager();
    var clean = String(wasmPath || "").replace(/^\.\//, "").replace(/^\/+/, "");
    var candidates = [clean];
    if (/\.wasm\.br$/i.test(clean)) {
      candidates.push(clean.replace(/\.wasm\.br$/i, ".wasm"));
    }
    candidates.push("./" + clean, "/" + clean);
    if (resolved.namespace === "qg" || resolved.namespace === "hbs") {
      candidates.push("internal://files/" + clean);
      if (/\.wasm\.br$/i.test(clean)) {
        candidates.push("internal://files/" + clean.replace(/\.wasm\.br$/i, ".wasm"));
      }
    }
    for (var i = 0; i < candidates.length; i += 1) {
      var cand = candidates[i];
      if (typeof fsMgr.readFileSync === "function") {
        try {
          var ab = toArrayBuffer(fsMgr.readFileSync(cand));
          if (ab && ab.byteLength >= 8) {
            var magic = new Uint8Array(ab, 0, 4);
            if (magic[0] === 0x00 && magic[1] === 0x61 && magic[2] === 0x73 && magic[3] === 0x6d) {
              return Promise.resolve(ab);
            }
          }
        } catch (_e) {
          // try next
        }
      }
    }
    return Promise.resolve(null);
  }

  async function instantiateUniversalHotUpdateVm(options) {
    var opts = options || {};
    var targetRoot = opts.root || root;
    var gg = (targetRoot && (targetRoot.GameGlobal || targetRoot.$global)) || null;
    var wasmPathInPackage = opts.wasmPathInPackage || "wasm/godottsx_hotupdate_vm.wasm.br";
    var nodeCapacity = Number(opts.nodeCapacity || 16384) >>> 0;
    var sharedClient = loadSharedHotUpdateVmClient();
    if (!sharedClient) {
      throw new Error("缺少共享热更虚拟机客户端模块 hotupdate-wasm-client.js。");
    }

    // 0. 静态单 WASM 同址内核优先：若主引擎 WASM 已内嵌 QuickJS+TVM，直接复用共享线性内存（省去第二份 WASM 实例与内存）
    if (
      opts.colocatedModule &&
      typeof sharedClient.MiniGameDualHotUpdateVm.hasColocatedExports === "function" &&
      sharedClient.MiniGameDualHotUpdateVm.hasColocatedExports(opts.colocatedModule)
    ) {
      return sharedClient.MiniGameDualHotUpdateVm.fromColocatedModule(opts.colocatedModule, {
        nodeCapacity: nodeCapacity,
      });
    }
    if (
      !opts.wasmSource &&
      opts.preferColocated !== false &&
      typeof sharedClient.MiniGameDualHotUpdateVm.resolveColocatedFromGlobal === "function"
    ) {
      var detectedColocated = sharedClient.MiniGameDualHotUpdateVm.resolveColocatedFromGlobal(targetRoot);
      if (detectedColocated) {
        return sharedClient.MiniGameDualHotUpdateVm.fromColocatedModule(detectedColocated, {
          nodeCapacity: nodeCapacity,
        });
      }
    }

    // 1. 若调用方已显式提供 WebAssembly.Module 或字节缓冲区，直接复用共享实例化逻辑
    if (opts.wasmSource) {
      return sharedClient.MiniGameDualHotUpdateVm.instantiate({
        wasmSource: opts.wasmSource,
        preferColocated: false,
        wasmPathInPackage: wasmPathInPackage,
        nodeCapacity: nodeCapacity,
        hostBridge: opts.hostBridge || {},
      });
    }

    // 2. 依次探测 13 大平台专属 *WebAssembly.instantiate(path, imports)（支持包内 .wasm.br / .wasm）
    var instRef = null;
    var imports = sharedClient.createStandaloneWasmImports(function () {
      return instRef ? instRef.exports.memory : null;
    }, opts.hostBridge || {});

    var resolvedHost = resolveHostApiFromRoot(targetRoot);
    for (var i = 0; i < CUSTOM_WASM_GLOBALS.length; i += 1) {
      var gName = CUSTOM_WASM_GLOBALS[i];
      var customWasm =
        (targetRoot && targetRoot[gName]) ||
        (gg && gg[gName]) ||
        (resolvedHost && resolvedHost.api && resolvedHost.api[gName]) ||
        null;
      if (customWasm && typeof customWasm.instantiate === "function") {
        var pathCandidates = [wasmPathInPackage, "./" + wasmPathInPackage.replace(/^\.\//, "")];
        if (/\.wasm\.br$/i.test(wasmPathInPackage)) {
          var rawWasmPath = wasmPathInPackage.replace(/\.wasm\.br$/i, ".wasm");
          pathCandidates.push(rawWasmPath, "./" + rawWasmPath.replace(/^\.\//, ""));
        }
        for (var c = 0; c < pathCandidates.length; c += 1) {
          try {
            var res = await customWasm.instantiate(pathCandidates[c], imports);
            var instance = (res && res.instance) || res;
            instRef = instance;
            if (typeof instance.exports._initialize === "function") {
              instance.exports._initialize();
            }
            var rc = instance.exports.jb_hu_init(nodeCapacity);
            if (rc !== 0) {
              throw new Error("初始化小游戏双核热更虚拟机失败: rc=" + rc);
            }
            return new sharedClient.MiniGameDualHotUpdateVm(instance);
          } catch (_pathErr) {
            // 继续尝试下一候选路径或回退 ArrayBuffer
          }
        }
      }
    }

    // 3. 硬件快游戏 (.rpk) ArrayBuffer 模式：从包内读取未压缩 .wasm 并交给标准 WebAssembly.instantiate
    var fallbackBuffer = await readPackageWasmBytesFallback(targetRoot, wasmPathInPackage);
    if (fallbackBuffer) {
      return sharedClient.MiniGameDualHotUpdateVm.instantiate({
        wasmSource: fallbackBuffer,
        wasmPathInPackage: wasmPathInPackage,
        nodeCapacity: nodeCapacity,
        hostBridge: opts.hostBridge || {},
      });
    }

    throw new Error("13 平台热更虚拟机实例化失败：未提供 wasmSource 且未探测到可用的 *WebAssembly 或包内 .wasm 文件。");
  }

  /**
   * 启动期挂载当前激活槽位的热更补丁（shared/vendor.jse + <activeSlot>/godottsx.bundle.jse），
   * 若遇到启动计数超阈值、补丁损坏、密钥不匹配或入口执行崩溃，自动触发 Safe-Mode 回滚至上一健康版本或母包！
   */
  async function bootOrRollbackMiniGameHotUpdate(options) {
    var opts = options || {};
    var manager = opts.manager;
    if (!manager || typeof manager.beginBootAttempt !== "function") {
      throw new Error("bootOrRollbackMiniGameHotUpdate 必须传入有效的 HotUpdateManager 实例。");
    }
    var storage = typeof manager.getStorage === "function" ? manager.getStorage() : opts.storage;
    if (!storage) {
      throw new Error("HotUpdateManager 未暴露 storage 适配器。");
    }

    var bootState = manager.beginBootAttempt();
    if (!bootState.activeSlot) {
      return {
        status: "base-package",
        activeVersion: "0.0.0",
        activeSlot: "",
        vm: null,
        rolledBack: false,
      };
    }

    async function tryMountSlot(slotName, versionLabel) {
      var bundleRel = slotName + "/godottsx.bundle.jse";
      var bundleBytes = storage.readBytes(bundleRel);
      if (!bundleBytes || bundleBytes.byteLength < 68) {
        throw new Error("热更槽位缺少有效的 godottsx.bundle.jse: " + bundleRel);
      }
      var vm = await instantiateUniversalHotUpdateVm({
        root: opts.root || root,
        colocatedModule: opts.colocatedModule,
        preferColocated: opts.preferColocated,
        wasmSource: opts.wasmSource,
        wasmPathInPackage: opts.wasmPathInPackage,
        nodeCapacity: opts.nodeCapacity,
      });
      try {
        if (opts.masterKeyBytes) {
          vm.setMasterKey(opts.masterKeyBytes);
        }
        if (storage.exists("shared/vendor.jse")) {
          var vendorBytes = storage.readBytes("shared/vendor.jse");
          if (vendorBytes && vendorBytes.byteLength >= 68) {
            vm.loadVendorJseBundle(vendorBytes);
          }
        }
        var meta = vm.loadJseBundle(bundleBytes, opts.entryHint || "entry.js");
        if (typeof opts.onVerifyMountedVm === "function") {
          await opts.onVerifyMountedVm(vm, meta);
        }
        manager.markBootHealthy();
        return {
          status: "mounted",
          activeVersion: versionLabel,
          activeSlot: slotName,
          vm: vm,
          scriptMeta: meta,
          rolledBack: false,
        };
      } catch (err) {
        vm.dispose();
        throw err;
      }
    }

    try {
      return await tryMountSlot(bootState.activeSlot, bootState.currentVersion);
    } catch (primaryErr) {
      // 当前激活槽位损坏或启动异常：立即执行防变砖自动回滚！
      var rolledState = manager.rollback();
      if (rolledState.activeSlot) {
        try {
          var recovered = await tryMountSlot(rolledState.activeSlot, rolledState.currentVersion);
          return {
            status: "rolled-back-to-fallback-slot",
            activeVersion: recovered.activeVersion,
            activeSlot: recovered.activeSlot,
            vm: recovered.vm,
            scriptMeta: recovered.scriptMeta,
            rolledBack: true,
            rollbackReason: String((primaryErr && primaryErr.message) || primaryErr),
          };
        } catch (_secondaryErr) {
          // 若连备用槽位也失败，则彻底回退至游戏母包（0.0.0）保底不闪退
          manager.rollback();
        }
      }
      return {
        status: "rolled-back-to-base-package",
        activeVersion: "0.0.0",
        activeSlot: "",
        vm: null,
        rolledBack: true,
        rollbackReason: String((primaryErr && primaryErr.message) || primaryErr),
      };
    }
  }

  var exportsObject = {
    CUSTOM_WASM_GLOBALS: CUSTOM_WASM_GLOBALS,
    instantiateUniversalHotUpdateVm: instantiateUniversalHotUpdateVm,
    bootOrRollbackMiniGameHotUpdate: bootOrRollbackMiniGameHotUpdate,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxUniversalHotUpdateRuntime = exportsObject;
})(typeof globalThis !== "undefined" ? globalThis : this);
