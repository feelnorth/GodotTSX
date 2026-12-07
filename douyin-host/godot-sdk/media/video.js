(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../../mini-game-host/shared-sdk/' + fileName, '../../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createVideoModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createVideo: function (payload) {
        if (typeof tt.createVideo !== 'function') return response.unavailable('createVideo');
        try {
          var nativeVideo = tt.createVideo(payload || {});
          return response.ok(createLifecycleWrapper('video', nativeVideo, {
            play: function (state) { state.playing = true; },
            pause: function (state) { state.playing = false; },
            stop: function (state) { state.playing = false; },
            destroy: function (state) { state.destroyed = true; },
          }));
        } catch (error) {
          return response.normalizeError(error, 'VIDEO_CREATE_FAILED');
        }
      },
    };
  }

  function createLifecycleWrapper(kind, nativeVideo, methods) {
    var state = { kind: kind, playing: false, destroyed: false };

    function call(methodName, payload) {
      if (state.destroyed) {
        return response.fail('MEDIA_OBJECT_DESTROYED', kind + ' has been destroyed', { method: methodName });
      }
      var result;
      if (nativeVideo && typeof nativeVideo[methodName] === 'function') {
        result = nativeVideo[methodName](payload);
      }
      if (methods[methodName]) {
        methods[methodName](state);
      }
      return response.ok(result);
    }

    return {
      kind: kind,
      nativeVideo: nativeVideo,
      play: function () { return call('play'); },
      pause: function () { return call('pause'); },
      stop: function () { return call('stop'); },
      seek: function (position) { return call('seek', position); },
      requestFullScreen: function (direction) { return call('requestFullScreen', direction); },
      exitFullScreen: function () { return call('exitFullScreen'); },
      destroy: function () { return call('destroy'); },
      on: function (eventName, handler) { return registerEvent(nativeVideo, eventName, handler); },
      off: function (eventName, handler) { return unregisterEvent(nativeVideo, eventName, handler); },
      getState: function () { return response.ok(Object.assign({}, state)); },
    };
  }

  function registerEvent(rawObject, eventName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    var methodName = 'on' + toMethodSuffix(eventName);
    if (!rawObject || typeof rawObject[methodName] !== 'function') return response.unavailable('video.' + methodName);
    rawObject[methodName](handler);
    return response.ok(function unsubscribe() {
      unregisterEvent(rawObject, eventName, handler);
    });
  }

  function unregisterEvent(rawObject, eventName, handler) {
    var methodName = 'off' + toMethodSuffix(eventName);
    if (rawObject && typeof rawObject[methodName] === 'function') rawObject[methodName](handler);
    return response.ok(true);
  }

  function toMethodSuffix(eventName) {
    var value = String(eventName || '');
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  var exportsObject = { createVideoModule: createVideoModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinVideoModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
