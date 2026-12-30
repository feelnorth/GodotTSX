(function (root) {
  "use strict";

  var platformGlobal =
    typeof GameGlobal !== "undefined" && GameGlobal && typeof GameGlobal === "object"
      ? GameGlobal
      : typeof $global !== "undefined" && $global && typeof $global === "object"
        ? $global
        : null;
  var gameGlobal = platformGlobal || root.GameGlobal || root.$global || {};

  function resolvePlatformSpec() {
    var active =
      root.__godottsxActivePlatformSpec ||
      (gameGlobal && gameGlobal.__godottsxActivePlatformSpec) ||
      null;
    if (active && typeof active === "object" && active.id) {
      return active;
    }
    var registry = null;
    if (typeof require === "function") {
      try {
        registry = require("../mini-game-host/shared-sdk/platform-registry.js");
      } catch (_e1) {
        try {
          registry = require("../shared-sdk/platform-registry.js");
        } catch (_e2) {
          registry = null;
        }
      }
    }
    if (!registry && root.__godottsxMiniGamePlatformRegistry) {
      registry = root.__godottsxMiniGamePlatformRegistry;
    }
    var hintId = String(root.__godottsxActivePlatformId || "qq").toLowerCase();
    if (registry && typeof registry.getMiniGamePlatformSpec === "function") {
      var found = registry.getMiniGamePlatformSpec(hintId);
      if (found) return found;
    }
    return {
      id: hintId,
      displayName: "小游戏",
      family: "minigame",
      apiNamespace: "qq",
      fallbackNamespaces: ["wx"],
      wasmGlobals: ["QQWebAssembly", "WXWebAssembly", "WebAssembly"],
      preferPathWasmInstantiate: true,
      urlProtocols: [],
      objectStorageArgs: false,
    };
  }

  var spec = resolvePlatformSpec();
  var primaryNs = String(spec.apiNamespace || "wx");

  function resolveHostApi() {
    var candidates = [primaryNs].concat(Array.isArray(spec.fallbackNamespaces) ? spec.fallbackNamespaces : []);
    for (var i = 0; i < candidates.length; i += 1) {
      var ns = candidates[i];
      var cand =
        root[ns] ||
        (gameGlobal && gameGlobal[ns]) ||
        (ns === "qq" && typeof qq !== "undefined" ? qq : null) ||
        (ns === "my" && typeof my !== "undefined" ? my : null) ||
        (ns === "mt" && typeof mt !== "undefined" ? mt : null) ||
        (ns === "bl" && typeof bl !== "undefined" ? bl : null) ||
        (ns === "ks" && typeof ks !== "undefined" ? ks : null) ||
        (ns === "qg" && typeof qg !== "undefined" ? qg : null) ||
        (ns === "hbs" && typeof hbs !== "undefined" ? hbs : null) ||
        (ns === "kwaigame" && typeof kwaigame !== "undefined" ? kwaigame : null) ||
        (ns === "wx" && typeof wx !== "undefined" ? wx : null) ||
        null;
      if (cand && typeof cand === "object") {
        return { api: cand, resolvedNamespace: ns };
      }
    }
    return { api: null, resolvedNamespace: primaryNs };
  }

  var hostResolved = resolveHostApi();
  var hostApi = hostResolved.api;
  var listeners = Object.create(null);
  var canvases = [];
  var isPathBasedWasmInstantiate = false;
  var hasNativeWebAssemblyGlobal = false;
  var hasCustomWebAssemblyGlobal = false;
  var activeCustomWasmGlobalName = "";
  var targetListenerMap = typeof WeakMap === "function" ? new WeakMap() : null;
  var TOUCH_EVENT_TYPES = {
    touchstart: true,
    touchmove: true,
    touchend: true,
    touchcancel: true,
  };

  function loadSharedBinaryIo() {
    if (typeof require === "function") {
      var rels = [
        "../mini-game-host/shared-sdk/minigame-binary-io.js",
        "../shared-sdk/minigame-binary-io.js",
      ];
      for (var i = 0; i < rels.length; i += 1) {
        try {
          return require(rels[i]);
        } catch (_err) {
          // 尝试下一个相对路径
        }
      }
    }
    var fallback =
      root.__godottsxSharedBinaryIo ||
      (gameGlobal && gameGlobal.__godottsxSharedBinaryIo) ||
      null;
    if (fallback && typeof fallback.createMiniGameBinaryIo === "function") {
      return fallback;
    }
    throw new Error("缺少小游戏共享二进制 IO 模块 minigame-binary-io.js。");
  }

  var binaryIo = loadSharedBinaryIo().createMiniGameBinaryIo({ root: root });
  var MiniResponse = binaryIo.MiniResponse;
  var toUint8Array = binaryIo.toUint8Array;
  var toArrayBuffer = binaryIo.toArrayBuffer;
  var inflateRawBytesAsync = binaryIo.inflateRawBytesAsync;

  function loadPckDiskCacheModule() {
    if (root.__godottsxMiniGamePckDiskCache) {
      return root.__godottsxMiniGamePckDiskCache;
    }
    if (typeof require === "function") {
      var cands = ["./minigame-pck-disk-cache.js", "../platforms/minigame-pck-disk-cache.js"];
      for (var i = 0; i < cands.length; i += 1) {
        try {
          return require(cands[i]);
        } catch (_err) {
          // 尝试下一候选路径
        }
      }
    }
    return null;
  }

  var pckDiskCacheMod = loadPckDiskCacheModule();
  var pckDiskCache =
    pckDiskCacheMod && typeof pckDiskCacheMod.createMiniGamePckDiskCache === "function"
      ? pckDiskCacheMod.createMiniGamePckDiskCache({
          hostApi: hostApi,
          inflateRawBytesAsync: inflateRawBytesAsync,
          maxCacheBytes: Number(root.__godottsxMaxPckCacheBytes || 0),
          emitLog: emitRuntimeLog,
        })
      : null;
  if (pckDiskCache) {
    root.__godottsxPckDiskCache = pckDiskCache;
    gameGlobal.__godottsxPckDiskCache = pckDiskCache;
  }

  function loadBundleDiskBridgeModule() {
    if (root.__godottsxMiniGameBundleDiskBridge) {
      return root.__godottsxMiniGameBundleDiskBridge;
    }
    if (typeof require === "function") {
      var bCands = ["./minigame-bundle-disk-bridge.js", "../platforms/minigame-bundle-disk-bridge.js"];
      for (var bi = 0; bi < bCands.length; bi += 1) {
        try {
          return require(bCands[bi]);
        } catch (_err) {
          // 尝试下一候选路径
        }
      }
    }
    return null;
  }

  var bundleDiskBridgeMod = loadBundleDiskBridgeModule();
  if (bundleDiskBridgeMod && typeof bundleDiskBridgeMod.createMiniGameBundleDiskBridge === "function") {
    var bundleDiskBridge = bundleDiskBridgeMod.createMiniGameBundleDiskBridge({
      root: root,
      hostApi: hostApi,
      pckDiskCache: pckDiskCache,
      maxOpenFds: Number(root.__godottsxMaxOpenBundleFds || 0),
      emitLog: emitRuntimeLog,
    });
    bundleDiskBridge.installOnGlobal(root);
  }

  var systemInfo = resolveSystemInfo();
  root.GameGlobal = gameGlobal;
  if (hostApi && !root[primaryNs]) {
    safeSetProp(root, primaryNs, hostApi);
  }
  if (hostApi && !gameGlobal[primaryNs]) {
    safeSetProp(gameGlobal, primaryNs, hostApi);
  }
  gameGlobal.GameGlobal = gameGlobal;
  root.window = root.window || root;
  root.self = root.self || root.window;
  root.navigator = root.navigator || {
    userAgent: "GodotTSX " + spec.displayName + " (" + spec.id + ")",
    language: "zh-CN",
  };
  root.devicePixelRatio =
    root.devicePixelRatio || Number(systemInfo.pixelRatio || systemInfo.devicePixelRatio) || 1;
  var defaultWidth = Number(systemInfo.windowWidth || systemInfo.screenWidth) || 960;
  var defaultHeight = Number(systemInfo.windowHeight || systemInfo.screenHeight) || 540;
  if (!Number(root.innerWidth)) {
    root.innerWidth = defaultWidth;
  }
  if (!Number(root.innerHeight)) {
    root.innerHeight = defaultHeight;
  }
  root.screen = root.screen || {
    width: Number(systemInfo.screenWidth || defaultWidth) || defaultWidth,
    height: Number(systemInfo.screenHeight || defaultHeight) || defaultHeight,
    availWidth: Number(systemInfo.screenWidth || defaultWidth) || defaultWidth,
    availHeight: Number(systemInfo.screenHeight || defaultHeight) || defaultHeight,
  };

  installEventTarget(root);
  root.requestAnimationFrame =
    root.requestAnimationFrame ||
    (hostApi && typeof hostApi.requestAnimationFrame === "function"
      ? hostApi.requestAnimationFrame.bind(hostApi)
      : function (callback) {
          return setTimeout(function () {
            callback(Date.now());
          }, 16);
        });
  root.cancelAnimationFrame =
    root.cancelAnimationFrame ||
    (hostApi && typeof hostApi.cancelAnimationFrame === "function"
      ? hostApi.cancelAnimationFrame.bind(hostApi)
      : clearTimeout);

  if (!root.document) {
    safeSetProp(root, "document", createDocument());
  }
  installDocumentCompat(root.document);
  root.__godottsxCreateCanvas = root.__godottsxCreateCanvas || createCanvas;
  gameGlobal.__godottsxCreateCanvas = root.__godottsxCreateCanvas;
  installFetch();
  installWebAssemblyCompat();
  installAudioContextCompat();
  installTouchLifecycle();
  installKeyboardLifecycle();

  var snapshot = {
    platform: spec.id,
    family: spec.family || "minigame",
    apiNamespace: primaryNs,
    resolvedNamespace: hostResolved.resolvedNamespace,
    hasHostApi: Boolean(hostApi),
    hasCanvas: Boolean(
      (hostApi && typeof hostApi.createCanvas === "function") ||
        (gameGlobal && gameGlobal.screencanvas),
    ),
    hasDocument: Boolean(root.document),
    hasAnimationFrame: typeof root.requestAnimationFrame === "function",
    hasFetch: typeof root.fetch === "function",
    hasAudioContext: typeof root.AudioContext === "function",
    hasWebAssembly: hasNativeWebAssemblyGlobal,
    hasCustomWebAssembly: hasCustomWebAssemblyGlobal,
    customWebAssemblyGlobal: activeCustomWasmGlobalName,
    wasmInstantiateMode: isPathBasedWasmInstantiate ? "path" : "arraybuffer",
    hasInstantiateWasm: typeof root.__godottsxInstantiateWasm === "function",
    hasTouchLifecycle: Boolean(hostApi && hostApi.onTouchStart && hostApi.onTouchEnd),
  };
  root.__godottsxAdapterSnapshot = snapshot;
  gameGlobal.__godottsxAdapterSnapshot = snapshot;
  var pascalId = spec.id.charAt(0).toUpperCase() + spec.id.slice(1);
  root["__godottsx" + pascalId + "AdapterSnapshot"] = snapshot;
  gameGlobal["__godottsx" + pascalId + "AdapterSnapshot"] = snapshot;

  function resolveSystemInfo() {
    if (hostApi && typeof hostApi.getSystemInfoSync === "function") {
      try {
        var info = hostApi.getSystemInfoSync();
        if (info && typeof info === "object") {
          return info;
        }
      } catch (_err) {
        return {};
      }
    }
    return {};
  }

  function safeSetProp(target, key, value) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
      return false;
    }
    try {
      target[key] = value;
      if (target[key] === value) {
        return true;
      }
    } catch (_e) {
      // 回退到 defineProperty
    }
    try {
      Object.defineProperty(target, key, {
        value: value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return true;
    } catch (_e2) {
      return false;
    }
  }

  function getTargetListeners(target) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
      return listeners;
    }
    if (targetListenerMap) {
      var mapped = targetListenerMap.get(target);
      if (!mapped) {
        mapped = Object.create(null);
        targetListenerMap.set(target, mapped);
      }
      return mapped;
    }
    return listeners;
  }

  function addTargetListener(target, type, listener) {
    if (!type || typeof listener !== "function") return;
    var map = getTargetListeners(target);
    var list = map[type] || (map[type] = []);
    if (list.indexOf(listener) < 0) {
      list.push(listener);
    }
  }

  function removeTargetListener(target, type, listener) {
    var map = getTargetListeners(target);
    var list = map[type] || [];
    map[type] = listener
      ? list.filter(function (entry) {
          return entry !== listener;
        })
      : [];
  }

  function dispatchTargetListeners(target, event) {
    var type = event && event.type;
    if (!type) return true;
    var map = getTargetListeners(target);
    var list = map[type] || [];
    var copy = list.slice();
    for (var i = 0; i < copy.length; i += 1) {
      copy[i].call(target, event);
    }
    return true;
  }

  function installEventTarget(target) {
    if (!target) return target;
    if (typeof target.addEventListener !== "function") {
      safeSetProp(target, "addEventListener", function (type, fn) {
        addTargetListener(target, type, fn);
      });
    }
    if (typeof target.removeEventListener !== "function") {
      safeSetProp(target, "removeEventListener", function (type, fn) {
        removeTargetListener(target, type, fn);
      });
    }
    if (typeof target.dispatchEvent !== "function") {
      safeSetProp(target, "dispatchEvent", function (ev) {
        return dispatchTargetListeners(target, ev);
      });
    }
    return target;
  }

  function installCanvasDomCompat(canvas, fallbackId) {
    if (!canvas || typeof canvas !== "object") return canvas;
    var dpr = Number(root.devicePixelRatio) || 1;
    var winW = Number(root.innerWidth) || defaultWidth;
    var winH = Number(root.innerHeight) || defaultHeight;
    if (!canvas.id) safeSetProp(canvas, "id", fallbackId || "godot-canvas");
    if (!canvas.style || typeof canvas.style !== "object") safeSetProp(canvas, "style", {});
    if (!Number(canvas.width)) safeSetProp(canvas, "width", Math.round(winW * dpr));
    if (!Number(canvas.height)) safeSetProp(canvas, "height", Math.round(winH * dpr));
    if (!Number(canvas.clientWidth)) safeSetProp(canvas, "clientWidth", winW);
    if (!Number(canvas.clientHeight)) safeSetProp(canvas, "clientHeight", winH);
    if (typeof canvas.getBoundingClientRect !== "function") {
      safeSetProp(canvas, "getBoundingClientRect", function () {
        var cw = Number(canvas.clientWidth) || winW;
        var ch = Number(canvas.clientHeight) || winH;
        return { x: 0, y: 0, left: 0, top: 0, right: cw, bottom: ch, width: cw, height: ch };
      });
    }
    if (typeof canvas.focus !== "function") safeSetProp(canvas, "focus", function () {});
    if (typeof canvas.blur !== "function") safeSetProp(canvas, "blur", function () {});
    if (typeof canvas.setAttribute !== "function") safeSetProp(canvas, "setAttribute", function () {});
    if (typeof canvas.removeAttribute !== "function") safeSetProp(canvas, "removeAttribute", function () {});
    installEventTarget(canvas);
    return canvas;
  }

  function createCanvas(id) {
    var rawCanvas = null;
    if (hostApi && typeof hostApi.createCanvas === "function") {
      rawCanvas = hostApi.createCanvas();
    } else if (gameGlobal && gameGlobal.screencanvas && canvases.length === 0) {
      rawCanvas = gameGlobal.screencanvas;
    } else if (root.canvas && canvases.length === 0) {
      rawCanvas = root.canvas;
    }
    if (!rawCanvas) {
      rawCanvas = {
        tagName: "CANVAS",
        nodeName: "CANVAS",
        getContext: function () {
          return null;
        },
      };
    }
    installCanvasDomCompat(rawCanvas, id || (canvases.length === 0 ? "godot-canvas" : "offscreen-canvas"));
    canvases.push(rawCanvas);
    if (canvases.length === 1 && !root.canvas) {
      safeSetProp(root, "canvas", rawCanvas);
    }
    return rawCanvas;
  }

  function createDocument() {
    var body = installEventTarget({
      tagName: "BODY",
      style: {},
      appendChild: function (el) {
        return el;
      },
      removeChild: function (el) {
        return el;
      },
    });
    var doc = {
      documentElement: installEventTarget({ tagName: "HTML", style: {}, clientWidth: defaultWidth, clientHeight: defaultHeight }),
      head: body,
      body: body,
      visibilityState: "visible",
      hidden: false,
      title: spec.displayName || "GodotTSX",
      createElement: function (tag) {
        var upper = String(tag || "").toUpperCase();
        if (upper === "CANVAS") {
          return createCanvas();
        }
        return installEventTarget({
          tagName: upper,
          style: {},
          setAttribute: function () {},
          removeAttribute: function () {},
          appendChild: function (c) {
            return c;
          },
        });
      },
      getElementById: function (id) {
        for (var i = 0; i < canvases.length; i += 1) {
          if (canvases[i] && canvases[i].id === id) return canvases[i];
        }
        return id === "godot-canvas" && canvases.length > 0 ? canvases[0] : null;
      },
      querySelector: function (sel) {
        if (sel === "canvas" || sel === "#godot-canvas" || sel === "#canvas") {
          return canvases.length > 0 ? canvases[0] : createCanvas("godot-canvas");
        }
        return null;
      },
      querySelectorAll: function (sel) {
        if (sel === "canvas" || sel === "#godot-canvas") {
          return canvases.slice();
        }
        return [];
      },
    };
    return installEventTarget(doc);
  }

  function installDocumentCompat(doc) {
    if (!doc) return;
    installEventTarget(doc);
    if (!doc.querySelector) {
      safeSetProp(doc, "querySelector", function (sel) {
        if (sel === "canvas" || sel === "#godot-canvas") {
          return canvases[0] || null;
        }
        return null;
      });
    }
  }

  function normalizeTouchList(rawTouches) {
    var list = Array.isArray(rawTouches) ? rawTouches : [];
    return list.map(function (t, idx) {
      var s = t && typeof t === "object" ? t : {};
      var x = Number(s.clientX != null ? s.clientX : s.x != null ? s.x : s.pageX != null ? s.pageX : 0);
      var y = Number(s.clientY != null ? s.clientY : s.y != null ? s.y : s.pageY != null ? s.pageY : 0);
      return {
        identifier: s.identifier != null ? s.identifier : idx,
        x: x,
        y: y,
        clientX: x,
        clientY: y,
        pageX: Number(s.pageX != null ? s.pageX : x),
        pageY: Number(s.pageY != null ? s.pageY : y),
        screenX: Number(s.screenX != null ? s.screenX : x),
        screenY: Number(s.screenY != null ? s.screenY : y),
      };
    });
  }

  function installTouchLifecycle() {
    if (!hostApi) return;
    var mappings = [
      ["onTouchStart", "touchstart"],
      ["onTouchMove", "touchmove"],
      ["onTouchEnd", "touchend"],
      ["onTouchCancel", "touchcancel"],
    ];
    mappings.forEach(function (pair) {
      var method = pair[0];
      var domType = pair[1];
      if (typeof hostApi[method] !== "function") return;
      hostApi[method](function (rawEvent) {
        var primaryCanvas = canvases[0] || root.__godottsxGodotCanvas || null;
        var touches = normalizeTouchList(rawEvent && rawEvent.touches);
        var changedTouches = normalizeTouchList(
          (rawEvent && rawEvent.changedTouches) || (rawEvent && rawEvent.touches),
        );
        var ev = {
          type: domType,
          target: primaryCanvas || root,
          currentTarget: primaryCanvas || root,
          touches: touches,
          targetTouches: touches,
          changedTouches: changedTouches,
          timeStamp: (rawEvent && rawEvent.timeStamp) || Date.now(),
          preventDefault: function () {},
          stopPropagation: function () {},
        };
        if (primaryCanvas && TOUCH_EVENT_TYPES[domType]) {
          dispatchTargetListeners(primaryCanvas, ev);
        }
        if (root.document) {
          dispatchTargetListeners(root.document, ev);
        }
        dispatchTargetListeners(root, ev);
      });
    });
  }

  function installKeyboardLifecycle() {
    var activeKeys = Object.create(null);
    function inferCode(rawKey, keyCodeNum) {
      if (rawKey === " " || rawKey === "Space" || rawKey === "Spacebar") return "Space";
      if (/^[a-zA-Z]$/.test(rawKey)) return "Key" + rawKey.toUpperCase();
      if (/^[0-9]$/.test(rawKey)) return "Digit" + rawKey;
      if (/^(?:Enter|Escape|Tab|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|F[1-9]|F1[0-2])$/.test(rawKey)) return rawKey;
      if (keyCodeNum >= 65 && keyCodeNum <= 90) return "Key" + String.fromCharCode(keyCodeNum);
      if (keyCodeNum >= 48 && keyCodeNum <= 57) return "Digit" + String.fromCharCode(keyCodeNum);
      var byNum = { 8: "Backspace", 9: "Tab", 13: "Enter", 16: "ShiftLeft", 17: "ControlLeft", 18: "AltLeft", 27: "Escape", 32: "Space", 37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown" };
      return byNum[keyCodeNum] || rawKey || "";
    }
    function inferKey(code, shiftActive) {
      if (code === "Space") return " ";
      var lm = /^Key([A-Z])$/.exec(code);
      if (lm) return shiftActive ? lm[1] : lm[1].toLowerCase();
      var dm = /^Digit([0-9])$/.exec(code);
      if (dm) return dm[1];
      return code || "";
    }
    function dispatchKey(domType, rawEvent) {
      var src = rawEvent && typeof rawEvent === "object" ? rawEvent : {};
      var rawCode = typeof src.code === "string" ? src.code.trim() : "";
      var rawKey = typeof src.key === "string" ? src.key : "";
      var keyCodeNum = Number(src.keyCode != null ? src.keyCode : src.which || 0) || 0;
      var code = rawCode || inferCode(rawKey, keyCodeNum);
      var shiftKey = typeof src.shiftKey === "boolean" ? src.shiftKey : Boolean(activeKeys.ShiftLeft || activeKeys.ShiftRight);
      var key = !rawKey || rawKey === "Space" || rawKey === "Spacebar" ? inferKey(code, shiftKey) : rawKey;
      var token = code || key;
      if (!token) return;
      var repeat = false;
      if (domType === "keydown") {
        repeat = typeof src.repeat === "boolean" ? src.repeat : Boolean(activeKeys[token]);
        activeKeys[token] = { code: code, key: key };
      } else {
        delete activeKeys[token];
      }
      var primaryCanvas = canvases[0] || root.__godottsxGodotCanvas || null;
      var ev = {
        type: domType,
        code: code,
        key: key,
        keyCode: keyCodeNum,
        which: keyCodeNum,
        repeat: Boolean(repeat),
        shiftKey: shiftKey,
        altKey: typeof src.altKey === "boolean" ? src.altKey : Boolean(activeKeys.AltLeft || activeKeys.AltRight),
        ctrlKey: typeof src.ctrlKey === "boolean" ? src.ctrlKey : Boolean(activeKeys.ControlLeft || activeKeys.ControlRight),
        metaKey: typeof src.metaKey === "boolean" ? src.metaKey : Boolean(activeKeys.MetaLeft || activeKeys.MetaRight),
        target: primaryCanvas || root,
        currentTarget: primaryCanvas || root,
        timeStamp: Number(src.timeStamp || Date.now()) || Date.now(),
        defaultPrevented: false,
        preventDefault: function () { this.defaultPrevented = true; },
        stopPropagation: function () {},
      };
      if (primaryCanvas) dispatchTargetListeners(primaryCanvas, ev);
      if (root.document) dispatchTargetListeners(root.document, ev);
      dispatchTargetListeners(root, ev);
    }
    if (!hostApi) return;
    if (typeof hostApi.onKeyDown === "function") {
      try { hostApi.onKeyDown(function (raw) { dispatchKey("keydown", raw); }); } catch (_e) {}
    }
    if (typeof hostApi.onKeyUp === "function") {
      try { hostApi.onKeyUp(function (raw) { dispatchKey("keyup", raw); }); } catch (_e) {}
    }
    if (typeof hostApi.onHide === "function") {
      try {
        hostApi.onHide(function () {
          var items = Object.keys(activeKeys).map(function (k) { return activeKeys[k]; });
          activeKeys = Object.create(null);
          for (var i = 0; i < items.length; i += 1) {
            if (items[i]) dispatchKey("keyup", items[i]);
          }
        });
      } catch (_e) {}
    }
  }

  function stripPlatformScheme(rawUrl) {
    return String(rawUrl || "")
      .replace(/^[a-z0-9_+-]+game:\/\//i, "")
      .replace(/^\.\//, "")
      .split("?")[0]
      .split("#")[0];
  }

  function installFetch() {
    safeSetProp(root, "fetch", function fetchMiniGameFile(input, init) {
      var raw = typeof input === "string" ? input : String(input && input.url ? input.url : input);
      var stripped = stripPlatformScheme(raw);
      var remotePack = resolveCompressedAsset("__godottsxRemoteGodotPackAssets", stripped);
      if (remotePack && remotePack.url && pckDiskCache) {
        return pckDiskCache
          .loadOrDownloadRemotePack("godot/index.pck", remotePack, function onPackProg(prog) {
            if (root.__godottsxBootSplash && typeof root.__godottsxBootSplash.updatePhase === "function") {
              root.__godottsxBootSplash.updatePhase(prog.phase || "pck-download", prog.ratio, prog);
            }
          })
          .then(function (outcome) {
            root.__godottsxLastPckLoadSource = outcome.source;
            if (gameGlobal && typeof gameGlobal === "object") {
              gameGlobal.__godottsxLastPckLoadSource = outcome.source;
            }
            return new MiniResponse(outcome.arrayBuffer, { status: 200, url: stripped });
          });
      }
      if (/^https?:\/\//i.test(raw) && !/^https?:\/\/usr\//i.test(raw)) {
        if (typeof root.__godottsxNativeFetch === "function") {
          return root.__godottsxNativeFetch.call(root, input, init);
        }
        return requestRemote(raw);
      }
      var url = stripped;
      if (isPathBasedWasmInstantiate && /\.wasm(?:\.br)?$/i.test(url)) {
        var pkgPath = resolveCompressedPackageWasmPath(url);
        if (pkgPath) {
          emitRuntimeLog("info", spec.id + "-fetch-wasm-path-only", { url: url, packagePath: pkgPath });
          return Promise.resolve(
            new MiniResponse(new ArrayBuffer(0), {
              status: 200,
              url: url,
              headers: { "content-type": "application/wasm" },
            }),
          );
        }
      }
      return readLocalFile(url);
    });
  }

  function getFsManager() {
    if (hostApi && typeof hostApi.getFileSystemManager === "function") {
      try {
        return hostApi.getFileSystemManager();
      } catch (_err) {
        return null;
      }
    }
    return null;
  }

  function resolveCompressedAsset(mapGlobalName, filePath) {
    var map = root[mapGlobalName] || (gameGlobal && gameGlobal[mapGlobalName]);
    if (!map || typeof map !== "object") return null;
    var norm = stripPlatformScheme(filePath).replace(/\\/g, "/").replace(/^\/+/, "");
    return map[norm] || map["/" + norm] || map["./" + norm] || null;
  }

  function createLocalCandidates(filePath) {
    var norm = stripPlatformScheme(filePath).replace(/\\/g, "/");
    var bare = norm.replace(/^\/+/, "");
    var list = [norm];
    if (/\.pck$/i.test(norm)) {
      list.push(norm.replace(/\.pck$/i, ".bin"));
    }
    if (bare) {
      list.push(bare, "./" + bare, "/" + bare);
      if (/\.pck$/i.test(bare)) {
        list.push(bare.replace(/\.pck$/i, ".bin"), "./" + bare.replace(/\.pck$/i, ".bin"));
      }
      if (spec.family === "quickgame-rpk") {
        list.push("internal://files/" + bare);
      }
    }
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i];
      if (item && !seen[item]) {
        seen[item] = true;
        out.push(item);
      }
    }
    return out;
  }

  function readRawCandidates(fsManager, candidates) {
    if (!fsManager) return Promise.resolve({ ok: false, data: null, candidate: "" });
    if (typeof fsManager.readFile === "function") {
      var idx = 0;
      return new Promise(function (resolve) {
        function next() {
          if (idx >= candidates.length) {
            resolve({ ok: false, data: null, candidate: "" });
            return;
          }
          var cand = candidates[idx];
          idx += 1;
          fsManager.readFile({
            filePath: cand,
            success: function (res) {
              var payload = res && res.data !== undefined ? res.data : res;
              resolve({ ok: true, data: payload || new ArrayBuffer(0), candidate: cand });
            },
            fail: function () {
              next();
            },
          });
        }
        next();
      });
    }
    if (typeof fsManager.readFileSync === "function") {
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          var syncData = fsManager.readFileSync(candidates[i]);
          return Promise.resolve({ ok: true, data: syncData || new ArrayBuffer(0), candidate: candidates[i] });
        } catch (_e) {
          // 尝试下一候选路径
        }
      }
    }
    return Promise.resolve({ ok: false, data: null, candidate: "" });
  }

  function readLocalFile(filePath) {
    var fsManager = getFsManager();
    if (!fsManager) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: filePath }));
    }
    var compressedPack = resolveCompressedAsset("__godottsxCompressedGodotPackAssets", filePath);
    if (compressedPack && compressedPack.target) {
      return readRawCandidates(fsManager, createLocalCandidates(compressedPack.target)).then(function (res) {
        if (!res.ok) {
          return readUncompressed(fsManager, filePath);
        }
        return inflateRawBytesAsync(res.data, Number(compressedPack.rawSize || 0)).then(
          function (inflated) {
            var buf = toArrayBuffer(inflated);
            emitRuntimeLog("info", spec.id + "-fetch-local-pack-inflated", {
              url: filePath,
              filePath: res.candidate,
              inflatedBytes: buf.byteLength,
            });
            return new MiniResponse(buf, { status: 200, url: filePath });
          },
          function () {
            return readUncompressed(fsManager, filePath);
          },
        );
      });
    }
    var compressedDeflateWasm = resolveCompressedAsset("__godottsxDeflatedGodotWasmAssets", filePath);
    if (compressedDeflateWasm && compressedDeflateWasm.target) {
      return readRawCandidates(fsManager, createLocalCandidates(compressedDeflateWasm.target)).then(function (res) {
        if (!res.ok) {
          return readUncompressed(fsManager, filePath);
        }
        return inflateRawBytesAsync(res.data, Number(compressedDeflateWasm.rawSize || 0)).then(
          function (inflated) {
            return new MiniResponse(toArrayBuffer(inflated), {
              status: 200,
              url: filePath,
              headers: { "content-type": "application/wasm" },
            });
          },
          function () {
            return readUncompressed(fsManager, filePath);
          },
        );
      });
    }
    return readUncompressed(fsManager, filePath);
  }

  function readUncompressed(fsManager, filePath) {
    return readRawCandidates(fsManager, createLocalCandidates(filePath)).then(function (res) {
      if (res.ok) {
        return new MiniResponse(toArrayBuffer(toUint8Array(res.data)), { status: 200, url: filePath });
      }
      return new MiniResponse(new ArrayBuffer(0), { status: 404, url: filePath });
    });
  }

  function requestRemote(url) {
    if (!hostApi) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: url }));
    }
    var fsManager = getFsManager();
    if (typeof hostApi.downloadFile === "function" && fsManager) {
      return new Promise(function (resolve) {
        hostApi.downloadFile({
          url: url,
          success: function (res) {
            var status = Number((res && res.statusCode) || 200);
            var tmp = res && (res.tempFilePath || res.apFilePath || res.filePath);
            if (status < 200 || status >= 300 || !tmp) {
              resolve(new MiniResponse(new ArrayBuffer(0), { status: status || 500, url: url }));
              return;
            }
            readRawCandidates(fsManager, [tmp]).then(function (readRes) {
              if (readRes.ok) {
                resolve(new MiniResponse(toArrayBuffer(toUint8Array(readRes.data)), { status: status, url: url }));
              } else {
                resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
              }
            });
          },
          fail: function () {
            resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
          },
        });
      });
    }
    var reqFn =
      typeof hostApi.request === "function"
        ? hostApi.request.bind(hostApi)
        : typeof hostApi.httpRequest === "function"
          ? hostApi.httpRequest.bind(hostApi)
          : null;
    if (!reqFn) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: url }));
    }
    return new Promise(function (resolve) {
      reqFn({
        url: url,
        method: "GET",
        responseType: "arraybuffer",
        dataType: "arraybuffer",
        success: function (res) {
          var status = Number((res && (res.statusCode || res.status)) || 200);
          var payload = res && res.data ? toArrayBuffer(toUint8Array(res.data)) : new ArrayBuffer(0);
          resolve(new MiniResponse(payload, { status: status, url: url }));
        },
        fail: function () {
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
        },
      });
    });
  }

  function normalizePackageWasmPath(wasmUrl) {
    var cleaned = stripPlatformScheme(wasmUrl).replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleaned || /^(?:https?:|internal:|file:|blob:|data:)/i.test(cleaned)) {
      return "";
    }
    return /\.wasm(?:\.br)?$/i.test(cleaned) ? cleaned : "";
  }

  function resolveCompressedPackageWasmPath(wasmUrl) {
    var map =
      root.__godottsxCompressedGodotWasmAssets ||
      (gameGlobal && gameGlobal.__godottsxCompressedGodotWasmAssets) ||
      {};
    var norm = normalizePackageWasmPath(wasmUrl);
    if (norm && map[norm]) {
      return normalizePackageWasmPath(map[norm]) || norm;
    }
    return norm;
  }

  function createWasmPathCandidates(wasmUrl) {
    var primary = resolveCompressedPackageWasmPath(wasmUrl);
    var norm = normalizePackageWasmPath(wasmUrl);
    var list = [];
    function pushVariants(p, withSlash) {
      var bare = String(p || "").replace(/^\/+/, "").replace(/^\.\//, "");
      if (!bare) return;
      list.push(bare, "./" + bare);
      if (withSlash) list.push("/" + bare);
    }
    if (primary) {
      pushVariants(primary, true);
      if (/\.wasm\.br$/i.test(primary)) {
        pushVariants(primary.replace(/\.wasm\.br$/i, ".wasm"), true);
      }
    }
    if (norm && norm !== primary) {
      pushVariants(norm, false);
    }
    var seen = Object.create(null);
    return list.filter(function (item) {
      if (!item || seen[item]) return false;
      seen[item] = true;
      return true;
    });
  }

  function installWebAssemblyCompat() {
    var nativeWasm =
      root.WebAssembly ||
      (gameGlobal && gameGlobal.WebAssembly) ||
      (typeof WebAssembly !== "undefined" ? WebAssembly : null);
    hasNativeWebAssemblyGlobal = Boolean(nativeWasm);

    var customWasm = null;
    var wasmGlobalList = Array.isArray(spec.wasmGlobals) ? spec.wasmGlobals : [];
    for (var i = 0; i < wasmGlobalList.length; i += 1) {
      var gName = wasmGlobalList[i];
      if (gName === "WebAssembly") continue;
      var candidate =
        root[gName] ||
        (gameGlobal && gameGlobal[gName]) ||
        (hostApi && hostApi[gName]) ||
        null;
      if (candidate && typeof candidate.instantiate === "function") {
        customWasm = candidate;
        activeCustomWasmGlobalName = gName;
        break;
      }
    }
    hasCustomWebAssemblyGlobal = Boolean(customWasm);

    var mode = String(root.__godottsxWasmInstantiateMode || "").toLowerCase();
    var preferCustomPath =
      mode !== "arraybuffer" &&
      Boolean(customWasm) &&
      spec.preferPathWasmInstantiate !== false;
    var hostWasm = preferCustomPath ? customWasm : nativeWasm || customWasm;
    if (!hostWasm || typeof hostWasm.instantiate !== "function") {
      return;
    }
    isPathBasedWasmInstantiate = mode === "path" || preferCustomPath;

    if (nativeWasm && typeof nativeWasm.instantiateStreaming === "function") {
      try {
        nativeWasm.instantiateStreaming = undefined;
      } catch (_e) {
        // 严格宿主只读属性忽略
      }
    }
    if (!nativeWasm && customWasm) {
      safeSetProp(root, "WebAssembly", customWasm);
    }

    function readWasmMetaBytes(wasmUrl) {
      var basePath = normalizePackageWasmPath(wasmUrl).replace(/\.wasm\.br$/i, ".wasm");
      var fsManager = getFsManager();
      if (!basePath || !fsManager) return Promise.resolve(null);
      return readRawCandidates(fsManager, createLocalCandidates(basePath)).then(function (res) {
        return res.ok ? toUint8Array(res.data) : null;
      });
    }

    function finishInstantiate(result, wasmUrl, onSuccess, withMeta) {
      if (typeof onSuccess !== "function") return result;
      if (!withMeta) {
        onSuccess(result.instance, result.module);
        return result;
      }
      return readWasmMetaBytes(wasmUrl).then(function (metaBytes) {
        onSuccess(result.instance, metaBytes || result.module);
        return result;
      });
    }

    function instantiateByPathCandidates(api, wasmUrl, imports, onSuccess) {
      var candidates = createWasmPathCandidates(wasmUrl);
      if (candidates.length === 0) {
        return Promise.reject(new Error(spec.displayName + " WebAssembly.instantiate 缺少有效包内 .wasm/.wasm.br 路径。"));
      }
      var idx = 0;
      var errors = [];
      function tryOne() {
        var cand = candidates[idx];
        idx += 1;
        return Promise.resolve()
          .then(function () {
            return api.instantiate(cand, imports);
          })
          .then(function (res) {
            emitRuntimeLog("info", "webassembly-instantiate-passed", {
              platform: spec.id,
              sourceKind: "path",
              pathSource: cand,
            });
            return finishInstantiate(res, wasmUrl, onSuccess, true);
          })
          .catch(function (err) {
            var errName = err && err.name ? String(err.name) : "Error";
            if (errName === "LinkError" || errName === "RuntimeError") {
              throw err;
            }
            errors.push(cand + ": " + String((err && (err.message || err.errMsg)) || err));
            if (idx < candidates.length) {
              return tryOne();
            }
            throw new Error(spec.displayName + " WebAssembly 路径实例化全部失败：" + errors.join(" | "));
          });
      }
      return tryOne();
    }

    var instantiateFn = function instantiateUniversalMiniGameWasm(response, imports, onSuccess, fallbackUrl) {
      var wasmUrl = String(fallbackUrl || (response && response.url) || "");
      if (root.__godottsxBootSplash && typeof root.__godottsxBootSplash.updatePhase === "function") {
        root.__godottsxBootSplash.updatePhase("wasm-instantiate", 0.35, { wasmUrl: wasmUrl });
      }
      if (isPathBasedWasmInstantiate) {
        return instantiateByPathCandidates(hostWasm, wasmUrl, imports, onSuccess).then(function (res) {
          if (root.__godottsxBootSplash && typeof root.__godottsxBootSplash.updatePhase === "function") {
            root.__godottsxBootSplash.updatePhase("wasm-instantiate", 1, { wasmUrl: wasmUrl });
          }
          return res;
        });
      }
      var responsePromise =
        response && typeof response.arrayBuffer === "function"
          ? response.arrayBuffer()
          : readLocalFile(wasmUrl).then(function (r) {
              return r.arrayBuffer();
            });
      return responsePromise
        .then(function (buffer) {
          if (!buffer || buffer.byteLength === 0) {
            return readLocalFile(wasmUrl.replace(/\.wasm\.br$/i, ".wasm")).then(function (r) {
              return r.arrayBuffer();
            });
          }
          return buffer;
        })
        .then(function (buffer) {
          emitRuntimeLog("info", "webassembly-instantiate-started", {
            platform: spec.id,
            sourceKind: "arraybuffer",
            wasmUrl: wasmUrl,
            byteLength: buffer ? buffer.byteLength : 0,
          });
          return Promise.resolve((nativeWasm || hostWasm).instantiate(buffer, imports)).then(function (res) {
            emitRuntimeLog("info", "webassembly-instantiate-passed", {
              platform: spec.id,
              sourceKind: "arraybuffer",
              wasmUrl: wasmUrl,
              byteLength: buffer ? buffer.byteLength : 0,
            });
            if (root.__godottsxBootSplash && typeof root.__godottsxBootSplash.updatePhase === "function") {
              root.__godottsxBootSplash.updatePhase("wasm-instantiate", 1, { wasmUrl: wasmUrl });
            }
            return finishInstantiate(res, wasmUrl, onSuccess, false);
          });
        })
        .catch(function (bufferErr) {
          if (customWasm) {
            return instantiateByPathCandidates(customWasm, wasmUrl, imports, onSuccess);
          }
          throw bufferErr;
        });
    };

    safeSetProp(root, "__godottsxInstantiateWasm", instantiateFn);
    if (gameGlobal && typeof gameGlobal === "object") {
      safeSetProp(gameGlobal, "__godottsxInstantiateWasm", instantiateFn);
    }
    if (root.window && root.window !== root) {
      safeSetProp(root.window, "__godottsxInstantiateWasm", instantiateFn);
    }
  }

  function createMiniAudioParam(initVal) {
    return {
      value: initVal,
      defaultValue: initVal,
      setValueAtTime: function (v) { this.value = v; return this; },
      linearRampToValueAtTime: function (v) { this.value = v; return this; },
      exponentialRampToValueAtTime: function (v) { this.value = v; return this; },
      setTargetAtTime: function (v) { this.value = v; return this; },
      cancelScheduledValues: function () { return this; },
    };
  }

  function createMiniAudioNode(extra) {
    return Object.assign(
      {
        connect: function (dest) { return dest; },
        disconnect: function () {},
        addEventListener: function () {},
        removeEventListener: function () {},
      },
      extra || {},
    );
  }

  function createMiniAudioBuffer(channels, length, sampleRate) {
    var ch = Math.max(1, Number(channels) || 2);
    var len = Math.max(0, Number(length) || 0);
    var rate = Number(sampleRate) > 0 ? Number(sampleRate) : 44100;
    var data = [];
    for (var i = 0; i < ch; i += 1) {
      data.push(new Float32Array(len));
    }
    return {
      numberOfChannels: ch,
      length: len,
      sampleRate: rate,
      duration: len / rate,
      getChannelData: function (idx) { return data[idx] || new Float32Array(len); },
      copyToChannel: function () {},
      copyFromChannel: function () {},
    };
  }

  function installAudioContextCompat() {
    if (root.AudioContext || root.webkitAudioContext) return;
    function MiniAudioContext(options) {
      var rate = options && Number(options.sampleRate);
      this.sampleRate = rate > 0 ? rate : 44100;
      this.state = "running";
      this.currentTime = 0;
      this.destination = createMiniAudioNode({
        channelCount: 2,
        maxChannelCount: 2,
        numberOfInputs: 1,
        numberOfOutputs: 0,
      });
      this.listener = {};
    }
    MiniAudioContext.prototype.resume = function () { this.state = "running"; return Promise.resolve(); };
    MiniAudioContext.prototype.suspend = function () { this.state = "suspended"; return Promise.resolve(); };
    MiniAudioContext.prototype.close = function () { this.state = "closed"; return Promise.resolve(); };
    MiniAudioContext.prototype.createGain = function () { return createMiniAudioNode({ gain: createMiniAudioParam(1) }); };
    MiniAudioContext.prototype.createBuffer = function (c, l, r) { return createMiniAudioBuffer(c, l, r || this.sampleRate); };
    MiniAudioContext.prototype.createBufferSource = function () {
      return createMiniAudioNode({
        buffer: null,
        loop: false,
        playbackRate: createMiniAudioParam(1),
        start: function () {},
        stop: function () {},
      });
    };
    MiniAudioContext.prototype.createScriptProcessor = function (size) {
      return createMiniAudioNode({ bufferSize: size || 1024, onaudioprocess: null });
    };
    MiniAudioContext.prototype.decodeAudioData = function (_b, ok) {
      var buf = createMiniAudioBuffer(2, 0, this.sampleRate);
      if (typeof ok === "function") ok(buf);
      return Promise.resolve(buf);
    };

    function UniversalMiniGameAudioContext(options) {
      if (hostApi && typeof hostApi.createWebAudioContext === "function") {
        try {
          var ctx = hostApi.createWebAudioContext();
          if (ctx && ctx.destination) return ctx;
        } catch (_err) {
          // 回退到 MiniAudioContext
        }
      }
      return new MiniAudioContext(options);
    }
    safeSetProp(root, "AudioContext", UniversalMiniGameAudioContext);
    safeSetProp(root, "webkitAudioContext", UniversalMiniGameAudioContext);
  }

  function emitRuntimeLog(level, source, detail) {
    try {
      if (typeof root.__godottsxEmitRuntimeLog === "function") {
        root.__godottsxEmitRuntimeLog(level, source, detail || {});
      }
    } catch (_err) {
      // 日志回调异常不得阻塞引擎启动
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = snapshot;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
