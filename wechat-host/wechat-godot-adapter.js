(function installGodotTSXWeChatGodotAdapter(root) {
  "use strict";

  const wx = root.wx || null;
  const nativeFetch = shouldUseNativeFetch() && typeof root.fetch === "function" ? root.fetch.bind(root) : null;
  const eventTargets = new WeakMap();
  const nativeEventTargetAdders = typeof WeakMap === "function" ? new WeakMap() : null;
  const wasmBufferUrls = typeof WeakMap === "function" ? new WeakMap() : null;
  const canvases = [];
  const recentHostActivity = [];
  const activeWechatTouches = new Map();
  const activeWechatKeys = new Map();
  const lastWechatKeyUpByToken = new Map();
  const systemInfo = readSystemInfo();
  const IMMEDIATE_PERSIST_RUNTIME_LOG_SOURCES = {
    "adapter-installed": true,
    "webassembly-instantiate-started": true,
    "webassembly-instantiate-passed": true,
    "webassembly-instantiate-failed": true,
    "godot-started": true,
    "godottsx-startup-summary": true,
    "typed-abi-v2-contract-passed": true,
    "typed-abi-v2-contract-failed": true,
    "webgl-frame-pixel-probe": true,
    "wechat-input-lifecycle-event": true,
    "canvas-created": true,
  };
  let runtimeLogPersistTimer = null;
  let screenCanvas = null;
  let canvasSeed = 0;

  function loadSharedBinaryIo() {
    if (typeof require === "function") {
      return require("../mini-game-host/shared-sdk/minigame-binary-io.js");
    }
    const gGlobal = typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object" ? GameGlobal : null;
    const fallback = root.__godottsxSharedBinaryIo || (gGlobal && gGlobal.__godottsxSharedBinaryIo) || null;
    if (fallback && typeof fallback.createMiniGameBinaryIo === "function") {
      return fallback;
    }
    throw new Error("GodotTSX shared minigame-binary-io module is unavailable.");
  }

  const binaryIo = loadSharedBinaryIo().createMiniGameBinaryIo({
    root,
    onResponseArrayBuffer: function onWechatResponseArrayBuffer(buffer, url) {
      return rememberWasmBufferUrl(buffer, url);
    },
    onResponseAbort: function onWechatResponseAbort(url) {
      recordHostActivity("mini-response.abort", { url: url || "" });
      emitRuntimeLog("warn", "mini-response.abort-ignored", { url: url || "" });
    },
  });
  const MiniHeaders = binaryIo.MiniHeaders;
  const MiniReadableStream = binaryIo.MiniReadableStream;
  const MiniResponse = binaryIo.MiniResponse;
  const isRawBufferLike = binaryIo.isRawBufferLike;
  const isArrayBufferViewLike = binaryIo.isArrayBufferViewLike;
  const toUint8Array = binaryIo.toUint8Array;
  const toArrayBuffer = binaryIo.toArrayBuffer;
  const inflateRawBytes = binaryIo.inflateRawBytes;
  const inflateRawBytesAsync = binaryIo.inflateRawBytesAsync;

  ensureGlobalAliases();
  installRuntimeLogForwarder();
  installWebAssemblyBridge();
  installTiming();
  installLocation();
  installNavigator();
  installDialogFallbacks();
  installBinaryObjectFallbacks();
  installEventTarget(root);
  installTouchEnvironment();
  installCanvasElement();
  createCanvas("godot-canvas");
  installDocument();
  installWechatLifecycleAndInput();
  installFetch();
  installCrypto();
  installAudioContextFallback();
  disableStreamingForMiniGameResponses();
  installAssetBundleDiskBridge();

  function installAssetBundleDiskBridge() {
    if (typeof require !== "function") return;
    try {
      const cacheMod =
        root.__godottsxMiniGamePckDiskCache ||
        tryRequireFirst(["./minigame-pck-disk-cache.js", "../mini-game-host/platforms/minigame-pck-disk-cache.js"]);
      const bridgeMod =
        root.__godottsxMiniGameBundleDiskBridge ||
        tryRequireFirst(["./minigame-bundle-disk-bridge.js", "../mini-game-host/platforms/minigame-bundle-disk-bridge.js"]);
      if (!bridgeMod || typeof bridgeMod.createMiniGameBundleDiskBridge !== "function") return;
      const diskCache =
        root.__godottsxPckDiskCache ||
        (cacheMod && typeof cacheMod.createMiniGamePckDiskCache === "function"
          ? cacheMod.createMiniGamePckDiskCache({
              hostApi: wx,
              inflateRawBytesAsync: inflateRawBytesAsync,
              maxCacheBytes: Number(root.__godottsxMaxPckCacheBytes || 0),
              emitLog: emitRuntimeLog,
            })
          : null);
      if (diskCache && !root.__godottsxPckDiskCache) {
        root.__godottsxPckDiskCache = diskCache;
      }
      const bridge = bridgeMod.createMiniGameBundleDiskBridge({
        root: root,
        hostApi: wx,
        pckDiskCache: diskCache,
        maxOpenFds: Number(root.__godottsxMaxOpenBundleFds || 0),
        emitLog: emitRuntimeLog,
      });
      bridge.installOnGlobal(root);
    } catch (_err) {
      // 可选分包磁盘直读桥加载失败不影响单 PCK 启动
    }
  }

  function tryRequireFirst(paths) {
    for (let i = 0; i < paths.length; i += 1) {
      try {
        return require(paths[i]);
      } catch (_e) {}
    }
    return null;
  }

  root.__godottsxCreateCanvas = createCanvas;
  root.__godottsxInstantiateWasm = instantiateWasmResponse;
  root.__godottsxResolveWasmBufferUrl = getWasmBufferUrl;
  root.__godottsxRecordHostActivity = recordHostActivity;
  root.__godottsxInputProbeState = createWechatInputProbeState;
  const wechatGodotAdapter = {
    version: "0.1.0",
    createCanvas,
    getCanvases: function getCanvases() {
      return canvases.slice();
    },
    getScreenCanvas: function getScreenCanvas() {
      return screenCanvas;
    },
    getInputLifecycle: function getInputLifecycle() {
      return root.__godottsxWechatInputLifecycle || null;
    },
    instantiateWasm: instantiateWasmResponse,
    getInputProbeState: createWechatInputProbeState,
  };
  root.__godottsxWechatGodotAdapter = wechatGodotAdapter;
  exposeWechatDebugGlobals(wechatGodotAdapter);
  emitAdapterLog("info", "wechat-adapter-started", {
    version: "0.1.0",
    strategy: root.__godottsxRenderStrategy,
  });
  emitAdapterLog("info", "adapter-installed", { version: "0.1.0" });

  function shouldUseNativeFetch() {
    try {
      if (wx && String(root.__godottsxPreferNativeFetch || "").toLowerCase() !== "true") {
        return false;
      }
    } catch (error) {
      return false;
    }
    return true;
  }

  function ensureGlobalAliases() {
    if (!root.window) {
      safeSetValue(root, "window", root);
    }
    if (!root.self) {
      safeSetValue(root, "self", root);
    }
  }

  function recordHostActivity(source, detail) {
    try {
      recentHostActivity.push({
        source,
        detail: normalizeRuntimeLogArg(detail),
        timestamp: Date.now(),
      });
      if (recentHostActivity.length > 50) {
        recentHostActivity.splice(0, recentHostActivity.length - 50);
      }
    } catch (error) {
      // Activity diagnostics must not affect runtime behavior.
    }
  }

  function exposeWechatDebugGlobals(adapter) {
    const targets = [];
    addUniqueDebugTarget(targets, root);
    addUniqueDebugTarget(targets, safeGetValue(root, "globalThis"));
    addUniqueDebugTarget(targets, safeGetValue(root, "window"));
    addUniqueDebugTarget(targets, safeGetValue(root, "self"));
    addUniqueDebugTarget(targets, safeGetValue(root, "GameGlobal"));
    addUniqueDebugTarget(targets, safeGetValue(root, "wx"));
    addUniqueDebugTarget(targets, safeGetValue(root, "console"));
    if (typeof globalThis !== "undefined") {
      addUniqueDebugTarget(targets, globalThis);
    }
    if (typeof window !== "undefined") {
      addUniqueDebugTarget(targets, window);
    }
    if (typeof self !== "undefined") {
      addUniqueDebugTarget(targets, self);
    }
    if (typeof GameGlobal !== "undefined") {
      addUniqueDebugTarget(targets, GameGlobal);
    }
    if (typeof wx !== "undefined") {
      addUniqueDebugTarget(targets, wx);
    }
    if (typeof console !== "undefined") {
      addUniqueDebugTarget(targets, console);
    }
    for (const target of targets) {
      safeSetValue(target, "__godottsxInputProbeState", createWechatInputProbeState, { silent: true });
      safeSetValue(target, "__godottsxWechatGodotAdapter", adapter, { silent: true });
    }
  }

  function addUniqueDebugTarget(targets, target) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
      return;
    }
    if (targets.indexOf(target) < 0) {
      targets.push(target);
    }
  }

  function installWebAssemblyBridge() {
    const nativeWebAssembly = safeGetValue(root, "WebAssembly");
    const wxWebAssembly = safeGetValue(root, "WXWebAssembly");
    const hostWebAssembly = nativeWebAssembly || wxWebAssembly;

    if (!hostWebAssembly) {
      emitRuntimeLog("warn", "webassembly-unavailable", {
        hasWebAssembly: false,
        hasWXWebAssembly: false,
      });
      return;
    }

    const wasmInstantiateMode = String(safeGetValue(root, "__godottsxWasmInstantiateMode") || "").toLowerCase();
    const forceArrayBufferInstantiate = wasmInstantiateMode === "arraybuffer";
    const forcePathBasedInstantiate = wasmInstantiateMode === "path";
    const bridgedWebAssembly = createWebAssemblyBridge(hostWebAssembly, {
      pathBasedInstantiate:
        !forceArrayBufferInstantiate &&
        (forcePathBasedInstantiate || (hostWebAssembly === wxWebAssembly && nativeWebAssembly !== wxWebAssembly)),
    });
    safeSetValue(root, "WebAssembly", bridgedWebAssembly);
    if (!wxWebAssembly) {
      safeSetValue(root, "WXWebAssembly", bridgedWebAssembly);
    }
    emitRuntimeLog("info", "webassembly-bridge-installed", {
      source: nativeWebAssembly ? "WebAssembly" : "WXWebAssembly",
      hasInstantiate: typeof bridgedWebAssembly.instantiate === "function",
      hasInstantiateStreaming: typeof bridgedWebAssembly.instantiateStreaming === "function",
      instantiateMode: forceArrayBufferInstantiate ? "arraybuffer" : forcePathBasedInstantiate ? "path" : "auto",
    });
  }

  function createWebAssemblyBridge(hostWebAssembly, options) {
    const bridge = {};
    const bridgeOptions = options || {};
    copyWebAssemblyProperty(hostWebAssembly, bridge, "Module");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "Instance");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "Memory");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "Table");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "Global");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "CompileError");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "LinkError");
    copyWebAssemblyProperty(hostWebAssembly, bridge, "RuntimeError");
    ensureWebAssemblyErrorConstructor(bridge, "CompileError");
    ensureWebAssemblyErrorConstructor(bridge, "LinkError");
    ensureWebAssemblyErrorConstructor(bridge, "RuntimeError");
    bindWebAssemblyMethod(hostWebAssembly, bridge, "compile");
    bindWebAssemblyInstantiate(hostWebAssembly, bridge, bridgeOptions);
    bindWebAssemblyMethod(hostWebAssembly, bridge, "validate");
    safeSetValue(bridge, "__godottsxPathBasedInstantiate", Boolean(bridgeOptions.pathBasedInstantiate));
    safeSetValue(bridge, "__godottsxRawInstantiate", safeGetValue(hostWebAssembly, "instantiate"));
    safeSetValue(bridge, "__godottsxRawHost", hostWebAssembly);
    bridge.instantiateStreaming = undefined;
    return bridge;
  }

  function copyWebAssemblyProperty(source, target, name) {
    const value = safeGetValue(source, name);
    if (value !== undefined) {
      safeSetValue(target, name, value);
    }
  }

  function ensureWebAssemblyErrorConstructor(target, name) {
    if (typeof safeGetValue(target, name) === "function") {
      return;
    }
    safeSetValue(target, name, createWebAssemblyErrorConstructor(name));
  }

  function createWebAssemblyErrorConstructor(name) {
    function WebAssemblyBridgeError(message) {
      this.name = "WebAssembly." + name;
      this.message = message == null ? "" : String(message);
      try {
        this.stack = new Error(this.message).stack;
      } catch (error) {
        this.stack = "";
      }
    }
    WebAssemblyBridgeError.prototype = Object.create(Error.prototype);
    WebAssemblyBridgeError.prototype.constructor = WebAssemblyBridgeError;
    return WebAssemblyBridgeError;
  }

  function bindWebAssemblyMethod(source, target, name) {
    const method = safeGetValue(source, name);
    if (typeof method !== "function") {
      return;
    }
    safeSetValue(target, name, function bridgedWebAssemblyMethod() {
      return method.apply(source, arguments);
    });
  }

  function bindWebAssemblyInstantiate(source, target, options) {
    const method = safeGetValue(source, "instantiate");
    if (typeof method !== "function") {
      return;
    }
    safeSetValue(target, "instantiate", function bridgedWebAssemblyInstantiate(wasmSource, imports) {
      if (!options || !options.pathBasedInstantiate) {
        return callWebAssemblyInstantiateWithDiagnostics(method, source, wasmSource, imports, {
          sourceKind: describeWasmSourceKind(wasmSource),
          wasmUrl: getWasmBufferUrl(wasmSource),
        });
      }
      if (typeof wasmSource === "string") {
        return callWebAssemblyInstantiateWithDiagnostics(method, source, wasmSource, imports, {
          sourceKind: "path",
          wasmUrl: wasmSource,
          pathSource: wasmSource,
        });
      }
      const pathSource = resolvePathBasedWasmSource(wasmSource);
      if (pathSource !== wasmSource) {
        return callWebAssemblyInstantiateWithDiagnostics(method, source, pathSource, imports, {
          sourceKind: describeWasmSourceKind(wasmSource),
          wasmUrl: getWasmBufferUrl(wasmSource),
          pathSource,
          byteLength: getWasmSourceByteLength(wasmSource),
        });
      }
      emitRuntimeLog("warn", "webassembly-instantiate-buffer-without-package-path", {
        reason: "WXWebAssembly requires a package .wasm/.wasm.br path; no tagged path was available.",
      });
      return callWebAssemblyInstantiateWithDiagnostics(method, source, wasmSource, imports, {
        sourceKind: describeWasmSourceKind(wasmSource),
        wasmUrl: getWasmBufferUrl(wasmSource),
        byteLength: getWasmSourceByteLength(wasmSource),
      });
    });
  }

  function instantiateWasmResponse(response, imports, onSuccess, fallbackUrl) {
    const wasmUrl = String(fallbackUrl || "") || getResponseUrl(response);
    const webAssembly = safeGetValue(root, "WebAssembly") || safeGetValue(root, "WXWebAssembly");
    if (!webAssembly || typeof webAssembly.instantiate !== "function") {
      return Promise.reject(new Error("WebAssembly.instantiate is unavailable in WeChat runtime."));
    }
    const rawInstantiate = safeGetValue(webAssembly, "__godottsxRawInstantiate");
    const instantiateMethod = typeof rawInstantiate === "function" ? rawInstantiate : webAssembly.instantiate;
    const instantiateReceiver = rawInstantiate && safeGetValue(webAssembly, "__godottsxRawHost")
      ? safeGetValue(webAssembly, "__godottsxRawHost")
      : webAssembly;
    if (isPathBasedWebAssembly(webAssembly)) {
      const pathSource = resolvePathBasedWasmSource(null, wasmUrl);
      if (!pathSource) {
        return Promise.reject(new Error("WXWebAssembly.instantiate requires a package .wasm/.wasm.br path."));
      }
      return Promise.resolve()
        .then(function instantiateWithPackagePath() {
          return callWebAssemblyInstantiateWithDiagnostics(instantiateMethod, instantiateReceiver, pathSource, imports, {
            sourceKind: "path",
            wasmUrl,
            pathSource,
          });
        })
        .then(function completeWasmInstantiate(result) {
          if (typeof onSuccess !== "function") {
            return result;
          }
          return readPackageWasmMetadataBytes(wasmUrl).then(function completeWithMetadataBytes(metadataBytes) {
            onSuccess(result.instance, metadataBytes);
            return result;
          });
        })
        .catch(function reportWasmInstantiateError(error) {
          throw error;
        });
    }
    if (!response || typeof response.arrayBuffer !== "function") {
      return Promise.reject(new Error("Godot wasm response does not expose arrayBuffer()."));
    }
    return response
      .arrayBuffer()
      .then(function instantiateTaggedWasm(buffer) {
        return callWebAssemblyInstantiateWithDiagnostics(instantiateMethod, instantiateReceiver, buffer, imports, {
          sourceKind: describeWasmSourceKind(buffer),
          wasmUrl,
          byteLength: getWasmSourceByteLength(buffer),
        });
      })
      .then(function completeWasmInstantiate(result) {
        if (typeof onSuccess === "function") {
          onSuccess(result.instance, result.module);
        }
        return result;
      })
      .catch(function reportWasmInstantiateError(error) {
        throw error;
      });
  }

  function callWebAssemblyInstantiateWithDiagnostics(method, receiver, wasmSource, imports, detail) {
    const baseDetail = createWasmInstantiateDetail(wasmSource, imports, detail);
    emitWasmInstantiateLog("info", "webassembly-instantiate-started", baseDetail);
    try {
      const result = method.call(receiver, wasmSource, imports);
      if (result && typeof result.then === "function") {
        return result.then(
          function reportWasmInstantiatePassed(value) {
            emitWasmInstantiateLog("info", "webassembly-instantiate-passed", baseDetail);
            return value;
          },
          function reportWasmInstantiateFailed(error) {
            emitWasmInstantiateLog("error", "webassembly-instantiate-failed", Object.assign({}, baseDetail, {
              error: normalizeRuntimeLogArg(error),
            }));
            throw error;
          },
        );
      }
      emitWasmInstantiateLog("info", "webassembly-instantiate-passed", baseDetail);
      return result;
    } catch (error) {
      emitWasmInstantiateLog("error", "webassembly-instantiate-failed", Object.assign({}, baseDetail, {
        error: normalizeRuntimeLogArg(error),
      }));
      throw error;
    }
  }

  function createWasmInstantiateDetail(wasmSource, imports, detail) {
    const sourceDetail = detail || {};
    return {
      sourceKind: sourceDetail.sourceKind || describeWasmSourceKind(wasmSource),
      wasmUrl: String(sourceDetail.wasmUrl || getWasmBufferUrl(wasmSource) || ""),
      pathSource: String(sourceDetail.pathSource || (typeof wasmSource === "string" ? wasmSource : "")),
      byteLength: Number(sourceDetail.byteLength || getWasmSourceByteLength(wasmSource) || 0),
      importModules: listWasmImportModules(imports),
    };
  }

  function emitWasmInstantiateLog(level, source, detail) {
    emitRuntimeLog(level, source, detail);
    recordHostActivity(source.replace(/-/g, "."), detail);
    mirrorWasmInstantiateLogToConsole(level, source, detail);
  }

  function mirrorWasmInstantiateLogToConsole(level, source, detail) {
    const consoleObject = root.console || {};
    const methodName = level === "error" ? "error" : level === "warn" ? "warn" : "info";
    const method = typeof consoleObject[methodName] === "function" ? consoleObject[methodName] : null;
    if (!method) {
      return;
    }
    try {
      method.call(consoleObject, "[GodotTSX]", source, detail);
    } catch (error) {
      // Console mirroring must not affect startup.
    }
  }

  function describeWasmSourceKind(wasmSource) {
    if (typeof wasmSource === "string") {
      return "path";
    }
    if (isRawBufferLike(wasmSource)) {
      return "arraybuffer";
    }
    if (isArrayBufferViewLike(wasmSource)) {
      return "typedarray";
    }
    if (wasmSource && typeof wasmSource === "object") {
      return "object";
    }
    return typeof wasmSource;
  }

  function getWasmSourceByteLength(wasmSource) {
    if (!wasmSource) {
      return 0;
    }
    if (typeof wasmSource.byteLength === "number") {
      return wasmSource.byteLength;
    }
    if (wasmSource.buffer && typeof wasmSource.buffer.byteLength === "number") {
      return wasmSource.buffer.byteLength;
    }
    return 0;
  }

  function listWasmImportModules(imports) {
    if (!imports || typeof imports !== "object") {
      return [];
    }
    try {
      return Object.keys(imports).slice(0, 20);
    } catch (error) {
      return [];
    }
  }

  function readPackageWasmMetadataBytes(wasmUrl) {
    const metadataPath = resolveWasmMetadataPackagePath(wasmUrl);
    if (!metadataPath) {
      return Promise.reject(new Error("Unable to resolve package wasm metadata path for " + String(wasmUrl || "")));
    }
    const fsManager = wx && typeof wx.getFileSystemManager === "function" ? wx.getFileSystemManager() : null;
    if (!fsManager || typeof fsManager.readFile !== "function") {
      return Promise.reject(new Error("wx.getFileSystemManager().readFile is required for Godot wasm metadata."));
    }
    return new Promise(function readMetadata(resolve, reject) {
      fsManager.readFile({
        filePath: metadataPath,
        success: function success(result) {
          const bytes = toUint8Array(result && result.data);
          if (!hasWasmMagic(bytes)) {
            reject(new Error("Godot wasm metadata file is not a valid wasm module: " + metadataPath));
            return;
          }
          emitRuntimeLog("info", "webassembly-metadata-bytes-loaded", {
            source: String(wasmUrl || ""),
            packagePath: metadataPath,
            byteLength: bytes.byteLength,
          });
          resolve(bytes);
        },
        fail: function fail(error) {
          reject(new Error("Failed to read Godot wasm metadata file " + metadataPath + ": " + normalizeErrorMessage(error)));
        },
      });
    });
  }

  function resolveWasmMetadataPackagePath(wasmUrl) {
    const packagePath = resolvePackageWasmPath(wasmUrl) || normalizePackageWasmPath(wasmUrl) || normalizePackageWasmPath(findRemoteAssetKeyForUrl(wasmUrl));
    if (!packagePath) {
      return "";
    }
    const baseWasmPath = String(packagePath).replace(/\.wasm\.br$/i, ".wasm");
    const metadataAssets = root.__godottsxWasmMetadataAssets || {};
    if (metadataAssets[baseWasmPath]) {
      return String(metadataAssets[baseWasmPath]);
    }
    return baseWasmPath;
  }

  function hasWasmMagic(bytes) {
    return Boolean(
      bytes &&
      bytes.byteLength >= 4 &&
      bytes[0] === 0x00 &&
      bytes[1] === 0x61 &&
      bytes[2] === 0x73 &&
      bytes[3] === 0x6d
    );
  }

  function normalizeErrorMessage(error) {
    if (!error) {
      return "";
    }
    if (error.message) {
      return String(error.message);
    }
    if (error.errMsg) {
      return String(error.errMsg);
    }
    return String(error);
  }

  function isPathBasedWebAssembly(webAssembly) {
    try {
      return Boolean(webAssembly && webAssembly.__godottsxPathBasedInstantiate);
    } catch (error) {
      return false;
    }
  }

  function resolvePathBasedWasmSource(wasmSource, explicitWasmUrl) {
    const rawWasmUrl = String(explicitWasmUrl || "") || getWasmBufferUrl(wasmSource);
    const packagePath = resolvePackageWasmPath(rawWasmUrl);
    if (packagePath) {
      emitRuntimeLog("info", "webassembly-instantiate-package-path", {
        source: rawWasmUrl || packagePath,
        packagePath,
      });
      return packagePath;
    }
    if (!rawWasmUrl) {
      return wasmSource;
    }
    emitRuntimeLog("warn", "webassembly-instantiate-non-package-path", {
      source: rawWasmUrl,
      reason: "WXWebAssembly.instantiate rejects http:, wxfile:, and ArrayBuffer sources in DevTools.",
    });
    return wasmSource;
  }

  function getResponseUrl(response) {
    try {
      return response && response.url ? String(response.url) : "";
    } catch (error) {
      return "";
    }
  }

  function resolvePackageWasmPath(wasmUrl) {
    const compressedPath = resolveCompressedPackageWasmPath(wasmUrl);
    if (compressedPath) {
      return compressedPath;
    }
    const normalized = normalizePackageWasmPath(wasmUrl);
    if (normalized) {
      return normalized;
    }
    const remoteKey = findRemoteAssetKeyForUrl(wasmUrl);
    return normalizePackageWasmPath(remoteKey);
  }

  function resolveCompressedPackageWasmPath(wasmUrl) {
    const compressedAssets = root.__godottsxCompressedGodotWasmAssets || {};
    const normalized = normalizePackageWasmPath(wasmUrl);
    const candidates = [];
    if (normalized) {
      candidates.push(normalized);
    }
    const remoteKey = findRemoteAssetKeyForUrl(wasmUrl);
    if (remoteKey) {
      candidates.push(remoteKey);
    }
    for (const candidate of candidates) {
      const compressed = normalizePackageWasmPath(compressedAssets[candidate]);
      if (compressed) {
        return compressed;
      }
    }
    return "";
  }

  function normalizePackageWasmPath(wasmUrl) {
    const cleaned = String(wasmUrl || "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\\/g, "/")
      .replace(/^wechatgame:\/\//, "")
      .replace(/^\/+/, "")
      .replace(/^\.\//, "");
    if (!cleaned || /^(?:https?:|wxfile:|file:|blob:|data:)/i.test(cleaned)) {
      return "";
    }
    return /\.wasm(?:\.br)?$/i.test(cleaned) ? cleaned : "";
  }

  function findRemoteAssetKeyForUrl(url) {
    const remoteAssets = root.__godottsxRemoteGodotAssets || {};
    const target = stripUrlNoise(url);
    if (!target) {
      return "";
    }
    for (const key of Object.keys(remoteAssets)) {
      if (stripUrlNoise(remoteAssets[key]) === target) {
        return key;
      }
    }
    return "";
  }

  function stripUrlNoise(url) {
    return String(url || "").split("#")[0].split("?")[0].replace(/\/+$/, "");
  }

  function needsPersistedWasmPath(wasmUrl) {
    return /^https?:\/\//i.test(String(wasmUrl || ""));
  }

  function persistWasmBuffer(wasmSource, wasmUrl) {
    const fsManager = wx && typeof wx.getFileSystemManager === "function" ? wx.getFileSystemManager() : null;
    const userDataPath = wx && wx.env && wx.env.USER_DATA_PATH ? String(wx.env.USER_DATA_PATH) : "";
    if (!fsManager || !userDataPath) {
      return "";
    }

    const directory = userDataPath.replace(/\/+$/, "") + "/godottsx-wasm";
    const filePath = directory + "/" + createWasmFilename(wasmUrl);
    try {
      if (typeof fsManager.mkdirSync === "function") {
        fsManager.mkdirSync(directory, true);
      }
    } catch (error) {
      // Directory may already exist in WeChat's sandbox.
    }
    try {
      if (typeof fsManager.writeFileSync === "function") {
        fsManager.writeFileSync(filePath, wasmSource);
        return filePath;
      }
    } catch (error) {
      warn("wx.writeFileSync failed for wasm bridge: " + filePath, error);
    }
    return "";
  }

  function createWasmFilename(wasmUrl) {
    const withoutQuery = String(wasmUrl || "index.wasm").split("?")[0].split("#")[0];
    const basename = withoutQuery.split("/").filter(Boolean).pop() || "index.wasm";
    if (/\.wasm(?:\.br)?$/i.test(basename)) {
      return basename;
    }
    return basename + ".wasm";
  }

  function rememberWasmBufferUrl(buffer, url) {
    if (!buffer || !url || !/\.wasm(?:\.br)?(?:[?#]|$)/i.test(String(url))) {
      return buffer;
    }
    try {
      if (wasmBufferUrls) {
        wasmBufferUrls.set(buffer, String(url));
      }
    } catch (error) {
      // Keep URL tagging best-effort.
    }
    try {
      Object.defineProperty(buffer, "__godottsxWasmUrl", {
        value: String(url),
        configurable: true,
      });
    } catch (error) {
      // ArrayBuffer metadata is optional; WeakMap is preferred when available.
    }
    return buffer;
  }

  function getWasmBufferUrl(buffer) {
    if (!buffer) {
      return "";
    }
    try {
      if (wasmBufferUrls && wasmBufferUrls.has(buffer)) {
        return wasmBufferUrls.get(buffer);
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    try {
      const taggedUrl = String(buffer.__godottsxWasmUrl || "");
      if (taggedUrl) {
        return taggedUrl;
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    try {
      const backingBuffer = buffer.buffer;
      if (backingBuffer && backingBuffer !== buffer) {
        return getWasmBufferUrl(backingBuffer);
      }
    } catch (error) {
      // Keep URL lookup best-effort.
    }
    return "";
  }

  function readSystemInfo() {
    if (wx && typeof wx.getSystemInfoSync === "function") {
      try {
        return wx.getSystemInfoSync();
      } catch (error) {
        warn("wx.getSystemInfoSync failed", error);
      }
    }
    return {
      pixelRatio: 1,
      screenWidth: 750,
      screenHeight: 1334,
      windowWidth: 750,
      windowHeight: 1334,
      language: "zh_CN",
      platform: "wechat",
    };
  }

  function installRuntimeLogForwarder() {
    safeSetValue(root, "__godottsxEmitRuntimeLog", emitRuntimeLog);
    wrapConsoleMethod("error");
    wrapConsoleMethod("warn");

    if (typeof wx.onError === "function") {
      wx.onError(function onWxError(message) {
        emitRuntimeLog("error", "wx.onError", { message });
      });
    }
    if (typeof wx.onUnhandledRejection === "function") {
      wx.onUnhandledRejection(function onWxUnhandledRejection(event) {
        emitRuntimeLog("error", "wx.onUnhandledRejection", {
          event: normalizeRuntimeLogArg(event),
          recentHostActivity: recentHostActivity.slice(-20),
        });
      });
    }

    const previousOnError = root.onerror;
    safeSetValue(root, "onerror", function onGlobalError(message, source, lineno, colno, error) {
      emitRuntimeLog("error", "window.onerror", {
        message,
        source,
        lineno,
        colno,
        error: normalizeRuntimeLogArg(error),
      });
      if (typeof previousOnError === "function") {
        return previousOnError.apply(this, arguments);
      }
      return false;
    });
  }

  function wrapConsoleMethod(method) {
    const consoleObject = root.console || {};
    const original = typeof consoleObject[method] === "function" ? consoleObject[method].bind(consoleObject) : null;
    safeSetDefault(root, "console", consoleObject);
    safeSetValue(consoleObject, method, function wrappedConsoleMethod() {
      const args = Array.prototype.slice.call(arguments);
      if (original) {
        original.apply(consoleObject, arguments);
      }
      emitRuntimeLog(
        method,
        "console." + method,
        args.map(function normalizeConsoleLogArg(value) {
          return normalizeRuntimeLogArg(value);
        }),
      );
    });
  }

  function emitRuntimeLog(level, source, detail) {
    const entry = createRuntimeLogEntry(level, source, detail);
    rememberRuntimeLog(entry);

    const endpoint = String(root.__godottsxRuntimeLogEndpoint || "");
    if (!endpoint || !wx || typeof wx.request !== "function") {
      return;
    }
    try {
      recordHostActivity("runtime-log.request", { endpoint, source });
      wx.request({
        url: endpoint,
        method: "POST",
        header: {
          "content-type": "application/json",
        },
        data: entry,
        fail: function ignoreRuntimeLogRequestFailure() {},
        complete: function completeRuntimeLogRequest() {},
      });
    } catch (error) {
      // Logging must never become another runtime failure.
    }
  }

  function getGodotSdk() {
    const rootSdk = safeGetValue(root, "__godottsxGodotSDK");
    if (rootSdk && typeof rootSdk === "object") {
      return rootSdk;
    }
    const gameGlobal = safeGetValue(root, "GameGlobal");
    if (!gameGlobal || typeof gameGlobal !== "object") {
      return null;
    }
    const godotNamespace = safeGetValue(gameGlobal, "godotNamespace");
    if (!godotNamespace || typeof godotNamespace !== "object") {
      return null;
    }
    const namespaceSdk = safeGetValue(godotNamespace, "sdk");
    return namespaceSdk && typeof namespaceSdk === "object" ? namespaceSdk : null;
  }

  function emitAdapterLog(level, source, payload) {
    const sdk = getGodotSdk();
    const logger = sdk && safeGetValue(sdk, "logger");
    const emit = logger && safeGetValue(logger, "emit");
    if (typeof emit === "function") {
      const originalForwarder = safeGetValue(root, "__godottsxEmitRuntimeLog");
      let forwarded = false;
      try {
        if (emit.length >= 3) {
          emit.call(logger, level, source, payload);
        } else {
          safeSetValue(root, "__godottsxEmitRuntimeLog", function emitAdapterSdkLog(sdkLevel) {
            forwarded = true;
            emitRuntimeLog(sdkLevel || level, source, payload);
          });
          emit.call(logger, level, {
            event: source,
            source,
            detail: normalizeRuntimeLogArg(payload),
          });
        }
        if (emit.length >= 3 || forwarded) {
          return;
        }
      } catch (error) {
        // Fall through to the adapter's runtime logger.
      } finally {
        if (emit.length < 3) {
          safeSetValue(root, "__godottsxEmitRuntimeLog", originalForwarder || emitRuntimeLog);
        }
      }
    }
    emitRuntimeLog(level, source, payload);
  }

  function createRuntimeLogEntry(level, source, detail) {
    return {
      level,
      source,
      detail: normalizeRuntimeLogArg(detail),
      session: String(root.__godottsxRuntimeLogSession || ""),
      timestamp: Date.now(),
    };
  }

  function rememberRuntimeLog(entry) {
    try {
      const logs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs : [];
      logs.push(entry);
      if (logs.length > 200) {
        logs.splice(0, logs.length - 200);
      }
      safeSetValue(root, "__godottsxRuntimeLogs", logs);
      persistRuntimeLogSnapshot(logs, entry);
    } catch (error) {
      // Keep diagnostics best-effort.
    }
  }

  function persistRuntimeLogSnapshot(logs, entry) {
    const session = String((entry && entry.session) || root.__godottsxRuntimeLogSession || "");
    if (!session || !wx || !wx.env || !wx.env.USER_DATA_PATH || typeof wx.getFileSystemManager !== "function") {
      return;
    }
    try {
      const fsManager = wx.getFileSystemManager();
      if (!fsManager) {
        return;
      }
      const safeSession = session.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 80);
      const filePath = String(wx.env.USER_DATA_PATH).replace(/\/+$/, "") + "/godottsx-runtime-log-" + safeSession + ".json";
      const hasAsyncWrite = typeof fsManager.writeFile === "function";
      const source = String(entry && entry.source || "");
      const immediate =
        !hasAsyncWrite ||
        (entry && entry.level === "error") ||
        Boolean(IMMEDIATE_PERSIST_RUNTIME_LOG_SOURCES[source]);
      if (immediate) {
        if (runtimeLogPersistTimer && typeof root.clearTimeout === "function") {
          root.clearTimeout(runtimeLogPersistTimer);
          runtimeLogPersistTimer = null;
        }
        if (typeof fsManager.writeFileSync === "function") {
          fsManager.writeFileSync(filePath, JSON.stringify({ session, logs: logs.slice(-200) }), "utf8");
        }
        return;
      }
      if (runtimeLogPersistTimer || typeof root.setTimeout !== "function") {
        return;
      }
      runtimeLogPersistTimer = root.setTimeout(function flushPersistedRuntimeLogsAsync() {
        runtimeLogPersistTimer = null;
        try {
          const latestLogs = Array.isArray(root.__godottsxRuntimeLogs) ? root.__godottsxRuntimeLogs.slice(-200) : [];
          fsManager.writeFile({
            filePath,
            data: JSON.stringify({ session, logs: latestLogs }),
            encoding: "utf8",
            fail: function ignoreWriteFailure() {},
          });
        } catch (writeError) {
          // Async persistence is best-effort.
        }
      }, 250);
    } catch (error) {
      // Persistent diagnostics are best-effort and must never affect game startup.
    }
  }

  function normalizeRuntimeLogArg(value, depth, seen) {
    if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    const nextDepth = Number(depth) || 0;
    if (value instanceof Error || isErrorLike(value)) {
      return {
        name: value.name,
        message: value.message,
        stack: value.stack,
      };
    }
    if (nextDepth >= 4) {
      return String(value);
    }
    const visited = seen || new WeakSet();
    if (Array.isArray(value)) {
      return value.slice(0, 20).map(function mapRuntimeLogArg(item) {
        return normalizeRuntimeLogArg(item, nextDepth + 1, visited);
      });
    }
    if (typeof value === "object") {
      if (visited.has(value)) {
        return "[Circular]";
      }
      visited.add(value);
      const result = {};
      for (const key of Object.keys(value).slice(0, 20)) {
        try {
          result[key] = normalizeRuntimeLogArg(value[key], nextDepth + 1, visited);
        } catch (error) {
          result[key] = "[Unreadable]";
        }
      }
      return result;
    }
    return String(value);
  }

  function isErrorLike(value) {
    return Boolean(
      value &&
        typeof value === "object" &&
        typeof value.message === "string" &&
        (typeof value.stack === "string" || typeof value.name === "string"),
    );
  }

  function installTiming() {
    const performance = ensureObjectProperty("performance", {
      now: function now() {
        return Date.now();
      },
    });
    if (typeof performance.now !== "function") {
      safeSetDefault(performance, "now", function now() {
        return Date.now();
      });
    }

    if (typeof root.requestAnimationFrame !== "function") {
      safeSetDefault(root, "requestAnimationFrame", function requestAnimationFrame(callback) {
        return root.setTimeout(function frame() {
          callback(performance.now());
        }, 16);
      });
    }
    wrapRequestAnimationFrame(performance);
    if (typeof root.cancelAnimationFrame !== "function") {
      safeSetDefault(root, "cancelAnimationFrame", function cancelAnimationFrame(handle) {
        root.clearTimeout(handle);
      });
    }
  }

  function wrapRequestAnimationFrame(performance) {
    const original = typeof root.requestAnimationFrame === "function" ? root.requestAnimationFrame : null;
    if (!original || original.__godottsxRafWrapped) {
      return;
    }
    const frameTimingStats = {
      count: 0,
      lastFrameAt: 0,
      sampleStartFrame: 0,
      sampleStartAt: 0,
      sampledFrames: 0,
      maxFrameGapMs: 0,
      avgFrameMs: 0,
      fps: 0,
    };
    safeSetValue(root, "__godottsxFrameTimingStats", frameTimingStats, { silent: true });
    const wrapped = function godottsxRequestAnimationFrame(callback) {
      if (
        !root.__godottsxRuntimeLogEndpoint &&
        !root.__godottsxRuntimeLogSession &&
        (Number(root.__godottsxRafRequestCount) || 0) >= 2
      ) {
        return original.call(this, callback);
      }
      root.__godottsxRafRequestCount = (Number(root.__godottsxRafRequestCount) || 0) + 1;
      const requestCount = root.__godottsxRafRequestCount;
      if (requestCount === 1 || requestCount % 60 === 0) {
        emitRuntimeLog("info", "request-animation-frame-requested", { count: requestCount });
      }
      return original.call(this, function godottsxAnimationFrame(time) {
        const frameNow = Date.now();
        root.__godottsxRafCallbackCount = (Number(root.__godottsxRafCallbackCount) || 0) + 1;
        const callbackCount = root.__godottsxRafCallbackCount;
        frameTimingStats.count = callbackCount;
        if (frameTimingStats.lastFrameAt > 0 && callbackCount >= 5) {
          const gapMs = Math.max(0, frameNow - frameTimingStats.lastFrameAt);
          if (gapMs > frameTimingStats.maxFrameGapMs) {
            frameTimingStats.maxFrameGapMs = gapMs;
          }
          if (frameTimingStats.sampleStartAt === 0) {
            frameTimingStats.sampleStartFrame = callbackCount - 1;
            frameTimingStats.sampleStartAt = frameTimingStats.lastFrameAt;
          }
          frameTimingStats.sampledFrames = callbackCount - frameTimingStats.sampleStartFrame;
          const totalSampledMs = frameNow - frameTimingStats.sampleStartAt;
          if (frameTimingStats.sampledFrames > 0 && totalSampledMs > 0) {
            frameTimingStats.avgFrameMs = Number((totalSampledMs / frameTimingStats.sampledFrames).toFixed(2));
            frameTimingStats.fps = Number(((frameTimingStats.sampledFrames * 1000) / totalSampledMs).toFixed(2));
          }
        }
        frameTimingStats.lastFrameAt = frameNow;
        if (callbackCount === 1 || callbackCount % 60 === 0) {
          emitRuntimeLog("info", "request-animation-frame-fired", {
            count: callbackCount,
            time: Number.isFinite(Number(time)) ? Number(time) : performance.now(),
            avgFrameMs: frameTimingStats.avgFrameMs,
            maxFrameGapMs: frameTimingStats.maxFrameGapMs,
            fps: frameTimingStats.fps,
          });
        }
        const callbackResult = callback(time);
        if (
          (root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession) &&
          (callbackCount === 3 || callbackCount === 10 || callbackCount === 30)
        ) {
          probeWebGLFramePixels(callbackCount);
        }
        return callbackResult;
      });
    };
    try {
      Object.defineProperty(wrapped, "__godottsxRafWrapped", { value: true });
    } catch (error) {
      wrapped.__godottsxRafWrapped = true;
    }
    safeSetValue(root, "requestAnimationFrame", wrapped);
  }

  function installLocation() {
    const location = ensureObjectProperty("location", {
      href: "wechatgame://game.js",
      origin: "wechatgame://",
      protocol: "wechatgame:",
      host: "",
      pathname: "/game.js",
    });
    safeSetDefault(location, "href", "wechatgame://game.js");
    safeSetDefault(location, "origin", "wechatgame://");
    safeSetDefault(location, "protocol", "wechatgame:");
    safeSetDefault(location, "host", "");
    safeSetDefault(location, "pathname", "/game.js");

    safeSetDefault(root, "isSecureContext", true);
    safeSetDefault(root, "crossOriginIsolated", false);

    const windowWidth = Number(systemInfo.windowWidth || systemInfo.screenWidth) || 750;
    const windowHeight = Number(systemInfo.windowHeight || systemInfo.screenHeight) || 1334;
    const screenWidth = Number(systemInfo.screenWidth || windowWidth) || windowWidth;
    const screenHeight = Number(systemInfo.screenHeight || windowHeight) || windowHeight;
    const pixelRatio = Number(systemInfo.pixelRatio) || 1;
    if (wx) {
      safeSetValue(root, "devicePixelRatio", pixelRatio);
      safeSetValue(root, "innerWidth", windowWidth);
      safeSetValue(root, "innerHeight", windowHeight);
    } else {
      safeSetDefault(root, "devicePixelRatio", pixelRatio);
      safeSetDefault(root, "innerWidth", windowWidth);
      safeSetDefault(root, "innerHeight", windowHeight);
    }

    const screen = ensureObjectProperty("screen", {});
    if (wx) {
      safeSetValue(screen, "width", screenWidth);
      safeSetValue(screen, "height", screenHeight);
      safeSetValue(screen, "availWidth", screenWidth);
      safeSetValue(screen, "availHeight", screenHeight);
    } else {
      safeSetDefault(screen, "width", screenWidth);
      safeSetDefault(screen, "height", screenHeight);
      safeSetDefault(screen, "availWidth", screenWidth);
      safeSetDefault(screen, "availHeight", screenHeight);
    }
  }

  function installNavigator() {
    const language = normalizeLanguage(systemInfo.language || systemInfo.lang || "zh_CN");
    const navigator = ensureObjectProperty("navigator", {});
    safeSetDefault(
      navigator,
      "userAgent",
      "Mozilla/5.0 (Linux; Android 12; WeChat MiniGame) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile MicroMessenger/8.0.0 MiniGame",
    );
    safeSetDefault(navigator, "language", language);
    safeSetDefault(navigator, "languages", [language]);
    safeSetDefault(navigator, "platform", String(systemInfo.platform || "wechat"));
    safeSetDefault(navigator, "hardwareConcurrency", 4);
  }

  function installDialogFallbacks() {
    if (typeof safeGetValue(root, "alert") === "function") {
      return;
    }
    safeSetDefault(root, "alert", function alert(message) {
      const text = message == null ? "" : String(message);
      if (/Your browser seems not to support WebGL 2/i.test(text)) {
        emitRuntimeLog("info", "window-alert-skipped", { reason: "godot-webgl2-probe" });
        return;
      }
      emitRuntimeLog("warn", "window-alert", { message: text });
    });
  }

  function installBinaryObjectFallbacks() {
    if (typeof safeGetValue(root, "Blob") !== "function") {
      safeSetDefault(root, "Blob", function MiniBlob(parts, options) {
        this.parts = Array.isArray(parts) ? parts.slice() : [];
        this.type = options && options.type ? String(options.type) : "";
        this.size = this.parts.reduce(function sumBlobPart(total, part) {
          if (typeof part === "string") {
            return total + part.length;
          }
          if (part && typeof part.byteLength === "number") {
            return total + part.byteLength;
          }
          if (part && typeof part.length === "number") {
            return total + part.length;
          }
          return total;
        }, 0);
      });
    }
    const url = ensureObjectProperty("URL", {});
    let objectUrlSeed = 0;
    if (!url.__godottsxCreateObjectURLPatched) {
      safeSetValue(url, "__godottsxCreateObjectURLPatched", true);
      safeSetValue(url, "createObjectURL", function createObjectURL(value) {
        objectUrlSeed += 1;
        const dataUrl = createDataUrlFromBlob(value);
        emitRuntimeLog("warn", "create-object-url-fallback", {
          size: value && typeof value.size === "number" ? value.size : 0,
          type: value && value.type ? String(value.type) : "",
          strategy: dataUrl ? "data-url" : "opaque-url",
        });
        if (dataUrl) {
          return dataUrl;
        }
        return "blob:godottsx/" + objectUrlSeed;
      });
    }
    if (typeof url.revokeObjectURL !== "function") {
      safeSetDefault(url, "revokeObjectURL", function revokeObjectURL() {});
    }
  }

  function createDataUrlFromBlob(value) {
    const type = value && value.type ? String(value.type) : "";
    if (!/^image\//i.test(type) || !Array.isArray(value.parts)) {
      return "";
    }
    const bytes = concatBlobParts(value.parts);
    if (!bytes || bytes.byteLength > 256 * 1024) {
      return "";
    }
    const encoded = bytesToBase64(bytes);
    return encoded ? "data:" + type + ";base64," + encoded : "";
  }

  function concatBlobParts(parts) {
    const chunks = [];
    let total = 0;
    for (const part of parts) {
      const chunk = blobPartToUint8Array(part);
      chunks.push(chunk);
      total += chunk.byteLength;
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  }

  function blobPartToUint8Array(part) {
    if (!part) {
      return new Uint8Array(0);
    }
    if (part instanceof Uint8Array) {
      return part;
    }
    if (isRawBufferLike(part)) {
      return new Uint8Array(part);
    }
    if (isArrayBufferViewLike(part)) {
      return new Uint8Array(part.buffer, part.byteOffset || 0, part.byteLength);
    }
    if (typeof part === "string") {
      const bytes = new Uint8Array(part.length);
      for (let i = 0; i < part.length; i += 1) {
        bytes[i] = part.charCodeAt(i) & 255;
      }
      return bytes;
    }
    return new Uint8Array(0);
  }

  function bytesToBase64(bytes) {
    try {
      if (wx && typeof wx.arrayBufferToBase64 === "function") {
        return wx.arrayBufferToBase64(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      }
    } catch (error) {
      // Fall back to btoa/manual encoding below.
    }
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    if (typeof root.btoa === "function") {
      return root.btoa(binary);
    }
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let output = "";
    for (let i = 0; i < binary.length; i += 3) {
      const first = binary.charCodeAt(i);
      const second = i + 1 < binary.length ? binary.charCodeAt(i + 1) : 0;
      const third = i + 2 < binary.length ? binary.charCodeAt(i + 2) : 0;
      const triplet = (first << 16) | (second << 8) | third;
      output += alphabet[(triplet >> 18) & 63];
      output += alphabet[(triplet >> 12) & 63];
      output += i + 1 < binary.length ? alphabet[(triplet >> 6) & 63] : "=";
      output += i + 2 < binary.length ? alphabet[triplet & 63] : "=";
    }
    return output;
  }

  function ensureObjectProperty(name, fallback) {
    const current = safeGetValue(root, name);
    if (current && (typeof current === "object" || typeof current === "function")) {
      return current;
    }
    safeSetValue(root, name, fallback);
    const installed = safeGetValue(root, name);
    return installed && (typeof installed === "object" || typeof installed === "function") ? installed : fallback;
  }

  function safeSetDefault(target, name, value) {
    const current = safeGetValue(target, name);
    if (current !== undefined && current !== null && current !== "") {
      return current;
    }
    safeSetValue(target, name, value);
    return safeGetValue(target, name);
  }

  function safeGetValue(target, name) {
    try {
      return target[name];
    } catch (error) {
      warn("Unable to read host property: " + String(name), error);
      return undefined;
    }
  }

  function safeSetValue(target, name, value, options) {
    const silent = Boolean(options && options.silent);
    try {
      target[name] = value;
      if (target[name] === value) {
        return true;
      }
    } catch (error) {
      // Some WeChat DevTools globals are accessor-only properties.
    }
    try {
      Object.defineProperty(target, name, {
        value,
        configurable: true,
        enumerable: true,
        writable: true,
      });
      return true;
    } catch (error) {
      if (!silent) {
        warn("Unable to patch read-only host property: " + String(name), error);
      }
      return false;
    }
  }

  function isNativeDomEvent(event) {
    if (!event || typeof event !== "object") {
      return false;
    }
    if (typeof Event === "function" && event instanceof Event) {
      return true;
    }
    const tag = Object.prototype.toString.call(event);
    return tag !== "[object Object]" && /Event\]$/.test(tag);
  }

  function isDomEventTypeMismatchError(error) {
    const message = error && error.message ? String(error.message) : String(error || "");
    return /not of type ['"]?Event['"]?/i.test(message);
  }

  function invokeOptionalNativeDispatchEvent(target, nativeDispatchEvent, event, targetName) {
    if (!nativeDispatchEvent) {
      return true;
    }
    if (!isNativeDomEvent(event) && (typeof Event === "function" || target.__godottsxNativeDispatchRequiresDomEvent === true)) {
      return true;
    }
    try {
      return nativeDispatchEvent.call(target, event);
    } catch (error) {
      if (!isNativeDomEvent(event) && isDomEventTypeMismatchError(error)) {
        safeSetValue(target, "__godottsxNativeDispatchRequiresDomEvent", true, { silent: true });
        return true;
      }
      emitAdapterLog("warn", "event-target-native-dispatch-failed", {
        type: event && event.type,
        target: targetName,
        error,
      });
      return true;
    }
  }

  function installEventTarget(target) {
    if (!target || target.__godottsxEventTargetWrapped) {
      return;
    }
    const nativeAddEventListener = typeof target.addEventListener === "function" ? target.addEventListener : null;
    const nativeRemoveEventListener = typeof target.removeEventListener === "function" ? target.removeEventListener : null;
    const nativeDispatchEvent = typeof target.dispatchEvent === "function" ? target.dispatchEvent : null;
    if (nativeEventTargetAdders && nativeAddEventListener) {
      nativeEventTargetAdders.set(target, nativeAddEventListener);
    }
    safeSetValue(target, "addEventListener", function addEventListener(type, listener, options) {
      addListener(target, type, listener);
      if (nativeAddEventListener) {
        try {
          nativeAddEventListener.call(target, type, listener, options);
        } catch (error) {
          emitAdapterLog("warn", "event-target-native-add-failed", { type, error });
        }
      }
    });
    safeSetValue(target, "removeEventListener", function removeEventListener(type, listener, options) {
      removeListener(target, type, listener);
      if (nativeRemoveEventListener) {
        try {
          nativeRemoveEventListener.call(target, type, listener, options);
        } catch (error) {
          emitAdapterLog("warn", "event-target-native-remove-failed", { type, error });
        }
      }
    });
    const dispatchEventWrapper = function dispatchEvent(event) {
      dispatch(target, event);
      return invokeOptionalNativeDispatchEvent(target, nativeDispatchEvent, event);
    };
    try {
      Object.defineProperty(dispatchEventWrapper, "__godottsxDispatchEventWrapper", { value: true });
    } catch (error) {
      dispatchEventWrapper.__godottsxDispatchEventWrapper = true;
    }
    safeSetValue(target, "dispatchEvent", dispatchEventWrapper, { silent: true });
    safeSetValue(target, "__godottsxEventTargetWrapped", true);
  }

  function installTouchEnvironment() {
    installTouchTargetProperties(root);

    const navigator = ensureObjectProperty("navigator", {});
    safeSetDefault(navigator, "maxTouchPoints", 1);
    safeSetDefault(navigator, "msMaxTouchPoints", 1);

    if (typeof safeGetValue(root, "TouchEvent") !== "function") {
      safeSetValue(root, "TouchEvent", function MiniGameTouchEvent(type, init) {
        return createHostEvent(type, init || {});
      });
    }
    if (typeof safeGetValue(root, "KeyboardEvent") !== "function") {
      safeSetValue(root, "KeyboardEvent", function MiniGameKeyboardEvent(type, init) {
        return createHostEvent(type, init || {});
      });
    }
    const document = safeGetValue(root, "document");
    if (document && typeof document === "object") {
      installTouchTargetProperties(document);
      installTouchTargetProperties(safeGetValue(document, "documentElement"));
      installTouchTargetProperties(safeGetValue(document, "body"));
    }
  }

  function installTouchTargetProperties(target) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
      return;
    }
    safeSetDefault(target, "ontouchstart", null);
    safeSetDefault(target, "ontouchmove", null);
    safeSetDefault(target, "ontouchend", null);
    safeSetDefault(target, "ontouchcancel", null);
  }

  function installWechatLifecycleAndInput() {
    const installed = [];
    registerWxEvent("onTouchStart", "touchstart", createTouchEvent);
    registerWxEvent("onTouchMove", "touchmove", createTouchEvent);
    registerWxEvent("onTouchEnd", "touchend", createTouchEvent);
    registerWxEvent("onTouchCancel", "touchcancel", createTouchEvent);
    registerWxKeyboardEvent("onKeyDown", "keydown");
    registerWxKeyboardEvent("onKeyUp", "keyup");
    registerWxEvent("onShow", "show", createLifecycleEvent);
    registerWxEvent("onHide", "hide", createLifecycleEvent);
    registerWxEvent("onWindowResize", "resize", createResizeEvent);
    installNativeDomKeyboardBridge(installed);
    safeSetValue(root, "__godottsxWechatInputLifecycle", {
      version: "0.1.0",
      installed: installed.slice(),
      dispatchTargets: ["window", "document", "screen-canvas"],
    });
    emitAdapterLog("info", "wechat-input-lifecycle-installed", root.__godottsxWechatInputLifecycle);

    function registerWxEvent(apiName, eventType, createEvent) {
      if (!wx || typeof wx[apiName] !== "function") {
        return;
      }
      try {
        wx[apiName](function handleWechatHostEvent(payload) {
          const event = createEvent(eventType, payload || {});
          recordWechatInputProbeEvent("wx-callback", event, {
            api: apiName,
            target: "wx",
          });
          dispatchWechatHostEvent(event);
        });
        installed.push({ api: apiName, event: eventType });
      } catch (error) {
        emitAdapterLog("warn", "wechat-input-lifecycle-register-failed", { api: apiName, error });
      }
    }

    function registerWxKeyboardEvent(apiName, eventType) {
      if (!wx || typeof wx[apiName] !== "function") {
        return;
      }
      try {
        wx[apiName](function handleWechatWxKeyEvent(payload) {
          handleWechatKeyboardInput(eventType, payload || {}, "wx", apiName);
        });
        installed.push({ api: apiName, event: eventType });
      } catch (error) {
        emitAdapterLog("warn", "wechat-input-lifecycle-register-failed", { api: apiName, error });
      }
    }
  }

  function inferDomKeyCodeFromKey(rawKey, keyCodeNum) {
    if (rawKey === " " || rawKey === "Space" || rawKey === "Spacebar") return "Space";
    if (rawKey === "Esc") return "Escape";
    if (rawKey === "Up") return "ArrowUp";
    if (rawKey === "Down") return "ArrowDown";
    if (rawKey === "Left") return "ArrowLeft";
    if (rawKey === "Right") return "ArrowRight";
    if (rawKey === "Shift") return "ShiftLeft";
    if (rawKey === "Control" || rawKey === "Ctrl") return "ControlLeft";
    if (rawKey === "Alt") return "AltLeft";
    if (rawKey === "Meta") return "MetaLeft";
    if (/^[a-zA-Z]$/.test(rawKey)) return "Key" + rawKey.toUpperCase();
    if (/^[0-9]$/.test(rawKey)) return "Digit" + rawKey;
    if (/^(?:Enter|Escape|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|F[1-9]|F1[0-2])$/.test(rawKey)) {
      return rawKey;
    }
    if (keyCodeNum >= 65 && keyCodeNum <= 90) return "Key" + String.fromCharCode(keyCodeNum);
    if (keyCodeNum >= 48 && keyCodeNum <= 57) return "Digit" + String.fromCharCode(keyCodeNum);
    if (keyCodeNum >= 112 && keyCodeNum <= 123) return "F" + String(keyCodeNum - 111);
    const byKeyCode = {
      8: "Backspace",
      9: "Tab",
      13: "Enter",
      16: "ShiftLeft",
      17: "ControlLeft",
      18: "AltLeft",
      27: "Escape",
      32: "Space",
      33: "PageUp",
      34: "PageDown",
      35: "End",
      36: "Home",
      37: "ArrowLeft",
      38: "ArrowUp",
      39: "ArrowRight",
      40: "ArrowDown",
      45: "Insert",
      46: "Delete",
      91: "MetaLeft",
      93: "MetaRight",
    };
    return byKeyCode[keyCodeNum] || rawKey || "";
  }

  function inferDomKeyFromCode(code, shiftActive) {
    if (code === "Space") return " ";
    if (code === "ShiftLeft" || code === "ShiftRight") return "Shift";
    if (code === "ControlLeft" || code === "ControlRight") return "Control";
    if (code === "AltLeft" || code === "AltRight") return "Alt";
    if (code === "MetaLeft" || code === "MetaRight") return "Meta";
    const letterMatch = /^Key([A-Z])$/.exec(code);
    if (letterMatch) return shiftActive ? letterMatch[1] : letterMatch[1].toLowerCase();
    const digitMatch = /^Digit([0-9])$/.exec(code);
    if (digitMatch) return digitMatch[1];
    return code || "";
  }

  function normalizeKeyboardIdentity(payload) {
    const rawCode = typeof payload.code === "string" ? payload.code.trim() : "";
    const rawKey = typeof payload.key === "string" ? payload.key : "";
    const keyCodeNum = numberOr(payload.keyCode != null ? payload.keyCode : payload.which, 0);
    const code = rawCode || inferDomKeyCodeFromKey(rawKey, keyCodeNum);
    const shiftActive =
      typeof payload.shiftKey === "boolean"
        ? payload.shiftKey
        : activeWechatKeys.has("ShiftLeft") || activeWechatKeys.has("ShiftRight");
    let key = rawKey;
    if (!key || key === "Space" || key === "Spacebar") {
      key = inferDomKeyFromCode(code, shiftActive);
    }
    return {
      code,
      key,
      keyCode: keyCodeNum,
      token: code || key,
    };
  }

  function createKeyboardEvent(type, payload, identity, repeat) {
    const shiftKey =
      typeof payload.shiftKey === "boolean"
        ? payload.shiftKey
        : activeWechatKeys.has("ShiftLeft") || activeWechatKeys.has("ShiftRight");
    const altKey =
      typeof payload.altKey === "boolean"
        ? payload.altKey
        : activeWechatKeys.has("AltLeft") || activeWechatKeys.has("AltRight");
    const ctrlKey =
      typeof payload.ctrlKey === "boolean"
        ? payload.ctrlKey
        : activeWechatKeys.has("ControlLeft") || activeWechatKeys.has("ControlRight");
    const metaKey =
      typeof payload.metaKey === "boolean"
        ? payload.metaKey
        : activeWechatKeys.has("MetaLeft") || activeWechatKeys.has("MetaRight");
    return createHostEvent(type, {
      code: identity.code,
      key: identity.key,
      keyCode: identity.keyCode,
      which: identity.keyCode,
      repeat: Boolean(repeat),
      shiftKey,
      altKey,
      ctrlKey,
      metaKey,
      location: numberOr(payload.location, 0),
      timeStamp: numberOr(payload.timeStamp, Date.now()),
      __godottsxSyntheticKeyboardEvent: true,
    });
  }

  function handleWechatKeyboardInput(eventType, payload, source, apiName) {
    const identity = normalizeKeyboardIdentity(payload || {});
    if (!identity.token) {
      return null;
    }
    const now = Date.now();
    let repeat = false;
    if (eventType === "keydown") {
      const existing = activeWechatKeys.get(identity.token);
      if (existing) {
        if (existing.source !== source) {
          return null;
        }
        repeat = typeof payload.repeat === "boolean" ? payload.repeat : true;
      } else {
        activeWechatKeys.set(identity.token, {
          source,
          downAt: now,
          code: identity.code,
          key: identity.key,
        });
      }
    } else if (eventType === "keyup") {
      const existing = activeWechatKeys.get(identity.token);
      if (existing) {
        if (existing.source !== source && now - existing.downAt < 50) {
          return null;
        }
        activeWechatKeys.delete(identity.token);
        lastWechatKeyUpByToken.set(identity.token, { source, upAt: now });
      } else {
        const lastUp = lastWechatKeyUpByToken.get(identity.token);
        if (lastUp && lastUp.source !== source && now - lastUp.upAt < 50) {
          return null;
        }
        lastWechatKeyUpByToken.set(identity.token, { source, upAt: now });
      }
    }
    const event = createKeyboardEvent(eventType, payload || {}, identity, repeat);
    recordWechatInputProbeEvent("wx-callback", event, {
      api: apiName,
      target: source,
    });
    dispatchWechatHostEvent(event);
    return event;
  }

  function releaseAllActiveWechatKeys(reason) {
    if (activeWechatKeys.size === 0) {
      return;
    }
    const entries = Array.from(activeWechatKeys.entries());
    activeWechatKeys.clear();
    const now = Date.now();
    for (let i = 0; i < entries.length; i += 1) {
      const token = entries[i][0];
      const entry = entries[i][1];
      lastWechatKeyUpByToken.set(token, { source: "release", upAt: now });
      const event = createKeyboardEvent(
        "keyup",
        {},
        { code: entry.code, key: entry.key, keyCode: 0, token },
        false,
      );
      recordWechatInputProbeEvent("wx-callback", event, {
        api: String(reason || "releaseAllActiveWechatKeys"),
        target: "lifecycle",
      });
      dispatchWechatHostEvent(event);
    }
  }

  function installNativeDomKeyboardBridge(installed) {
    if (!nativeEventTargetAdders) {
      return;
    }
    const bridgeTarget = nativeEventTargetAdders.has(root)
      ? root
      : root.document && nativeEventTargetAdders.has(root.document)
        ? root.document
        : null;
    const nativeAdd = bridgeTarget ? nativeEventTargetAdders.get(bridgeTarget) : null;
    if (typeof nativeAdd !== "function") {
      return;
    }
    const onNativeDomKeyEvent = function onNativeDomKeyEvent(eventType, domEvent) {
      if (!domEvent || domEvent.__godottsxSyntheticKeyboardEvent === true) {
        return;
      }
      const targetTag = domEvent.target && typeof domEvent.target.tagName === "string"
        ? domEvent.target.tagName.toUpperCase()
        : "";
      if ((targetTag === "INPUT" || targetTag === "TEXTAREA") && !domEvent.target.readOnly) {
        return;
      }
      const canvas = getHostScreenCanvas();
      const identity = normalizeKeyboardIdentity(domEvent);
      if (!identity.token) {
        return;
      }
      const now = Date.now();
      if (canvas && domEvent.target === canvas) {
        if (eventType === "keydown") {
          const existing = activeWechatKeys.get(identity.token);
          if (existing && existing.source === "wx" && now - existing.downAt < 50) {
            if (typeof domEvent.stopImmediatePropagation === "function") {
              domEvent.stopImmediatePropagation();
            }
            return;
          }
          if (!existing) {
            activeWechatKeys.set(identity.token, {
              source: "dom-canvas",
              downAt: now,
              code: identity.code,
              key: identity.key,
            });
          }
        } else if (eventType === "keyup") {
          const lastUp = lastWechatKeyUpByToken.get(identity.token);
          if (lastUp && lastUp.source === "wx" && now - lastUp.upAt < 50) {
            if (typeof domEvent.stopImmediatePropagation === "function") {
              domEvent.stopImmediatePropagation();
            }
            return;
          }
          activeWechatKeys.delete(identity.token);
          lastWechatKeyUpByToken.set(identity.token, { source: "dom-canvas", upAt: now });
        }
        return;
      }
      const dispatched = handleWechatKeyboardInput(eventType, domEvent, "dom", "dom." + eventType);
      if (dispatched && dispatched.defaultPrevented && typeof domEvent.preventDefault === "function") {
        try {
          domEvent.preventDefault();
        } catch (error) {
          // ignore read-only preventDefault
        }
      }
    };
    try {
      nativeAdd.call(bridgeTarget, "keydown", function onDomKeyDown(ev) {
        onNativeDomKeyEvent("keydown", ev);
      }, true);
      nativeAdd.call(bridgeTarget, "keyup", function onDomKeyUp(ev) {
        onNativeDomKeyEvent("keyup", ev);
      }, true);
      nativeAdd.call(bridgeTarget, "blur", function onDomBlur() {
        releaseAllActiveWechatKeys("dom.blur");
      }, false);
      installed.push({ api: "dom.keydown", event: "keydown" });
      installed.push({ api: "dom.keyup", event: "keyup" });
    } catch (error) {
      emitAdapterLog("warn", "wechat-dom-keyboard-bridge-failed", { error });
    }
  }

  function createTouchEvent(type, payload) {
    const touches = normalizeWechatTouches(payload && payload.touches);
    let changedTouches = normalizeWechatTouches(payload && payload.changedTouches);
    if (changedTouches.length === 0 && payload && Array.isArray(payload.touches) && type !== "touchend" && type !== "touchcancel") {
      changedTouches = normalizeWechatTouches(payload.touches);
    }
    if ((type === "touchend" || type === "touchcancel") && changedTouches.length === 0) {
      changedTouches = inferReleasedWechatTouches(touches);
    }
    updateActiveWechatTouches(type, touches, changedTouches);
    return createHostEvent(type, {
      touches,
      changedTouches,
      targetTouches: touches,
      wxEvent: (root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession)
        ? normalizeRuntimeLogArg(payload)
        : null,
    });
  }

  function inferReleasedWechatTouches(currentTouches) {
    if (activeWechatTouches.size === 0) {
      return [];
    }
    const currentIds = new Set(currentTouches.map(touch => String(touch.identifier)));
    const released = [];
    for (const [identifier, touch] of activeWechatTouches.entries()) {
      if (!currentIds.has(identifier)) {
        released.push(Object.assign({}, touch));
      }
    }
    return released;
  }

  function updateActiveWechatTouches(type, touches, changedTouches) {
    if (type === "touchend" || type === "touchcancel") {
      for (const touch of changedTouches) {
        activeWechatTouches.delete(String(touch.identifier));
      }
      for (const touch of touches) {
        activeWechatTouches.set(String(touch.identifier), Object.assign({}, touch));
      }
      return;
    }
    for (const touch of touches) {
      activeWechatTouches.set(String(touch.identifier), Object.assign({}, touch));
    }
    for (const touch of changedTouches) {
      activeWechatTouches.set(String(touch.identifier), Object.assign({}, touch));
    }
  }

  function normalizeWechatTouches(touches) {
    if (!Array.isArray(touches)) {
      return [];
    }
    return touches.map(function normalizeWechatTouch(touch, index) {
      const clientX = numberOr(touch && (touch.clientX != null ? touch.clientX : touch.x), 0);
      const clientY = numberOr(touch && (touch.clientY != null ? touch.clientY : touch.y), 0);
      const identifier = numberOr(touch && (touch.identifier != null ? touch.identifier : touch.id), index);
      return {
        identifier,
        clientX,
        clientY,
        pageX: numberOr(touch && touch.pageX, clientX),
        pageY: numberOr(touch && touch.pageY, clientY),
        screenX: numberOr(touch && touch.screenX, clientX),
        screenY: numberOr(touch && touch.screenY, clientY),
        force: numberOr(touch && touch.force, 1),
        x: clientX,
        y: clientY,
      };
    });
  }

  function createLifecycleEvent(type, payload) {
    const hidden = type === "hide";
    if (hidden) {
      activeWechatTouches.clear();
      releaseAllActiveWechatKeys("wx.onHide");
    }
    const document = safeGetValue(root, "document");
    if (document && typeof document === "object") {
      safeSetValue(document, "hidden", hidden);
      safeSetValue(document, "visibilityState", hidden ? "hidden" : "visible");
    }
    return createHostEvent(type, {
      detail: normalizeRuntimeLogArg(payload),
      hidden,
      visibilityState: hidden ? "hidden" : "visible",
    });
  }

  function createResizeEvent(type, payload) {
    const size = payload && typeof payload === "object" ? payload.size || payload : {};
    const windowWidth = numberOr(size.windowWidth != null ? size.windowWidth : size.width, numberOr(root.innerWidth, 0));
    const windowHeight = numberOr(size.windowHeight != null ? size.windowHeight : size.height, numberOr(root.innerHeight, 0));
    if (windowWidth > 0) {
      safeSetValue(root, "innerWidth", windowWidth);
    }
    if (windowHeight > 0) {
      safeSetValue(root, "innerHeight", windowHeight);
    }
    const canvas = getHostScreenCanvas();
    if (canvas) {
      if (windowWidth > 0) {
        safeSetValue(canvas, "width", windowWidth);
        safeSetValue(canvas, "clientWidth", windowWidth);
      }
      if (windowHeight > 0) {
        safeSetValue(canvas, "height", windowHeight);
        safeSetValue(canvas, "clientHeight", windowHeight);
      }
    }
    return createHostEvent(type, {
      windowWidth,
      windowHeight,
      detail: normalizeRuntimeLogArg(payload),
    });
  }

  function createHostEvent(type, fields) {
    const event = Object.assign(
      {
        type,
        timeStamp: Date.now(),
        defaultPrevented: false,
        cancelBubble: false,
        preventDefault: function preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation: function stopPropagation() {
          this.cancelBubble = true;
        },
      },
      fields || {},
    );
    const canvas = getHostScreenCanvas();
    safeSetDefault(event, "target", canvas || root);
    safeSetDefault(event, "currentTarget", canvas || root);
    return event;
  }

  function dispatchWechatHostEvent(event) {
    if (!event || !event.type) {
      return;
    }
    const canvas = getHostScreenCanvas();
    if (canvas) {
      safeSetValue(event, "currentTarget", canvas);
      dispatchWechatHostEventToTarget(canvas, event, "canvas");
    }
    const document = safeGetValue(root, "document");
    if (document && typeof document === "object") {
      safeSetValue(event, "currentTarget", document);
      dispatchWechatHostEventToTarget(document, event, "document");
    }
    safeSetValue(event, "currentTarget", root);
    dispatchWechatHostEventToTarget(root, event, "window");
    recordWechatInputLifecycleEvent(event);
  }

  function dispatchWechatHostEventToTarget(target, event, targetName) {
    const dispatchEvent = target && typeof target.dispatchEvent === "function" ? target.dispatchEvent : null;
    if (dispatchEvent && dispatchEvent.__godottsxDispatchEventWrapper === true) {
      dispatchEvent.call(target, event);
    } else {
      dispatch(target, event);
      invokeOptionalNativeDispatchEvent(target, dispatchEvent, event, targetName);
    }
    recordWechatInputProbeEvent("dispatch", event, { target: targetName });
  }

  function recordWechatInputLifecycleEvent(event) {
    const counters = root.__godottsxWechatInputEventCounts || {};
    const type = String(event.type || "unknown");
    const count = Number(counters[type] || 0) + 1;
    counters[type] = count;
    safeSetValue(root, "__godottsxWechatInputEventCounts", counters);
    if (count !== 1 && count % 30 !== 0) {
      return;
    }
    emitAdapterLog("info", "wechat-input-lifecycle-event", {
      type,
      count,
      listenerCounts: getWechatInputListenerCounts(),
      touches: Array.isArray(event.touches) ? event.touches.length : 0,
      changedTouches: Array.isArray(event.changedTouches) ? event.changedTouches.length : 0,
      width: numberOr(event.windowWidth, numberOr(root.innerWidth, 0)),
      height: numberOr(event.windowHeight, numberOr(root.innerHeight, 0)),
    });
  }

  function recordWechatInputProbeEvent(kind, event, extra) {
    const type = String(event && event.type ? event.type : "unknown");
    const target = String(extra && extra.target ? extra.target : "");
    const probe = root.__godottsxWechatInputProbe || {
      schemaVersion: "godottsx-wechat-input-probe-v1",
      wxCallbackCounts: {},
      dispatchCounts: {},
      lastEvents: [],
    };
    if (kind === "wx-callback") {
      probe.wxCallbackCounts[type] = Number(probe.wxCallbackCounts[type] || 0) + 1;
    } else if (kind === "dispatch" && target) {
      probe.dispatchCounts[target] = probe.dispatchCounts[target] || {};
      probe.dispatchCounts[target][type] = Number(probe.dispatchCounts[target][type] || 0) + 1;
    }
    probe.lastEvents.push({
      kind,
      type,
      target,
      api: String(extra && extra.api ? extra.api : ""),
      touches: Array.isArray(event && event.touches) ? event.touches.length : 0,
      changedTouches: Array.isArray(event && event.changedTouches) ? event.changedTouches.length : 0,
      timestamp: Date.now(),
    });
    if (probe.lastEvents.length > 30) {
      probe.lastEvents.splice(0, probe.lastEvents.length - 30);
    }
    safeSetValue(root, "__godottsxWechatInputProbe", probe);
    if (kind === "wx-callback" && probe.wxCallbackCounts[type] === 1) {
      emitAdapterLog("info", "wechat-input-wx-callback", {
        type,
        api: String(extra && extra.api ? extra.api : ""),
        listenerCounts: getWechatInputListenerCounts(),
        touches: Array.isArray(event && event.touches) ? event.touches.length : 0,
        changedTouches: Array.isArray(event && event.changedTouches) ? event.changedTouches.length : 0,
      });
    }
  }

  function createWechatInputProbeState() {
    const probe = root.__godottsxWechatInputProbe || {};
    return {
      schemaVersion: "godottsx-wechat-input-probe-v1",
      lifecycle: root.__godottsxWechatInputLifecycle || null,
      touchEnvironment: getWechatTouchEnvironmentState(),
      listenerCounts: getWechatInputListenerCounts(),
      wxCallbackCounts: Object.assign({}, probe.wxCallbackCounts || {}),
      dispatchCounts: clonePlainObject(probe.dispatchCounts || {}),
      lastEvents: Array.isArray(probe.lastEvents) ? probe.lastEvents.slice() : [],
    };
  }

  function getWechatTouchEnvironmentState() {
    const document = safeGetValue(root, "document");
    const documentElement = document && typeof document === "object" ? safeGetValue(document, "documentElement") : null;
    const body = document && typeof document === "object" ? safeGetValue(document, "body") : null;
    const canvas = getHostScreenCanvas();
    return {
      window: getTouchTargetState(root),
      document: getTouchTargetState(document),
      documentElement: getTouchTargetState(documentElement),
      body: getTouchTargetState(body),
      canvas: getTouchTargetState(canvas),
    };
  }

  function getTouchTargetState(target) {
    return {
      present: Boolean(target),
      ontouchstart: Boolean(target && "ontouchstart" in target),
      ontouchmove: Boolean(target && "ontouchmove" in target),
      ontouchend: Boolean(target && "ontouchend" in target),
      ontouchcancel: Boolean(target && "ontouchcancel" in target),
      hasAddEventListener: Boolean(target && typeof target.addEventListener === "function"),
      hasDispatchEvent: Boolean(target && typeof target.dispatchEvent === "function"),
    };
  }

  function getWechatInputListenerCounts() {
    const document = safeGetValue(root, "document");
    const canvas = getHostScreenCanvas();
    return {
      window: getListenerCounts(root),
      document: getListenerCounts(document),
      canvas: getListenerCounts(canvas),
    };
  }

  function getListenerCounts(target) {
    const result = {};
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel", "keydown", "keyup"]) {
      result[type] = getListenerCount(target, type);
    }
    return result;
  }

  function getListenerCount(target, type) {
    if (!target) {
      return 0;
    }
    const byType = eventTargets.get(target);
    const listeners = byType && byType[String(type)];
    return Array.isArray(listeners) ? listeners.length : 0;
  }

  function clonePlainObject(value) {
    const cloned = {};
    for (const key of Object.keys(value || {})) {
      const entry = value[key];
      cloned[key] = entry && typeof entry === "object" ? Object.assign({}, entry) : entry;
    }
    return cloned;
  }

  function numberOr(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function installCanvasElement() {
    if (!safeGetValue(root, "HTMLCanvasElement")) {
      function MiniGameCanvasElement() {}
      Object.defineProperty(MiniGameCanvasElement, Symbol.hasInstance, {
        value: function hasInstance(value) {
          return Boolean(value && value.__godottsxCanvasElement === true);
        },
      });
      safeSetValue(root, "HTMLCanvasElement", MiniGameCanvasElement);
    }
  }

  function installDocument() {
    if (root.document) {
      patchDocument(root.document);
      return;
    }

    safeSetValue(root, "document", patchDocument({
      currentScript: {
        src: "wechatgame://game.js",
      },
      body: createElement("body"),
      documentElement: createElement("html"),
      createElement,
      getElementById: function getElementById(id) {
        if (isScreenCanvasId(id)) {
          return canvases[0] || createCanvas(id);
        }
        return null;
      },
      getElementsByTagName: function getElementsByTagName(tagName) {
        const normalized = String(tagName || "").toLowerCase();
        if (normalized === "canvas") {
          return canvases.length > 0 ? canvases.slice() : [createCanvas("godot-canvas")];
        }
        if (normalized === "script") {
          return [this.currentScript];
        }
        if (normalized === "body") {
          return [this.body];
        }
        return [];
      },
    }));
  }

  function patchDocument(document) {
    installEventTarget(document);
    safeSetValue(document, "currentScript", { src: "wechatgame://game.js" });
    safeSetValue(document, "head", createElement("head"));
    safeSetValue(document, "body", createElement("body"));
    safeSetValue(document, "documentElement", createElement("html"));
    installTouchTargetProperties(document);
    installTouchTargetProperties(document.body);
    installTouchTargetProperties(document.documentElement);
    safeSetValue(document, "createElement", createElement);
    safeSetValue(document, "getElementById", function getElementById(id) {
      if (isScreenCanvasId(id)) {
        return canvases[0] || createCanvas(String(id || "godot-canvas"));
      }
      return null;
    });
    safeSetValue(document, "getElementsByTagName", function getElementsByTagName(tagName) {
      const normalized = String(tagName || "").toLowerCase();
      if (normalized === "canvas") {
        return canvases.length > 0 ? canvases.slice() : [createCanvas("godot-canvas")];
      }
      if (normalized === "script") {
        return [this.currentScript];
      }
      if (normalized === "head") {
        return [this.head];
      }
      if (normalized === "body") {
        return [this.body];
      }
      return [];
    });
    safeSetValue(document, "querySelector", function querySelector(selector) {
      return queryDocumentSelector(document, selector);
    });
    safeSetValue(document, "querySelectorAll", function querySelectorAll(selector) {
      const element = queryDocumentSelector(document, selector);
      return element ? [element] : [];
    });
    return document;
  }

  function queryDocumentSelector(document, selector) {
    const normalized = String(selector || "").trim();
    if (!normalized) {
      return null;
    }
    if (normalized[0] === "#" && typeof document.getElementById === "function") {
      return document.getElementById(normalized.slice(1));
    }
    const lowered = normalized.toLowerCase();
    if (lowered === "canvas" && typeof document.getElementsByTagName === "function") {
      const canvasesByTag = document.getElementsByTagName("canvas");
      return canvasesByTag && canvasesByTag.length ? canvasesByTag[0] : null;
    }
    if (lowered === "body") {
      return document.body || null;
    }
    if (lowered === "html" || lowered === ":root") {
      return document.documentElement || null;
    }
    return null;
  }

  function createElement(tagName) {
    const normalized = String(tagName || "").toLowerCase();
    recordHostActivity("document.createElement.shim", { tagName: normalized });
    if (normalized === "canvas") {
      const width = Number(systemInfo.windowWidth || systemInfo.screenWidth) || 750;
      const height = Number(systemInfo.windowHeight || systemInfo.screenHeight) || 1334;
      return createFallbackCanvas(width, height);
    }
    const element = {
      tagName: normalized.toUpperCase(),
      __godottsxDomShimElement: true,
      style: {},
      children: [],
      appendChild: function appendChild(child) {
        this.children.push(child);
        safeSetValue(child, "parentNode", this);
        return child;
      },
      removeChild: function removeChild(child) {
        const index = this.children.indexOf(child);
        if (index >= 0) {
          this.children.splice(index, 1);
        }
        if (child && child.parentNode === this) {
          safeSetValue(child, "parentNode", null);
        }
        return child;
      },
      setAttribute: function setAttribute(name, value) {
        safeSetValue(this, name, String(value));
      },
      getAttribute: function getAttribute(name) {
        const value = safeGetValue(this, name);
        return value == null ? null : String(value);
      },
      remove: function remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === "function") {
          this.parentNode.removeChild(this);
        }
      },
    };
    installEventTarget(element);
    return element;
  }

  function createCanvas(id) {
    const width = Number(systemInfo.windowWidth || systemInfo.screenWidth) || 750;
    const height = Number(systemInfo.windowHeight || systemInfo.screenHeight) || 1334;
    let canvas = getHostScreenCanvas();
    let source = canvas ? "host-screen-canvas" : "wx.createCanvas";

    if (!canvas && wx && typeof wx.createCanvas === "function") {
      canvas = wx.createCanvas();
    }
    if (!canvas) {
      canvas = createFallbackCanvas(width, height);
      source = "fallback-canvas";
    }

    canvasSeed += 1;
    safeSetDefault(canvas, "id", id || "godottsx-canvas-" + canvasSeed);
    safeSetDefault(canvas, "type", "canvas");
    safeSetDefault(canvas, "width", width);
    safeSetDefault(canvas, "height", height);
    safeSetDefault(canvas, "clientWidth", getNumberProperty(canvas, "width", width));
    safeSetDefault(canvas, "clientHeight", getNumberProperty(canvas, "height", height));
    const style = safeSetDefault(canvas, "style", {});
    if (style && typeof style === "object") {
      safeSetDefault(style, "width", width + "px");
      safeSetDefault(style, "height", height + "px");
      safeSetDefault(style, "display", "block");
    }
    const canvasParent = createElement("body");
    safeSetValue(canvas, "parentElement", canvasParent);
    safeSetValue(canvas, "parentNode", canvasParent);
    if (getNumberProperty(canvas, "tabIndex", -1) < 0) {
      safeSetValue(canvas, "tabIndex", 0, { silent: true });
    }
    safeSetValue(canvas, "__godottsxCanvasElement", true);
    installTouchTargetProperties(canvas);
    wrapCanvasGetContext(canvas);
    safeSetDefault(canvas, "getBoundingClientRect", function getBoundingClientRect() {
      const clientWidth = getNumberProperty(canvas, "clientWidth", getNumberProperty(canvas, "width", width));
      const clientHeight = getNumberProperty(canvas, "clientHeight", getNumberProperty(canvas, "height", height));
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: clientWidth,
        bottom: clientHeight,
        width: clientWidth,
        height: clientHeight,
      };
    });
    safeSetDefault(canvas, "focus", function focus() {});
    safeSetDefault(canvas, "blur", function blur() {});
    installEventTarget(canvas);
    exposeScreenCanvas(canvas);
    screenCanvas = canvas;
    if (canvases.indexOf(canvas) < 0) {
      canvases.push(canvas);
    }
    emitAdapterLog("info", "canvas-created", {
      id: safeGetValue(canvas, "id"),
      source,
      width: getNumberProperty(canvas, "width", width),
      height: getNumberProperty(canvas, "height", height),
      clientWidth: getNumberProperty(canvas, "clientWidth", width),
      clientHeight: getNumberProperty(canvas, "clientHeight", height),
    });
    return canvas;
  }

  function getHostScreenCanvas() {
    if (isUsableCanvas(screenCanvas)) {
      return screenCanvas;
    }
    const rootCanvas = safeGetValue(root, "canvas");
    if (isUsableCanvas(rootCanvas)) {
      return rootCanvas;
    }
    const gameGlobal = safeGetValue(root, "GameGlobal");
    if (gameGlobal && typeof gameGlobal === "object") {
      const gameGlobalCanvas = safeGetValue(gameGlobal, "canvas");
      if (isUsableCanvas(gameGlobalCanvas)) {
        return gameGlobalCanvas;
      }
    }
    return null;
  }

  function isUsableCanvas(value) {
    return Boolean(value && typeof value === "object" && typeof value.getContext === "function");
  }

  function isScreenCanvasId(id) {
    const normalized = String(id || "");
    if (normalized === "canvas" || normalized === "godot-canvas") {
      return true;
    }
    const canvas = getHostScreenCanvas();
    return Boolean(canvas && normalized && normalized === String(safeGetValue(canvas, "id") || ""));
  }

  function exposeScreenCanvas(canvas) {
    safeSetValue(root, "canvas", canvas);
    const gameGlobal = safeGetValue(root, "GameGlobal");
    if (gameGlobal && typeof gameGlobal === "object") {
      safeSetValue(gameGlobal, "canvas", canvas);
    }
  }

  function getNumberProperty(target, name, fallback) {
    const value = Number(safeGetValue(target, name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  function createFallbackCanvas(width, height) {
    return {
      width,
      height,
      __godottsxCanvasElement: true,
      __godottsxFallbackCanvas: true,
      style: {},
      getContext: function getContext(type) {
        const contextType = String(type || "");
        recordHostActivity("fallback-canvas.getContext", { type: contextType });
        if (isWebGLContextType(contextType)) {
          return createProbeWebGLContext(contextType);
        }
        warn("Using fallback canvas context for " + contextType + ". Use wx.createCanvas in WeChat.");
        return null;
      },
    };
  }

  function isWebGLContextType(type) {
    return type === "webgl" || type === "experimental-webgl" || type === "webgl2";
  }

  function createProbeWebGLContext(type) {
    return {
      __godottsxProbeWebGLContext: true,
      type,
      canvas: null,
      getExtension: function getExtension() {
        return null;
      },
      getSupportedExtensions: function getSupportedExtensions() {
        return [];
      },
      isContextLost: function isContextLost() {
        return false;
      },
      getParameter: function getParameter() {
        return null;
      },
    };
  }

  function wrapCanvasGetContext(canvas) {
    const original = canvas && typeof canvas.getContext === "function" ? canvas.getContext : null;
    if (!original || original.__godottsxGetContextWrapped) {
      return;
    }
    const wrapped = function godottsxCanvasGetContext(type) {
      const contextType = String(type || "");
      recordHostActivity("canvas.getContext", { type: contextType });
      if (!isWebGLContextType(contextType)) {
        return original.apply(this, arguments);
      }
      const attributes = sanitizeWebGLContextAttributes(arguments.length > 1 ? arguments[1] : undefined);
      let context = null;
      try {
        context = original.call(this, contextType, attributes);
      } catch (error) {
        warn("wx canvas getContext failed for " + contextType + " with sanitized attributes.", error);
      }
      if (!context && arguments.length > 1) {
        try {
          context = original.call(this, contextType);
        } catch (error) {
          warn("wx canvas getContext failed for " + contextType + " without attributes.", error);
        }
      }
      recordHostActivity("canvas.getContext.result", {
        type: contextType,
        hasContext: Boolean(context),
      });
      if (contextType === "webgl" || contextType === "webgl2") {
        if (context) {
          safeSetValue(root, "__godottsxPrimaryWebGLContext", context, { silent: true });
          wrapWebGLContext(context, canvas, contextType);
        }
        emitRuntimeLog("info", "canvas-get-context-result", {
          type: contextType,
          hasContext: Boolean(context),
          canvasId: String(safeGetValue(canvas, "id") || ""),
          width: getNumberProperty(canvas, "width", 0),
          height: getNumberProperty(canvas, "height", 0),
          attributes,
        });
      }
      return context;
    };
    try {
      Object.defineProperty(wrapped, "__godottsxGetContextWrapped", {
        value: true,
      });
    } catch (error) {
      wrapped.__godottsxGetContextWrapped = true;
    }
    safeSetValue(canvas, "getContext", wrapped);
  }

  function wrapWebGLContext(context, canvas, contextType) {
    if (!context || context.__godottsxWebGLWrapped) {
      return;
    }
    const counters = {};
    const runtimeLoggingActive = Boolean(root.__godottsxRuntimeLogEndpoint || root.__godottsxRuntimeLogSession);
    if (runtimeLoggingActive) {
      const wrapMethod = function wrapMethod(name, sampleEvery) {
        const original = context[name];
        if (typeof original !== "function") {
          return;
        }
        try {
          context[name] = function godottsxWebGLMethod() {
            counters[name] = (counters[name] || 0) + 1;
            const count = counters[name];
            if (count === 1 || (sampleEvery > 0 && count % sampleEvery === 0)) {
              emitRuntimeLog("info", "webgl-call", {
                method: name,
                count,
                contextType,
                canvasId: String(safeGetValue(canvas, "id") || ""),
                width: getNumberProperty(canvas, "width", 0),
                height: getNumberProperty(canvas, "height", 0),
                args: normalizeWebGLArgs(arguments),
              });
            }
            return original.apply(this, arguments);
          };
        } catch (error) {
          // Some host contexts expose read-only methods. Diagnostics are best-effort.
        }
      };
      wrapMethod("clearColor", 60);
      wrapMethod("clear", 60);
      wrapMethod("viewport", 60);
      wrapMethod("drawArrays", 60);
      wrapMethod("drawElements", 60);
      wrapMethod("flush", 60);
      wrapMethod("finish", 60);
    }
    try {
      const exts = typeof context.getSupportedExtensions === "function" ? (context.getSupportedExtensions() || []) : [];
      const version = typeof context.getParameter === "function" ? String(context.getParameter(context.VERSION) || "") : "";
      const maxFragmentUniformVectors = typeof context.getParameter === "function" ? context.getParameter(context.MAX_FRAGMENT_UNIFORM_VECTORS) : null;
      const maxUniformBlockSize = typeof context.getParameter === "function" && context.MAX_UNIFORM_BLOCK_SIZE ? context.getParameter(context.MAX_UNIFORM_BLOCK_SIZE) : null;
      if (
        Number(maxFragmentUniformVectors) > 0 &&
        Number(maxFragmentUniformVectors) <= 261 &&
        Number(maxUniformBlockSize) > 0 &&
        Number(maxUniformBlockSize) <= 16384 &&
        /Chromium/.test(version) &&
        typeof console !== "undefined" &&
        typeof console.warn === "function"
      ) {
        console.warn("[GodotTSX] 检测到微信开发者工具正以 --disable-gpu (SwiftShader) 软件渲染模式运行，3D PBR 光照可能偏暗/全黑；请完全退出微信开发者工具后不带 --disable-gpu 重新启动（开启硬件 GPU 加速）。");
      }
      emitRuntimeLog("info", "webgl-context-capabilities", {
        contextType,
        width: getNumberProperty(canvas, "width", 0),
        height: getNumberProperty(canvas, "height", 0),
        drawingBufferWidth: Number(context.drawingBufferWidth || 0),
        drawingBufferHeight: Number(context.drawingBufferHeight || 0),
        renderer: typeof context.getParameter === "function" ? String(context.getParameter(context.RENDERER) || "") : "",
        vendor: typeof context.getParameter === "function" ? String(context.getParameter(context.VENDOR) || "") : "",
        version,
        maxFragmentUniformVectors,
        maxVertexUniformVectors: typeof context.getParameter === "function" ? context.getParameter(context.MAX_VERTEX_UNIFORM_VECTORS) : null,
        maxUniformBlockSize,
        maxFragmentUniformBlocks: typeof context.getParameter === "function" && context.MAX_FRAGMENT_UNIFORM_BLOCKS ? context.getParameter(context.MAX_FRAGMENT_UNIFORM_BLOCKS) : null,
        maxUniformBufferBindings: typeof context.getParameter === "function" && context.MAX_UNIFORM_BUFFER_BINDINGS ? context.getParameter(context.MAX_UNIFORM_BUFFER_BINDINGS) : null,
        extensionsCount: exts.length,
        hasColorBufferFloat: exts.indexOf("EXT_color_buffer_float") >= 0,
        hasTextureFloatLinear: exts.indexOf("OES_texture_float_linear") >= 0,
      });
    } catch (error) {
      // Capability probe must remain best-effort.
    }
    try {
      Object.defineProperty(context, "__godottsxWebGLWrapped", { value: true });
      Object.defineProperty(context, "__godottsxWebGLCounters", { value: counters });
    } catch (error) {
      context.__godottsxWebGLWrapped = true;
      context.__godottsxWebGLCounters = counters;
    }
  }

  function probeWebGLFramePixels(frameCount) {
    try {
      const gl = safeGetValue(root, "__godottsxPrimaryWebGLContext");
      if (!gl || typeof gl.readPixels !== "function" || typeof gl.getParameter !== "function") {
        return;
      }
      const w = Number(gl.drawingBufferWidth || (gl.canvas && gl.canvas.width) || 0);
      const h = Number(gl.drawingBufferHeight || (gl.canvas && gl.canvas.height) || 0);
      if (w <= 0 || h <= 0) {
        return;
      }
      const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      if (prevFbo !== null) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      const glErrorBefore = typeof gl.getError === "function" ? gl.getError() : 0;
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const glErrorAfter = typeof gl.getError === "function" ? gl.getError() : 0;
      if (prevFbo !== null) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
      }
      let pitchBlack = 0;
      let nonBlack = 0;
      let warmSunlit = 0;
      let blueCourt = 0;
      let backgroundGray = 0;
      const total = w * h;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        if (r <= 8 && g <= 8 && b <= 8) {
          pitchBlack += 1;
        } else {
          nonBlack += 1;
        }
        if (r > 150 && g > 100 && r > b + 20) {
          warmSunlit += 1;
        }
        if (b > r + 12 && b > 75 && r < 120) {
          blueCourt += 1;
        }
        if (Math.abs(r - 105) <= 12 && Math.abs(g - 98) <= 12 && Math.abs(b - 92) <= 12) {
          backgroundGray += 1;
        }
      }
      const counters = gl.__godottsxWebGLCounters || {};
      const sampleAt = function sampleAt(nx, ny) {
        const sx = Math.max(0, Math.min(w - 1, Math.floor(w * nx)));
        const sy = Math.max(0, Math.min(h - 1, Math.floor(h * ny)));
        const idx = (sy * w + sx) * 4;
        return [pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3]];
      };
      emitRuntimeLog("info", "webgl-frame-pixel-probe", {
        frameCount,
        width: w,
        height: h,
        hadBoundFbo: prevFbo !== null,
        glErrorBefore,
        glErrorAfter,
        drawElementsCount: Number(counters.drawElements || 0),
        drawArraysCount: Number(counters.drawArrays || 0),
        pitchBlackRatio: Number((pitchBlack / total).toFixed(4)),
        nonBlackRatio: Number((nonBlack / total).toFixed(4)),
        warmSunlitRatio: Number((warmSunlit / total).toFixed(4)),
        blueCourtRatio: Number((blueCourt / total).toFixed(4)),
        backgroundGrayRatio: Number((backgroundGray / total).toFixed(4)),
        samples: {
          bottomCenter: sampleAt(0.5, 0.2),
          lowerLeft: sampleAt(0.35, 0.25),
          center: sampleAt(0.5, 0.5),
          topCenter: sampleAt(0.5, 0.8),
        },
      });
    } catch (error) {
      emitRuntimeLog("warn", "webgl-frame-pixel-probe-failed", { frameCount, error });
    }
  }

  function normalizeWebGLArgs(args) {
    const result = [];
    for (let index = 0; index < Math.min(args.length, 6); index += 1) {
      const value = args[index];
      if (typeof value === "number" || typeof value === "boolean" || typeof value === "string") {
        result.push(value);
      } else if (value == null) {
        result.push(value);
      } else {
        result.push(Object.prototype.toString.call(value));
      }
    }
    return result;
  }

  function sanitizeWebGLContextAttributes(attributes) {
    const source = attributes && typeof attributes === "object" ? attributes : {};
    const allowed = {};
    for (const key of [
      "alpha",
      "depth",
      "stencil",
      "antialias",
      "premultipliedAlpha",
      "preserveDrawingBuffer",
      "failIfMajorPerformanceCaveat",
      "xrCompatible",
      "desynchronized",
    ]) {
      if (typeof source[key] === "boolean") {
        allowed[key] = source[key];
      }
    }
    if (typeof source.powerPreference === "string") {
      allowed.powerPreference = source.powerPreference;
    }
    return allowed;
  }

  function installFetch() {
    safeSetValue(root, "Headers", MiniHeaders);
    safeSetValue(root, "ReadableStream", MiniReadableStream);
    safeSetValue(root, "Response", MiniResponse);
    safeSetValue(root, "fetch", fetchMiniGameFile);
  }

  function fetchMiniGameFile(input) {
    const url = normalizeFetchUrl(input);
    const pathOnlyWasmResponse = createPathOnlyWasmResponse(url);
    if (pathOnlyWasmResponse) {
      return Promise.resolve(pathOnlyWasmResponse);
    }
    const embeddedResponse = readEmbeddedAsset(url);
    if (embeddedResponse) {
      return Promise.resolve(embeddedResponse);
    }
    if (/^https?:\/\//i.test(url)) {
      emitRuntimeLog("info", "fetch-remote", { url });
      return requestRemote(url);
    }
    const remoteUrl = resolveRemoteAssetUrl(url);
    if (remoteUrl) {
      emitRuntimeLog("info", "fetch-remote", { url, remoteUrl });
      return requestRemote(remoteUrl);
    }
    return readLocalFile(url);
  }

  function createPathOnlyWasmResponse(filePath) {
    if (!shouldUsePathOnlyWasmResponse(filePath)) {
      return null;
    }
    const packagePath = resolvePackageWasmPath(filePath);
    emitRuntimeLog("info", "fetch-wasm-path-only", { url: filePath, packagePath });
    recordHostActivity("fetch.wasm-path-only", { filePath, packagePath });
    return new MiniResponse(new ArrayBuffer(0), {
      status: 200,
      url: filePath,
      headers: { "content-type": "application/wasm" },
      arrayBufferFactory: function readPathOnlyWasmMetadataBytes() {
        return readPackageWasmMetadataBytes(filePath);
      },
    });
  }

  function shouldUsePathOnlyWasmResponse(filePath) {
    const normalizedPath = String(filePath || "");
    if (!/\.wasm(?:\.br)?(?:[?#]|$)/i.test(normalizedPath)) {
      return false;
    }
    if (/^https?:\/\//i.test(normalizedPath) || resolveRemoteAssetUrl(normalizedPath)) {
      return false;
    }
    const wasmInstantiateMode = String(safeGetValue(root, "__godottsxWasmInstantiateMode") || "").toLowerCase();
    if (wasmInstantiateMode === "arraybuffer") {
      return false;
    }
    const webAssembly = safeGetValue(root, "WebAssembly") || safeGetValue(root, "WXWebAssembly");
    if (!isPathBasedWebAssembly(webAssembly)) {
      return false;
    }
    return Boolean(resolvePackageWasmPath(filePath));
  }

  function readEmbeddedAsset(filePath) {
    const normalized = String(filePath || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\//, "");
    const embeddedAssets = root.__godottsxEmbeddedGodotAssets || {};
    const encoded = embeddedAssets[normalized] || embeddedAssets["./" + normalized];
    if (!encoded) {
      return null;
    }
    try {
      emitRuntimeLog("info", "fetch-embedded", { url: normalized });
      return new MiniResponse(decodeBase64ToArrayBuffer(String(encoded)), { status: 200, url: normalized });
    } catch (error) {
      emitRuntimeLog("error", "fetch-embedded.failed", error);
      return new MiniResponse(new ArrayBuffer(0), { status: 500, url: normalized });
    }
  }

  function normalizeFetchUrl(input) {
    const raw = typeof input === "string" ? input : String(input && input.url ? input.url : input);
    return raw.replace(/^wechatgame:\/\//, "").replace(/^\.\//, "").split("?")[0].split("#")[0];
  }

  function resolveRemoteAssetUrl(filePath) {
    const normalized = String(filePath || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\//, "");
    const remoteAssets = root.__godottsxRemoteGodotAssets || {};
    if (remoteAssets[normalized]) {
      return remoteAssets[normalized];
    }
    if (remoteAssets["./" + normalized]) {
      return remoteAssets["./" + normalized];
    }
    return "";
  }

  function readLocalFile(filePath) {
    emitRuntimeLog("info", "fetch-local", { url: filePath });
    recordHostActivity("fetch.local", { filePath });
    const fsManager = wx && typeof wx.getFileSystemManager === "function" ? wx.getFileSystemManager() : null;
    if (!fsManager || typeof fsManager.readFile !== "function") {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: filePath }));
    }
    const compressedPacks = root.__godottsxCompressedGodotPackAssets || {};
    const compressedPack = compressedPacks[filePath] || compressedPacks["./" + filePath] || null;
    if (compressedPack && compressedPack.target) {
      return new Promise(function resolveCompressedPack(resolve) {
        fsManager.readFile({
          filePath: String(compressedPack.target),
          success: function onCompressedSuccess(result) {
            inflateRawBytesAsync(toUint8Array(result && result.data), Number(compressedPack.rawSize || 0))
              .then(function onInflatedPack(inflated) {
                const exactBuffer = toArrayBuffer(inflated);
                emitRuntimeLog("info", "fetch-local-deflate-pack", {
                  url: filePath,
                  compressedTarget: String(compressedPack.target),
                  byteLength: exactBuffer.byteLength,
                });
                const respond = function respondPack() {
                  resolve(new MiniResponse(exactBuffer, { status: 200, url: filePath }));
                };
                if (typeof root.setTimeout === "function") {
                  root.setTimeout(respond, 0);
                } else {
                  respond();
                }
              })
              .catch(function onInflateError(inflateError) {
                warn("Deflate pack decode failed: " + String(compressedPack.target), inflateError);
                resolve(readRawLocalFile(fsManager, filePath));
              });
          },
          fail: function onCompressedFail() {
            resolve(readRawLocalFile(fsManager, filePath));
          },
        });
      });
    }
    return readRawLocalFile(fsManager, filePath);
  }

  function readRawLocalFile(fsManager, filePath) {
    return new Promise(function resolveFile(resolve) {
      fsManager.readFile({
        filePath,
        success: function success(result) {
          resolve(new MiniResponse(result.data || new ArrayBuffer(0), { status: 200, url: filePath }));
        },
        fail: function fail(error) {
          warn("wx.readFile failed: " + filePath, error);
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: filePath }));
        },
      });
    });
  }

  function requestRemote(url) {
    recordHostActivity("fetch.remote", { url });
    if (!wx) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url }));
    }
    if (nativeFetch) {
      return requestRemoteNativeFetch(url);
    }
    if (typeof wx.downloadFile === "function") {
      return downloadRemoteFile(url);
    }
    if (typeof wx.request !== "function") {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url }));
    }
    return requestRemoteArrayBuffer(url);
  }

  function requestRemoteNativeFetch(url) {
    recordHostActivity("native-fetch.remote", { url });
    return nativeFetch(url)
      .then(function handleNativeFetchResponse(response) {
        if (!response || typeof response.arrayBuffer !== "function") {
          throw new Error("Native fetch response is missing arrayBuffer().");
        }
        const status = response.status || 200;
        if (status < 200 || status >= 300) {
          return new MiniResponse(new ArrayBuffer(0), { status, url });
        }
        return response.arrayBuffer().then(function createNativeFetchResponse(buffer) {
          emitRuntimeLog("info", "native-fetch.remote.success", { url, status });
          return new MiniResponse(buffer || new ArrayBuffer(0), {
            status,
            url: response.url || url,
            headers: response.headers || {},
          });
        });
      })
      .catch(function handleNativeFetchError(error) {
        emitRuntimeLog("warn", "native-fetch.remote.fallback", normalizeRuntimeLogArg(error));
        if (typeof wx.downloadFile === "function") {
          return downloadRemoteFile(url);
        }
        if (typeof wx.request === "function") {
          return requestRemoteArrayBuffer(url);
        }
        return new MiniResponse(new ArrayBuffer(0), { status: 500, url });
      });
  }

  function downloadRemoteFile(url) {
    const fsManager = wx && typeof wx.getFileSystemManager === "function" ? wx.getFileSystemManager() : null;
    if (!fsManager || typeof fsManager.readFile !== "function") {
      return requestRemoteArrayBuffer(url);
    }
    return new Promise(function resolveDownload(resolve) {
      wx.downloadFile({
        url,
        success: function success(result) {
          const status = result.statusCode || 200;
          const filePath = result.tempFilePath || result.filePath || "";
          emitRuntimeLog("info", "wx.downloadFile.success", { url, status, hasFilePath: Boolean(filePath) });
          if (status < 200 || status >= 300 || !filePath) {
            resolve(new MiniResponse(new ArrayBuffer(0), { status: status || 500, url }));
            return;
          }
          fsManager.readFile({
            filePath,
            success: function successRead(readResult) {
              emitRuntimeLog("info", "wx.downloadFile.readFile.success", { url });
              resolve(new MiniResponse(readResult.data || new ArrayBuffer(0), { status, url }));
            },
            fail: function failRead(error) {
              warn("wx.readFile failed for downloaded file: " + url, error);
              resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url }));
            },
          });
        },
        fail: function fail(error) {
          warn("wx.downloadFile failed: " + url, error);
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url }));
        },
        complete: function completeDownload() {},
      });
    });
  }

  function requestRemoteArrayBuffer(url) {
    return new Promise(function resolveRequest(resolve) {
      wx.request({
        url,
        responseType: "arraybuffer",
        success: function success(result) {
          resolve(new MiniResponse(result.data || new ArrayBuffer(0), { status: result.statusCode || 200, url }));
        },
        fail: function fail(error) {
          warn("wx.request failed: " + url, error);
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url }));
        },
        complete: function completeRequest() {},
      });
    });
  }

  function decodeBase64ToArrayBuffer(value) {
    if (wx && typeof wx.base64ToArrayBuffer === "function") {
      return wx.base64ToArrayBuffer(value);
    }
    if (typeof root.atob === "function") {
      const binary = root.atob(value);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index) & 0xff;
      }
      return bytes.buffer;
    }
    return decodeBase64Manually(value).buffer;
  }

  function decodeBase64Manually(value) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const clean = String(value || "").replace(/[^A-Za-z0-9+/=]/g, "");
    const output = [];
    for (let index = 0; index < clean.length; index += 4) {
      const a = alphabet.indexOf(clean.charAt(index));
      const b = alphabet.indexOf(clean.charAt(index + 1));
      const c = clean.charAt(index + 2) === "=" ? -1 : alphabet.indexOf(clean.charAt(index + 2));
      const d = clean.charAt(index + 3) === "=" ? -1 : alphabet.indexOf(clean.charAt(index + 3));
      if (a < 0 || b < 0) {
        continue;
      }
      const triple = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d);
      output.push((triple >> 16) & 0xff);
      if (c >= 0) {
        output.push((triple >> 8) & 0xff);
      }
      if (d >= 0) {
        output.push(triple & 0xff);
      }
    }
    return Uint8Array.from(output);
  }

  function installCrypto() {
    if (root.crypto && typeof root.crypto.getRandomValues === "function") {
      return;
    }
    const crypto = ensureObjectProperty("crypto", {});
    safeSetDefault(crypto, "getRandomValues", function getRandomValues(view) {
      for (let i = 0; i < view.length; i += 1) {
        view[i] = Math.floor(Math.random() * 256);
      }
      return view;
    });
  }

  function createMiniAudioParam(initialValue) {
    return {
      value: initialValue,
      defaultValue: initialValue,
      setValueAtTime: function setValueAtTime(v) {
        this.value = v;
        return this;
      },
      linearRampToValueAtTime: function linearRampToValueAtTime(v) {
        this.value = v;
        return this;
      },
      exponentialRampToValueAtTime: function exponentialRampToValueAtTime(v) {
        this.value = v;
        return this;
      },
      setTargetAtTime: function setTargetAtTime(v) {
        this.value = v;
        return this;
      },
      cancelScheduledValues: function cancelScheduledValues() {
        return this;
      },
    };
  }

  function createMiniAudioNode(extra) {
    return Object.assign(
      {
        connect: function connect(dest) {
          return dest;
        },
        disconnect: function disconnect() {},
        addEventListener: function addEventListener() {},
        removeEventListener: function removeEventListener() {},
      },
      extra || {},
    );
  }

  function createMiniAudioBuffer(channels, length, sampleRate) {
    const channelCount = Math.max(1, Number(channels) || 2);
    const frameLength = Math.max(0, Number(length) || 0);
    const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 44100;
    const channelData = [];
    for (let i = 0; i < channelCount; i += 1) {
      channelData.push(new Float32Array(frameLength));
    }
    return {
      numberOfChannels: channelCount,
      length: frameLength,
      sampleRate: rate,
      duration: frameLength / rate,
      getChannelData: function getChannelData(ch) {
        return channelData[ch] || new Float32Array(frameLength);
      },
      copyToChannel: function copyToChannel() {},
      copyFromChannel: function copyFromChannel() {},
    };
  }

  function wrapWechatAudioBuffer(rawBuf) {
    if (!rawBuf || typeof rawBuf !== "object") {
      return createMiniAudioBuffer(2, 0, 44100);
    }
    if (typeof rawBuf.copyToChannel === "function") {
      return rawBuf;
    }
    const copyToChannel = function copyToChannel(source, channelNumber, startInChannel) {
      if (typeof rawBuf.getChannelData !== "function" || !source) {
        return;
      }
      const dst = rawBuf.getChannelData(channelNumber || 0);
      if (!dst || typeof dst.set !== "function") {
        return;
      }
      const offset = Number(startInChannel) > 0 ? Number(startInChannel) : 0;
      if (offset >= dst.length) {
        return;
      }
      const available = dst.length - offset;
      const chunk = source.length > available && typeof source.subarray === "function"
        ? source.subarray(0, available)
        : source;
      dst.set(chunk, offset);
    };
    try {
      Object.defineProperty(rawBuf, "copyToChannel", {
        value: copyToChannel,
        configurable: true,
        writable: true,
      });
      return rawBuf;
    } catch (_err) {
      if (typeof Proxy === "function") {
        return new Proxy(rawBuf, {
          get: function getBufProp(target, prop) {
            if (prop === "__godottsxRawAudioBuffer") return target;
            if (prop === "copyToChannel") return copyToChannel;
            const value = target[prop];
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }
      return rawBuf;
    }
  }

  function installAudioContextFallback() {
    if (root.AudioContext || root.webkitAudioContext) {
      return;
    }
    const wrappedAudioNodes = typeof WeakMap === "function" ? new WeakMap() : null;

    function wrapWechatAudioNode(rawNode, fallbackProps) {
      if (!rawNode || (typeof rawNode !== "object" && typeof rawNode !== "function")) {
        return createMiniAudioNode(fallbackProps);
      }
      if (rawNode.__godottsxWrappedAudioNode) {
        return rawNode;
      }
      if (wrappedAudioNodes && wrappedAudioNodes.has(rawNode)) {
        return wrappedAudioNodes.get(rawNode);
      }
      const endedListeners = [];
      const connect = function connect(dest) {
        const target = dest && dest.__godottsxRawAudioNode ? dest.__godottsxRawAudioNode : dest;
        if (typeof rawNode.connect === "function" && target) {
          const rest = Array.prototype.slice.call(arguments, 1);
          try {
            rawNode.connect.apply(rawNode, [target].concat(rest));
          } catch (_multiArgErr) {
            try {
              rawNode.connect(target);
            } catch (_singleArgErr) {
              // Ignore host-specific single-channel connect errors on mobile WebAudio.
            }
          }
        }
        return dest;
      };
      const disconnect = function disconnect() {
        if (typeof rawNode.disconnect === "function") {
          try {
            return rawNode.disconnect.apply(rawNode, arguments);
          } catch (_err) {
            return undefined;
          }
        }
        return undefined;
      };
      const addEventListener = function addEventListener(type, listener) {
        if (typeof rawNode.addEventListener === "function") {
          return rawNode.addEventListener.apply(rawNode, arguments);
        }
        if (String(type) === "ended" && typeof listener === "function") {
          endedListeners.push(listener);
          if (typeof rawNode.onended !== "function") {
            rawNode.onended = function onEndedRelay(ev) {
              for (let i = 0; i < endedListeners.length; i += 1) {
                endedListeners[i].call(rawNode, ev);
              }
            };
          }
        }
        return undefined;
      };
      const removeEventListener = function removeEventListener(type, listener) {
        if (typeof rawNode.removeEventListener === "function") {
          return rawNode.removeEventListener.apply(rawNode, arguments);
        }
        if (String(type) === "ended") {
          const idx = endedListeners.indexOf(listener);
          if (idx >= 0) {
            endedListeners.splice(idx, 1);
          }
        }
        return undefined;
      };

      let wrapped;
      if (typeof Proxy === "function") {
        const extra = Object.assign({
          __godottsxWrappedAudioNode: true,
          __godottsxRawAudioNode: rawNode,
          connect,
          disconnect,
          addEventListener,
          removeEventListener,
        }, fallbackProps || {});
        wrapped = new Proxy(rawNode, {
          get: function getNodeProp(target, prop) {
            if (Object.prototype.hasOwnProperty.call(extra, prop)) {
              const targetVal = prop in target ? target[prop] : undefined;
              if (
                prop !== "__godottsxWrappedAudioNode" &&
                prop !== "__godottsxRawAudioNode" &&
                prop !== "connect" &&
                prop !== "disconnect" &&
                prop !== "addEventListener" &&
                prop !== "removeEventListener" &&
                typeof targetVal === "number" &&
                targetVal > 0
              ) {
                return targetVal;
              }
              return extra[prop];
            }
            const value = target[prop];
            return typeof value === "function" ? value.bind(target) : value;
          },
          set: function setNodeProp(target, prop, value) {
            const unwrapped = prop === "buffer" && value && value.__godottsxRawAudioBuffer
              ? value.__godottsxRawAudioBuffer
              : value;
            target[prop] = unwrapped;
            return true;
          },
        });
      } else {
        wrapped = Object.assign(
          createMiniAudioNode(fallbackProps),
          {
            __godottsxWrappedAudioNode: true,
            __godottsxRawAudioNode: rawNode,
            connect,
            disconnect,
            addEventListener,
            removeEventListener,
          },
        );
      }
      if (wrappedAudioNodes) {
        wrappedAudioNodes.set(rawNode, wrapped);
      }
      return wrapped;
    }

    function wrapWechatWebAudioContext(rawCtx, options) {
      const requestedRate = options && Number(options.sampleRate);
      const safeRate = Number(rawCtx.sampleRate) > 0
        ? Number(rawCtx.sampleRate)
        : (requestedRate > 0 ? requestedRate : 44100);
      const wrappedDest = wrapWechatAudioNode(rawCtx.destination, {
        channelCount: 2,
        maxChannelCount: 2,
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCountMode: "explicit",
        channelInterpretation: "speakers",
      });
      const fallbackGain = function fallbackGain() {
        return typeof rawCtx.createGain === "function"
          ? wrapWechatAudioNode(rawCtx.createGain(), { gain: createMiniAudioParam(1) })
          : createMiniAudioNode({ gain: createMiniAudioParam(1) });
      };
      const wrapper = {
        __godottsxRawAudioContext: rawCtx,
        destination: wrappedDest,
        listener: rawCtx.listener || {},
        get sampleRate() {
          return Number(rawCtx.sampleRate) > 0 ? Number(rawCtx.sampleRate) : safeRate;
        },
        get state() {
          return rawCtx.state || "running";
        },
        get currentTime() {
          return typeof rawCtx.currentTime === "number" ? rawCtx.currentTime : 0;
        },
        get baseLatency() {
          return typeof rawCtx.baseLatency === "number" ? rawCtx.baseLatency : 0;
        },
        get outputLatency() {
          return typeof rawCtx.outputLatency === "number" ? rawCtx.outputLatency : 0;
        },
        get onstatechange() {
          return rawCtx.onstatechange || null;
        },
        set onstatechange(fn) {
          try {
            rawCtx.onstatechange = fn;
          } catch (_err) {
            // Ignore read-only host onstatechange.
          }
        },
        resume: function resume() {
          try {
            return typeof rawCtx.resume === "function"
              ? Promise.resolve(rawCtx.resume())
              : Promise.resolve();
          } catch (_err) {
            return Promise.resolve();
          }
        },
        suspend: function suspend() {
          try {
            return typeof rawCtx.suspend === "function"
              ? Promise.resolve(rawCtx.suspend())
              : Promise.resolve();
          } catch (_err) {
            return Promise.resolve();
          }
        },
        close: function close() {
          try {
            return typeof rawCtx.close === "function"
              ? Promise.resolve(rawCtx.close())
              : Promise.resolve();
          } catch (_err) {
            return Promise.resolve();
          }
        },
        createGain: function createGain() {
          return fallbackGain();
        },
        createBufferSource: function createBufferSource() {
          if (typeof rawCtx.createBufferSource === "function") {
            return wrapWechatAudioNode(rawCtx.createBufferSource(), {
              playbackRate: createMiniAudioParam(1),
              detune: createMiniAudioParam(0),
            });
          }
          return createMiniAudioNode({
            buffer: null,
            loop: false,
            loopStart: 0,
            loopEnd: 0,
            playbackRate: createMiniAudioParam(1),
            detune: createMiniAudioParam(0),
            onended: null,
            start: function start() {},
            stop: function stop() {},
          });
        },
        createBuffer: function createBuffer(channels, length, sampleRate) {
          if (typeof rawCtx.createBuffer === "function") {
            return wrapWechatAudioBuffer(rawCtx.createBuffer(channels, length, sampleRate || wrapper.sampleRate));
          }
          return createMiniAudioBuffer(channels, length, sampleRate || wrapper.sampleRate);
        },
        createChannelSplitter: function createChannelSplitter(count) {
          if (typeof rawCtx.createChannelSplitter === "function") {
            try {
              return wrapWechatAudioNode(rawCtx.createChannelSplitter(count), {
                numberOfInputs: 1,
                numberOfOutputs: count || 2,
              });
            } catch (_err) {
              // Fallback to pass-through GainNode when host throws on splitter.
            }
          }
          return fallbackGain();
        },
        createChannelMerger: function createChannelMerger(count) {
          if (typeof rawCtx.createChannelMerger === "function") {
            try {
              return wrapWechatAudioNode(rawCtx.createChannelMerger(count), {
                numberOfInputs: count || 2,
                numberOfOutputs: 1,
              });
            } catch (_err) {
              // Fallback to pass-through GainNode when host throws on merger.
            }
          }
          return fallbackGain();
        },
        createScriptProcessor: function createScriptProcessor(bufferSize) {
          return createMiniAudioNode({
            bufferSize: bufferSize || 1024,
            onaudioprocess: null,
          });
        },
        createMediaStreamSource: function createMediaStreamSource() {
          return createMiniAudioNode({});
        },
        decodeAudioData: function decodeAudioData(audioData, successCallback, errorCallback) {
          if (typeof rawCtx.decodeAudioData === "function") {
            try {
              const maybePromise = rawCtx.decodeAudioData(
                audioData,
                function onDecoded(buf) {
                  const wrapped = wrapWechatAudioBuffer(buf);
                  if (typeof successCallback === "function") {
                    successCallback(wrapped);
                  }
                },
                errorCallback,
              );
              if (maybePromise && typeof maybePromise.then === "function") {
                return maybePromise.then(wrapWechatAudioBuffer);
              }
              return Promise.resolve(createMiniAudioBuffer(2, 0, wrapper.sampleRate));
            } catch (err) {
              if (typeof errorCallback === "function") {
                errorCallback(err);
              }
              return Promise.reject(err);
            }
          }
          const empty = createMiniAudioBuffer(2, 0, wrapper.sampleRate);
          if (typeof successCallback === "function") {
            successCallback(empty);
          }
          return Promise.resolve(empty);
        },
      };

      const unlock = function unlockWechatAudio() {
        removeListener(root, "touchstart", unlock);
        try {
          if (rawCtx.state !== "running" && typeof rawCtx.resume === "function") {
            rawCtx.resume();
          }
        } catch (_err) {
          // Ignore resume failures outside gesture handlers.
        }
      };
      addListener(root, "touchstart", unlock);
      return wrapper;
    }

    function MiniAudioContext(options) {
      const requestedRate = options && Number(options.sampleRate);
      this.sampleRate = requestedRate > 0 ? requestedRate : 44100;
      this.state = "running";
      this.baseLatency = 0;
      this.outputLatency = 0;
      this.currentTime = 0;
      this.onstatechange = null;
      this.destination = createMiniAudioNode({
        channelCount: 2,
        maxChannelCount: 2,
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCountMode: "explicit",
        channelInterpretation: "speakers",
      });
      this.listener = {};
    }
    MiniAudioContext.prototype.resume = function resume() {
      this.state = "running";
      return Promise.resolve();
    };
    MiniAudioContext.prototype.suspend = function suspend() {
      this.state = "suspended";
      return Promise.resolve();
    };
    MiniAudioContext.prototype.close = function close() {
      this.state = "closed";
      return Promise.resolve();
    };
    MiniAudioContext.prototype.createGain = function createGain() {
      return createMiniAudioNode({ gain: createMiniAudioParam(1) });
    };
    MiniAudioContext.prototype.createChannelSplitter = function createChannelSplitter(count) {
      return createMiniAudioNode({ numberOfInputs: 1, numberOfOutputs: count || 2 });
    };
    MiniAudioContext.prototype.createChannelMerger = function createChannelMerger(count) {
      return createMiniAudioNode({ numberOfInputs: count || 2, numberOfOutputs: 1 });
    };
    MiniAudioContext.prototype.createBuffer = function createBuffer(channels, length, sampleRate) {
      return createMiniAudioBuffer(channels, length, sampleRate || this.sampleRate);
    };
    MiniAudioContext.prototype.createBufferSource = function createBufferSource() {
      return createMiniAudioNode({
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: createMiniAudioParam(1),
        detune: createMiniAudioParam(0),
        onended: null,
        start: function start() {},
        stop: function stop() {},
      });
    };
    MiniAudioContext.prototype.createScriptProcessor = function createScriptProcessor(bufferSize) {
      return createMiniAudioNode({
        bufferSize: bufferSize || 1024,
        onaudioprocess: null,
      });
    };
    MiniAudioContext.prototype.createMediaStreamSource = function createMediaStreamSource() {
      return createMiniAudioNode({});
    };
    MiniAudioContext.prototype.decodeAudioData = function decodeAudioData(_buf, ok) {
      const buffer = createMiniAudioBuffer(2, 0, this.sampleRate);
      if (typeof ok === "function") {
        ok(buffer);
      }
      return Promise.resolve(buffer);
    };

    function WechatAudioContext(options) {
      if (wx && typeof wx.createWebAudioContext === "function") {
        try {
          const rawCtx = wx.createWebAudioContext();
          if (rawCtx && typeof rawCtx === "object") {
            const wrapped = wrapWechatWebAudioContext(rawCtx, options);
            emitAdapterLog("info", "wechat-webaudio-context-created", {
              sampleRate: wrapped.sampleRate,
              channelCount: wrapped.destination.channelCount,
              state: wrapped.state,
            });
            return wrapped;
          }
        } catch (error) {
          emitAdapterLog("warn", "wechat-webaudio-context-fallback", {
            message: error && error.message ? String(error.message) : String(error || ""),
          });
        }
      }
      return new MiniAudioContext(options);
    }
    safeSetDefault(root, "AudioContext", WechatAudioContext);
  }

  function disableStreamingForMiniGameResponses() {
    if (!root.WebAssembly || typeof root.WebAssembly.instantiateStreaming !== "function") {
      return;
    }
    try {
      root.WebAssembly.instantiateStreaming = undefined;
      emitRuntimeLog("info", "webassembly-streaming-disabled", {});
    } catch (error) {
      warn("Unable to disable WebAssembly.instantiateStreaming", error);
    }
  }

  function addListener(target, type, listener) {
    if (typeof listener !== "function") {
      return;
    }
    let byType = eventTargets.get(target);
    if (!byType) {
      byType = {};
      eventTargets.set(target, byType);
    }
    const key = String(type);
    byType[key] = byType[key] || [];
    byType[key].push(listener);
  }

  function removeListener(target, type, listener) {
    const byType = eventTargets.get(target);
    const listeners = byType && byType[String(type)];
    if (!listeners) {
      return;
    }
    const index = listeners.indexOf(listener);
    if (index >= 0) {
      listeners.splice(index, 1);
    }
  }

  function dispatch(target, event) {
    const type = String(event && event.type ? event.type : event);
    const byType = eventTargets.get(target);
    const listeners = byType && byType[type] ? byType[type].slice() : [];
    for (const listener of listeners) {
      listener.call(target, event);
    }
  }

  function normalizeLanguage(language) {
    return String(language).replace("_", "-") || "zh-CN";
  }

  function warn(message, error) {
    if (root.console && typeof root.console.warn === "function") {
      root.console.warn("[GodotTSX WeChat adapter] " + message, error || "");
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
