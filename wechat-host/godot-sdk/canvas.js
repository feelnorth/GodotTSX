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
      var systemInfo = null;
      if (typeof wx.getSystemInfoSync === 'function') {
        try {
          systemInfo = wx.getSystemInfoSync();
        } catch (error) {
          systemInfo = null;
        }
      }

      var systemWidth = systemInfo && (systemInfo.windowWidth || systemInfo.screenWidth);
      var systemHeight = systemInfo && (systemInfo.windowHeight || systemInfo.screenHeight);
      if (systemWidth > 0 && systemHeight > 0) {
        return ok({
          width: systemWidth,
          height: systemHeight,
          pixelRatio: systemInfo.pixelRatio || targetRoot.devicePixelRatio || 1,
        });
      }

      var canvasResult = getCanvas();
      if (!canvasResult.ok) {
        return fail('CANVAS_UNAVAILABLE', canvasResult.message, canvasResult.detail);
      }

      var canvas = canvasResult.value;
      var width = canvas && canvas.width;
      var height = canvas && canvas.height;
      if (!(width > 0) || !(height > 0)) {
        return fail('INVALID_VIEWPORT', 'Canvas viewport has invalid dimensions', {
          width: width || 0,
          height: height || 0,
        });
      }

      return ok({
        width: width,
        height: height,
        pixelRatio: (systemInfo && systemInfo.pixelRatio) || targetRoot.devicePixelRatio || 1,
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

      var context =
        canvas.getContext('webgl2', attributes) ||
        canvas.getContext('webgl', attributes) ||
        canvas.getContext('experimental-webgl', attributes);
      if (!context) {
        return fail('WEBGL_UNAVAILABLE', 'Canvas WebGL context is unavailable');
      }
      return ok(context);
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

  root.__godottsxGodotCanvasModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
