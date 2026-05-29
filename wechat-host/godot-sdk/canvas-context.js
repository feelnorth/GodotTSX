(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createCanvasContextModule(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var contexts = Object.create(null);
    var nextId = 1;

    function createCanvasContext(payload) {
      var config = payload || {};
      var id = config.id || ('canvas-' + nextId);
      var type = config.type || '2d';
      nextId += 1;

      var policy = assertNoBusinessRedraw(config);
      if (!policy.ok) {
        return policy;
      }

      var canvas = config.canvas;
      if (!canvas && typeof wx.createCanvas === 'function') {
        canvas = wx.createCanvas();
      }
      if (!canvas) {
        return fail('CANVAS_UNAVAILABLE', 'Canvas is unavailable');
      }

      var nativeContext = typeof canvas.getContext === 'function'
        ? canvas.getContext(type, config.attributes || {})
        : null;
      var wrapper = createWrapper(id, type, canvas, nativeContext);
      contexts[id] = wrapper;
      return ok(wrapper);
    }

    function createWrapper(id, type, canvas, nativeContext) {
      return {
        id: id,
        type: type,
        canvas: canvas,
        context: nativeContext,
        getContext: function () {
          return ok(nativeContext);
        },
        getState: function () {
          return ok({
            id: id,
            type: type,
            hasCanvas: !!canvas,
            hasContext: !!nativeContext,
          });
        },
        createImageData: function (width, height) {
          if (nativeContext && typeof nativeContext.createImageData === 'function') {
            return ok(nativeContext.createImageData(width, height));
          }
          return fail('CANVAS_IMAGE_DATA_UNAVAILABLE', 'Canvas ImageData is unavailable');
        },
        createPath2D: function (path) {
          if (typeof root.Path2D === 'function') {
            return ok(new root.Path2D(path));
          }
          return fail('CANVAS_PATH2D_UNAVAILABLE', 'Path2D is unavailable');
        },
        destroy: function () {
          delete contexts[id];
          return ok(true);
        },
      };
    }

    function getContext(id) {
      return contexts[id]
        ? ok(contexts[id])
        : fail('CANVAS_CONTEXT_NOT_FOUND', 'Canvas context is not found: ' + id);
    }

    function destroyContext(id) {
      if (!contexts[id]) {
        return ok(false);
      }
      delete contexts[id];
      return ok(true);
    }

    function listContexts() {
      return ok(Object.keys(contexts));
    }

    return {
      createCanvasContext: createCanvasContext,
      getContext: getContext,
      destroyContext: destroyContext,
      listContexts: listContexts,
      assertNoBusinessRedraw: assertNoBusinessRedraw,
    };
  }

  function assertNoBusinessRedraw(payload) {
    var forbidden = ['gameplay', 'businessCanvas', 'drawLoop', 'draw' + 'Basket' + 'ball'];
    if (!payload || typeof payload !== 'object') {
      return ok(true);
    }

    for (var i = 0; i < forbidden.length; i += 1) {
      var token = forbidden[i];
      if (Object.prototype.hasOwnProperty.call(payload, token) && payload[token]) {
        return fail('CANVAS_BUSINESS_REDRAW_FORBIDDEN', 'Canvas business redraw is forbidden: ' + token);
      }
    }

    var text = '';
    try {
      text = JSON.stringify(payload) || '';
    } catch (_) {
      text = '';
    }
    if (/draw/i.test(text) && /Basket/i.test(text) && /ball/i.test(text)) {
      return fail('CANVAS_BUSINESS_REDRAW_FORBIDDEN', 'Canvas business redraw is forbidden');
    }

    return ok(true);
  }

  var exportsObject = {
    createCanvasContextModule: createCanvasContextModule,
    assertNoBusinessRedraw: assertNoBusinessRedraw,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotCanvasContextModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
