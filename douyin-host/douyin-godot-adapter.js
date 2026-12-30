(function (root) {
  'use strict';

  var platformGlobal = typeof GameGlobal !== 'undefined' && GameGlobal && typeof GameGlobal === 'object' ? GameGlobal : null;
  var gameGlobal = platformGlobal || root.GameGlobal || {};
  var tt = root.tt || gameGlobal.tt || null;
  var listeners = Object.create(null);
  var canvases = [];
  var isPathBasedWasmInstantiate = false;
  var hasNativeWebAssemblyGlobal = false;
  var hasTtWebAssemblyGlobal = false;
  var targetListenerMap = typeof WeakMap === 'function' ? new WeakMap() : null;
  var nativeEventTargetAdders = typeof WeakMap === 'function' ? new WeakMap() : null;
  var activeTouchDispatchDepth = 0;
  var activeDouyinKeys = Object.create(null);
  var lastDouyinKeyUpByToken = Object.create(null);
  var handledNativeDomKeyEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
  var attachedNativeDomKeyboardTargets = typeof WeakSet === 'function' ? new WeakSet() : null;
  var attachedNativeDomKeyboardTargetList = [];
  var keyboardBridgeTargetCount = 0;
  var sharedOnNativeDomKey = null;
  var touchEventLogCounts = Object.create(null);
  var TOUCH_EVENT_TYPES = {
    touchstart: true,
    touchmove: true,
    touchend: true,
    touchcancel: true,
  };

  function loadSharedBinaryIo() {
    if (typeof require === 'function') {
      return require('../mini-game-host/shared-sdk/minigame-binary-io.js');
    }
    var fallback = root.__godottsxSharedBinaryIo || (gameGlobal && gameGlobal.__godottsxSharedBinaryIo) || null;
    if (fallback && typeof fallback.createMiniGameBinaryIo === 'function') {
      return fallback;
    }
    throw new Error('GodotTSX shared minigame-binary-io module is unavailable.');
  }

  var binaryIo = loadSharedBinaryIo().createMiniGameBinaryIo({ root: root });
  var MiniHeaders = binaryIo.MiniHeaders;
  var MiniReadableStream = binaryIo.MiniReadableStream;
  var MiniResponse = binaryIo.MiniResponse;
  var toUint8Array = binaryIo.toUint8Array;
  var toArrayBuffer = binaryIo.toArrayBuffer;
  var inflateRawBytes = binaryIo.inflateRawBytes;
  var inflateRawBytesAsync = binaryIo.inflateRawBytesAsync;

  var systemInfo = resolveSystemInfo();
  root.GameGlobal = gameGlobal;
  gameGlobal.tt = gameGlobal.tt || tt;
  gameGlobal.GameGlobal = gameGlobal;
  root.window = root.window || root;
  root.self = root.self || root.window;
  root.navigator = root.navigator || { userAgent: 'GodotTSX Douyin MiniGame' };
  root.devicePixelRatio = root.devicePixelRatio || (systemInfo.pixelRatio || 1);
  var defaultWidth = Number(systemInfo.windowWidth || systemInfo.screenWidth) || 960;
  var defaultHeight = Number(systemInfo.windowHeight || systemInfo.screenHeight) || 600;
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
  root.requestAnimationFrame = root.requestAnimationFrame || function (callback) {
    return setTimeout(function () {
      callback(Date.now());
    }, 16);
  };
  root.cancelAnimationFrame = root.cancelAnimationFrame || clearTimeout;

  if (!root.document) {
    safeSetProp(root, 'document', createDocument());
  }
  installDocumentCompat(root.document);
  installTouchEnvironment();
  root.__godottsxCreateCanvas = root.__godottsxCreateCanvas || createCanvas;
  gameGlobal.__godottsxCreateCanvas = root.__godottsxCreateCanvas;
  installFetch();
  installWebAssemblyCompat();
  installAudioContextCompat();
  installTouchLifecycle();
  installKeyboardLifecycle();
  installDouyinAssetBundleDiskBridge();

  function installDouyinAssetBundleDiskBridge() {
    if (typeof require !== "function") return;
    function tryReq(list) {
      for (var i = 0; i < list.length; i += 1) {
        try {
          return require(list[i]);
        } catch (_e) {}
      }
      return null;
    }
    try {
      var cacheMod =
        root.__godottsxMiniGamePckDiskCache ||
        tryReq(["./minigame-pck-disk-cache.js", "../mini-game-host/platforms/minigame-pck-disk-cache.js"]);
      var bridgeMod =
        root.__godottsxMiniGameBundleDiskBridge ||
        tryReq(["./minigame-bundle-disk-bridge.js", "../mini-game-host/platforms/minigame-bundle-disk-bridge.js"]);
      if (!bridgeMod || typeof bridgeMod.createMiniGameBundleDiskBridge !== "function") return;
      var diskCache =
        root.__godottsxPckDiskCache ||
        (cacheMod && typeof cacheMod.createMiniGamePckDiskCache === "function"
          ? cacheMod.createMiniGamePckDiskCache({
              hostApi: tt,
              inflateRawBytesAsync: inflateRawBytesAsync,
              maxCacheBytes: Number(root.__godottsxMaxPckCacheBytes || 0),
            })
          : null);
      if (diskCache && !root.__godottsxPckDiskCache) {
        root.__godottsxPckDiskCache = diskCache;
        gameGlobal.__godottsxPckDiskCache = diskCache;
      }
      var bridge = bridgeMod.createMiniGameBundleDiskBridge({
        root: root,
        hostApi: tt,
        pckDiskCache: diskCache,
        maxOpenFds: Number(root.__godottsxMaxOpenBundleFds || 0),
      });
      bridge.installOnGlobal(root);
    } catch (_err) {
      // 可选分包磁盘直读桥加载失败不影响单 PCK 启动
    }
  }
  root.__godottsxDouyinAdapterSnapshot = {
    platform: 'douyin',
    apiNamespace: 'tt',
    hasTt: !!tt,
    hasCanvas: !!(tt && tt.createCanvas),
    hasDocument: !!root.document,
    hasAnimationFrame: typeof root.requestAnimationFrame === 'function',
    hasFetch: typeof root.fetch === 'function',
    hasAudioContext: typeof root.AudioContext === 'function',
    hasWebAssembly: hasNativeWebAssemblyGlobal,
    hasTTWebAssembly: hasTtWebAssemblyGlobal,
    wasmInstantiateMode: isPathBasedWasmInstantiate ? 'path' : 'arraybuffer',
    hasInstantiateWasm: typeof root.__godottsxInstantiateWasm === 'function',
    hasTouchLifecycle: !!(tt && tt.onTouchStart && tt.onTouchEnd),
    hasKeyboardLifecycle: !!(tt && typeof tt.onKeyDown === 'function' && typeof tt.onKeyUp === 'function'),
    keyboardBridgeTargetCount: keyboardBridgeTargetCount,
  };
  gameGlobal.__godottsxDouyinAdapterSnapshot = root.__godottsxDouyinAdapterSnapshot;

  function resolveSystemInfo() {
    if (tt && typeof tt.getSystemInfoSync === 'function') {
      try {
        var info = tt.getSystemInfoSync();
        if (info && typeof info === 'object') {
          return info;
        }
      } catch (error) {
        return {};
      }
    }
    return {};
  }

  function safeSetProp(target, key, value) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
      return false;
    }
    try {
      target[key] = value;
      if (target[key] === value) {
        return true;
      }
    } catch (_err) {
      // Fallback to Object.defineProperty when host getter/setter rejects plain assignment.
    }
    try {
      Object.defineProperty(target, key, {
        value: value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return true;
    } catch (_defineErr) {
      return false;
    }
  }

  function safeSetDefaultProp(target, key, value) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
      return false;
    }
    if (key in target) {
      return true;
    }
    return safeSetProp(target, key, value);
  }

  function getTargetListeners(target) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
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
    if (!target.__godottsxEventListeners) {
      safeSetProp(target, '__godottsxEventListeners', Object.create(null));
    }
    return target.__godottsxEventListeners || listeners;
  }

  function addTargetListener(target, type, listener) {
    if (!type || typeof listener !== 'function') {
      return;
    }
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
      ? list.filter(function (entry) { return entry !== listener; })
      : [];
  }

  function dispatchTargetListeners(target, event) {
    var type = event && event.type;
    if (!type) {
      return true;
    }
    var map = getTargetListeners(target);
    var list = map[type] || [];
    if (list.length === 0) {
      return true;
    }
    var snapshot = list.slice();
    for (var i = 0; i < snapshot.length; i += 1) {
      snapshot[i].call(target, event);
    }
    return true;
  }

  function addEventListener(type, listener) {
    addTargetListener(root, type, listener);
  }

  function removeEventListener(type, listener) {
    removeTargetListener(root, type, listener);
  }

  function dispatchEvent(event) {
    return dispatchTargetListeners(root, event);
  }

  function installCanvasDomCompat(canvas, fallbackId) {
    if (!canvas || typeof canvas !== 'object') {
      return canvas;
    }
    var dpr = Number(root.devicePixelRatio) || 1;
    var winW = Number(root.innerWidth) || defaultWidth;
    var winH = Number(root.innerHeight) || defaultHeight;
    safeSetDefaultProp(canvas, 'id', fallbackId || 'godot-canvas');
    if (!canvas.style || typeof canvas.style !== 'object') {
      safeSetProp(canvas, 'style', {});
    }
    if (!Number(canvas.width)) {
      safeSetProp(canvas, 'width', Math.round(winW * dpr));
    }
    if (!Number(canvas.height)) {
      safeSetProp(canvas, 'height', Math.round(winH * dpr));
    }
    if (!Number(canvas.clientWidth)) {
      safeSetProp(canvas, 'clientWidth', winW);
    }
    if (!Number(canvas.clientHeight)) {
      safeSetProp(canvas, 'clientHeight', winH);
    }
    if (typeof canvas.getBoundingClientRect !== 'function') {
      safeSetProp(canvas, 'getBoundingClientRect', function getBoundingClientRect() {
        var ratio = Number(root.devicePixelRatio) || 1;
        var rectWidth = Number(canvas.clientWidth) || Number(root.innerWidth) || (Number(canvas.width) > 0 ? Number(canvas.width) / ratio : winW);
        var rectHeight = Number(canvas.clientHeight) || Number(root.innerHeight) || (Number(canvas.height) > 0 ? Number(canvas.height) / ratio : winH);
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: rectWidth,
          bottom: rectHeight,
          width: rectWidth,
          height: rectHeight,
        };
      });
    }
    safeSetDefaultProp(canvas, 'focus', function focus() {});
    safeSetDefaultProp(canvas, 'blur', function blur() {});
    if (!(Number(canvas.tabIndex) >= 0)) {
      safeSetProp(canvas, 'tabIndex', 0);
    }
    safeSetDefaultProp(canvas, 'setPointerCapture', function setPointerCapture() {});
    safeSetDefaultProp(canvas, 'releasePointerCapture', function releasePointerCapture() {});
    installTouchTargetProperties(canvas);
    installEventTarget(canvas);
    attachCanvasOwnerKeyboardTargets(canvas);
    return canvas;
  }

  function createCanvas(id) {
    if ((id === 'godot-canvas' || id === 'canvas') && canvases.length > 0) {
      return installCanvasDomCompat(canvases[0], id);
    }
    var canvas = tt && typeof tt.createCanvas === 'function'
      ? tt.createCanvas()
      : createFallbackCanvas();
    installCanvasDomCompat(canvas, id || (canvases.length === 0 ? 'godot-canvas' : 'offscreen-canvas-' + canvases.length));
    if (canvases.indexOf(canvas) < 0) {
      canvases.push(canvas);
    }
    if (canvases.length === 1) {
      if (!root.canvas) safeSetProp(root, 'canvas', canvas);
      if (!gameGlobal.canvas) safeSetProp(gameGlobal, 'canvas', canvas);
    }
    return canvas;
  }

  function installEventTarget(target) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
      return;
    }
    if (target.__godottsxEventTargetWrapped) {
      return;
    }
    var nativeAddEventListener = typeof target.addEventListener === 'function' ? target.addEventListener : null;
    var nativeRemoveEventListener = typeof target.removeEventListener === 'function' ? target.removeEventListener : null;
    if (nativeEventTargetAdders && nativeAddEventListener) {
      nativeEventTargetAdders.set(target, nativeAddEventListener);
    }
    var targetListeners = getTargetListeners(target);
    safeSetProp(target, 'addEventListener', function addTargetEventListener(type, listener, options) {
      addTargetListener(target, type, listener);
      if (nativeAddEventListener && !TOUCH_EVENT_TYPES[type]) {
        try {
          nativeAddEventListener.call(target, type, listener, options);
        } catch (_err) {
          // Ignore native addEventListener errors on restricted host objects.
        }
      }
    });
    safeSetProp(target, 'removeEventListener', function removeTargetEventListener(type, listener, options) {
      removeTargetListener(target, type, listener);
      if (nativeRemoveEventListener && !TOUCH_EVENT_TYPES[type]) {
        try {
          nativeRemoveEventListener.call(target, type, listener, options);
        } catch (_err) {
          // Ignore native removeEventListener errors on restricted host objects.
        }
      }
    });
    // Never delegate dispatchEvent back into Krypton's native canvas.dispatchEvent (which re-enters tt.onTouch*).
    safeSetProp(target, 'dispatchEvent', function dispatchTargetEvent(event) {
      return dispatchTargetListeners(target, event);
    });
    safeSetProp(target, '__godottsxEventListeners', targetListeners);
    safeSetProp(target, '__godottsxEventTargetWrapped', true);
  }

  function installTouchTargetProperties(target) {
    if (!target || (typeof target !== 'object' && typeof target !== 'function')) {
      return;
    }
    safeSetDefaultProp(target, 'ontouchstart', null);
    safeSetDefaultProp(target, 'ontouchmove', null);
    safeSetDefaultProp(target, 'ontouchend', null);
    safeSetDefaultProp(target, 'ontouchcancel', null);
  }

  function installTouchEnvironment() {
    installTouchTargetProperties(root);
    if (root.navigator && typeof root.navigator === 'object' && !(Number(root.navigator.maxTouchPoints) >= 1)) {
      safeSetProp(root.navigator, 'maxTouchPoints', 1);
    }
    if (typeof root.TouchEvent !== 'function') {
      safeSetProp(root, 'TouchEvent', function DouyinMiniGameTouchEvent(type, init) {
        var opts = init && typeof init === 'object' ? init : {};
        return Object.assign({
          type: String(type || ''),
          touches: [],
          targetTouches: [],
          changedTouches: [],
          cancelable: true,
          defaultPrevented: false,
          preventDefault: function () { this.defaultPrevented = true; },
          stopPropagation: function () {},
        }, opts);
      });
    }
    if (root.document && typeof root.document === 'object') {
      installTouchTargetProperties(root.document);
      installTouchTargetProperties(root.document.documentElement);
      installTouchTargetProperties(root.document.body);
    }
  }

  function createFallbackCanvas() {
    return installCanvasDomCompat({
      width: Math.round(defaultWidth * (Number(root.devicePixelRatio) || 1)),
      height: Math.round(defaultHeight * (Number(root.devicePixelRatio) || 1)),
      clientWidth: defaultWidth,
      clientHeight: defaultHeight,
      style: {},
      getContext: function () {
        return null;
      },
    }, 'fallback-canvas');
  }

  function createElement(name) {
    if (name === 'canvas') {
      return createCanvas();
    }
    return {
      nodeName: String(name || '').toUpperCase(),
      style: {},
      children: [],
      setAttribute: function (key, value) { this[key] = value; },
      getAttribute: function (key) { return this[key] || null; },
      appendChild: function (child) {
        this.children.push(child);
        return child;
      },
    };
  }

  function createDocument() {
    var body = {
      children: [],
      appendChild: function (child) {
        this.children.push(child);
        return child;
      },
    };
    return {
      body: body,
      head: { appendChild: function (child) { return child; } },
      hidden: false,
      visibilityState: 'visible',
      createElement: createElement,
      querySelector: queryCanvasElement,
      querySelectorAll: queryCanvasElements,
      getElementById: getCanvasElementById,
    };
  }

  function installDocumentCompat(document) {
    if (!document || document.__godottsxDocumentCompatWrapped) {
      return;
    }
    var nativeQuerySelector = document.querySelector;
    var nativeQuerySelectorAll = document.querySelectorAll;
    var nativeGetElementById = document.getElementById;
    safeSetDefaultProp(document, 'createElement', createElement);
    safeSetProp(document, 'querySelector', function querySelector(selector) {
      var local = queryCanvasElement(selector);
      if (local) {
        return local;
      }
      if (isInvalidIdSelector(selector) || typeof nativeQuerySelector !== 'function') {
        return null;
      }
      try {
        return nativeQuerySelector.call(document, selector);
      } catch (error) {
        return null;
      }
    });
    safeSetProp(document, 'querySelectorAll', function querySelectorAll(selector) {
      var local = queryCanvasElements(selector);
      if (local.length > 0 || isInvalidIdSelector(selector) || typeof nativeQuerySelectorAll !== 'function') {
        return local;
      }
      try {
        return nativeQuerySelectorAll.call(document, selector);
      } catch (error) {
        return [];
      }
    });
    safeSetProp(document, 'getElementById', function getElementById(id) {
      var local = getCanvasElementById(id);
      if (local || !id || typeof nativeGetElementById !== 'function') {
        return local;
      }
      try {
        return nativeGetElementById.call(document, id);
      } catch (error) {
        return null;
      }
    });
    installEventTarget(document);
    safeSetProp(document, '__godottsxDocumentCompatWrapped', true);
  }

  function queryCanvasElement(selector) {
    if (selector === 'canvas') {
      return canvases[0] || null;
    }
    if (typeof selector === 'string' && selector.charAt(0) === '#') {
      return getCanvasElementById(selector.slice(1));
    }
    return null;
  }

  function queryCanvasElements(selector) {
    if (selector === 'canvas') {
      return canvases.slice();
    }
    if (typeof selector === 'string' && selector.charAt(0) === '#') {
      var element = getCanvasElementById(selector.slice(1));
      return element ? [element] : [];
    }
    return [];
  }

  var activeDouyinTouches = Object.create(null);

  function getCanvasElementById(id) {
    if (!id) {
      return null;
    }
    if (id === 'canvas' || id === 'godot-canvas') {
      return canvases[0] || null;
    }
    return canvases.filter(function (canvas) { return canvas.id === id; })[0] || null;
  }

  function isInvalidIdSelector(selector) {
    return typeof selector === 'string' && selector.charAt(0) === '#' && selector.length === 1;
  }

  function installFetch() {
    root.Headers = root.Headers || MiniHeaders;
    root.ReadableStream = root.ReadableStream || MiniReadableStream;
    root.Response = root.Response || MiniResponse;
    if (!root.__godottsxNativeFetch && typeof root.fetch === 'function') {
      root.__godottsxNativeFetch = root.fetch;
    }
    root.fetch = fetchMiniGameFile;
  }

  function installTouchLifecycle() {
    if (!tt) {
      return;
    }
    bindTouchLifecycle('onTouchStart', 'touchstart');
    bindTouchLifecycle('onTouchMove', 'touchmove');
    bindTouchLifecycle('onTouchEnd', 'touchend');
    bindTouchLifecycle('onTouchCancel', 'touchcancel');
    if (typeof tt.onHide === 'function') {
      try {
        tt.onHide(function onDouyinHideReleaseKeys() {
          releaseAllActiveDouyinKeys();
        });
      } catch (_err) {}
    }
  }

  function inferDouyinKeyCode(rawKey, keyCodeNum) {
    if (rawKey === ' ' || rawKey === 'Space' || rawKey === 'Spacebar') return 'Space';
    if (rawKey === 'Esc') return 'Escape';
    if (rawKey === 'Up') return 'ArrowUp';
    if (rawKey === 'Down') return 'ArrowDown';
    if (rawKey === 'Left') return 'ArrowLeft';
    if (rawKey === 'Right') return 'ArrowRight';
    if (rawKey === 'Shift') return 'ShiftLeft';
    if (rawKey === 'Control' || rawKey === 'Ctrl') return 'ControlLeft';
    if (rawKey === 'Alt') return 'AltLeft';
    if (rawKey === 'Meta') return 'MetaLeft';
    if (/^[a-zA-Z]$/.test(rawKey)) return 'Key' + rawKey.toUpperCase();
    if (/^[0-9]$/.test(rawKey)) return 'Digit' + rawKey;
    if (/^(?:Enter|Escape|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|F[1-9]|F1[0-2])$/.test(rawKey)) {
      return rawKey;
    }
    if (keyCodeNum >= 65 && keyCodeNum <= 90) return 'Key' + String.fromCharCode(keyCodeNum);
    if (keyCodeNum >= 48 && keyCodeNum <= 57) return 'Digit' + String.fromCharCode(keyCodeNum);
    if (keyCodeNum >= 112 && keyCodeNum <= 123) return 'F' + String(keyCodeNum - 111);
    var map = {
      8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'ShiftLeft', 17: 'ControlLeft', 18: 'AltLeft',
      27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
      37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 45: 'Insert', 46: 'Delete',
      91: 'MetaLeft', 93: 'MetaRight',
    };
    return map[keyCodeNum] || rawKey || '';
  }

  function inferDouyinKeyFromCode(code, shiftActive) {
    if (code === 'Space') return ' ';
    if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
    if (code === 'ControlLeft' || code === 'ControlRight') return 'Control';
    if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
    if (code === 'MetaLeft' || code === 'MetaRight') return 'Meta';
    var lm = /^Key([A-Z])$/.exec(code);
    if (lm) return shiftActive ? lm[1] : lm[1].toLowerCase();
    var dm = /^Digit([0-9])$/.exec(code);
    if (dm) return dm[1];
    return code || '';
  }

  function normalizeDouyinKeyIdentity(source) {
    var payload = source && typeof source === 'object' ? source : {};
    var rawCode = typeof payload.code === 'string' ? payload.code.trim() : '';
    var rawKey = typeof payload.key === 'string' ? payload.key : '';
    var keyCodeNum = Number(payload.keyCode != null ? payload.keyCode : payload.which || 0) || 0;
    var code = rawCode || inferDouyinKeyCode(rawKey, keyCodeNum);
    var shiftActive = typeof payload.shiftKey === 'boolean'
      ? payload.shiftKey
      : Boolean(activeDouyinKeys.ShiftLeft || activeDouyinKeys.ShiftRight);
    var key = rawKey;
    if (!key || key === 'Space' || key === 'Spacebar') {
      key = inferDouyinKeyFromCode(code, shiftActive);
    }
    return { code: code, key: key, keyCode: keyCodeNum, token: code || key };
  }

  function dispatchDouyinKeyboardEvent(eventType, source, channel) {
    var payload = source && typeof source === 'object' ? source : {};
    var identity = normalizeDouyinKeyIdentity(payload);
    if (!identity.token) return null;
    var now = Date.now();
    var repeat = false;
    if (eventType === 'keydown') {
      var existing = activeDouyinKeys[identity.token];
      if (existing) {
        if (existing.source !== channel) return null;
        repeat = typeof payload.repeat === 'boolean' ? payload.repeat : true;
      } else {
        activeDouyinKeys[identity.token] = { source: channel, downAt: now, code: identity.code, key: identity.key };
      }
    } else if (eventType === 'keyup') {
      var active = activeDouyinKeys[identity.token];
      if (active) {
        if (active.source !== channel && now - active.downAt < 50) return null;
        delete activeDouyinKeys[identity.token];
        lastDouyinKeyUpByToken[identity.token] = { source: channel, upAt: now };
      } else {
        var lastUp = lastDouyinKeyUpByToken[identity.token];
        if (lastUp && lastUp.source !== channel && now - lastUp.upAt < 50) return null;
        lastDouyinKeyUpByToken[identity.token] = { source: channel, upAt: now };
      }
    }
    var canvas = canvases[0] || null;
    var normalized = {
      type: eventType,
      code: identity.code,
      key: identity.key,
      keyCode: identity.keyCode,
      which: identity.keyCode,
      repeat: Boolean(repeat),
      shiftKey: typeof payload.shiftKey === 'boolean' ? payload.shiftKey : Boolean(activeDouyinKeys.ShiftLeft || activeDouyinKeys.ShiftRight),
      altKey: typeof payload.altKey === 'boolean' ? payload.altKey : Boolean(activeDouyinKeys.AltLeft || activeDouyinKeys.AltRight),
      ctrlKey: typeof payload.ctrlKey === 'boolean' ? payload.ctrlKey : Boolean(activeDouyinKeys.ControlLeft || activeDouyinKeys.ControlRight),
      metaKey: typeof payload.metaKey === 'boolean' ? payload.metaKey : Boolean(activeDouyinKeys.MetaLeft || activeDouyinKeys.MetaRight),
      location: Number(payload.location || 0) || 0,
      target: canvas || root,
      currentTarget: canvas || root,
      cancelable: true,
      defaultPrevented: false,
      timeStamp: Number(payload.timeStamp || now) || now,
      __godottsxSyntheticKeyboardEvent: true,
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () {},
    };
    if (canvas) {
      normalized.currentTarget = canvas;
      dispatchTargetListeners(canvas, normalized);
    }
    if (root.document && typeof root.document === 'object') {
      normalized.currentTarget = root.document;
      dispatchTargetListeners(root.document, normalized);
    }
    normalized.currentTarget = root;
    dispatchTargetListeners(root, normalized);
    var logCount = (touchEventLogCounts[eventType] || 0) + 1;
    touchEventLogCounts[eventType] = logCount;
    if (logCount === 1 || logCount % 30 === 0) {
      emitRuntimeLog('info', 'douyin-input-lifecycle-event', {
        type: eventType,
        count: logCount,
        code: identity.code,
        key: identity.key,
      });
    }
    return normalized;
  }

  function releaseAllActiveDouyinKeys() {
    var tokens = Object.keys(activeDouyinKeys);
    if (tokens.length === 0) return;
    var snapshot = tokens.map(function (t) { return activeDouyinKeys[t]; });
    activeDouyinKeys = Object.create(null);
    for (var i = 0; i < snapshot.length; i += 1) {
      var item = snapshot[i];
      if (!item) continue;
      dispatchDouyinKeyboardEvent('keyup', { code: item.code, key: item.key }, 'release');
    }
  }

  function attachNativeDomKeyboardTarget(bridgeTarget) {
    if (!sharedOnNativeDomKey || !bridgeTarget || (typeof bridgeTarget !== 'object' && typeof bridgeTarget !== 'function')) {
      return false;
    }
    if (attachedNativeDomKeyboardTargets) {
      if (attachedNativeDomKeyboardTargets.has(bridgeTarget)) return false;
    } else if (attachedNativeDomKeyboardTargetList.indexOf(bridgeTarget) >= 0) {
      return false;
    }
    var nativeAdd = null;
    try {
      nativeAdd = nativeEventTargetAdders && nativeEventTargetAdders.has(bridgeTarget)
        ? nativeEventTargetAdders.get(bridgeTarget)
        : (typeof bridgeTarget.addEventListener === 'function' ? bridgeTarget.addEventListener : null);
    } catch (_accessErr) {
      return false;
    }
    if (typeof nativeAdd !== 'function') {
      return false;
    }
    try {
      nativeAdd.call(bridgeTarget, 'keydown', function (ev) { sharedOnNativeDomKey('keydown', ev); }, true);
      nativeAdd.call(bridgeTarget, 'keyup', function (ev) { sharedOnNativeDomKey('keyup', ev); }, true);
      nativeAdd.call(bridgeTarget, 'blur', function () { releaseAllActiveDouyinKeys(); }, false);
      if (attachedNativeDomKeyboardTargets) {
        attachedNativeDomKeyboardTargets.add(bridgeTarget);
      } else {
        attachedNativeDomKeyboardTargetList.push(bridgeTarget);
      }
      keyboardBridgeTargetCount += 1;
      if (root.__godottsxDouyinAdapterSnapshot && typeof root.__godottsxDouyinAdapterSnapshot === 'object') {
        root.__godottsxDouyinAdapterSnapshot.keyboardBridgeTargetCount = keyboardBridgeTargetCount;
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function attachFrameAndAncestorsKeyboardTargets(win) {
    if (!win || (typeof win !== 'object' && typeof win !== 'function')) return;
    attachNativeDomKeyboardTarget(win);
    try {
      if (win.document) attachNativeDomKeyboardTarget(win.document);
    } catch (_docErr) {}
    try {
      var parentWin = win.parent;
      if (parentWin && parentWin !== win) {
        attachNativeDomKeyboardTarget(parentWin);
        try {
          if (parentWin.document) attachNativeDomKeyboardTarget(parentWin.document);
        } catch (_pDocErr) {}
      }
    } catch (_pErr) {}
    try {
      var topWin = win.top;
      if (topWin && topWin !== win) {
        attachNativeDomKeyboardTarget(topWin);
        try {
          if (topWin.document) attachNativeDomKeyboardTarget(topWin.document);
        } catch (_tDocErr) {}
      }
    } catch (_tErr) {}
  }

  function attachCanvasOwnerKeyboardTargets(canvas) {
    if (!canvas || typeof canvas !== 'object') return;
    try {
      var ownerDoc = canvas.ownerDocument;
      if (ownerDoc && typeof ownerDoc === 'object') {
        attachNativeDomKeyboardTarget(ownerDoc);
        var ownerWin = ownerDoc.defaultView;
        if (ownerWin) {
          attachFrameAndAncestorsKeyboardTargets(ownerWin);
        }
      }
    } catch (_ownerErr) {}
  }

  function installKeyboardLifecycle() {
    if (typeof root.KeyboardEvent !== 'function') {
      safeSetProp(root, 'KeyboardEvent', function DouyinMiniGameKeyboardEvent(type, init) {
        return Object.assign({
          type: String(type || ''),
          code: '',
          key: '',
          repeat: false,
          shiftKey: false,
          altKey: false,
          ctrlKey: false,
          metaKey: false,
          defaultPrevented: false,
          preventDefault: function () { this.defaultPrevented = true; },
          stopPropagation: function () {},
        }, init || {});
      });
    }
    if (tt && typeof tt.onKeyDown === 'function') {
      try {
        tt.onKeyDown(function onDouyinKeyDown(ev) {
          dispatchDouyinKeyboardEvent('keydown', ev, 'tt');
        });
      } catch (_err) {}
    }
    if (tt && typeof tt.onKeyUp === 'function') {
      try {
        tt.onKeyUp(function onDouyinKeyUp(ev) {
          dispatchDouyinKeyboardEvent('keyup', ev, 'tt');
        });
      } catch (_err) {}
    }
    sharedOnNativeDomKey = function onNativeDomKey(eventType, domEvent) {
      if (!domEvent || domEvent.__godottsxSyntheticKeyboardEvent === true) return;
      if (handledNativeDomKeyEvents) {
        if (handledNativeDomKeyEvents.has(domEvent)) return;
        handledNativeDomKeyEvents.add(domEvent);
      } else if (domEvent.__godottsxDomKeyHandled === true) {
        return;
      } else {
        try { domEvent.__godottsxDomKeyHandled = true; } catch (_e) {}
      }
      var tag = domEvent.target && typeof domEvent.target.tagName === 'string' ? domEvent.target.tagName.toUpperCase() : '';
      if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && !domEvent.target.readOnly) return;
      if (domEvent.target && domEvent.target.isContentEditable) return;
      var canvas = canvases[0] || null;
      var identity = normalizeDouyinKeyIdentity(domEvent);
      if (!identity.token) return;
      var now = Date.now();
      var canvasHasNativeDomListeners = Boolean(
        canvas &&
        domEvent.target === canvas &&
        nativeEventTargetAdders &&
        nativeEventTargetAdders.has(canvas) &&
        typeof canvas.nodeType === 'number'
      );
      if (canvasHasNativeDomListeners) {
        if (eventType === 'keydown') {
          var existing = activeDouyinKeys[identity.token];
          if (existing && existing.source === 'tt' && now - existing.downAt < 50) {
            if (typeof domEvent.stopImmediatePropagation === 'function') domEvent.stopImmediatePropagation();
            return;
          }
          if (!existing) {
            activeDouyinKeys[identity.token] = { source: 'dom-canvas', downAt: now, code: identity.code, key: identity.key };
          }
        } else if (eventType === 'keyup') {
          var lastUp = lastDouyinKeyUpByToken[identity.token];
          if (lastUp && lastUp.source === 'tt' && now - lastUp.upAt < 50) {
            if (typeof domEvent.stopImmediatePropagation === 'function') domEvent.stopImmediatePropagation();
            return;
          }
          delete activeDouyinKeys[identity.token];
          lastDouyinKeyUpByToken[identity.token] = { source: 'dom-canvas', upAt: now };
        }
        return;
      }
      var dispatched = dispatchDouyinKeyboardEvent(eventType, domEvent, 'dom');
      if (dispatched && dispatched.defaultPrevented && typeof domEvent.preventDefault === 'function') {
        try { domEvent.preventDefault(); } catch (_e) {}
      }
    };
    attachFrameAndAncestorsKeyboardTargets(root);
    if (root.window && root.window !== root) {
      attachFrameAndAncestorsKeyboardTargets(root.window);
    }
    if (typeof window !== 'undefined' && window && window !== root) {
      attachFrameAndAncestorsKeyboardTargets(window);
    }
    if (root.document) {
      attachNativeDomKeyboardTarget(root.document);
    }
    if (typeof document !== 'undefined' && document && document !== root.document) {
      attachNativeDomKeyboardTarget(document);
    }
    if (canvases.length > 0) {
      attachCanvasOwnerKeyboardTargets(canvases[0]);
    }
  }

  function bindTouchLifecycle(apiName, eventType) {
    if (typeof tt[apiName] !== 'function') {
      return;
    }
    tt[apiName](function onDouyinTouchEvent(event) {
      if (activeTouchDispatchDepth > 0) {
        return;
      }
      activeTouchDispatchDepth += 1;
      try {
        var normalized = createTouchEvent(eventType, event);
        var canvas = canvases[0] || null;
        if (eventType === 'touchstart' && canvas && typeof canvas.focus === 'function') {
          try { canvas.focus(); } catch (_focusErr) {}
        }
        if (canvas) {
          normalized.currentTarget = canvas;
          dispatchTargetListeners(canvas, normalized);
        }
        if (root.document && typeof root.document === 'object') {
          normalized.currentTarget = root.document;
          dispatchTargetListeners(root.document, normalized);
        }
        normalized.currentTarget = root;
        dispatchTargetListeners(root, normalized);
        var logCount = (touchEventLogCounts[eventType] || 0) + 1;
        touchEventLogCounts[eventType] = logCount;
        if (logCount === 1 || logCount % 30 === 0) {
          emitRuntimeLog('info', 'douyin-input-lifecycle-event', {
            type: eventType,
            count: logCount,
            touches: normalized.touches.length,
            changedTouches: normalized.changedTouches.length,
          });
        }
      } finally {
        activeTouchDispatchDepth -= 1;
      }
    });
  }

  function createTouchEvent(type, source) {
    var event = source && typeof source === 'object' ? source : {};
    var touches = normalizeTouches(event.touches);
    var changedTouches = normalizeTouches(event.changedTouches);
    if (changedTouches.length === 0 && Array.isArray(event.touches) && type !== 'touchend' && type !== 'touchcancel') {
      changedTouches = normalizeTouches(event.touches);
    }
    if ((type === 'touchend' || type === 'touchcancel') && changedTouches.length === 0) {
      var currentIds = Object.create(null);
      for (var i = 0; i < touches.length; i += 1) {
        currentIds[String(touches[i].identifier)] = true;
      }
      for (var key in activeDouyinTouches) {
        if (Object.prototype.hasOwnProperty.call(activeDouyinTouches, key) && !currentIds[key]) {
          changedTouches.push(activeDouyinTouches[key]);
        }
      }
    }
    if (type === 'touchend' || type === 'touchcancel') {
      for (var r = 0; r < changedTouches.length; r += 1) {
        delete activeDouyinTouches[String(changedTouches[r].identifier)];
      }
    } else {
      for (var a = 0; a < touches.length; a += 1) {
        activeDouyinTouches[String(touches[a].identifier)] = touches[a];
      }
      for (var c = 0; c < changedTouches.length; c += 1) {
        activeDouyinTouches[String(changedTouches[c].identifier)] = changedTouches[c];
      }
    }
    return {
      type: type,
      target: canvases[0] || root,
      currentTarget: canvases[0] || root,
      touches: touches,
      targetTouches: touches,
      changedTouches: changedTouches,
      cancelable: true,
      defaultPrevented: false,
      timeStamp: Date.now(),
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () {},
    };
  }

  function normalizeTouches(touches) {
    if (!Array.isArray(touches)) {
      return [];
    }
    return touches.map(function normalizeTouch(touch, index) {
      var source = touch && typeof touch === 'object' ? touch : {};
      var x = Number(source.clientX != null ? source.clientX : source.x != null ? source.x : source.pageX != null ? source.pageX : 0);
      var y = Number(source.clientY != null ? source.clientY : source.y != null ? source.y : source.pageY != null ? source.pageY : 0);
      return {
        identifier: source.identifier != null ? source.identifier : index,
        x: x,
        y: y,
        clientX: x,
        clientY: y,
        pageX: Number(source.pageX != null ? source.pageX : x),
        pageY: Number(source.pageY != null ? source.pageY : y),
        screenX: Number(source.screenX != null ? source.screenX : x),
        screenY: Number(source.screenY != null ? source.screenY : y),
      };
    });
  }

  function fetchMiniGameFile(input, init) {
    var url = normalizeFetchUrl(input);
    if (/^https?:\/\//i.test(url)) {
      if (typeof root.__godottsxNativeFetch === 'function') {
        return root.__godottsxNativeFetch.call(root, input, init);
      }
      return requestRemote(url);
    }
    var pathOnlyWasm = createPathOnlyWasmResponse(url);
    if (pathOnlyWasm) {
      return Promise.resolve(pathOnlyWasm);
    }
    return readLocalFile(url);
  }

  function createPathOnlyWasmResponse(filePath) {
    if (!isPathBasedWasmInstantiate) {
      return null;
    }
    var normalizedPath = String(filePath || '');
    if (!/\.wasm(?:\.br)?(?:[?#]|$)/i.test(normalizedPath)) {
      return null;
    }
    var packagePath = resolveCompressedPackageWasmPath(normalizedPath);
    if (!packagePath) {
      return null;
    }
    emitRuntimeLog('info', 'douyin-fetch-wasm-path-only', { url: normalizedPath, packagePath: packagePath });
    return new MiniResponse(new ArrayBuffer(0), {
      status: 200,
      url: normalizedPath,
      headers: { 'content-type': 'application/wasm' },
    });
  }

  function normalizeFetchUrl(input) {
    var raw = typeof input === 'string' ? input : String(input && input.url ? input.url : input);
    return raw.replace(/^ttgame:\/\//, '').replace(/^douyingame:\/\//, '').replace(/^\.\//, '').split('?')[0].split('#')[0];
  }

  function readLocalFile(filePath) {
    var fsManager = tt && typeof tt.getFileSystemManager === 'function' ? tt.getFileSystemManager() : null;
    if (!fsManager) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: filePath }));
    }
    var compressedEntry = resolveCompressedGodotPackAsset(filePath);
    if (compressedEntry) {
      return readCompressedLocalPack(fsManager, compressedEntry, filePath).then(function onCompressedPack(compressedResponse) {
        if (compressedResponse && compressedResponse.status === 200) {
          return compressedResponse;
        }
        return readUncompressedLocalFile(fsManager, filePath);
      });
    }
    return readUncompressedLocalFile(fsManager, filePath);
  }

  function readUncompressedLocalFile(fsManager, filePath) {
    var candidates = createLocalFileCandidates(filePath);
    if (typeof fsManager.readFile === 'function') {
      return readLocalFileCandidatesAsync(fsManager, candidates, filePath);
    }
    return Promise.resolve(readLocalFileCandidatesSync(fsManager, candidates, filePath));
  }

  function resolveCompressedGodotPackAsset(filePath) {
    var map = root.__godottsxCompressedGodotPackAssets || (gameGlobal && gameGlobal.__godottsxCompressedGodotPackAssets);
    if (!map || typeof map !== 'object') {
      return null;
    }
    var normalized = String(filePath || '').replace(/\\/g, '/').replace(/^ttgame:\/\//, '').replace(/^douyingame:\/\//, '').replace(/^\/+/, '').replace(/^\.\//, '');
    return map[normalized] || map['/' + normalized] || map['./' + normalized] || null;
  }

  function readRawLocalFileCandidatesAsync(fsManager, candidates, originalPath) {
    var index = 0;
    var errors = [];
    return new Promise(function resolveRawFile(resolve) {
      tryNext();

      function tryNext() {
        if (index >= candidates.length) {
          resolve({ ok: false, data: null, candidate: '', errors: errors });
          return;
        }
        var candidate = candidates[index];
        index += 1;
        fsManager.readFile({
          filePath: candidate,
          success: function success(result) {
            emitRuntimeLog('info', 'douyin-fetch-local-success', { url: originalPath, filePath: candidate });
            resolve({ ok: true, data: result && result.data ? result.data : new ArrayBuffer(0), candidate: candidate, errors: errors });
          },
          fail: function fail(error) {
            errors.push({ filePath: candidate, message: error && error.errMsg ? String(error.errMsg) : String(error || '') });
            tryNext();
          },
        });
      }
    });
  }

  function readRawLocalFileCandidatesSync(fsManager, candidates, originalPath) {
    var errors = [];
    if (!fsManager || typeof fsManager.readFileSync !== 'function') {
      return { ok: false, data: null, candidate: '', errors: errors };
    }
    for (var i = 0; i < candidates.length; i += 1) {
      var candidate = candidates[i];
      try {
        var data = fsManager.readFileSync(candidate);
        emitRuntimeLog('info', 'douyin-fetch-local-success', { url: originalPath, filePath: candidate });
        return { ok: true, data: data || new ArrayBuffer(0), candidate: candidate, errors: errors };
      } catch (error) {
        errors.push({ filePath: candidate, message: 'readFileSync failed' });
      }
    }
    return { ok: false, data: null, candidate: '', errors: errors };
  }

  function readCompressedLocalPack(fsManager, entry, originalPath) {
    var targetPath = entry && entry.target ? String(entry.target) : '';
    var expectedSize = Number(entry && entry.rawSize ? entry.rawSize : 0);
    if (!targetPath) {
      return Promise.resolve(null);
    }
    function inflateRawPayload(rawData, candidate) {
      var rawBytes = rawData && rawData.byteLength ? rawData.byteLength : 0;
      return inflateRawBytesAsync(rawData, expectedSize).then(
        function onInflated(inflated) {
          var exactBuffer = toArrayBuffer(inflated);
          emitRuntimeLog('info', 'douyin-fetch-local-success', {
            url: originalPath,
            filePath: candidate,
            encoding: 'deflate-raw',
            compressedBytes: rawBytes,
            inflatedBytes: exactBuffer.byteLength,
          });
          return new MiniResponse(exactBuffer, { status: 200, url: originalPath });
        },
        function onInflateError(error) {
          emitRuntimeLog('warn', 'douyin-pack-inflate-failed', {
            url: originalPath,
            filePath: candidate,
            message: error && error.message ? String(error.message) : String(error || ''),
          });
          return null;
        },
      );
    }
    var compressedCandidates = createLocalFileCandidates(targetPath);
    if (typeof fsManager.readFile === 'function') {
      return readRawLocalFileCandidatesAsync(fsManager, compressedCandidates, targetPath).then(function onRead(res) {
        if (!res || !res.ok) {
          emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: targetPath, candidates: res ? res.errors : [] });
          return null;
        }
        return inflateRawPayload(res.data, res.candidate || targetPath);
      });
    }
    var syncRes = readRawLocalFileCandidatesSync(fsManager, compressedCandidates, targetPath);
    if (!syncRes || !syncRes.ok) {
      emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: targetPath, candidates: syncRes ? syncRes.errors : [] });
      return Promise.resolve(null);
    }
    return inflateRawPayload(syncRes.data, syncRes.candidate || targetPath);
  }

  function readLocalFileCandidatesAsync(fsManager, candidates, originalPath) {
    return readRawLocalFileCandidatesAsync(fsManager, candidates, originalPath).then(function onResult(res) {
      if (res && res.ok) {
        return new MiniResponse(res.data || new ArrayBuffer(0), { status: 200, url: originalPath });
      }
      emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: originalPath, candidates: res ? res.errors : [] });
      return new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath });
    });
  }

  function readLocalFileCandidatesSync(fsManager, candidates, originalPath) {
    var res = readRawLocalFileCandidatesSync(fsManager, candidates, originalPath);
    if (res && res.ok) {
      return new MiniResponse(res.data || new ArrayBuffer(0), { status: 200, url: originalPath });
    }
    emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: originalPath, candidates: res ? res.errors : [] });
    return new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath });
  }

  function createLocalFileCandidates(filePath) {
    var normalized = String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
    var bare = normalized.replace(/^\/+/, '');
    var candidates = [normalized];
    appendGodotPackCandidates(candidates, normalized);
    if (bare) {
      candidates.push('./' + bare);
      appendGodotPackCandidates(candidates, './' + bare);
    }
    if (normalized.charAt(0) !== '/') {
      candidates.push('/' + normalized);
      appendGodotPackCandidates(candidates, '/' + normalized);
    }
    return uniqueStrings(candidates);
  }

  function appendGodotPackCandidates(candidates, filePath) {
    if (!/\.pck$/i.test(filePath)) {
      return;
    }
    candidates.push(filePath.replace(/\.pck$/i, '.bin'));
    candidates.push(filePath.replace(/\.pck$/i, '.br'));
  }

  function uniqueStrings(values) {
    var seen = {};
    var result = [];
    for (var i = 0; i < values.length; i += 1) {
      var value = String(values[i] || '');
      if (!value || seen[value]) {
        continue;
      }
      seen[value] = true;
      result.push(value);
    }
    return result;
  }

  function requestRemote(url) {
    if (!tt) {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: url }));
    }
    if (typeof tt.downloadFile === 'function') {
      return downloadRemoteFile(url);
    }
    if (typeof tt.request === 'function') {
      return requestRemoteArrayBuffer(url);
    }
    return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: url }));
  }

  function downloadRemoteFile(url) {
    var fsManager = tt && typeof tt.getFileSystemManager === 'function' ? tt.getFileSystemManager() : null;
    if (!fsManager || typeof fsManager.readFile !== 'function') {
      return requestRemoteArrayBuffer(url);
    }
    return new Promise(function resolveDownload(resolve) {
      tt.downloadFile({
        url: url,
        success: function success(result) {
          var status = result && result.statusCode ? result.statusCode : 200;
          var filePath = result && (result.tempFilePath || result.filePath) ? result.tempFilePath || result.filePath : '';
          if (status < 200 || status >= 300 || !filePath) {
            resolve(new MiniResponse(new ArrayBuffer(0), { status: status || 500, url: url }));
            return;
          }
          fsManager.readFile({
            filePath: filePath,
            success: function successRead(readResult) {
              resolve(new MiniResponse(readResult && readResult.data ? readResult.data : new ArrayBuffer(0), { status: status, url: url }));
            },
            fail: function failRead() {
              resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
            },
          });
        },
        fail: function fail() {
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
        },
      });
    });
  }

  function requestRemoteArrayBuffer(url) {
    if (!tt || typeof tt.request !== 'function') {
      return Promise.resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: url }));
    }
    return new Promise(function resolveRequest(resolve) {
      tt.request({
        url: url,
        responseType: 'arraybuffer',
        success: function success(result) {
          resolve(new MiniResponse(result && result.data ? result.data : new ArrayBuffer(0), { status: result && result.statusCode ? result.statusCode : 200, url: url }));
        },
        fail: function fail() {
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 500, url: url }));
        },
      });
    });
  }

  function normalizePackageWasmPath(wasmUrl) {
    var cleaned = String(wasmUrl || '')
      .split('?')[0]
      .split('#')[0]
      .replace(/\\/g, '/')
      .replace(/^ttgame:\/\//, '')
      .replace(/^douyingame:\/\//, '')
      .replace(/^\/+/, '')
      .replace(/^\.\//, '');
    if (!cleaned || /^(?:https?:|ttfile:|file:|blob:|data:)/i.test(cleaned)) {
      return '';
    }
    return /\.wasm(?:\.br)?$/i.test(cleaned) ? cleaned : '';
  }

  function resolveCompressedPackageWasmPath(wasmUrl) {
    var compressedAssets = root.__godottsxCompressedGodotWasmAssets || (gameGlobal && gameGlobal.__godottsxCompressedGodotWasmAssets) || {};
    var normalized = normalizePackageWasmPath(wasmUrl);
    if (normalized && compressedAssets[normalized]) {
      return normalizePackageWasmPath(compressedAssets[normalized]) || normalized;
    }
    return normalized;
  }

  function readPackageWasmMetadataBytes(wasmUrl) {
    var basePath = normalizePackageWasmPath(wasmUrl).replace(/\.wasm\.br$/i, '.wasm');
    var fsManager = tt && typeof tt.getFileSystemManager === 'function' ? tt.getFileSystemManager() : null;
    if (!basePath || !fsManager) {
      return Promise.resolve(null);
    }
    if (typeof fsManager.readFile === 'function') {
      return new Promise(function readMeta(resolve) {
        fsManager.readFile({
          filePath: basePath,
          success: function success(res) { resolve(res && res.data ? toUint8Array(res.data) : null); },
          fail: function fail() { resolve(null); },
        });
      });
    }
    if (typeof fsManager.readFileSync === 'function') {
      try {
        return Promise.resolve(toUint8Array(fsManager.readFileSync(basePath)));
      } catch (_err) {
        return Promise.resolve(null);
      }
    }
    return Promise.resolve(null);
  }

  function createWasmPathCandidates(wasmUrl) {
    var primary = resolveCompressedPackageWasmPath(wasmUrl);
    var normalized = normalizePackageWasmPath(wasmUrl);
    var candidates = [];
    function pushRelativeVariants(candidate, includeLeadingSlash) {
      var bare = String(candidate || '').trim().replace(/^\/+/, '').replace(/^\.\//, '');
      if (!bare) return;
      candidates.push(bare);
      candidates.push('./' + bare);
      if (includeLeadingSlash) {
        candidates.push('/' + bare);
      }
    }
    if (primary) {
      pushRelativeVariants(primary, true);
      if (/\.wasm\.br$/i.test(primary)) {
        pushRelativeVariants(primary.replace(/\.wasm\.br$/i, '.wasm'), false);
      }
    }
    if (normalized && normalized !== primary) {
      pushRelativeVariants(normalized, false);
    }
    return uniqueStrings(candidates);
  }

  function describeWasmInstantiateError(error) {
    if (!error) {
      return { name: 'Error', message: 'unknown error' };
    }
    if (typeof error === 'string') {
      return { name: 'Error', message: error };
    }
    var name = error.name ? String(error.name) : 'Error';
    var message = error.message
      ? String(error.message)
      : error.errMsg
        ? String(error.errMsg)
        : String(error);
    return { name: name, message: message };
  }

  function isNonRetryableWasmRuntimeError(error) {
    if (!error || typeof error !== 'object') {
      return false;
    }
    var name = error.name ? String(error.name) : '';
    if (name === 'LinkError' || name === 'RuntimeError') {
      return true;
    }
    try {
      var nativeWasm = root.WebAssembly;
      if (nativeWasm) {
        if (typeof nativeWasm.LinkError === 'function' && error instanceof nativeWasm.LinkError) {
          return true;
        }
        if (typeof nativeWasm.RuntimeError === 'function' && error instanceof nativeWasm.RuntimeError) {
          return true;
        }
      }
    } catch (_err) {
      // Ignore strict global WebAssembly property errors.
    }
    return false;
  }

  function collectWasmFailureDiagnostics(wasmUrl) {
    var sysInfo = {};
    try {
      if (tt && typeof tt.getSystemInfoSync === 'function') {
        var rawInfo = tt.getSystemInfoSync() || {};
        sysInfo = {
          platform: rawInfo.platform ? String(rawInfo.platform) : '',
          SDKVersion: rawInfo.SDKVersion ? String(rawInfo.SDKVersion) : '',
          version: rawInfo.version ? String(rawInfo.version) : '',
          appName: rawInfo.appName ? String(rawInfo.appName) : '',
        };
      }
    } catch (infoErr) {
      sysInfo = { error: describeWasmInstantiateError(infoErr).message };
    }
    var fsProbe = {};
    try {
      var fsManager = tt && typeof tt.getFileSystemManager === 'function' ? tt.getFileSystemManager() : null;
      if (fsManager) {
        var dirs = ['godot', './godot', '.'];
        var dirResults = {};
        for (var d = 0; d < dirs.length; d += 1) {
          var dirPath = dirs[d];
          if (typeof fsManager.readdirSync === 'function') {
            try {
              var entries = fsManager.readdirSync(dirPath);
              dirResults[dirPath] = Array.isArray(entries) ? entries.slice(0, 20) : String(entries);
            } catch (dirErr) {
              dirResults[dirPath] = 'err:' + describeWasmInstantiateError(dirErr).message;
            }
          }
        }
        var accessTargets = ['godot/index.wasm.br', './godot/index.wasm.br'];
        var accessResults = {};
        for (var a = 0; a < accessTargets.length; a += 1) {
          var targetPath = accessTargets[a];
          if (typeof fsManager.accessSync === 'function') {
            try {
              fsManager.accessSync(targetPath);
              accessResults[targetPath] = 'ok';
            } catch (accErr) {
              accessResults[targetPath] = 'err:' + describeWasmInstantiateError(accErr).message;
            }
          }
        }
        fsProbe = { dirs: dirResults, access: accessResults };
      }
    } catch (fsErr) {
      fsProbe = { error: describeWasmInstantiateError(fsErr).message };
    }
    return {
      wasmUrl: String(wasmUrl || ''),
      hasWebAssembly: hasNativeWebAssemblyGlobal,
      hasTTWebAssembly: hasTtWebAssemblyGlobal,
      wasmInstantiateMode: isPathBasedWasmInstantiate ? 'path' : 'arraybuffer',
      sdkVersion: sysInfo.SDKVersion || '',
      systemInfo: sysInfo,
      fsProbe: fsProbe,
    };
  }

  function instantiateWasmByPathCandidates(wasmApi, candidates, imports, wasmUrl) {
    if (!wasmApi || typeof wasmApi.instantiate !== 'function') {
      return Promise.reject(new Error('WebAssembly.instantiate 不可用。'));
    }
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return Promise.reject(new Error('TTWebAssembly.instantiate 需要有效的包内 .wasm 或 .wasm.br 路径。'));
    }
    var index = 0;
    var attempts = [];
    var firstError = null;
    function tryCandidate() {
      var candidate = candidates[index];
      index += 1;
      return Promise.resolve()
        .then(function invokeInstantiate() {
          return wasmApi.instantiate(candidate, imports);
        })
        .then(function onCandidateSucceeded(result) {
          return { result: result, pathSource: candidate, attempts: attempts };
        })
        .catch(function onCandidateFailed(error) {
          var errInfo = describeWasmInstantiateError(error);
          attempts.push({
            candidate: candidate,
            name: errInfo.name,
            message: errInfo.message,
          });
          if (firstError === null) {
            firstError = error;
          }
          emitRuntimeLog('warn', 'douyin-wasm-instantiate-candidate-failed', {
            wasmUrl: String(wasmUrl || ''),
            candidate: candidate,
            index: attempts.length - 1,
            name: errInfo.name,
            message: errInfo.message,
          });
          if (isNonRetryableWasmRuntimeError(error)) {
            emitRuntimeLog('error', 'douyin-wasm-instantiate-non-retryable', {
              wasmUrl: String(wasmUrl || ''),
              candidate: candidate,
              name: errInfo.name,
              message: errInfo.message,
            });
            throw error;
          }
          if (index < candidates.length) {
            return tryCandidate();
          }
          var diagnostics = collectWasmFailureDiagnostics(wasmUrl);
          emitRuntimeLog('error', 'douyin-wasm-instantiate-all-failed', {
            wasmUrl: String(wasmUrl || ''),
            attempts: attempts,
            diagnostics: diagnostics,
          });
          var summaryDetails = [];
          for (var i = 0; i < attempts.length; i += 1) {
            summaryDetails.push(attempts[i].candidate + ': ' + attempts[i].message);
          }
          var primaryAttempt = attempts[0];
          var summaryError = new Error(
            'TTWebAssembly.instantiate 全部候选路径失败（主候选 ' +
              primaryAttempt.candidate +
              ': ' +
              primaryAttempt.message +
              '）：' +
              summaryDetails.join(' | '),
          );
          summaryError.attempts = attempts;
          summaryError.primaryError = firstError;
          summaryError.diagnostics = diagnostics;
          throw summaryError;
        });
    }
    return tryCandidate();
  }

  function installWebAssemblyCompat() {
    var nativeWebAssembly =
      root.WebAssembly ||
      (gameGlobal && gameGlobal.WebAssembly) ||
      (typeof WebAssembly !== 'undefined' ? WebAssembly : null);
    var ttWebAssembly =
      (typeof TTWebAssembly !== 'undefined' && TTWebAssembly) ||
      root.TTWebAssembly ||
      (gameGlobal && gameGlobal.TTWebAssembly) ||
      (tt && tt.TTWebAssembly) ||
      null;
    hasNativeWebAssemblyGlobal = !!nativeWebAssembly;
    hasTtWebAssemblyGlobal = !!ttWebAssembly;
    var mode = String(root.__godottsxWasmInstantiateMode || '').toLowerCase();
    var hasTtInstantiate = Boolean(ttWebAssembly && typeof ttWebAssembly.instantiate === 'function');
    var preferTtPathInstantiate = mode !== 'arraybuffer' && hasTtInstantiate;
    var hostWebAssembly = preferTtPathInstantiate ? ttWebAssembly : (nativeWebAssembly || ttWebAssembly);
    if (!hostWebAssembly || typeof hostWebAssembly.instantiate !== 'function') {
      return;
    }
    var pathBased = mode !== 'arraybuffer' && (mode === 'path' || preferTtPathInstantiate);
    isPathBasedWasmInstantiate = pathBased;

    if (nativeWebAssembly && typeof nativeWebAssembly.instantiateStreaming === 'function') {
      try {
        nativeWebAssembly.instantiateStreaming = undefined;
      } catch (_err) {
        // Ignore read-only WebAssembly.instantiateStreaming on strict hosts.
      }
    }
    if (!nativeWebAssembly && ttWebAssembly) {
      root.WebAssembly = ttWebAssembly;
    }

    function completeInstantiation(result, wasmUrl, onSuccess, preferPackageMetaBytes) {
      if (typeof onSuccess !== 'function') {
        return result;
      }
      if (!preferPackageMetaBytes) {
        onSuccess(result.instance, result.module);
        return result;
      }
      return readPackageWasmMetadataBytes(wasmUrl).then(function finishMeta(metaBytes) {
        onSuccess(result.instance, metaBytes || result.module);
        return result;
      });
    }

    function instantiateByPath(wasmUrl, imports, onSuccess, fallbackApi) {
      var targetApi = fallbackApi || hostWebAssembly;
      var candidates = createWasmPathCandidates(wasmUrl);
      if (candidates.length === 0) {
        return Promise.reject(new Error('TTWebAssembly.instantiate 需要有效的包内 .wasm 或 .wasm.br 路径。'));
      }
      var pathSource = candidates[0];
      emitRuntimeLog('info', 'webassembly-instantiate-started', {
        sourceKind: 'path',
        wasmUrl: wasmUrl,
        pathSource: pathSource,
      });
      return instantiateWasmByPathCandidates(targetApi, candidates, imports, wasmUrl).then(function onPathInstantiated(outcome) {
        var passedDetail = {
          sourceKind: 'path',
          wasmUrl: wasmUrl,
          pathSource: outcome.pathSource,
        };
        if (outcome.attempts && outcome.attempts.length > 0) {
          passedDetail.failedCandidates = outcome.attempts;
        }
        emitRuntimeLog('info', 'webassembly-instantiate-passed', passedDetail);
        return completeInstantiation(outcome.result, wasmUrl, onSuccess, true);
      });
    }

    var instantiateDouyinWasmFn = function instantiateDouyinWasm(response, imports, onSuccess, fallbackUrl) {
      var wasmUrl = String(fallbackUrl || (response && response.url) || '');
      if (pathBased) {
        return instantiateByPath(wasmUrl, imports, onSuccess, hostWebAssembly);
      }
      if (!response || typeof response.arrayBuffer !== 'function') {
        return Promise.reject(new Error('Godot wasm 响应对象缺少 arrayBuffer()。'));
      }
      return response
        .arrayBuffer()
        .then(function onBufferReady(buffer) {
          emitRuntimeLog('info', 'webassembly-instantiate-started', {
            sourceKind: 'arraybuffer',
            wasmUrl: wasmUrl,
            byteLength: buffer ? buffer.byteLength : 0,
          });
          return Promise.resolve(hostWebAssembly.instantiate(buffer, imports)).then(function onBufferInstantiated(result) {
            emitRuntimeLog('info', 'webassembly-instantiate-passed', {
              sourceKind: 'arraybuffer',
              wasmUrl: wasmUrl,
              byteLength: buffer ? buffer.byteLength : 0,
            });
            return completeInstantiation(result, wasmUrl, onSuccess, false);
          });
        })
        .catch(function onArrayBufferFailed(arrayBufferError) {
          var fallbackCandidates = createWasmPathCandidates(wasmUrl);
          if (fallbackCandidates.length === 0) {
            throw arrayBufferError;
          }
          var fallbackApi = hasTtInstantiate ? ttWebAssembly : hostWebAssembly;
          return instantiateByPath(wasmUrl, imports, onSuccess, fallbackApi).catch(function onPathFallbackFailed() {
            emitRuntimeLog('warn', 'douyin-wasm-instantiate-fallback-failed', {
              wasmUrl: wasmUrl,
              candidates: fallbackCandidates,
              hasWebAssembly: hasNativeWebAssemblyGlobal,
              hasTTWebAssembly: hasTtWebAssemblyGlobal,
              mode: mode || 'auto',
            });
            throw arrayBufferError;
          });
        });
    };
    root.__godottsxInstantiateWasm = instantiateDouyinWasmFn;
    if (gameGlobal && typeof gameGlobal === 'object') {
      gameGlobal.__godottsxInstantiateWasm = instantiateDouyinWasmFn;
    }
    if (root.window && root.window !== root && typeof root.window === 'object') {
      root.window.__godottsxInstantiateWasm = instantiateDouyinWasmFn;
    }
  }

  function createMiniAudioParam(initialValue) {
    return {
      value: initialValue,
      defaultValue: initialValue,
      setValueAtTime: function (v) { this.value = v; return this; },
      linearRampToValueAtTime: function (v) { this.value = v; return this; },
      exponentialRampToValueAtTime: function (v) { this.value = v; return this; },
      setTargetAtTime: function (v) { this.value = v; return this; },
      cancelScheduledValues: function () { return this; },
    };
  }

  function createMiniAudioNode(extra) {
    return Object.assign({
      connect: function (dest) { return dest; },
      disconnect: function () {},
      addEventListener: function () {},
      removeEventListener: function () {},
    }, extra || {});
  }

  function createMiniAudioBuffer(channels, length, sampleRate) {
    var channelCount = Math.max(1, Number(channels) || 2);
    var frameLength = Math.max(0, Number(length) || 0);
    var rate = Number(sampleRate) > 0 ? Number(sampleRate) : 44100;
    var channelData = [];
    for (var i = 0; i < channelCount; i += 1) {
      channelData.push(new Float32Array(frameLength));
    }
    return {
      numberOfChannels: channelCount,
      length: frameLength,
      sampleRate: rate,
      duration: frameLength / rate,
      getChannelData: function (ch) { return channelData[ch] || new Float32Array(frameLength); },
      copyToChannel: function () {},
      copyFromChannel: function () {},
    };
  }

  function installAudioContextCompat() {
    if (root.AudioContext || root.webkitAudioContext) {
      return;
    }
    function MiniAudioContext(options) {
      var requestedRate = options && Number(options.sampleRate);
      this.sampleRate = requestedRate > 0 ? requestedRate : 44100;
      this.state = 'running';
      this.baseLatency = 0;
      this.outputLatency = 0;
      this.currentTime = 0;
      this.onstatechange = null;
      this.destination = createMiniAudioNode({
        channelCount: 2,
        maxChannelCount: 2,
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      this.listener = {};
    }
    MiniAudioContext.prototype.resume = function () { this.state = 'running'; return Promise.resolve(); };
    MiniAudioContext.prototype.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };
    MiniAudioContext.prototype.close = function () { this.state = 'closed'; return Promise.resolve(); };
    MiniAudioContext.prototype.createGain = function () { return createMiniAudioNode({ gain: createMiniAudioParam(1) }); };
    MiniAudioContext.prototype.createChannelSplitter = function (count) { return createMiniAudioNode({ numberOfInputs: 1, numberOfOutputs: count || 2 }); };
    MiniAudioContext.prototype.createChannelMerger = function (count) { return createMiniAudioNode({ numberOfInputs: count || 2, numberOfOutputs: 1 }); };
    MiniAudioContext.prototype.createBuffer = function (channels, length, sampleRate) { return createMiniAudioBuffer(channels, length, sampleRate || this.sampleRate); };
    MiniAudioContext.prototype.createBufferSource = function () {
      return createMiniAudioNode({
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: createMiniAudioParam(1),
        detune: createMiniAudioParam(0),
        onended: null,
        start: function () {},
        stop: function () {},
      });
    };
    MiniAudioContext.prototype.createScriptProcessor = function (bufferSize) { return createMiniAudioNode({ bufferSize: bufferSize || 1024, onaudioprocess: null }); };
    MiniAudioContext.prototype.createMediaStreamSource = function () { return createMiniAudioNode({}); };
    MiniAudioContext.prototype.decodeAudioData = function (_buf, ok) {
      var buffer = createMiniAudioBuffer(2, 0, this.sampleRate);
      if (typeof ok === 'function') ok(buffer);
      return Promise.resolve(buffer);
    };
    function DouyinAudioContext(options) {
      if (tt && typeof tt.createWebAudioContext === 'function') {
        try {
          var rawCtx = tt.createWebAudioContext();
          if (rawCtx && typeof rawCtx === 'object' && rawCtx.destination && typeof rawCtx.destination.channelCount === 'number') {
            return rawCtx;
          }
        } catch (_err) {
          // 宿主不支持或创建失败时回退到 MiniAudioContext。
        }
      }
      return new MiniAudioContext(options);
    }
    root.AudioContext = DouyinAudioContext;
    root.webkitAudioContext = DouyinAudioContext;
  }

  function emitRuntimeLog(level, source, detail) {
    try {
      if (typeof root.__godottsxEmitRuntimeLog === 'function') {
        root.__godottsxEmitRuntimeLog(level, source, detail || {});
      }
    } catch (error) {
      // Runtime diagnostics must not affect Godot startup.
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.__godottsxDouyinAdapterSnapshot;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
