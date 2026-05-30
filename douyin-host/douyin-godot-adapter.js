(function (root) {
  'use strict';

  var tt = root.tt || null;
  var gameGlobal = root.GameGlobal || {};
  var listeners = Object.create(null);
  var canvases = [];

  root.GameGlobal = gameGlobal;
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
  root.__jsbradgeCreateCanvas = root.__jsbradgeCreateCanvas || createCanvas;
  root.__jsbradgeDouyinAdapterSnapshot = {
    platform: 'douyin',
    apiNamespace: 'tt',
    hasTt: !!tt,
    hasCanvas: !!(tt && tt.createCanvas),
    hasDocument: !!root.document,
    hasAnimationFrame: typeof root.requestAnimationFrame === 'function',
  };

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
    canvas.addEventListener = canvas.addEventListener || addEventListener;
    canvas.removeEventListener = canvas.removeEventListener || removeEventListener;
    canvases.push(canvas);
    return canvas;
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
      querySelector: function (selector) {
        if (selector === 'canvas') {
          return canvases[0] || null;
        }
        if (selector && selector.charAt(0) === '#') {
          var id = selector.slice(1);
          return canvases.filter(function (canvas) { return canvas.id === id; })[0] || null;
        }
        return null;
      },
      querySelectorAll: function (selector) {
        return selector === 'canvas' ? canvases.slice() : [];
      },
      addEventListener: addEventListener,
      removeEventListener: removeEventListener,
      dispatchEvent: dispatchEvent,
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.__jsbradgeDouyinAdapterSnapshot;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
