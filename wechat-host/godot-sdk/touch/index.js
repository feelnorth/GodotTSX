(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function normalizeTouch(touch) {
    var source = touch || {};
    return {
      id: source.identifier !== undefined ? source.identifier : source.id,
      x: source.clientX !== undefined ? source.clientX : source.x,
      y: source.clientY !== undefined ? source.clientY : source.y,
      pageX: source.pageX,
      pageY: source.pageY,
    };
  }

  function createTouch(options) {
    var wx = (options && options.wx) || {};

    function bind(name, handler) {
      if (typeof wx[name] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable');
      }
      try {
        wx[name](handler);
        return ok(true);
      } catch (error) {
        return fail('WX_' + name.toUpperCase() + '_FAILED', error.message || String(error), error);
      }
    }

    return {
      normalizeTouch: normalizeTouch,
      onTouchStart: function (handler) {
        return bind('onTouchStart', handler);
      },
      onTouchMove: function (handler) {
        return bind('onTouchMove', handler);
      },
      onTouchEnd: function (handler) {
        return bind('onTouchEnd', handler);
      },
      onTouchCancel: function (handler) {
        return bind('onTouchCancel', handler);
      },
    };
  }

  var exportsObject = { createTouch: createTouch, normalizeTouch: normalizeTouch };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotTouchModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
