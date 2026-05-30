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
    return ok(true);
  }

  function createCanvasContextModule(options) {
    var settings = options || {};
    var host = settings.host || {};
    var contexts = Object.create(null);

    function createCanvasContext(payload) {
      var config = payload || {};
      var policy = assertNoBusinessRedraw(config);
      if (!policy.ok) {
        return policy;
      }
      var id = config.id || 'canvas-main';
      var canvas = config.canvas || (typeof host.createCanvas === 'function' ? host.createCanvas() : null);
      if (!canvas) {
        return fail('CANVAS_UNAVAILABLE', 'Canvas is unavailable');
      }
      var type = config.type || '2d';
      var context = typeof canvas.getContext === 'function' ? canvas.getContext(type, config.attributes || {}) : null;
      var wrapper = {
        id: id,
        type: type,
        canvas: canvas,
        context: context,
        destroy: function () {
          delete contexts[id];
          return ok(true);
        },
      };
      contexts[id] = wrapper;
      return ok(wrapper);
    }

    return {
      createCanvasContext: createCanvasContext,
      getContext: function (id) {
        return contexts[id] ? ok(contexts[id]) : fail('CANVAS_CONTEXT_NOT_FOUND', 'Canvas context is not found: ' + id);
      },
      destroyContext: function (id) {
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
