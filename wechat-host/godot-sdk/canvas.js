(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createCanvasModule(options) {
    var settings = options || {};
    var targetRoot = settings.root || root || {};
    var wx = settings.wx || targetRoot.wx || {};
    var cachedCanvas = null;

    function getCanvas() {
      if (cachedCanvas) {
        return ok(cachedCanvas);
      }
      if (targetRoot.canvas) {
        cachedCanvas = targetRoot.canvas;
        return ok(cachedCanvas);
      }
      if (typeof wx.createCanvas === 'function') {
        try {
          cachedCanvas = wx.createCanvas();
          return ok(cachedCanvas);
        } catch (error) {
          return fail('CANVAS_CREATE_FAILED', error.message || String(error), error);
        }
      }
      return fail('WX_API_UNAVAILABLE', 'wx.createCanvas is unavailable');
    }

    function getViewport() {
      var canvasResult = getCanvas();
      var canvas = canvasResult.ok ? canvasResult.value : {};
      return ok({
        width: canvas.width || targetRoot.innerWidth || 0,
        height: canvas.height || targetRoot.innerHeight || 0,
        pixelRatio: targetRoot.devicePixelRatio || 1,
      });
    }

    function getWebGLContext(attributes) {
      var canvasResult = getCanvas();
      if (!canvasResult.ok) {
        return canvasResult;
      }

      var canvas = canvasResult.value;
      if (!canvas || typeof canvas.getContext !== 'function') {
        return fail('WEBGL_UNAVAILABLE', 'Canvas WebGL context is unavailable');
      }

      return ok(canvas.getContext('webgl', attributes) || canvas.getContext('experimental-webgl', attributes));
    }

    return {
      getCanvas: getCanvas,
      getViewport: getViewport,
      getWebGLContext: getWebGLContext,
    };
  }

  var exportsObject = { createCanvasModule: createCanvasModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotCanvasModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
