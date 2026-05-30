(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function assertNoBusinessRedraw(payload) {
    var forbidden = ['gameplay', 'businessCanvas', 'drawLoop', 'draw' + 'Basket' + 'ball'];
    if (!payload || typeof payload !== 'object') {
      return ok(true);
    }
    for (var i = 0; i < forbidden.length; i += 1) {
      if (Object.prototype.hasOwnProperty.call(payload, forbidden[i]) && payload[forbidden[i]]) {
        return fail('CANVAS_BUSINESS_REDRAW_FORBIDDEN', 'Canvas business redraw is forbidden: ' + forbidden[i]);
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

  function createCanvasContextModule(options) {
    var settings = options || {};
    var host = settings.host || settings.wx || {};
    var contexts = Object.create(null);
    var nextId = 1;

    function createCanvasContext(payload) {
      var config = payload || {};
      var policy = assertNoBusinessRedraw(config);
      if (!policy.ok) {
        return policy;
      }
      var id = config.id || ('canvas-' + nextId);
      nextId += 1;
      var canvas = config.canvas || (typeof host.createCanvas === 'function' ? host.createCanvas() : null);
      if (!canvas) {
        return fail('CANVAS_UNAVAILABLE', 'Canvas is unavailable');
      }
      var type = config.type || '2d';
      var context = typeof canvas.getContext === 'function' ? canvas.getContext(type, config.attributes || {}) : null;
      var wrapper = createWrapper(id, type, canvas, context);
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

    return {
      createCanvasContext: createCanvasContext,
      getContext: function (id) {
        return contexts[id] ? ok(contexts[id]) : fail('CANVAS_CONTEXT_NOT_FOUND', 'Canvas context is not found: ' + id);
      },
      destroyContext: function (id) {
        if (!contexts[id]) {
          return ok(false);
        }
        delete contexts[id];
        return ok(true);
      },
      listContexts: function () {
        return ok(Object.keys(contexts));
      },
      assertNoBusinessRedraw: assertNoBusinessRedraw,
    };
  }

  var exportsObject = { createCanvasContextModule: createCanvasContextModule, assertNoBusinessRedraw: assertNoBusinessRedraw };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedCanvasContext = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
