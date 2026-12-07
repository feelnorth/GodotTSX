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

  function registerHostEvent(host, prefix, eventName, listener, unavailableCode) {
    var onName = String(prefix || 'on') + eventName;
    var offName = 'off' + eventName;
    if (!hasHostApi(host, onName)) {
      return fail(unavailableCode || 'HOST_EVENT_UNAVAILABLE', 'Host event is unavailable: ' + onName);
    }
    host[onName](listener);
    return ok(function () {
      if (hasHostApi(host, offName)) {
        host[offName](listener);
      }
    });
  }

  function createLifecycleObject(host, names) {
    var events = createEventRegistry();
    var api = { events: events };
    var eventNames = names || [];
    for (var i = 0; i < eventNames.length; i += 1) {
      attachLifecycle(api, host, events, eventNames[i]);
    }
    return api;
  }

  function attachLifecycle(api, host, events, name) {
    api['on' + name] = function (listener) {
      var local = events.on(name, listener);
      if (!local.ok) {
        return local;
      }
      registerHostEvent(host, 'on', name, function (payload) {
        events.emit(name, payload);
      });
      return local;
    };
    api['off' + name] = function (listener) {
      return events.off(name, listener);
    };
  }

  function registerWxEvent(host, eventName, listener) {
    return registerHostEvent(host, 'on', eventName, listener, 'WX_EVENT_UNAVAILABLE');
  }

  var exportsObject = {
    createEventRegistry: createEventRegistry,
    hasHostApi: hasHostApi,
    registerHostEvent: registerHostEvent,
    createLifecycleObject: createLifecycleObject,
    registerWxEvent: registerWxEvent,
    hasWxApi: hasHostApi,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGameSharedUtils = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
