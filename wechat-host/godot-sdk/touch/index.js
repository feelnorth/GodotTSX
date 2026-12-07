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
    var x = source.clientX !== undefined && source.clientX !== null ? source.clientX : source.x;
    var y = source.clientY !== undefined && source.clientY !== null ? source.clientY : source.y;
    return {
      identifier: source.identifier !== undefined ? source.identifier : source.id,
      x: x,
      y: y,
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

    function getEventTouches(event) {
      if (event && Array.isArray(event.touches) && event.touches.length > 0) {
        return event.touches;
      }
      if (event && Array.isArray(event.changedTouches)) {
        return event.changedTouches;
      }
      return [];
    }

    function bindTouch(name, handler) {
      return bind(name, function (event) {
        var normalizedTouches = getEventTouches(event).map(normalizeTouch);
        handler(normalizedTouches, event);
      });
    }

    return {
      normalizeTouch: normalizeTouch,
      onTouchStart: function (handler) {
        return bindTouch('onTouchStart', handler);
      },
      onTouchMove: function (handler) {
        return bindTouch('onTouchMove', handler);
      },
      onTouchEnd: function (handler) {
        return bindTouch('onTouchEnd', handler);
      },
      onTouchCancel: function (handler) {
        return bindTouch('onTouchCancel', handler);
      },
    };
  }

  var exportsObject = { createTouch: createTouch, normalizeTouch: normalizeTouch };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotTouchModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
