(function (root) {
  'use strict';

  var platformGlobal = typeof GameGlobal !== 'undefined' && GameGlobal && typeof GameGlobal === 'object' ? GameGlobal : null;
  var gameGlobal = platformGlobal || root.GameGlobal || {};
  var tt = root.tt || gameGlobal.tt || null;
  var listeners = Object.create(null);
  var canvases = [];

  root.GameGlobal = gameGlobal;
  gameGlobal.tt = gameGlobal.tt || tt;
  gameGlobal.GameGlobal = gameGlobal;
  root.window = root.window || root;
  root.self = root.self || root.window;
  root.navigator = root.navigator || { userAgent: 'JsBradge Douyin MiniGame' };
  root.devicePixelRatio = root.devicePixelRatio || resolvePixelRatio();

  root.addEventListener = root.addEventListener || addEventListener;
  root.removeEventListener = root.removeEventListener || removeEventListener;
  root.dispatchEvent = root.dispatchEvent || dispatchEvent;
  root.requestAnimationFrame = root.requestAnimationFrame || function (callback) {
    return setTimeout(function () {
      callback(Date.now());
    }, 16);
  };
  root.cancelAnimationFrame = root.cancelAnimationFrame || clearTimeout;

  root.document = root.document || createDocument();
  installDocumentCompat(root.document);
  root.__jsbradgeCreateCanvas = root.__jsbradgeCreateCanvas || createCanvas;
  gameGlobal.__jsbradgeCreateCanvas = root.__jsbradgeCreateCanvas;
  installFetch();
  installTouchLifecycle();
  root.__jsbradgeDouyinAdapterSnapshot = {
    platform: 'douyin',
    apiNamespace: 'tt',
    hasTt: !!tt,
    hasCanvas: !!(tt && tt.createCanvas),
    hasDocument: !!root.document,
    hasAnimationFrame: typeof root.requestAnimationFrame === 'function',
    hasFetch: typeof root.fetch === 'function',
    hasTouchLifecycle: !!(tt && tt.onTouchStart && tt.onTouchEnd),
  };
  gameGlobal.__jsbradgeDouyinAdapterSnapshot = root.__jsbradgeDouyinAdapterSnapshot;

  function resolvePixelRatio() {
    if (tt && typeof tt.getSystemInfoSync === 'function') {
      var info = tt.getSystemInfoSync();
      return info && info.pixelRatio ? info.pixelRatio : 1;
    }
    return 1;
  }

  function addEventListener(type, listener) {
    if (!type || typeof listener !== 'function') {
      return;
    }
    listeners[type] = listeners[type] || [];
    listeners[type].push(listener);
  }

  function removeEventListener(type, listener) {
    var list = listeners[type] || [];
    listeners[type] = listener
      ? list.filter(function (entry) { return entry !== listener; })
      : [];
  }

  function dispatchEvent(event) {
    var type = event && event.type;
    var list = listeners[type] || [];
    list.slice().forEach(function (listener) {
      listener(event);
    });
    return true;
  }

  function createCanvas(id) {
    var canvas = tt && typeof tt.createCanvas === 'function'
      ? tt.createCanvas()
      : createFallbackCanvas();
    canvas.id = id || canvas.id || 'godot-canvas';
    canvas.style = canvas.style || {};
    installEventTarget(canvas);
    canvases.push(canvas);
    return canvas;
  }

  function installEventTarget(target) {
    var targetListeners = Object.create(null);
    target.addEventListener = target.addEventListener || function addTargetEventListener(type, listener) {
      if (!type || typeof listener !== 'function') {
        return;
      }
      targetListeners[type] = targetListeners[type] || [];
      targetListeners[type].push(listener);
    };
    target.removeEventListener = target.removeEventListener || function removeTargetEventListener(type, listener) {
      var list = targetListeners[type] || [];
      targetListeners[type] = listener
        ? list.filter(function (entry) { return entry !== listener; })
        : [];
    };
    target.dispatchEvent = target.dispatchEvent || function dispatchTargetEvent(event) {
      var type = event && event.type;
      var list = targetListeners[type] || [];
      list.slice().forEach(function (listener) {
        listener(event);
      });
      return true;
    };
    target.__jsbradgeEventListeners = targetListeners;
  }

  function createFallbackCanvas() {
    return {
      width: 0,
      height: 0,
      style: {},
      getContext: function () {
        return null;
      },
    };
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
      addEventListener: addEventListener,
      removeEventListener: removeEventListener,
      dispatchEvent: dispatchEvent,
    };
  }

  function installDocumentCompat(document) {
    if (!document) {
      return;
    }
    var nativeQuerySelector = document.querySelector;
    var nativeQuerySelectorAll = document.querySelectorAll;
    var nativeGetElementById = document.getElementById;
    document.createElement = document.createElement || createElement;
    document.querySelector = function querySelector(selector) {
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
    };
    document.querySelectorAll = function querySelectorAll(selector) {
      var local = queryCanvasElements(selector);
      if (local.length > 0 || isInvalidIdSelector(selector) || typeof nativeQuerySelectorAll !== 'function') {
        return local;
      }
      try {
        return nativeQuerySelectorAll.call(document, selector);
      } catch (error) {
        return [];
      }
    };
    document.getElementById = function getElementById(id) {
      var local = getCanvasElementById(id);
      if (local || !id || typeof nativeGetElementById !== 'function') {
        return local;
      }
      try {
        return nativeGetElementById.call(document, id);
      } catch (error) {
        return null;
      }
    };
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

  function getCanvasElementById(id) {
    if (!id) {
      return null;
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
    if (!root.__jsbradgeNativeFetch && typeof root.fetch === 'function') {
      root.__jsbradgeNativeFetch = root.fetch;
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
  }

  function bindTouchLifecycle(apiName, eventType) {
    if (typeof tt[apiName] !== 'function') {
      return;
    }
    tt[apiName](function onDouyinTouchEvent(event) {
      var normalized = createTouchEvent(eventType, event);
      var canvas = canvases[0] || null;
      if (canvas && typeof canvas.dispatchEvent === 'function') {
        canvas.dispatchEvent(normalized);
      }
      dispatchEvent(normalized);
      emitRuntimeLog('info', 'douyin-input-lifecycle-event', {
        type: eventType,
        touches: normalized.touches.length,
        changedTouches: normalized.changedTouches.length,
      });
    });
  }

  function createTouchEvent(type, source) {
    var event = source && typeof source === 'object' ? source : {};
    var touches = normalizeTouches(event.touches);
    var changedTouches = normalizeTouches(event.changedTouches || event.touches);
    return {
      type: type,
      target: canvases[0] || root,
      currentTarget: canvases[0] || root,
      touches: touches,
      targetTouches: touches,
      changedTouches: changedTouches,
      timeStamp: Date.now(),
      preventDefault: function () {},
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
      if (typeof root.__jsbradgeNativeFetch === 'function') {
        return root.__jsbradgeNativeFetch.call(root, input, init);
      }
      return requestRemote(url);
    }
    return readLocalFile(url);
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
    var candidates = createLocalFileCandidates(filePath);
    if (typeof fsManager.readFile === 'function') {
      return readLocalFileCandidatesAsync(fsManager, candidates, filePath);
    }
    return Promise.resolve(readLocalFileCandidatesSync(fsManager, candidates, filePath));
  }

  function readLocalFileCandidatesAsync(fsManager, candidates, originalPath) {
    var index = 0;
    var errors = [];
    return new Promise(function resolveFile(resolve) {
      tryNext();

      function tryNext() {
        if (index >= candidates.length) {
          emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: originalPath, candidates: errors });
          resolve(new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath }));
          return;
        }
        var candidate = candidates[index];
        index += 1;
        fsManager.readFile({
          filePath: candidate,
          success: function success(result) {
            emitRuntimeLog('info', 'douyin-fetch-local-success', { url: originalPath, filePath: candidate });
            resolve(new MiniResponse(result && result.data ? result.data : new ArrayBuffer(0), { status: 200, url: originalPath }));
          },
          fail: function fail(error) {
            errors.push({ filePath: candidate, message: error && error.errMsg ? String(error.errMsg) : String(error || '') });
            tryNext();
          },
        });
      }
    });
  }

  function readLocalFileCandidatesSync(fsManager, candidates, originalPath) {
    var errors = [];
    for (var i = 0; i < candidates.length; i += 1) {
      var candidate = candidates[i];
      var response = readLocalFileSync(fsManager, candidate, originalPath);
      if (response.status === 200) {
        emitRuntimeLog('info', 'douyin-fetch-local-success', { url: originalPath, filePath: candidate });
        return response;
      }
      errors.push({ filePath: candidate, message: 'readFileSync failed' });
    }
    emitRuntimeLog('warn', 'douyin-fetch-local-failed', { url: originalPath, candidates: errors });
    return new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath });
  }

  function readLocalFileSync(fsManager, filePath, originalPath) {
    if (!fsManager || typeof fsManager.readFileSync !== 'function') {
      return new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath || filePath });
    }
    try {
      return new MiniResponse(fsManager.readFileSync(filePath), { status: 200, url: originalPath || filePath });
    } catch (error) {
      return new MiniResponse(new ArrayBuffer(0), { status: 404, url: originalPath || filePath });
    }
  }

  function createLocalFileCandidates(filePath) {
    var normalized = String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
    var candidates = [normalized];
    appendGodotPackCandidates(candidates, normalized);
    if (normalized.charAt(0) !== '/') {
      candidates.push('/' + normalized);
      appendGodotPackCandidates(candidates, '/' + normalized);
    }
    candidates.push('./' + normalized.replace(/^\/+/, ''));
    appendGodotPackCandidates(candidates, './' + normalized.replace(/^\/+/, ''));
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

  function MiniHeaders(init) {
    this.values = {};
    if (init && typeof init === 'object') {
      for (var key in init) {
        if (Object.prototype.hasOwnProperty.call(init, key)) {
          this.set(key, init[key]);
        }
      }
    }
  }

  MiniHeaders.prototype.get = function get(name) {
    return this.values[String(name).toLowerCase()] || null;
  };

  MiniHeaders.prototype.set = function set(name, value) {
    this.values[String(name).toLowerCase()] = String(value);
  };

  function MiniReadableStream(body) {
    this.body = toUint8Array(body);
  }

  MiniReadableStream.prototype.getReader = function getReader() {
    var body = this.body;
    var consumed = false;
    return {
      read: function read() {
        if (consumed) {
          return Promise.resolve({ value: undefined, done: true });
        }
        consumed = true;
        return Promise.resolve({ value: body, done: false });
      },
    };
  };

  MiniReadableStream.prototype.arrayBuffer = function arrayBuffer() {
    var bytes = this.body;
    return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  };

  function MiniResponse(body, init) {
    var options = init || {};
    this.__jsbradgeMiniResponse = true;
    this.status = options.status || 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.url = options.url || '';
    this.headers = options.headers instanceof MiniHeaders ? options.headers : new MiniHeaders(options.headers || {});
    this._body = body instanceof MiniReadableStream ? body : new MiniReadableStream(body || new ArrayBuffer(0));
  }

  Object.defineProperty(MiniResponse.prototype, 'body', {
    get: function body() {
      return this._body;
    },
  });

  MiniResponse.prototype.arrayBuffer = function arrayBuffer() {
    return this._body.arrayBuffer();
  };

  MiniResponse.prototype.clone = function clone() {
    return new MiniResponse(this._body, {
      status: this.status,
      url: this.url,
      headers: this.headers,
    });
  };

  MiniResponse.prototype.abort = function abort() {
    return undefined;
  };

  function toUint8Array(value) {
    if (!value) {
      return new Uint8Array(0);
    }
    if (value instanceof Uint8Array) {
      return value;
    }
    if (value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]') {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    if (typeof value === 'string') {
      var bytes = new Uint8Array(value.length);
      for (var i = 0; i < value.length; i += 1) {
        bytes[i] = value.charCodeAt(i) & 255;
      }
      return bytes;
    }
    return new Uint8Array(0);
  }

  function emitRuntimeLog(level, source, detail) {
    try {
      if (typeof root.__jsbradgeEmitRuntimeLog === 'function') {
        root.__jsbradgeEmitRuntimeLog(level, source, detail || {});
      }
    } catch (error) {
      // Runtime diagnostics must not affect Godot startup.
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.__jsbradgeDouyinAdapterSnapshot;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
