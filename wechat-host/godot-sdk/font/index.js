(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createFont(options) {
    var wx = (options && options.wx) || {};

    function loadFont(path) {
      if (!path) {
        return fail('INVALID_FONT_PATH', 'Font path is required');
      }
      if (typeof wx.loadFont !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.loadFont is unavailable', { api: 'loadFont' });
      }
      try {
        var family = wx.loadFont(path);
        return ok({ family: family || path, path: path, fallback: false });
      } catch (error) {
        return fail('WX_LOAD_FONT_FAILED', error.message || String(error), error);
      }
    }

    function getTextLineHeight(options) {
      var params = options || {};
      if (typeof wx.getTextLineHeight === 'function') {
        try {
          return ok({ lineHeight: wx.getTextLineHeight(params), fallback: false });
        } catch (error) {
          return fail('WX_TEXT_LINE_HEIGHT_FAILED', error.message || String(error), error);
        }
      }
      var fontSize = Number(params.fontSize) || 16;
      return ok({ lineHeight: Math.ceil(fontSize * 1.2), fallback: true });
    }

    function measureText(options) {
      var params = options || {};
      var text = String(params.text || '');
      var fontSize = Number(params.fontSize) || 16;
      var canvas = typeof wx.createCanvas === 'function' ? wx.createCanvas() : null;
      var context = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (context && typeof context.measureText === 'function') {
        if (params.font || params.family || params.fontSize) {
          context.font = params.font || fontSize + 'px ' + (params.family || 'sans-serif');
        }
        var metrics = context.measureText(text);
        return ok({
          width: Number(metrics && metrics.width) || 0,
          metrics: metrics,
          fallback: false,
        });
      }
      return ok({
        width: text.length * fontSize * 0.5,
        metrics: null,
        fallback: true,
      });
    }

    return {
      loadFont: loadFont,
      getTextLineHeight: getTextLineHeight,
      measureText: measureText,
    };
  }

  var exportsObject = { createFont: createFont };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotFontModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
