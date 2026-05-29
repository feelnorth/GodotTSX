(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createGameRecorder(options) {
    var wx = (options && options.wx) || {};

    function getGameRecorder() {
      if (typeof wx.getGameRecorder !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.getGameRecorder is unavailable');
      }
      try {
        return ok(createLifecycleWrapper('game-recorder', wx.getGameRecorder(), {
          start: function (state) { state.started = true; },
          stop: function (state) { state.started = false; },
          pause: function (state) { state.paused = true; },
          resume: function (state) { state.paused = false; },
          abort: function (state) { state.aborted = true; },
        }));
      } catch (error) {
        return fail('WX_GAME_RECORDER_FAILED', error.message || String(error), error);
      }
    }

    function operateGameRecorderVideo(options) {
      if (typeof wx.operateGameRecorderVideo !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.operateGameRecorderVideo is unavailable');
      }
      try {
        return ok(wx.operateGameRecorderVideo(options || {}));
      } catch (error) {
        return fail('WX_GAME_RECORDER_VIDEO_FAILED', error.message || String(error), error);
      }
    }

    return {
      getGameRecorder: getGameRecorder,
      operateGameRecorderVideo: operateGameRecorderVideo,
    };
  }

  function createLifecycleWrapper(kind, rawObject, methods) {
    var state = { kind: kind, started: false, paused: false, aborted: false, destroyed: false };

    function call(methodName, options) {
      if (state.destroyed) {
        return fail('MEDIA_OBJECT_DESTROYED', kind + ' has been destroyed', { method: methodName });
      }
      var result;
      if (rawObject && typeof rawObject[methodName] === 'function') {
        result = rawObject[methodName](options || {});
      }
      if (methods[methodName]) {
        methods[methodName](state);
      }
      return ok(result);
    }

    return {
      kind: kind,
      rawObject: rawObject,
      start: function (options) { return call('start', options); },
      stop: function (options) { return call('stop', options); },
      pause: function (options) { return call('pause', options); },
      resume: function (options) { return call('resume', options); },
      abort: function (options) { return call('abort', options); },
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

  var exportsObject = { createGameRecorder: createGameRecorder };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotGameRecorderModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
