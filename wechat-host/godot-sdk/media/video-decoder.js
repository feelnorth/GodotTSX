(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createVideoDecoderModule(options) {
    var wx = (options && options.wx) || {};

    function createVideoDecoder(params) {
      if (typeof wx.createVideoDecoder !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.createVideoDecoder is unavailable');
      }
      try {
        return ok(createLifecycleWrapper('video-decoder', wx.createVideoDecoder(params || {}), {
          start: function (state) { state.started = true; },
          stop: function (state) { state.started = false; },
          seek: function (state, options) { state.position = options; },
          remove: function (state) { state.destroyed = true; },
        }));
      } catch (error) {
        return fail('WX_VIDEO_DECODER_FAILED', error.message || String(error), error);
      }
    }

    return { createVideoDecoder: createVideoDecoder };
  }

  function createLifecycleWrapper(kind, rawObject, methods) {
    var state = { kind: kind, started: false, destroyed: false };

    function call(methodName, options) {
      if (state.destroyed && methodName !== 'remove') {
        return fail('MEDIA_OBJECT_DESTROYED', kind + ' has been destroyed', { method: methodName });
      }
      var result;
      if (rawObject && typeof rawObject[methodName] === 'function') {
        result = rawObject[methodName](options || {});
      }
      if (methods[methodName]) {
        methods[methodName](state, options);
      }
      return ok(result);
    }

    return {
      kind: kind,
      rawObject: rawObject,
      start: function (options) { return call('start', options); },
      stop: function (options) { return call('stop', options); },
      seek: function (position) { return call('seek', position); },
      remove: function () { return call('remove'); },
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

  var exportsObject = { createVideoDecoderModule: createVideoDecoderModule };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotVideoDecoderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
