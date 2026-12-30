(function bootGodotTsxOverseasH5(root) {
  "use strict";

  var cfg = root.__GODOTTSX_H5_CONFIG__ || {};
  root.GameGlobal = root;
  root.__runtimeLogs = root.__runtimeLogs || [];
  root.__consoleErrors = root.__consoleErrors || [];
  root.__glErrors = root.__glErrors || [];

  // ---------------------------------------------------------------------------
  // 1. Zero-Business-Coupling Technical Lifecycle Event Bus (GodotTSXWebHost)
  // ---------------------------------------------------------------------------
  var listeners = Object.create(null);
  var hostState = {
    channel: cfg.channel || "standard",
    compression: cfg.compression || "br-gz",
    scaleMode: cfg.scaleMode || "responsive",
    orientation: cfg.orientation || "auto",
    maxDpr: Number(cfg.maxDpr) || 2.0,
    effectiveDpr: 1,
    canvasCssWidth: 0,
    canvasCssHeight: 0,
    canvasPixelWidth: 0,
    canvasPixelHeight: 0,
    bootStatus: "initializing",
    progress: 0,
    audioUnlocked: false,
    audioSuspendedByVisibility: false,
    cacheEnabled: cfg.enableIdbCache !== false,
    cacheHits: 0,
    decodedAssets: Object.create(null),
  };

  function emitHostEvent(name, payload) {
    var list = listeners[name];
    if (!list || list.length === 0) return;
    for (var i = 0; i < list.length; i += 1) {
      try {
        list[i](payload);
      } catch (err) {
        console.error("[GodotTSXWebHost] listener error on " + name + ":", err);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Mobile First-Touch WebAudio Auto-Unlock + Visibility Suspend/Resume
  // ---------------------------------------------------------------------------
  var trackedAudioContexts = [];
  var OrigAudioContext = root.AudioContext || root.webkitAudioContext;

  function registerAudioContext(ctx) {
    if (!ctx || trackedAudioContexts.indexOf(ctx) >= 0) return;
    trackedAudioContexts.push(ctx);
  }

  if (typeof OrigAudioContext === "function" && !OrigAudioContext.__godottsxWrapped) {
    var WrappedAudioContext = function GodotTSXTrackedAudioContext(options) {
      var ctx = options !== undefined ? new OrigAudioContext(options) : new OrigAudioContext();
      registerAudioContext(ctx);
      return ctx;
    };
    WrappedAudioContext.prototype = OrigAudioContext.prototype;
    try {
      Object.setPrototypeOf(WrappedAudioContext, OrigAudioContext);
    } catch (_) {}
    WrappedAudioContext.__godottsxWrapped = true;
    if (root.AudioContext) root.AudioContext = WrappedAudioContext;
    if (root.webkitAudioContext) root.webkitAudioContext = WrappedAudioContext;
  }

  function unlockAllAudioContexts(reason) {
    var unlockedAny = false;
    try {
      if (trackedAudioContexts.length === 0 && typeof OrigAudioContext === "function") {
        // Pre-warm a tiny silent buffer on iOS Safari WebKit to unlock hardware output channel.
        var probe = new OrigAudioContext();
        registerAudioContext(probe);
      }
      for (var i = 0; i < trackedAudioContexts.length; i += 1) {
        var ctx = trackedAudioContexts[i];
        if (!ctx || ctx.state === "closed") continue;
        if (ctx.state === "suspended" && typeof ctx.resume === "function") {
          ctx.resume().catch(function () {});
        }
        try {
          var buf = ctx.createBuffer(1, 1, 22050);
          var src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          if (typeof src.start === "function") src.start(0);
        } catch (_) {}
        unlockedAny = true;
      }
    } catch (_) {}

    if (!hostState.audioUnlocked) {
      hostState.audioUnlocked = true;
      emitHostEvent("audio-unlocked", { reason: reason || "gesture", contexts: trackedAudioContexts.length });
    }
    return unlockedAny;
  }

  function suspendTrackedAudio() {
    hostState.audioSuspendedByVisibility = true;
    for (var i = 0; i < trackedAudioContexts.length; i += 1) {
      var ctx = trackedAudioContexts[i];
      if (ctx && ctx.state === "running" && typeof ctx.suspend === "function") {
        ctx.suspend().catch(function () {});
      }
    }
  }

  function resumeTrackedAudio() {
    if (!hostState.audioSuspendedByVisibility && !hostState.audioUnlocked) return;
    hostState.audioSuspendedByVisibility = false;
    for (var i = 0; i < trackedAudioContexts.length; i += 1) {
      var ctx = trackedAudioContexts[i];
      if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
        ctx.resume().catch(function () {});
      }
    }
  }

  var gestureEvents = ["pointerdown", "touchstart", "touchend", "mousedown", "keydown"];
  function onFirstUserGesture(ev) {
    unlockAllAudioContexts(ev && ev.type ? ev.type : "gesture");
    for (var i = 0; i < gestureEvents.length; i += 1) {
      root.removeEventListener(gestureEvents[i], onFirstUserGesture, true);
    }
  }
  for (var gIdx = 0; gIdx < gestureEvents.length; gIdx += 1) {
    root.addEventListener(gestureEvents[gIdx], onFirstUserGesture, { capture: true, passive: true });
  }

  document.addEventListener("visibilitychange", function () {
    var hidden = Boolean(document.hidden);
    if (hidden) suspendTrackedAudio();
    else resumeTrackedAudio();
    emitHostEvent("visibility-change", { hidden: hidden });
  });
  root.addEventListener("pagehide", function () {
    suspendTrackedAudio();
    emitHostEvent("visibility-change", { hidden: true, source: "pagehide" });
  });
  root.addEventListener("pageshow", function () {
    resumeTrackedAudio();
    emitHostEvent("visibility-change", { hidden: false, source: "pageshow" });
  });

  // Telegram Mini Apps WebView pure viewport expansion (zero payment/login business logic)
  if (cfg.enableTelegramViewportExpand && root.Telegram && root.Telegram.WebApp) {
    try {
      if (typeof root.Telegram.WebApp.ready === "function") root.Telegram.WebApp.ready();
      if (typeof root.Telegram.WebApp.expand === "function") root.Telegram.WebApp.expand();
    } catch (_) {}
  }

  // Prevent arrow/space keys from scrolling parent portal iframes (Poki / Itch / Discord)
  if (cfg.preventIframeScrollKeys !== false) {
    root.addEventListener(
      "keydown",
      function (ev) {
        var tag = ev.target && ev.target.tagName ? String(ev.target.tagName).toUpperCase() : "";
        if (tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable)) {
          return;
        }
        var code = ev.code || ev.key || "";
        if (
          code === "ArrowUp" ||
          code === "ArrowDown" ||
          code === "ArrowLeft" ||
          code === "ArrowRight" ||
          code === "Space" ||
          code === " "
        ) {
          ev.preventDefault();
        }
      },
      { passive: false },
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Adaptive DPR Canvas & Safe-Area Viewport Controller
  // ---------------------------------------------------------------------------
  var stageEl = document.getElementById("gdx-stage");
  var canvasEl = document.getElementById("godot-canvas");
  var orientBannerEl = document.getElementById("gdx-orient-banner");

  function computeCanvasMetrics() {
    var availW = Math.max(1, (stageEl && stageEl.clientWidth) || root.innerWidth || 960);
    var availH = Math.max(1, (stageEl && stageEl.clientHeight) || root.innerHeight || 540);
    var cssW = availW;
    var cssH = availH;

    if (hostState.scaleMode === "fit-landscape") {
      var targetRatioL = 16 / 9;
      if (availW / availH > targetRatioL) {
        cssH = availH;
        cssW = Math.round(availH * targetRatioL);
      } else {
        cssW = availW;
        cssH = Math.round(availW / targetRatioL);
      }
    } else if (hostState.scaleMode === "fit-portrait") {
      var targetRatioP = 9 / 16;
      if (availW / availH > targetRatioP) {
        cssH = availH;
        cssW = Math.round(availH * targetRatioP);
      } else {
        cssW = availW;
        cssH = Math.round(availW / targetRatioP);
      }
    }

    var rawDpr = Number(root.devicePixelRatio) || 1;
    var effectiveDpr = Math.min(Math.max(1, rawDpr), Math.max(1, hostState.maxDpr));
    var pxW = Math.max(1, Math.round(cssW * effectiveDpr));
    var pxH = Math.max(1, Math.round(cssH * effectiveDpr));

    return {
      cssW: cssW,
      cssH: cssH,
      pxW: pxW,
      pxH: pxH,
      effectiveDpr: effectiveDpr,
      isPortraitViewport: availH > availW,
    };
  }

  function applyAdaptiveCanvasSize() {
    if (!canvasEl) return null;
    var m = computeCanvasMetrics();
    canvasEl.style.width = m.cssW + "px";
    canvasEl.style.height = m.cssH + "px";
    if (canvasEl.width !== m.pxW || canvasEl.height !== m.pxH) {
      canvasEl.width = m.pxW;
      canvasEl.height = m.pxH;
    }
    hostState.effectiveDpr = m.effectiveDpr;
    hostState.canvasCssWidth = m.cssW;
    hostState.canvasCssHeight = m.cssH;
    hostState.canvasPixelWidth = m.pxW;
    hostState.canvasPixelHeight = m.pxH;

    if (orientBannerEl) {
      var showOrientHint =
        (hostState.orientation === "landscape" && m.isPortraitViewport) ||
        (hostState.orientation === "portrait" && !m.isPortraitViewport);
      orientBannerEl.classList.toggle("gdx-visible", showOrientHint);
      orientBannerEl.textContent =
        hostState.orientation === "landscape"
          ? "Rotate device to landscape for best experience"
          : "Rotate device to portrait for best experience";
    }

    emitHostEvent("resize", m);
    return m;
  }

  applyAdaptiveCanvasSize();
  if (typeof root.ResizeObserver === "function" && stageEl) {
    new root.ResizeObserver(function () {
      applyAdaptiveCanvasSize();
    }).observe(stageEl);
  }
  root.addEventListener("resize", applyAdaptiveCanvasSize);
  root.addEventListener("orientationchange", function () {
    setTimeout(applyAdaptiveCanvasSize, 80);
  });
  if (root.visualViewport && typeof root.visualViewport.addEventListener === "function") {
    root.visualViewport.addEventListener("resize", applyAdaptiveCanvasSize);
  }

  // Expose public pure-technical host controller for game scripts or container integrators
  root.GodotTSXWebHost = {
    on: function (event, fn) {
      if (typeof fn !== "function") return;
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    },
    off: function (event, fn) {
      var list = listeners[event];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    getState: function () {
      return Object.assign({}, hostState);
    },
    unlockAudio: function () {
      return unlockAllAudioContexts("api");
    },
    suspendAudio: suspendTrackedAudio,
    resumeAudio: resumeTrackedAudio,
    resize: applyAdaptiveCanvasSize,
    setMaxDpr: function (val) {
      var n = Number(val);
      if (Number.isFinite(n) && n >= 1 && n <= 4) {
        hostState.maxDpr = n;
        applyAdaptiveCanvasSize();
      }
    },
    clearAssetCache: function () {
      return clearIdbAssetCache();
    },
    flushCacheWrites: function () {
      return Promise.all(pendingCacheWrites.slice()).then(function () {
        return true;
      });
    },
    bundles: null,
  };

  // ---------------------------------------------------------------------------
  // 3.5 Browser H5 2B AssetBundle Runtime (IndexedDB + Layered MEMFS + Safe Unmount)
  // ---------------------------------------------------------------------------
  var h5BundleMountedByPackId = Object.create(null);
  var h5BundleMemfsBytes = 0;
  var h5BundleCacheHits = 0;
  var h5BundleCacheMisses = 0;

  function safeGetH5EmscriptenFS(mainModule) {
    if (mainModule && mainModule.__godottsxEmscriptenFS) return mainModule.__godottsxEmscriptenFS;
    if (mainModule) {
      try {
        var desc = Object.getOwnPropertyDescriptor(mainModule, "FS");
        if (desc && !desc.get && desc.value) return desc.value;
      } catch (_e) {}
    }
    return root.FS || null;
  }

  function resolveH5WasmPackContext() {
    var mainModule = (root.__engine && root.__engine.module) || root.__godottsxGodotModule || null;
    if (!mainModule) return null;
    var ex = mainModule.__godottsxStaticWasmExports || mainModule.wasmExports || mainModule.asm || mainModule;
    return {
      mainModule: mainModule,
      exports: ex,
      FS: safeGetH5EmscriptenFS(mainModule),
      getHeapU8: function () {
        var h = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
        if (h && h.buffer) return new Uint8Array(h.buffer);
        var mem = mainModule.wasmMemory || mainModule.memory || (ex && ex.memory);
        return mem && mem.buffer ? new Uint8Array(mem.buffer) : null;
      },
      alloc: function (len) {
        if (ex && typeof ex.godottsx_typed_abi_alloc === "function") return ex.godottsx_typed_abi_alloc(len) >>> 0;
        if (typeof mainModule._malloc === "function") return mainModule._malloc(len) >>> 0;
        throw new Error("H5 WASM module lacks alloc/_malloc export");
      },
      free: function (ptr) {
        if (!ptr) return;
        if (ex && typeof ex.godottsx_typed_abi_free === "function") ex.godottsx_typed_abi_free(ptr);
        else if (typeof mainModule._free === "function") mainModule._free(ptr);
      },
    };
  }

  function resolveH5PackFn(ex, name) {
    if (!ex) return null;
    if (typeof ex[name] === "function") return ex[name];
    if (typeof ex["_" + name] === "function") return ex["_" + name];
    return null;
  }

  async function computeH5Sha256Hex(u8) {
    if (root.crypto && root.crypto.subtle && typeof root.crypto.subtle.digest === "function") {
      var digest = await root.crypto.subtle.digest("SHA-256", u8);
      var dv = new Uint8Array(digest);
      var hex = "";
      for (var i = 0; i < dv.length; i += 1) hex += ("00" + dv[i].toString(16)).slice(-2);
      return hex;
    }
    return "";
  }

  function joinH5BundleUrl(baseUrl, relPath) {
    var rel = String(relPath || "").replace(/^\/+/, "");
    if (/^https?:\/\//i.test(rel) || rel.startsWith("./") || rel.startsWith("../")) return rel;
    var base = String(baseUrl || "").replace(/\/+$/, "");
    return base ? base + "/" + rel : "./" + rel;
  }

  async function fetchAndCacheH5BundleBytes(bundle, baseUrl, customFetchBytes) {
    var cacheKey = "bundle:" + String(bundle.name || bundle.fileName || "");
    var idbMeta = {
      kind: "pck",
      rawSha256: String(bundle.sha256 || "").toLowerCase(),
      rawBytes: Number(bundle.bytes || 0),
    };
    var cached = await readCachedAsset(cacheKey, idbMeta);
    if (cached && cached.byteLength > 0) {
      h5BundleCacheHits += 1;
      return { bytes: cached, fromCache: true };
    }

    h5BundleCacheMisses += 1;
    var decoded = null;
    if (typeof customFetchBytes === "function") {
      decoded = await customFetchBytes(joinH5BundleUrl(baseUrl, bundle.relPath));
      if (!(decoded instanceof Uint8Array)) decoded = new Uint8Array(decoded);
    } else {
      var comp = bundle.compressed || {};
      var tries = [];
      if (comp.brPath) tries.push({ codec: "br", url: joinH5BundleUrl(baseUrl, comp.brPath) });
      if (comp.gzPath) tries.push({ codec: "gz", url: joinH5BundleUrl(baseUrl, comp.gzPath) });
      tries.push({ codec: "raw", url: joinH5BundleUrl(baseUrl, bundle.relPath) });
      var lastErr = null;
      for (var i = 0; i < tries.length; i += 1) {
        var cand = tries[i];
        try {
          var resp = await origFetch(cand.url, { credentials: "same-origin" });
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          var ce = String(resp.headers.get("content-encoding") || "").toLowerCase();
          var rawBuf = new Uint8Array(await resp.arrayBuffer());
          if (cand.codec === "raw" || (cand.codec === "br" && ce.indexOf("br") >= 0) || (cand.codec === "gz" && ce.indexOf("gzip") >= 0)) {
            decoded = rawBuf;
          } else if (hasExpectedMagic(rawBuf, "pck")) {
            decoded = rawBuf;
          } else if (cand.codec === "br" && supportsNativeDecompression("brotli")) {
            var brSt = new Response(rawBuf).body.pipeThrough(new root.DecompressionStream("brotli"));
            decoded = new Uint8Array(await new Response(brSt).arrayBuffer());
          } else if (cand.codec === "gz" && supportsNativeDecompression("gzip")) {
            var gzSt = new Response(rawBuf).body.pipeThrough(new root.DecompressionStream("gzip"));
            decoded = new Uint8Array(await new Response(gzSt).arrayBuffer());
          } else {
            throw new Error("Unsupported encoding " + cand.codec);
          }
          if (hasExpectedMagic(decoded, "pck")) break;
          decoded = null;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!decoded) {
        throw new Error("Failed to fetch H5 bundle " + bundle.name + ": " + String(lastErr && lastErr.message || lastErr));
      }
    }

    if (idbMeta.rawBytes > 0 && decoded.byteLength !== idbMeta.rawBytes) {
      throw new Error("H5 bundle byte size mismatch for " + bundle.name + ": expected " + idbMeta.rawBytes + ", got " + decoded.byteLength);
    }
    if (idbMeta.rawSha256) {
      var actualSha = await computeH5Sha256Hex(decoded);
      if (actualSha && actualSha !== idbMeta.rawSha256) {
        throw new Error("H5 bundle SHA-256 mismatch for " + bundle.name + ": expected " + idbMeta.rawSha256 + ", got " + actualSha);
      }
    }
    writeCachedAsset(cacheKey, idbMeta, decoded);
    return { bytes: decoded, fromCache: false };
  }

  root.GodotTSXWebHost.bundles = {
    mode: "web-h5-memfs",
    supportsHostDiskZeroMemfs: false,
    supportsUnmount: true,
    catalogUrl: cfg.bundleCatalogUrl || "",
    prefetchToDisk: async function (bundle, baseUrl, customFetchBytes) {
      var fetched = await fetchAndCacheH5BundleBytes(bundle, baseUrl, customFetchBytes);
      return {
        localPath: "/godottsx_bundles/" + String(bundle.fileName || "bundle.pck").replace(/[^a-zA-Z0-9._-]/g, "_"),
        bytes: fetched.bytes.byteLength,
        fromCache: fetched.fromCache,
      };
    },
    ensureCachedAndMount: async function (bundle, baseUrl, customFetchBytes) {
      var fetched = await fetchAndCacheH5BundleBytes(bundle, baseUrl, customFetchBytes);
      var ctx = resolveH5WasmPackContext();
      if (!ctx || !ctx.exports || !ctx.FS) {
        throw new Error("Godot Web WASM runtime is not ready to mount bundle: " + bundle.name);
      }
      var mountFn = resolveH5PackFn(ctx.exports, "godottsx_pack_mount_layered");
      if (!mountFn) {
        throw new Error("WASM template lacks godottsx_pack_mount_layered export");
      }
      try {
        ctx.FS.mkdir("/godottsx_bundles");
      } catch (_e) {}
      var safeFile = String(bundle.fileName || "bundle.pck").replace(/[^a-zA-Z0-9._-]/g, "_");
      var memfsPath = "/godottsx_bundles/" + safeFile;
      ctx.FS.writeFile(memfsPath, fetched.bytes);

      var pathBytes = new TextEncoder().encode(memfsPath);
      var ptr = ctx.alloc(pathBytes.byteLength);
      var packId = 0;
      try {
        var heap = ctx.getHeapU8();
        heap.set(pathBytes, ptr);
        packId = Number(mountFn(ptr, pathBytes.byteLength, Number(bundle.priority || 0) | 0, 1)) >>> 0;
      } finally {
        ctx.free(ptr);
      }
      if (packId === 0) {
        try {
          ctx.FS.unlink(memfsPath);
        } catch (_e) {}
        throw new Error("godottsx_pack_mount_layered failed for " + memfsPath);
      }
      h5BundleMountedByPackId[packId] = {
        memfsPath: memfsPath,
        memfsBytes: fetched.bytes.byteLength,
        bundleName: bundle.name,
      };
      h5BundleMemfsBytes += fetched.bytes.byteLength;
      return {
        packId: packId,
        localPath: memfsPath,
        memfsBytes: fetched.bytes.byteLength,
        diskBytes: fetched.bytes.byteLength,
        fromCache: fetched.fromCache,
      };
    },
    unmountPack: async function (packId) {
      var ctx = resolveH5WasmPackContext();
      var unmountFn = ctx && ctx.exports ? resolveH5PackFn(ctx.exports, "godottsx_pack_unmount") : null;
      if (!unmountFn) {
        return { ok: false, busy: false, reclaimedMemfsBytes: 0 };
      }
      var rc = Number(unmountFn(Number(packId) >>> 0, 0)) | 0;
      if (rc === 1) {
        return { ok: false, busy: true, reclaimedMemfsBytes: 0 };
      }
      if (rc !== 0) {
        return { ok: false, busy: false, reclaimedMemfsBytes: 0 };
      }
      var rec = h5BundleMountedByPackId[packId];
      var reclaimed = 0;
      if (rec) {
        if (ctx.FS && rec.memfsPath) {
          try {
            ctx.FS.unlink(rec.memfsPath);
          } catch (_e) {}
        }
        reclaimed = rec.memfsBytes;
        h5BundleMemfsBytes = Math.max(0, h5BundleMemfsBytes - reclaimed);
        delete h5BundleMountedByPackId[packId];
      }
      return { ok: true, busy: false, reclaimedMemfsBytes: reclaimed };
    },
    getActiveOpenFiles: function (packId) {
      var ctx = resolveH5WasmPackContext();
      var fn = ctx && ctx.exports ? resolveH5PackFn(ctx.exports, "godottsx_pack_active_open_files") : null;
      return fn ? Number(fn(Number(packId) >>> 0)) >>> 0 : 0;
    },
    getStats: function () {
      return {
        mode: "web-h5-memfs",
        totalMemfsBytes: h5BundleMemfsBytes,
        mountedCount: Object.keys(h5BundleMountedByPackId).length,
        cacheHits: h5BundleCacheHits,
        cacheMisses: h5BundleCacheMisses,
      };
    },
  };

  // ---------------------------------------------------------------------------
  // 4. Boot Progress Overlay UI Helpers
  // ---------------------------------------------------------------------------
  var overlayEl = document.getElementById("gdx-boot-overlay");
  var phaseEl = document.getElementById("gdx-boot-phase");
  var barEl = document.getElementById("gdx-progress-bar");
  var pctEl = document.getElementById("gdx-boot-pct");
  var codecEl = document.getElementById("gdx-boot-codec");
  var errorBoxEl = document.getElementById("gdx-error-box");

  function setBootProgress(pct, phaseText, codecText) {
    var clamped = Math.max(0, Math.min(100, Math.round(pct)));
    hostState.progress = clamped;
    if (barEl) barEl.style.width = clamped + "%";
    if (pctEl) pctEl.textContent = clamped + "%";
    if (phaseText && phaseEl) phaseEl.textContent = phaseText;
    if (codecText && codecEl) codecEl.textContent = codecText;
    emitHostEvent("boot-progress", { progress: clamped, phase: phaseText || "", codec: codecText || "" });
  }

  function showFatalError(err) {
    var msg = err && err.stack ? err.stack : String(err || "Unknown error");
    root.__bootStatus = "failed";
    hostState.bootStatus = "failed";
    root.__consoleErrors.push(msg);
    if (phaseEl) phaseEl.textContent = "Startup Failed";
    if (errorBoxEl) {
      errorBoxEl.textContent = msg;
      errorBoxEl.classList.add("gdx-visible");
    }
    emitHostEvent("fatal-error", { message: msg });
  }

  function hideBootOverlay() {
    if (!overlayEl) return;
    overlayEl.classList.add("gdx-hidden");
    setTimeout(function () {
      if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
    }, 260);
  }

  // ---------------------------------------------------------------------------
  // 5. IndexedDB SHA-256 Persistent Cache + Brotli/Gzip Streaming Layer
  // ---------------------------------------------------------------------------
  var origFetch = root.fetch.bind(root);
  var assetMap = cfg.compressedAssets || {};
  var assetProgress = Object.create(null);
  var IDB_NAME = "godottsx_web_h5_cache_v1";
  var IDB_STORE = "assets";
  var idbOpenPromise = null;
  var pendingCacheWrites = [];

  function buildScopedCacheKey(assetKey) {
    var basePath = "";
    try {
      basePath = String((root.location && root.location.pathname) || "/").replace(/\/[^/]*$/, "/");
    } catch (_) {
      basePath = "/";
    }
    return basePath + "::" + assetKey;
  }

  function openIdbCache() {
    if (!hostState.cacheEnabled || typeof root.indexedDB === "undefined" || !root.indexedDB) {
      return Promise.resolve(null);
    }
    if (idbOpenPromise) return idbOpenPromise;
    idbOpenPromise = new Promise(function (resolve) {
      try {
        var req = root.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: "key" });
          }
        };
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          resolve(null);
        };
      } catch (_) {
        resolve(null);
      }
    });
    return idbOpenPromise;
  }

  async function readCachedAsset(assetKey, meta) {
    if (!hostState.cacheEnabled || !meta || !meta.rawSha256) return null;
    var db = await openIdbCache();
    if (!db) return null;
    var scopedKey = buildScopedCacheKey(assetKey);
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(IDB_STORE, "readonly");
        var req = tx.objectStore(IDB_STORE).get(scopedKey);
        req.onsuccess = function () {
          var rec = req.result;
          if (!rec || rec.sha256 !== meta.rawSha256 || !rec.bytes) {
            resolve(null);
            return;
          }
          var u8 = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
          if (meta.rawBytes && u8.byteLength !== meta.rawBytes) {
            resolve(null);
            return;
          }
          if (!hasExpectedMagic(u8, meta.kind)) {
            resolve(null);
            return;
          }
          resolve(u8);
        };
        req.onerror = function () {
          resolve(null);
        };
      } catch (_) {
        resolve(null);
      }
    });
  }

  function writeCachedAsset(assetKey, meta, decodedBytes) {
    if (!hostState.cacheEnabled || !meta || !meta.rawSha256 || !decodedBytes) {
      return Promise.resolve(false);
    }
    var copyBuffer = decodedBytes.buffer.slice(decodedBytes.byteOffset, decodedBytes.byteOffset + decodedBytes.byteLength);
    var record = {
      key: buildScopedCacheKey(assetKey),
      sha256: meta.rawSha256,
      bytes: copyBuffer,
      size: copyBuffer.byteLength,
      cachedAt: Date.now(),
    };
    var p = openIdbCache()
      .then(function (db) {
        if (!db) return false;
        return new Promise(function (resolve) {
          function tryPut(allowClearRetry) {
            try {
              var tx = db.transaction(IDB_STORE, "readwrite");
              tx.objectStore(IDB_STORE).put(record);
              tx.oncomplete = function () {
                resolve(true);
              };
              tx.onerror = function () {
                var errName = tx.error && tx.error.name ? String(tx.error.name) : "";
                if (allowClearRetry && errName === "QuotaExceededError") {
                  try {
                    var clearTx = db.transaction(IDB_STORE, "readwrite");
                    clearTx.objectStore(IDB_STORE).clear();
                    clearTx.oncomplete = function () {
                      tryPut(false);
                    };
                    clearTx.onerror = function () {
                      resolve(false);
                    };
                    return;
                  } catch (_) {}
                }
                resolve(false);
              };
            } catch (_) {
              resolve(false);
            }
          }
          tryPut(true);
        });
      })
      .catch(function () {
        return false;
      });
    pendingCacheWrites.push(p);
    return p;
  }

  async function clearIdbAssetCache() {
    var db = await openIdbCache();
    if (!db) return false;
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      } catch (_) {
        resolve(false);
      }
    });
  }

  function updateAggregateFetchProgress(assetKey, loadedBytes, totalBytes, codecLabel) {
    assetProgress[assetKey] = {
      loaded: loadedBytes,
      total: Math.max(totalBytes || 1, loadedBytes || 1),
    };
    var keys = Object.keys(assetMap);
    var sumLoaded = 0;
    var sumTotal = 0;
    for (var i = 0; i < keys.length; i += 1) {
      var k = keys[i];
      var entry = assetProgress[k];
      var expected = (assetMap[k] && (assetMap[k].brBytes || assetMap[k].gzBytes || assetMap[k].rawBytes)) || 1;
      sumLoaded += entry ? Math.min(entry.loaded, entry.total) : 0;
      sumTotal += entry ? entry.total : expected;
    }
    var ratio = sumTotal > 0 ? sumLoaded / sumTotal : 0;
    setBootProgress(Math.min(92, Math.round(ratio * 90)), "Streaming engine & assets...", codecLabel || "");
  }

  function hasExpectedMagic(bytes, kind) {
    if (!bytes || bytes.length < 4) return false;
    if (kind === "wasm") {
      return bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
    }
    if (kind === "pck") {
      return bytes[0] === 0x47 && bytes[1] === 0x44 && bytes[2] === 0x50 && bytes[3] === 0x43;
    }
    return true;
  }

  function supportsNativeDecompression(format) {
    if (typeof root.DecompressionStream !== "function") return false;
    try {
      // eslint-disable-next-line no-new
      new root.DecompressionStream(format);
      return true;
    } catch (_) {
      return false;
    }
  }

  function readStreamWithProgress(stream, expectedTotal, onChunk) {
    var reader = stream.getReader();
    var chunks = [];
    var loaded = 0;
    function pump() {
      return reader.read().then(function (step) {
        if (step.done) {
          var merged = new Uint8Array(loaded);
          var offset = 0;
          for (var i = 0; i < chunks.length; i += 1) {
            merged.set(chunks[i], offset);
            offset += chunks[i].length;
          }
          return merged;
        }
        var part = step.value;
        chunks.push(part);
        loaded += part.byteLength;
        if (onChunk) onChunk(loaded, expectedTotal);
        return pump();
      });
    }
    return pump();
  }

  function createProgressTransformStream(expectedTotal, onChunk) {
    var loaded = 0;
    return new root.TransformStream({
      transform: function (chunk, controller) {
        loaded += chunk.byteLength;
        if (onChunk) onChunk(loaded, expectedTotal);
        controller.enqueue(chunk);
      },
    });
  }

  async function tryFetchEncodedAsset(assetKey, meta, candidate) {
    var resp = await origFetch(candidate.url, { credentials: "same-origin" });
    if (!resp.ok) {
      throw new Error("HTTP " + resp.status + " for " + candidate.url);
    }
    var contentEncoding = String(resp.headers.get("content-encoding") || "").toLowerCase();
    var headerLen = Number(resp.headers.get("content-length") || 0) || candidate.wireBytes || meta.rawBytes;

    // Case 1: Server/CDN already set Content-Encoding: br/gzip so browser decoded natively on the wire!
    var serverAlreadyDecoded =
      (candidate.codec === "br" && contentEncoding.indexOf("br") >= 0) ||
      (candidate.codec === "gz" && contentEncoding.indexOf("gzip") >= 0) ||
      candidate.codec === "raw";

    var decodedBytes;
    var usedMode;

    if (serverAlreadyDecoded) {
      if (resp.body && typeof resp.body.getReader === "function") {
        decodedBytes = await readStreamWithProgress(resp.body, headerLen, function (loaded, total) {
          updateAggregateFetchProgress(assetKey, loaded, total, candidate.codec.toUpperCase() + " (CDN)");
        });
      } else {
        decodedBytes = new Uint8Array(await resp.arrayBuffer());
        updateAggregateFetchProgress(assetKey, decodedBytes.byteLength, decodedBytes.byteLength, candidate.codec.toUpperCase());
      }
      usedMode = candidate.codec === "raw" ? "raw" : candidate.codec + "-server";
    } else if (candidate.codec === "br") {
      // Some servers omit Content-Encoding header even when decoded transparently, OR return raw .br bytes.
      var rawBytes = resp.body && typeof resp.body.getReader === "function"
        ? await readStreamWithProgress(resp.body, headerLen, function (loaded, total) {
            updateAggregateFetchProgress(assetKey, loaded, total, "BR stream");
          })
        : new Uint8Array(await resp.arrayBuffer());

      if (hasExpectedMagic(rawBytes, meta.kind)) {
        decodedBytes = rawBytes;
        usedMode = "br-transparent";
      } else if (supportsNativeDecompression("brotli")) {
        var brStream = new Response(rawBytes).body.pipeThrough(new root.DecompressionStream("brotli"));
        decodedBytes = new Uint8Array(await new Response(brStream).arrayBuffer());
        usedMode = "br-stream";
      } else {
        throw new Error("Host served raw .br without Content-Encoding: br and browser lacks DecompressionStream('brotli')");
      }
    } else if (candidate.codec === "gz") {
      if (!supportsNativeDecompression("gzip")) {
        throw new Error("Browser lacks native DecompressionStream('gzip')");
      }
      if (resp.body && typeof resp.body.pipeThrough === "function" && typeof root.TransformStream === "function") {
        var progressPipe = createProgressTransformStream(headerLen, function (loaded, total) {
          updateAggregateFetchProgress(assetKey, loaded, total, "GZIP stream");
        });
        var decompressedStream = resp.body.pipeThrough(progressPipe).pipeThrough(new root.DecompressionStream("gzip"));
        decodedBytes = new Uint8Array(await new Response(decompressedStream).arrayBuffer());
      } else {
        var gzBuf = await resp.arrayBuffer();
        var gzStream = new Response(gzBuf).body.pipeThrough(new root.DecompressionStream("gzip"));
        decodedBytes = new Uint8Array(await new Response(gzStream).arrayBuffer());
      }
      usedMode = "gz-stream";
    } else {
      throw new Error("Unsupported codec candidate: " + candidate.codec);
    }

    if (!hasExpectedMagic(decodedBytes, meta.kind)) {
      throw new Error("Decoded asset magic mismatch for " + assetKey + " via " + usedMode);
    }
    if (meta.rawBytes && decodedBytes.byteLength !== meta.rawBytes) {
      throw new Error(
        "Decoded byte length mismatch for " + assetKey + ": expected " + meta.rawBytes + ", got " + decodedBytes.byteLength,
      );
    }

    hostState.decodedAssets[assetKey] = {
      codec: usedMode,
      rawBytes: decodedBytes.byteLength,
      wireBytes: candidate.wireBytes || decodedBytes.byteLength,
      cacheHit: false,
    };
    writeCachedAsset(assetKey, meta, decodedBytes);
    emitHostEvent("asset-decoded", { asset: assetKey, codec: usedMode, rawBytes: decodedBytes.byteLength, cacheHit: false });
    return new Response(decodedBytes, {
      status: 200,
      statusText: "OK",
      headers: {
        "Content-Type": meta.mimeType || "application/octet-stream",
        "Content-Length": String(decodedBytes.byteLength),
      },
    });
  }

  async function resolveCompressedAssetResponse(assetKey, meta) {
    var cachedBytes = await readCachedAsset(assetKey, meta);
    if (cachedBytes) {
      hostState.cacheHits += 1;
      updateAggregateFetchProgress(assetKey, cachedBytes.byteLength, cachedBytes.byteLength, "IDB cache");
      hostState.decodedAssets[assetKey] = {
        codec: "idb-cache",
        rawBytes: cachedBytes.byteLength,
        wireBytes: 0,
        cacheHit: true,
      };
      emitHostEvent("asset-decoded", { asset: assetKey, codec: "idb-cache", rawBytes: cachedBytes.byteLength, cacheHit: true });
      return new Response(cachedBytes, {
        status: 200,
        statusText: "OK",
        headers: {
          "Content-Type": meta.mimeType || "application/octet-stream",
          "Content-Length": String(cachedBytes.byteLength),
        },
      });
    }

    var candidates = [];
    if (meta.brUrl) candidates.push({ codec: "br", url: meta.brUrl, wireBytes: meta.brBytes });
    if (meta.gzUrl) candidates.push({ codec: "gz", url: meta.gzUrl, wireBytes: meta.gzBytes });
    if (meta.rawUrl) candidates.push({ codec: "raw", url: meta.rawUrl, wireBytes: meta.rawBytes });

    var errors = [];
    for (var i = 0; i < candidates.length; i += 1) {
      try {
        return await tryFetchEncodedAsset(assetKey, meta, candidates[i]);
      } catch (err) {
        errors.push(candidates[i].codec + ": " + (err && err.message ? err.message : String(err)));
      }
    }
    throw new Error("Failed to stream " + assetKey + " (" + errors.join(" | ") + ")");
  }

  function matchAssetKey(input) {
    var urlStr = typeof input === "string" ? input : input && input.url ? String(input.url) : "";
    if (!urlStr) return "";
    var normalized = urlStr.split("?")[0].split("#")[0];
    var keys = Object.keys(assetMap);
    for (var i = 0; i < keys.length; i += 1) {
      var k = keys[i];
      if (normalized === k || normalized.endsWith("/" + k) || normalized.endsWith("./" + k)) {
        return k;
      }
    }
    return "";
  }

  root.fetch = function godotTsxStreamingFetch(input, init) {
    var matchedKey = matchAssetKey(input);
    if (!matchedKey) {
      return origFetch(input, init);
    }
    return resolveCompressedAssetResponse(matchedKey, assetMap[matchedKey]);
  };

  // ---------------------------------------------------------------------------
  // 6. Console & Error Diagnostics + GodotTSX Typed-ABI v2 Bridge Wiring
  // ---------------------------------------------------------------------------
  var origError = console.error.bind(console);
  var origWarn = console.warn.bind(console);
  console.error = function () {
    var msg = Array.prototype.slice.call(arguments).map(String).join(" ");
    root.__consoleErrors.push(msg);
    origError.apply(console, arguments);
  };
  console.warn = function () {
    var msg = Array.prototype.slice.call(arguments).map(String).join(" ");
    if (/GL_INVALID_/i.test(msg)) root.__glErrors.push(msg);
    origWarn.apply(console, arguments);
  };
  root.addEventListener("error", function (ev) {
    root.__consoleErrors.push(String((ev.error && ev.error.stack) || ev.message || ev));
  });
  root.addEventListener("unhandledrejection", function (ev) {
    root.__consoleErrors.push(String((ev.reason && ev.reason.stack) || ev.reason || ev));
  });

  root.__godottsxRecordRuntimeLog = function (level, source, detail) {
    root.__runtimeLogs.push({ level: level, source: source, detail: detail });
    if (level === "error") {
      root.__consoleErrors.push(source + ": " + JSON.stringify(detail));
    }
  };
  root.__godottsxEmitRuntimeLog = root.__godottsxRecordRuntimeLog;

  var typedAbiSdk = root.__minigameRequire("mini-game-host/shared-sdk/godot-typed-abi.js");
  var cachedBridge = null;
  var cachedRuntimeId = 0;

  function resolveBridge() {
    var mainModule = (root.__engine && root.__engine.module) || root.__godottsxGodotModule;
    var dyn = mainModule && mainModule.__godottsxDynamicLibraryExports;
    var staticExports = mainModule && (mainModule.__godottsxStaticWasmExports || mainModule.wasmExports);
    var side = (dyn && (dyn["godot/godottsx_runtime.wasm"] || dyn["godottsx_runtime.wasm"])) || staticExports;
    var runtimeId =
      side && typeof side.godottsx_typed_abi_runtime_id === "function"
        ? Number(side.godottsx_typed_abi_runtime_id()) >>> 0
        : 0;
    if (!mainModule || !side || runtimeId <= 0) return null;
    if (cachedBridge && cachedRuntimeId === runtimeId) return cachedBridge;
    var mod = Object.assign(Object.create(null), side);
    mod.runtimeId = runtimeId;
    mod.mainModule = mainModule;
    var heap = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
    mod.wasmMemory = [
      mainModule.wasmMemory,
      mainModule.memory,
      mainModule.asm && mainModule.asm.memory,
      side.memory,
      heap && heap.buffer,
    ].find(function (c) {
      return c instanceof WebAssembly.Memory || c instanceof ArrayBuffer;
    });
    Object.defineProperty(mod, "HEAPU8", {
      configurable: true,
      enumerable: true,
      get: function () {
        var h = mainModule.HEAPU8 || mainModule.HEAP8 || mainModule.HEAP32;
        return h ? new Uint8Array(h.buffer) : undefined;
      },
    });
    mod._malloc = side.godottsx_typed_abi_alloc;
    mod._free = side.godottsx_typed_abi_free;
    root.__godottsxGodotWasmModule = mod;
    cachedBridge = typedAbiSdk.createTypedAbiBridge({ module: mod });
    cachedRuntimeId = runtimeId;
    drainPendingDroppedEventRefHandles(cachedBridge);
    return cachedBridge;
  }

  var pendingDroppedRefHandles = [];
  var pendingDroppedRefHandleKeys = new Set();
  var droppedRefRetryScheduled = false;

  function collectDroppedEventRefHandles(value, depth, seenKeys, outHandles) {
    if (depth > 12 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i += 1) {
        collectDroppedEventRefHandles(value[i], depth + 1, seenKeys, outHandles);
      }
      return;
    }
    if (
      value.refCounted === true &&
      (value.__godottsxBackendTypedObjectRef === true || value.__godotType === "ObjectRef")
    ) {
      var h = value.typedObjectHandle;
      if (typeof value.typedObjectHandleLo === "number" && typeof value.typedObjectHandleHi === "number") {
        var lo = value.typedObjectHandleLo >>> 0;
        var hi = value.typedObjectHandleHi >>> 0;
        h = hi <= 0x1fffff
          ? hi * 4294967296 + lo
          : typeof BigInt === "function"
            ? (BigInt(hi) << 32n) | BigInt(lo)
            : hi * 4294967296 + lo;
      }
      if ((typeof h === "number" || typeof h === "bigint") && Number(h) > 0) {
        var key = String(h);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          outHandles.push(h);
        }
      }
      return;
    }
    var keys = Object.keys(value);
    for (var j = 0; j < keys.length; j += 1) {
      collectDroppedEventRefHandles(value[keys[j]], depth + 1, seenKeys, outHandles);
    }
  }

  function drainPendingDroppedEventRefHandles(bridge) {
    if (!bridge || typeof bridge.freeObject !== "function" || pendingDroppedRefHandles.length === 0) return;
    var list = pendingDroppedRefHandles.splice(0, pendingDroppedRefHandles.length);
    pendingDroppedRefHandleKeys.clear();
    for (var i = 0; i < list.length; i += 1) {
      try {
        bridge.freeObject(list[i]);
      } catch (_) {}
    }
  }

  function releaseDroppedEventRefHandles(ev) {
    if (!ev || typeof ev !== "object" || !ev.payload || typeof ev.payload !== "object") return;
    var handles = [];
    collectDroppedEventRefHandles(ev.payload, 0, new Set(), handles);
    if (handles.length === 0) return;
    var bridge = null;
    try {
      bridge = resolveBridge();
    } catch (_) {
      bridge = null;
    }
    if (bridge && typeof bridge.freeObject === "function") {
      drainPendingDroppedEventRefHandles(bridge);
      for (var i = 0; i < handles.length; i += 1) {
        try {
          bridge.freeObject(handles[i]);
        } catch (_) {}
      }
      return;
    }
    for (var k = 0; k < handles.length; k += 1) {
      var key = String(handles[k]);
      if (!pendingDroppedRefHandleKeys.has(key)) {
        pendingDroppedRefHandleKeys.add(key);
        pendingDroppedRefHandles.push(handles[k]);
      }
    }
    if (!droppedRefRetryScheduled && typeof setTimeout === "function") {
      droppedRefRetryScheduled = true;
      setTimeout(function retryReleaseDroppedHandles() {
        droppedRefRetryScheduled = false;
        var b = null;
        try {
          b = resolveBridge();
        } catch (_) {}
        if (b) drainPendingDroppedEventRefHandles(b);
      }, 16);
    }
  }

  var bootUtf8Decoder = typeof TextDecoder === "function" ? new TextDecoder("utf-8") : null;
  function decodeBootUtf8View(heapU8, ptr, len) {
    var start = ptr >>> 0;
    var size = len | 0;
    if (!heapU8 || size <= 0) return "";
    var end = start + size;
    if (bootUtf8Decoder) {
      return bootUtf8Decoder.decode(heapU8.subarray(start, end));
    }
    var out = "";
    var i = start;
    while (i < end) {
      var b0 = heapU8[i++];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
      } else if ((b0 & 0xe0) === 0xc0 && i < end) {
        out += String.fromCharCode(((b0 & 0x1f) << 6) | (heapU8[i++] & 0x3f));
      } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
        var b1 = heapU8[i++];
        var b2 = heapU8[i++];
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
        var c1 = heapU8[i++];
        var c2 = heapU8[i++];
        var c3 = heapU8[i++];
        var cp = (((b0 & 0x07) << 18) | ((c1 & 0x3f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f)) - 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  }

  root.__godottsxReceiveGodotEvent = function (rawEvent) {
    var ev = typeof rawEvent === "string" ? JSON.parse(rawEvent) : rawEvent;
    if (Array.isArray(ev)) ev = ev[0];
    if (ev && typeof root.__godottsxForwardMiniGameGodotEvent === "function") {
      root.__godottsxForwardMiniGameGodotEvent(ev, resolveBridge);
    } else if (ev) {
      releaseDroppedEventRefHandles(ev);
    }
  };
  root.__godottsxReceiveGodotEvent.__godottsxDefaultEventReceiver = true;
  if (typeof root.__godottsxReceiveGodotEventUtf8 !== "function") {
    root.__godottsxReceiveGodotEventUtf8 = function (heapU8, ptr, len) {
      if (typeof root.__godottsxReceiveGodotEvent !== "function") return 0;
      var raw = decodeBootUtf8View(heapU8, ptr, len);
      if (raw) root.__godottsxReceiveGodotEvent(raw);
      return 1;
    };
  }

  // ---------------------------------------------------------------------------
  // 7. Start Godot 4.6+ WebGL2 Engine
  // ---------------------------------------------------------------------------
  if (typeof root.Engine !== "function") {
    showFatalError(new Error("Godot Engine runtime script (./godot/index.js) failed to load."));
    return;
  }

  setBootProgress(4, "Initializing WebGL2 runtime...", String(cfg.compression || "br-gz").toUpperCase());
  var isStaticSingleWasm = cfg.staticSingleWasm !== false;
  var engine = new root.Engine({
    canvas: canvasEl,
    executable: "./godot/index",
    mainPack: "./godot/index.pck",
    staticSingleWasm: isStaticSingleWasm,
    hasSideWasm: !isStaticSingleWasm,
    dynamicLibraries: isStaticSingleWasm ? [] : ["./godot/index.side.wasm", "./godot/godottsx_runtime.wasm"],
    gdextensionLibs: isStaticSingleWasm ? [] : ["./godot/godottsx_runtime.wasm"],
    canvasResizePolicy: 0,
    focusCanvas: true,
    ensureCrossOriginIsolationHeaders: false,
    fileSizes: cfg.fileSizes || {},
    onProgress: function (current, total) {
      if (total > 0) {
        var pct = Math.min(98, Math.round((current / total) * 95));
        if (pct > hostState.progress) setBootProgress(pct, "Mounting game pack...");
      }
    },
    onPrint: function (m) {
      root.__runtimeLogs.push({ level: "info", source: "godot-print", detail: String(m) });
    },
    onPrintError: function (m) {
      var s = String(m || "");
      root.__runtimeLogs.push({ level: "error", source: "godot-print-error", detail: s });
      root.__consoleErrors.push("godot-print-error: " + s);
    },
  });

  root.__engine = engine;
  root.__bootStatus = "starting";
  hostState.bootStatus = "starting";

  engine
    .startGame({ canvas: canvasEl })
    .then(function () {
      root.__bootStatus = "started";
      hostState.bootStatus = "started";
      setBootProgress(100, "Ready");
      applyAdaptiveCanvasSize();
      hideBootOverlay();
      emitHostEvent("engine-ready", root.GodotTSXWebHost.getState());
    })
    .catch(function (err) {
      showFatalError(err);
    });
})(globalThis);
