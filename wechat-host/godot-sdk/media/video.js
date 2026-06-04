(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createVideo(options) {
    var wx = (options && options.wx) || {};

    function createVideoInstance(params) {
      if (typeof wx.createVideo !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createVideo is unavailable');
      }
      try {
        return ok(createLifecycleWrapper('video', wx.createVideo(params || {}), {
          play: function (state) { state.playing = true; },
          pause: function (state) { state.playing = false; },
          stop: function (state) { state.playing = false; },
          destroy: function (state) { state.destroyed = true; },
        }));
      } catch (error) {
        return fail('WX_CREATE_VIDEO_FAILED', error.message || String(error), error);
      }
    }

    return { createVideo: createVideoInstance };
  }

  var exportsObject = { createVideo: createVideo };

  function createLifecycleWrapper(kind, rawObject, methods) {
    var state = { kind: kind, playing: false, destroyed: false };

    function call(methodName, options) {
      if (state.destroyed) {
        return fail('MEDIA_OBJECT_DESTROYED', kind + ' has been destroyed', { method: methodName });
      }
      var result;
      if (rawObject && typeof rawObject[methodName] === 'function') {
        result = rawObject[methodName](options);
      }
      if (methods[methodName]) {
        methods[methodName](state);
      }
      return ok(result);
    }

    return {
      kind: kind,
      rawObject: rawObject,
      play: function () { return call('play'); },
      pause: function () { return call('pause'); },
      stop: function () { return call('stop'); },
      seek: function (position) { return call('seek', position); },
      requestFullScreen: function (direction) { return call('requestFullScreen', direction); },
      exitFullScreen: function () { return call('exitFullScreen'); },
      destroy: function () { return call('destroy'); },
      on: function (eventName, handler) { return registerEvent(rawObject, eventName, handler); },
      off: function (eventName, handler) { return unregisterEvent(rawObject, eventName, handler); },
      getState: function () { return ok(Object.assign({}, state)); },
    };
  }

  function registerEvent(rawObject, eventName, handler) {
    if (typeof handler !== 'function') {
      return fail('INVALID_EVENT_HANDLER', 'Event handler must be a function');
    }
    var methodName = 'on' + toMethodSuffix(eventName);
    if (!rawObject || typeof rawObject[methodName] !== 'function') {
      return fail('WX_MEDIA_EVENT_UNAVAILABLE', methodName + ' is unavailable', { event: eventName });
    }
    rawObject[methodName](handler);
    return ok(function unsubscribe() {
      unregisterEvent(rawObject, eventName, handler);
    });
  }

  function unregisterEvent(rawObject, eventName, handler) {
    var methodName = 'off' + toMethodSuffix(eventName);
    if (rawObject && typeof rawObject[methodName] === 'function') {
      rawObject[methodName](handler);
    }
    return ok(undefined);
  }

  function toMethodSuffix(eventName) {
    var value = String(eventName || '');
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotVideoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
