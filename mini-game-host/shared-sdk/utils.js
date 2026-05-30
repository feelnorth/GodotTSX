(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createEventRegistry() {
    var listeners = Object.create(null);

    function on(name, listener) {
      if (!name || typeof listener !== 'function') {
        return fail('INVALID_EVENT_LISTENER', 'Event name and listener are required');
      }
      if (!listeners[name]) {
        listeners[name] = [];
      }
      listeners[name].push(listener);
      return ok(function () {
        return off(name, listener);
      });
    }

    function off(name, listener) {
      var list = listeners[name] || [];
      listeners[name] = listener
        ? list.filter(function (entry) { return entry !== listener; })
        : [];
      return ok(true);
    }

    function emit(name, payload) {
      var list = listeners[name] || [];
      list.slice().forEach(function (listener) {
        listener(payload);
      });
      return ok(list.length);
    }

    return {
      on: on,
      off: off,
      emit: emit,
      count: function (name) {
        return (listeners[name] || []).length;
      },
    };
  }

  function hasHostApi(host, apiName) {
    return !!(host && typeof host[apiName] === 'function');
  }

  var exportsObject = { createEventRegistry: createEventRegistry, hasHostApi: hasHostApi };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedUtils = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
