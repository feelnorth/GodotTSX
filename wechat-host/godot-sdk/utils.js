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
      var list = listeners[name];
      if (!list) {
        return ok(false);
      }
      if (!listener) {
        listeners[name] = [];
        return ok(true);
      }
      listeners[name] = list.filter(function (entry) {
        return entry !== listener;
      });
      return ok(true);
    }

    function emit(name, payload) {
      var list = listeners[name] || [];
      for (var i = 0; i < list.length; i += 1) {
        list[i](payload);
      }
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

  function registerWxEvent(wx, eventName, listener) {
    var onName = 'on' + eventName;
    var offName = 'off' + eventName;
    if (!wx || typeof wx[onName] !== 'function') {
      return fail('WX_EVENT_UNAVAILABLE', 'wx event is unavailable: ' + onName);
    }
    wx[onName](listener);
    return ok(function () {
      if (typeof wx[offName] === 'function') {
        wx[offName](listener);
      }
    });
  }

  function createLifecycleObject(wx, names) {
    var events = createEventRegistry();
    var api = { events: events };
    for (var i = 0; i < names.length; i += 1) {
      attachLifecycle(api, wx, events, names[i]);
    }
    return api;
  }

  function attachLifecycle(api, wx, events, name) {
    api['on' + name] = function (listener) {
      var local = events.on(name, listener);
      if (!local.ok) {
        return local;
      }
      registerWxEvent(wx, name, function (payload) {
        events.emit(name, payload);
      });
      return local;
    };
    api['off' + name] = function (listener) {
      return events.off(name, listener);
    };
  }

  function hasWxApi(wx, apiName) {
    return !!(wx && typeof wx[apiName] === 'function');
  }

  var exportsObject = {
    createEventRegistry: createEventRegistry,
    registerWxEvent: registerWxEvent,
    createLifecycleObject: createLifecycleObject,
    hasWxApi: hasWxApi,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUtilsModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
